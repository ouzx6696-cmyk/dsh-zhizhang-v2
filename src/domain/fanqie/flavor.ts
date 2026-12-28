// Fanqie Flavor Contract (六维风味契约) parser & 4-class banned/watch/exempt matcher (B10, B11, G12, G13).

export interface FlavorContract {
  readonly gaze: string;
  readonly warmth: string;
  readonly povDialogue: string;
  readonly coldStart: string;
  readonly banned: readonly string[];
  readonly projectBanned: readonly string[];
  readonly watch: readonly string[];
  readonly exempt: readonly string[];
  readonly povSwitchPolicy: string;
}

export interface FlavorClashHit {
  readonly term: string;
  readonly count: number;
  readonly tier: "hard" | "watch";
  readonly source: "banned" | "project_banned" | "watch";
  readonly quotes: readonly string[];
}

export interface FlavorClashReport {
  readonly hard: readonly FlavorClashHit[];
  readonly watch: readonly FlavorClashHit[];
  readonly hardCount: number;
  readonly watchCount: number;
}

export const EMPTY_FLAVOR_CONTRACT: FlavorContract = {
  gaze: "",
  warmth: "",
  povDialogue: "",
  coldStart: "",
  banned: [],
  projectBanned: [],
  watch: [],
  exempt: [],
  povSwitchPolicy: "",
};

const SKIP_TERMS = new Set(["无", "暂无", "待填", "示例", "略", "待定", "待补充"]);
const PAREN_NOTE_RE = /[（(][^）)]*[）)]/gu;

export function splitFlavorTerms(raw: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of raw.split(/[、,，;；/｜|\n]+/u)) {
    const cleaned = part.replace(PAREN_NOTE_RE, "").replace(/^[「“"'\s-]+|[」”"'\s-]+$/gu, "").trim();
    if ([...cleaned].length < 2) continue;
    if (SKIP_TERMS.has(cleaned)) continue;
    if (seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
  }
  return out;
}

export function classifyBannedTerms(lines: readonly string[]): {
  readonly banned: readonly string[];
  readonly projectBanned: readonly string[];
  readonly watch: readonly string[];
  readonly exempt: readonly string[];
} {
  const banned: string[] = [];
  const projectBanned: string[] = [];
  const watch: string[] = [];
  const exempt: string[] = [];

  for (const rawLine of lines) {
    const line = rawLine.replace(/^\s*[-*•]\s*/u, "").trim();
    if (!line) continue;
    const colonIdx = line.search(/[：:]/u);
    if (colonIdx === -1) continue;
    const prefix = line.slice(0, colonIdx).trim();
    const rest = line.slice(colonIdx + 1).trim();
    if (!rest) continue;
    const terms = splitFlavorTerms(rest);
    if (terms.length === 0) continue;

    if (/(?:豁免|例外)/u.test(prefix)) {
      exempt.push(...terms);
    } else if (/(?:复核|观察)/u.test(prefix)) {
      watch.push(...terms);
    } else if (/(?:专属|本书|穿帮)/u.test(prefix)) {
      projectBanned.push(...terms);
    } else if (/(?:破味|禁|跨语域)/u.test(prefix)) {
      banned.push(...terms);
    }
  }

  return {
    banned: [...new Set(banned)],
    projectBanned: [...new Set(projectBanned)],
    watch: [...new Set(watch)],
    exempt: [...new Set(exempt)],
  };
}

function sectionHasRealContent(body: string): boolean {
  const lines = body.split(/\r?\n/u).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return false;
  return lines.some((l) => !/^(?:[-*•]\s*)?[^：:]+[：:]\s*$/u.test(l));
}

export function parseFlavorContract(md: string): FlavorContract & { readonly coreText: string } {
  const sections = new Map<string, string>();
  let currentHeading = "";
  const buf: string[] = [];
  const flush = () => {
    if (currentHeading) {
      sections.set(currentHeading, buf.join("\n").trim());
    }
    buf.length = 0;
  };
  for (const line of md.split(/\r?\n/u)) {
    const m = /^##\s+(.+)$/u.exec(line.trim());
    if (m) {
      flush();
      currentHeading = m[1].trim();
    } else if (currentHeading) {
      buf.push(line);
    }
  }
  flush();

  let gaze = "";
  let warmth = "";
  let povDialogue = "";
  let coldStart = "";
  let povSwitchPolicy = "";
  let classified: ReturnType<typeof classifyBannedTerms> = {
    banned: [],
    projectBanned: [],
    watch: [],
    exempt: [],
  };
  const coreParts: string[] = [];

  for (const [heading, content] of sections) {
    if (/冷启动/u.test(heading)) {
      coldStart = content;
      continue;
    }
    if (/破味词/u.test(heading)) {
      classified = classifyBannedTerms(content.split(/\r?\n/u));
      continue;
    }
    if (/目光|实物/u.test(heading)) gaze = content;
    else if (/温度|活人/u.test(heading)) warmth = content;
    else if (/视角|切镜|对白|对话|礼仪/u.test(heading)) {
      povDialogue = povDialogue ? `${povDialogue}\n${content}` : content;
      if (/切镜/u.test(content)) {
        const policyLine = content.split(/\r?\n/u).find((l) => /切镜/u.test(l));
        if (policyLine) povSwitchPolicy = policyLine.trim();
      }
    }
    if (sectionHasRealContent(content)) {
      coreParts.push(`## ${heading}\n${content}`);
    }
  }

  return {
    gaze,
    warmth,
    povDialogue,
    coldStart,
    banned: classified.banned,
    projectBanned: classified.projectBanned,
    watch: classified.watch,
    exempt: classified.exempt,
    povSwitchPolicy,
    coreText: coreParts.join("\n\n"),
  };
}

/** Formats Flavor Contract core for L1 book-constants injection (omitting cold-start when voice samples exist). */
export function formatFlavorCoreForL1(
  contract: FlavorContract,
  hasVoiceSamples: boolean,
): string {
  const parts: string[] = [];
  if (contract.gaze.trim()) parts.push(`- 叙述目光与实物落点：${contract.gaze.trim()}`);
  if (contract.warmth.trim()) parts.push(`- 本世界活人温度：${contract.warmth.trim()}`);
  if (contract.povDialogue.trim()) parts.push(`- 推演、视角与对话色温：${contract.povDialogue.trim()}`);
  if (contract.povSwitchPolicy.trim()) parts.push(`- 切镜授权：${contract.povSwitchPolicy.trim()}`);
  const hardList = [...new Set([...contract.banned, ...contract.projectBanned])];
  if (hardList.length > 0) parts.push(`- 禁区破味词：${hardList.join("、")}`);
  if (contract.watch.length > 0) parts.push(`- 语境复核词：${contract.watch.join("、")}`);
  if (!hasVoiceSamples && contract.coldStart.trim()) {
    parts.push(`- 冷启动质感锚点（前三章定稿并锁入原生样段后退场）：\n${contract.coldStart.trim()}`);
  }
  return parts.join("\n");
}

function collectQuotes(text: string, term: string, maxQuotes = 3): { readonly count: number; readonly quotes: string[] } {
  if (!term) return { count: 0, quotes: [] };
  let count = 0;
  const quotes: string[] = [];
  let idx = 0;
  while (idx <= text.length - term.length) {
    const found = text.indexOf(term, idx);
    if (found === -1) break;
    count += 1;
    if (quotes.length < maxQuotes) {
      const start = Math.max(0, found - 14);
      const end = Math.min(text.length, found + term.length + 14);
      quotes.push(text.slice(start, end).replace(/\s+/gu, " ").trim());
    }
    idx = found + term.length;
  }
  return { count, quotes };
}

/**
 * Matches flavor clashes against a chapter body:
 * 1) Masks `exempt` phrases longest-first using codepoint-length `□` placeholders.
 * 2) Scans non-overlapping occurrences of `banned`, `projectBanned` (hard), and `watch`.
 */
export function matchFlavorClashes(body: string, contract: FlavorContract | null | undefined): FlavorClashReport {
  if (!body || !contract) {
    return { hard: [], watch: [], hardCount: 0, watchCount: 0 };
  }

  let masked = body;
  const exemptSorted = [...new Set(contract.exempt.map((s) => s.trim()).filter(Boolean))]
    .sort((a, b) => [...b].length - [...a].length);
  for (const ex of exemptSorted) {
    masked = masked.replaceAll(ex, "□".repeat([...ex].length));
  }

  const hard: FlavorClashHit[] = [];
  const watch: FlavorClashHit[] = [];
  const seenHard = new Set<string>();

  const scanGroup = (
    terms: readonly string[],
    tier: "hard" | "watch",
    source: "banned" | "project_banned" | "watch",
  ) => {
    const sorted = [...new Set(terms.map((s) => s.trim()).filter(Boolean))]
      .sort((a, b) => [...b].length - [...a].length);
    for (const term of sorted) {
      if (tier === "hard" && seenHard.has(term)) continue;
      const { count, quotes } = collectQuotes(masked, term);
      if (count > 0) {
        const hit: FlavorClashHit = { term, count, tier, source, quotes };
        if (tier === "hard") {
          seenHard.add(term);
          hard.push(hit);
        } else if (!seenHard.has(term)) {
          watch.push(hit);
        }
      }
    }
  };

  scanGroup(contract.banned, "hard", "banned");
  scanGroup(contract.projectBanned, "hard", "project_banned");
  scanGroup(contract.watch, "watch", "watch");

  const hardCount = hard.reduce((sum, h) => sum + h.count, 0);
  const watchCount = watch.reduce((sum, h) => sum + h.count, 0);
  return { hard, watch, hardCount, watchCount };
}
