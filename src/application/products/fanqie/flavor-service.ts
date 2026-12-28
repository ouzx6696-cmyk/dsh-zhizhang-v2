import { randomUUID } from "node:crypto";
import type { FlavorContractDto, VoiceSampleDto } from "../../../contracts/workspace-dto.ts";
import { splitFlavorTerms, type FlavorContract } from "../../../domain/fanqie/index.ts";
import { stmt } from "../../../storage/index.ts";
import { count, invalid, optionalText, text, type Input, type WorkspaceContext } from "../../context.ts";
import { markBookPrefixDirty } from "./cache-snapshot.ts";
import { assertChapterInProject, assertFanqieProject } from "./shared.ts";

interface RawFlavorRow {
  readonly projectId: string;
  readonly gaze: string;
  readonly warmth: string;
  readonly povDialogue: string;
  readonly coldStart: string;
  readonly bannedJson: string;
  readonly projectBannedJson: string;
  readonly watchJson: string;
  readonly exemptJson: string;
  readonly povSwitchPolicy: string;
  readonly updatedAt: number;
}

function parseJsonStringArray(raw: string | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === "string" && v.trim().length > 0).map((v) => v.trim())
      : [];
  } catch {
    return [];
  }
}

function normalizeTermField(raw: unknown, fallback: readonly string[]): string[] {
  if (raw === undefined) return [...fallback];
  if (Array.isArray(raw)) {
    return [...new Set(raw.map((v) => String(v).trim()).filter((v) => [...v].length >= 2))];
  }
  if (typeof raw === "string") {
    return splitFlavorTerms(raw);
  }
  return [...fallback];
}

export function loadFlavorContract(ctx: WorkspaceContext, projectId: string): FlavorContractDto {
  const row = stmt(ctx.db, `
    SELECT project_id AS projectId, gaze, warmth, pov_dialogue AS povDialogue,
      cold_start AS coldStart, banned_json AS bannedJson,
      project_banned_json AS projectBannedJson, watch_json AS watchJson,
      exempt_json AS exemptJson, pov_switch_policy AS povSwitchPolicy,
      updated_at AS updatedAt
    FROM author_flavor_contract
    WHERE project_id = ?;
  `).get(projectId) as RawFlavorRow | undefined;

  if (row) {
    return {
      projectId: row.projectId,
      gaze: row.gaze,
      warmth: row.warmth,
      povDialogue: row.povDialogue,
      coldStart: row.coldStart,
      banned: parseJsonStringArray(row.bannedJson),
      projectBanned: parseJsonStringArray(row.projectBannedJson),
      watch: parseJsonStringArray(row.watchJson),
      exempt: parseJsonStringArray(row.exemptJson),
      povSwitchPolicy: row.povSwitchPolicy,
      updatedAt: row.updatedAt,
    };
  }

  // Fallback seed from legacy author_project_slop_config so existing books stay compatible
  const legacy = stmt(ctx.db, `
    SELECT custom_banned_json AS customBannedJson, whitelist_json AS whitelistJson, updated_at AS updatedAt
    FROM author_project_slop_config
    WHERE project_id = ?;
  `).get(projectId) as { customBannedJson?: string; whitelistJson?: string; updatedAt?: number } | undefined;

  return {
    projectId,
    gaze: "",
    warmth: "",
    povDialogue: "",
    coldStart: "",
    banned: parseJsonStringArray(legacy?.customBannedJson),
    projectBanned: [],
    watch: [],
    exempt: parseJsonStringArray(legacy?.whitelistJson),
    povSwitchPolicy: "",
    updatedAt: legacy?.updatedAt ?? 0,
  };
}

export function toDomainFlavorContract(dto: FlavorContractDto): FlavorContract {
  return {
    gaze: dto.gaze,
    warmth: dto.warmth,
    povDialogue: dto.povDialogue,
    coldStart: dto.coldStart,
    povSwitchPolicy: dto.povSwitchPolicy,
    banned: dto.banned,
    projectBanned: dto.projectBanned,
    watch: dto.watch,
    exempt: dto.exempt,
  };
}

export function getFlavorContract(ctx: WorkspaceContext, input: Input): FlavorContractDto {
  const projectId = text(input, "projectId");
  assertFanqieProject(ctx, projectId);
  return ctx.read(() => loadFlavorContract(ctx, projectId));
}

export function saveFlavorContract(ctx: WorkspaceContext, input: Input): FlavorContractDto {
  const projectId = text(input, "projectId");
  assertFanqieProject(ctx, projectId);
  return ctx.atomic(() => {
    const existing = loadFlavorContract(ctx, projectId);
    const gaze = typeof input.gaze === "string" ? input.gaze.trim() : existing.gaze;
    const warmth = typeof input.warmth === "string" ? input.warmth.trim() : existing.warmth;
    const povDialogue = typeof input.povDialogue === "string" ? input.povDialogue.trim() : existing.povDialogue;
    const coldStart = typeof input.coldStart === "string" ? input.coldStart.trim() : existing.coldStart;
    const povSwitchPolicy = typeof input.povSwitchPolicy === "string" ? input.povSwitchPolicy.trim() : existing.povSwitchPolicy;
    const banned = normalizeTermField(input.banned, existing.banned);
    const projectBanned = normalizeTermField(input.projectBanned, existing.projectBanned);
    const watch = normalizeTermField(input.watch, existing.watch);
    const exempt = normalizeTermField(input.exempt, existing.exempt);
    const updatedAt = Date.now();

    stmt(ctx.db, `
      INSERT INTO author_flavor_contract (
        project_id, gaze, warmth, pov_dialogue, cold_start,
        banned_json, project_banned_json, watch_json, exempt_json,
        pov_switch_policy, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (project_id) DO UPDATE SET
        gaze = excluded.gaze,
        warmth = excluded.warmth,
        pov_dialogue = excluded.pov_dialogue,
        cold_start = excluded.cold_start,
        banned_json = excluded.banned_json,
        project_banned_json = excluded.project_banned_json,
        watch_json = excluded.watch_json,
        exempt_json = excluded.exempt_json,
        pov_switch_policy = excluded.pov_switch_policy,
        updated_at = excluded.updated_at;
    `).run(
      projectId,
      gaze,
      warmth,
      povDialogue,
      coldStart,
      JSON.stringify(banned),
      JSON.stringify(projectBanned),
      JSON.stringify(watch),
      JSON.stringify(exempt),
      povSwitchPolicy,
      updatedAt,
    );

    markBookPrefixDirty(ctx, projectId);
    ctx.event(projectId, "setting", "flavor.saved", { projectId });

    return {
      projectId,
      gaze,
      warmth,
      povDialogue,
      coldStart,
      banned,
      projectBanned,
      watch,
      exempt,
      povSwitchPolicy,
      updatedAt,
    };
  });
}

export function loadVoiceSamples(ctx: WorkspaceContext, projectId: string): VoiceSampleDto[] {
  return stmt(ctx.db, `
    SELECT id, project_id AS projectId, source_document_id AS sourceDocumentId,
      situation, text, sort_order AS sortOrder, created_at AS createdAt
    FROM author_voice_samples
    WHERE project_id = ?
    ORDER BY sort_order ASC, created_at ASC, id ASC;
  `).all(projectId) as VoiceSampleDto[];
}

export function listVoiceSamples(ctx: WorkspaceContext, input: Input): VoiceSampleDto[] {
  const projectId = text(input, "projectId");
  assertFanqieProject(ctx, projectId);
  return ctx.read(() => loadVoiceSamples(ctx, projectId));
}

export function saveVoiceSample(ctx: WorkspaceContext, input: Input): VoiceSampleDto {
  const projectId = text(input, "projectId");
  assertFanqieProject(ctx, projectId);
  const sampleText = text(input, "text").trim();
  const situation = typeof input.situation === "string" ? input.situation.trim() : "";
  const sourceDocumentId = input.sourceDocumentId === null || input.sourceDocumentId === ""
    ? null
    : (optionalText(input, "sourceDocumentId") ?? null);
  const id = optionalText(input, "id") ?? randomUUID();

  return ctx.atomic(() => {
    if (sourceDocumentId) {
      assertChapterInProject(ctx, projectId, sourceDocumentId, "sourceDocumentId");
    }
    const existing = stmt(ctx.db, `
      SELECT id, project_id AS projectId, sort_order AS sortOrder, created_at AS createdAt
      FROM author_voice_samples WHERE id = ?;
    `).get(id) as { id: string; projectId: string; sortOrder: number; createdAt: number } | undefined;

    if (existing && existing.projectId !== projectId) {
      invalid("id", "project-mismatch");
    }

    let sortOrder = existing?.sortOrder ?? 0;
    if (input.sortOrder !== undefined) {
      sortOrder = count(input, "sortOrder");
    } else if (!existing) {
      const maxRow = stmt(ctx.db, `
        SELECT COALESCE(MAX(sort_order), 0) AS maxOrder FROM author_voice_samples WHERE project_id = ?;
      `).get(projectId) as { maxOrder: number };
      sortOrder = maxRow.maxOrder + 1;
    }
    const createdAt = existing?.createdAt ?? Date.now();

    stmt(ctx.db, `
      INSERT INTO author_voice_samples (id, project_id, source_document_id, situation, text, sort_order, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET
        source_document_id = excluded.source_document_id,
        situation = excluded.situation,
        text = excluded.text,
        sort_order = excluded.sort_order;
    `).run(id, projectId, sourceDocumentId, situation, sampleText, sortOrder, createdAt);

    markBookPrefixDirty(ctx, projectId);
    ctx.event(projectId, "setting", "voice_sample.saved", { id, sourceDocumentId });

    return {
      id,
      projectId,
      sourceDocumentId,
      situation,
      text: sampleText,
      sortOrder,
      createdAt,
    };
  });
}

export function deleteVoiceSample(ctx: WorkspaceContext, input: Input): { readonly deleted: string } {
  const projectId = text(input, "projectId");
  assertFanqieProject(ctx, projectId);
  const id = text(input, "id");
  return ctx.atomic(() => {
    const existing = stmt(ctx.db, "SELECT id FROM author_voice_samples WHERE id = ? AND project_id = ?;")
      .get(id, projectId) as { id: string } | undefined;
    if (!existing) invalid("id", "voice-sample-not-found");
    stmt(ctx.db, "DELETE FROM author_voice_samples WHERE id = ? AND project_id = ?;").run(id, projectId);
    markBookPrefixDirty(ctx, projectId);
    ctx.event(projectId, "setting", "voice_sample.deleted", { id });
    return { deleted: id };
  });
}
