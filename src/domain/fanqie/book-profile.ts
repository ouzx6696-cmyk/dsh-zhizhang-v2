// Fanqie book profile dimensions, dual word-counting (pure Han vs Fanqie non-whitespace),
// carrier paragraph thresholds, 4-tier rhythm mapping & guidance, register ceilings,
// and banker's rounding aligned with Fanqie Workbench Skill v8.9.0.

export const CARRIER_TIERS = ["mobile", "standard", "wide"] as const;
export type CarrierTier = (typeof CARRIER_TIERS)[number];

export const RHYTHM_TIERS = ["fast", "steady", "slow", "layered"] as const;
export type RhythmTier = (typeof RHYTHM_TIERS)[number];

export const REGISTER_TIERS = ["plain", "translated", "balanced", "archaic"] as const;
export type RegisterTier = (typeof REGISTER_TIERS)[number];

export const ENTRY_MODES = [
  "direct_hook",
  "cold_wonder",
  "revenge_fast",
  "slice_contrast",
] as const;
export type EntryMode = (typeof ENTRY_MODES)[number];

export const STORY_DRIVERS = [
  "growth_hoard",
  "rule_instance",
  "mystery",
  "court_ensemble",
  "emotion_slice",
  "folklore_weird",
  "longevity_cautious",
  "absurd_misunderstanding",
] as const;
export type StoryDriver = (typeof STORY_DRIVERS)[number];

export interface CarrierThresholds {
  readonly brickAvg: number;
  readonly longLen: number;
  readonly longShare: number;
  readonly over100Share: number;
  readonly ge80Share: number;
  readonly thickFast: number;
  readonly thickSteady: number;
}

export const CARRIER_THRESHOLDS: Readonly<Record<CarrierTier, CarrierThresholds>> = {
  mobile: {
    brickAvg: 62,
    longLen: 120,
    longShare: 0.15,
    over100Share: 0.25,
    ge80Share: 0.45,
    thickFast: 40,
    thickSteady: 46,
  },
  standard: {
    brickAvg: 75,
    longLen: 150,
    longShare: 0.15,
    over100Share: 0.35,
    ge80Share: 0.55,
    thickFast: 56,
    thickSteady: 62,
  },
  wide: {
    brickAvg: 90,
    longLen: 180,
    longShare: 0.15,
    over100Share: 0.45,
    ge80Share: 0.65,
    thickFast: 70,
    thickSteady: 75,
  },
};

export const CARRIER_LABELS: Readonly<Record<CarrierTier, string>> = {
  mobile: "手机竖屏（番茄）",
  standard: "常规宽屏（起点/PC）",
  wide: "长段舒展（出版/宽屏）",
};

export const RHYTHM_TO_CN: Readonly<Record<RhythmTier, string>> = {
  fast: "快爽",
  steady: "稳推",
  slow: "慢燃",
  layered: "叠档",
};

export const CN_TO_RHYTHM: Readonly<Record<string, RhythmTier>> = {
  快爽: "fast",
  稳推: "steady",
  慢燃: "slow",
  叠档: "layered",
  fast: "fast",
  steady: "steady",
  slow: "slow",
  layered: "layered",
};

export const RHYTHM_GUIDANCE: Readonly<Record<RhythmTier, string>> = {
  fast: "快爽（fast）：首屏切入交锋，首章小收获，几乎每章留一口显性回报，首幕收获压过代价。",
  steady: "稳推（steady）：每段新事实至少排除一种可能或改变一个人的行动，单元内有可见推进。",
  slow: "慢燃（slow）：先立挂念与日常刻度，在日常里出破例，章尾点出牵动谁。",
  layered: "叠档（layered）：快线当幕结账、慢线跨幕铺展；连续高压 2–3 章后安排一次善后、分赃或微摩擦换气。",
};

export const REGISTER_LABELS: Readonly<Record<RegisterTier, string>> = {
  plain: "现代白话",
  translated: "译文/西幻",
  balanced: "半文白平衡",
  archaic: "偏古风",
};

export const ENTRY_MODE_LABELS: Readonly<Record<EntryMode, string>> = {
  direct_hook: "直球脑洞段子开（前 100–250 字见反差）",
  cold_wonder: "奇观或反常冷切入",
  revenge_fast: "极速血仇重生开（前 200 字立账）",
  slice_contrast: "伪日常与世情反差开",
};

export const ENTRY_MODE_GUIDANCE: Readonly<Record<EntryMode, string>> = {
  direct_hook: "首章入场（直球脑洞段子开）：前 100–250 字直给反常处境与核心反差，不铺世界观前史。",
  cold_wonder: "首章入场（奇观或反常冷切入）：先落一个可触可感的异常实物或规矩，再带出主角此刻正在办的事。",
  revenge_fast: "首章入场（极速血仇重生开）：前 200 字立清旧账与眼前危机，立刻给出可验证的反手条件。",
  slice_contrast: "首章入场（伪日常与世情反差开）：从普通人今天正在办的一件小事起笔，在日常细节里戳破一层反常。",
};

export const STORY_DRIVER_LABELS: Readonly<Record<StoryDriver, string>> = {
  growth_hoard: "成长经营囤货",
  rule_instance: "规则副本",
  mystery: "悬疑推演",
  court_ensemble: "权谋群像",
  emotion_slice: "情感宅斗世情",
  folklore_weird: "民俗怪谈",
  longevity_cautious: "长生苟道",
  absurd_misunderstanding: "荒诞迪化",
};

export const SEMI_CLASSICAL_CEILING: Readonly<Record<RegisterTier, number>> = {
  plain: 15,
  translated: 25,
  balanced: 40,
  archaic: 80,
};

export interface ChapterWordBand {
  readonly lo: number;
  readonly hi: number;
  readonly target: number;
  readonly isRange: boolean;
  readonly raw: string;
}

export interface BookProfile {
  readonly carrier: CarrierTier;
  readonly rhythm: RhythmTier;
  readonly register: RegisterTier;
  readonly chapterWords: string;
  readonly wordBand: ChapterWordBand;
  readonly genre?: string;
  readonly entryMode?: EntryMode;
  readonly storyDriver?: StoryDriver;
  readonly dailyTarget?: number;
  readonly publishedThroughDocumentId?: string | null;
  readonly ignoreNames: readonly string[];
}

export function resolveCarrierTier(raw: unknown): CarrierTier {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!s) return "mobile";
  if (s === "mobile" || s.includes("番茄") || s.includes("手机") || s.includes("竖屏")) return "mobile";
  if (s === "standard" || s.includes("起点") || s.includes("pc") || s.includes("常规")) return "standard";
  if (s === "wide" || s.includes("宽屏") || s.includes("出版") || s.includes("长段")) return "wide";
  return "mobile";
}

export function normalizeRhythm(raw: unknown): RhythmTier {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!s) return "steady";
  if (Object.hasOwn(CN_TO_RHYTHM, s)) return CN_TO_RHYTHM[s];
  const orig = typeof raw === "string" ? raw.trim() : "";
  if (Object.hasOwn(CN_TO_RHYTHM, orig)) return CN_TO_RHYTHM[orig];
  return "steady";
}

export function rhythmToCn(raw: unknown): string {
  return RHYTHM_TO_CN[normalizeRhythm(raw)];
}

const TRANSLATED_GENRE_HINTS = ["西幻", "奇幻", "克苏鲁", "蒸汽", "科幻", "星际", "赛博"] as const;
const BALANCED_GENRE_HINTS = ["仙侠", "古言", "历史", "权谋", "武侠", "玄幻", "修仙", "朝堂", "宅斗"] as const;

export function inferRegisterFromGenre(genre?: string): RegisterTier {
  const g = (genre ?? "").trim();
  if (!g) return "plain";
  if (TRANSLATED_GENRE_HINTS.some((hint) => g.includes(hint))) return "translated";
  if (BALANCED_GENRE_HINTS.some((hint) => g.includes(hint))) return "balanced";
  return "plain";
}

export function normalizeRegister(raw: unknown, genre?: string): RegisterTier {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (s === "plain" || s === "translated" || s === "balanced" || s === "archaic") return s;
  if (s.includes("白话")) return "plain";
  if (s.includes("译") || s.includes("西幻")) return "translated";
  if (s.includes("平衡") || s.includes("半文")) return "balanced";
  if (s.includes("古风") || s.includes("文言")) return "archaic";
  return inferRegisterFromGenre(genre);
}

export function semiClassicalCeiling(register: RegisterTier | string | undefined, genre?: string): number {
  const norm = normalizeRegister(register, genre);
  return SEMI_CLASSICAL_CEILING[norm];
}

export function normalizeEntryMode(raw: unknown): EntryMode {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (s === "direct_hook" || s === "cold_wonder" || s === "revenge_fast" || s === "slice_contrast") return s;
  return "direct_hook";
}

export function normalizeStoryDriver(raw: unknown): StoryDriver | undefined {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if ((STORY_DRIVERS as readonly string[]).includes(s)) return s as StoryDriver;
  return undefined;
}

/**
 * Parses chapter word configuration (`"2200"` or `"4000-7000"`) into `[lo, hi]`
 * hygiene bounds (single value uses ±30%, range value stays exact) plus midpoint target.
 */
export function parseChapterWords(raw: unknown, fallback = 2200): ChapterWordBand {
  const safeFallback = Number.isFinite(fallback) && fallback >= 300 ? Math.round(fallback) : 2200;
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 300) {
    const t = Math.round(raw);
    return {
      lo: Math.round(t * 0.7),
      hi: Math.round(t * 1.3),
      target: t,
      isRange: false,
      raw: String(t),
    };
  }
  const text = typeof raw === "string" ? raw.trim().replace(/[０-９]/gu, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)) : "";
  if (!text) {
    return {
      lo: Math.round(safeFallback * 0.7),
      hi: Math.round(safeFallback * 1.3),
      target: safeFallback,
      isRange: false,
      raw: String(safeFallback),
    };
  }
  const rangeMatch = /^(\d{3,6})\s*[-~～—–]\s*(\d{3,6})$/u.exec(text);
  if (rangeMatch) {
    const a = Number.parseInt(rangeMatch[1], 10);
    const b = Number.parseInt(rangeMatch[2], 10);
    const lo = Math.max(300, Math.min(a, b));
    const hi = Math.max(lo, Math.max(a, b));
    return {
      lo,
      hi,
      target: Math.round((lo + hi) / 2),
      isRange: true,
      raw: `${lo}-${hi}`,
    };
  }
  const singleMatch = /^(\d{3,6})$/u.exec(text);
  if (singleMatch) {
    const t = Math.max(300, Number.parseInt(singleMatch[1], 10));
    return {
      lo: Math.round(t * 0.7),
      hi: Math.round(t * 1.3),
      target: t,
      isRange: false,
      raw: String(t),
    };
  }
  return {
    lo: Math.round(safeFallback * 0.7),
    hi: Math.round(safeFallback * 1.3),
    target: safeFallback,
    isRange: false,
    raw: String(safeFallback),
  };
}

const HAN_CHAR_RE = /[\u3007\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/gu;
const WHITESPACE_AND_CTRL_RE = /[\s\u001c-\u001f]+/gu;

/** Counts pure Han characters (U+3007, U+3400-4DBF, U+4E00-9FFF, U+F900-FAFF). */
export function countHan(text: string): number {
  if (!text) return 0;
  const matches = text.match(HAN_CHAR_RE);
  return matches ? matches.length : 0;
}

/** Counts Fanqie non-whitespace characters by Unicode code points. */
export function countFanqie(text: string): number {
  if (!text) return 0;
  return [...text.replace(WHITESPACE_AND_CTRL_RE, "")].length;
}

/** Opening phase holds for chapters 1-3 OR when cumulative preceding Han < 20,000. */
export function isOpeningPhase(chapterNo: number, beforeHan: number): boolean {
  return chapterNo <= 3 || beforeHan < 20_000;
}

/** Python-compatible half-to-even (banker's) rounding to `digits` decimals. */
export function pyRound(value: number, digits = 0): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  const scaled = value * factor;
  const floor = Math.floor(scaled);
  const diff = scaled - floor;
  const eps = 1e-12;
  let rounded: number;
  if (Math.abs(diff - 0.5) <= eps) {
    rounded = floor % 2 === 0 ? floor : floor + 1;
  } else {
    rounded = Math.round(scaled);
  }
  return rounded / factor;
}

export function buildBookProfile(input: {
  readonly carrier?: unknown;
  readonly rhythm?: unknown;
  readonly pacingTier?: unknown;
  readonly register?: unknown;
  readonly genre?: string;
  readonly genreTags?: readonly string[];
  readonly chapterWords?: unknown;
  readonly targetLength?: number;
  readonly entryMode?: unknown;
  readonly storyDriver?: unknown;
  readonly dailyTarget?: number;
  readonly publishedThroughDocumentId?: string | null;
  readonly ignoreNames?: readonly string[];
}): BookProfile {
  const genre = input.genre ?? (input.genreTags?.join("、") || undefined);
  const carrier = resolveCarrierTier(input.carrier);
  const rhythm = normalizeRhythm(input.rhythm ?? input.pacingTier);
  const register = normalizeRegister(input.register, genre);
  const wordBand = parseChapterWords(input.chapterWords, input.targetLength ?? 2200);
  const ignoreNames = (input.ignoreNames ?? []).map((n) => String(n).trim()).filter(Boolean);
  return {
    carrier,
    rhythm,
    register,
    chapterWords: wordBand.raw,
    wordBand,
    ...(genre ? { genre } : {}),
    ...(input.entryMode ? { entryMode: normalizeEntryMode(input.entryMode) } : {}),
    ...(input.storyDriver ? { storyDriver: normalizeStoryDriver(input.storyDriver) } : {}),
    ...(typeof input.dailyTarget === "number" ? { dailyTarget: input.dailyTarget } : {}),
    publishedThroughDocumentId: input.publishedThroughDocumentId ?? null,
    ignoreNames,
  };
}
