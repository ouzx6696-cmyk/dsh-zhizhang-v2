interface DsHReact {
  useRef<T>(initial: T): { current: T };
  useEffect(effect: () => (() => void) | void, deps: readonly unknown[]): void;
  createElement(
    tag: string | ((props?: Record<string, unknown>) => unknown),
    props: Record<string, unknown> | null,
    ...children: unknown[]
  ): unknown;
}

interface DsHSlotContext {
  slots: {
    inject(slot: string, factory: () => unknown): void;
    register(descriptor: Record<string, unknown>, component: (props: FrameProps & { size?: number }) => unknown): unknown;
  };
}

interface DsHThemeState {
  readonly active?: { readonly colorScheme?: "light" | "dark" | string };
}

interface DsHPluginRowLike {
  readonly id?: string;
  readonly name?: string;
  readonly plugin?: string;
  readonly packageName?: string;
}

export interface DsHPluginSubject {
  readonly kind?: string;
  readonly id?: string;
  readonly name?: string;
  readonly packageName?: string;
  readonly row?: DsHPluginRowLike;
  readonly pkg?: {
    readonly id?: string;
    readonly name?: string;
    readonly packageName?: string;
    readonly rows?: readonly DsHPluginRowLike[];
  };
}

interface FrameProps {
  readonly apiBase?: string;
  readonly sessionId?: string;
  readonly subject?: string | DsHPluginSubject;
  readonly useTheme?: <T>(selector: (state: DsHThemeState) => T) => T;
  readonly inputActions?: {
    captureInsertion(): unknown;
    insertText(text: string, span: unknown): boolean;
  };
}

interface DsHModuleLoader {
  load(definition: {
    id: string;
    factory(require: (name: string) => unknown): {
      inject: readonly string[];
      apply(ctx: DsHSlotContext): void;
    };
  }): void;
}

interface DsHHostWindow extends Window {
  __ModuleLoader__?: DsHModuleLoader;
  __DSH_API_BASE__?: string;
  __DSH_CLIENT__?: { readonly apiBase?: string };
  __DSH_CONFIG__?: { readonly apiBase?: string };
}

export type WorkbenchSlotView = "main" | "conversation" | "settings";

export const CLIENT_SLOT_INJECT = ["slots", "theme"] as const;
export const WORKBENCH_IFRAME_SANDBOX =
  "allow-scripts allow-same-origin allow-forms allow-modals allow-downloads";
export const WORKBENCH_IFRAME_REFERRER_POLICY = "same-origin";
export const WORKBENCH_IFRAME_ALLOW = "clipboard-write";

const HOST_THEME_TOKENS = [
  "--dsw-alias-bg-base",
  "--dsw-alias-bg-layer-1",
  "--dsw-alias-label-primary",
  "--dsw-alias-label-secondary",
  "--dsw-alias-border-l1",
  "--dsw-font-family",
  "--dsh-content-font-size",
] as const;

function readHostThemePayload(colorScheme?: string): {
  readonly type: "zhizhang:host-theme";
  readonly colorScheme: "light" | "dark";
  readonly tokens: Record<string, string>;
} {
  let scheme: "light" | "dark" = colorScheme === "dark" ? "dark" : "light";
  const tokens: Record<string, string> = {};
  if (typeof document !== "undefined" && document.body) {
    if (!colorScheme && document.body.hasAttribute("data-ds-dark-theme")) {
      scheme = "dark";
    }
    if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
      const style = window.getComputedStyle(document.body);
      for (const token of HOST_THEME_TOKENS) {
        const value = style.getPropertyValue(token).trim();
        if (value) tokens[token] = value;
      }
    }
  }
  return { type: "zhizhang:host-theme", colorScheme: scheme, tokens };
}

/**
 * Evaluates the DSH 0.4.0 `plugins.bundle.settings` `subject` (`{ kind: 'bundle', pkg: { name, rows } }`
 * or `{ kind: 'row', pkg, row }`) and returns `false` for unrelated bundles so Zhizhang never leaks into
 * other plugins' settings pages.
 */
export function matchesZhizhangSubject(subject: FrameProps["subject"]): boolean {
  if (subject === undefined || subject === null) return true;
  if (typeof subject === "string") {
    return subject.toLowerCase().includes("zhizhang");
  }
  if (typeof subject !== "object") return false;
  const candidates: Array<unknown> = [
    subject.id,
    subject.name,
    subject.packageName,
    subject.pkg?.id,
    subject.pkg?.name,
    subject.pkg?.packageName,
    subject.row?.id,
    subject.row?.name,
    subject.row?.plugin,
    subject.row?.packageName,
  ];
  if (Array.isArray(subject.pkg?.rows)) {
    for (const row of subject.pkg.rows) {
      if (!row || typeof row !== "object") continue;
      candidates.push(row.id, row.name, row.plugin, row.packageName);
    }
  }
  return candidates.some((value) => typeof value === "string" && value.toLowerCase().includes("zhizhang"));
}

function ensureTrailingSlash(url: URL): URL {
  if (!url.pathname.endsWith("/")) {
    url.pathname = `${url.pathname}/`;
  }
  return url;
}

function readHostApiBase(explicitBase?: string): string | null {
  const candidates: Array<unknown> = [explicitBase];
  if (typeof window !== "undefined") {
    const hostWindow = window as DsHHostWindow;
    candidates.push(
      hostWindow.__DSH_CLIENT__?.apiBase,
      hostWindow.__DSH_API_BASE__,
      hostWindow.__DSH_CONFIG__?.apiBase,
    );
  }
  if (typeof document !== "undefined" && typeof document.querySelector === "function") {
    const meta = document.querySelector('meta[name="dsh-api-base"]');
    candidates.push(meta?.getAttribute?.("content"));
  }
  for (const raw of candidates) {
    if (typeof raw === "string" && raw.trim().length > 0) {
      return raw.trim();
    }
  }
  return null;
}

/**
 * Resolves the workbench iframe URL from DsH host metadata or `/api/zhizhang/workbench`
 * without breaking subpath deployments or falling prey to nested route `document.baseURI`
 * paths (DSH-17 / FE-23).
 */
export function resolveWorkbenchUrl(options?: {
  readonly view?: WorkbenchSlotView;
  readonly apiBase?: string;
}): URL {
  const hostBase = readHostApiBase(options?.apiBase);
  const originFallback =
    typeof location !== "undefined" && typeof location.origin === "string" && location.origin && location.origin !== "null"
      ? location.origin
      : typeof document !== "undefined" && typeof document.baseURI === "string" && document.baseURI
        ? document.baseURI
        : "http://localhost/";

  let url: URL;
  if (hostBase) {
    const resolvedBase = new URL(hostBase, originFallback);
    const path = resolvedBase.pathname.replace(/\/$/u, "");
    url = path.endsWith("/api/zhizhang/workbench")
      ? new URL(path, resolvedBase)
      : new URL(path.endsWith("/api") ? "zhizhang/workbench" : "api/zhizhang/workbench", ensureTrailingSlash(resolvedBase));
  } else {
    const hasExplicitBaseTag =
      typeof document !== "undefined" &&
      typeof document.querySelector === "function" &&
      Boolean(document.querySelector("base[href]"));
    const hasLocationOrigin =
      typeof location !== "undefined" &&
      typeof location.origin === "string" &&
      location.origin.length > 0 &&
      location.origin !== "null";

    if (hasExplicitBaseTag && typeof document.baseURI === "string" && document.baseURI) {
      url = new URL("api/zhizhang/workbench", document.baseURI);
    } else if (hasLocationOrigin) {
      url = new URL("/api/zhizhang/workbench", location.origin);
    } else if (typeof document !== "undefined" && typeof document.baseURI === "string" && document.baseURI) {
      url = new URL("api/zhizhang/workbench", document.baseURI);
    } else {
      url = new URL("/api/zhizhang/workbench", "http://localhost/");
    }
  }

  if (options?.view === "conversation" || options?.view === "settings") {
    url.searchParams.set("view", options.view);
  }
  return url;
}

export function createWorkbenchFrameProps(options?: {
  readonly view?: WorkbenchSlotView;
  readonly apiBase?: string;
  readonly sessionId?: string;
}): Record<string, unknown> {
  const view: WorkbenchSlotView =
    options?.view === "conversation" || options?.view === "settings" ? options.view : "main";
  const source = resolveWorkbenchUrl({ view, apiBase: options?.apiBase });
  if (view === "conversation" && options?.sessionId) source.searchParams.set("sessionId", options.sessionId);
  const title =
    view === "conversation"
      ? "织章工作台（会话预览）"
      : view === "settings"
        ? "织章工作台（插件设置）"
        : "织章工作台";
  return {
    title,
    src: source.href,
    sandbox: WORKBENCH_IFRAME_SANDBOX,
    referrerPolicy: WORKBENCH_IFRAME_REFERRER_POLICY,
    allow: WORKBENCH_IFRAME_ALLOW,
    "data-zhizhang-view": view,
    style: {
      width: "100%",
      height: "100%",
      minHeight: "68vh",
      border: 0,
      display: "block",
      ...(view === "conversation" ? { isolation: "isolate" } : {}),
    },
  };
}

/**
 * Registers all DsH Web UI client slots (`main`, `sidebar.panellist`,
 * `conversation.view`, and `plugins.bundle.settings`).
 */
export function registerWorkbenchSlots(ctx: DsHSlotContext, React: DsHReact): void {
  function useThemeBridge(
    frame: { current: HTMLIFrameElement | null },
    origin: string,
    useTheme?: FrameProps["useTheme"],
  ): () => void {
    const colorScheme = useTheme ? useTheme((s) => s?.active?.colorScheme) : undefined;
    const pushTheme = () => {
      try {
        frame.current?.contentWindow?.postMessage(readHostThemePayload(colorScheme), origin);
      } catch {
        // Ignore cross-origin or detached iframe errors during teardown.
      }
    };
    React.useEffect(() => {
      pushTheme();
    }, [origin, colorScheme]);
    return pushTheme;
  }

  function PanelIcon({ size }: { size?: number }) {
    return React.createElement(
      "span",
      { "aria-hidden": true, style: { fontSize: size, lineHeight: 1 } },
      "织",
    );
  }

  function MainWorkbench(props?: FrameProps) {
    const frame = React.useRef<HTMLIFrameElement | null>(null);
    const frameProps = createWorkbenchFrameProps({ view: "main", apiBase: props?.apiBase });
    const origin = new URL(String(frameProps.src)).origin;
    const pushTheme = useThemeBridge(frame, origin, props?.useTheme);
    return React.createElement("iframe", { ...frameProps, ref: frame, onLoad: pushTheme });
  }

  function ConversationWorkbench(props: FrameProps) {
    const frame = React.useRef<HTMLIFrameElement | null>(null);
    const frameProps = createWorkbenchFrameProps({
      view: "conversation",
      apiBase: props.apiBase,
      sessionId: props.sessionId,
    });
    const origin = new URL(String(frameProps.src)).origin;
    const pushTheme = useThemeBridge(frame, origin, props.useTheme);
    React.useEffect(() => {
      const receive = (event: MessageEvent) => {
        if (event.origin !== origin || event.source !== frame.current?.contentWindow) return;
        const data = event.data;
        if (data?.type !== "zhizhang:handoff" || typeof data.prompt !== "string"
          || typeof data.requestId !== "string" || !props.sessionId) return;
        const actions = props.inputActions;
        const accepted = actions?.insertText(data.prompt, actions.captureInsertion()) ?? false;
        frame.current?.contentWindow?.postMessage({ type: "zhizhang:handoff-result", requestId: data.requestId, accepted }, origin);
      };
      window.addEventListener("message", receive);
      return () => window.removeEventListener("message", receive);
    }, [origin, props.sessionId, props.inputActions]);
    return React.createElement("iframe", { ...frameProps, key: props.sessionId, ref: frame, onLoad: pushTheme });
  }

  function SettingsWorkbenchFrame(props?: FrameProps) {
    const frame = React.useRef<HTMLIFrameElement | null>(null);
    const frameProps = createWorkbenchFrameProps({ view: "settings", apiBase: props?.apiBase });
    const origin = new URL(String(frameProps.src)).origin;
    const pushTheme = useThemeBridge(frame, origin, props?.useTheme);
    return React.createElement("iframe", { ...frameProps, ref: frame, onLoad: pushTheme });
  }

  function SettingsWorkbench(props?: FrameProps) {
    if (!matchesZhizhangSubject(props?.subject)) return null;
    return React.createElement(SettingsWorkbenchFrame, (props ?? null) as Record<string, unknown> | null);
  }

  ctx.slots.inject("main", () =>
    ctx.slots.register({ name: "main", key: "zhizhang.workbench" }, MainWorkbench),
  );
  ctx.slots.inject("sidebar.panellist", () =>
    ctx.slots.register(
      { name: "sidebar.panellist", id: "zhizhang.workbench", label: "织章", order: 20 },
      PanelIcon,
    ),
  );
  ctx.slots.inject("conversation.view", () =>
    ctx.slots.register(
      { name: "conversation.view", id: "zhizhang.workbench", label: "织章", order: 40 },
      ConversationWorkbench,
    ),
  );
  ctx.slots.inject("plugins.bundle.settings", () =>
    ctx.slots.register(
      { name: "plugins.bundle.settings", id: "zhizhang.workbench", label: "织章", order: 60 },
      SettingsWorkbench,
    ),
  );
}

if (typeof window !== "undefined" && (window as DsHHostWindow).__ModuleLoader__) {
  (window as DsHHostWindow).__ModuleLoader__!.load({
    id: "@zhizhang/dsh-workbench",
    factory(require) {
      const React = require("react") as DsHReact;
      return {
        inject: [...CLIENT_SLOT_INJECT],
        apply(ctx) {
          registerWorkbenchSlots(ctx, React);
        },
      };
    },
  });
}
