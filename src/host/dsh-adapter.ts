import type { LlmTransport } from "./writing.ts";

// Host interfaces used by the workbench, aligned with DSH 0.3.0-rc.5 / 0.4.0-rc.1
// (with legacy register(tool, { when }) fallback retained for transitional hosts).
export interface HostAgent {
  readonly id: string;
}

export type Disposer = () => void | Promise<void>;

/** Exact route on the DsH owner channel. */
export interface HostRouteRegistration {
  readonly path: string;
  readonly methods: readonly ("GET" | "POST")[];
  readonly requestBody: "buffered" | "streaming";
  readonly fetch: (request: Request) => Promise<Response>;
}

export interface HostRouteRegistrar {
  register(route: HostRouteRegistration): Disposer;
}

/** `ctx.connection` is the router facade; only `fetch.register` is used. */
export interface HostConnection {
  readonly fetch: HostRouteRegistrar;
}

export interface HostLogger {
  error(message: string, details?: Record<string, unknown>): void;
  warn?(message: string, details?: Record<string, unknown>): void;
  info?(message: string, details?: Record<string, unknown>): void;
}

/** Upstream DSH 0.3/0.4 ToolRegistry shape passed to `ctx.tools.include(registry)`. */
export interface HostToolRegistry<TTool = unknown> {
  register(tool: TTool): Disposer;
  include?(registry: HostToolRegistry<TTool>): Disposer;
  get(name: string, scope?: unknown): TTool | undefined;
  getAll(scope?: unknown): readonly TTool[];
}

/**
 * `ctx.tools` in DSH 0.3.0-rc.5 / 0.4.0-rc.1 exposes `include(registry)` for
 * per-agent tool scoping (`AgentToolRegistry`), while older hosts used
 * `register(tool, { when })`. Both are supported.
 */
export interface HostToolRegistrar<TTool = unknown> {
  include?(registry: HostToolRegistry<TTool>): Disposer;
  register?(tool: TTool, options?: { when: (context: { agent: HostAgent }) => boolean }): Disposer;
}

export interface HostAgentsService {
  list(): readonly HostAgent[];
}

export interface HostSystemPromptContext {
  readonly session?: { readonly id?: string };
  readonly scope?: unknown;
  readonly agent?: HostAgent;
  readonly signal?: AbortSignal;
}

export interface HostSystemPromptSection {
  readonly name: string;
  readonly order: number;
  readonly interpolate?: boolean;
  readonly text: (context: HostSystemPromptContext) => string;
}

export interface HostSystemPromptRegistrar {
  section(section: HostSystemPromptSection): Disposer;
}

/**
 * Cordis-style plugin context. `get`/`inject`/`on` are optional on purpose so
 * older hosts and minimal test harnesses continue to work seamlessly.
 */
export interface DsHPluginContext {
  readonly connection: HostConnection;
  readonly llm: LlmTransport;
  readonly logger: HostLogger;
  readonly tools?: HostToolRegistrar;
  readonly agents?: HostAgentsService;
  readonly systemPrompt?: HostSystemPromptRegistrar;
  get?<T = unknown>(name: string): T | undefined;
  inject?(deps: readonly string[], callback: (sub: DsHPluginContext) => void): Disposer | void;
  on?(event: string, listener: (...args: unknown[]) => void, options?: { readonly prepend?: boolean }): Disposer;
  effect(setup: () => Disposer, name: string): void;
}

export type HostServiceName = "connection" | "llm" | "tools" | "agents" | "systemPrompt";

export interface HostServiceContract {
  readonly name: HostServiceName;
  readonly required: boolean;
  readonly purpose: string;
  readonly source: string;
}

/**
 * One row per host service, mirrored in `docs/02-architecture.md`.
 * Required services go into `inject`; optional ones are resolved lazily through
 * `ctx.get(name)` and mounted in their own `ctx.inject([...])` sub-scope.
 */
export const HOST_SERVICE_CONTRACTS: readonly HostServiceContract[] = [
  {
    name: "connection",
    required: true,
    purpose: "注册 /api/zhizhang/* HTTP 路由",
    source: "DSH 0.3.0-rc.5 / 0.4.0-rc.1 · 已核对源码 · ctx.connection.fetch.register",
  },
  {
    name: "llm",
    required: true,
    purpose: "生成候选稿、提案与微改写所需的流式模型调用",
    source: "DSH 0.3.0-rc.5 / 0.4.0-rc.1 · 已核对源码 · ctx.llm.prepareCall",
  },
  {
    name: "tools",
    required: false,
    purpose: "按产品线动态向已绑定会话暴露 DsH 共创与渐进披露对话工具",
    source: "DSH 0.3.0-rc.5 / 0.4.0-rc.1 · 已核对源码 · ctx.tools.include(AgentToolRegistry)",
  },
  {
    name: "agents",
    required: false,
    purpose: "读取当前已恢复会话并在 agent/created 时同步会话级工具集",
    source: "DSH 0.3.0-rc.5 / 0.4.0-rc.1 · 已核对源码 · ctx.agents.list",
  },
  {
    name: "systemPrompt",
    required: false,
    purpose: "注入轻量级渐进披露协同系统提示（当前作品/章节焦点、协作模式、已挂载技法目录）",
    source: "DSH 0.3.0-rc.5 / 0.4.0-rc.1 · 已核对源码 · ctx.systemPrompt.section",
  },
];

/** Declared in the plugin module as Cordis `inject`; must list required services only. */
export const HOST_REQUIRED_SERVICES = ["connection", "llm"] as const;

export function describeError(error: unknown): string {
  if (error instanceof Error) return error.name || "Error";
  return typeof error === "string" ? error : "UnknownError";
}

/**
 * Resolves a service the Cordis way: `ctx.get(name)` first, then the legacy
 * property. A host that implements neither simply yields `undefined`, which
 * callers treat as "optional service unavailable".
 */
export function getHostService<T>(ctx: DsHPluginContext, name: HostServiceName): T | undefined {
  if (typeof ctx.get === "function") {
    const resolved = ctx.get<T>(name);
    if (resolved !== undefined) return resolved;
  }
  const legacy = (ctx as unknown as Record<string, unknown>)[name];
  return legacy === undefined ? undefined : (legacy as T);
}

export function registerHostRoute(ctx: DsHPluginContext, route: HostRouteRegistration): Disposer {
  return ctx.connection.fetch.register(route);
}

function combineDisposers(disposers: readonly Disposer[]): Disposer {
  return async () => {
    for (const dispose of [...disposers].reverse()) {
      try {
        await dispose();
      } catch {
        // A failed sub-disposer must never abort the remaining teardown.
      }
    }
  };
}

/**
 * Mounts optional-service registrations without ever breaking plugin startup:
 * failures are reported through `onError` and the workbench routes stay alive.
 *
 * With `ctx.inject` present the registration lives in its own sub-scope, so it
 * follows the service across hot reload (Cordis semantics). Otherwise it runs
 * inline and returns the disposers for the caller's parent effect.
 */
export function runInServiceScope(
  ctx: DsHPluginContext,
  deps: readonly HostServiceName[],
  effectName: string,
  setup: (scoped: DsHPluginContext) => Disposer[],
  onError?: (error: unknown) => void,
): Disposer[] {
  const guarded = (scoped: DsHPluginContext): Disposer[] => {
    try {
      return setup(scoped);
    } catch (error) {
      onError?.(error);
      return [];
    }
  };

  if (typeof ctx.inject === "function") {
    try {
      const disposeScope = ctx.inject([...deps], (sub) => {
        sub.effect(() => combineDisposers(guarded(sub)), effectName);
      });
      // Cordis returns a scope disposer; without collecting it the parent
      // effect never tears down the sub-scope on hot reload, leaving tools
      // registered against a dead service.
      return typeof disposeScope === "function" ? [disposeScope] : [];
    } catch (error) {
      onError?.(error);
      return [];
    }
  }

  return guarded(ctx);
}
