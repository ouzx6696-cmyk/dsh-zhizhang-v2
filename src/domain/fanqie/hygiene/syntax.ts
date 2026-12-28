// Four Track-2 syntax & ledger probes (G26):
// telegraph_staccato, report_list_style, mech_swap_repeat, ledger_in_prose.

import { countHan, type RegisterTier } from "../book-profile.ts";
import type { HygieneCode } from "./rules.ts";

export interface SyntaxProbeHit {
  readonly code: HygieneCode;
  readonly track: 2;
  readonly message: string;
  readonly count: number;
  readonly quotes: readonly string[];
}

export interface SyntaxProbeMetrics {
  readonly narrativeSentenceCount: number;
  readonly avgNarrativeSentenceHan: number;
  readonly bareShortSentenceShare: number;
  readonly avgClauseHan: number;
}

export interface SyntaxProbeResult {
  readonly hits: readonly SyntaxProbeHit[];
  readonly metrics: SyntaxProbeMetrics;
}

const DIALOGUE_QUOTE_RE = /“[^”\n]*”|「[^」\n]*」|『[^』\n]*』|"[^"\n]*"/gu;
const ONOMATOPOEIA_RE = /^(?:咚|砰|哐|咔嚓|啪|哗啦|轰|唰|叮|铛|咯吱|嗡|滋啦|滴答|嘀嗒|嘎吱|噗通|咕咚|沙沙|嗒嗒|呼啦|咔哒|哐当){1,4}$/u;
const COUNT_BEAT_RE = /^(?:一|二|三|四|五|六|七|八|九|十|三二一|一二三|\d+)(?:秒|步|下|声|息)?$/u;
const SENTENCE_TERMINAL_SPLIT_RE = /[。！？]+/u;
const CLAUSE_SPLIT_RE = /[，,、；;：:。！？]+/u;
const SINGLE_DASH_HALF_RE = /^[^—\n]{2,18}——[^—\n]{1,16}[。！？]?$/u;

// Report / list style patterns
const BULLET_LINE_RE = /^(?:[-*•·]|[0-9一二三四五六七八九十]+[、.．)）]|第[一二三四五六七八九十]+[点条步项]?[，,、：:])/u;
const SUMMARY_WORD_RE = /(?:综上所述|总而言之|归纳起来|总结来说|核心原因如下|原因有三|有以下几点|如下几点|主要有三|换句话说|也就是说)/gu;
const INLINE_LABEL_LIST_RE = /(?:第一[点条步项]?[，,：:][^。！？\n]{2,30}第二[点条步项]?[，,：:]|其一[，,：:][^。！？\n]{2,30}其二[，,：:]|首先[，,：:][^。！？\n]{2,30}其次[，,：:]|一方面[，,：:][^。！？\n]{2,30}另一方面[，,：:])/gu;
const TIME_COLON_RE = /\d{1,2}[:：]\d{2}/gu;
const DUNHAO_CHAIN_RE = /[^，,。！？；;\n]{1,10}(?:、[^，,。！？；;\n]{1,10}){3,}/gu;

// Mechanical swap repeat (4 construction groups in narration)
const MECH_SWAP_GROUPS: readonly { readonly name: string; readonly regex: RegExp }[] = [
  { name: "一下X了", regex: /一下[\u4e00-\u9fff]{1,3}了/gu },
  { name: "顿了顿/沉默一瞬", regex: /(?:顿了顿|沉默了?一瞬|停顿了?一瞬|静了?一瞬|愣了?一瞬)/gu },
  { name: "微微/轻轻一X", regex: /(?:微微|轻轻|缓缓|淡淡)一[\u4e00-\u9fff]/gu },
  { name: "机械微动作口癖", regex: /(?:皱了皱眉|抿了抿唇|垂下眼眸|收回目光|抬眸看|移开视线|扯了扯嘴角|眯了眯眼)/gu },
];

// Ledger in prose (outside dialogue quotes)
const LEDGER_ACTION_RE = /(?:入账|出账|扣减|扣除|结余|余额|余粮|库存(?:剩余|还有|增加|减少)|折合|共计|合计|净赚|净亏|剩余(?:银两|铜钱|灵石|积分|经验|金币|粮食))/gu;
const LEDGER_ACCOUNTING_RE = /(?:[+-]\s*\d+|(?:剩余|结余|库存|总计|合计|净赚|余额)[^\n。！？]{0,8}\d+(?:\.\d+)?(?:两|文|斤|石|枚|点|元|块|万|千|百)?)/gu;

function stripDialogue(text: string): string {
  return text.replace(DIALOGUE_QUOTE_RE, " ");
}

function isDialogueParagraph(para: string): boolean {
  const trimmed = para.trim();
  return (
    trimmed.startsWith("“") ||
    trimmed.startsWith("「") ||
    trimmed.startsWith("『") ||
    trimmed.startsWith("\"") ||
    trimmed.startsWith("【")
  );
}

function isDialogueLeadIn(para: string, nextPara: string | undefined): boolean {
  if (!nextPara) return false;
  const trimmed = para.trim();
  if (/[：:]$/u.test(trimmed)) return true;
  const quoteIdx = nextPara.indexOf("“");
  if (quoteIdx >= 0 && quoteIdx < 12 && countHan(trimmed) <= 14) return true;
  const cornerIdx = nextPara.indexOf("「");
  if (cornerIdx >= 0 && cornerIdx < 12 && countHan(trimmed) <= 14) return true;
  return false;
}

export function probeSyntaxAndLedger(
  paras: readonly string[],
  body: string,
  opts: { readonly k: number; readonly register: RegisterTier },
): SyntaxProbeResult {
  const hits: SyntaxProbeHit[] = [];
  const k = Math.max(opts.k, 0.2);

  // ── 1. telegraph_staccato ────────────────────────────────────────────────
  const narrativeSentenceLens: number[] = [];
  const bareShortQuotes: string[] = [];
  let bareShortCount = 0;
  let consecShortS = 0;
  let threeShortRuns = 0;
  let consecFragP = 0;
  let fragParaRuns = 0;

  let totalClauses = 0;
  let totalClauseHan = 0;
  let shortClauseCount = 0;
  let fourShortClauseRuns = 0;
  let singleDashHalfCount = 0;
  const singleDashQuotes: string[] = [];

  for (let i = 0; i < paras.length; i += 1) {
    const para = paras[i];
    const nextPara = paras[i + 1];

    if (isDialogueParagraph(para) || isDialogueLeadIn(para, nextPara)) {
      consecFragP = 0;
      consecShortS = 0;
      continue;
    }

    const narr = stripDialogue(para).trim();
    const narrHan = countHan(narr);
    if (narrHan === 0) {
      consecFragP = 0;
      continue;
    }

    // Fragment paragraph check (<=10 Han)
    if (narrHan <= 10 && !ONOMATOPOEIA_RE.test(narr.replace(/[。！？…]+$/u, "")) && !COUNT_BEAT_RE.test(narr.replace(/[。！？…]+$/u, ""))) {
      consecFragP += 1;
      if (consecFragP === 3) {
        fragParaRuns += 1;
      }
    } else {
      consecFragP = 0;
    }

    // Single-dash half sentence check
    if (SINGLE_DASH_HALF_RE.test(narr) && !/——[^——\n]+——/u.test(narr)) {
      singleDashHalfCount += 1;
      if (singleDashQuotes.length < 3) singleDashQuotes.push(narr.slice(0, 42));
    }

    // Sentences & clauses
    const rawSentences = narr.split(SENTENCE_TERMINAL_SPLIT_RE);
    for (const rawS of rawSentences) {
      const s = rawS.trim();
      const sHan = countHan(s);
      if (sHan === 0) continue;
      if (ONOMATOPOEIA_RE.test(s) || COUNT_BEAT_RE.test(s)) {
        consecShortS = 0;
        continue;
      }
      narrativeSentenceLens.push(sHan);

      const isBareShort = sHan <= 7 && !/[，,；;：:]/u.test(s);
      if (isBareShort) {
        bareShortCount += 1;
        consecShortS += 1;
        if (bareShortQuotes.length < 3) bareShortQuotes.push(s);
        if (consecShortS === 3) {
          threeShortRuns += 1;
        }
      } else {
        consecShortS = 0;
      }

      const rawClauses = s.split(CLAUSE_SPLIT_RE);
      let cRun = 0;
      for (const rawC of rawClauses) {
        const cHan = countHan(rawC);
        if (cHan === 0) continue;
        totalClauses += 1;
        totalClauseHan += cHan;
        if (cHan <= 4) {
          shortClauseCount += 1;
          cRun += 1;
          if (cRun === 4) {
            fourShortClauseRuns += 1;
          }
        } else {
          cRun = 0;
        }
      }
    }
  }

  const narrCount = narrativeSentenceLens.length;
  const avgNarrHan = narrCount > 0 ? narrativeSentenceLens.reduce((a, b) => a + b, 0) / narrCount : 0;
  const bareShortShare = narrCount > 0 ? bareShortCount / narrCount : 0;
  const avgClauseHan = totalClauses > 0 ? totalClauseHan / totalClauses : 0;
  const shortClauseShare = totalClauses > 0 ? shortClauseCount / totalClauses : 0;
  const singleDashLimit = opts.register === "translated" ? 4 : 2;

  const telegraphBySentences =
    narrCount >= 12 &&
    ((avgNarrHan < 13 && bareShortShare >= 0.3) ||
      (bareShortShare >= 0.38 && threeShortRuns >= 2) ||
      threeShortRuns >= 3 ||
      fragParaRuns >= 3);
  const telegraphByClauses =
    fourShortClauseRuns >= 2 ||
    (totalClauses >= 20 && avgClauseHan < 5.5 && shortClauseShare >= 0.4);
  const telegraphByDash =
    singleDashHalfCount >= 3 && singleDashHalfCount / k >= singleDashLimit;

  if (telegraphBySentences || telegraphByClauses || telegraphByDash) {
    hits.push({
      code: "telegraph_staccato",
      track: 2,
      count: Math.max(threeShortRuns, fragParaRuns, fourShortClauseRuns, singleDashHalfCount, bareShortCount),
      message: `电报腔/碎句连砸（叙句均长 ${avgNarrHan.toFixed(1)} 字，裸短句 ${(bareShortShare * 100).toFixed(0)}%，连三短句 ${threeShortRuns} 处）`,
      quotes: [...bareShortQuotes, ...singleDashQuotes].slice(0, 3),
    });
  }

  // ── 2. report_list_style ─────────────────────────────────────────────────
  let bulletLines = 0;
  let nonDialogueEndColons = 0;
  const reportQuotes: string[] = [];

  for (const para of paras) {
    const trimmed = para.trim();
    if (BULLET_LINE_RE.test(trimmed)) {
      bulletLines += 1;
      if (reportQuotes.length < 3) reportQuotes.push(trimmed.slice(0, 42));
    }
    if (!isDialogueParagraph(trimmed)) {
      const noTime = trimmed.replace(TIME_COLON_RE, "");
      if (/[：:]\s*$/u.test(noTime)) {
        nonDialogueEndColons += 1;
        if (reportQuotes.length < 3) reportQuotes.push(trimmed.slice(0, 42));
      }
    }
  }

  const narrBody = stripDialogue(body);
  const summaryMatches = [...narrBody.matchAll(SUMMARY_WORD_RE)];
  const inlineLabelMatches = [...narrBody.matchAll(INLINE_LABEL_LIST_RE)];
  const dunhaoMatches = [...narrBody.matchAll(DUNHAO_CHAIN_RE)];

  for (const m of [...inlineLabelMatches, ...summaryMatches, ...dunhaoMatches].slice(0, 3)) {
    if (reportQuotes.length < 3) reportQuotes.push(m[0].slice(0, 42));
  }

  const bulletAndSummary = bulletLines + summaryMatches.length;
  const strongReportSignal =
    bulletLines >= 1 || inlineLabelMatches.length >= 1 || summaryMatches.length >= 1;
  const compositeReportScore =
    bulletLines * 2 +
    summaryMatches.length * 2 +
    inlineLabelMatches.length * 3 +
    nonDialogueEndColons +
    dunhaoMatches.length;

  const isReportStyle =
    (bulletLines >= 1 && summaryMatches.length >= 1 && bulletAndSummary >= 2) ||
    bulletLines >= 2 ||
    inlineLabelMatches.length >= 2 ||
    (nonDialogueEndColons >= 3 && nonDialogueEndColons / k >= 0.6) ||
    (dunhaoMatches.length >= 3 && dunhaoMatches.length / k >= 0.8) ||
    (compositeReportScore >= 6 && strongReportSignal);

  if (isReportStyle) {
    hits.push({
      code: "report_list_style",
      track: 2,
      count: Math.max(bulletAndSummary, inlineLabelMatches.length, nonDialogueEndColons, dunhaoMatches.length),
      message: `汇报清单腔/总结腔（分点 ${bulletLines}、总结词 ${summaryMatches.length}、句内标签 ${inlineLabelMatches.length}、顿号串 ${dunhaoMatches.length}）`,
      quotes: reportQuotes.slice(0, 3),
    });
  }

  // ── 3. mech_swap_repeat ──────────────────────────────────────────────────
  const triggeredGroups: string[] = [];
  const mechQuotes: string[] = [];
  let maxMechCount = 0;

  for (const group of MECH_SWAP_GROUPS) {
    const matches = [...narrBody.matchAll(group.regex)];
    if (matches.length >= 5 && matches.length / k >= 3) {
      triggeredGroups.push(`${group.name}×${matches.length}`);
      maxMechCount = Math.max(maxMechCount, matches.length);
      for (const m of matches.slice(0, 2)) {
        if (mechQuotes.length < 3) mechQuotes.push(m[0]);
      }
    }
  }

  if (triggeredGroups.length > 0) {
    hits.push({
      code: "mech_swap_repeat",
      track: 2,
      count: maxMechCount,
      message: `机械微动作/构式复读：${triggeredGroups.join("、")}`,
      quotes: mechQuotes,
    });
  }

  // ── 4. ledger_in_prose ───────────────────────────────────────────────────
  const ledgerActions = [...narrBody.matchAll(LEDGER_ACTION_RE)];
  const ledgerAccounting = [...narrBody.matchAll(LEDGER_ACCOUNTING_RE)];

  if (
    ledgerActions.length >= 2 ||
    ledgerAccounting.length >= 2 ||
    (ledgerActions.length >= 1 && ledgerAccounting.length >= 1)
  ) {
    const quotes: string[] = [];
    for (const m of [...ledgerActions, ...ledgerAccounting]) {
      const idx = m.index ?? 0;
      const snippet = narrBody.slice(Math.max(0, idx - 8), Math.min(narrBody.length, idx + m[0].length + 12)).replace(/\s+/gu, " ").trim();
      if (snippet && quotes.length < 3) quotes.push(snippet);
    }
    hits.push({
      code: "ledger_in_prose",
      track: 2,
      count: ledgerActions.length + ledgerAccounting.length,
      message: `正文记账流水（叙述中记账词 ${ledgerActions.length} 处、核算句 ${ledgerAccounting.length} 处）`,
      quotes,
    });
  }

  return {
    hits,
    metrics: {
      narrativeSentenceCount: narrCount,
      avgNarrativeSentenceHan: Math.round(avgNarrHan * 10) / 10,
      bareShortSentenceShare: Math.round(bareShortShare * 1000) / 1000,
      avgClauseHan: Math.round(avgClauseHan * 10) / 10,
    },
  };
}
