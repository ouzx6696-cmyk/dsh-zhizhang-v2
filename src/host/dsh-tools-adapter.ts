import { canonicalizeJsonKeys } from "../workflow/cache-layer.ts";
import type { Disposer, HostAgent, HostToolRegistrar, HostToolRegistry } from "./dsh-adapter.ts";

/** Maps application tools to DSH 0.3.0-rc.5 / 0.4.0-rc.1 runtime definitions. */
export const DEFAULT_TOOL_TIMEOUT_MS = 30_000;
const MAX_TOOL_NAME_LENGTH = 64;
const MAX_TOOL_DESCRIPTION_LENGTH = 1024;
const TOOL_NAME_PATTERN = /^[a-z][a-z0-9_]*$/;

export type HostToolParameterFormat = "json-schema" | "dsh-flat";

export interface AgentToolParameterSchema {
  readonly type: "object";
  readonly description?: string;
  readonly required?: readonly string[];
  readonly properties: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  readonly additionalProperties: false;
}

/**
 * Upstream `@deepseek-ai/dsh-tools` flat parameter DSL (`defineTool` shape):
 * each key maps directly to its parameter spec with an optional `required` flag.
 */
export interface FlatParameterFieldSpec {
  readonly type: string;
  readonly description?: string;
  readonly required?: boolean;
  readonly enum?: readonly unknown[];
  readonly items?: Readonly<Record<string, unknown>>;
  readonly minimum?: number;
  readonly maximum?: number;
}

export type FlatParameterSchemaSpec = Readonly<Record<string, FlatParameterFieldSpec>>;

export interface AgentToolExecution {
  readonly agent?: HostAgent;
  readonly callId?: string;
  readonly signal?: AbortSignal;
}

export interface AgentToolSpec {
  readonly name: string;
  readonly description: string;
  readonly readOnly: boolean;
  /** Internal safety flag — never leaked onto the upstream wire object. */
  readonly proposalOnly?: boolean;
  /** Internal product-line scope ("core" or product id) — never leaked onto the upstream wire object. */
  readonly product?: string;
  readonly timeoutMs?: number;
  readonly parameters: AgentToolParameterSchema;
  readonly outputSchema: Readonly<Record<string, unknown>>;
  execute(args: Readonly<Record<string, unknown>>, exec: AgentToolExecution): unknown;
}

export interface HostToolRenderBlock {
  readonly type: "text";
  readonly text: string;
}

export interface HostToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly host: "independent";
  /** DSH 0.4.0 ToolDefinition concurrency flag (`true` for read-only tools). */
  readonly isConcurrencySafe: boolean;
  /** Retained for legacy DSH 0.2.x/internal consumers; safely ignored by DSH 0.4 projectToolSchema. */
  readonly readOnly: boolean;
  readonly timeoutMs: number;
  readonly parameters: AgentToolParameterSchema | FlatParameterSchemaSpec;
  readonly output: {
    readonly schema: Readonly<Record<string, unknown>>;
    render(
      args: Readonly<Record<string, unknown>>,
      value: unknown,
    ): readonly HostToolRenderBlock[];
  };
  execute(args: Readonly<Record<string, unknown>>, exec?: AgentToolExecution): Promise<unknown>;
}

export interface HostToolAdapterOptions {
  readonly parameterFormat?: HostToolParameterFormat;
  readonly when?: (context: { agent: HostAgent }, spec: AgentToolSpec) => boolean;
}

/**
 * Scoped AgentToolRegistry compatible with DSH 0.3.0-rc.5 / 0.4.0-rc.1 `ctx.tools.include(registry)`.
 * Filters exposed tools per agent (by WeakMap reference or fallback agent.id) so unbound sessions
 * see zero tools and bound sessions only see tools for their active product line.
 */
export class ScopedAgentToolRegistry<TTool extends { readonly name: string } = HostToolDefinition>
  implements HostToolRegistry<TTool>
{
  private readonly defs = new Map<string, TTool>();
  private readonly included = new Set<HostToolRegistry<TTool>>();
  private readonly byRef = new WeakMap<object, ReadonlySet<string>>();
  private readonly byId = new Map<string, ReadonlySet<string>>();

  register(tool: TTool): Disposer {
    if (this.defs.has(tool.name)) {
      throw new HostToolContractError(tool.name, "name", "duplicate-tool");
    }
    this.defs.set(tool.name, tool);
    return () => {
      this.defs.delete(tool.name);
    };
  }

  include(registry: HostToolRegistry<TTool>): Disposer {
    if (registry === this) {
      throw new HostToolContractError("<registry>", "include", "INVALID_TOOL_COMPOSITION");
    }
    this.included.add(registry);
    return () => {
      this.included.delete(registry);
    };
  }

  has(name: string): boolean {
    if (this.defs.has(name)) return true;
    for (const child of this.included) {
      if (child.get(name) !== undefined) return true;
    }
    return false;
  }

  size(): number {
    return this.getAll().length;
  }

  set(agent: HostAgent, names: readonly string[]): void {
    const allowed = this.validateNames(names);
    if (agent && typeof agent === "object") {
      this.byRef.set(agent, allowed);
    }
    if (typeof agent?.id === "string" && agent.id) {
      this.byId.set(agent.id, allowed);
    }
  }

  setById(agentId: string, names: readonly string[]): void {
    const allowed = this.validateNames(names);
    if (agentId) {
      this.byId.set(agentId, allowed);
    }
  }

  clearById(agentId: string): void {
    this.byId.delete(agentId);
  }

  private validateNames(names: readonly string[]): ReadonlySet<string> {
    const next = new Set<string>();
    for (const name of names) {
      if (!this.has(name)) {
        throw new HostToolContractError(name, "name", "unregistered-tool");
      }
      next.add(name);
    }
    return next;
  }

  private resolveAllowed(scope?: unknown): ReadonlySet<string> | null {
    if (!scope || typeof scope !== "object") return null;
    const direct = this.byRef.get(scope);
    if (direct) return direct;
    const candidate = scope as { id?: unknown; agent?: { id?: unknown } };
    if (candidate.agent && typeof candidate.agent === "object") {
      const viaAgentRef = this.byRef.get(candidate.agent);
      if (viaAgentRef) return viaAgentRef;
    }
    const id = typeof candidate.id === "string"
      ? candidate.id
      : typeof candidate.agent?.id === "string"
        ? candidate.agent.id
        : undefined;
    return id ? (this.byId.get(id) ?? null) : null;
  }

  get(name: string, scope?: unknown): TTool | undefined {
    const direct = this.defs.get(name);
    if (direct) {
      if (scope === undefined) return direct;
      const allowed = this.resolveAllowed(scope);
      return allowed?.has(name) ? direct : undefined;
    }
    for (const child of this.included) {
      const fromChild = child.get(name, scope);
      if (fromChild !== undefined) return fromChild;
    }
    return undefined;
  }

  getAll(scope?: unknown): readonly TTool[] {
    const list: TTool[] = [];
    const seen = new Set<string>();
    if (scope === undefined) {
      for (const [name, tool] of this.defs.entries()) {
        seen.add(name);
        list.push(tool);
      }
    } else {
      const allowed = this.resolveAllowed(scope);
      if (allowed && allowed.size > 0) {
        for (const [name, tool] of this.defs.entries()) {
          if (allowed.has(name)) {
            seen.add(name);
            list.push(tool);
          }
        }
      }
    }
    for (const child of this.included) {
      for (const tool of child.getAll(scope)) {
        if (!seen.has(tool.name)) {
          seen.add(tool.name);
          list.push(tool);
        }
      }
    }
    return list;
  }
}

/** Builds `parameters` with the `additionalProperties: false` that upstream requires. */
export function defineParameters(
  properties: Readonly<Record<string, Readonly<Record<string, unknown>>>>,
  required: readonly string[] = [],
  description?: string,
): AgentToolParameterSchema {
  return {
    type: "object",
    ...(description ? { description } : {}),
    required: [...required],
    properties,
    additionalProperties: false,
  };
}

/**
 * Translates internal JSON Schema object parameters into upstream
 * `@deepseek-ai/dsh-tools` flat `ParameterSchemaSpec` (`{ field: { type, required, ... } }`).
 */
export function toFlatParameterSpec(schema: AgentToolParameterSchema): FlatParameterSchemaSpec {
  const requiredSet = new Set(schema.required ?? []);
  const flat: Record<string, FlatParameterFieldSpec> = {};
  for (const [key, prop] of Object.entries(schema.properties)) {
    const type = typeof prop.type === "string" ? prop.type : "string";
    const entry: {
      type: string;
      description?: string;
      required?: boolean;
      enum?: readonly unknown[];
      items?: Readonly<Record<string, unknown>>;
      minimum?: number;
      maximum?: number;
    } = { type };
    if (typeof prop.description === "string") entry.description = prop.description;
    if (requiredSet.has(key)) entry.required = true;
    if (Array.isArray(prop.enum)) entry.enum = [...prop.enum];
    if (prop.items && typeof prop.items === "object" && !Array.isArray(prop.items)) {
      entry.items = prop.items as Readonly<Record<string, unknown>>;
    }
    if (typeof prop.minimum === "number") entry.minimum = prop.minimum;
    if (typeof prop.maximum === "number") entry.maximum = prop.maximum;
    flat[key] = entry;
  }
  return flat;
}

/**
 * A permissive JSON schema for tool results. The DTOs returned by the workbench
 * are large discriminated unions; describing them exhaustively here would
 * duplicate `contracts/workspace-dto.ts` and drift. Upstream only needs a valid
 * schema object, so every tool declares an open object and relies on
 * `output.render` for the readable payload.
 */
export function openOutputSchema(description: string): Readonly<Record<string, unknown>> {
  return { type: "object", description, additionalProperties: true };
}

export function serializeToolResult(value: unknown): string {
  if (value === undefined) return "null";
  try {
    const encoded = JSON.stringify(value);
    return encoded === undefined ? "null" : encoded;
  } catch {
    return JSON.stringify({ error: "unserializable-tool-result" });
  }
}

export class HostToolContractError extends Error {
  readonly toolName: string;
  readonly field: string;

  constructor(toolName: string, field: string, reason: string) {
    super(`tool "${toolName}" must declare ${field} (${reason})`);
    this.name = "HostToolContractError";
    this.toolName = toolName;
    this.field = field;
  }
}

function assertSchemaObject(toolName: string, field: string, value: unknown): void {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new HostToolContractError(toolName, field, "object-required");
  }
}

function isJsonSchemaParameters(value: unknown): value is AgentToolParameterSchema {
  return Boolean(
    value
    && typeof value === "object"
    && !Array.isArray(value)
    && "type" in value
    && "properties" in value,
  );
}

/**
 * Replicates the upstream tool contract preconditions: a bad definition must
 * fail loudly here (and in tests) instead of silently disabling the workbench.
 */
export function assertHostToolDefinition(
  tool: HostToolDefinition,
  format: HostToolParameterFormat = "json-schema",
): void {
  const name = typeof tool.name === "string" ? tool.name : "";
  if (!name || name.length > MAX_TOOL_NAME_LENGTH || !TOOL_NAME_PATTERN.test(name)) {
    throw new HostToolContractError(name || "<anonymous>", "name", "lowercase-identifier");
  }
  if (typeof tool.description !== "string" || !tool.description.trim()) {
    throw new HostToolContractError(name, "description", "non-empty");
  }
  if (tool.description.length > MAX_TOOL_DESCRIPTION_LENGTH) {
    throw new HostToolContractError(name, "description", "too-long");
  }
  if (tool.host !== "independent") {
    throw new HostToolContractError(name, "host", "independent-required");
  }
  if (typeof tool.isConcurrencySafe !== "boolean") {
    throw new HostToolContractError(name, "isConcurrencySafe", "boolean-required");
  }
  if (typeof tool.readOnly !== "boolean") {
    throw new HostToolContractError(name, "readOnly", "boolean-required");
  }
  if (tool.timeoutMs !== undefined && (!Number.isInteger(tool.timeoutMs) || tool.timeoutMs <= 0)) {
    throw new HostToolContractError(name, "timeoutMs", "positive-integer");
  }
  assertSchemaObject(name, "parameters", tool.parameters);
  if (format === "dsh-flat") {
    for (const [key, field] of Object.entries(tool.parameters as FlatParameterSchemaSpec)) {
      assertSchemaObject(name, `parameters.${key}`, field);
      if (typeof field.type !== "string" || !field.type) {
        throw new HostToolContractError(name, `parameters.${key}.type`, "string-required");
      }
    }
  } else {
    if (!isJsonSchemaParameters(tool.parameters) || tool.parameters.type !== "object") {
      throw new HostToolContractError(name, "parameters.type", "object-required");
    }
    assertSchemaObject(name, "parameters.properties", tool.parameters.properties);
    if (tool.parameters.additionalProperties !== false) {
      throw new HostToolContractError(name, "parameters.additionalProperties", "must-be-false");
    }
    for (const key of tool.parameters.required ?? []) {
      if (!(key in tool.parameters.properties)) {
        throw new HostToolContractError(name, `parameters.required.${key}`, "unknown-property");
      }
    }
  }
  if (!tool.output || typeof tool.output !== "object") {
    throw new HostToolContractError(name, "output { schema, render }", "object-required");
  }
  assertSchemaObject(name, "output.schema", tool.output.schema);
  if (typeof tool.output.render !== "function") {
    throw new HostToolContractError(name, "output.render", "function-required");
  }
  if (typeof tool.execute !== "function") {
    throw new HostToolContractError(name, "execute", "function-required");
  }
}

export function toHostToolDefinition(
  spec: AgentToolSpec,
  options?: HostToolAdapterOptions,
): HostToolDefinition {
  const format = options?.parameterFormat ?? "json-schema";
  const rawParameters = format === "dsh-flat" ? toFlatParameterSpec(spec.parameters) : spec.parameters;
  const definition: HostToolDefinition = {
    name: spec.name,
    description: spec.description,
    host: "independent",
    isConcurrencySafe: spec.readOnly,
    readOnly: spec.readOnly,
    timeoutMs: spec.timeoutMs ?? DEFAULT_TOOL_TIMEOUT_MS,
    parameters: canonicalizeJsonKeys(rawParameters),
    output: {
      schema: canonicalizeJsonKeys(spec.outputSchema),
      render: (_args, value) => [{ type: "text", text: serializeToolResult(value) }],
    },
    async execute(args, exec) {
      exec?.signal?.throwIfAborted();
      const value = await spec.execute(args, exec ?? {});
      exec?.signal?.throwIfAborted();
      return value;
    },
  };
  assertHostToolDefinition(definition, format);
  return definition;
}

/**
 * Registers every tool into a `ScopedAgentToolRegistry` in deterministic
 * lexicographical order and mounts it on `registrar.include(registry)`.
 */
export function registerHostToolRegistry(
  registrar: HostToolRegistrar<HostToolDefinition>,
  specs: readonly AgentToolSpec[],
  options?: HostToolAdapterOptions,
): { readonly registry: ScopedAgentToolRegistry<HostToolDefinition>; readonly disposer: Disposer } {
  if (typeof registrar.include !== "function") {
    throw new HostToolContractError("<registry>", "registrar.include", "function-required");
  }
  const sortedSpecs = [...specs].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const registry = new ScopedAgentToolRegistry<HostToolDefinition>();
  for (const spec of sortedSpecs) {
    registry.register(toHostToolDefinition(spec, options));
  }
  const disposer = registrar.include(registry);
  return { registry, disposer };
}

/**
 * Legacy path: registers every tool or none of them in deterministic
 * lexicographical order so DsH host tool prompt prefixes remain byte-stable.
 */
export function registerHostTools(
  registrar: HostToolRegistrar<HostToolDefinition>,
  specs: readonly AgentToolSpec[],
  options?: HostToolAdapterOptions,
): Disposer[] {
  if (typeof registrar.register !== "function") {
    const mounted = registerHostToolRegistry(registrar, specs, options);
    return [mounted.disposer];
  }
  const sortedSpecs = [...specs].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const disposers: Disposer[] = [];
  try {
    for (const spec of sortedSpecs) {
      const when = options?.when;
      disposers.push(
        registrar.register(
          toHostToolDefinition(spec, options),
          when ? { when: (context) => when(context, spec) } : undefined,
        ),
      );
    }
  } catch (error) {
    for (const dispose of disposers.reverse()) void dispose();
    throw error;
  }
  return disposers;
}
