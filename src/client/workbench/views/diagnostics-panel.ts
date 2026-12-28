import type {
  AiProposalDto,
  ChapterDiagnosticsReportDto,
  ChapterHygieneReportDto,
  ChapterObservationDto,
  HygieneFindingDto,
  SlopConfigDto,
} from "../../../contracts/workspace-dto.ts";
import { el } from "../dom.ts";
import type { WorkbenchShellHost } from "../plugins/types.ts";
import { createButton, createCard } from "../ui/primitives.ts";

export interface DiagnosticsPanelOptions {
  readonly getProviderModel: () => { readonly provider: string; readonly model: string };
  readonly getRunDefaults: () => { readonly point: number; readonly tokenLimit: number };
  readonly onLocateParagraph?: (paragraphText: string, lineIndex?: number | null) => void;
}

const DIMENSION_LABELS: Readonly<Record<string, string>> = {
  continuity: "连续性",
  ooc: "人设偏离",
  pacing: "节奏卡点",
  foreshadow: "伏笔照应",
  style: "文风语气",
  ai_slop: "套话与腔调",
};

const CARRIER_LABELS: Readonly<Record<string, string>> = {
  mobile: "手机竖屏",
  standard: "标准阅读",
  wide: "宽屏长段",
};

const REGISTER_LABELS: Readonly<Record<string, string>> = {
  plain: "白话现代",
  translated: "译文质感",
  balanced: "古白平衡",
  archaic: "偏古雅",
};

const RHYTHM_LABELS: Readonly<Record<string, string>> = {
  fast: "快爽",
  steady: "稳推",
  slow: "慢燃",
  layered: "叠档",
};

/**
 * Fanqie chapter quality control & observation-driven revision panel:
 * - Default tab: 20-code Hygiene baseline (Track 1 hard defects, Track 2 vitality,
 *   clickable quote jumps, B81 fix tips, and rhythm telemetry).
 * - Secondary tab: Reference scores (Golden-Three & composite, informational only)
 *   plus qualitative review proposals and targeted revision runs.
 */
export function createDiagnosticsPanel(
  container: HTMLElement,
  host: WorkbenchShellHost,
  options: DiagnosticsPanelOptions,
) {
  let activeDocId = "";
  let activeProjectId = "";
  let activeTab: "hygiene" | "reference" = "hygiene";
  let hygieneReport: ChapterHygieneReportDto | null = null;
  let report: ChapterDiagnosticsReportDto | null = null;
  let observations: readonly ChapterObservationDto[] = [];
  let pendingReviews: readonly AiProposalDto[] = [];
  const selectedIds = new Set<string>();

  const root = el("section", { className: "diagnostics-panel" });
  root.hidden = true;
  container.replaceChildren(root);

  function renderFindingCard(finding: HygieneFindingDto, kind: "hard" | "vitality"): HTMLElement {
    const item = el("div", { className: `hygiene-finding ${kind === "hard" ? "is-hard" : "is-vitality"}` });
    const head = el("div", { className: "hygiene-finding-head" });
    const badgeText = kind === "hard" ? "硬伤" : "生命力提示";
    const countUnit = finding.code === "chapter_short" || finding.code === "chapter_long" ? "字" : "处";
    head.append(
      el("span", { className: "hygiene-finding-badge", text: badgeText }),
      el("strong", { className: "hygiene-finding-msg", text: finding.message }),
    );
    if (finding.count > 0) {
      head.append(el("span", { className: "hygiene-finding-count tabular", text: `${finding.count} ${countUnit}` }));
    }
    item.append(head);

    if (finding.samples && finding.samples.length > 0) {
      const quotesWrap = el("div", { className: "hygiene-quotes" });
      for (const sample of finding.samples.slice(0, 4)) {
        const quoteBtn = document.createElement("button");
        quoteBtn.type = "button";
        quoteBtn.className = "hygiene-quote-btn";
        quoteBtn.textContent = `「${sample}」`;
        quoteBtn.title = "点击定位到正文";
        quoteBtn.onclick = () => options.onLocateParagraph?.(sample, null);
        quotesWrap.append(quoteBtn);
      }
      item.append(quotesWrap);
    }
    if (finding.fixTip) {
      item.append(el("p", { className: "setting-meta", text: `修法：${finding.fixTip}` }));
    }
    if (finding.keepBoundary) {
      item.append(el("p", { className: "setting-meta", text: `保留边界：${finding.keepBoundary}` }));
    }
    return item;
  }

  function paintHygieneTab(): void {
    const toolbar = el("div", { className: "actions" });
    toolbar.append(
      createButton({
        label: "运行 20 码体检",
        variant: "secondary",
        size: "sm",
        onClick: () =>
          void host.perform(async () => {
            hygieneReport = await host.request<ChapterHygieneReportDto>("hygiene.check", {
              documentId: activeDocId,
              strict: true,
              strictFlavor: true,
            });
            host.notice("已完成本章 20 码体检");
            paint();
          }),
      }),
      createButton({
        label: "破味词与豁免",
        variant: "ghost",
        size: "sm",
        onClick: () =>
          void host.perform(async () => {
            if (!activeProjectId) return;
            const current = await host.request<SlopConfigDto>("slop.config.get", { projectId: activeProjectId });
            const customRaw = await host.modal.prompt({
              title: "本书破味禁用词",
              message: "输入需要拦截的额外禁用词，每行或用逗号分隔。",
              label: "禁用词",
              initialValue: current.customBanned.join("\n"),
              confirmLabel: "下一步：豁免词",
            });
            if (customRaw === null) return;
            const whiteRaw = await host.modal.prompt({
              title: "豁免词（不报警告）",
              message: "输入允许保留的词句或角色口头禅。",
              label: "豁免词",
              initialValue: current.whitelist.join("\n"),
              confirmLabel: "保存配置",
            });
            if (whiteRaw === null) return;
            const splitTerms = (raw: string) =>
              raw.split(/[\r\n,，、]+/u).map((s) => s.trim()).filter(Boolean);
            await host.request("slop.config.save", {
              projectId: activeProjectId,
              customBanned: splitTerms(customRaw),
              whitelist: splitTerms(whiteRaw),
            });
            host.notice("已更新本书破味词与豁免配置");
            hygieneReport = await host.request<ChapterHygieneReportDto>("hygiene.check", {
              documentId: activeDocId,
              strict: true,
              strictFlavor: true,
            });
            paint();
          }),
      }),
    );
    root.append(toolbar);

    const hr = hygieneReport;
    if (!hr) {
      root.append(
        el("p", {
          className: "muted-copy",
          text: "点击「运行 20 码体检」检查本章机械错漏、套话硬伤、风味穿帮与阅读节奏。",
        }),
      );
      return;
    }

    const hardItems: HygieneFindingDto[] = [...hr.mechanicalHard, ...hr.hard];
    const vitalityItems: HygieneFindingDto[] = [...hr.vitality, ...hr.mechanicalHints];
    const isBlocked = hr.blockedStrict || hr.blockedStrictFlavor || hardItems.length > 0;

    const banner = el("div", {
      className: `hygiene-banner tabular ${isBlocked ? "is-blocked" : "is-pass"}`,
    });
    banner.append(
      el("strong", { text: isBlocked ? "触发硬伤拦截" : "通过底线" }),
      el("span", {
        className: "setting-meta",
        text: `硬伤 ${hardItems.length} · 生命力提示 ${vitalityItems.length} · 破味 ${hr.flavorHardCount}/${hr.flavorWatchCount} · 纯汉字 ${hr.hanCount.toLocaleString("zh-Hans")} / 番茄口径 ${hr.fanqieCount.toLocaleString("zh-Hans")}`,
      }),
    );
    root.append(banner);

    if (hardItems.length > 0) {
      root.append(el("p", { className: "setting-title", text: `轨一 · 硬伤与机械错漏（${hardItems.length}）` }));
      for (const finding of hardItems) {
        root.append(renderFindingCard(finding, "hard"));
      }
    }

    if (vitalityItems.length > 0) {
      root.append(el("p", { className: "setting-title", text: `轨二 · 生命力与可读性提示（${vitalityItems.length}）` }));
      for (const finding of vitalityItems) {
        root.append(renderFindingCard(finding, "vitality"));
      }
    }

    if (hardItems.length === 0 && vitalityItems.length === 0) {
      root.append(el("p", { className: "muted-copy", text: "本章未发现硬伤与生命力告警，保持顺读体感即可。" }));
    }

    const r = hr.rhythm;
    const rhythmGrid = el("div", { className: "hygiene-rhythm-grid tabular" });
    const metrics: readonly [string, string][] = [
      ["载体 / 语域 / 节奏", `${CARRIER_LABELS[r.carrier] ?? r.carrier} · ${REGISTER_LABELS[r.register] ?? r.register} · ${RHYTHM_LABELS[r.rhythm] ?? r.rhythm}`],
      ["段数 / 段均字数", `${r.paragraphCount} 段 · ${r.avgParagraphChars.toFixed(1)} 字`],
      ["对话交互占比", `${(r.dialogueParagraphRatio * 100).toFixed(0)}%`],
      ["的了着 / 千字", `${r.colloquialPerK.toFixed(1)}`],
      ["半文言 / 万字", `${r.semiClassicalPer10k.toFixed(1)}`],
      ["叙句均长 / 裸短句", `${r.avgNarrativeSentenceChars.toFixed(1)} 字 · ${(r.bareShortSentenceRatio * 100).toFixed(0)}%`],
    ];
    for (const [label, value] of metrics) {
      const cell = el("div", { className: "quality-v2-metric" });
      cell.append(
        el("span", { className: "quality-v2-label", text: label }),
        el("strong", { className: "quality-v2-value", text: value }),
      );
      rhythmGrid.append(cell);
    }
    root.append(rhythmGrid);
  }

  function paintReferenceTab(): void {
    root.append(
      el("p", {
        className: "muted-copy",
        text: "参考评分（仅作提示，不阻断发布）；最终好坏以实读与 20 码底线为准。",
      }),
    );

    const toolbar = el("div", { className: "actions" });
    toolbar.append(
      createButton({
        label: "计算参考评分",
        variant: "secondary",
        size: "sm",
        onClick: () =>
          void host.perform(async () => {
            report = await host.request<ChapterDiagnosticsReportDto>("chapter.diagnose", {
              documentId: activeDocId,
            });
            host.notice("已完成章节体检");
            paint();
          }),
      }),
      createButton({
        label: "AI 定性审稿",
        variant: "secondary",
        size: "sm",
        onClick: () =>
          void host.perform(async () => {
            const { provider, model } = options.getProviderModel();
            await host.request("proposal.generate", {
              kind: "chapter_review",
              projectId: activeProjectId || undefined,
              documentId: activeDocId,
              provider,
              model,
            });
            host.notice("已提交定性审稿提案，请在下方或待决收件箱确认录入");
            await refreshForDocument(activeDocId, activeProjectId);
          }),
      }),
    );
    root.append(toolbar);

    if (report) {
      const scoreBody: HTMLElement[] = [];
      if (report.qualityV2) {
        const q2 = report.qualityV2;
        const grid = el("div", { className: "quality-v2-grid tabular" });
        const addMetric = (label: string, value: string, warn = false) => {
          const item = el("div", { className: "quality-v2-metric" });
          item.append(
            el("span", { className: "quality-v2-label", text: label }),
            el("strong", {
              className: warn ? "quality-v2-value status-warning" : "quality-v2-value",
              text: value,
            }),
          );
          grid.append(item);
        };
        addMetric("参考综合分", `${q2.compositeScore} / 100`, false);
        addMetric(
          "章末钩子",
          `${q2.endingHookScore} · ${q2.endingHookStatus === "pass" ? "偏强" : "偏平"}`,
          false,
        );
        addMetric("段首复读", `${q2.paragraphLeadRepetitions.length} 组`, q2.paragraphLeadRepetitions.length > 0);
        addMetric("跨章复读", `${q2.crossChapterEchoes.length} 词`, q2.crossChapterEchoes.length > 0);
        addMetric("视角越权", `${q2.povLeakWarnings.length} 处`, q2.povLeakWarnings.length > 0);
        scoreBody.push(grid);

        if (q2.endingHookSummary) {
          scoreBody.push(el("p", { className: "setting-meta", text: `章末评注：${q2.endingHookSummary}` }));
        }
        if (q2.paragraphLeadRepetitions.length > 0) {
          const leadText = q2.paragraphLeadRepetitions
            .slice(0, 3)
            .map((r) => `「${r.lead}」(第${r.paragraphs.join("/")}段)`)
            .join(" · ");
          scoreBody.push(el("p", { className: "status-warning", text: `段首句式复读：${leadText}` }));
        }
        if (q2.crossChapterEchoes.length > 0) {
          const echoText = q2.crossChapterEchoes
            .slice(0, 4)
            .map((e) => `「${e.phrase}」本章${e.currentCount}次/近章${e.recentCount}次`)
            .join(" · ");
          scoreBody.push(el("p", { className: "status-warning", text: `跨章高频复读：${echoText}` }));
        }
        if (q2.povLeakWarnings.length > 0) {
          for (const leak of q2.povLeakWarnings.slice(0, 3)) {
            const p = el("p", { className: "status-warning" });
            p.append(
              document.createTextNode(
                `视角越权疑点（第 ${leak.paragraphIndex} 段 · ${leak.entityName} / 命中「${leak.matchedTerm}」）：`,
              ),
            );
            const jump = document.createElement("button");
            jump.type = "button";
            jump.className = "hygiene-quote-btn";
            jump.textContent = leak.excerpt;
            jump.onclick = () => options.onLocateParagraph?.(leak.excerpt, leak.paragraphIndex);
            p.append(jump);
            scoreBody.push(p);
          }
        }
      }
      if (report.goldenThree.isGoldenThreeChapter) {
        scoreBody.push(
          el("p", {
            className: "setting-title tabular",
            text: `黄金三章参考分：${report.goldenThree.overallScore} / 100（仅供参考）`,
          }),
          el("p", {
            className: "setting-meta tabular",
            text: report.goldenThree.dimensions
              .map((d) => `${d.label}:${d.score}`)
              .join(" · "),
          }),
        );
      }
      root.append(
        createCard({
          tag: "div",
          variant: "subtle",
          padding: "sm",
          body: scoreBody,
          className: "diag-score-row",
        }),
      );
    }

    if (pendingReviews.length > 0) {
      for (const prop of pendingReviews) {
        const countHint = Array.isArray(prop.payload.observations)
          ? `含 ${prop.payload.observations.length} 条举证观察`
          : "定性审稿提案";
        root.append(
          createCard({
            tag: "div",
            variant: "subtle",
            padding: "sm",
            body: el("p", { className: "setting-meta", text: `待确认审稿提案：${countHint}` }),
            footer: createButton({
              label: "确认录入观察",
              variant: "secondary",
              size: "sm",
              onClick: () =>
                void host.perform(async () => {
                  await host.request("proposal.decide", { proposalId: prop.id, accept: true });
                  host.notice("已将定性观察录入本章列表");
                  await refreshForDocument(activeDocId, activeProjectId);
                }),
            }),
            className: "obs-item",
          }),
        );
      }
    }

    if (observations.length > 0) {
      root.append(el("p", { className: "setting-title", text: `待处理观察条目（${observations.length}）` }));
      for (const obs of observations) {
        const obsBody: HTMLElement[] = [];
        const head = el("label", { className: "diff-check-label" });
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = selectedIds.has(obs.id);
        cb.onchange = () => {
          if (cb.checked) selectedIds.add(obs.id);
          else selectedIds.delete(obs.id);
        };
        const roleTag =
          obs.role === "primary" ? "首要问题 · " : obs.role === "keep" ? "建议保留 · " : "";
        head.append(
          cb,
          document.createTextNode(` ${roleTag}[${DIMENSION_LABELS[obs.dimension] ?? obs.dimension}]`),
        );
        obsBody.push(head);
        if (obs.quote) {
          const quoteBtn = document.createElement("button");
          quoteBtn.type = "button";
          quoteBtn.className = "hygiene-quote-btn";
          quoteBtn.textContent = `摘句：「${obs.quote}」`;
          quoteBtn.onclick = () => options.onLocateParagraph?.(obs.quote, null);
          obsBody.push(quoteBtn);
        }
        obsBody.push(el("p", { text: obs.suggestion }));

        const rowActions = el("div", { className: "actions" });
        for (const [status, label] of [["addressed", "已处理"], ["dismissed", "忽略"]] as const) {
          rowActions.append(
            createButton({
              label,
              variant: "ghost",
              size: "sm",
              onClick: () =>
                void host.perform(async () => {
                  await host.request("observation.update", { observationId: obs.id, status });
                  selectedIds.delete(obs.id);
                  await refreshForDocument(activeDocId, activeProjectId);
                }),
            }),
          );
        }
        root.append(
          createCard({
            tag: "div",
            variant: "subtle",
            padding: "sm",
            body: obsBody,
            footer: rowActions,
            className: "obs-item",
          }),
        );
      }

      root.append(
        createButton({
          label: "按勾选条目定向修稿",
          variant: "secondary",
          size: "sm",
          onClick: () =>
            void host.perform(async () => {
              const ids = [...selectedIds].filter((id) => observations.some((o) => o.id === id));
              if (ids.length === 0) {
                throw new Error("请先勾选至少一条观察建议。");
              }
              const defaults = options.getRunDefaults();
              await host.change(
                "run.start",
                {
                  observationIds: ids,
                  instruction: `仅针对勾选的 ${ids.length} 条审稿观察做局部微创精修，保留原章其余段落`,
                  point: defaults.point,
                  tokenLimit: defaults.tokenLimit,
                },
                { savedVersion: true, message: `已创建基于 ${ids.length} 条观察的定向修稿任务` },
              );
              host.switchPipelineTab("runs");
            }),
        }),
      );
    }
  }

  function paint(): void {
    if (!activeDocId) {
      root.hidden = true;
      root.replaceChildren();
      return;
    }
    root.hidden = false;
    root.replaceChildren();

    const header = el("div", { className: "diag-tab-bar" });
    const tabs = el("div", { className: "segmented" });
    for (const [id, label] of [
      ["hygiene", "卫生 20 码"],
      ["reference", "参考评分与审稿"],
    ] as const) {
      tabs.append(
        createButton({
          label,
          variant: "ghost",
          size: "sm",
          active: activeTab === id,
          selected: activeTab === id,
          onClick: () => {
            activeTab = id;
            paint();
          },
        }),
      );
    }
    header.append(tabs);
    root.append(header);

    if (activeTab === "hygiene") {
      paintHygieneTab();
    } else {
      paintReferenceTab();
    }
  }

  async function refreshForDocument(documentId: string, projectId: string): Promise<void> {
    if (!documentId) {
      clear();
      return;
    }
    const switchedDoc = documentId !== activeDocId;
    activeDocId = documentId;
    activeProjectId = projectId;
    if (switchedDoc) {
      report = null;
      hygieneReport = null;
      selectedIds.clear();
    }
    const snapHygiene = host.getState().snapshot.latestHygiene;
    if (snapHygiene && !hygieneReport) {
      hygieneReport = snapHygiene;
    }
    try {
      const [obsList, props] = await Promise.all([
        host.request<readonly ChapterObservationDto[]>("observation.list", {
          documentId,
          status: "open",
        }),
        host.request<readonly AiProposalDto[]>("proposal.list", {
          ...(projectId ? { projectId } : {}),
          kind: "chapter_review",
          status: "pending",
        }),
      ]);
      if (activeDocId !== documentId) return;
      observations = obsList;
      pendingReviews = props.filter((p) => !p.documentId || p.documentId === documentId);
      for (const id of [...selectedIds]) {
        if (!observations.some((o) => o.id === id)) selectedIds.delete(id);
      }
      if (switchedDoc) {
        for (const o of observations) selectedIds.add(o.id);
      }
    } catch {
      if (activeDocId !== documentId) return;
      observations = [];
      pendingReviews = [];
    }
    paint();
  }

  function clear(): void {
    activeDocId = "";
    activeProjectId = "";
    hygieneReport = null;
    report = null;
    observations = [];
    pendingReviews = [];
    selectedIds.clear();
    paint();
  }

  return { refreshForDocument, clear };
}
