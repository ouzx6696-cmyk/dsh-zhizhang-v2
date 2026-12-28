import type {
  ChapterVersionDto,
  ContextAssemblyReportDto,
  ContextTuningConfigDto,
  TechniqueRecommendationDto,
} from "../../../contracts/workspace-dto.ts";
import type { WorkbenchShellHost } from "../plugins/types.ts";
import { el } from "../store.ts";
import { createButton, createInput } from "../ui/primitives.ts";

const STATUS_LABELS: Readonly<Record<string, string>> = {
  included: "已带入",
  truncated: "按配额裁剪",
  dropped: "超出配额略过",
  empty: "无内容",
  disabled: "已关闭",
};

const TIER_LABELS: Readonly<Record<string, string>> = {
  l1: "全书底本",
  l2: "卷幕脉络",
  l3: "本章装配",
};

const FALLBACK_DEFAULT_TUNING: ContextTuningConfigDto = {
  defaultTokenLimit: 16_000,
  inputBudgetRatio: 0.72,
  l1BudgetTokens: 8_192,
  l1DirtyThreshold: 10,
  l2MilestoneChunkSize: 10,
  prevTailChars: 1_200,
  rollingSummaryCount: 9,
  relatedHistoryTopK: 4,
  relatedHistoryRecentExclude: 5,
  antiEchoWindow: 3,
  staleForeshadowGap: 20,
  includeL1BookBible: true,
  includeL2VolumeMilestones: true,
  includePovBoundary: true,
  includeDueForeshadows: true,
  includeAntiEchoGuard: true,
  includeTechniques: true,
  includeDeconstructions: true,
  includeCurrentFocus: true,
  includeRelatedHistory: true,
  includeRollingSummaries: true,
  includePrevTail: true,
  maxActiveTechniques: 3,
  maxActiveDeconstructions: 2,
  techniqueExampleChars: 400,
  deconstructionExcerptChars: 600,
};

interface ContextPreset {
  readonly id: "compact" | "standard" | "deep";
  readonly label: string;
  readonly summary: string;
  readonly patch: Partial<ContextTuningConfigDto>;
}

const CONTEXT_PRESETS: readonly ContextPreset[] = [
  {
    id: "compact",
    label: "简洁",
    summary: "只带近期衔接与必要设定",
    patch: {
      defaultTokenLimit: 10_000,
      prevTailChars: 800,
      rollingSummaryCount: 4,
      relatedHistoryTopK: 2,
      maxActiveTechniques: 2,
      maxActiveDeconstructions: 1,
    },
  },
  {
    id: "standard",
    label: "标准",
    summary: "均衡带入全书底本、近期摘要与本章召唤",
    patch: {
      defaultTokenLimit: 16_000,
      prevTailChars: 1_200,
      rollingSummaryCount: 9,
      relatedHistoryTopK: 4,
      maxActiveTechniques: 3,
      maxActiveDeconstructions: 2,
    },
  },
  {
    id: "deep",
    label: "深读",
    summary: "加宽前文滑窗与远期召回，适合重场戏",
    patch: {
      defaultTokenLimit: 28_000,
      prevTailChars: 2_400,
      rollingSummaryCount: 15,
      relatedHistoryTopK: 6,
      maxActiveTechniques: 5,
      maxActiveDeconstructions: 3,
    },
  },
];

interface NumericFieldSpec {
  readonly key:
    | "defaultTokenLimit"
    | "inputBudgetRatio"
    | "l1BudgetTokens"
    | "l1DirtyThreshold"
    | "l2MilestoneChunkSize"
    | "prevTailChars"
    | "rollingSummaryCount"
    | "relatedHistoryTopK"
    | "relatedHistoryRecentExclude"
    | "antiEchoWindow"
    | "staleForeshadowGap"
    | "maxActiveTechniques"
    | "maxActiveDeconstructions"
    | "techniqueExampleChars"
    | "deconstructionExcerptChars";
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly hint: string;
}

interface ToggleFieldSpec {
  readonly key:
    | "includeL1BookBible"
    | "includeL2VolumeMilestones"
    | "includePovBoundary"
    | "includeDueForeshadows"
    | "includeAntiEchoGuard"
    | "includeTechniques"
    | "includeDeconstructions"
    | "includeCurrentFocus"
    | "includeRelatedHistory"
    | "includeRollingSummaries"
    | "includePrevTail";
  readonly tierLabel: string;
  readonly label: string;
  readonly note?: string;
}

const LENGTH_FIELDS: readonly NumericFieldSpec[] = [
  { key: "defaultTokenLimit", label: "总参考容量", min: 4000, max: 128000, step: 1000, hint: "默认 16000" },
  { key: "inputBudgetRatio", label: "输入占比", min: 0.5, max: 0.9, step: 0.02, hint: "默认 0.72" },
  { key: "l1BudgetTokens", label: "全书底本配额", min: 1024, max: 32768, step: 512, hint: "默认 8192" },
  { key: "l1DirtyThreshold", label: "底本自动更新阈值", min: 1, max: 50, step: 1, hint: "默认 10 次变更" },
  { key: "l2MilestoneChunkSize", label: "里程碑汇总步长（章）", min: 5, max: 30, step: 1, hint: "默认 10 章" },
];

const READING_FIELDS: readonly NumericFieldSpec[] = [
  { key: "prevTailChars", label: "上章末尾衔接字数", min: 0, max: 6000, step: 100, hint: "默认 1200（0=不读）" },
  { key: "rollingSummaryCount", label: "近期滚动摘要章数", min: 0, max: 30, step: 1, hint: "默认 9 章" },
  { key: "relatedHistoryTopK", label: "远期相关章召回条数", min: 0, max: 12, step: 1, hint: "默认 4 章" },
  { key: "relatedHistoryRecentExclude", label: "远期排除近章数", min: 1, max: 20, step: 1, hint: "默认近 5 章" },
  { key: "antiEchoWindow", label: "防复读扫描回看章数", min: 0, max: 10, step: 1, hint: "默认近 3 章" },
  { key: "staleForeshadowGap", label: "超期伏笔预警间隔", min: 5, max: 100, step: 1, hint: "默认 20 章" },
];

const LIBRARY_CAP_FIELDS: readonly NumericFieldSpec[] = [
  { key: "maxActiveTechniques", label: "单章最多技法卡数", min: 0, max: 10, step: 1, hint: "默认 3 张" },
  { key: "maxActiveDeconstructions", label: "单章最多拆书范本数", min: 0, max: 6, step: 1, hint: "默认 2 份" },
  { key: "techniqueExampleChars", label: "技法正/反例截断字数", min: 100, max: 1200, step: 50, hint: "默认 400 字" },
  { key: "deconstructionExcerptChars", label: "拆书节选截断字数", min: 150, max: 2000, step: 50, hint: "默认 600 字" },
];

const SLOT_TOGGLES: readonly ToggleFieldSpec[] = [
  { key: "includeL1BookBible", tierLabel: "全书底本", label: "全书公开设定与风味底本" },
  { key: "includeL2VolumeMilestones", tierLabel: "卷幕脉络", label: "已完成卷幕摘要与伏笔" },
  { key: "includePovBoundary", tierLabel: "本章装配", label: "视角知情边界与声线锚点", note: "关闭仅用于全知视角实验，可能降低防剧透隔离" },
  { key: "includeDueForeshadows", tierLabel: "本章装配", label: "到期与超期伏笔提醒" },
  { key: "includeAntiEchoGuard", tierLabel: "本章装配", label: "近章防复读去重护栏" },
  { key: "includeTechniques", tierLabel: "本章装配", label: "写作技法卡带入" },
  { key: "includeDeconstructions", tierLabel: "本章装配", label: "拆书范本带入" },
  { key: "includeCurrentFocus", tierLabel: "本章装配", label: "当前焦点与幕次目标" },
  { key: "includeRelatedHistory", tierLabel: "本章装配", label: "远期相关章智能召回" },
  { key: "includeRollingSummaries", tierLabel: "本章装配", label: "近期滚动摘要" },
  { key: "includePrevTail", tierLabel: "本章装配", label: "上一章末尾衔接正文" },
];

function approxChineseChars(units: number): number {
  return Math.max(0, Math.round(units / 1.4));
}

function detectPreset(tuning: ContextTuningConfigDto): ContextPreset["id"] | "custom" {
  for (const preset of CONTEXT_PRESETS) {
    const match = (Object.keys(preset.patch) as Array<keyof ContextTuningConfigDto>).every(
      (k) => tuning[k] === preset.patch[k],
    );
    if (match) return preset.id;
  }
  return "custom";
}

function stripTechLabel(raw: string): string {
  return raw
    .replace(/^L[0-3]\s+/u, "")
    .replace(/圣经快照/gu, "全书底本")
    .replace(/4D\s*召回/gu, "远期召回")
    .replace(/Prefix/giu, "稳定底本");
}

export interface ContextPreviewResult {
  readonly continuationSource?: ChapterVersionDto | null;
  readonly report: ContextAssemblyReportDto;
  readonly recommendations: readonly TechniqueRecommendationDto[];
  readonly contextTuning?: ContextTuningConfigDto;
  readonly defaultContextTuning?: ContextTuningConfigDto;
  readonly customizedCount?: number;
}

export function createContextPreviewPanel(container: HTMLElement, host: WorkbenchShellHost) {
  let loading = false;
  let tuningDrawerOpen = false;
  let lastSyncedProjectId = "";

  function syncTokenLimitInput(limit: number): void {
    const form = document.getElementById("start-run") as HTMLFormElement | null;
    const tokenInput = form?.elements.namedItem("tokenLimit") as HTMLInputElement | null;
    if (tokenInput) {
      tokenInput.value = String(limit);
    }
  }

  async function refresh(options: { readonly useProjectDefaultTokenLimit?: boolean } = {}): Promise<void> {
    if (loading) return;
    const { projectId, documentId, snapshot } = host.getState();
    const active = snapshot.active;
    if (!active || active.product !== "fanqie") {
      container.replaceChildren();
      return;
    }
    const form = document.getElementById("start-run") as HTMLFormElement | null;
    const instruction = (form?.elements.namedItem("instruction") as HTMLTextAreaElement | null)?.value ?? "";
    const tokenInputVal = Number((form?.elements.namedItem("tokenLimit") as HTMLInputElement | null)?.value || 0);
    const point = Number((form?.elements.namedItem("point") as HTMLInputElement | null)?.value || 1);

    const switchedProject = projectId !== lastSyncedProjectId;
    const payload: Record<string, unknown> = { documentId, instruction, point };
    const previousVersionId = (form?.elements.namedItem("previousVersionId") as HTMLSelectElement | null)?.value;
    if (previousVersionId) payload.previousVersionId = previousVersionId;
    if (!options.useProjectDefaultTokenLimit && !switchedProject && Number.isFinite(tokenInputVal) && tokenInputVal >= 1000) {
      payload.tokenLimit = Math.floor(tokenInputVal);
    }

    loading = true;
    try {
      const data = await host.request<ContextPreviewResult>("context.preview", payload);
      if ((switchedProject || options.useProjectDefaultTokenLimit) && data.contextTuning) {
        syncTokenLimitInput(data.contextTuning.defaultTokenLimit);
      }
      lastSyncedProjectId = projectId;
      paint(data);
    } catch (err) {
      container.replaceChildren(
        el("p", err instanceof Error ? err.message : String(err), "status-warning"),
      );
    } finally {
      loading = false;
    }
  }

  function buildTuningDrawer(
    projectId: string,
    activeTuning: ContextTuningConfigDto,
    defaults: ContextTuningConfigDto,
    customizedCount: number,
  ): HTMLElement {
    const draft: Record<string, number | boolean> = { ...activeTuning };

    const details = document.createElement("details");
    details.className = "context-tuning-drawer";
    details.open = tuningDrawerOpen;
    details.addEventListener("toggle", () => {
      tuningDrawerOpen = details.open;
    });

    const summary = document.createElement("summary");
    summary.className = "context-tuning-summary";
    summary.append(
      el("span", "高级装配参数", "context-tuning-title"),
      el(
        "span",
        customizedCount > 0 ? `已调整 ${customizedCount} 项` : "默认参数",
        "context-tuning-state tabular",
      ),
    );
    details.append(summary);

    const body = el("div", "", "context-tuning-body");
    body.append(
      el(
        "p",
        "按本书调节回看范围与装配项；本章章纲、当前正文与写作要求始终优先保留。",
        "muted-copy",
      ),
    );

    function appendNumericGroup(title: string, specs: readonly NumericFieldSpec[]): void {
      const group = el("div", "", "context-tuning-group");
      group.append(el("h4", title, "context-tuning-group-title"));
      const grid = el("div", "", "context-tuning-grid");
      for (const spec of specs) {
        const currentVal = activeTuning[spec.key];
        const defaultVal = defaults[spec.key];
        const field = createInput({
          kind: "number",
          label: spec.label,
          name: `ctx_${spec.key}`,
          value: String(currentVal),
          min: String(spec.min),
          max: String(spec.max),
          step: String(spec.step),
          hint: currentVal !== defaultVal ? `默认 ${defaultVal}` : spec.hint,
          onInput: (raw) => {
            const parsed = Number(raw);
            if (Number.isFinite(parsed)) {
              draft[spec.key] = parsed;
            }
          },
        });
        if (currentVal !== defaultVal) {
          field.root.classList.add("context-tuning-modified");
        }
        grid.append(field.root);
      }
      group.append(grid);
      body.append(group);
    }

    appendNumericGroup("参考容量与底本配额", LENGTH_FIELDS);
    appendNumericGroup("前文与历史回看范围", READING_FIELDS);

    const toggleGroup = el("div", "", "context-tuning-group");
    toggleGroup.append(el("h4", "装配项开关", "context-tuning-group-title"));
    const toggleList = el("div", "", "context-tuning-toggles");
    for (const spec of SLOT_TOGGLES) {
      const row = document.createElement("label");
      row.className = "context-tuning-toggle";
      if (activeTuning[spec.key] !== defaults[spec.key]) {
        row.classList.add("context-tuning-modified");
      }
      const box = document.createElement("input");
      box.type = "checkbox";
      box.name = `ctx_${spec.key}`;
      box.checked = Boolean(activeTuning[spec.key]);
      box.addEventListener("change", () => {
        draft[spec.key] = box.checked;
      });
      const textWrap = el("span", "", "context-tuning-toggle-text");
      textWrap.append(el("span", `${spec.tierLabel} · ${spec.label}`, "context-tuning-toggle-label"));
      if (spec.note) {
        textWrap.append(el("span", spec.note, "context-tuning-toggle-note"));
      }
      row.append(box, textWrap);
      toggleList.append(row);
    }
    toggleGroup.append(toggleList);
    body.append(toggleGroup);

    appendNumericGroup("技法与拆书截断上限", LIBRARY_CAP_FIELDS);

    const footer = el("div", "", "context-tuning-actions");
    footer.append(
      createButton({
        label: "应用并刷新",
        variant: "primary",
        size: "sm",
        onClick: () =>
          void host.perform(async () => {
            const saved = await host.request<{ contextTuning?: ContextTuningConfigDto }>("controls.save", {
              projectId,
              contextTuning: draft as Partial<ContextTuningConfigDto>,
            });
            const nextLimit = saved.contextTuning?.defaultTokenLimit ?? Number(draft.defaultTokenLimit);
            if (Number.isFinite(nextLimit) && nextLimit >= 1000) {
              syncTokenLimitInput(nextLimit);
            }
            host.notice("已保存上下文装配参数");
            await refresh({ useProjectDefaultTokenLimit: true });
          }),
      }),
      createButton({
        label: "恢复默认",
        variant: "secondary",
        size: "sm",
        disabled: customizedCount === 0,
        onClick: () =>
          void host.perform(async () => {
            await host.request("controls.reset_context", { projectId });
            syncTokenLimitInput(defaults.defaultTokenLimit);
            host.notice("已恢复默认装配参数");
            await refresh({ useProjectDefaultTokenLimit: true });
          }),
      }),
    );
    body.append(footer);
    details.append(body);
    return details;
  }

  function paint(data: ContextPreviewResult): void {
    const { report, recommendations } = data;
    const { projectId } = host.getState();
    const activeTuning = data.contextTuning ?? FALLBACK_DEFAULT_TUNING;
    const defaultTuning = data.defaultContextTuning ?? FALLBACK_DEFAULT_TUNING;
    const customizedCount = data.customizedCount ?? report.contextCustomizedCount ?? 0;
    const activePreset = detectPreset(activeTuning);
    container.replaceChildren();

    const header = el("div", "", "context-header");
    header.append(el("h3", "本次上下文装配", "sub-heading"));
    const actions = el("div", "", "context-actions");
    const rebuildBtn = createButton({
      label: "更新全书底本",
      variant: "secondary",
      size: "sm",
      className: "notice-dismiss",
      onClick: () =>
        void host.perform(async () => {
          await host.request("cache.rebuild", { projectId });
          host.notice("已更新全书底本");
          await refresh();
        }),
    });
    const refreshBtn = createButton({
      label: "刷新",
      variant: "ghost",
      size: "sm",
      className: "notice-dismiss",
      onClick: () => void refresh(),
    });
    actions.append(rebuildBtn, refreshBtn);
    header.append(actions);
    container.append(header);

    // Three-tier writer presets (U19)
    const presetRow = el("div", "", "context-preset-row");
    const presetGroup = el("div", "", "segmented");
    for (const preset of CONTEXT_PRESETS) {
      presetGroup.append(
        createButton({
          label: preset.label,
          variant: "ghost",
          size: "sm",
          active: activePreset === preset.id,
          selected: activePreset === preset.id,
          onClick: () =>
            void host.perform(async () => {
              await host.request("controls.save", {
                projectId,
                contextTuning: preset.patch,
              });
              if (preset.patch.defaultTokenLimit) {
                syncTokenLimitInput(preset.patch.defaultTokenLimit);
              }
              host.notice(`已切换为「${preset.label}」装配档位`);
              await refresh({ useProjectDefaultTokenLimit: true });
            }),
        }),
      );
    }
    const activePresetMeta = CONTEXT_PRESETS.find((p) => p.id === activePreset)?.summary ?? "自定义档位";
    presetRow.append(presetGroup, el("span", activePresetMeta, "setting-meta"));
    container.append(presetRow);

    const source = data.continuationSource;
    if (source) {
      const label = source.kind === "candidate" ? "候选稿" : "修订稿";
      container.append(el("p", `接续《${source.title}》${label}`, "muted-copy"));
    }

    const totalChars = approxChineseChars(report.totalEstimatedTokens);
    const maxChars = approxChineseChars(report.maxInputTokens);
    const ratioPct = Math.min(100, Math.round((report.totalEstimatedTokens / Math.max(1, report.maxInputTokens)) * 100));
    container.append(
      el(
        "p",
        `预计带入约 ${totalChars.toLocaleString("zh-Hans")} 字 / 上限约 ${maxChars.toLocaleString("zh-Hans")} 字（${ratioPct}%）`,
        "muted-copy tabular",
      ),
    );

    // Sudowrite-style context chiclets strip
    const activeSlots = report.slots.filter((s) => s.status !== "empty" && s.status !== "disabled");
    if (activeSlots.length > 0) {
      const chiclets = el("div", "", "context-chiclets");
      for (const slot of activeSlots) {
        const cleanLabel = stripTechLabel(slot.label);
        const chars = approxChineseChars(slot.includedTokens);
        const suffix =
          slot.status === "dropped"
            ? " · 已略过"
            : slot.status === "truncated"
              ? ` · 裁剪至约${chars}字`
              : chars > 0
                ? ` · 约${chars}字`
                : "";
        const cls =
          slot.status === "dropped"
            ? "context-chiclet is-dropped tabular"
            : slot.status === "truncated"
              ? "context-chiclet is-truncated tabular"
              : "context-chiclet tabular";
        chiclets.append(el("span", `${cleanLabel}${suffix}`, cls));
      }
      container.append(chiclets);
    }

    // Spoiler protection & unresolved summon notices
    if (report.unresolvedSummons && report.unresolvedSummons.length > 0) {
      container.append(
        el(
          "p",
          `未命中召唤（章纲点名但设定库暂无公开档案）：${report.unresolvedSummons.join("、")}`,
          "status-warning",
        ),
      );
    }
    if (report.actContractStripped || (report.strippedBlocks && report.strippedBlocks.length > 0)) {
      const strippedLabels = [
        ...(report.actContractStripped ? ["幕末状态变更合同"] : []),
        ...(report.strippedBlocks ?? []),
      ];
      container.append(
        el(
          "p",
          `已防剧透剥离：${strippedLabels.join("、")}`,
          "setting-meta",
        ),
      );
    }

    const qualitySignals: string[] = [];
    if (typeof report.dueForeshadowCount === "number" && report.dueForeshadowCount > 0) {
      qualitySignals.push(`到期伏笔 ${report.dueForeshadowCount} 条`);
    }
    if (typeof report.antiEchoPhraseCount === "number" && report.antiEchoPhraseCount > 0) {
      qualitySignals.push(`近章防复读提醒 ${report.antiEchoPhraseCount} 项`);
    }
    if (report.autoMatchedTechniqueIds && report.autoMatchedTechniqueIds.length > 0) {
      qualitySignals.push(`已带入技法 ${report.autoMatchedTechniqueIds.length} 张`);
    }
    if (qualitySignals.length > 0) {
      container.append(el("p", qualitySignals.join(" · "), "setting-meta tabular"));
    }

    const bar = el("div", "", "context-bar");
    const prefixShare = Math.min(100, Math.round((report.prefixTokens / Math.max(1, report.maxInputTokens)) * 100));
    const dynShare = Math.min(100 - prefixShare, Math.round((report.dynamicTokens / Math.max(1, report.maxInputTokens)) * 100));
    const prefixSeg = el("div", "", "context-bar-prefix");
    prefixSeg.style.width = `${prefixShare}%`;
    const dynSeg = el("div", "", "context-bar-dynamic");
    dynSeg.style.width = `${dynShare}%`;
    bar.append(prefixSeg, dynSeg);
    container.append(bar);

    const slotDetails = document.createElement("details");
    slotDetails.className = "context-slot-details";
    slotDetails.append(el("summary", `查看明细（${report.slots.length} 项）`, "setting-meta"));
    const list = el("ul", "", "context-slot-list");
    for (const slot of report.slots) {
      const row = el("li", "", `context-slot-item slot-status-${slot.status}`);
      const tierTag = slot.tier ? `${TIER_LABELS[slot.tier] ?? ""} · ` : "";
      const cleanLabel = stripTechLabel(slot.label);
      const left = el("span", `${tierTag}${cleanLabel}`, "slot-name");
      const right = el(
        "span",
        slot.status === "disabled"
          ? "已关闭"
          : `${STATUS_LABELS[slot.status] ?? slot.status} · 约 ${approxChineseChars(slot.includedTokens)} 字`,
        "slot-tokens tabular",
      );
      row.append(left, right);
      list.append(row);
    }
    slotDetails.append(list);
    container.append(slotDetails);

    // Author-tunable advanced parameters drawer (closed by default)
    container.append(buildTuningDrawer(projectId, activeTuning, defaultTuning, customizedCount));

    if (recommendations.length > 0) {
      container.append(el("h4", "本章技法推荐与挂载", "inspector-heading"));
      const recList = el("div", "", "rec-list");
      const { documentId } = host.getState();
      for (const rec of recommendations.slice(0, 5)) {
        const card = el("div", "", "rec-item");
        const title = el("p", rec.card.title, "setting-title");
        const reason = el(
          "p",
          rec.reasons.join(" · ") || `分类：${rec.card.category}`,
          "setting-meta",
        );
        const toggleBtn = createButton({
          label: rec.mountedMode && rec.mountTarget === "chapter" ? "取消本章挂载" : "挂载到本章",
          variant: "secondary",
          size: "sm",
          className: "notice-dismiss",
          onClick: () =>
            void host.perform(async () => {
              if (rec.mountedMode && rec.mountTarget === "chapter") {
                await host.request("library.unmount", {
                  projectId,
                  targetType: "chapter",
                  targetId: documentId,
                  itemKind: "technique",
                  itemId: rec.card.id,
                });
              } else {
                await host.request("library.mount", {
                  projectId,
                  targetType: "chapter",
                  targetId: documentId,
                  itemKind: "technique",
                  itemId: rec.card.id,
                  mode: "pin",
                });
              }
              await refresh();
            }),
        });
        card.append(title, reason, toggleBtn);
        recList.append(card);
      }
      container.append(recList);
    }
  }

  return { refresh, clear: () => container.replaceChildren() };
}
