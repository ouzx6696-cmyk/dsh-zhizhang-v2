// Pure blueprint structure checks, prerequisite DAG (trace / impact), and thread path validation (G10, G43-G45).

import { cid } from "../shared/cn-number.ts";

const PLACEHOLDER_PUNCT_RE = /[\s\p{P}\p{S}]+/gu;
const PLACEHOLDER_SET = new Set([
  "无",
  "暂无",
  "略",
  "待定",
  "待解",
  "待补",
  "未定",
  "待完善",
  "待填",
  "待续",
  "待补充",
  "占位",
  "tbd",
  "todo",
]);

/** Returns true if `text` is empty or consists only of a placeholder token (G10). */
export function isPlaceholder(text: string | null | undefined): boolean {
  if (!text) return true;
  const cleaned = text.replace(PLACEHOLDER_PUNCT_RE, "").toLowerCase();
  if (!cleaned) return true;
  return PLACEHOLDER_SET.has(cleaned);
}

export interface BlueprintChapterNode {
  readonly documentId: string;
  readonly chapterNo: number;
  readonly title: string;
  readonly volumeId: string | null;
  readonly actId: string | null;
}

export interface BlueprintPlanInfo {
  readonly documentId: string;
  readonly coreScene?: string;
  readonly prereqDocumentIds?: readonly string[];
  readonly hasOutline: boolean;
}

export interface BlueprintError {
  readonly code: "missing_outline" | "missing_core_scene" | "prereq_missing" | "prereq_not_earlier" | "prereq_cycle" | "thread_invalid";
  readonly documentId?: string;
  readonly chapterLabel?: string;
  readonly message: string;
}

export interface PrereqGraph {
  readonly orderById: ReadonlyMap<string, number>;
  readonly volumeById: ReadonlyMap<string, string | null>;
  readonly prereqsOf: ReadonlyMap<string, readonly string[]>;
  readonly dependentsOf: ReadonlyMap<string, readonly string[]>;
  readonly crossVolumeEdges: readonly { readonly from: string; readonly to: string }[];
  readonly outsideRefs: readonly { readonly documentId: string; readonly targetId: string }[];
}

export interface PrereqWalkResult {
  readonly mode: "trace" | "impact";
  readonly origin: string;
  readonly direct: readonly string[];
  readonly related: readonly string[];
  readonly outside: readonly string[];
  readonly crossVolume: readonly { readonly from: string; readonly to: string }[];
}

export interface ThreadEntry {
  readonly id: string;
  readonly name: string;
  readonly pathDocumentIds: readonly string[];
  readonly state: "resolved" | "open" | string;
  readonly reason: string;
}

export interface ThreadCheckResult {
  readonly count: number;
  readonly resolved: readonly string[];
  readonly openEnds: readonly string[];
  readonly shared: readonly { readonly documentId: string; readonly threads: readonly string[] }[];
  readonly errors: readonly BlueprintError[];
}

export function buildPrereqGraph(
  nodes: readonly BlueprintChapterNode[],
  plans: ReadonlyMap<string, BlueprintPlanInfo>,
): { readonly graph: PrereqGraph; readonly errors: BlueprintError[] } {
  const orderById = new Map<string, number>();
  const volumeById = new Map<string, string | null>();
  for (const node of nodes) {
    orderById.set(node.documentId, node.chapterNo);
    volumeById.set(node.documentId, node.volumeId);
  }

  const prereqsOf = new Map<string, string[]>();
  const dependentsOf = new Map<string, string[]>();
  const crossVolumeEdges: Array<{ readonly from: string; readonly to: string }> = [];
  const outsideRefs: Array<{ readonly documentId: string; readonly targetId: string }> = [];
  const errors: BlueprintError[] = [];

  for (const node of nodes) {
    prereqsOf.set(node.documentId, []);
    dependentsOf.set(node.documentId, []);
  }

  for (const node of nodes) {
    const plan = plans.get(node.documentId);
    const prereqs = plan?.prereqDocumentIds ?? [];
    for (const targetId of prereqs) {
      const targetOrder = orderById.get(targetId);
      if (targetOrder === undefined) {
        outsideRefs.push({ documentId: node.documentId, targetId });
        errors.push({
          code: "prereq_missing",
          documentId: node.documentId,
          chapterLabel: cid(node.chapterNo),
          message: `${cid(node.chapterNo)} 前置章引用不存在：${targetId}`,
        });
        continue;
      }
      if (targetOrder >= node.chapterNo) {
        errors.push({
          code: "prereq_not_earlier",
          documentId: node.documentId,
          chapterLabel: cid(node.chapterNo),
          message: `${cid(node.chapterNo)} 的前置章 ${cid(targetOrder)} 不早于本章`,
        });
        continue;
      }
      prereqsOf.get(node.documentId)!.push(targetId);
      dependentsOf.get(targetId)!.push(node.documentId);
      if (volumeById.get(targetId) !== node.volumeId) {
        crossVolumeEdges.push({ from: targetId, to: node.documentId });
      }
    }
  }

  return {
    graph: {
      orderById,
      volumeById,
      prereqsOf,
      dependentsOf,
      crossVolumeEdges,
      outsideRefs,
    },
    errors,
  };
}

function walkGraph(
  graph: PrereqGraph,
  origin: string,
  mode: "trace" | "impact",
): PrereqWalkResult {
  const adjacency = mode === "trace" ? graph.prereqsOf : graph.dependentsOf;
  const direct = [...(adjacency.get(origin) ?? [])];
  const visited = new Set<string>();
  const stack = [...direct];
  const crossVolume: Array<{ readonly from: string; readonly to: string }> = [];

  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (visited.has(cur)) continue;
    visited.add(cur);
    const nexts = adjacency.get(cur) ?? [];
    for (const next of nexts) {
      if (!visited.has(next)) stack.push(next);
    }
  }

  const related = [...visited].sort(
    (a, b) => (graph.orderById.get(a) ?? 0) - (graph.orderById.get(b) ?? 0),
  );
  const relatedSet = new Set([origin, ...related]);
  for (const edge of graph.crossVolumeEdges) {
    if (relatedSet.has(edge.from) && relatedSet.has(edge.to)) {
      crossVolume.push(edge);
    }
  }
  const outside = graph.outsideRefs
    .filter((r) => relatedSet.has(r.documentId))
    .map((r) => r.targetId);

  return { mode, origin, direct, related, outside, crossVolume };
}

export function tracePrereqs(graph: PrereqGraph, documentId: string): PrereqWalkResult {
  return walkGraph(graph, documentId, "trace");
}

export function impactOf(graph: PrereqGraph, documentId: string): PrereqWalkResult {
  return walkGraph(graph, documentId, "impact");
}

/** Validates outline completeness & coreScene presence across the selected chapter range (G43). */
export function checkOutlineStructure(
  nodes: readonly BlueprintChapterNode[],
  plans: ReadonlyMap<string, BlueprintPlanInfo>,
  range?: { readonly startChapterNo?: number; readonly endChapterNo?: number },
): {
  readonly ok: boolean;
  readonly checkedChapters: number;
  readonly missingOutlineCount: number;
  readonly missingCoreSceneCount: number;
  readonly graph: PrereqGraph;
  readonly errors: readonly BlueprintError[];
} {
  const start = range?.startChapterNo ?? 1;
  const end = range?.endChapterNo ?? Number.MAX_SAFE_INTEGER;
  const scoped = nodes.filter((n) => n.chapterNo >= start && n.chapterNo <= end);
  const { graph, errors } = buildPrereqGraph(nodes, plans);

  let missingOutlineCount = 0;
  let missingCoreSceneCount = 0;

  for (const node of scoped) {
    const plan = plans.get(node.documentId);
    if (!plan || !plan.hasOutline) {
      missingOutlineCount += 1;
      errors.push({
        code: "missing_outline",
        documentId: node.documentId,
        chapterLabel: cid(node.chapterNo),
        message: `${cid(node.chapterNo)}「${node.title}」缺少章纲`,
      });
      continue;
    }
    if (plan.coreScene !== undefined && isPlaceholder(plan.coreScene)) {
      missingCoreSceneCount += 1;
      errors.push({
        code: "missing_core_scene",
        documentId: node.documentId,
        chapterLabel: cid(node.chapterNo),
        message: `${cid(node.chapterNo)}「${node.title}」缺少有效核心主戏`,
      });
    }
  }

  return {
    ok: errors.length === 0,
    checkedChapters: scoped.length,
    missingOutlineCount,
    missingCoreSceneCount,
    graph,
    errors,
  };
}

function canReachViaPrereqs(graph: PrereqGraph, earlierId: string, laterId: string): boolean {
  const visited = new Set<string>();
  const stack = [...(graph.prereqsOf.get(laterId) ?? [])];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (cur === earlierId) return true;
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const prev of graph.prereqsOf.get(cur) ?? []) {
      if (!visited.has(prev)) stack.push(prev);
    }
  }
  return false;
}

/** Validates thread ledger paths against prerequisite DAG (G45). */
export function checkThreads(
  threads: readonly ThreadEntry[],
  graph: PrereqGraph,
): ThreadCheckResult {
  const errors: BlueprintError[] = [];
  const seenNames = new Set<string>();
  const resolved: string[] = [];
  const openEnds: string[] = [];
  const nodeUsage = new Map<string, string[]>();

  for (const thread of threads) {
    const name = thread.name.trim();
    if (!name) {
      errors.push({ code: "thread_invalid", message: "线索名称不能为空" });
      continue;
    }
    if (seenNames.has(name)) {
      errors.push({ code: "thread_invalid", message: `线索名称重复：${name}` });
    }
    seenNames.add(name);

    const stateNorm = thread.state.trim();
    const isResolved = stateNorm === "resolved" || stateNorm === "兑现";
    const isOpen = stateNorm === "open" || stateNorm === "留白";
    if (!isResolved && !isOpen) {
      errors.push({
        code: "thread_invalid",
        message: `线索「${name}」结项状态只能是“兑现”或“留白”`,
      });
    } else if (isResolved) {
      resolved.push(name);
    } else {
      openEnds.push(name);
    }

    if (isPlaceholder(thread.reason)) {
      errors.push({
        code: "thread_invalid",
        message: `线索「${name}」结项说明不得为占位词`,
      });
    }

    if (thread.pathDocumentIds.length < 2) {
      errors.push({
        code: "thread_invalid",
        message: `线索「${name}」路径至少需要 2 章`,
      });
      continue;
    }

    for (let i = 0; i < thread.pathDocumentIds.length; i += 1) {
      const docId = thread.pathDocumentIds[i];
      const ord = graph.orderById.get(docId);
      if (ord === undefined) {
        errors.push({
          code: "thread_invalid",
          documentId: docId,
          message: `线索「${name}」引用了不存在的章节：${docId}`,
        });
        continue;
      }
      const list = nodeUsage.get(docId) ?? [];
      list.push(name);
      nodeUsage.set(docId, list);

      if (i > 0) {
        const prevId = thread.pathDocumentIds[i - 1];
        const prevOrd = graph.orderById.get(prevId);
        if (prevOrd !== undefined) {
          if (ord <= prevOrd) {
            errors.push({
              code: "thread_invalid",
              documentId: docId,
              message: `线索「${name}」路径章序必须严格递增`,
            });
          } else if (!canReachViaPrereqs(graph, prevId, docId)) {
            errors.push({
              code: "thread_invalid",
              documentId: docId,
              message: `线索「${name}」中 ${cid(prevOrd)} → ${cid(ord)} 无法沿前置章依赖到达`,
            });
          }
        }
      }
    }
  }

  const shared = [...nodeUsage.entries()]
    .filter(([, names]) => names.length >= 2)
    .map(([documentId, names]) => ({ documentId, threads: names }));

  return {
    count: threads.length,
    resolved,
    openEnds,
    shared,
    errors,
  };
}
