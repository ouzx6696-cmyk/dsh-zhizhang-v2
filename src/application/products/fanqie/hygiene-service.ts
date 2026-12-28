import { randomUUID } from "node:crypto";
import type {
  ChapterHygieneReportDto,
  HygieneFindingDto,
  StockpileStatsDto,
} from "../../../contracts/workspace-dto.ts";
import {
  auditTitles,
  buildBookProfile,
  countFanqie,
  countHan,
  inspectChapterHygiene,
  inspectCrossChapterHygiene,
  inspectSeams,
  type ChapterHygieneReport,
  type HygieneFinding,
} from "../../../domain/fanqie/index.ts";
import { parseChapterRange } from "../../../domain/shared/index.ts";
import { stmt } from "../../../storage/index.ts";
import { invalid, optionalText, text, type Input, type WorkspaceContext } from "../../context.ts";
import { loadProjectControls } from "./controls.ts";
import { loadFlavorContract, toDomainFlavorContract } from "./flavor-service.ts";
import { assertFanqieProject } from "./shared.ts";

function toFindingDto(finding: HygieneFinding): HygieneFindingDto {
  return {
    code: finding.code,
    track: finding.track,
    severity: finding.severity,
    message: finding.message,
    count: finding.count,
    samples: finding.quotes,
    fixTip: finding.repairTip,
    keepBoundary: finding.keepBoundary,
  };
}

export function toHygieneReportDto(
  report: ChapterHygieneReport,
  meta: {
    readonly documentId?: string;
    readonly revisionId?: string | null;
    readonly candidateId?: string | null;
  } = {},
): ChapterHygieneReportDto {
  const blockedMechanical = report.mechanicalHard.length > 0;
  const blockedStrict = blockedMechanical || report.hard.length > 0;
  const blockedStrictFlavor = blockedStrict || report.hardFlavorCount > 0;
  return {
    ...(meta.documentId ? { documentId: meta.documentId } : {}),
    ...(meta.revisionId !== undefined ? { revisionId: meta.revisionId } : {}),
    ...(meta.candidateId !== undefined ? { candidateId: meta.candidateId } : {}),
    hanCount: report.hanCount,
    fanqieCount: report.fanqieCount,
    mechanicalHard: report.mechanicalHard.map(toFindingDto),
    mechanicalHints: report.mechanicalHints.map(toFindingDto),
    hard: report.hard.map(toFindingDto),
    vitality: report.vitality.map(toFindingDto),
    flavorHardCount: report.hardFlavorCount,
    flavorWatchCount: report.watchFlavorCount,
    rhythm: {
      carrier: report.rhythm.carrier,
      register: report.rhythm.register,
      rhythm: report.rhythm.rhythm,
      hanCount: report.rhythm.hanCount,
      fanqieCount: report.rhythm.fanqieCount,
      paragraphCount: report.rhythm.paragraphCount,
      avgParagraphChars: report.rhythm.avgParaHan,
      paragraphCv: report.rhythm.paraLenCv,
      dialogueParagraphRatio: report.rhythm.dialogueParaShare,
      colloquialPerK: report.rhythm.colloqPerK,
      semiClassicalPer10k: report.rhythm.semiClassicalPer10k,
      exclamationPerK: report.rhythm.exclPerK,
      avgNarrativeSentenceChars: report.rhythm.avgNarrativeSentenceHan,
      bareShortSentenceRatio: report.rhythm.bareShortSentenceShare,
      avgClauseChars: report.rhythm.avgClauseHan,
    },
    blocked: report.blocked,
    blockedStrict,
    blockedStrictFlavor,
  };
}

export function inspectBodyHygiene(
  ctx: WorkspaceContext,
  projectId: string,
  body: string,
  opts: {
    readonly documentId?: string;
    readonly revisionId?: string | null;
    readonly candidateId?: string | null;
    readonly targetLength?: number;
    readonly wantHygiene?: boolean;
    readonly strict?: boolean;
    readonly strictFlavor?: boolean;
  } = {},
): ChapterHygieneReportDto {
  const controls = loadProjectControls(ctx, projectId);
  const flavorDto = loadFlavorContract(ctx, projectId);
  const contract = toDomainFlavorContract(flavorDto);
  const profile = buildBookProfile({
    carrier: controls.carrier,
    pacingTier: controls.pacingTier,
    register: controls.register,
    genreTags: controls.genreTags,
    chapterWords: controls.chapterWords,
    targetLength: opts.targetLength,
    entryMode: controls.entryMode,
    storyDriver: controls.storyDriver,
    dailyTarget: controls.dailyTarget,
    publishedThroughDocumentId: controls.publishedThroughDocumentId,
    ignoreNames: controls.ignoreNames,
  });
  const report = inspectChapterHygiene(body, {
    profile,
    contract,
    ignoreNames: controls.ignoreNames,
    wantHygiene: opts.wantHygiene ?? true,
    strict: opts.strict ?? true,
    strictFlavor: opts.strictFlavor ?? false,
  });
  return toHygieneReportDto(report, {
    documentId: opts.documentId,
    revisionId: opts.revisionId,
    candidateId: opts.candidateId,
  });
}

export function persistHygieneReport(
  ctx: WorkspaceContext,
  projectId: string,
  documentId: string,
  report: ChapterHygieneReportDto,
): void {
  stmt(ctx.db, `
    INSERT INTO author_hygiene_reports (id, project_id, document_id, revision_id, candidate_id, report_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?);
  `).run(
    randomUUID(),
    projectId,
    documentId,
    report.revisionId ?? null,
    report.candidateId ?? null,
    JSON.stringify(report),
    Date.now(),
  );
}

export function loadLatestHygieneReport(
  ctx: WorkspaceContext,
  documentId: string,
  candidateId?: string | null,
): ChapterHygieneReportDto | null {
  const row = candidateId
    ? (stmt(ctx.db, `
        SELECT report_json AS reportJson FROM author_hygiene_reports
        WHERE document_id = ? AND candidate_id = ?
        ORDER BY created_at DESC LIMIT 1;
      `).get(documentId, candidateId) as { reportJson?: string } | undefined)
    : (stmt(ctx.db, `
        SELECT report_json AS reportJson FROM author_hygiene_reports
        WHERE document_id = ? AND candidate_id IS NULL
        ORDER BY created_at DESC LIMIT 1;
      `).get(documentId) as { reportJson?: string } | undefined);

  if (!row?.reportJson) return null;
  try {
    return JSON.parse(row.reportJson) as ChapterHygieneReportDto;
  } catch {
    return null;
  }
}

export function inspectCandidateHygiene(
  ctx: WorkspaceContext,
  projectId: string,
  documentId: string,
  candidateId: string,
  body: string,
): ChapterHygieneReportDto {
  const plan = ctx.planning(documentId);
  const targetLength = typeof plan?.target === "number" ? plan.target : undefined;
  const report = inspectBodyHygiene(ctx, projectId, body, {
    documentId,
    candidateId,
    targetLength,
    strict: true,
    strictFlavor: true,
  });
  persistHygieneReport(ctx, projectId, documentId, report);
  return report;
}

export function getStockpileStats(ctx: WorkspaceContext, projectId: string): StockpileStatsDto {
  const controls = loadProjectControls(ctx, projectId);
  const order = ctx.chapterOrder(projectId);
  const rows = stmt(ctx.db, `
    SELECT a.id, COALESCE(r.body, '') AS body
    FROM author_documents a
    JOIN documents d ON d.document_id = a.id
    LEFT JOIN revisions r ON r.revision_id = d.current_revision_id
    WHERE a.project_id = ?;
  `).all(projectId) as readonly { id: string; body: string }[];
  const bodyById = new Map(rows.map((r) => [r.id, r.body]));

  const publishedThrough = controls.publishedThroughDocumentId ?? null;
  const publishedIdx = publishedThrough ? order.indexOf(publishedThrough) : -1;

  let totalChapters = 0;
  let totalHan = 0;
  let totalFanqie = 0;
  let minHan = Number.POSITIVE_INFINITY;
  let maxHan = 0;
  let publishedChapters = 0;
  let stockpileChapters = 0;
  let stockpileHan = 0;

  for (let i = 0; i < order.length; i += 1) {
    const id = order[i];
    const body = bodyById.get(id) ?? "";
    const han = countHan(body);
    const fq = countFanqie(body);
    totalChapters += 1;
    totalHan += han;
    totalFanqie += fq;
    if (han > 0) {
      if (han < minHan) minHan = han;
      if (han > maxHan) maxHan = han;
    }
    if (publishedIdx >= 0 && i <= publishedIdx) {
      publishedChapters += 1;
    } else if (han > 0) {
      stockpileChapters += 1;
      stockpileHan += han;
    }
  }

  const dailyTarget = controls.dailyTarget ?? 0;
  const stockpileDays = dailyTarget > 0 ? Math.round((stockpileHan / dailyTarget) * 10) / 10 : null;

  return {
    projectId,
    totalChapters,
    totalHan,
    totalFanqie,
    avgHan: totalChapters > 0 ? Math.round(totalHan / totalChapters) : 0,
    minHan: Number.isFinite(minHan) ? minHan : 0,
    maxHan,
    publishedThroughDocumentId: publishedThrough,
    publishedChapters,
    stockpileChapters,
    stockpileHan,
    dailyTarget,
    stockpileDays,
  };
}

export function getStockpileStatsAction(ctx: WorkspaceContext, input: Input): StockpileStatsDto {
  const projectId = text(input, "projectId");
  assertFanqieProject(ctx, projectId);
  return ctx.read(() => getStockpileStats(ctx, projectId));
}

export function checkHygieneAction(ctx: WorkspaceContext, input: Input) {
  const projectId = text(input, "projectId");
  assertFanqieProject(ctx, projectId);
  const documentId = optionalText(input, "documentId");
  const candidateId = optionalText(input, "candidateId");
  const rangeExpr = optionalText(input, "range");
  const strict = input.strict === true;
  const strictFlavor = input.strictFlavor === true;
  const wantSeam = input.seams === true;
  const wantTitles = input.titles === true;
  const titleRefText = typeof input.titleRefText === "string" ? input.titleRefText : "";

  return ctx.read(() => {
    const controls = loadProjectControls(ctx, projectId);
    const contract = toDomainFlavorContract(loadFlavorContract(ctx, projectId));
    const baseProfile = buildBookProfile({
      carrier: controls.carrier,
      pacingTier: controls.pacingTier,
      register: controls.register,
      genreTags: controls.genreTags,
      chapterWords: controls.chapterWords,
      entryMode: controls.entryMode,
      storyDriver: controls.storyDriver,
      dailyTarget: controls.dailyTarget,
      publishedThroughDocumentId: controls.publishedThroughDocumentId,
      ignoreNames: controls.ignoreNames,
    });

    const order = ctx.chapterOrder(projectId);
    const docs = stmt(ctx.db, `
      SELECT a.id, a.title, d.current_revision_id AS revisionId, COALESCE(r.body, '') AS body
      FROM author_documents a
      JOIN documents d ON d.document_id = a.id
      LEFT JOIN revisions r ON r.revision_id = d.current_revision_id
      WHERE a.project_id = ?;
    `).all(projectId) as readonly { id: string; title: string; revisionId: string | null; body: string }[];
    const docById = new Map(docs.map((d) => [d.id, d]));

    // Candidate single-check path
    if (candidateId) {
      const cand = stmt(ctx.db, `
        SELECT c.candidate_id AS candidateId, c.document_id AS documentId, c.body
        FROM candidates c
        JOIN author_documents a ON a.id = c.document_id
        WHERE c.candidate_id = ? AND a.project_id = ?;
      `).get(candidateId, projectId) as { candidateId: string; documentId: string; body: string } | undefined;
      if (!cand) invalid("candidateId", "candidate-not-found");
      const plan = ctx.planning(cand.documentId);
      const profile = typeof plan?.target === "number" && !controls.chapterWords
        ? buildBookProfile({ ...baseProfile, targetLength: plan.target })
        : baseProfile;
      const raw = inspectChapterHygiene(cand.body, {
        profile,
        contract,
        ignoreNames: controls.ignoreNames,
        wantHygiene: true,
        strict,
        strictFlavor,
      });
      const dto = toHygieneReportDto(raw, { documentId: cand.documentId, candidateId: cand.candidateId });
      return {
        projectId,
        blocked: dto.blocked,
        chapters: [{ documentId: cand.documentId, title: docById.get(cand.documentId)?.title ?? "", chapterNo: order.indexOf(cand.documentId) + 1, report: dto }],
        seams: [],
        titles: null,
        stockpile: getStockpileStats(ctx, projectId),
      };
    }

    let targetIds: string[];
    if (documentId) {
      if (!docById.has(documentId)) invalid("documentId", "document-not-found");
      targetIds = [documentId];
    } else if (rangeExpr) {
      const nums = parseChapterRange(rangeExpr, order.length);
      targetIds = nums.map((n) => order[n - 1]).filter((id): id is string => Boolean(id));
    } else {
      targetIds = [...order];
    }

    const rawEntries: Array<{
      readonly documentId: string;
      readonly chapterNo: number;
      readonly title: string;
      readonly revisionId: string | null;
      readonly body: string;
      readonly raw: ChapterHygieneReport;
    }> = [];

    for (const id of targetIds) {
      const doc = docById.get(id);
      if (!doc) continue;
      const plan = ctx.planning(id);
      const profile = typeof plan?.target === "number" && !controls.chapterWords
        ? buildBookProfile({ ...baseProfile, targetLength: plan.target })
        : baseProfile;
      const raw = inspectChapterHygiene(doc.body, {
        profile,
        contract,
        ignoreNames: controls.ignoreNames,
        wantHygiene: true,
        strict,
        strictFlavor,
      });
      rawEntries.push({
        documentId: id,
        chapterNo: order.indexOf(id) + 1,
        title: doc.title,
        revisionId: doc.revisionId,
        body: doc.body,
        raw,
      });
    }

    const crossMap = rawEntries.length >= 2
      ? inspectCrossChapterHygiene(rawEntries.map((e) => ({ documentId: e.documentId, chapterNo: e.chapterNo, report: e.raw })))
      : new Map<string, HygieneFinding>();

    const chapters = rawEntries.map((entry) => {
      const crossFinding = crossMap.get(entry.documentId);
      const dto = toHygieneReportDto(entry.raw, {
        documentId: entry.documentId,
        revisionId: entry.revisionId,
      });
      const finalDto: ChapterHygieneReportDto = crossFinding
        ? { ...dto, vitality: [...dto.vitality, toFindingDto(crossFinding)] }
        : dto;
      return {
        documentId: entry.documentId,
        chapterNo: entry.chapterNo,
        title: entry.title,
        report: finalDto,
      };
    });

    const seams = wantSeam
      ? inspectSeams(rawEntries.map((e) => ({ documentId: e.documentId, chapterNo: e.chapterNo, title: e.title, body: e.body })))
      : [];

    const extraTitles = titleRefText
      ? titleRefText
          .split(/\r?\n/u)
          .map((line) => line.trim())
          .filter(Boolean)
          .map((title, idx) => ({ id: `ref-${idx + 1}`, chapterNo: idx + 1, title }))
      : [];
    const titles = wantTitles
      ? auditTitles(
          rawEntries.map((e) => ({ id: e.documentId, chapterNo: e.chapterNo, title: e.title })),
          extraTitles,
        )
      : null;

    return {
      projectId,
      blocked: chapters.some((c) => c.report.blocked),
      chapters,
      seams,
      titles,
      stockpile: getStockpileStats(ctx, projectId),
    };
  });
}
