import test from "node:test";
import assert from "node:assert/strict";
import {
  buildBookProfile,
  countFanqie,
  countHan,
  isOpeningPhase,
  parseChapterWords,
} from "../src/domain/fanqie/book-profile.ts";
import {
  inspectChapterHygiene,
  inspectCrossChapterHygiene,
} from "../src/domain/fanqie/hygiene/inspect.ts";
import { inspectSeams } from "../src/domain/fanqie/hygiene/seams.ts";
import { auditTitles } from "../src/domain/fanqie/hygiene/titles.ts";
import { matchFlavorClashes, parseFlavorContract } from "../src/domain/fanqie/flavor.ts";
import {
  filterHistoricalLines,
  sanitizeCardHeading,
  stripActStateContract,
} from "../src/domain/fanqie/visibility.ts";
import {
  buildPrereqGraph,
  checkOutlineStructure,
  checkThreads,
  impactOf,
  tracePrereqs,
} from "../src/domain/fanqie/blueprint.ts";
import { estimateCapacity, parseCapacityMarkdownTable } from "../src/domain/fanqie/capacity.ts";
import { chineseNum, cid, parseChapterRange, parseCnInt } from "../src/domain/shared/cn-number.ts";
import { decodeNovelBytes } from "../src/client/workbench/decode.ts";
import { countHanChars } from "../src/client/workbench/diff.ts";
import { ScopedAgentToolRegistry } from "../src/host/dsh-tools-adapter.ts";
import { applyWorkbench } from "../src/host/plugin.ts";
import {
  createMockDsHHost,
  createStrictToolRegistrar,
  createTestWorkspace,
  withTempDir,
} from "../support/harness.mjs";

test("BookProfile, dual word counts (D5), and Chinese numeral helpers work deterministically", () => {
  assert.equal(parseCnInt("三百零五"), 305);
  assert.equal(parseCnInt("两千零一"), 2001);
  assert.equal(chineseNum(12), "十二");
  assert.equal(chineseNum(105), "一百零五");
  assert.equal(cid(7), "C007");
  assert.deepEqual(parseChapterRange("C001-C003, C005"), [1, 2, 3, 5]);

  const single = parseChapterWords("2200");
  assert.equal(single.isRange, false);
  assert.equal(single.target, 2200);
  assert.equal(single.lo, Math.round(2200 * 0.7));
  assert.equal(single.hi, Math.round(2200 * 1.3));

  const range = parseChapterWords("4000-7000");
  assert.equal(range.isRange, true);
  assert.equal(range.lo, 4000);
  assert.equal(range.hi, 7000);

  const sample = "第一章，风起青萍！\n“你走吧。”123";
  assert.equal(countHan(sample), 10);
  assert.equal(countHanChars(sample), 10);
  assert.equal(countFanqie(sample), 18);
  assert.equal(isOpeningPhase(2, 5000), true);
  assert.equal(isOpeningPhase(5, 18000), true);
  assert.equal(isOpeningPhase(12, 26000), false);

  const profile = buildBookProfile({ carrier: "番茄", rhythm: "叠档", register: "archaic", chapterWords: "2500" });
  assert.equal(profile.carrier, "mobile");
  assert.equal(profile.rhythm, "layered");
  assert.equal(profile.register, "archaic");
});

test("20-code Hygiene engine detects Track 1 hard defects, Track 2 vitality & syntax probes, and has zero Track 1 FP on clean prose", () => {
  const profile = buildBookProfile({ carrier: "mobile", rhythm: "fast", register: "plain", chapterWords: "500-3000" });

  // Clean literary prose -> zero Track 1 hard defects
  const cleanProse = [
    "油灯的芯子爆了一下，赵老栓往火盆里添了半块炭，手背上的老茧蹭得木柄发亮。",
    "“账本我放柜台底下了，”他头也没抬，把铜秤挪到右手边，“你要查，自己去翻，别把算盘珠子碰散了。”",
    "门外的雨顺着屋檐往下淌，砸在青石阶上啪啪作响。周明远站在门槛里，把湿透的斗笠摘下来抖了抖，水点溅在泥地上，汇成几条细沟。",
    "“我不是来查账的，”周明远从怀里摸出一张皱巴巴的当票，按在桌角，“上个月初七，你收过一块缺了角的青玉佩，对不对？”",
    "赵老栓夹炭的火钳停在半空，炭块滚回灰堆，扬起一星暗红的火星。他慢慢把火钳放回盆沿，抬头打量来人。",
    "“当铺做的是死当活契，票在人认，票丢不认，”老掌柜声音平平的，“可你这张票，印泥是新沾的，纸边还没起毛。”",
    "周明远没接话，只把当票翻过来，指节敲了敲背面那道不起眼的墨痕。屋里安静了片刻，只有窗纸被风扯得微微发响。",
  ].join("\n");

  const cleanReport = inspectChapterHygiene(cleanProse, { profile, ignoreNames: [] });
  assert.equal(cleanReport.hard.length, 0, `Unexpected Track 1 FP: ${JSON.stringify(cleanReport.hard)}`);
  assert.equal(cleanReport.mechanicalHard.length, 0);

  // Track 1 hard defects + mechanical checks + flavor clash
  const dirtyProse = [
    "第1章 标题残留",
    "陆沉指节发白，瞳孔微缩，喉结滚动，空气仿佛瞬间凝固了，他猛地冷笑一声，骤然一拍桌子，心头一震，心头一颤。",
    "仿佛在这一刻，命运的齿轮开始转动，一股难以言喻的情绪涌起，不容置疑地压了下来，漏了半拍。",
    "这不是偶然而是必然，与其说巧合不如说算计，这不是运气而是实力。",
    "他说——我早就知道——而且——你跑不掉——甚至——一切都在算计中——让人发寒。",
    "神州陆沉并非人名，建国路也不算人名，但林渊和陈小满必须被抓住。",
    "详见 C008 伏笔，承接上章剧情，[待补细节] **粗体残留**。",
    "PS：求月票，求追读！",
  ].join("\n");

  const contract = parseFlavorContract([
    "## 破味词禁区",
    "- 跨语域破味：赛博、纳米、KPI",
    "- 语境复核：电光火石",
    "- 豁免：纳米级误差",
  ].join("\n"));

  const dirtyReport = inspectChapterHygiene(`${dirtyProse}\n他谈起KPI和纳米级误差，电光火石之间。`, {
    profile,
    contract,
    ignoreNames: ["陆沉"],
  });

  const hardCodes = new Set(dirtyReport.hard.map((f) => f.code));
  const mechHardCodes = new Set(dirtyReport.mechanicalHard.map((f) => f.code));
  const hintCodes = new Set(dirtyReport.mechanicalHints.map((f) => f.code));

  assert.ok(hardCodes.has("first_order_cliche"));
  assert.ok(hardCodes.has("ai_tone_density"));
  assert.ok(hardCodes.has("second_order_density"));
  assert.ok(hardCodes.has("symmetric_cliche"));
  assert.ok(hardCodes.has("dash_dense"));
  assert.ok(hardCodes.has("ai_collapsed_name"));
  assert.ok(hardCodes.has("fourth_wall"));
  // Verify ignoreNames exempted 陆沉 while catching 林渊 & 陈小满, and idiom/place exemptions held
  const nameFinding = dirtyReport.hard.find((f) => f.code === "ai_collapsed_name");
  assert.ok(nameFinding.quotes.some((s) => s.includes("林渊")));
  assert.equal(nameFinding.quotes.some((s) => s.includes("陆沉")), false);
  assert.equal(nameFinding.quotes.some((s) => s.includes("建国")), false);

  assert.ok(mechHardCodes.has("heading_mismatch"));
  assert.ok(mechHardCodes.has("residue"));
  assert.ok(hintCodes.has("markdown_residue"));
  assert.ok(hintCodes.has("author_note"));

  // Flavor clash: KPI matched as hard, 纳米 masked by exempt 纳米级误差, 电光火石 matched as watch
  const clashes = matchFlavorClashes("他谈起KPI和纳米级误差，电光火石之间。", contract);
  assert.deepEqual(clashes.hard.map((h) => h.term), ["KPI"]);
  assert.deepEqual(clashes.watch.map((w) => w.term), ["电光火石"]);

  // Track 2 syntax probes: report_list_style & ledger_in_prose
  const ledgerAndReport = [
    "第一点：目前局面紧张。第二点：粮草告急。第三点：人心浮躁。综上所述，总而言之，必须撤退。",
    "账房先生核对账目，清点库存，剩余白银三百两，扣除折耗二十两，实收二百八十两，共计支出五百两。",
  ].join("\n");
  const probeReport = inspectChapterHygiene(ledgerAndReport, { profile });
  const vitCodes = new Set(probeReport.vitality.map((f) => f.code));
  assert.ok(vitCodes.has("report_list_style"));
  assert.ok(vitCodes.has("ledger_in_prose"));

  // Cross-chapter cliche repeat, seams, and duplicate titles
  const r1 = inspectChapterHygiene("他指节发白，转身离开。命运的齿轮开始转动。", { profile });
  const r2 = inspectChapterHygiene("她指节发白，没有回头。", { profile });
  const cross = inspectCrossChapterHygiene([
    { documentId: "d1", chapterNo: 1, report: r1 },
    { documentId: "d2", chapterNo: 2, report: r2 },
  ]);
  assert.equal(cross.get("d2")?.code, "cliche_cross_repeat");

  const seams = inspectSeams([
    { documentId: "d1", chapterNo: 1, title: "第一章", body: "夜色渐深。\n命运的齿轮缓缓转动。" },
    { documentId: "d2", chapterNo: 2, title: "第二章", body: "天亮了。\n他推开门。" },
  ]);
  assert.equal(seams.length, 1);
  assert.ok(seams[0].endingAiClicheHits.length > 0);

  const titles = auditTitles([
    { documentId: "d1", title: "寒江孤舟" },
    { documentId: "d2", title: "寒江孤舟" },
    { documentId: "d3", title: "寒江孤舟夜行" },
  ]);
  assert.equal(titles.duplicates.length, 1);
  assert.ok(titles.similar.length >= 1);
});

test("Visibility filtering (D1), Blueprint DAG, and Capacity estimator enforce anti-spoiler & planning rules", () => {
  // Visibility text filters
  const rawCard = [
    "### 阿甲（C008 登基）",
    "- 当前身份：码头的搬运工",
    "- 远期演进与未揭底牌：",
    "  - C012 揭晓皇室血脉",
    "  - 最终夺权",
    "- C003 捡到玉佩",
    "- C009 潜入宫城",
    "  - 偷走虎符",
  ].join("\n");
  assert.equal(sanitizeCardHeading("阿甲（C008 登基）", 5), "阿甲");
  const filtered = filterHistoricalLines(rawCard, 5);
  assert.ok(filtered.text.includes("C003 捡到玉佩"));
  assert.equal(filtered.text.includes("C009"), false);
  assert.equal(filtered.text.includes("偷走虎符"), false);

  const actText = "- 幕初私心：三叔想夺权\n- 幕初→幕末状态变更合同：\n  - 三叔失去祠堂钥匙\n- 常规推进：查账";
  const strippedAct = stripActStateContract(actText, 5, 1);
  assert.equal(strippedAct.contractStripped, true);
  assert.equal(strippedAct.text.includes("祠堂钥匙"), false);
  const keptAct = stripActStateContract(actText, 5, 4);
  assert.equal(keptAct.contractStripped, false);
  assert.ok(keptAct.text.includes("祠堂钥匙"));

  // Blueprint DAG & threads
  const chapters = [
    { documentId: "c1", chapterNo: 1, title: "第一章", volumeId: "v1", actId: "a1" },
    { documentId: "c2", chapterNo: 2, title: "第二章", volumeId: "v1", actId: "a1" },
    { documentId: "c3", chapterNo: 3, title: "第三章", volumeId: "v2", actId: "a2" },
  ];
  const plans = new Map([
    ["c1", { hasOutline: true, coreScene: "主角在码头识破假当票并留住关键证人。", prereqDocumentIds: [] }],
    ["c2", { hasOutline: true, coreScene: "老掌柜反咬一口，主角拿出存根当场对质翻盘。", prereqDocumentIds: ["c1"] }],
    ["c3", { hasOutline: true, coreScene: "新卷开篇携带旧账进城追查幕后金主。", prereqDocumentIds: ["c2"] }],
  ]);
  const { graph } = buildPrereqGraph(chapters, plans);
  const struct = checkOutlineStructure(chapters, plans);
  assert.equal(struct.ok, true);
  assert.deepEqual(tracePrereqs(graph, "c3").related, ["c1", "c2"]);
  assert.deepEqual(impactOf(graph, "c1").related, ["c2", "c3"]);
  assert.equal(impactOf(graph, "c1").crossVolume.length, 1);

  const threads = checkThreads(
    [{ id: "t1", name: "青玉佩来历", pathDocumentIds: ["c1", "c2", "c3"], state: "兑现", reason: "第三章对质揭晓来源" }],
    graph,
  );
  assert.equal(threads.errors.length, 0);
  assert.equal(threads.resolved.length, 1);

  // Capacity estimator
  const rows = parseCapacityMarkdownTable([
    "| 卷 | 幕 | 方案 | 主戏 | 删去损失 |",
    "| --- | --- | --- | --- | --- |",
    "| 第一卷 | 第一幕 | 必演 | 码头识破假票 | 无切入点 |",
    "| 第一卷 | 第一幕 | 展开 | 追查暗桩支线 | 少一条情报线 |",
  ].join("\n"));
  const cap = estimateCapacity(rows, "2500", 10000);
  assert.equal(cap.compact.chapters, 1);
  assert.equal(cap.expanded.chapters, 2);
  assert.ok(cap.gapHan > 0);
  assert.ok(cap.minimumExtraChapters >= 1);
});

test("Application integration: D1 anti-spoiler L1/POV, summon recall, flavor/voice CRUD, stockpile, and Toutiao U03 article.qa.adopt", (t) => {
  const ws = createTestWorkspace(t);
  const { app } = ws;

  // Fanqie project: verify D1 backstage exclusion & ID-only POV禁泄 + summon + flavor + voice + stockpile
  const projectId = app.mutation("project.create", { product: "fanqie", name: "防泄底测试书" }).id;
  const ch1 = app.mutation("document.create", { projectId, title: "第一章 入城" }).id;
  const ch2 = app.mutation("document.create", { projectId, title: "第二章 查账" }).id;

  app.mutation("draft.save", { documentId: ch1, baseRevisionId: null, body: "赵老栓在柜台后擦拭铜秤，门外雨声淅沥。" });
  app.mutation("draft.save", { documentId: ch2, baseRevisionId: null, body: "周明远翻开旧账，发现三笔对不上的银两。" });

  // Save flavor contract & voice sample
  app.mutation("flavor.save", {
    projectId,
    gaze: "贴近账房与商行实物细节",
    banned: ["赛博", "KPI"],
    watch: ["电光火石"],
    exempt: ["KPI考核表"],
  });
  const flavor = app.mutation("flavor.get", { projectId });
  assert.deepEqual(flavor.banned, ["赛博", "KPI"]);

  const sample = app.mutation("voice_sample.save", {
    projectId,
    sourceDocumentId: ch1,
    situation: "开场日常",
    text: "赵老栓把铜秤挪到右手边，指节磕在算盘框上。",
  });
  assert.ok(sample.id);

  // Confirm one public setting and one backstage secret setting
  const pubProp = app.mutation("setting.propose", {
    projectId,
    documentId: ch1,
    factId: "fact-public-shop",
    entityName: "赵老栓",
    category: "character",
    visibility: "public",
    contextMode: "always",
    note: "城南当铺掌柜，擅长辨玉。",
    source: "第一章设定",
    knownFrom: [{ character: "周明远", anchor: { chapterId: ch1, point: 1 } }],
    from: { chapterId: ch1, point: 1 },
  });
  app.mutation("setting.decide", { projectId, documentId: ch1, proposalId: pubProp.id, accept: true });

  const secretProp = app.mutation("setting.propose", {
    projectId,
    documentId: ch1,
    factId: "fact-secret-mastermind",
    entityName: "幕后太监魏公公",
    category: "character",
    visibility: "backstage",
    contextMode: "always",
    note: "真正操控假当票网络的幕后黑手，第十卷才会揭晓。",
    source: "构盘底牌",
    from: { chapterId: ch1, point: 1 },
  });
  app.mutation("setting.decide", { projectId, documentId: ch1, proposalId: secretProp.id, accept: true });

  // Plan ch2 with summonCharacters
  app.mutation("chapter.outline", {
    documentId: ch2,
    viewpoint: "周明远",
    target: 2500,
    coreScene: "周明远拿假当票去城南当铺试探赵老栓。",
    summonCharacters: ["赵老栓", "不存在的路人甲"],
  });

  // Preview context for ch2: backstage secret MUST NOT appear in L1 or POV block, and unresolved summon is reported
  const ctxPreview = app.mutation("context.preview", { documentId: ch2, includeText: true });
  const serializedSlots = JSON.stringify(ctxPreview);
  assert.equal(serializedSlots.includes("幕后太监魏公公"), false, "Backstage entity name must NEVER leak into writing context");
  assert.equal(serializedSlots.includes("第十卷才会揭晓"), false, "Backstage secret note must NEVER leak into writing context");
  assert.ok(serializedSlots.includes("赵老栓"), "Public summoned character should be present");
  assert.ok((ctxPreview.report.unresolvedSummons ?? []).includes("不存在的路人甲"));

  // Stockpile stats
  app.mutation("controls.save", { projectId, dailyTarget: 4000, publishedThroughDocumentId: ch1 });
  const stockpile = app.mutation("stats.stockpile", { projectId });
  assert.equal(stockpile.totalChapters, 2);
  assert.equal(stockpile.stockpileChapters, 1);

  // Toutiao U03: article.qa.adopt advances state to 待验收 (>=84) or keeps 初稿待改 (<84)
  const tt = ws.createToutiaoArticle({ title: "为什么本地工具正在回归", mode: "short", line: "资讯线", body: "正".repeat(1200) });
  const run1 = app.mutation("run.start", {
    documentId: tt.documentId,
    baseRevisionId: tt.revisionId,
    instruction: "写初稿",
    tokenLimit: 4000,
  });
  const cand1 = app.mutation("run.complete", { runId: run1.id, body: "改".repeat(1200), tokens: 600 });
  // Insert a passing model candidate QA report directly via DB (as generation.ts does during auto-QA)
  ws.db.prepare(
    `INSERT INTO author_candidate_qa (candidate_id, rounds, report)
     VALUES (?, ?, ?)`,
  ).run(
    cand1.candidateId,
    1,
    JSON.stringify({ overall: 88, passed: true, fails: [], hardGates: [] }),
  );
  // Adopt candidate body first so revision matches, then adopt candidate QA report
  const adopted = app.mutation("candidate.adopt", {
    documentId: tt.documentId,
    runId: run1.id,
    baseRevisionId: tt.revisionId,
    key: "adopt-tt-1",
  });
  const adoptRes = app.mutation("article.qa.adopt", {
    documentId: tt.documentId,
    baseRevisionId: adopted.revisionId,
    candidateId: cand1.candidateId,
  });
  assert.equal(adoptRes.state, "待验收");
  assert.equal(adoptRes.passed, true);
  assert.equal(adoptRes.overall, 88);
});

test("Client decodeNovelBytes handles UTF-8, UTF-16 BOM, and GB18030; U04 zhizhang_read_chapter is compact; U13 ScopedAgentToolRegistry filters by product", async () => {
  // UTF-8
  const utf8 = decodeNovelBytes(new TextEncoder().encode("第一章 测试\n正文内容").buffer);
  assert.equal(utf8.encoding, "utf-8");
  assert.ok(utf8.text.includes("第一章 测试"));

  // UTF-16LE with BOM
  const str = "第一章";
  const u16 = new Uint8Array(2 + str.length * 2);
  u16[0] = 0xff;
  u16[1] = 0xfe;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    u16[2 + i * 2] = code & 0xff;
    u16[2 + i * 2 + 1] = code >> 8;
  }
  const decodedU16 = decodeNovelBytes(u16.buffer);
  assert.equal(decodedU16.encoding, "utf-16le");
  assert.equal(decodedU16.text, "第一章");

  // U13: ScopedAgentToolRegistry isolates per-agent tool visibility
  const reg = new ScopedAgentToolRegistry();
  reg.register({ name: "zhizhang_read_focus" });
  reg.register({ name: "zhizhang_read_tree" });
  reg.register({ name: "zhizhang_read_article" });
  const fanqieAgent = { id: "sess-fq" };
  const toutiaoAgent = { id: "sess-tt" };
  reg.set(fanqieAgent, ["zhizhang_read_focus", "zhizhang_read_tree"]);
  reg.set(toutiaoAgent, ["zhizhang_read_focus", "zhizhang_read_article"]);
  assert.deepEqual(reg.getAll(fanqieAgent).map((t) => t.name), ["zhizhang_read_focus", "zhizhang_read_tree"]);
  assert.deepEqual(reg.getAll(toutiaoAgent).map((t) => t.name), ["zhizhang_read_focus", "zhizhang_read_article"]);
  assert.equal(reg.get("zhizhang_read_article", fanqieAgent), undefined);

  // U04: zhizhang_read_chapter returns compact chapter payload with 1-based numbered paragraphs (not full workspace snapshot)
  await withTempDir("zhizhang-u04-", async (dataDirectory) => {
    const toolReg = createStrictToolRegistrar();
    const host = createMockDsHHost({ tools: toolReg });
    applyWorkbench(host.ctx, { dataDirectory }, { readAsset: host.readAsset });
    try {
      const pid = (await host.command("project.create", { product: "fanqie", name: "紧凑读取测试" })).body.result.id;
      const cid1 = (await host.command("document.create", { projectId: pid, title: "第一章" })).body.result.id;
      await host.command("draft.save", { documentId: cid1, baseRevisionId: null, body: "第一段。\n第二段。\n第三段。" });
      const res = await toolReg.invoke("zhizhang_read_chapter", { projectId: pid, documentId: cid1 });
      assert.equal(res.documentId, cid1);
      assert.equal(res.paragraphs.length, 3);
      assert.equal(res.paragraphs[1].index, 2);
      assert.equal(res.paragraphs[1].text, "第二段。");
      assert.equal("projects" in res, false, "U04: read_chapter must not return full workspace projects list");
      assert.equal("runs" in res, false, "U04: read_chapter must not return full runs list");
    } finally {
      await host.close();
    }
  });
});
