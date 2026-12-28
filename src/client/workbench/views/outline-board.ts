import type {
  AiProposalDto,
  BlueprintCheckReportDto,
  CapacityEstimateDto,
  CapacityRowDto,
  ChapterTreeItemDto,
  NovelTreeDto,
  ProjectControlsDto,
  ThreadEntryDto,
} from "../../../contracts/workspace-dto.ts";
import type { WorkbenchShellHost } from "../plugins/types.ts";
import { el, formatCharCount } from "../store.ts";
import { createButton, createCard, createInput } from "../ui/primitives.ts";

export interface OutlineBoardOptions {
  readonly getProviderModel?: () => { readonly provider: string; readonly model: string };
}

interface MoveOptionSpec {
  readonly value: string;
  readonly label: string;
}

const CHAPTER_STATE_LABELS: Readonly<Record<string, string>> = {
  planned: "待写",
  drafting: "写作中",
  drafted: "已有草稿",
  reviewed: "已审稿",
  final: "已定稿",
};

const INITIAL_CHAPTER_PAGE = 8;
const CHAPTER_PAGE_STEP = 25;
const INITIAL_VOLUME_PAGE = 6;
const VOLUME_PAGE_STEP = 12;

type OutlineMode = "tree" | "checks";

function buildMoveOptionSpecs(tree: NovelTreeDto): MoveOptionSpec[] {
  const specs: MoveOptionSpec[] = [
    { value: "", label: "移动归属（卷 / 幕）…" },
    { value: "ungrouped:", label: "移至：未分卷" },
  ];
  const actsByVol = new Map<string, NovelTreeDto["acts"][number][]>();
  for (const act of tree.acts) {
    const list = actsByVol.get(act.volumeId);
    if (list) list.push(act);
    else actsByVol.set(act.volumeId, [act]);
  }
  for (const vol of tree.volumes) {
    specs.push({ value: `vol:${vol.id}`, label: `移至卷：${vol.title}` });
    for (const act of actsByVol.get(vol.id) ?? []) {
      specs.push({ value: `act:${vol.id}:${act.id}`, label: `移至幕：${vol.title} / ${act.title}` });
    }
  }
  return specs;
}

export function createOutlineBoardView(
  container: HTMLElement,
  host: WorkbenchShellHost,
  options?: OutlineBoardOptions,
) {
  let mode: OutlineMode = "tree";
  let lastTree: NovelTreeDto | null = null;
  let summaryProposals: readonly AiProposalDto[] = [];
  let arcProposals: readonly AiProposalDto[] = [];
  let controls: ProjectControlsDto | null = null;
  let blueprintReport: BlueprintCheckReportDto | null = null;
  let threads: readonly ThreadEntryDto[] = [];
  let capacityRows: readonly CapacityRowDto[] = [];
  let capacityReport: CapacityEstimateDto | null = null;
  let capacityTargetHan = "";
  let lastProjectId = "";
  let controlsExpanded = false;
  let expandedChapterId: string | null = null;
  let expandedActId: string | null = null;
  let visibleVolumesLimit = INITIAL_VOLUME_PAGE;
  const expandedVolumes = new Set<string>();
  const chapterLimits = new Map<string, number>();

  function volumeLimit(sectionKey: string): number {
    return chapterLimits.get(sectionKey) ?? INITIAL_CHAPTER_PAGE;
  }

  async function refresh(): Promise<void> {
    const { projectId, documentId, snapshot } = host.getState();
    const project = snapshot.projects?.find((p) => p.id === projectId);
    if (!project || project.product !== "fanqie") {
      container.replaceChildren(el("p", "请选择番茄连载项目以管理卷幕章三级目录与构盘校验。", "muted-copy"));
      return;
    }

    if (lastProjectId !== projectId) {
      lastProjectId = projectId;
      expandedVolumes.clear();
      chapterLimits.clear();
      expandedChapterId = null;
      expandedActId = null;
      visibleVolumesLimit = INITIAL_VOLUME_PAGE;
      controlsExpanded = false;
      blueprintReport = null;
      capacityReport = null;
    }

    const [tree, sumProps, arcProps, projControls, threadList, capRows] = await Promise.all([
      host.request<NovelTreeDto>("tree.get", { projectId }),
      host.request<AiProposalDto[]>("proposal.list", { projectId, kind: "summary", status: "pending" }),
      host.request<AiProposalDto[]>("proposal.list", { projectId, kind: "arc_plan", status: "pending" }).catch(() => []),
      host.request<ProjectControlsDto>("controls.get", { projectId }).catch(() => null),
      host.request<readonly ThreadEntryDto[]>("thread.list", { projectId }).catch(() => []),
      host.request<readonly CapacityRowDto[]>("capacity_row.list", { projectId }).catch(() => []),
    ]);

    lastTree = tree;
    summaryProposals = sumProps;
    arcProposals = arcProps;
    controls = projControls;
    threads = threadList;
    capacityRows = capRows;

    if (expandedVolumes.size === 0 && tree.volumes.length > 0) {
      const activeCh = documentId ? tree.chapters.find((c) => c.id === documentId) : undefined;
      expandedVolumes.add(activeCh?.volumeId ?? tree.volumes[0].id);
    }

    paint();
  }

  function renderPlanningChecks(projectId: string, tree: NovelTreeDto): HTMLElement[] {
    const nodes: HTMLElement[] = [];

    // 1. Blueprint DAG & Structure Check
    const bpBody: HTMLElement[] = [];
    const runBpBtn = createButton({
      label: "运行白模与前置章校验",
      variant: "primary",
      size: "sm",
      onClick: () =>
        void host.perform(async () => {
          blueprintReport = await host.request<BlueprintCheckReportDto>("blueprint.check", {
            projectId,
            threads: true,
          });
          host.notice(blueprintReport.ok ? "白模与依赖校验通过" : `发现 ${blueprintReport.errors.length} 项结构或线索问题`);
          paint();
        }),
    });
    bpBody.push(runBpBtn);

    if (blueprintReport) {
      const summary = el(
        "p",
        blueprintReport.ok
          ? `校验通过 · 共核查 ${blueprintReport.volumes} 卷 / ${blueprintReport.acts} 幕 / ${blueprintReport.chapters} 章`
          : `发现 ${blueprintReport.errors.length} 项问题 · 共核查 ${blueprintReport.volumes} 卷 / ${blueprintReport.acts} 幕 / ${blueprintReport.chapters} 章`,
        blueprintReport.ok ? "setting-title tabular" : "conflict-title tabular",
      );
      bpBody.push(summary);
      if (blueprintReport.errors.length > 0) {
        const ul = el("ul", "", "modal-list");
        for (const err of blueprintReport.errors) ul.append(el("li", err));
        bpBody.push(ul);
      }
      if (blueprintReport.outsideRefs.length > 0) {
        bpBody.push(el("p", `区间外引用 ${blueprintReport.outsideRefs.length} 处（已标记未核实）`, "muted-copy tabular"));
      }
      if (blueprintReport.threads) {
        bpBody.push(
          el(
            "p",
            `线索核查：共 ${blueprintReport.threads.count} 条 · 已兑现 ${blueprintReport.threads.resolved.length} · 留白 ${blueprintReport.threads.openEnds.length}`,
            "muted-copy tabular",
          ),
        );
      }
    }
    nodes.push(
      createCard({
        tag: "section",
        variant: "default",
        padding: "md",
        title: "白模结构与前置章依赖校验",
        body: bpBody,
      }),
    );

    // 2. Story Threads
    const chapterById = new Map(tree.chapters.map((c) => [c.id, c]));
    const threadBody: HTMLElement[] = [];
    if (threads.length === 0) {
      threadBody.push(el("p", "尚未登记全书线索。线索路径应至少包含两章且按章序递增。", "muted-copy"));
    } else {
      for (const th of threads) {
        const pathNames = th.pathDocumentIds.map((id) => {
          const ch = chapterById.get(id);
          return ch ? `#${ch.order}` : id.slice(0, 6);
        });
        const delBtn = createButton({
          label: "删除",
          variant: "ghost",
          size: "sm",
          onClick: () =>
            void host.perform(async () => {
              await host.request("thread.delete", { projectId, id: th.id });
              await refresh();
            }),
        });
        threadBody.push(
          createCard({
            tag: "article",
            variant: "subtle",
            padding: "sm",
            eyebrow: `${th.state} · ${th.pathDocumentIds.length} 章节点`,
            title: th.name,
            body: [
              el("p", `路径：${pathNames.join(" → ") || "未指定章节"}`, "setting-meta tabular"),
              ...(th.reason ? [el("p", `结项理由：${th.reason}`, "muted-copy")] : []),
            ],
            footer: delBtn,
            className: "setting-item",
          }),
        );
      }
    }

    const addThreadForm = el("div", "", "stack-form");
    const thName = createInput({ kind: "text", label: "线索名称", placeholder: "例如：假盐引追查线" });
    const thState = createInput({
      kind: "select",
      label: "结项方式",
      value: "兑现",
      options: [
        { value: "兑现", label: "兑现" },
        { value: "留白", label: "留白（需写明理由）" },
      ],
    });
    const thPath = createInput({
      kind: "text",
      label: "路径章号（逗号或空格分隔，如 1, 3, 8）",
      placeholder: "例如：1, 3, 6",
    });
    const thReason = createInput({
      kind: "text",
      label: "结项说明",
      placeholder: "例如：第 8 章堂审当场亮出存根兑现",
    });
    const saveThreadBtn = createButton({
      label: "+ 添加线索",
      variant: "secondary",
      size: "sm",
      onClick: () =>
        void host.perform(async () => {
          const name = thName.getValue().trim();
          if (!name) {
            host.notice("请填写线索名称");
            return;
          }
          const nums = thPath
            .getValue()
            .split(/[,，、\s]+/u)
            .map((s) => Number(s.replace(/^[Cc#第]+|章$/gu, "")))
            .filter((n) => Number.isInteger(n) && n >= 1);
          const pathDocumentIds = nums
            .map((n) => tree.chapters.find((c) => c.order === n)?.id)
            .filter((id): id is string => Boolean(id));
          await host.request("thread.save", {
            projectId,
            name,
            state: thState.getValue(),
            reason: thReason.getValue().trim(),
            pathDocumentIds,
          });
          host.notice("线索已保存");
          await refresh();
        }),
    });
    addThreadForm.append(thName.root, thState.root, thPath.root, thReason.root, saveThreadBtn);
    threadBody.push(addThreadForm);

    nodes.push(
      createCard({
        tag: "section",
        variant: "default",
        padding: "md",
        title: `线索表（${threads.length}）`,
        body: threadBody,
      }),
    );

    // 3. Capacity Table & Estimation
    const capBody: HTMLElement[] = [];
    const capTargetInput = createInput({
      kind: "number",
      label: "目标总字数（纯汉字，可选）",
      placeholder: "例如：300000",
      value: capacityTargetHan,
      onInput: (val) => {
        capacityTargetHan = val;
      },
    });
    const runCapBtn = createButton({
      label: "复算篇幅容量",
      variant: "primary",
      size: "sm",
      onClick: () =>
        void host.perform(async () => {
          const targetNum = Number(capacityTargetHan);
          capacityReport = await host.request<CapacityEstimateDto>("capacity.estimate", {
            projectId,
            ...(Number.isFinite(targetNum) && targetNum > 0 ? { targetHan: Math.round(targetNum) } : {}),
          });
          host.notice(capacityReport.ok ? "篇幅容量复算完成" : "容量表存在校验问题");
          paint();
        }),
    });
    capBody.push(capTargetInput.root, runCapBtn);

    if (capacityReport) {
      if (capacityReport.errors.length > 0) {
        const ul = el("ul", "", "modal-list");
        for (const err of capacityReport.errors) ul.append(el("li", err));
        capBody.push(ul);
      }
      capBody.push(
        el(
          "p",
          `单章基准 ${capacityReport.chapterWords[0]}–${capacityReport.chapterWords[1]} 字 · 紧凑版 ${capacityReport.compact.chapters} 章（${formatCharCount(capacityReport.compact.hanMin)}–${formatCharCount(capacityReport.compact.hanMax)}）· 展开版 ${capacityReport.expanded.chapters} 章（${formatCharCount(capacityReport.expanded.hanMin)}–${formatCharCount(capacityReport.expanded.hanMax)}）`,
          "setting-meta tabular",
        ),
      );
      if (capacityReport.gapHan > 0) {
        capBody.push(
          el("p", `距目标尚缺约 ${formatCharCount(capacityReport.gapHan)}（至少补 ${capacityReport.minimumExtraChapters} 章）`, "conflict-title tabular"),
        );
      } else if (capacityReport.excessHan > 0) {
        capBody.push(el("p", `紧凑下限已超出目标约 ${formatCharCount(capacityReport.excessHan)}`, "muted-copy tabular"));
      }
      if (capacityReport.advice) {
        capBody.push(el("p", capacityReport.advice, "muted-copy"));
      }
    }

    if (capacityRows.length > 0) {
      for (const row of capacityRows) {
        const delBtn = createButton({
          label: "删除",
          variant: "ghost",
          size: "sm",
          onClick: () =>
            void host.perform(async () => {
              await host.request("capacity_row.delete", { projectId, id: row.id });
              await refresh();
            }),
        });
        capBody.push(
          createCard({
            tag: "article",
            variant: "subtle",
            padding: "sm",
            eyebrow: `${row.volumeLabel || "第一卷"} / ${row.actLabel || "第一幕"} · ${row.kind} · ${row.chapters} 章`,
            title: row.scene,
            body: row.loss ? el("p", `删去损失：${row.loss}`, "muted-copy") : undefined,
            footer: delBtn,
            className: "setting-item",
          }),
        );
      }
    }

    const addRowForm = el("div", "", "stack-form");
    const rowVol = createInput({ kind: "text", label: "卷名", placeholder: "第一卷", value: "第一卷" });
    const rowAct = createInput({ kind: "text", label: "幕名", placeholder: "第一幕", value: "第一幕" });
    const rowKind = createInput({
      kind: "select",
      label: "方案类型",
      value: "必演",
      options: [
        { value: "必演", label: "必演（计入紧凑与展开）" },
        { value: "展开", label: "展开（仅计入展开上限）" },
      ],
    });
    const rowScene = createInput({ kind: "text", label: "独立主戏", placeholder: "例如：茶楼验印反咬" });
    const rowLoss = createInput({ kind: "text", label: "删去损失", placeholder: "例如：后续缺少账册签押证据" });
    const rowChs = createInput({ kind: "number", label: "预计章数", min: "1", value: "2" });
    const saveRowBtn = createButton({
      label: "+ 添加主戏行",
      variant: "secondary",
      size: "sm",
      onClick: () =>
        void host.perform(async () => {
          const scene = rowScene.getValue().trim();
          if (!scene) {
            host.notice("请填写主戏名称");
            return;
          }
          await host.request("capacity_row.save", {
            projectId,
            volumeLabel: rowVol.getValue().trim(),
            actLabel: rowAct.getValue().trim(),
            kind: rowKind.getValue(),
            scene,
            loss: rowLoss.getValue().trim(),
            chapters: Math.max(1, Number(rowChs.getValue()) || 1),
          });
          host.notice("容量主戏行已添加");
          await refresh();
        }),
    });
    addRowForm.append(rowVol.root, rowAct.root, rowKind.root, rowScene.root, rowLoss.root, rowChs.root, saveRowBtn);
    capBody.push(addRowForm);

    nodes.push(
      createCard({
        tag: "section",
        variant: "default",
        padding: "md",
        title: `容量估算表（${capacityRows.length} 场主戏）`,
        body: capBody,
      }),
    );

    return nodes;
  }

  function paint(): void {
    const tree = lastTree;
    if (!tree) return;
    const { projectId } = host.getState();
    const moveSpecs = buildMoveOptionSpecs(tree);
    container.replaceChildren();

    const header = el("header", "", "view-header");
    const titleWrap = el("div");
    titleWrap.append(
      el(
        "p",
        `共 ${tree.volumes.length} 卷 · ${tree.acts.length} 幕 · ${tree.chapters.length} 章 · ${formatCharCount(tree.totalChars)}`,
        "eyebrow tabular",
      ),
      el("h1", "卷幕大纲"),
    );
    const headerControls = el("div", "", "actions");
    const addVolBtn = createButton({
      label: "+ 新建卷",
      variant: "primary",
      onClick: () =>
        void host.perform(async () => {
          const title = await host.modal.prompt({
            title: "新建卷",
            message: "输入卷名，例如：第一卷 · 潜龙出渊",
            label: "卷标题",
            confirmLabel: "创建卷",
          });
          if (!title?.trim()) return;
          await host.request("volume.create", { projectId, title: title.trim() });
          await refresh();
          await host.load();
        }),
    });

    const addChapterBtn = createButton({
      label: "+ 新建章节",
      variant: "secondary",
      onClick: () =>
        void host.perform(async () => {
          const title = await host.modal.prompt({
            title: "新建章节",
            message: "输入章节标题：",
            label: "章名",
            confirmLabel: "创建章节",
          });
          if (!title?.trim()) return;
          const created = await host.request<{ id: string }>("document.create", {
            projectId,
            title: title.trim(),
            volumeId: [...expandedVolumes][0] ?? tree.volumes[0]?.id ?? null,
          });
          await host.selectDocument(created.id);
          await refresh();
        }),
    });

    headerControls.append(addVolBtn, addChapterBtn);
    header.append(titleWrap, headerControls);
    container.append(header);

    // Top view switch: Outline tree vs Planning Checks
    const modeBar = el("div", "", "segmented");
    modeBar.setAttribute("role", "tablist");
    for (const [m, label] of [["tree", "卷幕章大纲"], ["checks", "构盘校验与容量"]] as const) {
      const btn = createButton({
        label,
        variant: "ghost",
        size: "sm",
        active: mode === m,
        pressed: mode === m,
        onClick: () => {
          mode = m;
          paint();
        },
      });
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", String(mode === m));
      modeBar.append(btn);
    }
    container.append(modeBar);

    if (mode === "checks") {
      container.append(...renderPlanningChecks(projectId, tree));
      return;
    }

    // Compass Control Plane (authorIntent + currentFocus) — collapsed by default for minimal DOM
    const compassToggle = createButton({
      label: controlsExpanded ? "收起" : "编辑全书指南针",
      variant: "secondary",
      size: "sm",
      onClick: () => {
        controlsExpanded = !controlsExpanded;
        paint();
      },
    });
    const compassBody: HTMLElement[] = [];
    if (controlsExpanded) {
      const form = el("div", "", "stack-form");
      const intentField = createInput({
        kind: "textarea",
        rows: 3,
        placeholder: "全书指南针（贯穿全书的创作底色）：终局方向、核心卖点、活跃长线、明确禁区…",
        value: controls?.authorIntent ?? "",
      });
      const focusField = createInput({
        kind: "textarea",
        rows: 2,
        placeholder: "当前写作焦点：近 1–3 章主矛盾与情绪节奏…",
        value: controls?.currentFocus ?? "",
      });
      const saveCtrlBtn = createButton({
        label: "保存指南针",
        variant: "primary",
        onClick: () =>
          void host.perform(async () => {
            controls = await host.request<ProjectControlsDto>("controls.save", {
              projectId,
              authorIntent: intentField.getValue(),
              currentFocus: focusField.getValue(),
            });
            host.notice("全书指南针与当前焦点已保存");
            controlsExpanded = false;
            paint();
          }),
      });
      form.append(intentField.root, focusField.root, saveCtrlBtn);
      compassBody.push(form);
    } else if (controls?.authorIntent || controls?.currentFocus) {
      compassBody.push(
        el(
          "p",
          [
            controls.authorIntent ? `指南针：${controls.authorIntent.slice(0, 48)}` : "",
            controls.currentFocus ? `焦点：${controls.currentFocus.slice(0, 48)}` : "",
          ].filter(Boolean).join(" · "),
          "muted-copy",
        ),
      );
    }
    container.append(
      createCard({
        tag: "section",
        title: "全书指南针与当前写作焦点",
        headerAction: compassToggle,
        body: compassBody.length > 0 ? compassBody : undefined,
      }),
    );

    if (arcProposals.length > 0 || summaryProposals.length > 0) {
      const propRows: HTMLElement[] = [];
      for (const prop of arcProposals) {
        const row = el("div", "", "proposal-row");
        const actSummary = typeof prop.payload.actSummary === "string" ? prop.payload.actSummary : "";
        const nextTitle = typeof prop.payload.nextActTitle === "string" ? prop.payload.nextActTitle : "";
        row.append(el("p", `滚动幕规划「${prop.sourceRef || "当前幕"}」：${[actSummary, nextTitle && `下一幕：${nextTitle}`].filter(Boolean).join(" → ")}`));
        const actions = el("div", "", "actions");
        actions.append(
          createButton({
            label: "确认应用规划",
            variant: "primary",
            size: "sm",
            onClick: () =>
              void host.perform(async () => {
                await host.request("proposal.decide", { proposalId: prop.id, accept: true });
                await refresh();
              }),
          }),
          createButton({
            label: "拒绝",
            variant: "secondary",
            size: "sm",
            onClick: () =>
              void host.perform(async () => {
                await host.request("proposal.decide", { proposalId: prop.id, accept: false });
                await refresh();
              }),
          }),
        );
        row.append(actions);
        propRows.push(row);
      }
      for (const prop of summaryProposals) {
        const row = el("div", "", "proposal-row");
        const summaryText = typeof prop.payload.summary === "string" ? prop.payload.summary : "";
        row.append(el("p", `${prop.sourceRef || prop.documentId || "章节"}：${summaryText}`));
        const actions = el("div", "", "actions");
        actions.append(
          createButton({
            label: "确认写入摘要",
            variant: "primary",
            size: "sm",
            onClick: () =>
              void host.perform(async () => {
                await host.request("proposal.decide", { proposalId: prop.id, accept: true });
                await refresh();
              }),
          }),
          createButton({
            label: "拒绝",
            variant: "secondary",
            size: "sm",
            onClick: () =>
              void host.perform(async () => {
                await host.request("proposal.decide", { proposalId: prop.id, accept: false });
                await refresh();
              }),
          }),
        );
        row.append(actions);
        propRows.push(row);
      }
      container.append(
        createCard({
          tag: "section",
          variant: "elevated",
          title: `待确认规划与摘要提案（${arcProposals.length + summaryProposals.length}）`,
          body: propRows,
        }),
      );
    }

    // Group chapters & acts in single O(N) pass to keep 5,000-chapter paints fast
    const chaptersByVol = new Map<string, ChapterTreeItemDto[]>();
    const charsByVol = new Map<string, number>();
    const ungrouped: ChapterTreeItemDto[] = [];
    for (const ch of tree.chapters) {
      if (!ch.volumeId) {
        ungrouped.push(ch);
        continue;
      }
      const list = chaptersByVol.get(ch.volumeId);
      if (list) list.push(ch);
      else chaptersByVol.set(ch.volumeId, [ch]);
      charsByVol.set(ch.volumeId, (charsByVol.get(ch.volumeId) ?? 0) + ch.charCount);
    }
    const actsByVol = new Map<string, NovelTreeDto["acts"][number][]>();
    for (const act of tree.acts) {
      const list = actsByVol.get(act.volumeId);
      if (list) list.push(act);
      else actsByVol.set(act.volumeId, [act]);
    }
    const actTitleById = new Map(tree.acts.map((a) => [a.id, a]));

    function renderChapterRow(ch: ChapterTreeItemDto): HTMLElement {
      const isExpanded = expandedChapterId === ch.id;
      const card = el("article", "", isExpanded ? "outline-chapter-card" : "outline-chapter-row");
      const stateLabel = CHAPTER_STATE_LABELS[ch.state] ?? ch.state;

      if (!isExpanded) {
        const openBtn = el("button", `#${ch.order} ${ch.title}`, "link-btn");
        openBtn.type = "button";
        openBtn.onclick = () => void host.perform(() => host.selectDocument(ch.id));

        const actLabel = ch.actId ? actTitleById.get(ch.actId)?.title : "";
        const summaryHint = ch.summary ? ` · ${ch.summary.slice(0, 32)}` : "";
        const meta = el(
          "span",
          `${actLabel ? `[${actLabel}] ` : ""}${stateLabel} · ${ch.charCount} 字${summaryHint}`,
          "muted-copy tabular",
        );

        const editBtn = createButton({
          label: "编辑摘要",
          variant: "ghost",
          size: "sm",
          onClick: () => {
            expandedChapterId = ch.id;
            paint();
          },
        });
        card.append(openBtn, meta, editBtn);
        return card;
      }

      const top = el("div", "", "outline-chapter-top");
      const openBtn = el("button", `#${ch.order} ${ch.title} · ${stateLabel}`, "link-btn");
      openBtn.type = "button";
      openBtn.onclick = () => void host.perform(() => host.selectDocument(ch.id));
      const collapseBtn = createButton({
        label: "收起",
        variant: "ghost",
        size: "sm",
        onClick: () => {
          expandedChapterId = null;
          paint();
        },
      });
      top.append(openBtn, collapseBtn);

      const summaryField = createInput({
        kind: "textarea",
        rows: 2,
        placeholder: "本章滚动摘要（供后续章节承接前文时参考）…",
        value: ch.summary,
      });

      const rowActions = el("div", "", "actions");
      const saveSummaryBtn = createButton({
        label: "保存摘要",
        variant: "primary",
        size: "sm",
        onClick: () =>
          void host.perform(async () => {
            await host.request("chapter.summary.save", { documentId: ch.id, summary: summaryField.getValue() });
            host.notice("章节滚动摘要已保存");
            await refresh();
          }),
      });

      const moveField = createInput({
        kind: "select",
        options: moveSpecs,
        onChange: (val) => {
          if (!val) return;
          moveField.setValue("");
          void host.perform(async () => {
            const [kind, volId, actId] = val.split(":");
            const payload =
              kind === "ungrouped"
                ? { documentId: ch.id, targetVolumeId: null, targetActId: null }
                : kind === "vol"
                  ? { documentId: ch.id, targetVolumeId: volId, targetActId: null }
                  : { documentId: ch.id, targetVolumeId: volId, targetActId: actId };
            const plan = await host.request<{
              impact: readonly { id: string; relations: readonly { label: string }[] }[];
              requiresAuthorConfirmation: boolean;
              asOfSeq: number;
            }>("chapter.move", { ...payload, preview: true });
            const details = plan.impact.flatMap((item) => item.relations.map((r) => `${item.id} · ${r.label} 时序将翻转`));
            if (plan.requiresAuthorConfirmation) {
              const ok = await host.modal.confirm({
                title: "确认跨卷幕移动章节",
                message: "本次移动将翻转以下已确认设定的时间先后关系：",
                details,
                confirmLabel: "确认移动",
              });
              if (!ok) return;
            }
            await host.request("chapter.move", { ...payload, asOfSeq: plan.asOfSeq, confirmed: true });
            host.notice("章节位置与目录树已更新");
            await refresh();
            await host.load();
          });
        },
      });
      moveField.control.classList.add("inline-select");

      rowActions.append(saveSummaryBtn, moveField.root);
      card.append(top, summaryField.root, rowActions);
      return card;
    }

    const volumesToShow = tree.volumes.slice(0, visibleVolumesLimit);
    for (const vol of volumesToShow) {
      const volChapters = chaptersByVol.get(vol.id) ?? [];
      const volChars = charsByVol.get(vol.id) ?? 0;
      const isExpanded = expandedVolumes.has(vol.id);
      const volBody: HTMLElement[] = [];
      const volHead = el("div", "", "outline-chapter-top");

      const volToggle = el("button", `${isExpanded ? "▾" : "▸"} ${vol.title}（${volChapters.length} 章 · ${formatCharCount(volChars)}）`, "link-btn tabular");
      volToggle.type = "button";
      volToggle.onclick = () => {
        if (expandedVolumes.has(vol.id)) expandedVolumes.delete(vol.id);
        else expandedVolumes.add(vol.id);
        paint();
      };
      volHead.append(volToggle);

      if (!isExpanded) {
        container.append(
          createCard({
            tag: "section",
            className: "volume-card",
            body: volHead,
          }),
        );
        continue;
      }

      const volBtns = el("div", "", "actions");
      const addActBtn = createButton({
        label: "+ 新建幕",
        variant: "secondary",
        size: "sm",
        onClick: () =>
          void host.perform(async () => {
            const title = await host.modal.prompt({
              title: `在「${vol.title}」新建幕`,
              message: "输入幕标题（例如：第一幕 · 退婚风波）：",
              label: "幕标题",
              confirmLabel: "创建幕",
            });
            if (!title?.trim()) return;
            await host.request("act.create", { projectId, volumeId: vol.id, title: title.trim() });
            await refresh();
          }),
      });

      const rollPlanBtn = createButton({
        label: "滚动规划下一幕",
        variant: "secondary",
        size: "sm",
        onClick: () =>
          void host.perform(async () => {
            const volActs = actsByVol.get(vol.id) ?? [];
            const latestAct = volActs[volActs.length - 1];
            const pm = options?.getProviderModel?.() ?? { provider: "deepseek-account", model: "deepseek-flash" };
            await host.request("proposal.generate", {
              kind: "arc_plan",
              projectId,
              volumeId: vol.id,
              ...(latestAct ? { actId: latestAct.id } : {}),
              provider: pm.provider,
              model: pm.model,
            });
            host.notice("已提交滚动幕规划提案，请确认后创建下一幕");
            await refresh();
          }),
      });

      const delVolBtn = createButton({
        label: "删空卷",
        variant: "ghost",
        size: "sm",
        onClick: () =>
          void host.perform(async () => {
            await host.request("volume.delete", { projectId, volumeId: vol.id });
            await refresh();
          }),
      });
      volBtns.append(addActBtn, rollPlanBtn, delVolBtn);
      volHead.append(volBtns);
      volBody.push(volHead);

      // Act list with expandable motiveMatrix / stateContract / isVolumeFinale editor
      const volActs = actsByVol.get(vol.id) ?? [];
      for (const act of volActs) {
        const isActOpen = expandedActId === act.id;
        const actRow = el("div", "", "outline-chapter-row");
        const actLabelBtn = el(
          "button",
          `${isActOpen ? "▾" : "▸"} ${act.title}${act.isVolumeFinale ? "（本卷收官幕）" : ""}`,
          "link-btn",
        );
        actLabelBtn.type = "button";
        actLabelBtn.onclick = () => {
          expandedActId = isActOpen ? null : act.id;
          paint();
        };
        const actHint = el("span", (act.arcGoal || act.goal || "未填幕目标").slice(0, 36), "muted-copy");
        actRow.append(actLabelBtn, actHint);
        volBody.push(actRow);

        if (isActOpen) {
          const actForm = el("div", "", "stack-form");
          const motiveField = createInput({
            kind: "textarea",
            label: "三方私心矩阵（主角 / 直接对手 / 第三方：想保什么、误判谁、肯付什么）",
            rows: 2,
            value: act.motiveMatrix ?? "",
          });
          const contractField = createInput({
            kind: "textarea",
            label: "幕初→幕末状态变更合同（写早章时自动屏蔽，防剧透）",
            rows: 2,
            value: act.stateContract ?? "",
          });
          const finaleLabel = el("label", "", "check");
          const finaleCb = document.createElement("input");
          finaleCb.type = "checkbox";
          finaleCb.checked = Boolean(act.isVolumeFinale);
          finaleLabel.append(finaleCb, document.createTextNode("标记为本卷收官幕"));
          const saveActBtn = createButton({
            label: "保存幕设置",
            variant: "primary",
            size: "sm",
            onClick: () =>
              void host.perform(async () => {
                await host.request("act.update", {
                  projectId,
                  actId: act.id,
                  motiveMatrix: motiveField.getValue().trim(),
                  stateContract: contractField.getValue().trim(),
                  isVolumeFinale: finaleCb.checked,
                });
                host.notice("幕信息已更新");
                expandedActId = null;
                await refresh();
              }),
          });
          actForm.append(motiveField.root, contractField.root, finaleLabel, saveActBtn);
          volBody.push(actForm);
        }
      }

      const limit = volumeLimit(vol.id);
      const visibleChapters = volChapters.slice(0, limit);
      for (const ch of visibleChapters) {
        volBody.push(renderChapterRow(ch));
      }
      if (volChapters.length > visibleChapters.length) {
        volBody.push(
          createButton({
            label: `加载更多章节（已显示 ${visibleChapters.length} / ${volChapters.length}）`,
            variant: "secondary",
            size: "sm",
            onClick: () => {
              chapterLimits.set(vol.id, limit + CHAPTER_PAGE_STEP);
              paint();
            },
          }),
        );
      }
      container.append(
        createCard({
          tag: "section",
          className: "volume-card",
          body: volBody,
        }),
      );
    }

    if (tree.volumes.length > volumesToShow.length) {
      container.append(
        createButton({
          label: `显示更多卷（剩余 ${tree.volumes.length - volumesToShow.length} 卷）`,
          variant: "secondary",
          onClick: () => {
            visibleVolumesLimit += VOLUME_PAGE_STEP;
            paint();
          },
        }),
      );
    }

    if (ungrouped.length > 0) {
      const miscBody: HTMLElement[] = [];
      const limit = volumeLimit("__ungrouped__");
      const visible = ungrouped.slice(0, limit);
      for (const ch of visible) miscBody.push(renderChapterRow(ch));
      if (ungrouped.length > visible.length) {
        miscBody.push(
          createButton({
            label: `加载更多未分卷章节（已显示 ${visible.length} / ${ungrouped.length}）`,
            variant: "secondary",
            size: "sm",
            onClick: () => {
              chapterLimits.set("__ungrouped__", limit + CHAPTER_PAGE_STEP);
              paint();
            },
          }),
        );
      }
      container.append(
        createCard({
          tag: "section",
          title: `未分卷章节（${ungrouped.length}）`,
          body: miscBody,
        }),
      );
    }
  }

  return { refresh };
}
