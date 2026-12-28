// Writing prompts shared by the host and product workflows.
//
// Shared by the fallback unified job kernel and product-line workflows;
// re-exported from `../writing-budget.ts`.

export const WRITER_SYSTEM =
  "你是织章的候选稿写作者。根据给定的作者要求、风味契约、原生样段与冻结输入写作。只返回候选正文（不要章号标题、不要写法说明、不要自检文字）。前 100 字内承接上章具体后果，篇幅优先给「最贵的一场戏」，维持人物知识边界与锁定设定，落稿前静默自检：主戏是否闭合、人物是否活、流水是否留后台、气口是否自然、章末是否有推力。";

const RHYTHM_DIRECTIVES: Readonly<Record<string, string>> = {
  fast: "【节奏阀门：快爽】首屏切入交锋，首章小收获，几乎每章留一口显性回报，首幕收获压过代价；对白利落，推进干脆。",
  steady: "【节奏阀门：稳推】每段新事实至少排除一种可能或改变一个人的行动；兼顾推进与人物弧光，章末落点清晰。",
  slow: "【节奏阀门：慢燃】先让读者挂念人物处境，日常里出破例，以信息揭示与关系移动推进，章尾点出牵动谁。",
  layered: "【节奏阀门：叠档】快线当幕结账、慢线跨幕铺展；连续高压 2–3 章后安排一次善后、分赃或微摩擦换气。",
};

const ENTRY_MODE_DIRECTIVES: Readonly<Record<string, string>> = {
  direct_hook: "【首章入场：直球脑洞段子开】前 100–250 字亮出反常设定与当前具体麻烦，让陌生读者一眼看清人物在办什么事。",
  cold_open: "【首章入场：奇观或反常冷切入】直接从反常现场起笔，先用动作与实物压出局面，再顺势带出身份与利害。",
  revenge_fast: "【首章入场：极速血仇重生开】前 200 字亮出即时危局与时间差筹码，立刻进入第一轮止损或反制。",
  contrast_daily: "【首章入场：伪日常与世情反差开】从具体生计与人情细节起笔，在日常流程里撕开第一道破例或反常。",
};

function normalizeBriefingRhythm(raw?: string): string {
  const value = (raw ?? "").trim().toLowerCase();
  if (value === "快爽" || value === "fast") return "fast";
  if (value === "慢燃" || value === "slow") return "slow";
  if (value === "叠档" || value === "layered") return "layered";
  if (value === "稳推" || value === "steady") return "steady";
  return "";
}

export interface FanqieBriefingInput {
  readonly chapterNo?: number;
  readonly beforeHan?: number;
  readonly mode?: "write" | "review" | "refine" | "deslop";
  readonly pacingTier?: string;
  readonly carrier?: string;
  readonly register?: string;
  readonly chapterWords?: string;
  readonly targetLength?: number | null;
  readonly entryMode?: string;
  readonly hasOutline?: boolean;
  readonly hasSamples?: boolean;
  readonly historical?: boolean;
  readonly publishedCount?: number;
}

/** Builds structured Fanqie writing briefing (G39: 4-tier rhythm, opening 3 chapters & <20k Han focus, carrier/register/word target, role discipline). */
export function buildFanqieBriefing(params: FanqieBriefingInput): string {
  const lines: string[] = [];
  const mode = params.mode ?? "write";
  const chapterNo = params.chapterNo ?? 0;
  const beforeHan = params.beforeHan ?? 0;
  const rhythmKey = normalizeBriefingRhythm(params.pacingTier);

  const metaParts: string[] = [];
  if (chapterNo > 0) metaParts.push(`目标：第 ${chapterNo} 章`);
  metaParts.push(`模式：${mode === "review" ? "审稿" : mode === "deslop" ? "去 AI 味" : mode === "refine" ? "微创精修" : "写作"}`);
  if (params.carrier) metaParts.push(`载体：${params.carrier}`);
  if (params.register) metaParts.push(`语域：${params.register}`);
  if (params.publishedCount && params.publishedCount > 0) metaParts.push(`已发前 ${params.publishedCount} 章（严禁回改已发区）`);
  lines.push(`【写作简报】${metaParts.join(" · ")}`);

  if (rhythmKey && RHYTHM_DIRECTIVES[rhythmKey]) {
    lines.push(RHYTHM_DIRECTIVES[rhythmKey]);
  }

  if (mode === "write") {
    if (chapterNo === 1) {
      lines.push("【黄金首章任务】把核心承诺演成可见结果（首用或藏锋都要有硬结果）；首屏 250–300 字让陌生读者看清这人在干什么、卡在哪、凭什么特别；严禁大段纯设定旁白灌输。");
      if (params.entryMode && ENTRY_MODE_DIRECTIVES[params.entryMode]) {
        lines.push(ENTRY_MODE_DIRECTIVES[params.entryMode]);
      }
    } else if (chapterNo === 2) {
      lines.push("【第二章任务】前 100 字内承接第一章留下的具体后果，并换一种用法或切入更紧一层阻力，不可原地复读。");
    } else if (chapterNo === 3) {
      lines.push("【第三章任务】前 100 字内承接上章后果，本章撞上第一道真实边界或收下第一笔硬账，坐实追读承诺。");
    } else if (chapterNo > 3 && beforeHan < 20000) {
      lines.push("【前两万字焦点】每章给出一个可复述的递增回报；维持至少两层期待同时在场；累计约 1 万字前立住中期硬死线；换场景或换地图必须带旧人旧账，压力落到具体实物上。");
    } else if (chapterNo > 1) {
      lines.push("【连载续写焦点】前 100 字内接住上章留下的具体后果；篇幅优先给本章最贵的一场正面交手，收尾落在真实变化或新问题上。");
    }
  } else if (mode === "review") {
    lines.push("【审稿焦点】先按追读循环标出第一处让人想划走的位置（原句 + 读者在等什么 + 实际损失），并标出一处必须留住的好戏；对照 20 码卫生底线与风味契约提出定点修改建议。");
  } else if (mode === "deslop") {
    lines.push("【去 AI 味幅度】保持 85%–95% 原文结构与推进节奏（改动 5%–15%），只清除套话、AI 腔、破味词与机械句法，不推翻原剧情。");
  } else if (mode === "refine") {
    lines.push("【微创四刀幅度】允许改动 15%–30%（能动一处就收手）：后台保真正文去账、理顺句法气口、补足场景实物肌理、强化潜台词对白。");
  }

  if (params.targetLength && params.targetLength > 0) {
    const minLen = Math.round(params.targetLength * 0.85);
    const maxLen = Math.round(params.targetLength * 1.15);
    lines.push(`【目标篇幅】生成目标控制在 ${minLen}–${maxLen} 字（基准约 ${params.targetLength} 字${params.chapterWords ? `，全书档位 ${params.chapterWords}` : ""}），确保主戏完整且不注水。`);
  } else if (params.chapterWords) {
    lines.push(`【目标篇幅】参照全书章长配置 ${params.chapterWords} 纯汉字（生成控制在基准 ±15% 内），确保场景完整不注水。`);
  }

  if (params.historical) {
    lines.push("【历史视角提醒】当前处于回写早章模式，上下文已按目标章前过滤；写作时另行核对切勿带入后章信息或时间暗示。");
  }
  if (params.hasOutline === false && mode === "write") {
    lines.push("【轻纲提示】本章尚未填写完整章纲，请紧贴当前幕目标与上章尾段后果推进，避免擅自展开远期支线。");
  }
  if (chapterNo > 3 && params.hasSamples === false && mode === "write") {
    lines.push("【声线提示】前三章之后建议从已定稿正文锁入 2–3 段原生样段，以稳定全书叙事气口。");
  }
  if (mode === "write") {
    lines.push("【角色门禁】主笔阶段只依据已注入的公开设定、当幕可见计划与召唤卡写作，不引用未揭底牌、构盘底稿或审改反例。");
  }

  return lines.join("\n");
}

/** Backward-compatible wrapper around `buildFanqieBriefing`. */
export function buildFanqieWritingDirective(params: {
  readonly pacingTier?: string;
  readonly isGoldenThree?: boolean;
  readonly targetLength?: number | null;
}): string {
  return buildFanqieBriefing({
    chapterNo: params.isGoldenThree ? 1 : undefined,
    pacingTier: params.pacingTier,
    targetLength: params.targetLength,
    mode: "write",
  });
}

/** Autopilot Stage 1: Beat-First scene beat sheet planner (strict JSON, B64 + backward compatible). */
export const BEAT_PLAN_SYSTEM =
  "你是织章长篇节拍规划编辑。在动笔写正文前，请围绕本章「最贵的一场戏」设计追读循环四拍（期待/阻力/选择/兑现与新问题）及 3–5 个具体场景节拍（beats），明确冲突推进、人物动作/对白重心、揭示上限、闭合条件、需要规避的视角越权点与章末落点。严禁违反已锁定设定。只返回 JSON，键为：openingHook（开篇承接方案）、coreScene（对象，含 expectation/resistance/choice/payoff/newProblem）、beats（数组，每项含 index/scene/conflict/turn/targetChars）、revealCap（本章揭示上限）、closure（闭合条件）、endingHook（章末落点设计）、povCaution（视角知情注意事项，字符串数组）。";

/** Autopilot / Quality v2 Stage 4: Surgical paragraph-level patch refiner (strict JSON, D4). */
export const SURGICAL_PATCH_SYSTEM =
  "你是织章外科手术式段落精修编辑。你将收到按段落编号（[P1], [P2]…）标记的章节正文，以及需要修复的问题段落清单（含 20 码卫生诊断与修法边界、定性审稿意见）。去 AI 味时改动控制在 5%–15%（保留 85%–95% 原文）；常规微创精修改动控制在 15%–30%，能动一处就收手，不要改动未出现问题的段落。牢记保留边界（如故事内真实典籍引用、完整证据链段落、五类合法极短句）。严禁违背已锁定设定与视角边界。只返回 JSON，键为：patches（数组，每项含 paragraphIndex（整数，对应 [P?] 编号）、reason（简短修改原因）、replacement（替换后的该段完整正文，不含 [P?] 前缀））。";

/** Non-standard material normalization & re-ingestion extractor (strict JSON). */
export const MATERIAL_NORMALIZE_SYSTEM =
  "你是织章非标准材料标准化提炼引擎。请将作者上传的杂乱设定文档、大纲笔记或草稿/正文切片，提炼为织章标准长篇工程结构（卷/幕/章节、标准化动态设定含别名与知情时间线、伏笔清单、全书指南针）。严禁覆盖或篡改已有已锁定设定（locked=true）或已定稿章节（state=final）。只返回 JSON，键为：authorIntent（可选字符串）、currentFocus（可选字符串）、pacingTier（可选快爽/稳推/慢燃/叠档）、genreTags（可选字符串数组）、chapters（数组，每项含 volumeTitle/actTitle/title/state[planned|drafting|drafted]/summary/body/viewpoint）、lore（数组，每项含 factId/category/entityName/note/aliases/lockedSuggested/effectiveChapterTitle/knownBy）、foreshadows（数组，每项含 title/status/plantedChapterTitle/targetChapterTitle/note）、warnings（字符串数组）。";

export const QA_SYSTEM =
  "你是头条稿件质检编辑。核对事实需证据，检查结构、标题正文一致性与风险，不把未核实内容视为已核实。只返回 JSON，键为 overall（0–100整数）、passed（布尔）、fails（字符串数组）和 hardGates（字符串数组）。";

export const DECONSTRUCT_EXTRACT_SYSTEM =
  "你是织章长篇拆书分析助手。请先从兑现处倒读样章（读者何时察觉机会、谁被蒙在鼓里、对手凭何自认稳赢、哪步翻盘、谁的损失证明换手、引出何新问题），再提取结构化拆书字段，仅作为待作者确认的提案。只返回 JSON，键为 title、sourceBook、genre、pacing（快爽/稳推/慢燃/叠档或空）、tags（字符串数组）、hookAnalysis、conflictBeats、payoffRhythm、proseNotes。";

export const TECHNIQUE_EXTRACT_SYSTEM =
  "你是织章写作技法提炼助手。根据给定片段或拆书笔记提炼可复用的叙事技法卡片提案。只返回 JSON，键为 title、category（opening/hook/conflict/dialogue/atmosphere/foreshadow/pacing/cliffhanger/narrative）、pacing、sceneTags（字符串数组）、triggerWhen、executionSteps、constraints、antiPatterns、positiveExample（可选正例片段）、negativeExample（可选反例片段）、conflictGroup（可选互斥组名）。";

export const SETTING_EXTRACT_SYSTEM =
  "你是织章动态设定与伏笔提取助手。仅从给定章节正文与已有设定中提取新增或变更的人物/物品/地点/势力/规则与伏笔线索，全部作为待作者审阅的提案，不改动已锁定设定。只返回 JSON，键为 settings（数组，每项含 factId/category/entityName/note/point/people）与 foreshadows（数组，每项含 title/factId/status/note）。";

export const SUMMARY_DRAFT_SYSTEM =
  "你是织章章节摘要助手。将给定章节浓缩为 120–240 字的客观剧情滚动摘要，保留时间线、出场核心人物与关键状态变化。只返回 JSON，键为 summary（字符串）。";

/**
 * Continuity memory-sync prompt (FQ-10 & FQ-20):
 * - `newFacts` omits `factId` (server assigns unique `fq-<uuid>` to prevent collisions);
 * - `updates` explicitly targets existing `factId` from `existingLoreHints`;
 * - `retiredFacts` supports expiring/invalidating facts with `effectiveTo`.
 */
export const FACT_SYNC_SYSTEM =
  "你是织章长篇连贯性记忆同步助手。仅根据给定章节的正文变更片段与已有设定/伏笔清单，提取设定增量，全部作为待作者确认的提案，严禁修改已锁定设定。只返回 JSON，键为：newFacts（全新设定数组，不要填写 factId，由服务端生成，每项含 category/entityName/note/point/people/quote，可选 aliases 字符串数组）、updates（更新已有设定的数组，必须引用已有清单中的 factId，每项含 factId/note/point/people/quote）、retiredFacts（已失效或撤回的旧设定数组，每项含 factId/point/reason）、knownFromUpdates（角色知情时间线更新数组，每项含 factId/character/point）、foreshadowUpdates（伏笔状态更新数组，每项含 id/title/factId/status/note）和 summaryDraft（可选章节摘要字符串）。";

export const CHAPTER_REVIEW_SYSTEM =
  "你是织章长篇定性审稿编辑。请先按「追读循环」找出第一处让人想划走的首要问题（role='primary'，写清读者在等什么与实际损失），再标出一处必须留住的好戏（role='keep'，说明它靠什么起效），最后围绕连续性(continuity)、人物不OOC(ooc)、节奏(pacing)、伏笔(foreshadow)、文风(style)与卫生去味(ai_slop，参照 20 码与七类语境病灶)补充其余观察条目（role='minor'）。每条必须附带原文精确摘句(quote)与具体修改建议(suggestion)，不直接改写全文。只返回 JSON，键为 observations（数组，每项含 role[primary|keep|minor]/dimension/severity/quote/suggestion）。";

/** Rolling arc planning prompt with explicit JSON field contract (FQ-23). */
export const ARC_PLAN_SYSTEM =
  "你是织章长篇卷幕滚动规划助手。结合全书指南针(authorIntent)、当前写作焦点与已写章节摘要，为刚写完或进行中的幕生成客观摘要（起因、核心兑现、实际后果、下一幕由来），并规划下一幕与更新后的近1-3章写作焦点，不替作者擅自定稿。只返回 JSON，键严格为：actSummary（当前幕客观摘要字符串）、nextActTitle（下一幕标题）、nextActGoal（下一幕核心目标）、nextActSummary（下一幕梗概）、pacingTemplate（节奏模板，如快爽/稳推/慢燃/叠档及说明）与 currentFocus（更新后的近1-3章写作焦点）。";

export const SELECTION_REWRITE_SYSTEM =
  "你是织章正文局部片段精修助手。严格遵守人物视角知情边界、已锁定设定、风味契约与给定写作技法，结合前后文仅改写作者选中的正文片段。只返回改写后的该片段正文，不要重复前后文，不要添加引号或解释说明。";
