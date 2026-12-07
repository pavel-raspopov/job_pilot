import { after, NextResponse, type NextRequest } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { researchCompany } from "@/agent/research";
import {
  AI_ROUTE,
  checkAiRateLimit,
  reserveAiCall,
  retryAfterPhrase,
} from "@/lib/ai-rate-limit";
import { browserbaseEnv, openRouterEnv } from "@/lib/env";
import { createInsforgeServer } from "@/lib/insforge-server";
import { parseJobRow } from "@/lib/parse-job";
import { parseProfileRow } from "@/lib/parse-profile";
import { getPostHogClient } from "@/lib/posthog-server";
import type { ResearchActionResult } from "@/types";

/**
 * Company research for one saved job.
 *
 * The dearest route in the app: one Browserbase session plus 6–8 browsing
 * calls and one synthesis call to the model. The run keeps its own
 * clock (`agent/research.ts`): browsing stops at 75 s and synthesis must end by
 * 115 s, so the response always lands inside this `maxDuration`. The route
 * waits for every browser-side model call — Stagehand runs them in this
 * process — so the old note that "Browserbase runs independently" does not
 * apply here.
 */
export const maxDuration = 120;

const AUTH_ERROR = "You must be signed in to research a company.";
/** One message for a malformed id, an unknown id and another user's job. */
const NOT_FOUND_ERROR = "That job could not be found.";
const NO_PROFILE_ERROR = "Save your profile before researching a company.";
const INCOMPLETE_PROFILE_ERROR =
  "Add your job title and skills to your profile before researching a company.";
const UNAVAILABLE_ERROR = "Company research is unavailable right now.";
const RATE_LIMIT_ERROR = "You have used today's company research allowance.";
const RESEARCH_ERROR = "Company research failed. Please try again.";
const SERVICE_ERROR = "Could not complete company research. Please try again.";
const IN_PROGRESS_ERROR = "Research is already running for this job.";

/**
 * How old a `research_started_at` claim must be before another request may
 * take it over. A run cannot outlive `maxDuration`, so a claim older than that
 * belongs to a function the platform killed before its `finally` ran; the
 * extra minute covers clock skew between this server and the database.
 */
const LOCK_STALE_MS = (maxDuration + 60) * 1000;

const bodySchema = z.object({ jobId: z.string() });

function fail(error: string, status = 200): NextResponse {
  return NextResponse.json<ResearchActionResult>({ success: false, error }, { status });
}

type InsforgeServerClient = Awaited<ReturnType<typeof createInsforgeServer>>;

/**
 * Releases this request's claim on the job. Matched on the claim's own time,
 * so a request whose claim went stale and was taken over can never clear the
 * newer one. Never throws: a release that fails only leaves the claim to go
 * stale, which blocks this one job for `LOCK_STALE_MS` and nothing else.
 */
async function releaseResearchLock(
  insforge: InsforgeServerClient,
  userId: string,
  jobId: string,
  claimedAt: string,
): Promise<void> {
  try {
    const { error } = await insforge.database
      .from("jobs")
      .update({ research_started_at: null })
      .eq("id", jobId)
      .eq("user_id", userId)
      .eq("research_started_at", claimedAt);
    if (error) {
      console.error("[api/agent/research] could not release the research lock", error);
    }
  } catch (error) {
    console.error("[api/agent/research] could not release the research lock", error);
  }
}

/** Longest the post-response flush may hold the function open. */
const ANALYTICS_FLUSH_MAX_MS = 10_000;

/**
 * `company_researched`, flushed in `after()` — once the response has gone.
 *
 * Not awaited before responding: posthog-node's defaults (10 s per request,
 * 3 retries 3 s apart) let a hanging ingest hold the request ~49 s, which on
 * an 80 s run crossed `maxDuration` and lost the response for a dossier that
 * was already saved. `after()` still runs inside `maxDuration`, so a serverless
 * function is not frozen before the event leaves, and the bound keeps it from
 * lingering. Never throws — analytics must not fail a run whose dossier is saved.
 */
function recordResearched(userId: string, jobId: string, company: string | null): void {
  try {
    const client = getPostHogClient();
    if (!client) {
      return;
    }
    client.capture({
      distinctId: userId,
      event: "company_researched",
      properties: { userId, jobId, company },
    });
    after(async () => {
      try {
        await Promise.race([
          client.flush(),
          new Promise<void>((resolve) => setTimeout(resolve, ANALYTICS_FLUSH_MAX_MS)),
        ]);
      } catch (error) {
        console.error("[api/agent/research] analytics flush failed", error);
      }
    });
  } catch (error) {
    console.error("[api/agent/research] analytics capture failed", error);
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const startedAt = Date.now();

  try {
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return fail(NOT_FOUND_ERROR);
    }

    const parsedBody = bodySchema.safeParse(rawBody);
    // Validated before any query: a malformed uuid sent to PostgREST comes back
    // as an error, which would read as a service failure instead of not found.
    const jobIdCheck = z.uuid().safeParse(parsedBody.success ? parsedBody.data.jobId : undefined);
    if (!jobIdCheck.success) {
      return fail(NOT_FOUND_ERROR);
    }
    const jobId = jobIdCheck.data;

    const insforge = await createInsforgeServer();
    const { data: userData, error: authError } = await insforge.auth.getCurrentUser();
    const userId = userData?.user?.id ?? null;

    if (authError || !userId) {
      return fail(AUTH_ERROR);
    }

    // Both filters, and RLS behind them: another user's id returns no row, the
    // same as an unknown one.
    const { data: jobRows, error: jobError } = await insforge.database
      .from("jobs")
      .select("*")
      .eq("id", jobId)
      .eq("user_id", userId)
      .limit(1);

    if (jobError) {
      console.error("[api/agent/research] could not load the job", jobError);
      return fail(SERVICE_ERROR);
    }
    const jobRow: unknown = Array.isArray(jobRows) ? jobRows[0] : undefined;
    if (jobRow === undefined) {
      return fail(NOT_FOUND_ERROR);
    }
    const job = parseJobRow(jobRow);
    if (job === null) {
      console.error("[api/agent/research] the job row is malformed");
      return fail(SERVICE_ERROR);
    }

    const { data: profileRows, error: profileError } = await insforge.database
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .limit(1);

    if (profileError) {
      console.error("[api/agent/research] could not load the profile", profileError);
      return fail(SERVICE_ERROR);
    }
    const profileRow: unknown = Array.isArray(profileRows) ? profileRows[0] : undefined;
    const profile = profileRow === undefined ? null : parseProfileRow(profileRow);

    if (profile === null) {
      return fail(NO_PROFILE_ERROR);
    }
    // The same light gate as a search: the briefing needs skills or a title.
    if (profile.skills.length === 0 && !profile.current_title) {
      return fail(INCOMPLETE_PROFILE_ERROR);
    }

    // A missing key is a configuration fault, not the user's: refused before
    // anything is charged, and without throwing on unrelated routes (the keys
    // are read only here, never at module load). Both are needed: Browserbase
    // for the browser, OpenRouter for every model call in the run. The logs
    // name the variable only, never a value.
    let browserbaseApiKey: string;
    try {
      browserbaseApiKey = browserbaseEnv().BROWSERBASE_API_KEY;
    } catch (error) {
      console.error("[api/agent/research] Browserbase is not configured", error);
      return fail(UNAVAILABLE_ERROR);
    }
    try {
      openRouterEnv();
    } catch (error) {
      console.error("[api/agent/research] OpenRouter is not configured", error);
      return fail(UNAVAILABLE_ERROR);
    }

    // ---- everything below this line is billed ----------------------------

    const verdict = await checkAiRateLimit(insforge, userId, AI_ROUTE.agentResearch);
    if (!verdict.allowed) {
      return fail(
        `${RATE_LIMIT_ERROR} Please try again ${retryAfterPhrase(verdict.retryAfterSeconds)}.`,
      );
    }

    // One run per job at a time. Without it, two tabs (or a double POST) on the
    // same job each opened a billed browser session, each took an allowance
    // unit, both fired `company_researched`, and the later save silently won.
    // Claimed before the allowance is reserved, so the loser is not charged.
    // A conditional UPDATE is atomic in Postgres: of two requests racing here,
    // exactly one gets its row back.
    //
    // Two UPDATEs (free, then stale) rather than one with `.or()`: InsForge's
    // records API rejects ANY `or=` filter on a PATCH with 42703 "column …
    // does not exist", even for columns that have always existed (measured
    // 2026-12-07; GET with the same filter works). Splitting keeps the claim
    // atomic: each statement only matches a free or a stale lock, so after one
    // request claims, the other's second statement sees a fresh lock.
    const claimedAt = new Date().toISOString();
    const staleBefore = new Date(Date.now() - LOCK_STALE_MS).toISOString();
    const claimWhere = (condition: "free" | "stale") => {
      const query = insforge.database
        .from("jobs")
        .update({ research_started_at: claimedAt })
        .eq("id", jobId)
        .eq("user_id", userId);
      return (
        condition === "free"
          ? query.is("research_started_at", null)
          : query.lt("research_started_at", staleBefore)
      ).select("id");
    };
    let { data: claimedRows, error: claimError } = await claimWhere("free");
    if (!claimError && Array.isArray(claimedRows) && claimedRows.length === 0) {
      ({ data: claimedRows, error: claimError } = await claimWhere("stale"));
    }

    if (claimError) {
      // The SDK error serialises as {} in the log; its fields do not.
      console.error("[api/agent/research] could not claim the research lock", claimError.message, claimError.code ?? "");
      return fail(SERVICE_ERROR);
    }
    if (!Array.isArray(claimedRows) || claimedRows.length === 0) {
      // The job was read above, so no row back means another run holds it.
      // (A job deleted in between lands here too; a retry reports not found.)
      return fail(IN_PROGRESS_ERROR, 409);
    }

    try {
      // Charged as the run starts: the browser session and the browsing calls
      // cost money whether or not a dossier comes out of them. Reserved rather
      // than recorded, so requests fired together cannot all slip under the
      // limit — see `reserveAiCall`. Fails closed: this is the dearest route,
      // so a usage store that cannot be written must not let runs through
      // uncounted.
      const reservation = await reserveAiCall(insforge, userId, AI_ROUTE.agentResearch, {
        onStoreError: "deny",
      });
      if (!reservation.allowed) {
        // A usage store that failed is not the user's allowance running out.
        if (reservation.reason === "store_error") {
          return fail(UNAVAILABLE_ERROR);
        }
        return fail(
          `${RATE_LIMIT_ERROR} Please try again ${retryAfterPhrase(reservation.retryAfterSeconds)}.`,
        );
      }

      const dossier = await researchCompany({ job, profile, startedAt, browserbaseApiKey });
      if (dossier === null) {
        return fail(RESEARCH_ERROR);
      }

      const { data: savedRows, error: saveError } = await insforge.database
        .from("jobs")
        .update({ company_research: dossier })
        .eq("id", jobId)
        .eq("user_id", userId)
        .select("id");

      if (saveError) {
        // Not returned: the response must not show a dossier a reload would not.
        console.error("[api/agent/research] could not save the dossier", saveError);
        return fail(SERVICE_ERROR);
      }
      if (!Array.isArray(savedRows) || savedRows.length === 0) {
        // The job was deleted while the run was in flight: nothing was saved,
        // so nothing is shown and `company_researched` does not fire.
        return fail(NOT_FOUND_ERROR);
      }

      recordResearched(userId, jobId, job.company);
      revalidatePath(`/find-jobs/${jobId}`);

      return NextResponse.json<ResearchActionResult>({ success: true, dossier });
    } finally {
      await releaseResearchLock(insforge, userId, jobId, claimedAt);
    }
  } catch (error) {
    console.error("[api/agent/research] unexpected", error);
    return fail(SERVICE_ERROR);
  }
}
