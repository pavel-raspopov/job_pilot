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

const bodySchema = z.object({ jobId: z.string() });

function fail(error: string): NextResponse {
  return NextResponse.json<ResearchActionResult>({ success: false, error });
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

    // Charged as the run starts: the browser session and the browsing calls
    // cost money whether or not a dossier comes out of them. Reserved rather
    // than recorded, so requests fired together cannot all slip under the
    // limit — see `reserveAiCall`.
    const reservation = await reserveAiCall(insforge, userId, AI_ROUTE.agentResearch);
    if (!reservation.allowed) {
      return fail(
        `${RATE_LIMIT_ERROR} Please try again ${retryAfterPhrase(reservation.retryAfterSeconds)}.`,
      );
    }

    const dossier = await researchCompany({ job, profile, startedAt, browserbaseApiKey });
    if (dossier === null) {
      return fail(RESEARCH_ERROR);
    }

    const { error: saveError } = await insforge.database
      .from("jobs")
      .update({ company_research: dossier })
      .eq("id", jobId)
      .eq("user_id", userId);

    if (saveError) {
      // Not returned: the response must not show a dossier a reload would not.
      console.error("[api/agent/research] could not save the dossier", saveError);
      return fail(SERVICE_ERROR);
    }

    recordResearched(userId, jobId, job.company);
    revalidatePath(`/find-jobs/${jobId}`);

    return NextResponse.json<ResearchActionResult>({ success: true, dossier });
  } catch (error) {
    console.error("[api/agent/research] unexpected", error);
    return fail(SERVICE_ERROR);
  }
}
