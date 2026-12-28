// Fanqie 20-code Hygiene + 7-mechanical inspection engine (G23-G28, G32).
// Pure zero-I/O TypeScript aligned with Fanqie Workbench Skill v8.9.0.

import {
  CARRIER_THRESHOLDS,
  buildBookProfile,
  countFanqie,
  countHan,
  pyRound,
  semiClassicalCeiling,
  type BookProfile,
} from "../book-profile.ts";
import { matchFlavorClashes, type FlavorContract } from "../flavor.ts";
import {
  AI_COLLAPSED_NAMES,
  AI_TONE_PATTERNS,
  ANY_DASH_RE,
  AUTHOR_NOTE_RE,
  BODY_LEADING_HEADING_RE,
  FIRST_ORDER_PATTERNS,
  FOURTH_WALL_RE,
  HYGIENE_CODE_GUIDES,
  JIANGUO_PLACE_RE,
  LUCHEN_IDIOM_RE,
  MARKDOWN_RESIDUE_RE,
  PAIRED_DASH_RE,
  RESIDUE_PATTERNS,
  SECOND_ORDER_CLICHES,
  SEMI_CLASSICAL_TERMS,
  SYMMETRIC_CLICHE_RE,
  XIAOMAN_NAME_RE,
  type HygieneCode,
  type MechanicalCode,
} from "./rules.ts";
import { probeSyntaxAndLedger } from "./syntax.ts";

export interface HygieneFinding {
  readonly code: HygieneCode | MechanicalCode;
  readonly label: string;
  readonly track: 0 | 1 | 2;
  readonly severity: "hard" | "hint" | "vitality";
  readonly count: number;
  readonly message: string;
  readonly quotes: readonly string[];
  readonly repairTip: string;
  readonly keepBoundary: string;
}

export interface HygieneRhythmMetrics {
  readonly carrier: BookProfile["carrier"];
  readonly rhythm: BookProfile["rhythm"];
  readonly register: BookProfile["register"];
  readonly hanCount: number;
  readonly fanqieCount: number;
  readonly paragraphCount: number;
  readonly avgParaHan: number;
  readonly paraLenCv: number;
  readonly dialogueParaShare: number;
  readonly colloqPerK: number;
  readonly semiClassicalPer10k: number;
  readonly exclPerK: number;
  readonly avgNarrativeSentenceHan: number;
  readonly bareShortSentenceShare: number;
  readonly avgClauseHan: number;
}

export interface ChapterHygieneReport {
  readonly hanCount: number;
  readonly fanqieCount: number;
  readonly blocked: boolean;
  readonly mechanicalHard: readonly HygieneFinding[];
  readonly mechanicalHints: readonly HygieneFinding[];
  readonly hard: readonly HygieneFinding[];
  readonly vitality: readonly HygieneFinding[];
  readonly firstOrderMatchedLabels: readonly string[];
  readonly hardFlavorCount: number;
  readonly watchFlavorCount: number;
  readonly rhythm: HygieneRhythmMetrics;
}

export interface InspectHygieneOptions {
  readonly profile?: BookProfile;
  readonly contract?: FlavorContract | null;
  readonly ignoreNames?: readonly string[];
  readonly wantHygiene?: boolean;
  readonly strict?: boolean;
  readonly strictFlavor?: boolean;
}

function splitLinesNonEmpty(body: string): string[] {
  return body
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean);
}

function excerptAround(text: string, index: number, len: number): string {
  const start = Math.max(0, index - 12);
  const end = Math.min(text.length, index + len + 12);
  return text.slice(start, end).replace(/\s+/gu, " ").trim();
}

function makeFinding(
  code: HygieneCode | MechanicalCode,
  severity: "hard" | "hint" | "vitality",
  count: number,
  message: string,
  quotes: readonly string[],
): HygieneFinding {
  const guide = HYGIENE_CODE_GUIDES[code];
  return {
    code,
    label: guide.label,
    track: guide.track,
    severity,
    count,
    message,
    quotes: quotes.slice(0, 4),
    repairTip: guide.repairTip,
    keepBoundary: guide.keepBoundary,
  };
}

function isDialogueOrPanelPara(para: string): boolean {
  const t = para.trim();
  return (
    t.startsWith("“") ||
    t.startsWith("「") ||
    t.startsWith("『") ||
    t.startsWith("\"") ||
    t.includes("【")
  );
}

const COLLOQ_RE = /[的了着]/gu;
const EXCL_RE = /[！!]/gu;

/**
 * Runs all 7 mechanical checks + 20-code Hygiene inspection on a single chapter body.
 */
export function inspectChapterHygiene(
  body: string,
  options?: InspectHygieneOptions,
): ChapterHygieneReport {
  const profile = options?.profile ?? buildBookProfile({});
  const wantHygiene = options?.wantHygiene ?? true;
  const strict = options?.strict ?? false;
  const strictFlavor = options?.strictFlavor ?? false;
  const ignoreNames = new Set(
    [...profile.ignoreNames, ...(options?.ignoreNames ?? [])].map((n) => n.trim()).filter(Boolean),
  );

  const paras = splitLinesNonEmpty(body);
  const hanCount = countHan(body);
  const fanqieCount = countFanqie(body);
  const k = Math.max(hanCount / 1000, 0.2);

  const mechanicalHard: HygieneFinding[] = [];
  const mechanicalHints: HygieneFinding[] = [];
  const hard: HygieneFinding[] = [];
  const vitality: HygieneFinding[] = [];
  const firstOrderMatchedLabels: string[] = [];

  // ── 7 Mechanical Checks (always run) ─────────────────────────────────────
  if (hanCount === 0) {
    mechanicalHard.push(makeFinding("empty_chapter", "hard", 1, "本章正文为空（0 汉字）", []));
  }

  if (paras.length > 0 && BODY_LEADING_HEADING_RE.test(paras[0])) {
    mechanicalHard.push(
      makeFinding("heading_mismatch", "hard", 1, `正文首行残留章标题：${paras[0].slice(0, 32)}`, [paras[0].slice(0, 42)]),
    );
  }

  const residueQuotes: string[] = [];
  let residueCount = 0;
  for (const re of RESIDUE_PATTERNS) {
    const matches = [...body.matchAll(re)];
    residueCount += matches.length;
    for (const m of matches.slice(0, 2)) {
      if (residueQuotes.length < 4) residueQuotes.push(excerptAround(body, m.index ?? 0, m[0].length));
    }
  }
  if (residueCount > 0) {
    mechanicalHard.push(
      makeFinding("residue", "hard", residueCount, `正文存在 ${residueCount} 处施工残留或乱码字符`, residueQuotes),
    );
  }

  const mdMatches = [...body.matchAll(MARKDOWN_RESIDUE_RE)];
  if (mdMatches.length > 0) {
    mechanicalHints.push(
      makeFinding(
        "markdown_residue",
        "hint",
        mdMatches.length,
        `检测到 ${mdMatches.length} 处 Markdown 粗体/反引号残留`,
        mdMatches.slice(0, 3).map((m) => m[0]),
      ),
    );
  }

  const tailLines = paras.slice(-5);
  const noteLines = tailLines.filter((line) => AUTHOR_NOTE_RE.test(line));
  if (noteLines.length > 0) {
    mechanicalHints.push(
      makeFinding("author_note", "hint", noteLines.length, "正文末尾检测到作者附言或求票语", noteLines.slice(0, 2)),
    );
  }

  if (hanCount > 0 && hanCount < profile.wordBand.lo) {
    mechanicalHints.push(
      makeFinding(
        "chapter_short",
        "hint",
        hanCount,
        `纯汉字 ${hanCount} 字，低于档案区间下限 ${profile.wordBand.lo} 字`,
        [],
      ),
    );
  } else if (hanCount > profile.wordBand.hi) {
    mechanicalHints.push(
      makeFinding(
        "chapter_long",
        "hint",
        hanCount,
        `纯汉字 ${hanCount} 字，高于档案区间上限 ${profile.wordBand.hi} 字`,
        [],
      ),
    );
  }

  // ── Rhythm metrics baseline ──────────────────────────────────────────────
  const paraLens = paras.map((p) => countHan(p));
  const paraCount = paraLens.length;
  const avgParaHan = paraCount > 0 ? paraLens.reduce((a, b) => a + b, 0) / paraCount : 0;
  const paraStd =
    paraCount > 0
      ? Math.sqrt(paraLens.reduce((sum, l) => sum + (l - avgParaHan) ** 2, 0) / paraCount)
      : 0;
  const paraLenCv = avgParaHan > 0 ? Math.round((paraStd / avgParaHan) * 1000) / 1000 : 0;
  const dialogueParas = paras.filter(isDialogueOrPanelPara).length;
  const dialogueParaShare = paraCount > 0 ? Math.round((dialogueParas / paraCount) * 1000) / 1000 : 0;

  const colloqCount = (body.match(COLLOQ_RE) ?? []).length;
  const colloqPerK = Math.round((colloqCount / k) * 10) / 10;

  let semiClassicalCount = 0;
  const semiQuotes: string[] = [];
  for (const term of SEMI_CLASSICAL_TERMS) {
    let idx = 0;
    while (idx <= body.length - term.length) {
      const found = body.indexOf(term, idx);
      if (found === -1) break;
      semiClassicalCount += 1;
      if (semiQuotes.length < 4) semiQuotes.push(term);
      idx = found + term.length;
    }
  }
  const semiClassicalPer10k = hanCount > 0 ? Math.round((semiClassicalCount / (hanCount / 10_000)) * 10) / 10 : 0;

  const exclCount = (body.match(EXCL_RE) ?? []).length;
  const exclPerK = Math.round((exclCount / k) * 10) / 10;

  let hardFlavorCount = 0;
  let watchFlavorCount = 0;
  let syntaxMetrics = {
    narrativeSentenceCount: 0,
    avgNarrativeSentenceHan: 0,
    bareShortSentenceShare: 0,
    avgClauseHan: 0,
  };

  if (wantHygiene && hanCount > 0) {
    const th = CARRIER_THRESHOLDS[profile.carrier];

    // 1. first_order_cliche (>= 2)
    let firstCount = 0;
    const firstQuotes: string[] = [];
    for (const pat of FIRST_ORDER_PATTERNS) {
      const matches = [...body.matchAll(pat.regex)];
      if (matches.length > 0) {
        firstCount += matches.length;
        firstOrderMatchedLabels.push(pat.label);
        for (const m of matches.slice(0, 2)) {
          if (firstQuotes.length < 4) firstQuotes.push(excerptAround(body, m.index ?? 0, m[0].length));
        }
      }
    }
    if (firstCount >= 2) {
      hard.push(
        makeFinding(
          "first_order_cliche",
          "hard",
          firstCount,
          `一阶套话命中 ${firstCount} 处（${firstOrderMatchedLabels.slice(0, 4).join("、")}）`,
          firstQuotes,
        ),
      );
    }

    // 2. ai_tone_density (>= 2 AND >= 1.5/k)
    let aiToneCount = 0;
    const aiToneQuotes: string[] = [];
    for (const pat of AI_TONE_PATTERNS) {
      const matches = [...body.matchAll(pat.regex)];
      aiToneCount += matches.length;
      for (const m of matches.slice(0, 2)) {
        if (aiToneQuotes.length < 4) aiToneQuotes.push(excerptAround(body, m.index ?? 0, m[0].length));
      }
    }
    if (aiToneCount >= 2 && aiToneCount / k >= 1.5) {
      hard.push(
        makeFinding(
          "ai_tone_density",
          "hard",
          aiToneCount,
          `AI 腔命中 ${aiToneCount} 处（${(aiToneCount / k).toFixed(1)}/千字，阈值 ≥1.5）`,
          aiToneQuotes,
        ),
      );
    }

    // 3. second_order_density (weighted >= 2.0 AND >= 3.0/k)
    let secondWeighted = 0;
    let secondRaw = 0;
    const secondQuotes: string[] = [];
    for (const pat of SECOND_ORDER_CLICHES) {
      const matches = [...body.matchAll(pat.regex)];
      if (matches.length > 0) {
        secondRaw += matches.length;
        secondWeighted += matches.length * (pat.weight ?? 1);
        for (const m of matches.slice(0, 2)) {
          if (secondQuotes.length < 4) secondQuotes.push(m[0]);
        }
      }
    }
    if (secondWeighted >= 2.0 && secondWeighted / k >= 3.0) {
      hard.push(
        makeFinding(
          "second_order_density",
          "hard",
          secondRaw,
          `二阶套词加权 ${secondWeighted.toFixed(1)}（${(secondWeighted / k).toFixed(1)}/千字，阈值 ≥3.0）`,
          secondQuotes,
        ),
      );
    }

    // 4. symmetric_cliche (>= 3 AND >= 1.0/k)
    const symMatches = [...body.matchAll(SYMMETRIC_CLICHE_RE)];
    if (symMatches.length >= 3 && symMatches.length / k >= 1.0) {
      hard.push(
        makeFinding(
          "symmetric_cliche",
          "hard",
          symMatches.length,
          `对称排比腔命中 ${symMatches.length} 处（${(symMatches.length / k).toFixed(1)}/千字）`,
          symMatches.slice(0, 3).map((m) => m[0]),
        ),
      );
    }

    // 5. dash_dense (paired dashes >= 3)
    const pairedDashMatches = [...body.matchAll(PAIRED_DASH_RE)];
    if (pairedDashMatches.length >= 3) {
      hard.push(
        makeFinding(
          "dash_dense",
          "hard",
          pairedDashMatches.length,
          `成对破折号夹注 ${pairedDashMatches.length} 对（阈值 ≥3）`,
          pairedDashMatches.slice(0, 3).map((m) => m[0]),
        ),
      );
    }

    // 6. para_brick_wall (paras >= 4 && carrier thresholds)
    let isBrickWall = false;
    if (paraCount >= 4) {
      const longShare = paraLens.filter((l) => l >= th.longLen).length / paraCount;
      const over100Share = paraLens.filter((l) => l > 100).length / paraCount;
      const ge80Share = paraLens.filter((l) => l >= 80).length / paraCount;
      if (
        avgParaHan >= th.brickAvg ||
        longShare >= th.longShare ||
        over100Share >= th.over100Share ||
        ge80Share >= th.ge80Share
      ) {
        isBrickWall = true;
        hard.push(
          makeFinding(
            "para_brick_wall",
            "hard",
            paraCount,
            `砖块长段墙（均段 ${avgParaHan.toFixed(1)} 字，长段占比 ${(longShare * 100).toFixed(0)}%，载体 ${profile.carrier}）`,
            [],
          ),
        );
      }
    }

    // 7. ai_collapsed_name
    const maskedForNames = body.replace(LUCHEN_IDIOM_RE, "□□□□").replace(JIANGUO_PLACE_RE, "□□□");
    const hitNames: string[] = [];
    for (const name of AI_COLLAPSED_NAMES) {
      if (ignoreNames.has(name)) continue;
      if (maskedForNames.includes(name)) hitNames.push(name);
    }
    for (const m of maskedForNames.matchAll(XIAOMAN_NAME_RE)) {
      if (!ignoreNames.has(m[0]) && !hitNames.includes(m[0])) hitNames.push(m[0]);
    }
    if (hitNames.length > 0) {
      hard.push(
        makeFinding(
          "ai_collapsed_name",
          "hard",
          hitNames.length,
          `命中 AI 趋同人名：${hitNames.join("、")}`,
          hitNames,
        ),
      );
    }

    // 8. fourth_wall (>= 1)
    const fwMatches = [...body.matchAll(FOURTH_WALL_RE)];
    if (fwMatches.length > 0) {
      hard.push(
        makeFinding(
          "fourth_wall",
          "hard",
          fwMatches.length,
          `检测到 ${fwMatches.length} 处第四墙或工程章号泄漏`,
          fwMatches.slice(0, 3).map((m) => excerptAround(body, m.index ?? 0, m[0].length)),
        ),
      );
    }

    // ── Track 2 (12 vitality / syntax codes) ─────────────────────────────────
    // 9. para_thick
    if (paraCount >= 4 && !isBrickWall) {
      const thickLim = profile.rhythm === "fast" ? th.thickFast : th.thickSteady;
      if (pyRound(avgParaHan, 1) > thickLim) {
        vitality.push(
          makeFinding(
            "para_thick",
            "vitality",
            paraCount,
            `段均 ${pyRound(avgParaHan, 1)} 字，高于 ${profile.carrier}/${profile.rhythm} 建议线 ${thickLim} 字`,
            [],
          ),
        );
      }
    }

    // 10. colloq_dehydration
    if (hanCount >= 600 && colloqCount / k < 25) {
      vitality.push(
        makeFinding(
          "colloq_dehydration",
          "vitality",
          colloqCount,
          `「的/了/着」仅 ${colloqPerK}/千字（阈值 <25），叙述偏干涩`,
          [],
        ),
      );
    }

    // 11. semi_classical_hardening
    const scCeiling = semiClassicalCeiling(profile.register, profile.genre);
    if (hanCount >= 600 && semiClassicalPer10k > scCeiling) {
      vitality.push(
        makeFinding(
          "semi_classical_hardening",
          "vitality",
          semiClassicalCount,
          `半文言词 ${semiClassicalPer10k}/万字，超出语域 ${profile.register} 上限 ${scCeiling}/万字`,
          [...new Set(semiQuotes)],
        ),
      );
    }

    // 12. low_dialogue_share
    if (hanCount >= 800 && dialogueParaShare < 0.1) {
      vitality.push(
        makeFinding(
          "low_dialogue_share",
          "vitality",
          dialogueParas,
          `对话/交互段占比 ${(dialogueParaShare * 100).toFixed(1)}%（阈值 <10%）`,
          [],
        ),
      );
    }

    // 13. dash_overuse
    const totalDashes = (body.match(ANY_DASH_RE) ?? []).length;
    const dashLimit = profile.register === "translated" ? 5.5 : 3.5;
    if (totalDashes >= 6 && totalDashes / k > dashLimit) {
      vitality.push(
        makeFinding(
          "dash_overuse",
          "vitality",
          totalDashes,
          `破折号共 ${totalDashes} 处（${(totalDashes / k).toFixed(1)}/千字，阈值 >${dashLimit}）`,
          [],
        ),
      );
    }

    // 15. excl_overuse
    if (exclCount >= 22 && exclCount / k > 25) {
      vitality.push(
        makeFinding(
          "excl_overuse",
          "vitality",
          exclCount,
          `感叹号共 ${exclCount} 处（${exclPerK}/千字，阈值 >25）`,
          [],
        ),
      );
    }

    // 16. flavor_clash
    const flavorReport = matchFlavorClashes(body, options?.contract);
    hardFlavorCount = flavorReport.hardCount;
    watchFlavorCount = flavorReport.watchCount;
    if (hardFlavorCount > 0 || watchFlavorCount > 0) {
      const hardTerms = flavorReport.hard.map((h) => `${h.term}×${h.count}`);
      const watchTerms = flavorReport.watch.map((h) => `${h.term}×${h.count}`);
      const quotes = [...flavorReport.hard, ...flavorReport.watch].flatMap((h) => h.quotes).slice(0, 4);
      const parts: string[] = [];
      if (hardTerms.length > 0) parts.push(`硬破味：${hardTerms.join("、")}`);
      if (watchTerms.length > 0) parts.push(`语境复核：${watchTerms.join("、")}`);
      vitality.push(
        makeFinding(
          "flavor_clash",
          hardFlavorCount > 0 && strictFlavor ? "hard" : "vitality",
          hardFlavorCount + watchFlavorCount,
          parts.join("；"),
          quotes,
        ),
      );
    }

    // 17-20. Syntax & ledger probes
    const syntaxResult = probeSyntaxAndLedger(paras, body, { k, register: profile.register });
    syntaxMetrics = syntaxResult.metrics;
    for (const hit of syntaxResult.hits) {
      vitality.push(makeFinding(hit.code, "vitality", hit.count, hit.message, hit.quotes));
    }
  }

  // G32 blocking semantics
  const blocked =
    mechanicalHard.length > 0 ||
    (strict && hard.length > 0) ||
    (strictFlavor && hardFlavorCount > 0);

  return {
    hanCount,
    fanqieCount,
    blocked,
    mechanicalHard,
    mechanicalHints,
    hard,
    vitality,
    firstOrderMatchedLabels,
    hardFlavorCount,
    watchFlavorCount,
    rhythm: {
      carrier: profile.carrier,
      rhythm: profile.rhythm,
      register: profile.register,
      hanCount,
      fanqieCount,
      paragraphCount: paraCount,
      avgParaHan: Math.round(avgParaHan * 10) / 10,
      paraLenCv,
      dialogueParaShare,
      colloqPerK,
      semiClassicalPer10k,
      exclPerK,
      avgNarrativeSentenceHan: syntaxMetrics.avgNarrativeSentenceHan,
      bareShortSentenceShare: syntaxMetrics.bareShortSentenceShare,
      avgClauseHan: syntaxMetrics.avgClauseHan,
    },
  };
}

/**
 * Cross-chapter check for `cliche_cross_repeat` (Track 2, code #14):
 * if the same first-order cliché appears in >= 2 chapters, attach a finding to the last chapter.
 */
export function inspectCrossChapterHygiene(
  chapters: readonly { readonly documentId: string; readonly chapterNo: number; readonly report: ChapterHygieneReport }[],
): ReadonlyMap<string, HygieneFinding> {
  const occurrences = new Map<string, Array<{ readonly documentId: string; readonly chapterNo: number }>>();
  for (const ch of chapters) {
    for (const label of ch.report.firstOrderMatchedLabels) {
      const list = occurrences.get(label) ?? [];
      list.push({ documentId: ch.documentId, chapterNo: ch.chapterNo });
      occurrences.set(label, list);
    }
  }

  const byLastDoc = new Map<string, string[]>();
  for (const [label, list] of occurrences) {
    if (list.length < 2) continue;
    const last = list[list.length - 1];
    const existing = byLastDoc.get(last.documentId) ?? [];
    existing.push(`${label}（${list.length} 章）`);
    byLastDoc.set(last.documentId, existing);
  }

  const result = new Map<string, HygieneFinding>();
  for (const [docId, labels] of byLastDoc) {
    result.set(
      docId,
      makeFinding(
        "cliche_cross_repeat",
        "vitality",
        labels.length,
        `跨章重复一阶套话：${labels.join("、")}`,
        labels,
      ),
    );
  }
  return result;
}
