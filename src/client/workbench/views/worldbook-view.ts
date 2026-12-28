import type {
  AiProposalDto,
  FlavorContractDto,
  ForeshadowDto,
  LoreCategory,
  LoreConflictDto,
  LoreEntryDto,
  VoiceSampleDto,
} from "../../../contracts/workspace-dto.ts";
import type { WorkbenchShellHost } from "../plugins/types.ts";
import { el } from "../store.ts";
import { createButton, createCard, createInput } from "../ui/primitives.ts";

const CATEGORY_LABELS: Readonly<Record<string, string>> = {
  all: "全部",
  character: "人物",
  item: "物品",
  location: "地点",
  faction: "势力",
  world_rule: "世界规则",
  foreshadow: "伏笔设定",
  agreement: "全书约定",
  ledger: "后台状态账",
};

const FORESHADOW_LABELS: Readonly<Record<string, string>> = {
  proposed: "提案中",
  planted: "已埋设",
  hinted: "推进提示中",
  resolved: "已回收",
  abandoned: "已废弃",
};

const VISIBILITY_LABELS: Readonly<Record<string, string>> = {
  public: "公开设定",
  backstage: "后台底牌",
};

const CONTEXT_MODE_LABELS: Readonly<Record<string, string>> = {
  always: "始终带入",
  on_mention: "提及时带入",
  never: "不带入正文",
};

type WorldbookSubTab = "lore" | "flavor" | "foreshadow" | "proposals";

function autoFactId(entityName: string, category: string): string {
  const clean = entityName.trim().slice(0, 12).replace(/[^\p{L}\p{N}_-]+/gu, "");
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${category}_${clean || "entry"}_${suffix}`;
}

export function createWorldbookView(container: HTMLElement, host: WorkbenchShellHost) {
  let activeTab: WorldbookSubTab = "lore";
  let category: string = "all";
  let query = "";
  let entries: readonly LoreEntryDto[] = [];
  let loreCursor: string | null = null;
  let foreshadows: readonly ForeshadowDto[] = [];
  let conflicts: readonly LoreConflictDto[] = [];
  let proposals: readonly AiProposalDto[] = [];
  let flavor: FlavorContractDto | null = null;
  let voiceSamples: readonly VoiceSampleDto[] = [];

  async function refresh(): Promise<void> {
    const { projectId, snapshot } = host.getState();
    const project = snapshot.projects?.find((p) => p.id === projectId);
    if (!project || project.product !== "fanqie") {
      container.replaceChildren(el("p", "请选择番茄连载项目以管理设定库、风味契约与伏笔账本。", "muted-copy"));
      return;
    }
    const [loreRes, fsRes, conflictRes, propSettingRes, propFactSyncRes, flavorRes, samplesRes] = await Promise.all([
      host.request<{ entries: readonly LoreEntryDto[]; cursor?: string | null }>("lore.list", {
        projectId,
        ...(category !== "all" ? { category: category as LoreCategory } : {}),
        ...(query.trim() ? { entityName: query.trim() } : {}),
      }),
      host.request<readonly ForeshadowDto[]>("foreshadow.list", { projectId }),
      host.request<readonly LoreConflictDto[]>("lore.conflicts", { projectId }),
      host.request<readonly AiProposalDto[]>("proposal.list", { projectId, kind: "setting", status: "pending" }),
      host.request<readonly AiProposalDto[]>("proposal.list", { projectId, kind: "fact_sync", status: "pending" }),
      host.request<FlavorContractDto>("flavor.get", { projectId }).catch(() => null),
      host.request<readonly VoiceSampleDto[]>("voice_sample.list", { projectId }).catch(() => []),
    ]);
    entries = loreRes.entries;
    loreCursor = loreRes.cursor ?? null;
    foreshadows = fsRes;
    conflicts = conflictRes;
    proposals = [...propFactSyncRes, ...propSettingRes].sort((a, b) => b.createdAt - a.createdAt);
    flavor = flavorRes;
    voiceSamples = samplesRes;
    paint();
  }

  async function loadMoreLore(): Promise<void> {
    const { projectId } = host.getState();
    if (!projectId || !loreCursor) return;
    const more = await host.request<{ entries: readonly LoreEntryDto[]; cursor?: string | null }>("lore.list", {
      projectId,
      cursor: loreCursor,
      ...(category !== "all" ? { category: category as LoreCategory } : {}),
      ...(query.trim() ? { entityName: query.trim() } : {}),
    });
    entries = [...entries, ...more.entries];
    loreCursor = more.cursor ?? null;
    paint();
  }

  function renderLoreTab(projectId: string, documentId: string): HTMLElement[] {
    const nodes: HTMLElement[] = [];

    // Inline add-setting disclosure (removes right-rail ping-pong)
    const addDetails = document.createElement("details");
    addDetails.className = "disclosure";
    const addSummary = document.createElement("summary");
    addSummary.textContent = "+ 登记新设定（自动生成编号，立即生效）";
    const addForm = el("div", "", "stack-form");

    const entityField = createInput({
      kind: "text",
      label: "实体名称（人物 / 器物 / 势力 / 规则）",
      placeholder: "例如：林晚 / 青铜算盘 / 盐运司",
    });
    const catField = createInput({
      kind: "select",
      label: "分类",
      value: "character",
      options: [
        { value: "character", label: "人物" },
        { value: "item", label: "物品" },
        { value: "location", label: "地点" },
        { value: "faction", label: "势力" },
        { value: "world_rule", label: "世界规则" },
        { value: "agreement", label: "全书约定" },
        { value: "ledger", label: "后台状态账" },
      ],
    });
    const visField = createInput({
      kind: "select",
      label: "可见范围",
      value: "public",
      options: [
        { value: "public", label: "公开设定（写稿时可带入）" },
        { value: "backstage", label: "后台底牌（仅规划/审改可见，不进正文上下文）" },
      ],
    });
    const modeField = createInput({
      kind: "select",
      label: "带入上下文方式",
      value: "always",
      options: [
        { value: "always", label: "始终带入" },
        { value: "on_mention", label: "章纲或正文提及时带入" },
        { value: "never", label: "不带入正文" },
      ],
    });
    const aliasesField = createInput({
      kind: "text",
      label: "别名 / 称呼（可选，顿号或逗号分隔）",
      placeholder: "例如：晚姐、林掌柜",
    });
    const noteField = createInput({
      kind: "textarea",
      label: "设定正文",
      rows: 2,
      placeholder: "写清截至当前章已成立的事实；未揭底牌请选「后台底牌」…",
    });
    const submitAddBtn = createButton({
      label: "保存设定并生效",
      variant: "primary",
      size: "sm",
      onClick: () =>
        void host.perform(async () => {
          const snap = host.getState().snapshot;
          const anchorDocId = documentId || snap.documents?.[0]?.id || "";
          if (!anchorDocId) {
            host.notice("请先创建至少一章，再登记设定");
            return;
          }
          const noteText = noteField.getValue().trim();
          if (!noteText) {
            host.notice("请填写设定内容");
            return;
          }
          const catVal = catField.getValue();
          const entityVal = entityField.getValue().trim();
          const factId = autoFactId(entityVal, catVal);
          const created = await host.request<{ id: string }>("setting.propose", {
            projectId,
            documentId: anchorDocId,
            factId,
            entityName: entityVal,
            category: catVal,
            kind: catVal === "agreement" ? "agreement" : "fact",
            visibility: visField.getValue(),
            contextMode: modeField.getValue(),
            aliases: aliasesField.getValue(),
            note: noteText,
            source: "作者设定库直录",
            from: { chapterId: anchorDocId, point: 1 },
          });
          await host.request("setting.decide", {
            projectId,
            documentId: anchorDocId,
            proposalId: created.id,
            accept: true,
          });
          host.notice("设定已登记并生效");
          await refresh();
        }),
    });

    addForm.append(
      entityField.root,
      catField.root,
      visField.root,
      modeField.root,
      aliasesField.root,
      noteField.root,
      submitAddBtn,
    );
    addDetails.append(addSummary, addForm);
    nodes.push(addDetails);

    // Category filter bar
    const filterBar = el("div", "", "filter-toolbar");
    const seg = el("div", "", "segmented");
    for (const [key, label] of Object.entries(CATEGORY_LABELS)) {
      seg.append(
        createButton({
          label,
          variant: "ghost",
          size: "sm",
          active: key === category,
          pressed: key === category,
          onClick: () => {
            category = key;
            void host.perform(refresh);
          },
        }),
      );
    }
    const searchField = createInput({
      kind: "search",
      ariaLabel: "按实体名筛选",
      placeholder: "按实体名筛选…",
      value: query,
      onChange: (val) => {
        query = val;
        void host.perform(refresh);
      },
    });
    filterBar.append(seg, searchField.root);
    nodes.push(filterBar);

    const loreBody: HTMLElement[] = [];
    if (entries.length === 0) {
      loreBody.push(el("p", "暂无匹配设定；可点击上方「+ 登记新设定」直接录入。", "muted-copy"));
    } else {
      for (const entry of entries) {
        const visTag = VISIBILITY_LABELS[entry.fact.visibility ?? "public"] ?? "公开设定";
        const ctxTag = CONTEXT_MODE_LABELS[entry.fact.contextMode ?? "always"] ?? "始终带入";
        const eyebrow = [
          CATEGORY_LABELS[entry.category] ?? entry.category,
          visTag,
          ctxTag,
          entry.locked ? "已锁定" : "",
        ].filter(Boolean).join(" · ");
        const title = entry.entityName || entry.factId;
        const aliasLine = entry.fact.aliases?.length ? `别名：${entry.fact.aliases.join("、")} · ` : "";
        loreBody.push(
          createCard({
            tag: "article",
            variant: "subtle",
            padding: "sm",
            eyebrow,
            title,
            body: [
              el("p", entry.fact.note),
              el("p", `${aliasLine}来源：${entry.fact.source} · 生效于第 ${entry.fact.effectiveFrom.point} 段`, "setting-meta tabular"),
            ],
            className: "setting-item",
          }),
        );
      }
      if (loreCursor) {
        loreBody.push(
          createButton({
            label: "加载更多设定",
            variant: "secondary",
            size: "sm",
            onClick: () => void host.perform(loadMoreLore),
          }),
        );
      }
    }
    nodes.push(
      createCard({
        tag: "section",
        variant: "default",
        padding: "md",
        title: `当前生效设定档案（${entries.length}）`,
        body: loreBody,
      }),
    );

    return nodes;
  }

  function renderFlavorTab(projectId: string, documentId: string): HTMLElement[] {
    const nodes: HTMLElement[] = [];
    const cur = flavor;

    const form = el("div", "", "stack-form");
    const gazeField = createInput({
      kind: "textarea",
      label: "叙述目光与实物落点",
      rows: 2,
      placeholder: "例如：以账房与市井实物切入，先落方位与器物，再落声音与气味…",
      value: cur?.gaze ?? "",
    });
    const warmthField = createInput({
      kind: "textarea",
      label: "本世界活人温度",
      rows: 2,
      placeholder: "例如：配角各自惦记饭碗与体面，不充当纯功能工具人…",
      value: cur?.warmth ?? "",
    });
    const povField = createInput({
      kind: "textarea",
      label: "推演、视角与对话礼仪",
      rows: 2,
      placeholder: "例如：贴近视角人物的见闻推理；区分礼法体面与伪古风腔…",
      value: cur?.povDialogue ?? "",
    });
    const switchField = createInput({
      kind: "text",
      label: "切镜授权边界",
      placeholder: "例如：默认单视角；仅章纲授权时允许 2–6 段他者短镜并空行切回",
      value: cur?.povSwitchPolicy ?? "",
    });
    const coldStartField = createInput({
      kind: "textarea",
      label: "冷启动质感锚点（锁定原生样段后自动退场）",
      rows: 2,
      placeholder: "前三章尚未锁样段时，用 2–3 句定住本书质感…",
      value: cur?.coldStart ?? "",
    });
    const bannedField = createInput({
      kind: "text",
      label: "跨语域破味词（硬拦截，顿号或逗号分隔）",
      placeholder: "例如：KPI、闭环、底层逻辑、格局打开",
      value: (cur?.banned ?? []).join("、"),
    });
    const projBannedField = createInput({
      kind: "text",
      label: "本书专属穿帮词（硬拦截）",
      placeholder: "例如：手机、电梯、抗生素",
      value: (cur?.projectBanned ?? []).join("、"),
    });
    const watchField = createInput({
      kind: "text",
      label: "语境复核词（仅提醒，不拦截）",
      placeholder: "例如：嘴角勾起、眼中闪过、倒吸一口凉气、电光火石",
      value: (cur?.watch ?? []).join("、"),
    });
    const exemptField = createInput({
      kind: "text",
      label: "豁免短语（精确放行）",
      placeholder: "例如：黑袍执事、冷笑一声不置可否",
      value: (cur?.exempt ?? []).join("、"),
    });

    const saveFlavorBtn = createButton({
      label: "保存风味契约",
      variant: "primary",
      onClick: () =>
        void host.perform(async () => {
          flavor = await host.request<FlavorContractDto>("flavor.save", {
            projectId,
            gaze: gazeField.getValue(),
            warmth: warmthField.getValue(),
            povDialogue: povField.getValue(),
            povSwitchPolicy: switchField.getValue(),
            coldStart: coldStartField.getValue(),
            banned: bannedField.getValue(),
            projectBanned: projBannedField.getValue(),
            watch: watchField.getValue(),
            exempt: exemptField.getValue(),
          });
          host.notice("风味契约已保存，写作上下文与体检词库已更新");
          paint();
        }),
    });

    form.append(
      gazeField.root,
      warmthField.root,
      povField.root,
      switchField.root,
      coldStartField.root,
      bannedField.root,
      projBannedField.root,
      watchField.root,
      exemptField.root,
      saveFlavorBtn,
    );
    nodes.push(
      createCard({
        tag: "section",
        variant: "default",
        padding: "md",
        title: "六维风味契约与破味词禁区",
        body: form,
      }),
    );

    // Voice Samples section
    const sampleBody: HTMLElement[] = [];
    if (voiceSamples.length === 0) {
      sampleBody.push(
        el("p", "尚未锁定原生样段。建议前三章定稿后抽取 2–3 段代表本书声线的原句，接替冷启动锚点。", "muted-copy"),
      );
    } else {
      for (const sample of voiceSamples) {
        const delBtn = createButton({
          label: "移除样段",
          variant: "ghost",
          size: "sm",
          onClick: () =>
            void host.perform(async () => {
              await host.request("voice_sample.delete", { projectId, id: sample.id });
              host.notice("已移除原生样段");
              await refresh();
            }),
        });
        sampleBody.push(
          createCard({
            tag: "article",
            variant: "subtle",
            padding: "sm",
            eyebrow: `切片 ${sample.sortOrder}${sample.situation ? ` · ${sample.situation}` : ""}`,
            body: el("p", sample.text),
            footer: delBtn,
            className: "setting-item",
          }),
        );
      }
    }

    const addSampleForm = el("div", "", "stack-form");
    const sitField = createInput({
      kind: "text",
      label: "适用情境（可选）",
      placeholder: "例如：对峙交锋 / 市井日常 / 推演复盘",
    });
    const textField = createInput({
      kind: "textarea",
      label: "样段原句",
      rows: 3,
      placeholder: "贴入定稿正文中的 1–2 段代表性原句…",
    });
    const saveSampleBtn = createButton({
      label: "锁入原生样段",
      variant: "secondary",
      size: "sm",
      onClick: () =>
        void host.perform(async () => {
          const textVal = textField.getValue().trim();
          if (!textVal) {
            host.notice("请先输入样段原句");
            return;
          }
          await host.request("voice_sample.save", {
            projectId,
            sourceDocumentId: documentId || null,
            situation: sitField.getValue().trim(),
            text: textVal,
          });
          host.notice("原生样段已锁入本书声线档案");
          await refresh();
        }),
    });
    addSampleForm.append(sitField.root, textField.root, saveSampleBtn);
    sampleBody.push(addSampleForm);

    nodes.push(
      createCard({
        tag: "section",
        variant: "default",
        padding: "md",
        title: `原生样段（${voiceSamples.length}）`,
        body: sampleBody,
      }),
    );

    return nodes;
  }

  function renderForeshadowTab(projectId: string, documentId: string): HTMLElement[] {
    const fsBody: HTMLElement[] = [];
    if (foreshadows.length === 0) {
      fsBody.push(el("p", "尚未登记伏笔。每幕建议维护 5–10 条活伏笔，正文出过场才算埋下。", "muted-copy"));
    } else {
      for (const fs of foreshadows) {
        const canResolve = fs.status === "planted" || fs.status === "hinted";
        const footer = canResolve
          ? createButton({
              label: "标记已在当前章回收",
              variant: "primary",
              size: "sm",
              onClick: () =>
                void host.perform(async () => {
                  await host.request("foreshadow.patch", {
                    projectId,
                    id: fs.id,
                    status: "resolved",
                    resolvedChapterId: documentId || undefined,
                  });
                  await refresh();
                }),
            })
          : undefined;
        fsBody.push(
          createCard({
            tag: "article",
            variant: "subtle",
            padding: "sm",
            eyebrow: FORESHADOW_LABELS[fs.status] ?? fs.status,
            title: fs.title,
            body: el("p", fs.note || "暂无备注", "setting-meta"),
            ...(footer ? { footer } : {}),
            className: "setting-item",
          }),
        );
      }
    }
    return [
      createCard({
        tag: "section",
        variant: "default",
        padding: "md",
        title: `伏笔账本（${foreshadows.length}）`,
        body: fsBody,
      }),
    ];
  }

  function renderProposalsTab(): HTMLElement[] {
    if (proposals.length === 0) {
      return [
        createCard({
          tag: "section",
          variant: "default",
          padding: "md",
          title: "待审提案",
          body: el("p", "当前没有待确认的设定或记忆同步提案。", "muted-copy"),
        }),
      ];
    }
    const propRows: HTMLElement[] = [];
    for (const prop of proposals) {
      const row = el("div", "", "proposal-row");
      const isFactSync = prop.kind === "fact_sync";
      const newFacts = Array.isArray(prop.payload.newFacts) ? (prop.payload.newFacts as readonly Record<string, unknown>[]) : [];
      const settingsList = Array.isArray(prop.payload.settings) ? prop.payload.settings : [];
      const knownUpdates = Array.isArray(prop.payload.knownFromUpdates) ? prop.payload.knownFromUpdates : [];
      const fsList = isFactSync
        ? (Array.isArray(prop.payload.foreshadowUpdates) ? prop.payload.foreshadowUpdates : [])
        : (Array.isArray(prop.payload.foreshadows) ? prop.payload.foreshadows : []);
      const summaryLine = isFactSync
        ? `记忆同步 · ${prop.sourceRef || "章节增量"} · 含 ${newFacts.length} 条新事实、${knownUpdates.length} 条知情更新、${fsList.length} 条伏笔${typeof prop.payload.summaryDraft === "string" && prop.payload.summaryDraft ? " + 摘要草案" : ""}`
        : `来源：${prop.sourceRef || "章节提取"} · 含 ${settingsList.length} 条设定、${fsList.length} 条伏笔`;
      row.append(el("p", summaryLine, "setting-title"));

      const checkboxes: HTMLInputElement[] = [];
      if (isFactSync && newFacts.length > 0) {
        const checklist = el("div", "", "proposal-checklist");
        newFacts.forEach((item, index) => {
          const fid = typeof item.factId === "string" ? item.factId : "";
          const label = document.createElement("label");
          const cb = document.createElement("input");
          cb.type = "checkbox";
          cb.checked = true;
          cb.value = fid;
          cb.dataset.index = String(index);
          checkboxes.push(cb);
          const name = typeof item.entityName === "string" && item.entityName ? item.entityName : fid || `第 ${index + 1} 条`;
          label.append(cb, ` ${name}：${typeof item.note === "string" ? item.note : ""}`);
          checklist.append(label);
        });
        row.append(checklist);
      }
      const retirements: HTMLInputElement[] = [];
      const retiredFacts = isFactSync && Array.isArray(prop.payload.retiredFacts)
        ? (prop.payload.retiredFacts as Record<string, unknown>[])
        : [];
      if (retiredFacts.length) {
        const checklist = el("div", "", "proposal-checklist");
        retiredFacts.forEach((item, index) => {
          if (!item || typeof item !== "object") return;
          const label = document.createElement("label");
          const checkbox = document.createElement("input");
          checkbox.type = "checkbox";
          checkbox.value = String(index);
          retirements.push(checkbox);
          label.append(checkbox, ` 结束设定 ${String(item.factId)} · 第 ${String(item.point ?? 1)} 段 · ${String(item.reason ?? "")}`);
          checklist.append(label);
        });
        row.append(checklist);
      }

      const rawDetails = document.createElement("details");
      rawDetails.className = "disclosure";
      const rawSum = document.createElement("summary");
      rawSum.textContent = "查看提案详情";
      rawDetails.append(rawSum, el("pre", JSON.stringify(prop.payload, null, 2), "server-body-preview"));
      row.append(rawDetails);

      const actions = el("div", "", "actions");
      actions.append(
        createButton({
          label: "确认入库",
          variant: "primary",
          size: "sm",
          onClick: () =>
            void host.perform(async () => {
              await host.request("proposal.decide", {
                proposalId: prop.id,
                accept: true,
                ...(retirements.length
                  ? { selectedRetiredFactIndices: retirements.filter((checkbox) => checkbox.checked).map((checkbox) => Number(checkbox.value)) }
                  : {}),
                ...(isFactSync && checkboxes.length > 0
                  ? {
                      selectedNewFactIndices: checkboxes
                        .filter((cb) => cb.checked)
                        .map((cb) => Number(cb.dataset.index)),
                    }
                  : {}),
              });
              host.notice("设定提案已确认入库");
              await refresh();
              await host.load();
            }),
        }),
        createButton({
          label: "拒绝提案",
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
    return [
      createCard({
        tag: "section",
        variant: "elevated",
        padding: "md",
        title: `待确认设定与记忆同步提案（${proposals.length}）`,
        body: propRows,
      }),
    ];
  }

  function paint(): void {
    const { projectId, documentId } = host.getState();
    container.replaceChildren();

    const header = el("header", "", "view-header");
    const left = el("div");
    left.append(
      el("p", "设定档案 · 风味契约 · 原生样段 · 伏笔账本", "eyebrow"),
      el("h1", "设定库"),
    );

    const addFsBtn = createButton({
      label: "+ 登记新伏笔",
      variant: "secondary",
      onClick: () =>
        void host.perform(async () => {
          const title = await host.modal.prompt({
            title: "登记长篇伏笔",
            message: "输入伏笔名称，例如：银色怀表背面的刻字",
            label: "伏笔标题",
            confirmLabel: "保存伏笔",
          });
          if (!title?.trim()) return;
          await host.request("foreshadow.create", {
            projectId,
            title: title.trim(),
            plantedChapterId: documentId || undefined,
            status: "planted",
          });
          activeTab = "foreshadow";
          await refresh();
        }),
    });
    header.append(left, addFsBtn);
    container.append(header);

    // Sub-tab bar
    const subTabs = el("div", "", "segmented");
    subTabs.setAttribute("role", "tablist");
    subTabs.setAttribute("aria-label", "设定库分区");
    const tabDefs: readonly { id: WorldbookSubTab; label: string }[] = [
      { id: "lore", label: `设定档案（${entries.length}）` },
      { id: "flavor", label: `风味契约与样段（${voiceSamples.length}）` },
      { id: "foreshadow", label: `伏笔账本（${foreshadows.length}）` },
      { id: "proposals", label: proposals.length > 0 ? `待审提案（${proposals.length}）` : "待审提案" },
    ];
    for (const def of tabDefs) {
      const btn = createButton({
        label: def.label,
        variant: "ghost",
        size: "sm",
        active: activeTab === def.id,
        pressed: activeTab === def.id,
        onClick: () => {
          activeTab = def.id;
          paint();
        },
      });
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", String(activeTab === def.id));
      subTabs.append(btn);
    }
    container.append(subTabs);

    // Continuity conflict banner (always visible when non-empty)
    if (conflicts.length > 0) {
      const box = el("section", "", "conflict-panel");
      box.append(el("p", `检测到 ${conflicts.length} 项设定/伏笔连续性预警`, "conflict-title"));
      const ul = el("ul", "", "modal-list");
      for (const c of conflicts) {
        ul.append(el("li", `[${c.severity === "error" ? "严重" : "提醒"}] ${c.message}`));
      }
      box.append(ul);
      container.append(box);
    }

    if (activeTab === "lore") {
      container.append(...renderLoreTab(projectId, documentId));
    } else if (activeTab === "flavor") {
      container.append(...renderFlavorTab(projectId, documentId));
    } else if (activeTab === "foreshadow") {
      container.append(...renderForeshadowTab(projectId, documentId));
    } else {
      container.append(...renderProposalsTab());
    }
  }

  return { refresh };
}
