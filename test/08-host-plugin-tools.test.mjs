import packageInfo from "../package.json" with { type: "json" };
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { CLIENT_JS_MODULES } from "../src/client/manifest.ts";
import {
  CLIENT_SLOT_INJECT,
  createWorkbenchFrameProps,
  registerWorkbenchSlots,
  resolveWorkbenchUrl,
} from "../src/client/slot.ts";
import {
  defineParameters,
  openOutputSchema,
  ScopedAgentToolRegistry,
  toFlatParameterSpec,
  toHostToolDefinition,
} from "../src/host/dsh-tools-adapter.ts";
import { applyWorkbench, name as pluginName } from "../src/host/plugin.ts";
import {
  assertRejectsContract,
  createMockDsHHost,
  createMockSystemPromptRegistrar,
  createStrictToolRegistrar,
  createV4ToolRegistrar,
  withTempDir,
} from "../support/harness.mjs";

test("applyWorkbench serves Next-Gen HTTP routes, static assets, security headers, systemPrompt, and sanitized /diag", async () => {
  assert.equal(pluginName, "zhizhang-workbench");
  const patchYml = readFileSync(new URL("../src/bundle/cordis.patch.yml", import.meta.url), "utf8");
  assert.match(patchYml, /dshHomePath\('zhizhang-v3'\)/);

  await withTempDir("zhizhang-host-", async (dataDirectory) => {
    const toolReg = createStrictToolRegistrar();
    const promptReg = createMockSystemPromptRegistrar();
    const host = createMockDsHHost({ tools: toolReg, systemPrompt: promptReg, cordis: true });

    applyWorkbench(
      host.ctx,
      { dataDirectory, defaultProvider: "deepseek", defaultModel: "deepseek-chat" },
      { readAsset: host.readAsset },
    );

    try {
      assert.equal(host.routes.has("/api/zhizhang/state"), true);
      assert.equal(host.routes.has("/api/zhizhang/jobs"), true);
      assert.equal(host.routes.has("/api/zhizhang/diag"), true);
      assert.equal(host.routes.has("/api/zhizhang/command"), true);
      assert.equal(host.routes.has("/api/zhizhang/jobs/preview"), true);
      assert.equal(host.routes.has("/api/zhizhang/jobs/start"), true);
      assert.equal(host.routes.has("/api/zhizhang/jobs/cancel"), true);
      assert.equal(host.routes.has("/api/zhizhang/mutate"), false);

      const htmlRes = await host.get("/workbench");
      assert.equal(htmlRes.status, 200);
      assert.match(htmlRes.headers.get("content-security-policy") ?? "", /default-src 'self'/);
      assert.equal(htmlRes.headers.get("x-content-type-options"), "nosniff");
      assert.equal(htmlRes.headers.get("referrer-policy"), "no-referrer");
      assert.equal(htmlRes.headers.get("cache-control"), "no-store");

      for (const mod of CLIENT_JS_MODULES) {
        const res = await host.get(`/${mod}`);
        assert.equal(res.status, 200, `Missing route for ${mod}`);
      }

      const badCt = await host.postRaw("/command", { contentType: "text/plain", body: "{}" });
      assert.equal(badCt.status, 400);
      assert.equal(badCt.headers.get("x-content-type-options"), "nosniff");

      assert.equal(promptReg.sections.length, 1);
      assert.equal(promptReg.sections[0].name, "zhizhang.cocreation");
      const idlePrompt = await promptReg.renderAll();
      assert.equal(idlePrompt, "");

      const diag = await host.getDiag();
      assert.equal(diag.status, 200);
      assert.equal(diag.body.result.version, packageInfo.version);
      assert.equal(diag.body.result.schemaId, "zhizhang/3.0");
      assert.equal(diag.body.result.agentToolsRegistered, true);
      assert.equal(diag.body.result.agentToolCount, 27);
      assert.equal(diag.body.result.systemPromptRegistered, true);
      assert.equal(diag.body.result.systemPromptError, null);
      assert.equal(JSON.stringify(diag.body).includes(dataDirectory), false);

      const settings = await (await host.get("/settings")).json();
      assert.deepEqual(settings.result, { provider: "deepseek", model: "deepseek-chat", agentToolsEnabled: true });
    } finally {
      await host.close();
    }
    assert.equal(host.routes.size, 0);
    assert.equal(promptReg.sections.length, 0);
  });
});

test("declarative Agent tools register 27 strict sorted tools (3 core + 22 Fanqie + 2 Toutiao) with host:'independent' and degrade gracefully without systemPrompt", async () => {
  await withTempDir("zhizhang-tools-", async (dataDirectory) => {
    const toolReg = createStrictToolRegistrar();
    const host = createMockDsHHost({ tools: toolReg });
    applyWorkbench(host.ctx, { dataDirectory }, { readAsset: host.readAsset });

    try {
      const diag = await host.getDiag();
      assert.equal(diag.body.result.systemPromptRegistered, false);
      assert.equal(diag.body.result.agentToolCount, 27);

      const registeredOrder = toolReg.tools.map((t) => t.name);
      const sortedNames = [...registeredOrder].sort();
      assert.deepEqual(registeredOrder, sortedNames, "DsH Agent tools must register in deterministic sorted order for KV-cache stability");
      assert.deepEqual(registeredOrder, [
        "zhizhang_blueprint_check",
        "zhizhang_capacity",
        "zhizhang_check_conflicts",
        "zhizhang_check_hygiene",
        "zhizhang_create_structure",
        "zhizhang_diagnose_chapter",
        "zhizhang_ingest_preview",
        "zhizhang_list_skills",
        "zhizhang_load_skill",
        "zhizhang_mount_skill",
        "zhizhang_patch_paragraphs",
        "zhizhang_plan_chapter",
        "zhizhang_plan_toutiao_article",
        "zhizhang_propose_flavor",
        "zhizhang_propose_foreshadow",
        "zhizhang_propose_material_bundle",
        "zhizhang_propose_setting",
        "zhizhang_propose_technique",
        "zhizhang_read_article",
        "zhizhang_read_chapter",
        "zhizhang_read_context",
        "zhizhang_read_controls",
        "zhizhang_read_focus",
        "zhizhang_read_known_facts",
        "zhizhang_read_tree",
        "zhizhang_search_workspace",
        "zhizhang_submit_draft",
      ]);

      // Upstream wire objects must never leak non-standard proposalOnly keys, must declare host:'independent' and isConcurrencySafe, and must keep sorted property keys
      for (const tool of toolReg.tools) {
        assert.equal("proposalOnly" in tool, false, `Tool ${tool.name} leaked non-standard proposalOnly key`);
        assert.equal(tool.host, "independent", `Tool ${tool.name} must declare host: "independent" for DSH 0.3/0.4`);
        assert.equal(tool.isConcurrencySafe, tool.readOnly, `Tool ${tool.name} isConcurrencySafe must match readOnly`);
        const propKeys = Object.keys(tool.parameters.properties);
        assert.deepEqual(propKeys, [...propKeys].sort(), `Tool ${tool.name} properties must be canonically sorted`);
      }

      const writeTools = toolReg.tools.filter((t) => !t.readOnly).map((t) => t.name).sort();
      assert.deepEqual(writeTools, [
        "zhizhang_create_structure",
        "zhizhang_mount_skill",
        "zhizhang_patch_paragraphs",
        "zhizhang_plan_chapter",
        "zhizhang_plan_toutiao_article",
        "zhizhang_propose_flavor",
        "zhizhang_propose_foreshadow",
        "zhizhang_propose_material_bundle",
        "zhizhang_propose_setting",
        "zhizhang_propose_technique",
        "zhizhang_submit_draft",
      ]);

      const fanqieProj = (await host.command("project.create", { product: "fanqie", name: "测试书" })).body.result.id;
      const chId = (await host.command("document.create", { projectId: fanqieProj, title: "第一章" })).body.result.id;
      await host.command("draft.save", { documentId: chId, baseRevisionId: null, body: "作者原文在审慎模式下不可被工具直写。" });

      const treeOut = await toolReg.invoke("zhizhang_read_tree", { projectId: fanqieProj });
      assert.equal(treeOut.chapters.length, 1);

      const propOut = await toolReg.invoke("zhizhang_propose_setting", {
        projectId: fanqieProj,
        documentId: chId,
        factId: "agent-fact",
        note: "来自对话助手的待审设定",
        source: "Agent 提案",
      });
      assert.ok(propOut.id);

      // Author draft unchanged and proposed setting remains pending (unconfirmed)
      const st = (await host.getState({ projectId: fanqieProj, documentId: chId })).body.result;
      assert.equal(st.active.body, "作者原文在审慎模式下不可被工具直写。");
      assert.equal(st.settings[0].decision, "pending");

      // Toutiao read tool
      const ttProj = (await host.command("project.create", { product: "toutiao", name: "头条号" })).body.result.id;
      const artId = (await host.command("document.create", { projectId: ttProj, title: "时评", mode: "short", line: "资讯线" })).body.result.id;
      const artOut = await toolReg.invoke("zhizhang_read_article", { projectId: ttProj, documentId: artId });
      assert.equal(artOut.active.title, "时评");
    } finally {
      await host.close();
    }
    assert.equal(toolReg.tools.length, 0);
  });
});

test("DSH 0.4.0 AgentToolRegistry include(), exec.agent guard, product scoping, late agents sync, and systemPrompt session/scope resolution", async () => {
  // Unit-check ScopedAgentToolRegistry.include() composition & self-cycle guard
  const parentReg = new ScopedAgentToolRegistry();
  const childReg = new ScopedAgentToolRegistry();
  assert.throws(() => parentReg.include(parentReg), /INVALID_TOOL_COMPOSITION/);
  const sampleDef = toHostToolDefinition({
    name: "zhizhang_child_probe",
    description: "子注册表探针",
    readOnly: true,
    parameters: defineParameters({}, []),
    outputSchema: openOutputSchema("探针输出"),
    execute: () => ({ ok: true }),
  });
  childReg.register(sampleDef);
  const disposeChild = parentReg.include(childReg);
  assert.equal(parentReg.has("zhizhang_child_probe"), true);
  assert.equal(parentReg.get("zhizhang_child_probe")?.name, "zhizhang_child_probe");
  disposeChild();
  assert.equal(parentReg.has("zhizhang_child_probe"), false);

  await withTempDir("zhizhang-dsh04-", async (dataDirectory) => {
    const toolReg = createV4ToolRegistrar();
    const promptReg = createMockSystemPromptRegistrar();
    // Mount WITHOUT `agents` initially to verify Cordis late-binding resilience
    const host = createMockDsHHost({ tools: toolReg, systemPrompt: promptReg, cordis: true });

    applyWorkbench(
      host.ctx,
      { dataDirectory, defaultProvider: "deepseek", defaultModel: "deepseek-chat" },
      { readAsset: host.readAsset },
    );

    try {
      assert.equal(toolReg.included.length, 1);

      // Unscoped execution in DSH 0.4 include() mode MUST reject when exec.agent is missing
      const unscopedTool = toolReg.get("zhizhang_read_focus", undefined);
      assert.ok(unscopedTool, "unscoped lookup should return definition per DSH 0.4 ToolRegistry contract");
      assert.equal(unscopedTool.isConcurrencySafe, true);
      await assertRejectsContract(
        () => unscopedTool.execute({}, {}),
        "gate.denied",
        { action: "zhizhang_read_focus", reason: "agent-context-required" },
      );

      // Prepare Fanqie and Toutiao projects
      const fqProj = (await host.command("project.create", { product: "fanqie", name: "雪中试剑" })).body.result.id;
      const fqDoc = (await host.command("document.create", { projectId: fqProj, title: "第一章 落雪" })).body.result.id;
      const ttProj = (await host.command("project.create", { product: "toutiao", name: "深度观察" })).body.result.id;
      const ttDoc = (await host.command("document.create", { projectId: ttProj, title: "科技评论", mode: "short", line: "资讯线" })).body.result.id;

      // Bind restored session BEFORE `agents` service finishes loading in Cordis
      const agentRestored = { id: "sess-restored-fq" };
      const agentNew = { id: "sess-new-tt" };
      const liveAgents = [agentRestored];
      await host.command("focus.set", { sessionId: agentRestored.id, projectId: fqProj, documentId: fqDoc });

      // Late-mount Cordis `agents` service -> restored Fanqie session must sync immediately
      host.registerLateService("agents", { list: () => [...liveAgents] });
      const fqTools = toolReg.getAll(agentRestored).map((t) => t.name);
      assert.equal(fqTools.length, 25, "Fanqie session should expose 3 core + 22 Fanqie tools");
      assert.equal(fqTools.includes("zhizhang_read_tree"), true);
      assert.equal(fqTools.includes("zhizhang_read_article"), false, "Fanqie session must NOT expose Toutiao tools");
      assert.equal(fqTools.includes("zhizhang_plan_toutiao_article"), false);

      // New unbound agent created via `agent/created` starts with 0 tools
      liveAgents.push(agentNew);
      host.emit("agent/created", { agent: agentNew });
      assert.equal(toolReg.getAll(agentNew).length, 0);

      // Binding new agent to Toutiao via /command focus.set exposes ONLY Core + Toutiao (5 tools)
      await host.command("focus.set", { sessionId: agentNew.id, projectId: ttProj, documentId: ttDoc });
      const ttTools = toolReg.getAll(agentNew).map((t) => t.name).sort();
      assert.deepEqual(ttTools, [
        "zhizhang_patch_paragraphs",
        "zhizhang_plan_toutiao_article",
        "zhizhang_read_article",
        "zhizhang_read_focus",
        "zhizhang_submit_draft",
      ]);

      // Executing a scoped Toutiao tool with exec.agent succeeds
      const artOut = await toolReg.invoke(
        "zhizhang_read_article",
        { projectId: ttProj, documentId: ttDoc },
        { agent: agentNew },
      );
      assert.equal(artOut.active.title, "科技评论");

      // `agent-preset/selected` with bare string sessionId or { agent } preserves visibility
      host.emit("agent-preset/selected", agentNew.id);
      assert.equal(toolReg.getAll(agentNew).length, 5);
      host.emit("agent-preset/selected", { agent: agentRestored });
      assert.equal(toolReg.getAll(agentRestored).length, 25);

      // Unbinding clears visible tools back to 0
      await host.command("focus.set", { sessionId: agentNew.id, projectId: null, documentId: null });
      assert.equal(toolReg.getAll(agentNew).length, 0);

      // systemPrompt resolves both DSH 0.3/0.4 `ctx.session.id` and `ctx.scope.id`
      const promptViaSession = promptReg.renderAll({ session: { id: agentRestored.id } });
      const promptViaScope = promptReg.renderAll({ scope: { id: agentRestored.id } });
      assert.match(promptViaSession, /雪中试剑/);
      assert.match(promptViaScope, /雪中试剑/);
      assert.equal(promptReg.renderAll({ session: { id: agentNew.id } }), "");
    } finally {
      await host.close();
    }
    assert.equal(toolReg.included.length, 0);
  });
});

test("dsh-tools-adapter, DSH 0.4 manifest/locale details, and client slot plugins.bundle.settings React 19 safety", () => {
  const schema = defineParameters(
    {
      projectId: { type: "string", description: "项目 ID" },
      limit: { type: "integer", minimum: 1, maximum: 50 },
    },
    ["projectId"],
  );
  const flat = toFlatParameterSpec(schema);
  assert.deepEqual(flat, {
    projectId: { type: "string", description: "项目 ID", required: true },
    limit: { type: "integer", minimum: 1, maximum: 50 },
  });

  const flatTool = toHostToolDefinition(
    {
      name: "zhizhang_sample_tool",
      description: "测试平铺参数工具",
      readOnly: true,
      proposalOnly: true,
      parameters: schema,
      outputSchema: openOutputSchema("测试返回"),
      execute: () => ({ ok: true }),
    },
    { parameterFormat: "dsh-flat" },
  );
  assert.equal("proposalOnly" in flatTool, false);
  assert.equal(flatTool.host, "independent");
  assert.equal(flatTool.isConcurrencySafe, true);
  assert.equal(flatTool.parameters.projectId.required, true);

  // Manifest & locale detail contracts for DSH 0.4.0
  assert.deepEqual([...CLIENT_SLOT_INJECT], ["slots", "theme"]);
  assert.equal(packageInfo.engines.node, "^24.22.3 || >=26.13.1");
  assert.equal(packageInfo.devDependencies["@deepseek-ai/schemastery"], "3.21.0");
  assert.ok(packageInfo.dsh.client.inject.includes("@deepseek-ai/dsh-client-ui-plugin-manager"));
  assert.ok(packageInfo.dsh.client.inject.includes("@deepseek-ai/dsh-client-ui-theme"));
  for (const loc of ["zh", "en"]) {
    const localeJson = JSON.parse(readFileSync(new URL(`../src/bundle/locale/${loc}.json`, import.meta.url), "utf8"));
    assert.ok(localeJson.meta?.detail, `locale/${loc}.json must declare meta.detail`);
    assert.equal(existsSync(new URL(`../${localeJson.meta.detail}`, import.meta.url)), true);
  }
  assert.equal(existsSync(new URL("../docs/detail-preview.svg", import.meta.url)), true);

  // Client slot registration covers main, sidebar.panellist, conversation.view, and plugins.bundle.settings
  const registered = [];
  let hookCalls = 0;
  const fakeReact = {
    useRef: (value) => {
      hookCalls += 1;
      return { current: value };
    },
    useEffect: () => {
      hookCalls += 1;
    },
    createElement(tag, props, ...children) {
      return { tag, props, children };
    },
  };
  const fakeCtx = {
    slots: {
      inject(_name, factory) {
        factory();
      },
      register(descriptor, component) {
        registered.push({ descriptor, component });
      },
    },
  };
  registerWorkbenchSlots(fakeCtx, fakeReact);
  assert.deepEqual(
    registered.map((item) => item.descriptor.name),
    ["main", "sidebar.panellist", "conversation.view", "plugins.bundle.settings"],
  );

  const settingsSlot = registered.find((item) => item.descriptor.name === "plugins.bundle.settings");

  // Unrelated DSH 0.4 bundle subject must return null WITHOUT calling any React hooks (React 19 Rules of Hooks)
  hookCalls = 0;
  const foreignRender = settingsSlot.component({
    apiBase: "https://dsh.example.com/sub/",
    subject: { kind: "bundle", pkg: { name: "@other/plugin", rows: [{ id: "other-plugin" }] } },
  });
  assert.equal(foreignRender, null);
  assert.equal(hookCalls, 0, "SettingsWorkbench must not call hooks before returning null for unrelated bundles");

  // Matching DSH 0.4 bundle subject delegates to inner SettingsWorkbenchFrame component
  const ownWrapper = settingsSlot.component({
    apiBase: "https://dsh.example.com/sub/",
    subject: { kind: "bundle", pkg: { name: "@zhizhang/dsh-workbench", rows: [{ id: "zhizhang-workbench" }] } },
  });
  assert.equal(typeof ownWrapper.tag, "function");
  const ownIframe = ownWrapper.tag(ownWrapper.props);
  assert.equal(
    ownIframe.props.src,
    "https://dsh.example.com/sub/api/zhizhang/workbench?view=settings",
  );

  // Row subject matching also works
  const rowWrapper = settingsSlot.component({
    apiBase: "https://dsh.example.com/sub/",
    subject: { kind: "row", pkg: { name: "@other/wrapper" }, row: { id: "zhizhang-workbench" } },
  });
  assert.equal(typeof rowWrapper.tag, "function");

  assert.equal(resolveWorkbenchUrl({ view: "settings", apiBase: "https://dsh.example.com" }).searchParams.get("view"), "settings");
  assert.equal(createWorkbenchFrameProps({ view: "settings" })["data-zhizhang-view"], "settings");
  assert.equal(createWorkbenchFrameProps({ view: "conversation" }).style.isolation, "isolate");
});
