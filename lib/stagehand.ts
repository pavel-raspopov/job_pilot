import {
  Stagehand,
  browserbase,
  type ClientLLM,
  type Page,
  type StagehandBrowser,
} from "@browserbasehq/stagehand";
import type { createAiClient } from "@/lib/ai-client";

/**
 * Browserbase + Stagehand, with every model call routed through our own AI
 * client (`lib/ai-client.ts`, OpenRouter). Knows nothing about company
 * research; `agent/research.ts` does.
 *
 * Stagehand 4.2.0 (pinned exactly — v4 shipped three minors in six weeks) has
 * no `baseURL` for its built-in providers, so it cannot be pointed at our
 * client. It does accept `model: { generate }`: a callback the SDK runs in
 * THIS process for every browser-side model call. The bridge below answers
 * those calls with `createAiClient().ai.chat.completions.create`, so research
 * goes through the same key, routing restriction and errors as every other AI
 * route, and needs no OpenAI key.
 *
 * Until 2026-12 that client was the InsForge AI gateway; "gateway" in the
 * names below (`GatewayClient`) is from then.
 *
 * Measured 2026-10-23 against local Chrome: each `extract()` makes two calls
 * (the extraction, then Stagehand's own "Metadata" progress check), and 4 of 4
 * company sites extracted cleanly through this bridge.
 */

type AiClient = Awaited<ReturnType<typeof createAiClient>>;
type ChatParams = Parameters<AiClient["ai"]["chat"]["completions"]["create"]>[0];

/** The slice of the AI client the bridge uses, so a harness can stub it. */
export type GatewayClient = {
  ai: { chat: { completions: { create: (params: ChatParams) => Promise<unknown> } } };
};

type Generate = ClientLLM["generate"];
type GenerateRequest = Parameters<Generate>[0];
type GenerateResponse = Awaited<ReturnType<Generate>>;
type StructuredContent = Extract<GenerateResponse, { outputFormat: "json_schema" }>["structuredContent"];

/**
 * flash-lite, as measured: extraction is reading a page against a schema, not
 * judgement, and at ~11k input tokens a homepage the price difference to
 * gemini-2.5-flash was three-fold. Synthesis has its own model
 * (`SYNTHESIS_MODEL` in `agent/research.ts`): it used gemini-2.5-flash until
 * OpenRouter retired it on 2026-12-07, and now uses gemini-3.5-flash-lite.
 */
const BROWSING_MODEL = "google/gemini-2.5-flash-lite";
const BROWSING_MAX_TOKENS = 2048;

/**
 * Waits before each retry of a 429. The 429s come from OpenRouter (measured
 * through the former InsForge gateway, whose log read
 * `_OpenRouterProvider … rate limit exceeded`) in bursts,
 * and live runs on 2026-10-23 showed recovery taking ~10–20 s: one 2.5 s retry
 * lost a whole homepage (Bitovi) and sub-pages. These steps span ~17.5 s, and
 * a wait that would end past the caller's deadline is never started.
 */
const RATE_LIMIT_BACKOFF_MS: readonly number[] = [2_500, 5_000, 10_000];

export type BridgeOptions = {
  /** Epoch ms after which no retry wait may end — the run's browsing deadline. */
  retryUntil?: number;
  /** For tests only: replaces `RATE_LIMIT_BACKOFF_MS`. */
  backoffMs?: readonly number[];
};

/** Counts only — never prompt or page text. Logged once per run by the caller. */
export type BridgeStats = {
  calls: number;
  rateLimitRetries: number;
  failures: number;
  droppedParts: number;
};

export function newBridgeStats(): BridgeStats {
  return { calls: 0, rateLimitRetries: 0, failures: 0, droppedParts: 0 };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isRateLimited(error: unknown): boolean {
  if (isRecord(error) && error.statusCode === 429) {
    return true;
  }
  return error instanceof Error && /rate limit/i.test(error.message);
}

/** Text parts joined; anything else (images, tool parts) is counted and dropped. */
function textOf(content: GenerateRequest["messages"][number]["content"], stats: BridgeStats): string {
  const parts = Array.isArray(content) ? content : [content];
  const texts: string[] = [];
  for (const part of parts) {
    if (part.type === "text") {
      texts.push(part.text);
    } else {
      stats.droppedParts += 1;
    }
  }
  return texts.join("\n");
}

/** Tool names providers accept: `[A-Za-z0-9_-]`, at most 64 characters. */
function toolName(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64);
  return cleaned.length > 0 ? cleaned : "record";
}

function usageOf(completion: Record<string, unknown>): GenerateResponse["usage"] {
  const usage = completion.usage;
  if (!isRecord(usage)) {
    return undefined;
  }
  // `lib/ai-client.ts` normalises usage to camelCase, not OpenAI's snake_case.
  const input = typeof usage.promptTokens === "number" ? usage.promptTokens : 0;
  const output = typeof usage.completionTokens === "number" ? usage.completionTokens : 0;
  const total = typeof usage.totalTokens === "number" ? usage.totalTokens : input + output;
  return { inputTokens: input, outputTokens: output, totalTokens: total };
}

/**
 * Stagehand's `generate` callback, answered by `lib/ai-client.ts`.
 *
 * A `json_schema` request (what `extract()` sends) becomes one forced tool call
 * whose parameters are the request's schema — our client takes no
 * `response_format`, so a forced tool call is how structured output works here,
 * exactly as in `agent/matcher.ts`. A plain request becomes a plain call. A
 * request carrying `tools` (`act()` and agent use) is refused: this feature
 * never makes one, and answering it would need a tool-use loop nobody tested.
 *
 * Throws on anything unusable; Stagehand reports that as a failed step, which
 * the research run catches and moves past.
 */
export function createGenerateBridge(
  aiClient: GatewayClient,
  stats: BridgeStats = newBridgeStats(),
  options: BridgeOptions = {},
): Generate {
  const backoff = options.backoffMs ?? RATE_LIMIT_BACKOFF_MS;
  const generate = async (request: GenerateRequest): Promise<GenerateResponse> => {
    if ("tools" in request && request.tools !== undefined && request.tools.length > 0) {
      stats.failures += 1;
      throw new Error("The research bridge does not answer tool-use requests.");
    }

    const messages: { role: "system" | "user" | "assistant"; content: string }[] = [];
    if (request.systemPrompt) {
      messages.push({ role: "system", content: request.systemPrompt });
    }
    for (const message of request.messages) {
      messages.push({ role: message.role, content: textOf(message.content, stats) });
    }

    const requested = "responseFormat" in request ? request.responseFormat : undefined;
    const responseFormat = requested?.type === "json_schema" ? requested : undefined;
    const schema = responseFormat?.schema;
    if (responseFormat !== undefined && !isRecord(schema)) {
      stats.failures += 1;
      throw new Error("The requested output schema is not an object.");
    }
    const tool =
      responseFormat === undefined || !isRecord(schema)
        ? undefined
        : {
            type: "function" as const,
            function: {
              name: toolName(responseFormat.name),
              description: responseFormat.description ?? "Record the result.",
              parameters: schema,
            },
          };

    const params: ChatParams = {
      model: BROWSING_MODEL,
      messages,
      temperature: request.temperature,
      maxTokens: BROWSING_MAX_TOKENS,
      ...(tool === undefined ? {} : { tools: [tool], toolChoice: "required" as const }),
    };

    stats.calls += 1;
    let completion: unknown;
    for (let attempt = 0; ; attempt += 1) {
      try {
        completion = await aiClient.ai.chat.completions.create(params);
        break;
      } catch (error) {
        const wait = backoff[attempt];
        const pastDeadline =
          wait !== undefined && options.retryUntil !== undefined && Date.now() + wait > options.retryUntil;
        if (!isRateLimited(error) || wait === undefined || pastDeadline) {
          stats.failures += 1;
          throw error;
        }
        stats.rateLimitRetries += 1;
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
    }

    if (!isRecord(completion)) {
      stats.failures += 1;
      throw new Error("The model returned no completion.");
    }
    const choices = Array.isArray(completion.choices) ? completion.choices : [];
    const message = isRecord(choices[0]) && isRecord(choices[0].message) ? choices[0].message : {};
    const usage = usageOf(completion);

    if (responseFormat === undefined) {
      const text = typeof message.content === "string" ? message.content : "";
      return {
        role: "assistant",
        content: { type: "text", text },
        outputFormat: "text",
        stopReason: "end_turn",
        usage,
      };
    }

    const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
    const call = toolCalls[0];
    const rawArguments =
      isRecord(call) && isRecord(call.function) ? call.function.arguments : undefined;

    // Parsed JSON is JSON by construction; `structuredContent` is typed as such.
    let structured: StructuredContent | undefined;
    try {
      structured = typeof rawArguments === "string" ? JSON.parse(rawArguments) : undefined;
    } catch {
      structured = undefined;
    }

    if (structured === undefined || !isRecord(structured)) {
      stats.failures += 1;
      throw new Error("The model returned no usable tool call.");
    }

    return {
      role: "assistant",
      content: { type: "text", text: JSON.stringify(structured) },
      outputFormat: "json_schema",
      structuredContent: structured,
      stopReason: "tool_use",
      usage,
    };
  };

  return generate;
}

export type OpenBrowser = {
  stagehand: Stagehand;
  browser: StagehandBrowser;
  page: Page;
  /** Ends the Stagehand client and the Browserbase session. Never throws. */
  close: () => Promise<void>;
};

/**
 * One Browserbase session with Stagehand attached.
 *
 * `api_timeout` is the session's own expiry (seconds, the SDK's minimum is
 * 60): if the serverless function is killed mid-run, `close()` never runs, and
 * Browserbase ends the session by itself instead of billing it until the
 * project default.
 *
 * The Stagehand extension. Given no extension id, Stagehand 4.2 uploads its own
 * extension archive to the Browserbase project on EVERY launch (~5 s of the
 * open step) and deletes it only in `close()`. A function killed mid-run, or a
 * close that overruns the caller's bound, leaves that upload behind in the
 * project for good; `api_timeout` ends the session but nothing ends the
 * extension. Stagehand skips the upload — and the delete — when the session is
 * created with an `extensionId` (`createSession` in its `dist/index.mjs`), so
 * an optional `BROWSERBASE_EXTENSION_ID` names one extension uploaded once and
 * reused by every run. It must be the archive of the pinned Stagehand version
 * (`node_modules/@browserbasehq/stagehand/dist/assets/stagehand-extension.zip`)
 * and be re-uploaded when Stagehand is upgraded. Unset, the per-launch upload
 * and its orphan risk remain; optional and read here, like other integrations
 * that degrade gracefully (`lib/env.ts`).
 */
export async function openBrowser(
  aiClient: GatewayClient,
  options: { apiKey: string; apiTimeoutSeconds: number; stats?: BridgeStats; retryUntil?: number },
): Promise<OpenBrowser> {
  const extensionId = process.env.BROWSERBASE_EXTENSION_ID?.trim() || undefined;
  const browser = await browserbase.launch({
    apiKey: options.apiKey,
    api_timeout: options.apiTimeoutSeconds,
    ...(extensionId === undefined ? {} : { extensionId }),
  });

  let stagehand: Stagehand | undefined;
  const close = async () => {
    try {
      await stagehand?.close();
    } catch (error) {
      console.error("[lib/stagehand] closing Stagehand failed", error);
    }
    try {
      await browser.close();
    } catch (error) {
      console.error("[lib/stagehand] closing the browser failed", error);
    }
  };

  try {
    stagehand = await Stagehand.create({
      browser,
      model: {
        generate: createGenerateBridge(aiClient, options.stats, { retryUntil: options.retryUntil }),
      },
    });
    const [existing] = await browser.context.pages();
    const page = existing ?? (await browser.context.newPage());
    return { stagehand, browser, page, close };
  } catch (error) {
    await close();
    throw error;
  }
}

export type SearchResult = { title: string; url: string };

/** Browserbase's web search. Throws on failure; the caller decides what that means. */
export async function searchWeb(
  apiKey: string,
  query: string,
  numResults: number,
): Promise<SearchResult[]> {
  const result = await browserbase.search({ apiKey, query, numResults });
  return result.results.map((item) => ({ title: item.title, url: item.url }));
}
