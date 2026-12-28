import { randomUUID } from "node:crypto";
import { ContractError } from "../../../contracts/errors.ts";
import { QA_REFINEMENT_LIMIT } from "../../../contracts/protected-rules.ts";
import type {
  AutopilotAdoptionPolicy,
  AutopilotAutonomyMode,
  AutopilotBatchDto,
  AutopilotBatchStatus,
  AutopilotPauseReasonDto,
  AutopilotRedLineKind,
  AutopilotScope,
  AutopilotStepDto,
  AutopilotStepKind,
} from "../../../contracts/workspace-dto.ts";
import {
  applyParagraphPatches,
  diagnoseChapterOffline,
  settingsAt,
  splitChapterParagraphs,
  type HiddenFactHint,
  type ParagraphPatchInput,
} from "../../../domain/fanqie/index.ts";
import { anchor } from "../../../domain/shared/index.ts";
import { stmt, type SqliteParameter } from "../../../storage/index.ts";
import { FANQIE_SYSTEM_KERNEL } from "../../../workflow/cache-layer.ts";
import { assertStageOutput, WRITING_STAGE_IDS, type SingleShotLlmCaller } from "../../../workflow/writing-stages.ts";
import { count, invalid, optionalText, refuse, requiredRow, text, type DocumentRow, type Input, type WorkspaceContext } from "../../context.ts";
import { previousChapter, resolveContinuation } from "../../continuation.ts";
import { stageDraftCandidate } from "../../draft-candidate.ts";
import { buildFanqieFrozenContext, buildFanqieLayeredPayload, buildFanqieSharedLayeredPrefix } from "./context.ts";
import { loadProjectControls } from "./controls.ts";
import { insertObservationsBatch, loadSlopConfig } from "./diagnostics.ts";
import { inspectBodyHygiene } from "./hygiene-service.ts";
import { recordTechniqueOutcome } from "./library.ts";
import { createManualProposal } from "./proposal-decide.ts";
import { approvedFacts, assertFanqieProject } from "./shared.ts";

const DEFAULT_TOKEN_BUDGET = 60_000;
const QUALITY_TARGET_SCORE = 74;
const QUALITY_REDLINE_FLOOR = 68;
const MAX_CONSECUTIVE_ERRORS = 2;

interface BatchRow {
  readonly id: string;
  readonly projectId: string;
  readonly scope: AutopilotScope;
  readonly autonomyMode: AutopilotAutonomyMode;
  readonly adoptionPolicy: AutopilotAdoptionPolicy;
  readonly status: AutopilotBatchStatus;
  readonly chapterIdsJson: string;
  readonly currentChapterIndex: number;
  readonly currentStep: AutopilotStepKind | null;
  readonly tokenBudget: number;
  readonly tokensSpent: number;
  readonly refineRoundsUsed: number;
  readonly provider: string;
  readonly model: string;
  readonly pauseReasonJson: string | null;
  readonly writingOptionsJson: string | null;
  readonly preBatchRevisionsJson: string;
  readonly createdAt: number;
  readonly updatedAt: number;
}

const BATCH_COLS = `
  id, project_id AS projectId, scope, autonomy_mode AS autonomyMode,
  adoption_policy AS adoptionPolicy, status, chapter_ids_json AS chapterIdsJson,
  current_chapter_index AS currentChapterIndex, current_step AS currentStep,
  token_budget AS tokenBudget, tokens_spent AS tokensSpent,
  refine_rounds_used AS refineRoundsUsed, provider, model,
  pause_reason_json AS pauseReasonJson, pre_batch_revisions_json AS preBatchRevisionsJson,
  writing_options_json AS writingOptionsJson, created_at AS createdAt, updated_at AS updatedAt
`;

const STEP_COLS = `
  id, batch_id AS batchId, document_id AS documentId, chapter_title AS chapterTitle,
  step_kind AS stepKind, round, status, input_revision_id AS inputRevisionId,
  output_revision_id AS outputRevisionId, score_before AS scoreBefore, score_after AS scoreAfter,
  tokens_used AS tokensUsed, cache_hit_rate AS cacheHitRate, summary, error, created_at AS createdAt
`;

function safeJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function parseJsonPayload(raw: string): Record<string, unknown> {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*|\s*```$/giu, "").trim();
  const parsed = JSON.parse(cleaned) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Expected JSON object payload");
  }
  return parsed as Record<string, unknown>;
}

function loadBatchSteps(ctx: WorkspaceContext, batchId: string): AutopilotStepDto[] {
  return stmt(ctx.db, `
    SELECT ${STEP_COLS} FROM author_autopilot_steps
    WHERE batch_id = ? ORDER BY created_at ASC, rowid ASC;
  `).all(batchId) as AutopilotStepDto[];
}

function loadBatchCandidates(
  ctx: WorkspaceContext, batchId: string, chapterIds: readonly string[],
): AutopilotBatchDto["candidates"] {
  return stmt(ctx.db, `
    SELECT document_id AS documentId, id AS runId, candidate_id AS candidateId, base_revision_id AS baseRevisionId, state
    FROM author_runs
    WHERE document_id IN (SELECT value FROM json_each(?)) AND candidate_id IS NOT NULL
      AND CASE WHEN json_valid(frozen_input) THEN
        json_extract(frozen_input, '$.batchId') = ? END
    ORDER BY rowid;
  `).all(JSON.stringify(chapterIds), batchId) as AutopilotBatchDto["candidates"];
}

function mapBatchRow(ctx: WorkspaceContext, row: BatchRow, includeDetails = true): AutopilotBatchDto {
  const chapterIds = safeJson<string[]>(row.chapterIdsJson, []);
  return {
    id: row.id,
    projectId: row.projectId,
    scope: row.scope === "multi_chapter" ? "multi_chapter" : "single_chapter",
    autonomyMode: row.autonomyMode === "chapter_gate" ? "chapter_gate" : "redline_pause",
    adoptionPolicy: row.adoptionPolicy === "candidate_only" ? "candidate_only" : "working_draft_snapshot",
    status: row.status,
    chapterIds,
    currentChapterIndex: row.currentChapterIndex,
    currentStep: row.currentStep,
    tokenBudget: row.tokenBudget,
    tokensSpent: row.tokensSpent,
    refineRoundsUsed: row.refineRoundsUsed,
    provider: row.provider,
    model: row.model,
    pauseReason: safeJson<AutopilotPauseReasonDto | null>(row.pauseReasonJson, null),
    preBatchRevisions: safeJson<Record<string, string | null>>(row.preBatchRevisionsJson, {}),
    candidates: includeDetails && row.adoptionPolicy === "candidate_only" ? loadBatchCandidates(ctx, row.id, chapterIds) : [],
    steps: includeDetails ? loadBatchSteps(ctx, row.id) : [],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function recordStep(
  ctx: WorkspaceContext,
  step: Omit<AutopilotStepDto, "id" | "createdAt">,
): AutopilotStepDto {
  const id = randomUUID();
  const now = Date.now();
  ctx.atomic(() => {
    stmt(ctx.db, `
      INSERT INTO author_autopilot_steps (
        id, batch_id, document_id, chapter_title, step_kind, round, status,
        input_revision_id, output_revision_id, score_before, score_after,
        tokens_used, cache_hit_rate, summary, error, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
    `).run(
      id,
      step.batchId,
      step.documentId,
      step.chapterTitle,
      step.stepKind,
      step.round,
      step.status,
      step.inputRevisionId,
      step.outputRevisionId,
      step.scoreBefore,
      step.scoreAfter,
      step.tokensUsed,
      step.cacheHitRate,
      step.summary,
      step.error,
      now,
    );
  });
  return { ...step, id, createdAt: now };
}

function updateBatchState(
  ctx: WorkspaceContext,
  batchId: string,
  patch: {
    readonly status?: AutopilotBatchStatus;
    readonly currentChapterIndex?: number;
    readonly currentStep?: AutopilotStepKind | null;
    readonly tokensSpent?: number;
    readonly refineRoundsUsed?: number;
    readonly pauseReason?: AutopilotPauseReasonDto | null;
  },
): void {
  ctx.atomic(() => {
    const sets: string[] = ["updated_at = ?"];
    const args: SqliteParameter[] = [Date.now()];
    if (patch.status !== undefined) { sets.push("status = ?"); args.push(patch.status); }
    if (patch.currentChapterIndex !== undefined) { sets.push("current_chapter_index = ?"); args.push(patch.currentChapterIndex); }
    if (patch.currentStep !== undefined) { sets.push("current_step = ?"); args.push(patch.currentStep); }
    if (patch.tokensSpent !== undefined) { sets.push("tokens_spent = ?"); args.push(patch.tokensSpent); }
    if (patch.refineRoundsUsed !== undefined) { sets.push("refine_rounds_used = ?"); args.push(patch.refineRoundsUsed); }
    if (patch.pauseReason !== undefined) {
      sets.push("pause_reason_json = ?");
      args.push(patch.pauseReason ? JSON.stringify(patch.pauseReason) : null);
    }
    args.push(batchId);
    stmt(ctx.db, `UPDATE author_autopilot_batches SET ${sets.join(", ")} WHERE id = ?;`).run(...args);
  });
}

/** Creates and persists a new Tiered Autonomous Writing batch. */
export function createAutopilotBatch(ctx: WorkspaceContext, input: Input): AutopilotBatchDto {
  const projectId = text(input, "projectId");
  assertFanqieProject(ctx, projectId);

  const scope: AutopilotScope = input.scope === "multi_chapter" ? "multi_chapter" : "single_chapter";
  const autonomyMode: AutopilotAutonomyMode = input.autonomyMode === "chapter_gate" ? "chapter_gate" : "redline_pause";
  const adoptionPolicy: AutopilotAdoptionPolicy =
    input.adoptionPolicy === "candidate_only" ? "candidate_only" : "working_draft_snapshot";
  const tokenBudget = input.tokenBudget !== undefined ? Math.max(4_000, count(input, "tokenBudget")) : DEFAULT_TOKEN_BUDGET;
  const provider = optionalText(input, "provider") ?? "";
  const model = optionalText(input, "model") ?? "";

  let chapterIds: string[] = [];
  if (Array.isArray(input.chapterIds) && input.chapterIds.length > 0) {
    chapterIds = [...new Set(input.chapterIds.map((id) => String(id).trim()).filter(Boolean))];
  } else if (typeof input.documentId === "string" && input.documentId.trim()) {
    chapterIds = [input.documentId.trim()];
  } else {
    invalid("chapterIds", "at-least-one-chapter-required");
  }
  if (scope === "single_chapter" && chapterIds.length > 1) {
    chapterIds = [chapterIds[0]];
  }
  if (chapterIds.length > 20) {
    invalid("chapterIds", "max-20-chapters-per-batch");
  }

  return ctx.atomic(() => {
    const preBatchRevisions: Record<string, string | null> = {};
    for (const docId of chapterIds) {
      const doc = ctx.document(docId);
      if (doc.projectId !== projectId || doc.product !== "fanqie") {
        invalid("chapterIds", "chapter-not-in-project");
      }
      if (doc.state === "final") {
        invalid("chapterIds", "cannot-autopilot-final-chapter");
      }
      preBatchRevisions[docId] = doc.revisionId;
    }

    const previousVersionId = optionalText(input, "previousVersionId");
    if (previousVersionId) resolveContinuation(ctx, ctx.document(chapterIds[0]), { previousVersionId });
    const writingOptions = JSON.stringify({ instruction: optionalText(input, "instruction") ?? "", previousVersionId });
    const id = randomUUID();
    const now = Date.now();
    stmt(ctx.db, `
      INSERT INTO author_autopilot_batches (
        id, project_id, scope, autonomy_mode, adoption_policy, status,
        chapter_ids_json, current_chapter_index, current_step,
        token_budget, tokens_spent, refine_rounds_used,
        provider, model, pause_reason_json, pre_batch_revisions_json,
        writing_options_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'running', ?, 0, 'beat_plan', ?, 0, 0, ?, ?, NULL, ?, ?, ?, ?);
    `).run(
      id,
      projectId,
      scope,
      autonomyMode,
      adoptionPolicy,
      JSON.stringify(chapterIds),
      tokenBudget,
      provider,
      model,
      JSON.stringify(preBatchRevisions),
      writingOptions,
      now,
      now,
    );

    ctx.event(projectId, "chapter", "autopilot.batch.created", {
      batchId: id,
      scope,
      autonomyMode,
      adoptionPolicy,
      chapterCount: chapterIds.length,
    });

    const row = stmt(ctx.db, `SELECT ${BATCH_COLS} FROM author_autopilot_batches WHERE id = ?;`).get(id) as BatchRow;
    return mapBatchRow(ctx, row);
  });
}

export function listAutopilotBatches(ctx: WorkspaceContext, input: Input): AutopilotBatchDto[] {
  const projectId = text(input, "projectId");
  assertFanqieProject(ctx, projectId);
  return ctx.read(() => {
    const rows = stmt(ctx.db, `
      SELECT ${BATCH_COLS} FROM author_autopilot_batches
      WHERE project_id = ? ORDER BY updated_at DESC, rowid DESC LIMIT ?;
    `).all(projectId, input.limit === undefined ? 20 : Math.min(20, count(input, "limit"))) as BatchRow[];
    const requested = optionalText(input, "detailBatchId");
    const detailed = rows.find(({ id }) => id === requested)?.id ?? rows[0]?.id;
    return rows.map((row) => mapBatchRow(ctx, row, input.includeHistoryDetails !== false || row.id === detailed));
  });
}

export function getAutopilotBatch(ctx: WorkspaceContext, input: Input): AutopilotBatchDto {
  const batchId = text(input, "batchId");
  return ctx.read(() => {
    const row = requiredRow<BatchRow>(
      stmt(ctx.db, `SELECT ${BATCH_COLS} FROM author_autopilot_batches WHERE id = ?;`).get(batchId),
      "autopilot_batch",
      batchId,
    );
    return mapBatchRow(ctx, row);
  });
}

export function pauseAutopilotBatch(ctx: WorkspaceContext, input: Input): AutopilotBatchDto {
  const batchId = text(input, "batchId");
  const existing = getAutopilotBatch(ctx, { batchId });
  if (existing.status === "running") {
    setAutopilotPause(ctx, existing, "manual_pause", "已暂停。继续时从当前章重新开始。");
  }
  return getAutopilotBatch(ctx, { batchId });
}

function setAutopilotPause(
  ctx: WorkspaceContext,
  batch: AutopilotBatchDto,
  kind: "manual_pause" | "interrupted",
  message: string,
): void {
  const documentId = batch.chapterIds[batch.currentChapterIndex] ?? batch.chapterIds.at(-1);
  if (!documentId) return;
  const doc = ctx.document(documentId);
  updateBatchState(ctx, batch.id, {
    status: "paused_gate",
    pauseReason: { kind, documentId, chapterTitle: doc.title, message, details: [], problemParagraphs: [] },
  });
}

export function recoverAutopilotBatches(ctx: WorkspaceContext): void {
  const rows = stmt(ctx.db, `SELECT ${BATCH_COLS} FROM author_autopilot_batches WHERE status = 'running' OR (status = 'paused_gate' AND pause_reason_json IS NULL);`).all() as BatchRow[];
  for (const row of rows) {
    setAutopilotPause(ctx, mapBatchRow(ctx, row, false), "interrupted", "上次执行已中断，可以从当前章继续。");
  }
}

export function cancelAutopilotBatch(ctx: WorkspaceContext, input: Input): AutopilotBatchDto {
  const batchId = text(input, "batchId");
  const existing = getAutopilotBatch(ctx, { batchId });
  if (existing.status !== "completed" && existing.status !== "cancelled") {
    updateBatchState(ctx, batchId, { status: "cancelled", currentStep: null });
    ctx.atomic(() => {
      ctx.event(existing.projectId, "chapter", "autopilot.batch.cancelled", { batchId });
    });
  }
  return getAutopilotBatch(ctx, { batchId });
}

/**
 * One-click non-destructive rollback of a chapter touched by an autopilot batch
 * back to its pre-batch working draft snapshot (creates a new revision so history stays intact).
 */
export function rollbackAutopilotChapter(
  ctx: WorkspaceContext,
  input: Input,
  saveDraft: (row: DocumentRow, body: string) => { readonly revisionId: string },
): { readonly documentId: string; readonly restoredRevisionId: string; readonly preBatchRevisionId: string | null } {
  const batchId = text(input, "batchId");
  const documentId = text(input, "documentId");
  const batch = getAutopilotBatch(ctx, { batchId });
  if (!Object.hasOwn(batch.preBatchRevisions, documentId)) {
    invalid("documentId", "chapter-not-in-batch");
  }
  if (batch.adoptionPolicy === "candidate_only") {
    refuse("autopilot.rollback_chapter", "candidate-only-batch");
  }
  const preRevId = batch.preBatchRevisions[documentId] ?? null;
  let preBody = "";
  if (preRevId) {
    const revRow = stmt(ctx.db, "SELECT body FROM revisions WHERE revision_id = ?;").get(preRevId) as
      | { body?: string }
      | undefined;
    if (!revRow || typeof revRow.body !== "string") refuse("autopilot.rollback_chapter", "no-snapshot-to-rollback");
    preBody = revRow.body;
  }
  return ctx.atomic(() => {
    const doc = ctx.document(documentId);
    if (ctx.isLockedDocument(doc)) refuse("autopilot.rollback_chapter", "revision-locked");
    const lastWrite = stmt(ctx.db, `
      SELECT output_revision_id AS revisionId FROM author_autopilot_steps
      WHERE batch_id = ? AND document_id = ? AND status = 'completed'
        AND step_kind IN ('draft_write', 'surgical_refine') AND output_revision_id IS NOT NULL
      ORDER BY rowid DESC LIMIT 1;
    `).get(batchId, documentId) as { revisionId: string } | undefined;
    if (!lastWrite) refuse("autopilot.rollback_chapter", "no-snapshot-to-rollback");
    if (doc.revisionId !== lastWrite.revisionId) {
      throw new ContractError("version.conflict", {
        documentId, baseRevisionId: lastWrite.revisionId, currentRevisionId: doc.revisionId,
      });
    }
    const saved = saveDraft(doc, preBody);
    ctx.event(batch.projectId, "chapter", "autopilot.chapter.rolled_back", {
      batchId,
      documentId,
      restoredRevisionId: saved.revisionId,
      preBatchRevisionId: preRevId,
    });
    return { documentId, restoredRevisionId: saved.revisionId, preBatchRevisionId: preRevId };
  });
}

function diagnoseChapterDraft(
  ctx: WorkspaceContext,
  doc: DocumentRow,
  body: string,
  upstream?: { readonly source: { readonly documentId: string }; readonly body: string } | null,
) {
  const order = ctx.chapterOrder(doc.projectId);
  const chapterIndex = Math.max(0, order.indexOf(doc.id));
  const plan = ctx.planning(doc.id);
  const targetLength = typeof plan?.target === "number" ? plan.target : undefined;
  const viewpoint = typeof plan?.viewpoint === "string" ? plan.viewpoint.trim() : undefined;
  const config = loadSlopConfig(ctx, doc.projectId);
  const controls = loadProjectControls(ctx, doc.projectId);

  const recentIds = chapterIndex > 0 ? order.slice(Math.max(0, chapterIndex - 3), chapterIndex) : [];
  const recentChapterBodies: string[] = [];
  if (recentIds.length > 0) {
    const readBody = stmt(ctx.db, `
      SELECT r.body FROM documents d
      LEFT JOIN revisions r ON r.revision_id = d.current_revision_id
      WHERE d.document_id = ?;
    `);
    for (const prevId of recentIds) {
      const prev = upstream?.source.documentId === prevId
        ? upstream
        : readBody.get(prevId) as { body?: string | null } | undefined;
      if (prev?.body) recentChapterBodies.push(prev.body);
    }
  }

  const hiddenFacts: HiddenFactHint[] = [];
  if (viewpoint) {
    const facts = approvedFacts(ctx, doc.projectId);
    const knownIds = new Set(settingsAt(facts, order, anchor(doc.id, 1), viewpoint).map((f) => f.id));
    const loreMeta = new Map(
      (
        stmt(ctx.db, "SELECT fact_id AS factId, entity_name AS entityName FROM author_lore_current WHERE project_id = ?;")
          .all(doc.projectId) as readonly { factId: string; entityName: string }[]
      ).map((m) => [m.factId, m.entityName]),
    );
    for (const fact of facts) {
      if (fact.kind === "agreement" || knownIds.has(fact.id)) continue;
      hiddenFacts.push({
        factId: fact.id,
        entityName: loreMeta.get(fact.id) ?? "",
        note: fact.note,
        aliases: fact.aliases,
      });
    }
  }

  const offline = diagnoseChapterOffline(doc.id, body, {
    chapterIndex,
    targetLength,
    pacingTier: controls.pacingTier,
    genreTags: controls.genreTags,
    customBanned: config.customBanned,
    whitelist: config.whitelist,
    recentChapterBodies,
    hiddenFacts,
    viewpoint,
  });
  const hygiene = inspectBodyHygiene(ctx, doc.projectId, body, {
    documentId: doc.id,
    targetLength,
    strict: true,
    strictFlavor: true,
  });
  return { ...offline, hygiene };
}

function numberParagraphs(body: string): string {
  const spans = splitChapterParagraphs(body);
  return spans.map((s) => `[P${s.index}] ${s.text}`).join("\n\n");
}

/**
 * Executes or resumes a Tiered Autonomous Writing batch (single-chapter 5-step
 * pipeline or multi-chapter serial autopilot) while reusing byte-identical
 * L0+L1+L2 prompt cache across every step and enforcing red-line circuit breakers.
 */
export async function runAutopilotBatch(
  ctx: WorkspaceContext,
  deps: {
    readonly batchId: string;
    readonly caller: SingleShotLlmCaller;
    readonly signal: AbortSignal;
    readonly saveDraft: (row: DocumentRow, body: string) => { readonly revisionId: string };
    readonly instruction?: string;
    readonly overrideRedLine?: boolean;
  },
): Promise<AutopilotBatchDto> {
  const initial = getAutopilotBatch(ctx, { batchId: deps.batchId });
  if (initial.status === "completed" || initial.status === "cancelled") {
    return initial;
  }
  const optionsRow = stmt(ctx.db, "SELECT writing_options_json AS value FROM author_autopilot_batches WHERE id = ?;")
    .get(initial.id) as { value: string | null };
  const options = safeJson<{ instruction?: string; previousVersionId?: string }>(optionsRow.value, {});
  const candidateOnly = initial.adoptionPolicy === "candidate_only";
  if (candidateOnly && initial.status === "paused_redline" && !deps.overrideRedLine &&
      initial.candidates.some((candidate) => candidate.documentId === initial.chapterIds[initial.currentChapterIndex])) {
    return initial;
  }

  updateBatchState(ctx, deps.batchId, { status: "running", pauseReason: null });
  let tokensSpent = initial.tokensSpent;
  let refineRoundsUsed = initial.refineRoundsUsed;
  let consecutiveErrors = 0;
  let overrideCurrentChapter = deps.overrideRedLine === true && initial.status !== "paused_gate" &&
    initial.pauseReason?.kind !== "candidate_conflict";
  let lastCallerTokens = deps.caller.usedTokens();

  function trackTokensDelta(): number {
    const nowTokens = deps.caller.usedTokens();
    const delta = Math.max(0, nowTokens - lastCallerTokens);
    lastCallerTokens = nowTokens;
    tokensSpent += delta;
    return delta;
  }

  function stopped(): AutopilotBatchDto | null {
    const state = stmt(ctx.db, "SELECT status FROM author_autopilot_batches WHERE id = ?;")
      .get(deps.batchId) as { status: AutopilotBatchStatus };
    if (!deps.signal.aborted && state.status === "running") return null;
    trackTokensDelta();
    const cancelled = state.status === "cancelled" || (deps.signal.aborted && state.status === "running");
    updateBatchState(ctx, deps.batchId, {
      tokensSpent, refineRoundsUsed,
      ...(cancelled ? { status: "cancelled" as const, currentStep: null } : {}),
    });
    return getAutopilotBatch(ctx, { batchId: deps.batchId });
  }

  function pauseForRedLine(
    kind: AutopilotRedLineKind,
    doc: DocumentRow,
    message: string,
    details: readonly string[],
    problemParagraphs: readonly number[] = [],
    nextStatus: AutopilotBatchStatus = "paused_redline",
    chapterIdx?: number,
  ): AutopilotBatchDto {
    const reason: AutopilotPauseReasonDto = {
      kind,
      documentId: doc.id,
      chapterTitle: doc.title,
      message,
      details,
      problemParagraphs,
    };
    updateBatchState(ctx, deps.batchId, {
      status: nextStatus,
      ...(chapterIdx !== undefined ? { currentChapterIndex: chapterIdx } : {}),
      tokensSpent,
      refineRoundsUsed,
      pauseReason: reason,
    });
    ctx.atomic(() => {
      ctx.event(initial.projectId, "chapter", "autopilot.paused", {
        batchId: deps.batchId,
        kind,
        documentId: doc.id,
      });
    });
    return getAutopilotBatch(ctx, { batchId: deps.batchId });
  }

  function advanceChapter(doc: DocumentRow, idx: number, score: number | null): AutopilotBatchDto | null {
    overrideCurrentChapter = false;
    if (initial.autonomyMode === "chapter_gate" && idx + 1 < initial.chapterIds.length) {
      const grade = score === null ? "" : `（综合分 ${score}）`;
      return pauseForRedLine(
        "chapter_gate_checkpoint", doc,
        `《${doc.title}》已完成${grade}，请审阅后继续下一章。`,
        [`下一章：第 ${idx + 2}/${initial.chapterIds.length} 章`], [], "paused_gate", idx + 1,
      );
    }
    updateBatchState(ctx, deps.batchId, { currentChapterIndex: idx + 1, tokensSpent, refineRoundsUsed });
    return null;
  }

  for (let idx = initial.currentChapterIndex; idx < initial.chapterIds.length; idx += 1) {
    const stop = stopped();
    if (stop) return stop;
    const candidates = candidateOnly ? loadBatchCandidates(ctx, deps.batchId, initial.chapterIds) : [];

    const docId = initial.chapterIds[idx];
    let doc = ctx.document(docId);
    const baseRevisionId = doc.revisionId;
    if (doc.state === "final") {
      recordStep(ctx, {
        batchId: deps.batchId,
        documentId: doc.id,
        chapterTitle: doc.title,
        stepKind: "beat_plan",
        round: 1,
        status: "skipped",
        inputRevisionId: doc.revisionId,
        outputRevisionId: doc.revisionId,
        scoreBefore: null,
        scoreAfter: null,
        tokensUsed: 0,
        cacheHitRate: null,
        summary: "章节已定稿（final），已跳过自动写作。",
        error: null,
      });
      continue;
    }

    if (candidateOnly) {
      if (candidates.some((candidate) => candidate.documentId === doc.id)) {
        const gate = advanceChapter(doc, idx, null);
        if (gate) return gate;
        continue;
      }
      try {
        ctx.assertRunAvailable("autopilot.write", doc.id);
      } catch (error) {
        if (!(error instanceof ContractError)) throw error;
        return pauseForRedLine("candidate_conflict", doc, "本章已有待处理的写作任务。处理后可重试。", [], [], "paused_redline", idx);
      }
    }

    const writeWorkingDraft = (body: string) => ctx.atomic(() => {
      const current = ctx.document(doc.id);
      if (ctx.isLockedDocument(current) || current.revisionId !== doc.revisionId || current.state !== doc.state) {
        throw new ContractError("version.conflict", { documentId: doc.id, baseRevisionId: doc.revisionId, currentRevisionId: current.revisionId });
      }
      ctx.assertRunAvailable("autopilot.write", current.id);
      return deps.saveDraft(current, body);
    });

    // Budget cap red-line (>= 85%)
    if (tokensSpent >= initial.tokenBudget * 0.85 && !overrideCurrentChapter) {
      return pauseForRedLine(
        "budget_cap",
        doc,
        `Token 预算已使用 ${tokensSpent} / ${initial.tokenBudget}（达到 85% 警戒线），已自动暂停。`,
        [`剩余预算约 ${Math.max(0, initial.tokenBudget - tokensSpent)} tokens`],
      );
    }

    // Build shared L0+L1+L2 prefix and full context once for this chapter
    const previous = candidateOnly ? previousChapter(ctx, doc) : null;
    const upstream = candidates.find((candidate) =>
      candidate.documentId === previous?.id && candidate.state === "awaiting-author" &&
      candidate.baseRevisionId === previous.revisionId);
    const contextInput = {
      instruction: options.instruction ?? deps.instruction ?? "",
      previousVersionId: (idx === 0 ? options.previousVersionId : undefined) ?? upstream?.candidateId,
    };
    let selectedUpstream: ReturnType<typeof resolveContinuation> = null;
    try {
      if (contextInput.previousVersionId) selectedUpstream = resolveContinuation(ctx, doc, contextInput);
    } catch (error) {
      if (!(error instanceof ContractError)) throw error;
      return pauseForRedLine("candidate_conflict", doc, "选定的上一章版本已不可用。请重新选择后启动批次。", [], [], "paused_redline", idx);
    }
    const frozen = buildFanqieFrozenContext(ctx, doc, contextInput, { readOnly: false });
    const shared = buildFanqieSharedLayeredPrefix(ctx, doc.projectId, doc, { readOnly: false });
    const activeTechniqueIds = frozen.contextBundle.report.activeTechniqueIds;

    // --- Step 1: Beat Plan ---
    updateBatchState(ctx, deps.batchId, { currentChapterIndex: idx, currentStep: "beat_plan", tokensSpent });
    let beatPlanText = "";
    try {
      const beatLayered = buildFanqieLayeredPayload(shared, "beatPlan", [
        `### 本章节拍规划目标：《${doc.title}》`,
        frozen.contextBundle.dynamicTail,
      ]);
      const beatRaw = await deps.caller.complete({
        phase: "beatPlan",
        system: FANQIE_SYSTEM_KERNEL,
        prompt: beatLayered.dynamicTail,
        layered: beatLayered,
      });
      const halted = stopped();
      if (halted) return halted;
      const beatDelta = trackTokensDelta();
      const beatJson = parseJsonPayload(beatRaw) as Record<string, unknown>;
      assertStageOutput(WRITING_STAGE_IDS.beatPlan, beatJson, "beatPlan");
      consecutiveErrors = 0;

      const beats = Array.isArray(beatJson.beats) ? beatJson.beats : [];
      beatPlanText = [
        typeof beatJson.openingHook === "string" ? `开篇钩子：${beatJson.openingHook}` : "",
        ...beats.map((b, i) => {
          const rec = b as Record<string, unknown>;
          return `${i + 1}. 场景：${String(rec.scene ?? "")} | 冲突：${String(rec.conflict ?? "")} | 转折：${String(rec.turn ?? "")}`;
        }),
        typeof beatJson.endingHook === "string" ? `章末钩子：${beatJson.endingHook}` : "",
      ].filter(Boolean).join("\n");

      recordStep(ctx, {
        batchId: deps.batchId,
        documentId: doc.id,
        chapterTitle: doc.title,
        stepKind: "beat_plan",
        round: 1,
        status: "completed",
        inputRevisionId: doc.revisionId,
        outputRevisionId: doc.revisionId,
        scoreBefore: null,
        scoreAfter: null,
        tokensUsed: beatDelta,
        cacheHitRate: frozen.contextBundle.report.estimatedCacheableRatio ?? null,
        summary: `已生成 ${beats.length} 个场景节拍。`,
        error: null,
      });
    } catch (err) {
      const halted = stopped();
      if (halted) return halted;
      consecutiveErrors += 1;
      const msg = err instanceof Error ? err.message : String(err);
      recordStep(ctx, {
        batchId: deps.batchId,
        documentId: doc.id,
        chapterTitle: doc.title,
        stepKind: "beat_plan",
        round: 1,
        status: "failed",
        inputRevisionId: doc.revisionId,
        outputRevisionId: null,
        scoreBefore: null,
        scoreAfter: null,
        tokensUsed: trackTokensDelta(),
        cacheHitRate: null,
        summary: "节拍规划失败",
        error: msg,
      });
      if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
        return pauseForRedLine("consecutive_errors", doc, "连续模型调用异常，已触发熔断暂停。", [msg]);
      }
      // Graceful degradation: continue to draft_write without beat sheet
    }

    // --- Step 2: Draft Write ---
    updateBatchState(ctx, deps.batchId, { currentStep: "draft_write", tokensSpent });
    let draftBody = doc.body ?? "";
    let workingRevId = candidateOnly ? null : doc.revisionId;
    try {
      const writeSections = [
        frozen.contextBundle.dynamicTail,
        beatPlanText ? `### 本章场景节拍表（Beat-First 执行蓝图）\n${beatPlanText}` : "",
      ];
      const writeLayered = buildFanqieLayeredPayload(shared, "write", writeSections);
      const generated = await deps.caller.complete({
        phase: "write",
        system: FANQIE_SYSTEM_KERNEL,
        prompt: writeLayered.dynamicTail,
        layered: writeLayered,
      });
      const halted = stopped();
      if (halted) return halted;
      const writeDelta = trackTokensDelta();
      assertStageOutput(WRITING_STAGE_IDS.write, generated, "write");
      consecutiveErrors = 0;
      draftBody = generated.trim();

      if (!candidateOnly) {
        const saved = writeWorkingDraft(draftBody);
        workingRevId = saved.revisionId;
        doc = ctx.document(doc.id);
      }

      recordStep(ctx, {
        batchId: deps.batchId,
        documentId: doc.id,
        chapterTitle: doc.title,
        stepKind: "draft_write",
        round: 1,
        status: "completed",
        inputRevisionId: baseRevisionId,
        outputRevisionId: candidateOnly ? null : workingRevId,
        scoreBefore: null,
        scoreAfter: null,
        tokensUsed: writeDelta,
        cacheHitRate: frozen.contextBundle.report.estimatedCacheableRatio ?? null,
        summary: `生成正文 ${[...draftBody.replace(/\s/gu, "")].length} 字（${candidateOnly ? "进入候选稿审校" : "已写入工作稿快照"}）。`,
        error: null,
      });
    } catch (err) {
      const halted = stopped();
      if (halted) return halted;
      if (err instanceof ContractError && (err.code === "version.conflict" || err.code === "gate.denied")) {
        trackTokensDelta();
        return pauseForRedLine("candidate_conflict", doc, "本章版本或状态已变化。请查看章节后再继续。", []);
      }
      consecutiveErrors += 1;
      const msg = err instanceof Error ? err.message : String(err);
      recordStep(ctx, {
        batchId: deps.batchId,
        documentId: doc.id,
        chapterTitle: doc.title,
        stepKind: "draft_write",
        round: 1,
        status: "failed",
        inputRevisionId: doc.revisionId,
        outputRevisionId: null,
        scoreBefore: null,
        scoreAfter: null,
        tokensUsed: trackTokensDelta(),
        cacheHitRate: null,
        summary: "正文生成失败",
        error: msg,
      });
      return pauseForRedLine("consecutive_errors", doc, `正文生成异常：${msg}`, [msg]);
    }

    // --- Step 3a: Zero-token Offline Quality v2 QA ---
    updateBatchState(ctx, deps.batchId, { currentStep: "offline_qa", tokensSpent });
    let diag = diagnoseChapterDraft(ctx, doc, draftBody, selectedUpstream);
    const initialScore = diag.qualityV2?.compositeScore ?? diag.goldenThree.overallScore;
    recordStep(ctx, {
      batchId: deps.batchId,
      documentId: doc.id,
      chapterTitle: doc.title,
      stepKind: "offline_qa",
      round: 1,
      status: "completed",
      inputRevisionId: workingRevId,
      outputRevisionId: workingRevId,
      scoreBefore: initialScore,
      scoreAfter: initialScore,
      tokensUsed: 0,
      cacheHitRate: null,
      summary: `卫生硬伤 ${diag.hygiene.mechanicalHard.length + diag.hygiene.hard.length} · 生命力提示 ${diag.hygiene.vitality.length} · 硬破味 ${diag.hygiene.flavorHardCount} · 越权疑点 ${diag.qualityV2?.povLeakWarnings.length ?? 0} · 参考分 ${initialScore}`,
      error: null,
    });

    // --- Step 3b: Model Qualitative Review (reusing L0+L1+L2) ---
    updateBatchState(ctx, deps.batchId, { currentStep: "model_review", tokensSpent });
    let reviewObs: Array<{ dimension: string; severity: string; quote: string; suggestion: string }> = [];
    try {
      const reviewLayered = buildFanqieLayeredPayload(shared, "chapterReview", [
        `### 待审章节：《${doc.title}》`,
        `### 本地卫生 20 码与诊断信号\n轨一硬伤 ${diag.hygiene.mechanicalHard.length + diag.hygiene.hard.length}（${[...diag.hygiene.mechanicalHard, ...diag.hygiene.hard].map((f) => f.code).join("、") || "无"}）；轨二生命力 ${diag.hygiene.vitality.length}；硬破味 ${diag.hygiene.flavorHardCount}；视角疑点 ${diag.qualityV2?.povLeakWarnings.length ?? 0}；参考综合分 ${initialScore}`,
        `### 章节正文\n${draftBody}`,
      ]);
      const reviewRaw = await deps.caller.complete({
        phase: "chapterReview",
        system: FANQIE_SYSTEM_KERNEL,
        prompt: reviewLayered.dynamicTail,
        layered: reviewLayered,
      });
      const halted = stopped();
      if (halted) return halted;
      const reviewDelta = trackTokensDelta();
      const reviewJson = parseJsonPayload(reviewRaw) as { observations?: unknown[] };
      assertStageOutput(WRITING_STAGE_IDS.chapterReview, reviewJson, "chapterReview");
      consecutiveErrors = 0;

      reviewObs = (reviewJson.observations ?? []).map((o) => {
        const rec = o as Record<string, unknown>;
        return {
          dimension: String(rec.dimension ?? "style"),
          severity: String(rec.severity ?? "warning"),
          quote: String(rec.quote ?? ""),
          suggestion: String(rec.suggestion ?? ""),
        };
      });
      if (!candidateOnly && reviewObs.length > 0) {
        ctx.atomic(() => {
          insertObservationsBatch(ctx, doc.projectId, doc.id, workingRevId, reviewObs, "autopilot");
        });
      }
      recordStep(ctx, {
        batchId: deps.batchId,
        documentId: doc.id,
        chapterTitle: doc.title,
        stepKind: "model_review",
        round: 1,
        status: "completed",
        inputRevisionId: workingRevId,
        outputRevisionId: workingRevId,
        scoreBefore: initialScore,
        scoreAfter: initialScore,
        tokensUsed: reviewDelta,
        cacheHitRate: frozen.contextBundle.report.estimatedCacheableRatio ?? null,
        summary: `审稿产出 ${reviewObs.length} 条观察（高危 ${reviewObs.filter((o) => o.severity === "error").length} 条）。`,
        error: null,
      });
    } catch (err) {
      const halted = stopped();
      if (halted) return halted;
      consecutiveErrors += 1;
      const msg = err instanceof Error ? err.message : String(err);
      recordStep(ctx, {
        batchId: deps.batchId,
        documentId: doc.id,
        chapterTitle: doc.title,
        stepKind: "model_review",
        round: 1,
        status: "failed",
        inputRevisionId: workingRevId,
        outputRevisionId: workingRevId,
        scoreBefore: initialScore,
        scoreAfter: initialScore,
        tokensUsed: trackTokensDelta(),
        cacheHitRate: null,
        summary: "模型定性审稿跳过",
        error: msg,
      });
    }

    // --- Step 4: Surgical Paragraph Refine (strictly capped at QA_REFINEMENT_LIMIT = 2) ---
    let currentScore = initialScore;
    let chapterRefineRound = 0;
    let lastRefineError = "";
    const highSeverityReview = () =>
      reviewObs.filter((o) => o.severity === "error" && (o.dimension === "ooc" || o.dimension === "continuity"));
    const hasHardHygiene = () =>
      diag.hygiene.mechanicalHard.length > 0 ||
      diag.hygiene.hard.length > 0 ||
      diag.hygiene.flavorHardCount > 0;
    const needsRefine = () =>
      hasHardHygiene() ||
      diag.aiSlop.severity === "high" ||
      (diag.qualityV2?.povLeakWarnings.length ?? 0) > 0 ||
      highSeverityReview().length > 0 ||
      currentScore < QUALITY_TARGET_SCORE;

    while (needsRefine() && chapterRefineRound < QA_REFINEMENT_LIMIT) {
      if (deps.signal.aborted) break;
      chapterRefineRound += 1;
      refineRoundsUsed += 1;
      updateBatchState(ctx, deps.batchId, { currentStep: "surgical_refine", tokensSpent, refineRoundsUsed });

      const issueLines: string[] = [];
      for (const f of [...diag.hygiene.mechanicalHard, ...diag.hygiene.hard]) {
        const samples = (f.samples ?? []).slice(0, 3).map((s) => `「${s}」`).join("、");
        issueLines.push(`- [轨一硬伤/${f.code}] ${f.message}${samples ? `（示例：${samples}）` : ""}｜修法：${f.fixTip}｜保留边界：${f.keepBoundary}`);
      }
      for (const f of diag.hygiene.vitality.filter((v) => v.code === "flavor_clash" || v.severity === "hard").slice(0, 4)) {
        const samples = (f.samples ?? []).slice(0, 3).map((s) => `「${s}」`).join("、");
        issueLines.push(`- [风味与气口/${f.code}] ${f.message}${samples ? `（示例：${samples}）` : ""}｜修法：${f.fixTip}`);
      }
      for (const warn of diag.qualityV2?.povLeakWarnings ?? []) {
        issueLines.push(`- [P${warn.paragraphIndex}] 疑似视角越权：提及未获知设定「${warn.entityName}」（${warn.matchedTerm}）`);
      }
      for (const rep of diag.qualityV2?.paragraphLeadRepetitions ?? []) {
        issueLines.push(`- 段落 [${rep.paragraphs.map((p) => `P${p}`).join(", ")}] 开头重复「${rep.lead}」`);
      }
      for (const hit of diag.aiSlop.hits.slice(0, 6)) {
        issueLines.push(`- [P${hit.paragraphIndex}] 存在高频套话「${hit.phrase}」`);
      }
      for (const obs of reviewObs.slice(0, 6)) {
        issueLines.push(`- [${obs.dimension}/${obs.severity}] ${obs.quote ? `「${obs.quote}」→ ` : ""}${obs.suggestion}`);
      }

      try {
        const patchLayered = buildFanqieLayeredPayload(shared, "surgicalPatch", [
          `### 外科手术式段落精修（第 ${chapterRefineRound}/${QA_REFINEMENT_LIMIT} 轮）：《${doc.title}》`,
          `### 待修复问题清单\n${issueLines.join("\n") || "请消除硬伤并顺滑段落气口"}`,
          `### 带段落编号的正文\n${numberParagraphs(draftBody)}`,
        ]);
        const patchRaw = await deps.caller.complete({
          phase: "surgicalPatch",
          system: FANQIE_SYSTEM_KERNEL,
          prompt: patchLayered.dynamicTail,
          layered: patchLayered,
        });
        const halted = stopped();
        if (halted) return halted;
        const patchDelta = trackTokensDelta();
        const patchJson = parseJsonPayload(patchRaw) as { patches?: ParagraphPatchInput[] };
        assertStageOutput(WRITING_STAGE_IDS.surgicalPatch, patchJson, "surgicalPatch");
        consecutiveErrors = 0;

        const applied = applyParagraphPatches(draftBody, patchJson.patches ?? []);
        const prevScore = currentScore;
        if (applied.appliedCount > 0) {
          draftBody = applied.body;
          if (!candidateOnly) {
            const saved = writeWorkingDraft(draftBody);
            workingRevId = saved.revisionId;
            doc = ctx.document(doc.id);
          }
          diag = diagnoseChapterDraft(ctx, doc, draftBody, selectedUpstream);
          currentScore = diag.qualityV2?.compositeScore ?? diag.goldenThree.overallScore;
          // Clear addressed model review observations if patches were applied
          if (applied.appliedCount > 0 && currentScore >= prevScore) {
            reviewObs = reviewObs.filter((o) => o.severity !== "error" || (o.quote && draftBody.includes(o.quote)));
          }
        }

        recordStep(ctx, {
          batchId: deps.batchId,
          documentId: doc.id,
          chapterTitle: doc.title,
          stepKind: "surgical_refine",
          round: chapterRefineRound,
          status: "completed",
          inputRevisionId: workingRevId,
          outputRevisionId: workingRevId,
          scoreBefore: prevScore,
          scoreAfter: currentScore,
          tokensUsed: patchDelta,
          cacheHitRate: frozen.contextBundle.report.estimatedCacheableRatio ?? null,
          summary: `精修 ${applied.appliedCount} 个段落（原文保留率 ${Math.round(applied.preservedRatio * 100)}%），综合分 ${prevScore} → ${currentScore}。`,
          error: null,
        });
      } catch (err) {
        const halted = stopped();
        if (halted) return halted;
        if (err instanceof ContractError && (err.code === "version.conflict" || err.code === "gate.denied")) {
          trackTokensDelta();
          return pauseForRedLine("candidate_conflict", doc, "本章版本或状态已变化。请查看章节后再继续。", []);
        }
        consecutiveErrors += 1;
        const msg = err instanceof Error ? err.message : String(err);
        lastRefineError = msg;
        recordStep(ctx, {
          batchId: deps.batchId,
          documentId: doc.id,
          chapterTitle: doc.title,
          stepKind: "surgical_refine",
          round: chapterRefineRound,
          status: "failed",
          inputRevisionId: workingRevId,
          outputRevisionId: workingRevId,
          scoreBefore: currentScore,
          scoreAfter: currentScore,
          tokensUsed: trackTokensDelta(),
          cacheHitRate: null,
          summary: `第 ${chapterRefineRound} 轮精修失败`,
          error: msg,
        });
        if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) break;
        break;
      }
    }

    const stopAfterReview = stopped();
    if (stopAfterReview) return stopAfterReview;

    function checkQuality(): AutopilotBatchDto | null {
      if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
        return pauseForRedLine("consecutive_errors", doc, "连续模型调用失败，已暂停自动写作。", [lastRefineError]);
      }
      if (overrideCurrentChapter) return null;
      const povLeaks = diag.qualityV2?.povLeakWarnings ?? [];
      if (povLeaks.length > 0) {
        return pauseForRedLine(
          "pov_leak",
          doc,
          `检测到 ${povLeaks.length} 处视角知情越权疑点，经 ${chapterRefineRound} 轮精修仍未消除，已红线暂停。`,
          povLeaks.map((w) => `P${w.paragraphIndex} 提及「${w.entityName}」(${w.matchedTerm})：${w.excerpt}`),
          povLeaks.map((w) => w.paragraphIndex),
        );
      }
      const remainingHigh = highSeverityReview();
      if (remainingHigh.length > 0) {
        return pauseForRedLine(
          "high_severity_review",
          doc,
          `审稿存在 ${remainingHigh.length} 条高危连贯性/OOC 警报，需作者介入确认。`,
          remainingHigh.map((o) => `[${o.dimension}] ${o.suggestion}`),
        );
      }
      // D3: Track 1 hard findings + mechanical hard + hard flavor clash drive autopilot redline.
      // Golden-Three / composite score is advisory only (no longer triggers redline pause).
      if (hasHardHygiene()) {
        const hardFindings = [...diag.hygiene.mechanicalHard, ...diag.hygiene.hard];
        const details = [
          ...hardFindings.map((f) => `[${f.code}] ${f.message}${f.fixTip ? `（修法：${f.fixTip}）` : ""}`),
          ...(diag.hygiene.flavorHardCount > 0 ? [`[flavor_clash] 命中 ${diag.hygiene.flavorHardCount} 处风味契约硬破味词`] : []),
        ];
        return pauseForRedLine(
          "hygiene_hard",
          doc,
          `历经 ${chapterRefineRound} 轮精修后仍存在 ${hardFindings.length} 项轨一硬伤与 ${diag.hygiene.flavorHardCount} 处硬破味，已红线暂停等待人工调优。`,
          details,
        );
      }
      void QUALITY_REDLINE_FLOOR;
      return null;
    }

    function recordOutcome(): void {
      if (activeTechniqueIds.length > 0) {
        ctx.atomic(() => recordTechniqueOutcome(ctx, activeTechniqueIds, currentScore - initialScore));
      }
    }

    if (candidateOnly) {
      let gate: AutopilotBatchDto | null;
      try {
        gate = ctx.atomic(() => {
          stageDraftCandidate(ctx, doc, deps.saveDraft, draftBody, {
            origin: "autopilot",
            batchId: deps.batchId,
            continuationSource: frozen.continuationSource,
            reviewObservations: reviewObs,
          });
          recordStep(ctx, {
            batchId: deps.batchId, documentId: doc.id, chapterTitle: doc.title, stepKind: "fact_sync",
            round: 1, status: "skipped", inputRevisionId: null, outputRevisionId: null,
            scoreBefore: currentScore, scoreAfter: currentScore, tokensUsed: 0, cacheHitRate: null,
            summary: "候选稿已保存。采纳后可从该版工作稿生成记忆提案。", error: null,
          });
          const pause = checkQuality();
          if (pause) return pause;
          recordOutcome();
          return advanceChapter(doc, idx, currentScore);
        });
      } catch (error) {
        if (!(error instanceof ContractError)) throw error;
        return pauseForRedLine("candidate_conflict", doc, "写作期间本章稿件或任务已变更。检查本章后可重试。", [], [], "paused_redline", idx);
      }
      if (gate) return gate;
      continue;
    }

    const pause = checkQuality();
    if (pause) return pause;
    recordOutcome();

    // --- Step 5: Fact Sync Proposal (staged to proposal inbox, never mutates locked lore) ---
    updateBatchState(ctx, deps.batchId, { currentStep: "fact_sync", tokensSpent, refineRoundsUsed });
    try {
      const syncLayered = buildFanqieLayeredPayload(shared, "factSync", [
        `### 章节记忆增量同步：《${doc.title}》`,
        `### 本章最终工作稿\n${draftBody}`,
      ]);
      const syncRaw = await deps.caller.complete({
        phase: "factSync",
        system: FANQIE_SYSTEM_KERNEL,
        prompt: syncLayered.dynamicTail,
        layered: syncLayered,
      });
      const halted = stopped();
      if (halted) return halted;
      const syncDelta = trackTokensDelta();
      const syncJson = parseJsonPayload(syncRaw) as Record<string, unknown>;
      assertStageOutput(WRITING_STAGE_IDS.factSync, syncJson, "factSync");

      createManualProposal(ctx, {
        kind: "fact_sync",
        projectId: doc.projectId,
        documentId: doc.id,
        sourceRef: `Autopilot · ${doc.title}`,
        payload: syncJson,
      }, { revisionId: workingRevId, body: draftBody });

      recordStep(ctx, {
        batchId: deps.batchId,
        documentId: doc.id,
        chapterTitle: doc.title,
        stepKind: "fact_sync",
        round: 1,
        status: "completed",
        inputRevisionId: workingRevId,
        outputRevisionId: workingRevId,
        scoreBefore: currentScore,
        scoreAfter: currentScore,
        tokensUsed: syncDelta,
        cacheHitRate: frozen.contextBundle.report.estimatedCacheableRatio ?? null,
        summary: "记忆增量提案已入列收件箱（等待作者确认，未改动锁定设定）。",
        error: null,
      });
    } catch (err) {
      const halted = stopped();
      if (halted) return halted;
      const msg = err instanceof Error ? err.message : String(err);
      recordStep(ctx, {
        batchId: deps.batchId,
        documentId: doc.id,
        chapterTitle: doc.title,
        stepKind: "fact_sync",
        round: 1,
        status: "failed",
        inputRevisionId: workingRevId,
        outputRevisionId: workingRevId,
        scoreBefore: currentScore,
        scoreAfter: currentScore,
        tokensUsed: trackTokensDelta(),
        cacheHitRate: null,
        summary: "记忆同步提案跳过",
        error: msg,
      });
    }

    const gate = advanceChapter(doc, idx, currentScore);
    if (gate) return gate;
  }

  updateBatchState(ctx, deps.batchId, {
    status: "completed",
    currentChapterIndex: initial.chapterIds.length,
    currentStep: null,
    tokensSpent,
    refineRoundsUsed,
    pauseReason: null,
  });
  ctx.atomic(() => {
    ctx.event(initial.projectId, "chapter", "autopilot.batch.completed", {
      batchId: deps.batchId,
      chapters: initial.chapterIds.length,
      tokensSpent,
    });
  });

  return getAutopilotBatch(ctx, { batchId: deps.batchId });
}
