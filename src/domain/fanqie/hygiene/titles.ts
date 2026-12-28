// Chapter title duplicate & similarity auditor with inverted-index acceleration (G30, B05).

export interface TitleAuditEntry {
  readonly documentId?: string;
  readonly chapterNo: number;
  readonly title: string;
  readonly external?: boolean;
}

export interface TitlePairMatch {
  readonly left: TitleAuditEntry;
  readonly right: TitleAuditEntry;
  readonly kind: "duplicate" | "similar";
  readonly jaccard: number;
  readonly overlap: number;
}

export interface TitleAuditReport {
  readonly duplicates: readonly TitlePairMatch[];
  readonly similar: readonly TitlePairMatch[];
  readonly truncated: boolean;
}

const HAN_CHAR_RE = /[\u3007\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/gu;
const STRIP_PREFIX_RE = /^(?:第\s*[0-9０-９一二三四五六七八九十百千万两〇零]+\s*[章回节]|C0*\d+)\s*[：:.\-—\s]*/u;
const STRIP_PUNCT_RE = /[\s\p{P}\p{S}]+/gu;

function normalizeTitle(raw: string): string {
  return raw.replace(STRIP_PREFIX_RE, "").replace(STRIP_PUNCT_RE, "").toLowerCase();
}

function extractHanSet(normalized: string): Set<string> {
  const matches = normalized.match(HAN_CHAR_RE);
  return new Set(matches ?? []);
}

/**
 * Audits chapter titles for exact duplicates and high-overlap similar titles (Jaccard >= 0.65
 * with overlap >= 3, or containment with >= 3 Han chars), capped at 50 pairs.
 * Uses a character inverted index so large books (2,000+ chapters) stay fast.
 */
export function auditTitles(
  targets: readonly TitleAuditEntry[],
  extras: readonly TitleAuditEntry[] = [],
  maxPairs = 50,
): TitleAuditReport {
  const all = [...targets, ...extras].map((entry) => {
    const norm = normalizeTitle(entry.title);
    const hanSet = extractHanSet(norm);
    return { entry, norm, hanSet };
  });

  const targetCount = targets.length;
  const duplicates: TitlePairMatch[] = [];
  const similar: TitlePairMatch[] = [];
  let truncated = false;

  // Inverted index by Han character for fast candidate discovery
  const byChar = new Map<string, number[]>();
  const byNorm = new Map<string, number[]>();

  for (let i = 0; i < all.length; i += 1) {
    const item = all[i];
    if (!item.norm) continue;
    const normList = byNorm.get(item.norm);
    if (normList) normList.push(i);
    else byNorm.set(item.norm, [i]);

    for (const ch of item.hanSet) {
      const list = byChar.get(ch);
      if (list) list.push(i);
      else byChar.set(ch, [i]);
    }
  }

  const seenPairs = new Set<string>();
  const pushPair = (match: TitlePairMatch): boolean => {
    if (duplicates.length + similar.length >= maxPairs) {
      truncated = true;
      return false;
    }
    if (match.kind === "duplicate") duplicates.push(match);
    else similar.push(match);
    return true;
  };

  for (let i = 0; i < targetCount; i += 1) {
    const left = all[i];
    if (!left.norm) continue;

    // 1) Exact normalized duplicates
    const sameNorm = byNorm.get(left.norm) ?? [];
    for (const j of sameNorm) {
      if (j <= i) continue;
      const key = `${i}:${j}`;
      if (seenPairs.has(key)) continue;
      seenPairs.add(key);
      if (
        !pushPair({
          left: left.entry,
          right: all[j].entry,
          kind: "duplicate",
          jaccard: 1,
          overlap: left.hanSet.size,
        })
      ) {
        return { duplicates, similar, truncated };
      }
    }

    // 2) Candidate similar pairs via inverted index
    const overlapCounts = new Map<number, number>();
    for (const ch of left.hanSet) {
      const list = byChar.get(ch);
      if (!list) continue;
      for (const j of list) {
        if (j <= i) continue;
        overlapCounts.set(j, (overlapCounts.get(j) ?? 0) + 1);
      }
    }

    const sortedCandidates = [...overlapCounts.keys()].sort((a, b) => a - b);
    for (const j of sortedCandidates) {
      const key = `${i}:${j}`;
      if (seenPairs.has(key)) continue;
      const right = all[j];
      const overlap = overlapCounts.get(j) ?? 0;
      const unionSize = left.hanSet.size + right.hanSet.size - overlap;
      const jaccard = unionSize > 0 ? overlap / unionSize : 0;
      const contains =
        left.norm.length >= 3 &&
        right.norm.length >= 3 &&
        (left.norm.includes(right.norm) || right.norm.includes(left.norm));

      if ((jaccard >= 0.65 && overlap >= 3) || contains) {
        seenPairs.add(key);
        if (
          !pushPair({
            left: left.entry,
            right: right.entry,
            kind: "similar",
            jaccard: Math.round(jaccard * 1000) / 1000,
            overlap,
          })
        ) {
          return { duplicates, similar, truncated };
        }
      }
    }
  }

  return { duplicates, similar, truncated };
}
