import type { createInsforgeServer } from "@/lib/insforge-server";

type InsforgeServerClient = Awaited<ReturnType<typeof createInsforgeServer>>;

/**
 * Per-user rate limiting for routes that call a model (OpenRouter, `lib/ai-client.ts`).
 *
 * Every model call is billed, and the client-side in-flight ref guards stop an
 * accidental double click but nothing else: an authenticated user can still loop
 * `POST /api/resume/generate` directly and spend the plan's credit. The limit
 * therefore has to be enforced where the money is spent.
 *
 * State lives in the `ai_usage` table (`db/migrations/004_add_ai_usage.sql`) and
 * not in process memory, because serverless instances share no memory — an
 * in-memory counter is per-instance, which is not a limit.
 *
 * **Every new AI route must call this.** Add a key to `AI_ROUTE`, a limit to
 * `LIMITS`, and both calls to the route, before any billed work starts:
 * `checkAiRateLimit`, then `reserveAiCall`.
 */

/** Route keys stored in `ai_usage.route`. Free text in the DB, closed here. */
export const AI_ROUTE = {
  resumeExtract: "resume_extract",
  resumeGenerate: "resume_generate",
  agentFind: "agent_find",
  agentResearch: "agent_research",
} as const;

export type AiRoute = (typeof AI_ROUTE)[keyof typeof AI_ROUTE];

type Limit = {
  /** Rolling window, in seconds. */
  windowSeconds: number;
  /** Calls allowed inside the window. */
  max: number;
};

/**
 * Sized to be invisible to real use and cheap in the worst case.
 *
 * A user extracts from their resume once or twice and generates a handful of
 * times while tuning their profile; ten an hour is far more than that. The
 * ceiling it puts on abuse is what matters: extraction is the dearer of the two
 * because it makes *two* model calls (readability probe plus extraction), so
 * ten of each per hour caps a single account at roughly $0.026 an hour against
 * the free plan's $1 a month.
 */
const LIMITS: Record<AiRoute, Limit> = {
  resume_extract: { windowSeconds: 3600, max: 10 },
  resume_generate: { windowSeconds: 3600, max: 10 },
  /**
   * Counts SEARCHES, not listings: one search scores all ten of its results in a
   * single batched model call, so ten an hour is normally ten billed calls, the
   * same ceiling as the two routes above.
   *
   * The ceiling is twenty in the worst case: `scoreJobs` retries once when a
   * reply leaves jobs unscored, and that retry deliberately does not consume a
   * search — the flakiness is the model's, not the user's. At ~$0.0007 a call
   * that is ~$0.014 an hour per account, and the retry is rare in practice (0 of
   * 10 measured once the tool schema pinned `minItems`).
   *
   * It also caps the Adzuna free-tier quota, which is shared across every user
   * of this app rather than per-account — which is why the check runs before the
   * provider request, not just before the model call.
   */
  agent_find: { windowSeconds: 3600, max: 10 },
  /**
   * Counts RUNS, per rolling day rather than per hour, because a run is the
   * dearest thing in the app. One run is a Browserbase session plus 6–8
   * flash-lite calls while browsing (each `extract()` is two) and one synthesis
   * call, also on flash-lite (`SYNTHESIS_MODEL` in `agent/research.ts`):
   * ~$0.006–0.009, about ten searches' worth. At ten an hour one
   * account could spend the month's $1 in about eleven hours; fifteen a day caps
   * it at ~$0.14 a day, and bounds the Browserbase plan's browser hours too.
   *
   * A real user researches the handful of jobs they mean to apply to. Internal
   * retries (a 429 inside the bridge, the one synthesis retry) never consume a
   * run, for the same reason `agent_find`'s scoring retry does not.
   */
  agent_research: { windowSeconds: 86_400, max: 15 },
};

/**
 * `reason` tells an exhausted allowance from a reservation that could not be
 * verified (`reserveAiCall` with `onStoreError: "deny"`). Both carry
 * `retryAfterSeconds`, so a caller that only phrases a retry time still works;
 * for `store_error` it is a nominal short wait, not a measured one.
 */
export type AiRateLimitVerdict =
  | { allowed: true }
  | { allowed: false; reason: "over_limit" | "store_error"; retryAfterSeconds: number };

/** What a denied-on-store-error verdict asks the user to wait. Nominal. */
const STORE_ERROR_RETRY_SECONDS = 60;

export type ReserveAiCallOptions = {
  /**
   * What a failed `ai_usage` read or insert means. "allow" (the default) keeps
   * the feature up while the bookkeeping is down; "deny" is for a route dear
   * enough that an unmetered call costs more than a refused one.
   */
  onStoreError?: "allow" | "deny";
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Whether this user may make another billed call to this route right now.
 *
 * One round trip: PostgREST returns the exact count alongside the rows, so the
 * `limit(1)` on an ascending order gives both "how many in the window" and "the
 * oldest one in it" — and the oldest is what determines when a slot frees up.
 *
 * **Fails open.** If the count query itself fails, the call is allowed and the
 * error is logged. A cost guard that takes the feature down whenever its own
 * bookkeeping hiccups is worse than one that occasionally lets a call through,
 * and the failure is loud enough to notice.
 */
export async function checkAiRateLimit(
  insforge: InsforgeServerClient,
  userId: string,
  route: AiRoute,
): Promise<AiRateLimitVerdict> {
  const limit = LIMITS[route];
  const windowStartMs = Date.now() - limit.windowSeconds * 1000;

  const { data, error, count } = await insforge.database
    .from("ai_usage")
    .select("created_at", { count: "exact" })
    .eq("user_id", userId)
    .eq("route", route)
    .gte("created_at", new Date(windowStartMs).toISOString())
    .order("created_at", { ascending: true })
    .limit(1);

  if (error) {
    console.error("[ai-rate-limit] count failed, allowing the call", error);
    return { allowed: true };
  }

  if ((count ?? 0) < limit.max) {
    return { allowed: true };
  }

  const rows: unknown = data;
  const oldest = Array.isArray(rows) ? rows[0] : undefined;
  const oldestMs =
    isRecord(oldest) && typeof oldest.created_at === "string"
      ? Date.parse(oldest.created_at)
      : Number.NaN;

  // The window is rolling, so the next slot opens one window after the oldest
  // call in it. Falling back to the window edge keeps the number sane if the
  // timestamp is missing or unparseable.
  const freesUpAtMs =
    (Number.isNaN(oldestMs) ? windowStartMs : oldestMs) +
    limit.windowSeconds * 1000;

  return {
    allowed: false,
    reason: "over_limit",
    retryAfterSeconds: Math.max(1, Math.ceil((freesUpAtMs - Date.now()) / 1000)),
  };
}

/**
 * Records the call FIRST, then confirms it is one of the first `max` calls in
 * the window — closing the gap a count-then-insert pair leaves open.
 *
 * With check-then-record, requests fired together all read a count under the
 * limit and all proceed: twenty simultaneous research requests from devtools
 * would all have run. Here every request inserts, then reads the window's first
 * `max` rows ordered by (created_at, id) — an order every reader agrees on — and
 * proceeds only if its own row is among them. So at most `max` ever proceed.
 *
 * The loser's row stays: there is no delete policy on `ai_usage` (a limit a
 * user could clear is not a limit), so losing a race costs that one unit until
 * it ages out of the window. Run `checkAiRateLimit` first, so the ordinary
 * over-limit request is still refused without writing anything.
 *
 * Call it before ANY billed work — the provider request, the download that
 * feeds the model, the first model call — not merely before the model: every
 * step after it is something a loop against the endpoint would otherwise get
 * for free. The cost is incurred whether or not the result is usable, so
 * attempts are what the limit counts.
 *
 * Fails open on its own errors by default, like the check; pass
 * `{ onStoreError: "deny" }` to fail closed instead.
 */
export async function reserveAiCall(
  insforge: InsforgeServerClient,
  userId: string,
  route: AiRoute,
  options?: ReserveAiCallOptions,
): Promise<AiRateLimitVerdict> {
  const limit = LIMITS[route];
  const denyOnStoreError = options?.onStoreError === "deny";
  const storeErrorVerdict: AiRateLimitVerdict = denyOnStoreError
    ? { allowed: false, reason: "store_error", retryAfterSeconds: STORE_ERROR_RETRY_SECONDS }
    : { allowed: true };
  const storeErrorOutcome = denyOnStoreError ? "refusing" : "allowing";

  const { data: inserted, error: insertError } = await insforge.database
    .from("ai_usage")
    .insert([{ user_id: userId, route }])
    .select("id");

  const insertedRows: unknown = inserted;
  const ownRow = Array.isArray(insertedRows) ? insertedRows[0] : undefined;
  const ownId = isRecord(ownRow) && typeof ownRow.id === "string" ? ownRow.id : null;

  if (insertError || ownId === null) {
    console.error(
      `[ai-rate-limit] could not reserve the call, ${storeErrorOutcome} it`,
      insertError,
    );
    return storeErrorVerdict;
  }

  const windowStartMs = Date.now() - limit.windowSeconds * 1000;
  const { data, error } = await insforge.database
    .from("ai_usage")
    .select("id, created_at")
    .eq("user_id", userId)
    .eq("route", route)
    .gte("created_at", new Date(windowStartMs).toISOString())
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(limit.max);

  if (error) {
    console.error(
      `[ai-rate-limit] reservation check failed, ${storeErrorOutcome} the call`,
      error,
    );
    return storeErrorVerdict;
  }

  const rows: unknown[] = Array.isArray(data) ? data : [];
  if (rows.some((row) => isRecord(row) && row.id === ownId)) {
    return { allowed: true };
  }

  const oldest = rows[0];
  const oldestMs =
    isRecord(oldest) && typeof oldest.created_at === "string"
      ? Date.parse(oldest.created_at)
      : Number.NaN;
  const freesUpAtMs =
    (Number.isNaN(oldestMs) ? windowStartMs : oldestMs) + limit.windowSeconds * 1000;

  return {
    allowed: false,
    reason: "over_limit",
    retryAfterSeconds: Math.max(1, Math.ceil((freesUpAtMs - Date.now()) / 1000)),
  };
}

/**
 * "in about 12 minutes" — user-facing, so no bare second counts.
 *
 * Hours from 120 minutes up: `agent_research`'s window is a day, and "in about
 * 1380 minutes" is not an answer. The hourly routes never reach that branch, so
 * their messages are unchanged.
 */
export function retryAfterPhrase(seconds: number): string {
  if (seconds < 60) {
    return "in less than a minute";
  }
  if (seconds >= 7200) {
    return `in about ${Math.round(seconds / 3600)} hours`;
  }
  const minutes = Math.ceil(seconds / 60);
  return `in about ${minutes} minute${minutes === 1 ? "" : "s"}`;
}
