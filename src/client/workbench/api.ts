import type { WorkspaceSnapshot } from "../../contracts/workspace-dto.ts";

type CommandEnvelope<T> =
  | { readonly ok: true; readonly result: T }
  | { readonly ok: false; readonly code?: string; readonly message?: string; readonly details?: unknown };

export interface ApiContext {
  readonly projectId?: string;
  readonly documentId?: string;
  readonly ifSequence?: number;
  readonly sessionId?: string;
}

export const REASON_MESSAGES: Readonly<Record<string, string>> = {
  // General & Revision / Idempotency
  "revision-conflict": "稿件已被更新，请对照最新内容后再保存或采纳。",
  "base-revision-required": "缺少基准修订号，请刷新页面后重试。",
  "idempotency-conflict": "同一操作键已用于不同内容，请刷新后重试。",
  "already-handled": "该操作已完成，无需重复提交。",
  "not-found": "目标记录不存在或已被删除。",
  "project-not-found": "未找到对应作品。",
  "document-not-found": "未找到对应稿件或章节。",
  "volume-not-found": "未找到对应卷。",
  "act-not-found": "未找到对应幕。",
  "run-not-found": "未找到对应的生成记录。",
  "job-not-found": "未找到对应的后台任务。",
  "candidate-not-found": "未找到对应的候选稿件。",
  "proposal-not-found": "未找到对应的待审提案。",
  "write-not-found": "未找到对应的写入记录。",
  "batch-not-found": "未找到对应的自治连写批次。",
  "session-not-found": "未找到对应的材料导入会话。",
  "invalid-input": "输入参数不完整或格式不正确。",
  "invalid-payload": "请求数据格式不正确。",
  "forbidden": "当前操作没有执行权限。",
  "actor-not-allowed": "当前身份无权执行该操作。",
  "product-mismatch": "当前作品类型不支持此操作。",

  // Fanqie chapter lifecycle & editorial gates
  "final-locked": "已定稿章节处于锁定状态，不可修改。",
  "published-chapter-locked": "该章节位于已发布范围内，写入已受保护拦截。",
  "draft-body-empty": "正文为空，请先写好内容后再推进流程。",
  "chapter-not-reviewable": "请先保存至少一版草稿，再进行审稿。",
  "chapter-not-finalizable": "请先将本章审稿通过，再执行定稿锁定。",
  "editorial-rejections-exhausted": "本章审稿打回已达 2 次上限，请直接定稿或调整后再推进。",
  "editorial-rejection-limit": "本章审稿打回已达 2 次上限。",
  "invalid-chapter-transition": "当前章节状态不允许直接跳转到目标状态。",
  "volume-not-empty": "该卷下仍有章节或幕，请先移走再删除。",
  "act-not-empty": "该幕下仍有章节，请先移走再删除。",
  "chapter-order-stale": "目录顺序已变化，请刷新后再调整章节位置。",
  "reorder-confirmation-required": "移动章节会影响已确认设定的时间顺序，请先确认影响面。",
  "chapter-merge-locked": "已定稿或已发布章节不可合并。",
  "chapter-merge-same": "请选择两个不同的章节进行合并。",

  // Fanqie settings, lore, flavor, voice, planning
  "setting-locked": "该设定已锁定，不可覆盖。",
  "setting-not-found": "未找到该设定记录。",
  "setting-not-pending": "该设定提案已经处理完毕。",
  "proposal-not-pending": "该提案已经处理完毕。",
  "proposal-stale": "提案对应的章节内容已更新，请重新生成或复核。",
  "foreshadow-not-found": "未找到该伏笔记录。",
  "invalid-foreshadow-transition": "当前伏笔状态不允许切换到目标状态。",
  "flavor-contract-invalid": "风味契约格式无效，请检查填写内容。",
  "voice-sample-empty": "原生样段正文不能为空。",
  "voice-sample-not-found": "未找到对应原生样段。",
  "thread-name-required": "线索名称不能为空。",
  "thread-path-too-short": "线索路径至少需要包含 2 个章节节点。",
  "capacity-row-invalid": "容量规划行缺少主戏描述或方案类型无效。",
  "outline-missing-core-scene": "请补充本章的核心主戏描述。",

  // Runs, candidates, jobs, autopilot
  "run-not-active": "该生成任务已结束，不可继续操作。",
  "run-not-cancellable": "当前任务状态不支持取消。",
  "run-not-discardable": "当前任务状态不支持丢弃。",
  "run-not-reconcilable": "该任务目前不需要对账。",
  "run-already-has-candidate": "该任务已产出候选稿。",
  "candidate-not-pending": "该候选稿已采纳或已丢弃。",
  "candidate-stale": "原文在候选生成后已被修改，请先核对版本差异。",
  "budget-exceeded": "已超出本次生成的长度或额度上限。",
  "job-already-running": "已有后台任务正在运行，请等待完成或先取消。",
  "llm-not-configured": "当前环境尚未配置可用的模型服务。",
  "llm-empty-output": "模型本次未返回有效正文，请重试。",
  "llm-truncated": "输出被截断，建议提高上限或分段续写。",
  "autopilot-already-running": "当前作品已有自治连写批次正在运行。",
  "autopilot-not-paused": "当前批次未处于暂停状态，无法续跑。",
  "autopilot-not-running": "当前批次未在运行中。",
  "autopilot-no-eligible-chapters": "所选章节均为已定稿状态，没有可连跑章节。",
  "autopilot-snapshot-missing": "未找到该章节的批次前快照，无法回滚。",
  "autopilot-redline-override-required": "批次因红线暂停，需作者明确放行才能继续。",

  // Agent collaboration
  "co-create-disabled": "当前作品为审慎模式，Agent 只能提交候选与提案。",
  "agent-write-already-rolled-back": "本次 Agent 写入已经撤销。",
  "agent-write-superseded": "之后已有新的编辑记录，无法直接自动回滚。",
  "paragraph-index-out-of-range": "补丁指定的段落序号超出本章实际段落数。",
  "paragraph-patch-empty": "补丁内容为空，未应用修改。",
  "outline-write-not-found": "未找到对应的章纲修改记录。",

  // Library / Skill / Import / Export
  "skill-too-large": "导入的技法文档超过 128KB 大小限制。",
  "skill-empty": "技法文档内容为空。",
  "library-item-not-found": "未找到对应的技法或拆书条目。",
  "import-upload-not-found": "未找到分段导入任务，请重新选择文件。",
  "import-chunk-mismatch": "分段上传数据不完整，请点击「继续上次导入」重试。",
  "material-empty": "请先选择文件或粘贴原始材料后再切片。",
  "material-session-committed": "该材料导入会话已入库完成。",

  // Toutiao lifecycle & protected gates
  "title-too-long": "标题超过 34 字符上限，请精简后再保存。",
  "title-required": "图文稿件必须填写标题。",
  "micro-forbids-title": "微头条不设标题，请清空标题栏。",
  "article-locked": "该稿件已验收或已交稿，处于锁定状态。",
  "article-not-editable": "该稿件当前状态不可编辑。",
  "article-not-qa-ready": "请先保存正文草稿，再进行质检。",
  "article-not-acceptable": "请先通过 84 分质检进入「待验收」状态，再进行验收。",
  "article-not-deliverable": "请先验收通过并批准交稿，再执行交稿导出。",
  "article-already-delivered": "该稿件已完成交稿。",
  "article-qa-not-found": "未找到可采用的模型质检报告，请先生成带质检的候选稿。",
  "article-qa-revision-mismatch": "候选质检报告与当前正文版本不一致，请先采纳候选或重新质检。",
  "refinement-limit-reached": "回改轮次已达 2 轮上限，请人工修订后重新质检。",
  "qa-refinement-limit": "回改轮次已达 2 轮上限。",
  "plan-matrix-too-small": "标题矩阵至少需要 5 个标题，且覆盖至少 3 种母题。",
  "plan-title-too-long": "标题矩阵中存在超过 34 字符的标题。",
  "approval-required": "需要作者明确批准交稿后才可执行。",
  "approval-revision-mismatch": "稿件内容在批准后已变动，请重新确认批准。",
  "delivery-already-written": "交稿文件已落盘，无需重复补写。",
};

export function describeReason(reason: unknown, fallback?: string): string {
  if (typeof reason === "string") {
    const direct = REASON_MESSAGES[reason];
    if (direct) return direct;
    const prefix = reason.split(":")[0];
    if (REASON_MESSAGES[prefix]) return REASON_MESSAGES[prefix];
  }
  return fallback || (typeof reason === "string" && reason ? reason : "操作未完成，请稍后重试");
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

export function actionTimeoutMs(action?: string): number {
  if (!action) return 15_000;
  if (
    action === "run.generate" ||
    action === "proposal.generate" ||
    action === "selection.rewrite" ||
    action === "material.extract" ||
    action === "autopilot.start" ||
    action === "autopilot.resume" ||
    action === "project.import_bundle"
  ) {
    return 120_000;
  }
  if (action === "draft.save" || action === "candidate.adopt" || action === "article.deliver") {
    return 30_000;
  }
  return 20_000;
}

const REQUEST_PATHS: Readonly<Record<string, string>> = {
  "run.preview": "jobs/preview",
  "run.generate": "jobs/start",
  "proposal.generate": "jobs/start",
  "selection.rewrite": "jobs/start",
  "material.extract": "jobs/start",
  "autopilot.start": "jobs/start",
  "autopilot.resume": "jobs/start",
  "run.cancel": "jobs/cancel",
  "jobs.cancel": "jobs/cancel",
};

function requestEndpoint(ctx: ApiContext, action?: string, input?: Record<string, unknown>): {
  url: URL;
  method: "GET" | "POST";
  body?: unknown;
} {
  if (!action) {
    const url = new URL("./state", location.href);
    if (ctx.projectId) url.searchParams.set("projectId", ctx.projectId);
    if (ctx.documentId) url.searchParams.set("documentId", ctx.documentId);
    if (ctx.ifSequence !== undefined) url.searchParams.set("ifSequence", String(ctx.ifSequence));
    if (ctx.sessionId) url.searchParams.set("sessionId", ctx.sessionId);
    return { url, method: "GET" };
  }
  if (action === "jobs.list") {
    const url = new URL("./jobs", location.href);
    if (ctx.projectId) url.searchParams.set("projectId", ctx.projectId);
    if (ctx.documentId) url.searchParams.set("documentId", ctx.documentId);
    const limit = input?.limit;
    if (typeof limit === "number" && Number.isFinite(limit)) url.searchParams.set("limit", String(limit));
    return { url, method: "GET" };
  }

  const route = REQUEST_PATHS[action] ?? "command";
  const url = new URL(`./${route}`, location.href);
  if (route === "jobs/start") {
    if (action === "run.generate") {
      return { url, method: "POST", body: { kind: "draft_generation", ...(input ?? {}) } };
    }
    if (action === "proposal.generate") {
      const { kind: proposalKind, ...rest } = input ?? {};
      return { url, method: "POST", body: { kind: "proposal_extraction", proposalKind, ...rest } };
    }
    if (action === "selection.rewrite") {
      return { url, method: "POST", body: { kind: "selection_rewrite", ...(input ?? {}) } };
    }
    if (action === "material.extract") {
      return { url, method: "POST", body: { kind: "material_normalize", ...(input ?? {}) } };
    }
    if (action === "autopilot.start") {
      return { url, method: "POST", body: { kind: "autopilot_pipeline", autopilotAction: "start", ...(input ?? {}) } };
    }
    if (action === "autopilot.resume") {
      return { url, method: "POST", body: { kind: "autopilot_pipeline", autopilotAction: "resume", ...(input ?? {}) } };
    }
  }
  if (route === "jobs/preview" || route === "jobs/cancel") {
    return { url, method: "POST", body: input ?? {} };
  }
  return {
    url,
    method: "POST",
    body: {
      action,
      ...(input ?? {}),
    },
  };
}

export async function apiRequest<T>(
  ctx: ApiContext,
  action?: string,
  input?: Record<string, unknown>,
  options?: number | { readonly timeoutMs?: number; readonly ifSequence?: number },
): Promise<T> {
  const ifSequence = typeof options === "number" ? options : options?.ifSequence;
  const timeoutMs = (typeof options === "object" ? options?.timeoutMs : undefined) ?? actionTimeoutMs(action);
  const effectiveCtx = ifSequence !== undefined ? { ...ctx, ifSequence } : ctx;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const endpoint = requestEndpoint(effectiveCtx, action, input);

  let response: Response;
  try {
    response = await fetch(endpoint.url, {
      method: endpoint.method,
      ...(endpoint.method === "POST" ? { headers: { "content-type": "application/json" } } : {}),
      ...(endpoint.body !== undefined ? { body: JSON.stringify(endpoint.body) } : {}),
      signal: controller.signal,
    });
  } catch (error) {
    clearTimeout(timer);
    if (isAbortError(error)) {
      throw new Error(`请求超时（>${Math.round(timeoutMs / 1000)} 秒），请检查模型连接或服务状态后重试。`);
    }
    throw new Error("无法连接到织章本地服务，请确认服务仍在运行。");
  }
  clearTimeout(timer);

  let data: CommandEnvelope<T>;
  try {
    data = (await response.json()) as CommandEnvelope<T>;
  } catch {
    throw new Error(`服务端返回异常响应（HTTP ${response.status}）。`);
  }

  if (!data.ok) {
    const details = data.details as { reason?: string; code?: string } | undefined;
    const rawReason = details?.reason ?? details?.code;
    const friendly = rawReason && REASON_MESSAGES[rawReason] ? REASON_MESSAGES[rawReason] : null;
    const msg = friendly ?? (data.message || describeReason(rawReason, data.code));
    const err = new Error(msg);
    (err as Error & { code?: string; reason?: string; details?: unknown }).code = data.code;
    (err as Error & { code?: string; reason?: string; details?: unknown }).reason = rawReason;
    (err as Error & { code?: string; reason?: string; details?: unknown }).details = data.details;
    throw err;
  }

  return data.result;
}

export function fetchWorkspaceState(
  ctx: ApiContext,
  ifSequence?: number,
): Promise<WorkspaceSnapshot | { readonly unchanged: true; readonly asOfSeq?: number }> {
  return apiRequest<WorkspaceSnapshot | { readonly unchanged: true; readonly asOfSeq?: number }>(
    ctx,
    undefined,
    undefined,
    ifSequence,
  );
}
