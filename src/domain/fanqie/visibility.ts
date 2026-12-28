// Anti-spoiler text-layer visibility filters & role isolation rules (A03, B16, B51, G33-G38, G41).
// Works alongside structural validity anchors (`settingsAt`) so writer-stage contexts never see
// backstage lore, future chapter references, or premature act state contracts.

export const ROLE_KINDS = ["planner", "writer", "editor", "ops"] as const;
export type RoleKind = (typeof ROLE_KINDS)[number];

export interface RoleVisibilityRule {
  readonly role: RoleKind;
  readonly allowBackstageLore: boolean;
  readonly allowBackstageDocs: boolean;
  readonly allowFutureActs: boolean;
  readonly allowSurgeryDocs: boolean;
  readonly allowExamples: boolean;
  readonly forbiddenAssets: readonly string[];
}

export const ROLE_VISIBILITY: Readonly<Record<RoleKind, RoleVisibilityRule>> = {
  planner: {
    role: "planner",
    allowBackstageLore: true,
    allowBackstageDocs: true,
    allowFutureActs: true,
    allowSurgeryDocs: false,
    allowExamples: false,
    forbiddenAssets: ["surgery", "examples"],
  },
  writer: {
    role: "writer",
    allowBackstageLore: false,
    allowBackstageDocs: false,
    allowFutureActs: false,
    allowSurgeryDocs: false,
    allowExamples: false,
    forbiddenAssets: [
      "surgery",
      "examples",
      "foundation",
      "world",
      "ensemble",
      "storyline",
      "weave",
      "longform",
      "capacity",
      "blueprint",
      "genres",
      "backstage",
    ],
  },
  editor: {
    role: "editor",
    allowBackstageLore: true,
    allowBackstageDocs: false,
    allowFutureActs: false,
    allowSurgeryDocs: true,
    allowExamples: true,
    forbiddenAssets: ["backstage"],
  },
  ops: {
    role: "ops",
    allowBackstageLore: true,
    allowBackstageDocs: true,
    allowFutureActs: true,
    allowSurgeryDocs: true,
    allowExamples: true,
    forbiddenAssets: [],
  },
};

export function roleVisibility(role: RoleKind): RoleVisibilityRule {
  return ROLE_VISIBILITY[role];
}

/** Computes ASCII space/tab indent ONLY (never strips fullwidth ideographic spaces `\u3000`). */
function asciiIndent(line: string): number {
  let i = 0;
  while (i < line.length && (line[i] === " " || line[i] === "\t")) {
    i += 1;
  }
  return i;
}

const BACKSTAGE_LABEL_RE = /^\s*[-*•]\s*(?:远期演进|未揭底牌|后续变化|未来动向|远期演进与未揭底牌)/u;
const ACT_CONTRACT_LABEL_RE = /^\s*[-*•]\s*(?:幕初→幕末状态变更合同|幕初->幕末状态变更合同|状态变更合同|幕末变化)/u;
const CHAPTER_REF_RE = /(?<![A-Za-z0-9])C0*(\d+)(?![0-9])/gu;
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/gu;

export function stripComments(md: string): string {
  return md.replace(HTML_COMMENT_RE, "");
}

/**
 * Strips bullet blocks whose opening line matches `labelRe`, along with any indented
 * child lines (including blank lines separating child items).
 */
export function stripLabeledBlocks(
  md: string,
  labelRe: RegExp,
): { readonly text: string; readonly strippedCount: number } {
  const lines = md.split(/\r?\n/u);
  const kept: string[] = [];
  let skippingIndent: number | null = null;
  let strippedCount = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (skippingIndent !== null) {
      if (!trimmed) {
        continue;
      }
      if (asciiIndent(line) > skippingIndent) {
        continue;
      }
      skippingIndent = null;
    }

    if (labelRe.test(line)) {
      skippingIndent = asciiIndent(line);
      strippedCount += 1;
      continue;
    }
    kept.push(line);
  }

  return { text: kept.join("\n"), strippedCount };
}

/**
 * Removes lines referencing a chapter number strictly greater than `maxCh` (`C008` when `maxCh=5`),
 * along with any indented child lines beneath them (crossing blank lines).
 */
export function filterHistoricalLines(
  md: string,
  maxCh: number,
): { readonly text: string; readonly strippedLines: number } {
  const lines = md.split(/\r?\n/u);
  const kept: string[] = [];
  let skippingIndent: number | null = null;
  let strippedLines = 0;

  const hasFutureRef = (line: string): boolean => {
    CHAPTER_REF_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = CHAPTER_REF_RE.exec(line)) !== null) {
      const n = Number.parseInt(m[1], 10);
      if (n > maxCh) return true;
    }
    return false;
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (skippingIndent !== null) {
      if (!trimmed) {
        continue;
      }
      if (asciiIndent(line) > skippingIndent) {
        strippedLines += 1;
        continue;
      }
      skippingIndent = null;
    }

    if (hasFutureRef(line)) {
      skippingIndent = asciiIndent(line);
      strippedLines += 1;
      continue;
    }
    kept.push(line);
  }

  return { text: kept.join("\n"), strippedLines };
}

/**
 * Sanitizes parenthetical future-chapter annotations in card headings,
 * e.g. `"阿甲（C008 登基）"` with `maxCh=5` -> `"阿甲"`.
 */
export function sanitizeCardHeading(heading: string, maxCh: number): string {
  return heading
    .replace(/[（(]([^）)]*)[）)]/gu, (full, inner: string) => {
      CHAPTER_REF_RE.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = CHAPTER_REF_RE.exec(inner)) !== null) {
        if (Number.parseInt(m[1], 10) > maxCh) return "";
      }
      return full;
    })
    .replace(/\s+/gu, " ")
    .trim();
}

/** Iteratively removes empty bullet stubs (ending in `:`/`：` with no indented child, or lone `-`). */
export function stripEmptyBullets(md: string): string {
  let current = md;
  for (let pass = 0; pass < 8; pass += 1) {
    const lines = current.split(/\r?\n/u);
    const next: string[] = [];
    let changed = false;

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const trimmed = line.trim();
      const isLoneDash = /^[-*•]\s*$/u.test(trimmed);
      const isColonHeader = /^[-*•]\s*[^：:]+[：:]\s*$/u.test(trimmed);
      if (isLoneDash) {
        changed = true;
        continue;
      }
      if (isColonHeader) {
        const myIndent = asciiIndent(line);
        let j = i + 1;
        while (j < lines.length && !lines[j].trim()) j += 1;
        const hasChild = j < lines.length && asciiIndent(lines[j]) > myIndent;
        if (!hasChild) {
          changed = true;
          continue;
        }
      }
      next.push(line);
    }

    const joined = next.join("\n");
    if (!changed || joined === current) break;
    current = joined;
  }
  return current.replace(/\n{3,}/gu, "\n\n").trim();
}

/** Strips backstage spoiler sections from character/lore cards for writer-stage injection. */
export function sanitizeLoreCardForWriter(
  text: string,
  maxCh: number,
): { readonly text: string; readonly stripped: boolean } {
  const noComments = stripComments(text);
  const b1 = stripLabeledBlocks(noComments, BACKSTAGE_LABEL_RE);
  const b2 = filterHistoricalLines(b1.text, maxCh);
  const cleaned = stripEmptyBullets(b2.text);
  return {
    text: cleaned,
    stripped: b1.strippedCount > 0 || b2.strippedLines > 0,
  };
}

/**
 * Strips act-end state-change contracts when `actEndChapterNo - targetChapterNo >= 2`,
 * plus future chapter lines beyond `maxCh`.
 */
export function stripActStateContract(
  md: string,
  actEndChapterNo: number,
  targetChapterNo: number,
): { readonly text: string; readonly contractStripped: boolean } {
  const noComments = stripComments(md);
  let text = noComments;
  let contractStripped = false;
  if (actEndChapterNo - targetChapterNo >= 2) {
    const res = stripLabeledBlocks(text, ACT_CONTRACT_LABEL_RE);
    text = res.text;
    contractStripped = res.strippedCount > 0;
  }
  const filtered = filterHistoricalLines(text, Math.max(1, targetChapterNo));
  return {
    text: stripEmptyBullets(filtered.text),
    contractStripped,
  };
}
