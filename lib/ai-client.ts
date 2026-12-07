import { openRouterEnv } from "@/lib/env";

/**
 * Every model call in JobPilot goes through `createAiClient()`. It talks to
 * OpenRouter's Chat Completions API directly with the server-only
 * `OPENROUTER_API_KEY` (`openRouterEnv()` in `lib/env.ts`).
 *
 * Until 2026-12 this was the InsForge SDK's AI gateway. The returned object
 * keeps that SDK's call surface — `.ai.chat.completions.create(params)` with
 * camelCase parameters, an OpenAI-style completion with camelCase `usage`, and
 * a thrown error carrying `statusCode` — so the five callers did not change.
 * Only the fields those callers use are accepted (`AiChatParams`); `tsc` flags
 * anything else rather than the adapter silently dropping it.
 *
 * The reasons behind the translation are in the `call-openrouter-directly`
 * OpenSpec change's design.md (D2, D3) and `context/library-docs.md`
 * (OpenRouter section).
 */

/**
 * A real model call can take well over the default 30 s: extraction sends a
 * whole PDF. This is the ceiling for ONE call, not a route's budget.
 *
 * A route's `maxDuration` bounds everything it does — every model call in
 * sequence, plus the work after them. With `maxDuration = 120` the full window
 * fits exactly one call and nothing else, and a platform kill returns no JSON
 * and runs no fallback. So the AI routes derive a deadline from the handler's
 * start and pass `createAiClient(remaining time minus a reserve)` instead.
 */
export const AI_TIMEOUT_MS = 120_000;

const OPENROUTER_CHAT_URL = "https://openrouter.ai/api/v1/chat/completions";

type AiTextPart = { type: "text"; text: string };
/** `file_data` is a `data:application/pdf;base64,…` URL — OpenRouter documents no plain URL here. */
type AiFilePart = { type: "file"; file: { filename: string; file_data: string } };

export type AiMessage = {
  role: "system" | "user" | "assistant";
  content: string | (AiTextPart | AiFilePart)[];
};

export type AiTool = {
  type: "function";
  function: { name: string; description?: string; parameters: Record<string, unknown> };
};

/** The request fields JobPilot's callers use, in the InsForge SDK's camelCase. */
export type AiChatParams = {
  model: string;
  messages: AiMessage[];
  maxTokens?: number;
  temperature?: number;
  tools?: AiTool[];
  toolChoice?: "auto" | "required";
  /** Read attached PDFs with the model's own file input (design D2). */
  fileParser?: { enabled: boolean };
};

export type AiToolCall = {
  id?: string;
  type?: "function";
  function?: { name?: string; arguments?: string };
};

export type AiChatCompletion = {
  id?: string;
  model?: string;
  choices: {
    index?: number;
    finish_reason?: string | null;
    message: {
      role?: string;
      content?: string | null;
      tool_calls?: AiToolCall[];
    };
  }[];
  /** Normalised to camelCase, as the InsForge SDK reported it. */
  usage?: { promptTokens: number; completionTokens: number; totalTokens: number };
};

/**
 * Thrown for every unsuccessful call. `statusCode` is the HTTP status, or the
 * provider's error code for an error inside a 200; 408 for the deadline and
 * 503 for a network failure. The message holds the status and code only —
 * never the provider's text, the prompt, the answer or the key — because
 * callers log the errors they catch.
 */
export class AiProviderError extends Error {
  readonly statusCode: number;
  readonly code: string | undefined;

  constructor(statusCode: number, code?: string) {
    super(`openrouter ${statusCode}${code ? ` ${code}` : ""}`);
    this.name = "AiProviderError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Longest provider error code carried into an `AiProviderError` message. */
const MAX_ERROR_CODE_CHARS = 64;

/**
 * OpenRouter's error code: a number for HTTP-mapped errors, sometimes a string.
 *
 * A string code is provider-chosen text that lands in a log line via the error
 * message, so it is held to an identifier's shape and length — anything else
 * could carry prompt text or forge a log line.
 */
function errorCodeOf(error: unknown): string | undefined {
  if (!isRecord(error)) {
    return undefined;
  }
  const { code } = error;
  if (typeof code === "number") {
    return String(code);
  }
  if (typeof code !== "string") {
    return undefined;
  }
  const safe = code.replace(/[^A-Za-z0-9_.-]/g, "").slice(0, MAX_ERROR_CODE_CHARS);
  return safe.length > 0 ? safe : undefined;
}

function statusOf(error: unknown, fallback: number): number {
  const code = isRecord(error) ? error.code : undefined;
  return typeof code === "number" && code >= 400 && code <= 599 ? code : fallback;
}

/** Design D2: camelCase request → OpenRouter's body. */
export function toOpenRouterBody(params: AiChatParams): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: params.model,
    messages: params.messages,
    // Every call carries personal data; route only to providers that neither
    // store nor train on it. Set here so no caller can leave it out.
    provider: { data_collection: "deny" },
  };

  if (params.maxTokens !== undefined) {
    body.max_tokens = params.maxTokens;
  }
  if (params.temperature !== undefined) {
    body.temperature = params.temperature;
  }
  if (params.tools !== undefined && params.tools.length > 0) {
    body.tools = params.tools;
  }
  if (params.toolChoice === "auto") {
    body.tool_choice = "auto";
  } else if (params.toolChoice === "required") {
    // OpenRouter documents "none" | "auto" | a named function. Every caller
    // that forces a call sends exactly one tool, and naming it forces the same.
    const only = params.tools?.length === 1 ? params.tools[0] : undefined;
    body.tool_choice =
      only === undefined ? "required" : { type: "function", function: { name: only.function.name } };
  }
  if (params.fileParser?.enabled) {
    body.plugins = [{ id: "file-parser", pdf: { engine: "native" } }];
  }

  return body;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/**
 * Only calls with a string `function.name` and string `function.arguments`.
 * A malformed entry is dropped rather than passed on: to a caller it looks the
 * same as a missing call, which every caller already handles.
 */
function toToolCalls(value: unknown): AiToolCall[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const calls: AiToolCall[] = [];
  for (const call of value) {
    if (!isRecord(call) || !isRecord(call.function)) {
      continue;
    }
    const { name, arguments: rawArguments } = call.function;
    if (typeof name !== "string" || typeof rawArguments !== "string") {
      continue;
    }
    calls.push({
      id: optionalString(call.id),
      type: "function",
      function: { name, arguments: rawArguments },
    });
  }
  return calls;
}

function toChoice(choice: Record<string, unknown>): AiChatCompletion["choices"][number] {
  const message = isRecord(choice.message) ? choice.message : {};
  return {
    index: typeof choice.index === "number" ? choice.index : undefined,
    finish_reason: optionalString(choice.finish_reason) ?? null,
    message: {
      role: optionalString(message.role),
      content: optionalString(message.content) ?? null,
      tool_calls: toToolCalls(message.tool_calls),
    },
  };
}

/** Design D3: OpenRouter's body → the SDK-shaped completion, or a throw. */
export function fromOpenRouterBody(body: unknown): AiChatCompletion {
  if (!isRecord(body)) {
    throw new AiProviderError(502, "invalid_body");
  }
  if (body.error !== undefined) {
    throw new AiProviderError(statusOf(body.error, 502), errorCodeOf(body.error));
  }

  const choices = Array.isArray(body.choices) ? body.choices : [];
  const first = choices[0];
  if (!isRecord(first) || !isRecord(first.message)) {
    throw new AiProviderError(502, "no_choices");
  }
  if (first.error !== undefined || first.finish_reason === "error") {
    throw new AiProviderError(statusOf(first.error, 502), errorCodeOf(first.error));
  }

  const usage = isRecord(body.usage) ? body.usage : undefined;
  const number = (value: unknown) => (typeof value === "number" ? value : 0);

  // Built field by field rather than cast: every caller reads `tool_calls` and
  // `content` straight off this object, so the shape is checked here once.
  return {
    id: optionalString(body.id),
    model: optionalString(body.model),
    choices: choices.filter(isRecord).map(toChoice),
    usage:
      usage === undefined
        ? undefined
        : {
            promptTokens: number(usage.prompt_tokens),
            completionTokens: number(usage.completion_tokens),
            totalTokens: number(usage.total_tokens),
          },
  };
}

async function create(params: AiChatParams, timeoutMs: number): Promise<AiChatCompletion> {
  // Throws before any network call when the key is missing (design D5).
  const { OPENROUTER_API_KEY } = openRouterEnv();

  let response: Response;
  let text: string;
  try {
    response = await fetch(OPENROUTER_CHAT_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${OPENROUTER_API_KEY}`,
        "Content-Type": "application/json",
        "X-Title": "JobPilot",
      },
      body: JSON.stringify(toOpenRouterBody(params)),
      // A budget derived from a deadline can reach zero or below; a negative
      // value would throw a RangeError and read as a network failure.
      signal: AbortSignal.timeout(Math.max(1, Math.floor(timeoutMs))),
    });
    text = await response.text();
  } catch (error) {
    if (error instanceof DOMException && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new AiProviderError(408, "timeout");
    }
    throw new AiProviderError(503, "network");
  }

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new AiProviderError(response.ok ? 502 : response.status, "invalid_json");
  }

  if (!response.ok) {
    const error = isRecord(body) ? body.error : undefined;
    throw new AiProviderError(response.status, errorCodeOf(error));
  }

  return fromOpenRouterBody(body);
}

/**
 * The client for model calls, with the long timeout above.
 *
 * `timeoutMs` is for a call that must end by a deadline rather than after the
 * full window — every AI route passes what its own clock has left (see
 * `AI_TIMEOUT_MS`).
 *
 * Still `async`, though it awaits nothing since it stopped reading the session
 * cookies the InsForge SDK needed, so no caller's `await` had to change. It
 * throws when `OPENROUTER_API_KEY` is missing.
 */
export async function createAiClient(timeoutMs: number = AI_TIMEOUT_MS) {
  openRouterEnv();
  return {
    ai: {
      chat: {
        completions: {
          create: (params: AiChatParams) => create(params, timeoutMs),
        },
      },
    },
  };
}
