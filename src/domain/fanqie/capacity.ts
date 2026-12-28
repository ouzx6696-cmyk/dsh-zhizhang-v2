// Pure capacity estimator (紧凑版 / 展开版容量复算, B41, B42, G46).

import { parseChapterWords } from "./book-profile.ts";
import { isPlaceholder } from "./blueprint.ts";

export type CapacityRowKind = "required" | "optional";

export interface CapacityRowInput {
  readonly id?: string;
  readonly volumeLabel: string;
  readonly actLabel: string;
  readonly kind: CapacityRowKind | "必演" | "展开";
  readonly scene: string;
  readonly loss: string;
  readonly chapters?: number;
}

export interface CapacitySpanSummary {
  readonly chapters: number;
  readonly hanMin: number;
  readonly hanMax: number;
}

export interface CapacityVolumeBreakdown {
  readonly volumeLabel: string;
  readonly compactChapters: number;
  readonly expandedChapters: number;
  readonly acts: number;
}

export interface CapacityEstimateResult {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly compact: CapacitySpanSummary;
  readonly expanded: CapacitySpanSummary;
  readonly volumes: readonly CapacityVolumeBreakdown[];
  readonly acts: number;
  readonly targetHan: number | null;
  readonly gapHan: number;
  readonly excessHan: number;
  readonly minimumExtraChapters: number;
  readonly advice: string;
}

function normalizeKind(raw: string): CapacityRowKind | null {
  const s = raw.trim().toLowerCase();
  if (s === "required" || s === "必演") return "required";
  if (s === "optional" || s === "展开") return "optional";
  return null;
}

/** Parses a 5-column Markdown capacity table (`| 卷 | 幕 | 方案 | 独立主戏 | 删去损失 |`). */
export function parseCapacityMarkdownTable(md: string): CapacityRowInput[] {
  const rows: CapacityRowInput[] = [];
  for (const rawLine of md.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line.startsWith("|")) continue;
    const cells = line
      .replace(/^\|/u, "")
      .replace(/\|$/u, "")
      .split("|")
      .map((c) => c.trim());
    if (cells.length < 5) continue;
    if (cells.every((c) => /^[-:\s]+$/u.test(c))) continue;
    if (cells[0] === "卷" || cells[2] === "方案") continue;
    const kind = normalizeKind(cells[2]);
    if (!kind) continue;
    rows.push({
      volumeLabel: cells[0],
      actLabel: cells[1],
      kind,
      scene: cells[3],
      loss: cells[4],
      chapters: cells[5] && /^\d+$/u.test(cells[5]) ? Number.parseInt(cells[5], 10) : 1,
    });
  }
  return rows;
}

/**
 * Estimates compact vs expanded book capacity from structured capacity rows
 * and book profile `chapterWords` (G46, B41, B42).
 */
export function estimateCapacity(
  rows: readonly CapacityRowInput[],
  chapterWords: unknown,
  targetHan?: number | null,
): CapacityEstimateResult {
  const band = parseChapterWords(chapterWords);
  const errors: string[] = [];
  const seenScenes = new Set<string>();
  const actRequiredCount = new Map<string, number>();
  const seenVolActs: string[] = [];
  const closedVolActs = new Set<string>();
  let currentVolAct = "";

  let compactChapters = 0;
  let expandedChapters = 0;
  const volMap = new Map<string, { compact: number; expanded: number; acts: Set<string> }>();

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    const kind = normalizeKind(String(row.kind));
    if (!kind) {
      errors.push(`第 ${i + 1} 行方案只能是“必演”或“展开”`);
      continue;
    }
    const vol = row.volumeLabel.trim() || "第一卷";
    const act = row.actLabel.trim() || "第一幕";
    const scene = row.scene.trim();
    if (isPlaceholder(scene)) {
      errors.push(`第 ${i + 1} 行独立主戏不能为空或占位词`);
    } else if (seenScenes.has(scene)) {
      errors.push(`独立主戏重复：「${scene}」`);
    } else {
      seenScenes.add(scene);
    }
    if (isPlaceholder(row.loss)) {
      errors.push(`第 ${i + 1} 行「${scene || "未命名"}」缺少有效删去损失说明`);
    }

    const volActKey = `${vol}::${act}`;
    if (volActKey !== currentVolAct) {
      if (closedVolActs.has(volActKey)) {
        errors.push(`同卷同幕未连续排列：${vol} / ${act}`);
      }
      if (currentVolAct) closedVolActs.add(currentVolAct);
      currentVolAct = volActKey;
      seenVolActs.push(volActKey);
    }

    const ch = typeof row.chapters === "number" && Number.isInteger(row.chapters) && row.chapters >= 1 ? row.chapters : 1;
    expandedChapters += ch;
    if (kind === "required") {
      compactChapters += ch;
      actRequiredCount.set(volActKey, (actRequiredCount.get(volActKey) ?? 0) + 1);
    }

    let volEntry = volMap.get(vol);
    if (!volEntry) {
      volEntry = { compact: 0, expanded: 0, acts: new Set() };
      volMap.set(vol, volEntry);
    }
    volEntry.acts.add(act);
    volEntry.expanded += ch;
    if (kind === "required") volEntry.compact += ch;
  }

  for (const volActKey of new Set(seenVolActs)) {
    if ((actRequiredCount.get(volActKey) ?? 0) < 1) {
      const [vol, act] = volActKey.split("::");
      errors.push(`${vol} / ${act} 至少需要一场“必演”主戏`);
    }
  }

  const compact: CapacitySpanSummary = {
    chapters: compactChapters,
    hanMin: compactChapters * band.lo,
    hanMax: compactChapters * band.hi,
  };
  const expanded: CapacitySpanSummary = {
    chapters: expandedChapters,
    hanMin: expandedChapters * band.lo,
    hanMax: expandedChapters * band.hi,
  };

  const target = typeof targetHan === "number" && Number.isFinite(targetHan) && targetHan > 0 ? Math.round(targetHan) : null;
  const gapHan = target !== null ? Math.max(0, target - expanded.hanMax) : 0;
  const excessHan = target !== null ? Math.max(0, compact.hanMin - target) : 0;
  const minimumExtraChapters = gapHan > 0 ? Math.ceil(gapHan / Math.max(1, band.hi)) : 0;

  let advice = "当前容量区间与目标篇幅匹配。";
  if (rows.length === 0) {
    advice = "尚未录入独立主戏容量行。";
  } else if (gapHan > 0) {
    advice = `目标字数高于展开上限 ${gapHan.toLocaleString("zh-CN")} 字（至少需补 ${minimumExtraChapters} 章）：建议引入新利益方或改写终局条件后复算，若仍不够则缩短目标篇幅。`;
  } else if (excessHan > 0) {
    advice = `目标字数低于紧凑下限 ${excessHan.toLocaleString("zh-CN")} 字：建议收缩时间跨度或合并重复卷幕。`;
  }

  return {
    ok: errors.length === 0,
    errors,
    compact,
    expanded,
    volumes: [...volMap.entries()].map(([volumeLabel, v]) => ({
      volumeLabel,
      compactChapters: v.compact,
      expandedChapters: v.expanded,
      acts: v.acts.size,
    })),
    acts: new Set(seenVolActs).size,
    targetHan: target,
    gapHan,
    excessHan,
    minimumExtraChapters,
    advice,
  };
}
