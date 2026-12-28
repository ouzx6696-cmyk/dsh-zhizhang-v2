import {
  defineParameters,
  openOutputSchema,
  registerHostToolRegistry,
  registerHostTools,
  type AgentToolSpec,
  type HostToolDefinition,
  type ScopedAgentToolRegistry,
} from "./dsh-tools-adapter.ts";
import type {
  Disposer,
  DsHPluginContext,
  HostAgent,
  HostAgentsService,
  HostToolRegistrar,
} from "./dsh-adapter.ts";
import type { AuthorWorkspace } from "./workspace.ts";

/** Upstream-shaped tool definition; kept as an alias so existing imports stay valid. */
export type ZhizhangAgentToolDefinition = HostToolDefinition;

export interface MountedZhizhangTools {
  readonly disposers: Disposer[];
  readonly toolCount: number;
  readonly registry?: ScopedAgentToolRegistry<HostToolDefinition>;
  readonly syncAgent: (agent: HostAgent) => void;
  readonly syncSession: (sessionId: string) => void;
}

/**
 * Product-agnostic Host bridge: collects declarative Agent tools from all
 * registered product-line modules and maps them onto the upstream DSH
 * ToolRuntime shape via `dsh-tools-adapter.ts`.
 *
 * Zero product-line rules or tool names are hardcoded in the Host layer.
 */
export function createZhizhangAgentTools(workspace: AuthorWorkspace): readonly AgentToolSpec[] {
  return workspace.agentTools().map((spec) => ({
    name: spec.name,
    description: spec.description,
    readOnly: spec.readOnly,
    ...(spec.proposalOnly ? { proposalOnly: true } : {}),
    ...(spec.product ? { product: spec.product } : {}),
    parameters: defineParameters(spec.properties, spec.required),
    outputSchema: spec.outputType === "array"
      ? { type: "array", description: spec.outputDescription }
      : spec.outputType === "object-or-array"
        ? { oneOf: [{ type: "object" }, { type: "array" }], description: spec.outputDescription }
        : openOutputSchema(spec.outputDescription),
    execute(args, exec) {
      const sessionId = exec.agent?.id;
      if (!sessionId) return spec.execute(args);
      workspace.assertAgentTarget(sessionId, args);
      const scoped = workspace.agentTools(sessionId).find((item) => item.name === spec.name)!;
      return scoped.execute({ ...args, ...(exec.callId ? { key: exec.callId } : {}) });
    },
  }));
}

function isToolAllowedForFocus(
  focus: { readonly projectId: string | null; readonly product: string | null },
  spec: Pick<AgentToolSpec, "product">,
): boolean {
  if (!focus.projectId || !focus.product) return false;
  return !spec.product || spec.product === "core" || spec.product === focus.product;
}

function allowedToolNamesForSession(
  workspace: AuthorWorkspace,
  specs: readonly AgentToolSpec[],
  sessionId: string,
): string[] {
  const focus = workspace.getSessionFocus(sessionId);
  if (!focus.projectId || !focus.product) return [];
  return specs.filter((spec) => isToolAllowedForFocus(focus, spec)).map((spec) => spec.name);
}

function extractAgentFromEvent(args: readonly unknown[]): HostAgent | undefined {
  for (const arg of args) {
    if (!arg || typeof arg !== "object") continue;
    const rec = arg as { id?: unknown; agent?: { id?: unknown }; session?: { id?: unknown } };
    if (typeof rec.id === "string" && rec.id) return rec as HostAgent;
    if (rec.agent && typeof rec.agent.id === "string" && rec.agent.id) return rec.agent as HostAgent;
    if (rec.session && typeof rec.session.id === "string" && rec.session.id) return { id: rec.session.id };
  }
  return undefined;
}

/**
 * Mounts all workbench tools using DSH 0.3/0.4 `include(registry)` when
 * available, syncing per-agent allowed tool names by bound product line on
 * startup, `agent/created`, `agent-preset/selected`, and `focus.set`.
 * Falls back cleanly to legacy `register(tool, { when })` on older hosts.
 */
export function mountZhizhangTools(
  registrar: HostToolRegistrar<ZhizhangAgentToolDefinition> | undefined,
  workspace: AuthorWorkspace,
  enabled = true,
  agentsService?: HostAgentsService,
  ctx?: Pick<DsHPluginContext, "on">,
): MountedZhizhangTools {
  if (!registrar || !enabled) {
    return { disposers: [], toolCount: 0, syncAgent: () => {}, syncSession: () => {} };
  }
  const specs = createZhizhangAgentTools(workspace);

  if (typeof registrar.include === "function") {
    const { registry, disposer } = registerHostToolRegistry(registrar, specs);
    const disposers: Disposer[] = [disposer];

    const syncAgent = (agent: HostAgent): void => {
      if (!agent?.id) return;
      registry.set(agent, allowedToolNamesForSession(workspace, specs, agent.id));
    };

    const syncSession = (sessionId: string): void => {
      if (!sessionId) return;
      const names = allowedToolNamesForSession(workspace, specs, sessionId);
      const matched = agentsService?.list?.().find((agent) => agent.id === sessionId);
      if (matched) {
        registry.set(matched, names);
      } else {
        registry.setById(sessionId, names);
      }
    };

    for (const agent of agentsService?.list?.() ?? []) {
      syncAgent(agent);
    }

    if (typeof ctx?.on === "function") {
      for (const eventName of ["agent/created", "agent-preset/selected"] as const) {
        const unsub = ctx.on(eventName, (...args: unknown[]) => {
          const agent = extractAgentFromEvent(args);
          if (agent) syncAgent(agent);
        });
        if (typeof unsub === "function") disposers.push(unsub);
      }
    }

    return {
      disposers,
      toolCount: specs.length,
      registry,
      syncAgent,
      syncSession,
    };
  }

  const disposers = registerHostTools(registrar, specs, {
    when: ({ agent }, spec) => isToolAllowedForFocus(workspace.getSessionFocus(agent.id), spec),
  });
  return {
    disposers,
    toolCount: specs.length,
    syncAgent: () => {},
    syncSession: () => {},
  };
}

/**
 * Registers all-or-nothing: a partial tool surface is worse than none, because
 * the model would silently lose declared capabilities.
 */
export function registerZhizhangTools(
  registrar: HostToolRegistrar<ZhizhangAgentToolDefinition> | undefined,
  workspace: AuthorWorkspace,
  enabled = true,
  agentsService?: HostAgentsService,
  ctx?: Pick<DsHPluginContext, "on">,
): Disposer[] {
  return mountZhizhangTools(registrar, workspace, enabled, agentsService, ctx).disposers;
}
