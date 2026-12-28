import type { Disposer, HostSystemPromptContext, HostSystemPromptRegistrar } from "./dsh-adapter.ts";
import type { AuthorWorkspace } from "./workspace.ts";

function resolvePromptSessionId(ctx: HostSystemPromptContext | undefined): string | undefined {
  if (!ctx) return undefined;
  if (typeof ctx.session?.id === "string" && ctx.session.id) return ctx.session.id;
  if (ctx.scope && typeof ctx.scope === "object" && "id" in ctx.scope) {
    const scopeId = (ctx.scope as { id?: unknown }).id;
    if (typeof scopeId === "string" && scopeId) return scopeId;
  }
  if (typeof ctx.agent?.id === "string" && ctx.agent.id) return ctx.agent.id;
  return undefined;
}

/** Supply the current writing context only to its bound DsH conversation. */
export function registerZhizhangSystemPrompt(
  registrar: HostSystemPromptRegistrar | undefined,
  workspace: AuthorWorkspace,
  enabled = true,
): Disposer[] {
  if (!registrar || !enabled) return [];
  return [registrar.section({
    name: "zhizhang.cocreation",
    order: 40,
    interpolate: false,
    text: (ctx) => {
      const id = resolvePromptSessionId(ctx);
      return id ? workspace.buildSystemPrompt(undefined, undefined, id).text : "";
    },
  })];
}
