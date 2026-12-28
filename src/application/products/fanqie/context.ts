import type {
  ChapterVersionDto,
  ContextBundleDto,
  ContextSlotReportDto,
  DeconstructionDto,
  RelatedChapterScoreDto,
  TechniqueCardDto,
  WritingStageBinding,
} from "../../../contracts/workspace-dto.ts";
import {
  DEFAULT_CONTEXT_TUNING,
  countCustomizedContextFields,
  countHan,
  detectCrossChapterEchoes,
  filterHistoricalLines,
  normalizeContextTuning,
  normalizeStageBindings,
  rankRelatedChapters,
  sanitizeCardHeading,
  sanitizeLoreCardForWriter,
  settingsAt,
  stripActStateContract,
  type ChapterEntityMention,
  type RelatedChapterCandidate,
  type RelatedChapterMatch,
  type SettingFact,
} from "../../../domain/fanqie/index.ts";
import { anchor, cid } from "../../../domain/shared/index.ts";
import { searchRelatedChaptersByFts, stmt } from "../../../storage/index.ts";
import {
  buildTaskProtocolSection,
  FANQIE_SYSTEM_KERNEL,
  normalizeCacheText,
  sha256Prefix,
  type LayeredPromptPayload,
} from "../../../workflow/cache-layer.ts";
import { assembleContextBundle, type ContextSlotInput } from "../../../workflow/context-slots.ts";
import { buildFanqieBriefing } from "../../../workflow/prompts/index.ts";
import { estimateTokenCount, WRITER_SYSTEM } from "../../../workflow/writing-budget.ts";
import type { WritingPhase } from "../../../workflow/writing-stages.ts";
import { count, invalid, type DocumentRow, type Input, type WorkspaceContext } from "../../context.ts";
import { chapterVersionOptions, resolveContinuation } from "../../continuation.ts";
import type { ProductGenerationRunner } from "../../product-line.ts";
import {
  buildVolumeMilestoneL2,
  getOrRefreshBookPrefixSnapshot,
  type BookPrefixSnapshotResult,
  type VolumeMilestoneL2Result,
} from "./cache-snapshot.ts";
import { loadProjectControls } from "./controls.ts";
import { loadFlavorContract, loadVoiceSamples } from "./flavor-service.ts";
import { queryTechniqueRecommendations, resolveMountedLibraryForChapter } from "./library.ts";
import { approvedFacts } from "./shared.ts";

export interface FanqieSharedLayeredPrefix {
  readonly l1: BookPrefixSnapshotResult;
  readonly l2: VolumeMilestoneL2Result;
}

export function buildFanqieSharedLayeredPrefix(
  ctx: WorkspaceContext,
  projectId: string,
  row?: DocumentRow,
  options: { readonly readOnly?: boolean } = {},
): FanqieSharedLayeredPrefix {
  const l1 = getOrRefreshBookPrefixSnapshot(ctx, projectId, { readOnly: options.readOnly });
  const l2 = buildVolumeMilestoneL2(ctx, projectId, row);
  return {
    l1,
    l2,
  };
}

/**
 * Composes a 4-Tier LayeredPromptPayload (`L0 + L1 + L2 + L3`) so every Fanqie
 * job kind (writing, micro-rewrite, review, fact-sync, summary, setting, arc-plan)
 * shares the exact same L0+L1+L2 prefix byte-for-byte.
 */
export function buildFanqieLayeredPayload(
  shared: FanqieSharedLayeredPrefix,
  phase: WritingPhase,
  dynamicSections: readonly string[],
  extraDirectives?: string,
): LayeredPromptPayload {
  const tailParts: string[] = [];
  if (shared.l1.pendingDeltaText) {
    tailParts.push(`### 【L1 增量设定补丁（待合入圣经快照）】\n${shared.l1.pendingDeltaText}`);
  }
  for (const section of dynamicSections) {
    const clean = section.trim();
    if (clean) tailParts.push(clean);
  }
  tailParts.push(buildTaskProtocolSection(phase, extraDirectives));

  return {
    systemKernel: FANQIE_SYSTEM_KERNEL,
    bookPrefix: shared.l1.compiledText || undefined,
    bookPrefixSha256: shared.l1.snapshot.prefixSha256 || undefined,
    bookSnapshotVersion: shared.l1.snapshot.version,
    volumePrefix: shared.l2.volumePrefix || undefined,
    volumePrefixSha256: shared.l2.volumePrefixSha256 || undefined,
    dynamicTail: normalizeCacheText(tailParts.join("\n\n")),
  };
}

export function formatTechniquesBlock(
  cards: readonly TechniqueCardDto[],
  stage: WritingStageBinding = "write",
  exampleCharLimit = DEFAULT_CONTEXT_TUNING.techniqueExampleChars,
): string {
  if (cards.length === 0) return "";
  const isReviewLike = stage === "review" || stage === "deslop" || stage === "refine";
  return cards
    .map((card) => {
      const kindTag = card.assetKind === "skill" ? "Skill" : "技法";
      const parts = [`## ${kindTag}：${card.title}（${card.category}）`];
      if (card.triggerWhen) parts.push(`适用场景：${card.triggerWhen}`);
      if (isReviewLike) {
        if (card.constraints) parts.push(`关键审查约束：${card.constraints}`);
        if (card.antiPatterns) parts.push(`禁忌反例：${card.antiPatterns}`);
        if (card.negativeExample) parts.push(`反例警示：\n${card.negativeExample.slice(0, exampleCharLimit)}`);
        if (card.executionSteps) parts.push(`修正要领：${card.executionSteps}`);
      } else {
        if (card.executionSteps) parts.push(`执行步骤：${card.executionSteps}`);
        if (card.positiveExample) parts.push(`正例示范：\n${card.positiveExample.slice(0, exampleCharLimit)}`);
        if (card.constraints) parts.push(`关键约束：${card.constraints}`);
        if (card.antiPatterns) parts.push(`规避反例：${card.antiPatterns}`);
      }
      if (card.references && card.references.length > 0) {
        const sortedRefs = [...card.references].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
        for (const ref of sortedRefs) {
          parts.push(`参考补充 [${ref.path}]：\n${ref.content.slice(0, 1500)}`);
        }
      }
      return parts.join("\n");
    })
    .join("\n\n");
}

function formatDeconstructionsBlock(
  samples: readonly DeconstructionDto[],
  excerptCharLimit = DEFAULT_CONTEXT_TUNING.deconstructionExcerptChars,
): string {
  if (samples.length === 0) return "";
  return samples
    .map((sample) => {
      const parts = [`## 拆书范例：${sample.title}${sample.sourceBook ? `（出处：${sample.sourceBook}）` : ""}`];
      if (sample.hookAnalysis) parts.push(`开篇钩子：${sample.hookAnalysis}`);
      if (sample.conflictBeats) parts.push(`冲突节拍：${sample.conflictBeats}`);
      if (sample.payoffRhythm) parts.push(`爽点节奏：${sample.payoffRhythm}`);
      if (sample.proseNotes) parts.push(`文笔批注：${sample.proseNotes}`);
      if (sample.excerpt) parts.push(`片段节选：\n${sample.excerpt.slice(0, excerptCharLimit)}`);
      return parts.join("\n");
    })
    .join("\n\n");
}

function formatPovBoundaryBlock(
  viewpoint: string | undefined,
  knownFacts: readonly SettingFact[],
  allFacts: readonly SettingFact[],
  loreMetaByFactId: ReadonlyMap<string, { readonly entityName: string; readonly category: string }>,
): string {
  if (!viewpoint) return "";
  const isVisible = (f: SettingFact) => f.visibility !== "backstage" && f.contextMode !== "never";
  const publicAllFacts = allFacts.filter(isVisible);
  const publicKnownFacts = knownFacts.filter(isVisible);
  const knownIds = new Set(publicKnownFacts.map((f) => f.id));
  const lines: string[] = [];

  // Character voice anchor for the active POV character
  const voiceFacts = publicAllFacts.filter((f) => {
    const meta = loreMetaByFactId.get(f.id);
    if (!meta || meta.category !== "character") return false;
    return meta.entityName === viewpoint || (f.aliases ?? []).includes(viewpoint);
  });
  if (voiceFacts.length > 0) {
    lines.push(
      `当前视角人物「${viewpoint}」声线与性格锚点：`,
      ...voiceFacts.slice(0, 3).map((f) => `- ${f.note.slice(0, 160)}`),
    );
  }

  if (publicKnownFacts.length > 0) {
    lines.push(
      `当前视角人物「${viewpoint}」已获知设定（允许直接描写）：`,
      ...publicKnownFacts.map((fact) => {
        const meta = loreMetaByFactId.get(fact.id);
        const label = meta?.entityName ? `${meta.entityName} · ` : "";
        return `- [${fact.id}] ${label}${fact.note}（来源：${fact.source}）`;
      }),
    );
  } else {
    lines.push(`当前视角人物「${viewpoint}」暂无已获知专项设定。`);
  }

  // D1: Only list hidden fact IDs (never entity names) so writer never gets spoiled by names.
  const hiddenEntries = publicAllFacts
    .filter((f) => f.kind !== "agreement" && !knownIds.has(f.id))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((f) => `[${f.id}]`);
  if (hiddenEntries.length > 0) {
    lines.push(
      `【严禁泄露】以下编号对应的设定在当前章节对「${viewpoint}」仍属未知，切勿通过内心独白、旁白识破或对话提前泄露：${hiddenEntries.slice(0, 24).join("、")}`,
    );
  }
  return lines.join("\n");
}

function formatOutlineBlock(
  plan: Input | null,
  title: string,
  order: readonly string[],
  currentChapterNo: number,
): { readonly text: string; readonly strippedLines: number } {
  if (!plan) return { text: `章节标题：${title}`, strippedLines: 0 };
  const lines = [`章节标题：${title}`];
  if (typeof plan.titleDraft === "string" && plan.titleDraft.trim()) lines.push(`拟定章题：${plan.titleDraft.trim()}`);
  if (typeof plan.viewpoint === "string" && plan.viewpoint.trim()) lines.push(`视角人物：${plan.viewpoint.trim()}`);
  if (typeof plan.target === "number") lines.push(`目标字数：${plan.target}`);
  if (typeof plan.coreScene === "string" && plan.coreScene.trim()) lines.push(`核心主戏：${plan.coreScene.trim()}`);
  if (typeof plan.continuation === "string" && plan.continuation.trim()) lines.push(`接续与视角：${plan.continuation.trim()}`);
  if (typeof plan.revealCap === "string" && plan.revealCap.trim()) lines.push(`本章兑现与揭示上限：${plan.revealCap.trim()}`);
  if (typeof plan.closure === "string" && plan.closure.trim()) lines.push(`闭合条件与可见结果：${plan.closure.trim()}`);
  if (typeof plan.entryMode === "string" && plan.entryMode.trim()) lines.push(`首章入场方式：${plan.entryMode.trim()}`);
  if (typeof plan.sceneMethod === "string" && plan.sceneMethod.trim()) lines.push(`临时写法与结束位置：${plan.sceneMethod.trim()}`);
  if (Array.isArray(plan.summonCharacters) && plan.summonCharacters.length > 0) {
    const names = plan.summonCharacters.filter((v): v is string => typeof v === "string" && v.trim().length > 0);
    if (names.length > 0) lines.push(`出场人物：${names.join("、")}`);
  }
  if (Array.isArray(plan.summonRules) && plan.summonRules.length > 0) {
    const rules = plan.summonRules.filter((v): v is string => typeof v === "string" && v.trim().length > 0);
    if (rules.length > 0) lines.push(`动用规则与器物：${rules.join("、")}`);
  }
  if (Array.isArray(plan.prereqDocumentIds) && plan.prereqDocumentIds.length > 0) {
    const prereqLabels = plan.prereqDocumentIds
      .filter((v): v is string => typeof v === "string")
      .map((docId) => {
        const idx = order.indexOf(docId);
        return idx >= 0 ? cid(idx + 1) : docId;
      });
    if (prereqLabels.length > 0) lines.push(`前置章：${prereqLabels.join("、")}`);
  }
  if (typeof plan.lockedFacts === "string" && plan.lockedFacts.trim()) lines.push(`锁定事实：${plan.lockedFacts.trim()}`);
  if (typeof plan.knowledge === "string" && plan.knowledge.trim()) lines.push(`人物知识边界：${plan.knowledge.trim()}`);
  if (plan.sections && typeof plan.sections === "object") {
    for (const [sec, val] of Object.entries(plan.sections as Record<string, unknown>)) {
      if (typeof val === "string" && val.trim()) lines.push(`${sec}：${val}`);
    }
  }
  const filtered = filterHistoricalLines(lines.join("\n"), Math.max(1, currentChapterNo));
  return { text: filtered.text, strippedLines: filtered.strippedLines };
}

function formatRelatedChaptersBlock(matches: readonly RelatedChapterMatch[]): string {
  if (matches.length === 0) return "";
  return matches
    .map((m) => `- 《${m.title}》（${m.reasons.join("；")}）：${m.summary || "（呼应前文线索与知情设定）"}`)
    .join("\n");
}

function collectSemanticQueryTerms(
  row: DocumentRow,
  plan: Input | null,
  instruction: string,
  entityNames: readonly string[],
): string[] {
  const candidates: string[] = [];
  for (const name of entityNames) {
    if ([...name.trim()].length >= 3) candidates.push(name.trim());
  }
  const sources = [
    row.title,
    typeof plan?.lockedFacts === "string" ? plan.lockedFacts : "",
    typeof plan?.knowledge === "string" ? plan.knowledge : "",
    instruction,
  ];
  if (plan?.sections && typeof plan.sections === "object") {
    for (const val of Object.values(plan.sections as Record<string, unknown>)) {
      if (typeof val === "string") sources.push(val);
    }
  }
  for (const src of sources) {
    for (const token of src.split(/[\s，。！？、；：“”‘’（）【】《》,.!?;:()\[\]{}"'/\\]+/)) {
      const clean = token.trim();
      const cps = [...clean];
      if (cps.length >= 3 && cps.length <= 12) {
        candidates.push(clean);
      } else if (cps.length > 12) {
        candidates.push(cps.slice(0, 6).join(""));
      }
    }
  }
  return [...new Set(candidates)].slice(0, 8);
}

export function buildFanqieFrozenContext(
  ctx: WorkspaceContext,
  row: DocumentRow,
  input: Input,
  options: { readonly readOnly?: boolean } = {},
): {
  readonly projectId: string;
  readonly knownAt: { readonly chapterId: string; readonly point: number };
  readonly knownFacts: readonly SettingFact[];
  readonly relatedChapters: readonly RelatedChapterScoreDto[];
  readonly scenario: null;
  readonly contextBundle: ContextBundleDto;
  readonly continuationSource: ChapterVersionDto | null;
} {
  const plan = ctx.planning(row.id);
  const point = input.point === undefined ? 1 : count(input, "point");
  if (point === 0) invalid("point", "positive-integer-required");
  const at = anchor(row.id, point);
  const order = ctx.chapterOrder(row.projectId);
  const continuation = resolveContinuation(ctx, row, input, order);
  const facts = approvedFacts(ctx, row.projectId);
  const viewpoint = typeof plan?.viewpoint === "string" ? plan.viewpoint : undefined;
  const knownFacts = viewpoint ? settingsAt(facts, order, at, viewpoint) : [];

  const controls = loadProjectControls(ctx, row.projectId);
  const tuning = normalizeContextTuning(controls.contextTuning);
  const customizedCount = countCustomizedContextFields(tuning);

  const instruction = typeof input.instruction === "string" ? input.instruction.trim() : "";
  const tokenLimit = typeof input.tokenLimit === "number" && Number.isSafeInteger(input.tokenLimit) && input.tokenLimit > 0
    ? input.tokenLimit
    : tuning.defaultTokenLimit;
  const maxInputTokens = Math.max(512, Math.floor(tokenLimit * tuning.inputBudgetRatio));

  // L1 (Version-Pinned Book Bible) + L2 (Append-Only Volume/Act & Milestone Ledger)
  // Completely decoupled from per-run `tokenLimit` and `stage`!
  const shared = buildFanqieSharedLayeredPrefix(ctx, row.projectId, row, { readOnly: options.readOnly });
  const l1TechSet = new Set(tuning.includeL1BookBible ? shared.l1.projectMountedTechniqueIds : []);
  const l1DeconstructSet = new Set(tuning.includeL1BookBible ? shared.l1.projectMountedDeconstructionIds : []);

  // Targeted author-selected qualitative observations (optional refine / deslop focus)
  const rawObsIds = Array.isArray(input.observationIds)
    ? input.observationIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0)
    : [];
  const selectedObservations = rawObsIds.length > 0
    ? (stmt(ctx.db, `
        SELECT id, dimension, quote, suggestion
        FROM author_chapter_observations
        WHERE document_id = ? AND id IN (${rawObsIds.map(() => "?").join(", ")})
        ORDER BY created_at ASC, id ASC;
      `).all(row.id, ...rawObsIds) as readonly {
        id: string;
        dimension: string;
        quote: string;
        suggestion: string;
      }[])
    : [];
  const defaultStage: WritingStageBinding =
    selectedObservations.length > 0 && selectedObservations.every((obs) => obs.dimension === "ai_slop")
      ? "deslop"
      : selectedObservations.length > 0
        ? "refine"
        : "write";
  const stage: WritingStageBinding = input.stage !== undefined
    ? normalizeStageBindings([input.stage])[0]
    : defaultStage;
  const targetedObsText = selectedObservations
    .map((obs) => `- [${obs.dimension}] ${obs.quote ? `原文「${obs.quote}」 → ` : ""}${obs.suggestion}`)
    .join("\n");

  // Stage-specific / chapter-scoped techniques & deconstructions NOT already pinned in L1 go to L3
  const pacing = typeof input.pacing === "string" ? input.pacing : "";
  const mounted = (tuning.includeTechniques || tuning.includeDeconstructions)
    ? resolveMountedLibraryForChapter(ctx, row, instruction, pacing, stage)
    : { techniques: [], deconstructions: [], autoMatchedIds: [], conflictSkippedIds: [] };
  const allTechniques = tuning.includeTechniques
    ? [...mounted.techniques].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    : [];
  const allDeconstructions = tuning.includeDeconstructions
    ? [...mounted.deconstructions].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    : [];
  const l3Techniques = allTechniques.filter((card) => !l1TechSet.has(card.id) || stage !== "write");
  const l3Deconstructions = allDeconstructions.filter((item) => !l1DeconstructSet.has(item.id));

  // 4D Zero-token related historical chapter recall (outside configured recent window)
  const currentIdx = order.indexOf(row.id);
  const currentChapterNo = currentIdx >= 0 ? currentIdx + 1 : 1;
  const outlineBuilt = formatOutlineBlock(plan, row.title, order, currentChapterNo);
  const foreshadowRows = stmt(ctx.db, `
    SELECT title, planted_chapter_id AS plantedChapterId, target_chapter_id AS targetChapterId, status, note
    FROM author_foreshadows
    WHERE project_id = ? AND status IN ('planted', 'hinted')
    ORDER BY id ASC;
  `).all(row.projectId) as readonly {
    title: string;
    plantedChapterId: string | null;
    targetChapterId: string | null;
    status: string;
    note: string;
  }[];

  let relatedChapters: readonly RelatedChapterMatch[] = [];
  if (tuning.includeRelatedHistory && tuning.relatedHistoryTopK > 0) {
    const chapterRows = stmt(ctx.db, `
      SELECT id AS chapterId, title, summary FROM author_documents WHERE project_id = ?;
    `).all(row.projectId) as readonly RelatedChapterCandidate[];
    const entityMentions = stmt(ctx.db, `
      SELECT document_id AS documentId, entity_name AS entityName, mention_count AS mentionCount
      FROM author_chapter_entities
      WHERE project_id = ?;
    `).all(row.projectId) as readonly ChapterEntityMention[];
    const currentEntityNames = entityMentions
      .filter((entry) => entry.documentId === row.id && entry.mentionCount > 0)
      .map((entry) => entry.entityName);
    const queryTerms = collectSemanticQueryTerms(row, plan, instruction, currentEntityNames);
    const recentAndCurrentIds = currentIdx >= 0
      ? order.slice(Math.max(0, currentIdx - tuning.relatedHistoryRecentExclude), currentIdx + 1)
      : [row.id];
    const ftsMatches = searchRelatedChaptersByFts(ctx.db, {
      projectId: row.projectId,
      queryTerms,
      excludeIds: recentAndCurrentIds,
      limit: Math.max(12, tuning.relatedHistoryTopK * 3),
    });
    const semanticScores = Object.fromEntries(ftsMatches.map((hit) => [hit.documentId, hit.score]));
    relatedChapters = rankRelatedChapters({
      currentChapterId: row.id,
      chapterOrder: order,
      chapters: chapterRows,
      foreshadows: foreshadowRows,
      facts,
      entityMentions,
      viewpoint,
      currentEntityNames,
      currentOutlineText: outlineBuilt.text + "\n" + instruction,
      semanticScores,
      recentWindow: tuning.relatedHistoryRecentExclude,
      topK: tuning.relatedHistoryTopK,
    });
  }

  // Recent unarchived rolling summaries & previous chapter tail
  let prevChapterTail = "";
  const summaryLines: string[] = [];
  if (currentIdx > 0) {
    if (tuning.includePrevTail && tuning.prevTailChars > 0 && continuation?.body) {
      const tail = continuation.body.trimEnd();
      const excerpt = tail.length > tuning.prevTailChars ? `…${tail.slice(-tuning.prevTailChars)}` : tail;
      const versionNote = continuation.source.current ? "" : "（本次接续以上章选定版本为准）";
      prevChapterTail = `《${continuation.source.title}》末尾衔接${versionNote}：\n${excerpt}`;
    }

    if (tuning.includeRollingSummaries && tuning.rollingSummaryCount > 0) {
      const l2Floor = tuning.includeL2VolumeMilestones ? shared.l2.archivedLimit : 0;
      const recentStart = Math.max(l2Floor, currentIdx - tuning.rollingSummaryCount);
      const prevSlice = order.slice(recentStart, currentIdx);
      const getSummary = stmt(ctx.db, "SELECT title, summary FROM author_documents WHERE id = ?;");
      for (const id of prevSlice) {
        if (id === continuation?.source.documentId && !continuation.source.current) continue;
        const ch = getSummary.get(id) as { title: string; summary: string } | undefined;
        if (ch && ch.summary.trim()) {
          summaryLines.push(`- 《${ch.title}》：${ch.summary.trim()}`);
        }
      }
    }
  }

  const loreFullRows = stmt(ctx.db, `
    SELECT fact_id AS factId, entity_name AS entityName, category, value
    FROM author_lore_current WHERE project_id = ?;
  `).all(row.projectId) as readonly { factId: string; entityName: string; category: string; value: string }[];
  const loreMetaByFactId = new Map(
    loreFullRows.map((m) => [m.factId, { entityName: m.entityName, category: m.category }]),
  );

  // Compute beforeHan, historical mode, and publishedCount for G39 briefing & anti-spoiler caps
  const allDocBodies = stmt(ctx.db, `
    SELECT a.id, a.act_id AS actId, r.body
    FROM author_documents a
    LEFT JOIN documents d ON d.document_id = a.id
    LEFT JOIN revisions r ON r.revision_id = d.current_revision_id
    WHERE a.project_id = ?;
  `).all(row.projectId) as readonly { id: string; actId: string | null; body: string | null }[];
  const bodyById = new Map(allDocBodies.map((d) => [d.id, d.body ?? ""]));
  let beforeHan = 0;
  if (currentIdx > 0) {
    for (let i = 0; i < currentIdx; i++) {
      beforeHan += countHan(bodyById.get(order[i]) ?? "");
    }
  }
  const historical =
    currentIdx >= 0
    && order.slice(currentIdx + 1).some((id) => (bodyById.get(id) ?? "").trim().length > 0);
  const maxVisibleCh = historical ? Math.max(1, currentChapterNo - 1) : currentChapterNo;
  const publishedIdx = controls.publishedThroughDocumentId ? order.indexOf(controls.publishedThroughDocumentId) : -1;
  const publishedCount = publishedIdx >= 0 ? publishedIdx + 1 : 0;

  // Voice samples / cold-start L3 slot (G33)
  const flavorDto = loadFlavorContract(ctx, row.projectId);
  const allVoiceSamples = loadVoiceSamples(ctx, row.projectId);
  const visibleVoiceSamples = allVoiceSamples.filter((sample) => {
    if (!sample.sourceDocumentId) return !historical;
    const srcIdx = order.indexOf(sample.sourceDocumentId);
    return srcIdx >= 0 && srcIdx < (currentIdx >= 0 ? currentIdx : order.length);
  });
  let voiceSamplesContent = "";
  if (visibleVoiceSamples.length > 0) {
    voiceSamplesContent = visibleVoiceSamples
      .map((sample, idx) => {
        const srcIdx = sample.sourceDocumentId ? order.indexOf(sample.sourceDocumentId) : -1;
        const srcTag = srcIdx >= 0 ? `来源：${cid(srcIdx + 1)}` : "来源：全书样段";
        const sitTag = sample.situation ? ` · 适用：${sample.situation}` : "";
        return `#### 原生样段 ${idx + 1}（${srcTag}${sitTag}）\n${sample.text}`;
      })
      .join("\n\n");
  } else if (flavorDto.coldStart.trim()) {
    voiceSamplesContent = `#### 冷启动质感锚点\n${flavorDto.coldStart.trim()}`;
  }

  // Exact summon recall L3 slot (G36)
  const summonNames: string[] = [];
  if (Array.isArray(plan?.summonCharacters)) {
    for (const v of plan.summonCharacters) {
      if (typeof v === "string" && v.trim()) summonNames.push(v.trim());
    }
  }
  if (Array.isArray(plan?.summonRules)) {
    for (const v of plan.summonRules) {
      if (typeof v === "string" && v.trim()) summonNames.push(v.trim());
    }
  }
  const uniqueSummons = [...new Set(summonNames)];
  const unresolvedSummons: string[] = [];
  const strippedBlocks: string[] = [];
  if (outlineBuilt.strippedLines > 0) strippedBlocks.push(`章纲未来章号(${outlineBuilt.strippedLines}行)`);
  const summonLines: string[] = [];
  const stripNameNote = (name: string) => name.split(/[（(\s：:—]/u)[0].trim();

  if (uniqueSummons.length > 0) {
    const parsedLoreCards: {
      factId: string;
      entityName: string;
      category: string;
      note: string;
      aliases: readonly string[];
      tier?: string;
    }[] = [];
    for (const loreRow of loreFullRows) {
      try {
        const parsed = JSON.parse(loreRow.value) as SettingFact;
        if (parsed.visibility === "backstage" || parsed.contextMode === "never") continue;
        parsedLoreCards.push({
          factId: loreRow.factId,
          entityName: loreRow.entityName,
          category: loreRow.category,
          note: parsed.note ?? "",
          aliases: parsed.aliases ?? [],
          tier: parsed.tier,
        });
      } catch {
        // Ignore malformed row.
      }
    }

    const matchedFactIds = new Set<string>();
    for (const target of uniqueSummons) {
      const targetBase = stripNameNote(target);
      const matches = parsedLoreCards.filter((card) => {
        if (!card.entityName) return false;
        if (card.entityName === target || card.aliases.includes(target)) return true;
        const cardBase = stripNameNote(card.entityName);
        if (cardBase && targetBase && cardBase === targetBase) return true;
        return card.aliases.some((alias) => stripNameNote(alias) === targetBase);
      });
      if (matches.length === 0) {
        unresolvedSummons.push(sanitizeCardHeading(target, maxVisibleCh));
        continue;
      }
      let anyVisibleCard = false;
      for (const card of matches) {
        if (matchedFactIds.has(card.factId)) {
          anyVisibleCard = true;
          continue;
        }
        const sanitized = sanitizeLoreCardForWriter(card.note, maxVisibleCh);
        if (sanitized.stripped) strippedBlocks.push(`人物底牌:${sanitizeCardHeading(card.entityName, maxVisibleCh)}`);
        if (!sanitized.text.trim()) continue;
        matchedFactIds.add(card.factId);
        anyVisibleCard = true;
        const heading = sanitizeCardHeading(card.entityName, maxVisibleCh);
        const tierBadge = card.tier === "retired" ? "|已退场" : card.tier === "minor" ? "|常驻配角" : "";
        summonLines.push(`- [${card.factId}${tierBadge}] ${heading}（${card.category}）：${sanitized.text}`);
      }
      if (!anyVisibleCard) {
        unresolvedSummons.push(sanitizeCardHeading(target, maxVisibleCh));
      }
    }
    if (unresolvedSummons.length > 0) {
      summonLines.push(`- [点名但无可见资料] ${unresolvedSummons.join("、")}`);
    }
  }
  const summonContent = summonLines.join("\n");

  // Due & overdue foreshadows for current chapter (high-priority L3 slot)
  const staleGap = tuning.staleForeshadowGap;
  const dueForeshadowLines: string[] = [];
  if (tuning.includeDueForeshadows) {
    for (const fs of foreshadowRows) {
      const isDueNow = fs.targetChapterId === row.id;
      const plantedIdx = fs.plantedChapterId ? order.indexOf(fs.plantedChapterId) : -1;
      const gap = plantedIdx >= 0 && currentIdx >= 0 ? currentIdx - plantedIdx : 0;
      const isOverdue = gap >= staleGap;
      if (isDueNow) {
        dueForeshadowLines.push(`- [本章预定回收] ${fs.title}${fs.note ? `：${fs.note}` : ""}`);
      } else if (isOverdue) {
        dueForeshadowLines.push(`- [已超期 ${gap} 章未呼应] ${fs.title}${fs.note ? `：${fs.note}` : ""}`);
      }
    }
  }

  // Recent chapters anti-echo guard (zero-token cross-chapter repetition check)
  const recentBodiesForEcho: string[] = [];
  if (tuning.includeAntiEchoGuard && tuning.antiEchoWindow > 0 && currentIdx > 0) {
    const echoIds = order.slice(Math.max(0, currentIdx - tuning.antiEchoWindow), currentIdx);
    const readEchoBody = stmt(ctx.db, `
      SELECT r.body FROM documents d
      LEFT JOIN revisions r ON r.revision_id = d.current_revision_id
      WHERE d.document_id = ?;
    `);
    for (const prevId of echoIds) {
      const prev = prevId === continuation?.source.documentId
        ? continuation
        : readEchoBody.get(prevId) as { body?: string | null } | undefined;
      if (prev?.body) recentBodiesForEcho.push(prev.body);
    }
  }
  const echoReferenceBody = (row.body && row.body.trim().length > 60)
    ? row.body
    : recentBodiesForEcho.join("\n");
  const antiEchoHits = recentBodiesForEcho.length > 0
    ? detectCrossChapterEchoes(echoReferenceBody, recentBodiesForEcho).slice(0, 6)
    : [];
  const antiEchoContent = antiEchoHits.length > 0
    ? `近 ${tuning.antiEchoWindow} 章高频复读短语（本章请更换动词与意象，避免重复）：${antiEchoHits.map((h) => `「${h.phrase}」(${h.recentCount}次)`).join("、")}`
    : "";

  const activeAct = row.actId
    ? (stmt(ctx.db, `
        SELECT title, goal, arc_goal AS arcGoal, pacing_template AS pacingTemplate,
          motive_matrix AS motiveMatrix, state_contract AS stateContract,
          is_volume_finale AS isVolumeFinale, act_type AS actType
        FROM author_acts WHERE id = ? AND project_id = ?;
      `).get(row.actId, row.projectId) as
        | {
            title: string;
            goal: string;
            arcGoal: string;
            pacingTemplate: string;
            motiveMatrix: string;
            stateContract: string;
            isVolumeFinale: number;
            actType: string;
          }
        | undefined)
    : undefined;
  let actPlanContent = "";
  let actContractStripped = false;
  if (activeAct) {
    let actEndChapterNo = currentChapterNo;
    for (const d of allDocBodies) {
      if (d.actId === row.actId) {
        const idx = order.indexOf(d.id);
        if (idx >= 0 && idx + 1 > actEndChapterNo) actEndChapterNo = idx + 1;
      }
    }
    const actParts: string[] = [
      `当前幕：${activeAct.title}${activeAct.actType ? `（${activeAct.actType}）` : ""}${activeAct.isVolumeFinale ? " [本卷收官幕]" : ""}`,
    ];
    const actGoalText = activeAct.arcGoal || activeAct.goal;
    if (actGoalText) actParts.push(`- 幕目标：${actGoalText}`);
    if (activeAct.pacingTemplate) actParts.push(`- 幕节奏：${activeAct.pacingTemplate}`);
    if (activeAct.motiveMatrix.trim()) actParts.push(`- 三方私心矩阵：\n${activeAct.motiveMatrix.trim()}`);
    if (activeAct.stateContract.trim()) {
      const contractText = activeAct.stateContract.trim();
      const prefixed = /^\s*[-*•]\s*(?:幕初|状态变更合同|幕末变化)/u.test(contractText)
        ? contractText
        : `- 幕初→幕末状态变更合同：\n  ${contractText.split(/\r?\n/u).join("\n  ")}`;
      actParts.push(prefixed);
    }
    const stripped = stripActStateContract(actParts.join("\n"), actEndChapterNo, currentChapterNo);
    actPlanContent = stripped.text;
    actContractStripped = stripped.contractStripped;
    if (actContractStripped) strippedBlocks.push("幕末状态变更合同");
  }

  const focusParts: string[] = [];
  if (tuning.includeCurrentFocus) {
    if (controls.currentFocus) focusParts.push(controls.currentFocus);
    if (activeAct && !actPlanContent) {
      const actGoalText = activeAct.arcGoal || activeAct.goal;
      focusParts.push(
        `当前幕：${activeAct.title}${activeAct.pacingTemplate ? `（节奏：${activeAct.pacingTemplate}）` : ""}${actGoalText ? ` · 目标：${actGoalText}` : ""}`,
      );
    }
  }
  const focusContent = focusParts.join("\n");

  // L3 Dynamic Slots — L1 and L2 are immutable prefix layers never trimmed by `tokenLimit`.
  const disabledSlotIds = new Set<string>();
  if (!tuning.includePovBoundary) disabledSlotIds.add("povBoundary");
  if (!tuning.includeDueForeshadows) disabledSlotIds.add("dueForeshadows");
  if (!tuning.includeAntiEchoGuard || tuning.antiEchoWindow === 0) disabledSlotIds.add("antiEchoGuard");
  if (!tuning.includeTechniques || tuning.maxActiveTechniques === 0) disabledSlotIds.add("chapterTechniques");
  if (!tuning.includeDeconstructions || tuning.maxActiveDeconstructions === 0) disabledSlotIds.add("chapterDeconstructions");
  if (!tuning.includeCurrentFocus) disabledSlotIds.add("currentFocus");
  if (!tuning.includeRelatedHistory || tuning.relatedHistoryTopK === 0) disabledSlotIds.add("relatedHistory");
  if (!tuning.includeRollingSummaries || tuning.rollingSummaryCount === 0) disabledSlotIds.add("rollingSummaries");
  if (!tuning.includePrevTail || tuning.prevTailChars === 0) disabledSlotIds.add("prevTail");

  const l3Slots: readonly ContextSlotInput[] = [
    ...(tuning.includeL1BookBible && shared.l1.pendingDeltaText
      ? [
          {
            id: "l1DeltaPatch",
            label: "L1 增量设定补丁（未合入圣经快照）",
            group: "dynamic" as const,
            tier: "l3" as const,
            priority: "high" as const,
            content: shared.l1.pendingDeltaText,
            maxShare: 0.14,
          },
        ]
      : []),
    ...(voiceSamplesContent
      ? [
          {
            id: "voiceSamples",
            label: visibleVoiceSamples.length > 0
              ? `原生样段（${visibleVoiceSamples.length} 段）`
              : "冷启动质感锚点",
            group: "dynamic" as const,
            tier: "l3" as const,
            priority: "high" as const,
            content: voiceSamplesContent,
            maxShare: 0.14,
          },
        ]
      : []),
    ...(actPlanContent
      ? [
          {
            id: "actPlan",
            label: actContractStripped ? "当幕计划（已剥离幕末合同）" : "当幕计划",
            group: "dynamic" as const,
            tier: "l3" as const,
            priority: "high" as const,
            content: actPlanContent,
            maxShare: 0.12,
          },
        ]
      : []),
    ...(summonContent
      ? [
          {
            id: "summon",
            label: `章纲点名召唤（${uniqueSummons.length} 项）`,
            group: "dynamic" as const,
            tier: "l3" as const,
            priority: "high" as const,
            content: summonContent,
            maxShare: 0.16,
          },
        ]
      : []),
    {
      id: "povBoundary",
      label: viewpoint ? `L3 视角知情边界「${viewpoint}」` : "L3 视角知情边界",
      group: "dynamic",
      tier: "l3",
      priority: "high",
      content: tuning.includePovBoundary
        ? formatPovBoundaryBlock(viewpoint, knownFacts, facts, loreMetaByFactId)
        : "",
      maxShare: 0.2,
    },
    ...(dueForeshadowLines.length > 0 || !tuning.includeDueForeshadows
      ? [
          {
            id: "dueForeshadows",
            label: `本期到期与超期伏笔（${dueForeshadowLines.length}）`,
            group: "dynamic" as const,
            tier: "l3" as const,
            priority: "high" as const,
            content: dueForeshadowLines.join("\n"),
            maxShare: 0.1,
          },
        ]
      : []),
    ...(antiEchoContent || disabledSlotIds.has("antiEchoGuard")
      ? [
          {
            id: "antiEchoGuard",
            label: `近 ${tuning.antiEchoWindow} 章去重与防复读护栏`,
            group: "dynamic" as const,
            tier: "l3" as const,
            priority: "medium" as const,
            content: antiEchoContent,
            maxShare: 0.08,
          },
        ]
      : []),
    ...(l3Techniques.length > 0 || disabledSlotIds.has("chapterTechniques")
      ? [
          {
            id: "chapterTechniques",
            label: `阶段与本章技法（${stage} · 上限 ${tuning.maxActiveTechniques}）`,
            group: "dynamic" as const,
            tier: "l3" as const,
            priority: "medium" as const,
            content: formatTechniquesBlock(l3Techniques, stage, tuning.techniqueExampleChars),
            maxShare: 0.18,
          },
        ]
      : []),
    ...(l3Deconstructions.length > 0 || disabledSlotIds.has("chapterDeconstructions")
      ? [
          {
            id: "chapterDeconstructions",
            label: `本章挂载拆书范本（上限 ${tuning.maxActiveDeconstructions}）`,
            group: "dynamic" as const,
            tier: "l3" as const,
            priority: "optional" as const,
            content: formatDeconstructionsBlock(l3Deconstructions, tuning.deconstructionExcerptChars),
            maxShare: 0.14,
          },
        ]
      : []),
    {
      id: "currentFocus",
      label: "当前写作焦点与卷弧目标",
      group: "dynamic",
      tier: "l3",
      priority: "high",
      content: focusContent,
      maxShare: 0.1,
    },
    {
      id: "outline",
      label: "本章章纲与约束",
      group: "dynamic",
      tier: "l3",
      priority: "critical",
      content: outlineBuilt.text,
    },
    {
      id: "relatedHistory",
      label: `相关远期历史章召回（Top ${tuning.relatedHistoryTopK}）`,
      group: "dynamic",
      tier: "l3",
      priority: "medium",
      content: formatRelatedChaptersBlock(relatedChapters),
      maxShare: 0.16,
    },
    {
      id: "rollingSummaries",
      label: `近期窗口前文摘要（近 ${tuning.rollingSummaryCount} 章）`,
      group: "dynamic",
      tier: "l3",
      priority: "optional",
      content: summaryLines.join("\n"),
      maxShare: 0.18,
      trimMode: "head",
    },
    {
      id: "prevTail",
      label: `上一章末尾衔接段（${tuning.prevTailChars} 字）`,
      group: "dynamic",
      tier: "l3",
      priority: "medium",
      content: prevChapterTail,
      maxShare: 0.2,
      trimMode: "head",
    },
    {
      id: "activeDraft",
      label: "当前章工作稿正文",
      group: "dynamic",
      tier: "l3",
      priority: "critical",
      content: row.body ?? "",
    },
    ...(targetedObsText
      ? [
          {
            id: "targetedObservations",
            label: "作者勾选的定向修改意见",
            group: "dynamic" as const,
            tier: "l3" as const,
            priority: "high" as const,
            content: targetedObsText,
          },
        ]
      : []),
    {
      id: "instruction",
      label: "本轮写作指令",
      group: "dynamic",
      tier: "l3",
      priority: "critical",
      content: instruction,
    },
  ];

  const effectiveBookPrefix = tuning.includeL1BookBible ? shared.l1.compiledText : "";
  const effectiveVolumePrefix = tuning.includeL2VolumeMilestones ? shared.l2.volumePrefix : "";
  const l1Tokens = tuning.includeL1BookBible ? shared.l1.snapshot.tokenCount : 0;
  const l2Tokens = tuning.includeL2VolumeMilestones ? shared.l2.tokenCount : 0;
  const l3Budget = Math.max(512, maxInputTokens - l1Tokens - l2Tokens);
  const assembledL3 = assembleContextBundle({
    slots: l3Slots,
    maxInputTokens: l3Budget,
    activeTechniqueIds: allTechniques.map((t) => t.id),
    activeDeconstructionIds: allDeconstructions.map((d) => d.id),
  });

  const reportedL3Slots: ContextSlotReportDto[] = assembledL3.report.slots.map((slot) =>
    disabledSlotIds.has(slot.id)
      ? { ...slot, rawTokens: 0, includedTokens: 0, status: "disabled" }
      : slot,
  );

  const briefingMode =
    stage === "review" ? "review" : stage === "deslop" ? "deslop" : stage === "refine" ? "refine" : "write";
  const hasOutline = Boolean(
    plan
    && (
      (typeof plan.coreScene === "string" && plan.coreScene.trim())
      || (plan.sections && typeof plan.sections === "object" && Object.values(plan.sections as Record<string, unknown>).some((v) => typeof v === "string" && v.trim()))
    ),
  );
  const extraDirective = buildFanqieBriefing({
    chapterNo: currentChapterNo,
    beforeHan,
    mode: briefingMode,
    pacingTier: controls.pacingTier,
    carrier: controls.carrier,
    register: controls.register,
    chapterWords: controls.chapterWords,
    targetLength: typeof plan?.target === "number" ? plan.target : null,
    entryMode: typeof plan?.entryMode === "string" && plan.entryMode.trim() ? plan.entryMode.trim() : controls.entryMode,
    hasOutline,
    hasSamples: visibleVoiceSamples.length > 0,
    historical,
    publishedCount,
  });
  const protocolFooter = buildTaskProtocolSection(stage === "refine" ? "refine" : "write", extraDirective);
  const dynamicTail = normalizeCacheText(
    [assembledL3.dynamicTail, protocolFooter].filter(Boolean).join("\n\n"),
  );
  const l3Tokens = estimateTokenCount(dynamicTail);
  const l0Tokens = estimateTokenCount(FANQIE_SYSTEM_KERNEL);
  const prefixTokens = l1Tokens + l2Tokens;
  const totalEstimatedTokens = prefixTokens + l3Tokens;
  const combinedPrefix = [FANQIE_SYSTEM_KERNEL, effectiveBookPrefix, effectiveVolumePrefix]
    .filter(Boolean)
    .join("\n\n===\n\n");
  const prefixSha256 = sha256Prefix(combinedPrefix);
  const estimatedCacheableRatio = Math.round(((l0Tokens + prefixTokens) / Math.max(1, l0Tokens + totalEstimatedTokens)) * 1000) / 1000;

  const prefixSlots: ContextSlotReportDto[] = [
    {
      id: "l1BookBible",
      label: `L1 全书圣经快照 v${shared.l1.snapshot.version}`,
      group: "prefix",
      tier: "l1",
      priority: "critical",
      rawTokens: l1Tokens,
      includedTokens: l1Tokens,
      status: !tuning.includeL1BookBible ? "disabled" : l1Tokens > 0 ? "included" : "empty",
    },
    {
      id: "l2VolumeMilestones",
      label: shared.l2.archivedLimit > 0
        ? `L2 卷幕与前 ${shared.l2.archivedLimit} 章里程碑`
        : "L2 卷幕与活跃伏笔账本",
      group: "prefix",
      tier: "l2",
      priority: "high",
      rawTokens: l2Tokens,
      includedTokens: l2Tokens,
      status: !tuning.includeL2VolumeMilestones ? "disabled" : l2Tokens > 0 ? "included" : "empty",
    },
  ];

  const stablePrefix = [effectiveBookPrefix, effectiveVolumePrefix].filter(Boolean).join("\n\n===\n\n");

  return {
    projectId: row.projectId,
    knownAt: at,
    knownFacts,
    relatedChapters,
    scenario: null,
    continuationSource: continuation?.source ?? null,
    contextBundle: {
      stablePrefix,
      bookPrefix: effectiveBookPrefix,
      bookPrefixSha256: tuning.includeL1BookBible ? shared.l1.snapshot.prefixSha256 : "",
      bookSnapshotVersion: shared.l1.snapshot.version,
      volumePrefix: effectiveVolumePrefix,
      volumePrefixSha256: tuning.includeL2VolumeMilestones ? shared.l2.volumePrefixSha256 : "",
      dynamicTail,
      report: {
        maxInputTokens,
        totalEstimatedTokens,
        prefixTokens,
        dynamicTokens: l3Tokens,
        l1Tokens,
        l2Tokens,
        l3Tokens,
        l1Version: shared.l1.snapshot.version,
        l1DirtyCount: shared.l1.snapshot.dirtyMutations,
        l1DirtyThreshold: tuning.l1DirtyThreshold,
        l1Budget: shared.l1.snapshot.budgetTokens,
        contextCustomizedCount: customizedCount,
        prefixSha256,
        l2Sha256: tuning.includeL2VolumeMilestones ? shared.l2.volumePrefixSha256 : "",
        estimatedCacheableRatio,
        dueForeshadowCount: dueForeshadowLines.length,
        antiEchoPhraseCount: antiEchoHits.length,
        autoMatchedTechniqueIds: mounted.autoMatchedIds,
        conflictSkippedTechniqueIds: mounted.conflictSkippedIds,
        overBudget: totalEstimatedTokens > maxInputTokens,
        slots: [...prefixSlots, ...reportedL3Slots],
        activeTechniqueIds: allTechniques.map((t) => t.id),
        activeDeconstructionIds: allDeconstructions.map((d) => d.id),
        unresolvedSummons,
        strippedBlocks,
        actContractStripped,
        briefingSummary: extraDirective.split("\n")[0] ?? "",
      },
    },
  };
}

export function previewContext(ctx: WorkspaceContext, row: DocumentRow, input: Input) {
  if (row.product !== "fanqie") invalid("documentId", "chapter-required");
  const pacing = typeof input.pacing === "string" ? input.pacing : "";
  const instruction = typeof input.instruction === "string" ? input.instruction : "";
  const stage = input.stage !== undefined ? normalizeStageBindings([input.stage])[0] : undefined;
  return ctx.read(() => {
    const built = buildFanqieFrozenContext(ctx, row, input, { readOnly: true });
    const controls = loadProjectControls(ctx, row.projectId);
    const contextTuning = normalizeContextTuning(controls.contextTuning);
    const recommendations = queryTechniqueRecommendations(ctx, row, pacing, instruction, stage).slice(0, 8);
    const includeText = input.includeText === true;
    return {
      knownAt: built.knownAt,
      knownFactsCount: built.knownFacts.length,
      continuationSource: built.continuationSource,
      previousChapterVersions: chapterVersionOptions(ctx, row),
      report: built.contextBundle.report,
      relatedChapters: built.relatedChapters,
      recommendations,
      contextTuning,
      defaultContextTuning: DEFAULT_CONTEXT_TUNING,
      customizedCount: countCustomizedContextFields(contextTuning),
      ...(includeText
        ? {
            stablePrefix: built.contextBundle.stablePrefix,
            bookPrefix: built.contextBundle.bookPrefix,
            volumePrefix: built.contextBundle.volumePrefix,
            dynamicTail: built.contextBundle.dynamicTail,
          }
        : {}),
    };
  });
}

/**
 * Fanqie single-shot generation runner using the 4-Tier Prompt Cache Ladder
 * (`L0 Shared Kernel` + `L1 Book Bible` + `L2 Volume Milestones` + `L3 Tail`).
 */
export function createFanqieGenerationRunner(): ProductGenerationRunner {
  return async ({ caller, run }) => {
    let prompt = run.frozenInput;
    let layered: LayeredPromptPayload | undefined;
    let system = WRITER_SYSTEM;
    try {
      const parsed = JSON.parse(run.frozenInput) as {
        projectId?: string;
        contextBundle?: ContextBundleDto;
      };
      if (parsed.contextBundle) {
        const bundle = parsed.contextBundle;
        const tail = bundle.dynamicTail || "";
        const joined = [bundle.stablePrefix, tail].filter(Boolean).join("\n\n---\n\n");
        if (joined.trim()) {
          prompt = joined;
          system = FANQIE_SYSTEM_KERNEL;
          layered = {
            systemKernel: FANQIE_SYSTEM_KERNEL,
            bookPrefix: bundle.bookPrefix ?? (bundle.stablePrefix || undefined),
            bookPrefixSha256: bundle.bookPrefixSha256,
            bookSnapshotVersion: bundle.bookSnapshotVersion,
            volumePrefix: bundle.volumePrefix || undefined,
            volumePrefixSha256: bundle.volumePrefixSha256,
            dynamicTail: tail,
          };
        }
      }
    } catch {
      // Fallback to raw frozenInput if non-JSON.
    }
    const body = await caller.complete({
      phase: "write",
      system,
      prompt,
      layered,
    });
    return { body, tokens: caller.usedTokens() };
  };
}
