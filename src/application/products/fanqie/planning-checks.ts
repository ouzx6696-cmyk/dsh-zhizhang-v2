import { randomUUID } from "node:crypto";
import type {
  BlueprintCheckReportDto,
  CapacityEstimateDto,
  CapacityRowDto,
  ThreadEntryDto,
} from "../../../contracts/workspace-dto.ts";
import {
  checkOutlineStructure,
  checkThreads,
  estimateCapacity,
  impactOf,
  parseCapacityMarkdownTable,
  parseChapterWords,
  tracePrereqs,
  type BlueprintChapterNode,
  type BlueprintPlanInfo,
} from "../../../domain/fanqie/index.ts";
import { stmt } from "../../../storage/index.ts";
import { count, invalid, optionalText, text, type Input, type WorkspaceContext } from "../../context.ts";
import { loadProjectControls } from "./controls.ts";
import { assertFanqieProject } from "./shared.ts";

function parseJsonStringArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === "string" && v.trim().length > 0).map((v) => v.trim())
      : [];
  } catch {
    return [];
  }
}

export function loadThreads(ctx: WorkspaceContext, projectId: string): ThreadEntryDto[] {
  const rows = stmt(ctx.db, `
    SELECT id, project_id AS projectId, name, path_document_ids_json AS pathJson, state, reason, updated_at AS updatedAt
    FROM author_threads
    WHERE project_id = ?
    ORDER BY updated_at DESC, id ASC;
  `).all(projectId) as readonly {
    id: string;
    projectId: string;
    name: string;
    pathJson: string;
    state: string;
    reason: string;
    updatedAt: number;
  }[];
  return rows.map((r) => ({
    id: r.id,
    projectId: r.projectId,
    name: r.name,
    pathDocumentIds: parseJsonStringArray(r.pathJson),
    state: r.state === "留白" ? "留白" : "兑现",
    reason: r.reason,
    updatedAt: r.updatedAt,
  }));
}

export function listThreads(ctx: WorkspaceContext, input: Input): ThreadEntryDto[] {
  const projectId = text(input, "projectId");
  assertFanqieProject(ctx, projectId);
  return ctx.read(() => loadThreads(ctx, projectId));
}

export function saveThread(ctx: WorkspaceContext, input: Input): ThreadEntryDto {
  const projectId = text(input, "projectId");
  assertFanqieProject(ctx, projectId);
  const name = text(input, "name").trim();
  const stateRaw = typeof input.state === "string" ? input.state.trim() : "兑现";
  const state: "兑现" | "留白" = stateRaw === "留白" || stateRaw === "open" ? "留白" : "兑现";
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  const pathDocumentIds = Array.isArray(input.pathDocumentIds)
    ? input.pathDocumentIds.filter((v): v is string => typeof v === "string" && v.trim().length > 0).map((v) => v.trim())
    : [];
  const id = optionalText(input, "id") ?? randomUUID();

  return ctx.atomic(() => {
    const existing = stmt(ctx.db, "SELECT project_id AS projectId FROM author_threads WHERE id = ?;")
      .get(id) as { projectId: string } | undefined;
    if (existing && existing.projectId !== projectId) invalid("id", "project-mismatch");
    const updatedAt = Date.now();
    stmt(ctx.db, `
      INSERT INTO author_threads (id, project_id, name, path_document_ids_json, state, reason, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET
        name = excluded.name,
        path_document_ids_json = excluded.path_document_ids_json,
        state = excluded.state,
        reason = excluded.reason,
        updated_at = excluded.updated_at;
    `).run(id, projectId, name, JSON.stringify(pathDocumentIds), state, reason, updatedAt);
    ctx.event(projectId, "chapter", "thread.saved", { id, name });
    return { id, projectId, name, pathDocumentIds, state, reason, updatedAt };
  });
}

export function deleteThread(ctx: WorkspaceContext, input: Input): { readonly deleted: string } {
  const projectId = text(input, "projectId");
  assertFanqieProject(ctx, projectId);
  const id = text(input, "id");
  return ctx.atomic(() => {
    const existing = stmt(ctx.db, "SELECT id FROM author_threads WHERE id = ? AND project_id = ?;")
      .get(id, projectId) as { id: string } | undefined;
    if (!existing) invalid("id", "thread-not-found");
    stmt(ctx.db, "DELETE FROM author_threads WHERE id = ? AND project_id = ?;").run(id, projectId);
    ctx.event(projectId, "chapter", "thread.deleted", { id });
    return { deleted: id };
  });
}

export function loadCapacityRows(ctx: WorkspaceContext, projectId: string): CapacityRowDto[] {
  const rows = stmt(ctx.db, `
    SELECT id, project_id AS projectId, volume_label AS volumeLabel, act_label AS actLabel,
      kind, scene, loss, chapters, sort_order AS sortOrder
    FROM author_capacity_rows
    WHERE project_id = ?
    ORDER BY sort_order ASC, rowid ASC;
  `).all(projectId) as readonly {
    id: string;
    projectId: string;
    volumeLabel: string;
    actLabel: string;
    kind: string;
    scene: string;
    loss: string;
    chapters: number;
    sortOrder: number;
  }[];
  return rows.map((r) => ({
    id: r.id,
    projectId: r.projectId,
    volumeLabel: r.volumeLabel,
    actLabel: r.actLabel,
    kind: r.kind === "展开" || r.kind === "optional" ? "展开" : "必演",
    scene: r.scene,
    loss: r.loss,
    chapters: Math.max(1, r.chapters),
    sortOrder: r.sortOrder,
  }));
}

export function listCapacityRows(ctx: WorkspaceContext, input: Input): CapacityRowDto[] {
  const projectId = text(input, "projectId");
  assertFanqieProject(ctx, projectId);
  return ctx.read(() => loadCapacityRows(ctx, projectId));
}

export function saveCapacityRow(ctx: WorkspaceContext, input: Input): CapacityRowDto {
  const projectId = text(input, "projectId");
  assertFanqieProject(ctx, projectId);
  const scene = text(input, "scene").trim();
  const volumeLabel = typeof input.volumeLabel === "string" ? input.volumeLabel.trim() : "";
  const actLabel = typeof input.actLabel === "string" ? input.actLabel.trim() : "";
  const kindRaw = typeof input.kind === "string" ? input.kind.trim() : "必演";
  const kind: "必演" | "展开" = kindRaw === "展开" || kindRaw === "optional" ? "展开" : "必演";
  const loss = typeof input.loss === "string" ? input.loss.trim() : "";
  const chapters = input.chapters !== undefined ? Math.max(1, count(input, "chapters")) : 1;
  const id = optionalText(input, "id") ?? randomUUID();

  return ctx.atomic(() => {
    const existing = stmt(ctx.db, "SELECT project_id AS projectId, sort_order AS sortOrder FROM author_capacity_rows WHERE id = ?;")
      .get(id) as { projectId: string; sortOrder: number } | undefined;
    if (existing && existing.projectId !== projectId) invalid("id", "project-mismatch");
    let sortOrder = existing?.sortOrder ?? 0;
    if (input.sortOrder !== undefined) {
      sortOrder = count(input, "sortOrder");
    } else if (!existing) {
      const maxRow = stmt(ctx.db, "SELECT COALESCE(MAX(sort_order), 0) AS maxOrder FROM author_capacity_rows WHERE project_id = ?;")
        .get(projectId) as { maxOrder: number };
      sortOrder = maxRow.maxOrder + 1;
    }

    stmt(ctx.db, `
      INSERT INTO author_capacity_rows (id, project_id, volume_label, act_label, kind, scene, loss, chapters, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET
        volume_label = excluded.volume_label,
        act_label = excluded.act_label,
        kind = excluded.kind,
        scene = excluded.scene,
        loss = excluded.loss,
        chapters = excluded.chapters,
        sort_order = excluded.sort_order;
    `).run(id, projectId, volumeLabel, actLabel, kind, scene, loss, chapters, sortOrder);
    ctx.event(projectId, "chapter", "capacity_row.saved", { id, scene });
    return { id, projectId, volumeLabel, actLabel, kind, scene, loss, chapters, sortOrder };
  });
}

export function deleteCapacityRow(ctx: WorkspaceContext, input: Input): { readonly deleted: string } {
  const projectId = text(input, "projectId");
  assertFanqieProject(ctx, projectId);
  const id = text(input, "id");
  return ctx.atomic(() => {
    const existing = stmt(ctx.db, "SELECT id FROM author_capacity_rows WHERE id = ? AND project_id = ?;")
      .get(id, projectId) as { id: string } | undefined;
    if (!existing) invalid("id", "capacity-row-not-found");
    stmt(ctx.db, "DELETE FROM author_capacity_rows WHERE id = ? AND project_id = ?;").run(id, projectId);
    ctx.event(projectId, "chapter", "capacity_row.deleted", { id });
    return { deleted: id };
  });
}

export function blueprintCheckAction(ctx: WorkspaceContext, input: Input): BlueprintCheckReportDto {
  const projectId = text(input, "projectId");
  assertFanqieProject(ctx, projectId);
  const startDocId = optionalText(input, "startDocId");
  const endDocId = optionalText(input, "endDocId");
  const traceDocId = optionalText(input, "trace");
  const impactDocId = optionalText(input, "impact");
  const wantThreads = input.threads !== false;

  return ctx.read(() => {
    const order = ctx.chapterOrder(projectId);
    const docs = stmt(ctx.db, `
      SELECT a.id, a.title, a.volume_id AS volumeId, a.act_id AS actId, p.value AS planningJson
      FROM author_documents a
      LEFT JOIN author_planning p ON p.document_id = a.id
      WHERE a.project_id = ?;
    `).all(projectId) as readonly {
      id: string;
      title: string;
      volumeId: string | null;
      actId: string | null;
      planningJson: string | null;
    }[];
    const docById = new Map(docs.map((d) => [d.id, d]));

    const volumeCount = (stmt(ctx.db, "SELECT COUNT(*) AS n FROM author_volumes WHERE project_id = ?;").get(projectId) as { n: number }).n;
    const actCount = (stmt(ctx.db, "SELECT COUNT(*) AS n FROM author_acts WHERE project_id = ?;").get(projectId) as { n: number }).n;

    const nodes: BlueprintChapterNode[] = [];
    const plans = new Map<string, BlueprintPlanInfo>();

    order.forEach((docId, idx) => {
      const doc = docById.get(docId);
      if (!doc) return;
      nodes.push({
        documentId: doc.id,
        chapterNo: idx + 1,
        title: doc.title,
        volumeId: doc.volumeId,
        actId: doc.actId,
      });
      if (doc.planningJson) {
        try {
          const parsed = JSON.parse(doc.planningJson) as Record<string, unknown>;
          const prereqDocumentIds = Array.isArray(parsed.prereqDocumentIds)
            ? parsed.prereqDocumentIds.filter((v): v is string => typeof v === "string" && v.trim().length > 0)
            : [];
          const coreScene = typeof parsed.coreScene === "string" ? parsed.coreScene : undefined;
          plans.set(doc.id, {
            documentId: doc.id,
            coreScene,
            prereqDocumentIds,
            hasOutline: true,
          });
        } catch {
          plans.set(doc.id, { documentId: doc.id, hasOutline: false });
        }
      } else {
        plans.set(doc.id, { documentId: doc.id, hasOutline: false });
      }
    });

    const startIdx = startDocId ? order.indexOf(startDocId) : -1;
    const endIdx = endDocId ? order.indexOf(endDocId) : -1;
    const structure = checkOutlineStructure(nodes, plans, {
      ...(startIdx >= 0 ? { startChapterNo: startIdx + 1 } : {}),
      ...(endIdx >= 0 ? { endChapterNo: endIdx + 1 } : {}),
    });

    const path = traceDocId
      ? tracePrereqs(structure.graph, traceDocId)
      : impactDocId
        ? impactOf(structure.graph, impactDocId)
        : null;

    const threadEntries = wantThreads ? loadThreads(ctx, projectId) : [];
    const threadResult = wantThreads && threadEntries.length > 0
      ? checkThreads(threadEntries, structure.graph)
      : wantThreads
        ? { count: 0, resolved: [], openEnds: [], shared: [], errors: [] }
        : null;

    const allErrors = [
      ...structure.errors.map((e) => e.message),
      ...(threadResult ? threadResult.errors.map((e) => e.message) : []),
    ];

    return {
      ok: allErrors.length === 0,
      volumes: volumeCount,
      acts: actCount,
      chapters: structure.checkedChapters,
      errors: allErrors,
      outsideRefs: structure.graph.outsideRefs.map((r) => ({
        fromDocumentId: r.documentId,
        toDocumentId: r.targetId,
      })),
      path: path
        ? {
            mode: path.mode,
            origin: path.origin,
            direct: path.direct,
            related: path.related,
            crossVolume: path.crossVolume,
          }
        : null,
      threads: threadResult
        ? {
            count: threadResult.count,
            resolved: threadResult.resolved,
            openEnds: threadResult.openEnds,
            shared: threadResult.shared,
            errors: threadResult.errors.map((e) => e.message),
          }
        : null,
    };
  });
}

export function capacityEstimateAction(ctx: WorkspaceContext, input: Input): CapacityEstimateDto {
  const projectId = text(input, "projectId");
  assertFanqieProject(ctx, projectId);
  const targetHan = typeof input.targetHan === "number" && Number.isFinite(input.targetHan) && input.targetHan > 0
    ? Math.round(input.targetHan)
    : typeof input.target === "number" && Number.isFinite(input.target) && input.target > 0
      ? Math.round(input.target)
      : null;
  const markdownTable = typeof input.markdownTable === "string" ? input.markdownTable.trim() : "";

  return ctx.read(() => {
    const controls = loadProjectControls(ctx, projectId);
    const chapterWordsRaw = typeof input.chapterWords === "string" && input.chapterWords.trim()
      ? input.chapterWords.trim()
      : (controls.chapterWords || "2200");
    const band = parseChapterWords(chapterWordsRaw);
    const rows = markdownTable
      ? parseCapacityMarkdownTable(markdownTable)
      : loadCapacityRows(ctx, projectId);
    const res = estimateCapacity(rows, chapterWordsRaw, targetHan);

    // Compute per-act breakdown for the DTO
    const actMap = new Map<string, { volumeLabel: string; actLabel: string; compactChapters: number; expandedChapters: number }>();
    for (const r of rows) {
      const vol = r.volumeLabel.trim() || "第一卷";
      const act = r.actLabel.trim() || "第一幕";
      const key = `${vol}::${act}`;
      let entry = actMap.get(key);
      if (!entry) {
        entry = { volumeLabel: vol, actLabel: act, compactChapters: 0, expandedChapters: 0 };
        actMap.set(key, entry);
      }
      const ch = typeof r.chapters === "number" && r.chapters >= 1 ? r.chapters : 1;
      entry.expandedChapters += ch;
      if (r.kind === "必演" || r.kind === "required") entry.compactChapters += ch;
    }

    return {
      ok: res.ok,
      errors: res.errors,
      chapterWords: [band.lo, band.hi],
      compact: res.compact,
      expanded: res.expanded,
      volumes: res.volumes.map((v) => ({
        volumeLabel: v.volumeLabel,
        compactChapters: v.compactChapters,
        expandedChapters: v.expandedChapters,
      })),
      acts: [...actMap.values()],
      targetHan: res.targetHan,
      gapHan: res.gapHan,
      excessHan: res.excessHan,
      minimumExtraChapters: res.minimumExtraChapters,
      advice: res.advice,
    };
  });
}
