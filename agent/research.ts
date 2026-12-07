import { z } from "zod";
import { skillKey } from "@/agent/matcher";
import { createAiClient } from "@/lib/ai-client";
import {
  isRateLimited,
  newBridgeStats,
  openBrowser,
  searchWeb,
  type BridgeStats,
  type GatewayClient,
  type SearchResult,
} from "@/lib/stagehand";
import type { CompanyDossier, Job, Profile } from "@/types";

/**
 * Company research: find the company's own website, read it, and write a
 * dossier for this candidate and this role.
 *
 * The pure helpers below decide everything that does not need a browser or a
 * model — which name to search for, which site belongs to the company, which
 * links are worth reading, what counts as "nothing found", and which
 * technologies the company actually names. They are pure so the planning
 * measurements (2026-10-23) can be replayed against them in a harness.
 */

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

/**
 * Trailing legal and corporate words, stripped repeatedly so "Judge Group, Inc."
 * becomes "Judge". "Group" and "Holdings" are included because a domain almost
 * never carries them (cayuse.com, not cayuseholdings.com).
 */
const LEGAL_SUFFIX =
  /[\s,.]+(inc|llc|l\.l\.c|ltd|limited|corp|corporation|co|company|plc|gmbh|group|holdings)\.?$/i;

/** The company name without legal suffixes, as written. */
export function cleanCompanyName(name: string): string {
  let cleaned = name.trim();
  for (let previous = ""; previous !== cleaned; ) {
    previous = cleaned;
    cleaned = cleaned.replace(LEGAL_SUFFIX, "").trim();
  }
  return cleaned;
}

/**
 * The name as a domain label: "Jenner & Block" → "jennerandblock",
 * "Bill.com" → "billcom", "J.P. Morgan" → "jpmorgan".
 */
export function companySlug(name: string): string {
  return cleanCompanyName(name)
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]/g, "");
}

const NAME_STOP_WORDS = new Set(["the", "and", "of", "inc", "llc", "com", "www"]);

/** Distinct words of three or more characters, for matching a page to a name. */
export function nameTokens(name: string): string[] {
  const words = cleanCompanyName(name)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 3 && !NAME_STOP_WORDS.has(word));
  return [...new Set(words)];
}

// ---------------------------------------------------------------------------
// Finding the site
// ---------------------------------------------------------------------------

/**
 * Hosts that are about companies rather than the company's own site: job
 * boards, applicant tracking systems, directories and social networks. A
 * search for "<company> official website" returns these often enough that the
 * first result cannot simply be trusted.
 */
const AGGREGATOR_HOSTS = [
  "adzuna",
  "linkedin.com",
  "indeed.com",
  "glassdoor",
  "ziprecruiter.com",
  "monster.com",
  "simplyhired.com",
  "careerbuilder.com",
  "dice.com",
  "builtin.com",
  "wellfound.com",
  "angel.co",
  "lever.co",
  "greenhouse.io",
  "myworkdayjobs.com",
  "smartrecruiters.com",
  "ashbyhq.com",
  "wikipedia.org",
  "crunchbase.com",
  "bloomberg.com",
  "zoominfo.com",
  "pitchbook.com",
  "cbinsights.com",
  "craft.co",
  "owler.com",
  "comparably.com",
  "dnb.com",
  "rocketreach.co",
  "apollo.io",
  "facebook.com",
  "instagram.com",
  "twitter.com",
  "x.com",
  "youtube.com",
  "reddit.com",
  "yelp.com",
  "bbb.org",
];

function hostOf(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:"
      ? parsed.hostname.toLowerCase()
      : null;
  } catch {
    return null;
  }
}

function hostMatches(host: string, entry: string): boolean {
  return entry.includes(".")
    ? host === entry || host.endsWith(`.${entry}`)
    : host.split(".").includes(entry);
}

export function isAggregatorHost(host: string): boolean {
  return AGGREGATOR_HOSTS.some((entry) => hostMatches(host, entry));
}

/** Two-part public suffixes common enough to matter for "same site". */
const TWO_PART_SUFFIXES = new Set(["co.uk", "com.au", "co.jp", "com.br", "co.in", "co.nz"]);

/** "jobs.stripe.com" → "stripe.com"; "shop.example.co.uk" → "example.co.uk". */
export function registrableDomain(host: string): string {
  const labels = host.toLowerCase().split(".");
  const lastTwo = labels.slice(-2).join(".");
  return TWO_PART_SUFFIXES.has(lastTwo) ? labels.slice(-3).join(".") : lastTwo;
}

/**
 * Whether the page's name evidence points at this company.
 *
 * Strict on purpose. Any one of:
 * - the site's own label is the slug (Allen Control Systems' title is just
 *   "ACS", but its host is allencontrolsystems.com);
 * - the slug occurs in the host, title or site name ("J.P. Morgan Poland");
 * - a name of two or more words has every word present as a WHOLE word.
 *
 * Words are matched whole and only for multi-word names: matching substrings
 * let "Avoca AI" (one word, "avoca") claim avocados.com, and matching any one
 * word would let "Allen Control Systems" claim any page titled "… Systems".
 */
export function namesCompany(
  companyName: string,
  evidence: { host: string; title: string; siteName: string },
): boolean {
  const slug = companySlug(companyName);
  const tokens = nameTokens(companyName);
  const hostKey = skillKey(registrableDomain(evidence.host).split(".")[0] ?? "");
  const allKey = skillKey(`${evidence.host} ${evidence.title} ${evidence.siteName}`);

  if (slug.length > 0 && hostKey === slug) {
    return true;
  }
  if (slug.length >= 3 && allKey.includes(slug)) {
    return true;
  }
  if (tokens.length < 2) {
    return false;
  }
  const words = new Set(
    `${evidence.host} ${evidence.title} ${evidence.siteName}`.toLowerCase().split(/[^a-z0-9]+/),
  );
  return tokens.every((token) => words.has(token));
}

/** The best search result to check first, or null. */
export function pickSearchCandidate(
  companyName: string,
  results: { title: string; url: string }[],
): string | null {
  for (const result of results) {
    const host = hostOf(result.url);
    if (host === null || isAggregatorHost(host)) {
      continue;
    }
    if (namesCompany(companyName, { host, title: result.title, siteName: "" })) {
      return `https://${host}/`;
    }
  }
  return null;
}

/** The plan's fallback: `https://www.<slug>.com`, or null for a name with no letters. */
export function guessedDomain(companyName: string): string | null {
  const slug = companySlug(companyName);
  return slug.length > 0 ? `https://www.${slug}.com/` : null;
}

const PARKING_HOSTS = [
  "sedo.com",
  "sedoparking.com",
  "dan.com",
  "afternic.com",
  "godaddy.com",
  "hugedomains.com",
  "bodis.com",
  "parkingcrew.net",
  "above.com",
  "undeveloped.com",
];

const FOR_SALE_TEXT =
  /(this|the) domain (name )?(is|may be|might be) for sale|buy this domain|domain (is )?for sale|parked (free|domain)|domain parking|this domain has been registered/i;

/**
 * A parked or for-sale page. Measured: www.billcom.com redirects to a
 * `ww16.` parking host whose title still contains "billcom", so the name check
 * alone would have accepted it.
 */
export function isParkedPage(page: { host: string; text: string }): boolean {
  if (/^ww\d+\./.test(page.host)) {
    return true;
  }
  if (PARKING_HOSTS.some((entry) => hostMatches(page.host, entry))) {
    return true;
  }
  return FOR_SALE_TEXT.test(page.text);
}

export type OwnershipVerdict = "owned" | "parked" | "not_owned";

/** The ownership check's decision for one loaded page. */
export function judgeOwnership(
  companyName: string,
  page: { url: string; title: string; siteName: string; text: string },
): OwnershipVerdict {
  const host = hostOf(page.url);
  if (host === null) {
    return "not_owned";
  }
  if (isParkedPage({ host, text: page.text })) {
    return "parked";
  }
  if (isAggregatorHost(host)) {
    return "not_owned";
  }
  return namesCompany(companyName, { host, title: page.title, siteName: page.siteName })
    ? "owned"
    : "not_owned";
}

// ---------------------------------------------------------------------------
// Reading the site
// ---------------------------------------------------------------------------

export type LinkKind = "about" | "engineering" | "blog" | "product";

/** Reading preference: what the company says about itself comes first. */
export const LINK_KIND_ORDER: readonly LinkKind[] = ["about", "engineering", "blog", "product"];

const LINK_KIND_PATTERNS: [LinkKind, RegExp][] = [
  ["about", /\b(about|company|mission|who-we-are|our-story)\b/i],
  ["engineering", /\b(engineering|tech|technology|developers?)\b/i],
  ["blog", /\b(blog|news|press|stories)\b/i],
  ["product", /\b(products?|platform|solutions?)\b/i],
];

/**
 * `decodeURIComponent`, or the input when it is not valid percent-encoding.
 * A real homepage link such as `/100%-remote` throws `URIError`, and one bad
 * link must not cost the run its research (it did, before this guard).
 */
function safeDecode(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/** Careers and job pages say little about how the company works; never read. */
const SKIPPED_LINK = /\b(careers?|jobs?|join-us|login|sign-?in|sign-?up|pricing|contact|legal|privacy|terms)\b/i;

/**
 * Up to `max` same-site pages worth reading, in `LINK_KIND_ORDER`.
 *
 * Chosen here and not by the model. Measured in planning: asked to return
 * links, the model returned element ids, and typed as URLs one non-link pick
 * failed the whole homepage extract (3 of 7 runs). Reading the page's own
 * anchors cannot fail that way.
 */
export function pickSubpages(
  homepageUrl: string,
  anchors: { href: string; text: string }[],
  max = 3,
): { url: string; kind: LinkKind }[] {
  const homeHost = hostOf(homepageUrl);
  if (homeHost === null) {
    return [];
  }
  const site = registrableDomain(homeHost);
  const homeKey = new URL(homepageUrl).origin + new URL(homepageUrl).pathname.replace(/\/$/, "");

  const firstOfKind = new Map<LinkKind, string>();
  for (const anchor of anchors) {
    let parsed: URL;
    try {
      parsed = new URL(anchor.href);
    } catch {
      continue;
    }
    const host = hostOf(parsed.href);
    if (host === null || registrableDomain(host) !== site) {
      continue;
    }
    const key = parsed.origin + parsed.pathname.replace(/\/$/, "");
    if (key === homeKey || key === parsed.origin) {
      continue;
    }
    const path = safeDecode(parsed.pathname);
    if (SKIPPED_LINK.test(path) || SKIPPED_LINK.test(anchor.text)) {
      continue;
    }
    const kind = LINK_KIND_PATTERNS.find(
      ([, pattern]) => pattern.test(path) || pattern.test(anchor.text),
    )?.[0];
    if (kind !== undefined && !firstOfKind.has(kind)) {
      firstOfKind.set(kind, key);
    }
  }

  return LINK_KIND_ORDER.flatMap((kind) => {
    const url = firstOfKind.get(kind);
    return url === undefined ? [] : [{ url, kind }];
  }).slice(0, max);
}

/**
 * Whether an extracted value says nothing. Measured: Robert Half's homepage
 * extract returned the STRING "null" for what the company does, which a plain
 * emptiness check reads as content.
 */
export function isBlankValue(value: string | null | undefined): boolean {
  if (value === null || value === undefined) {
    return true;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 || /^(null|n\/a|none|undefined|unknown)$/i.test(trimmed);
}

// ---------------------------------------------------------------------------
// Grounding
// ---------------------------------------------------------------------------

/**
 * Keeps only tech-stack entries the research or the posting actually names.
 *
 * Measured: with the prompt already telling it not to, gemini-2.5-flash (the
 * synthesis model until 2026-12-07) copied the candidate's matched skills into
 * the company's tech stack on 2 of 2 Tetrate runs — a company whose excerpt
 * names no technology at all. So the check is in code, compared with the
 * matcher's own `skillKey` normalisation, and does not depend on which model
 * writes the dossier.
 *
 * Only removes. An entry is kept when its key equals the key of a run of one
 * to `MAX_TERM_WORDS` consecutive WHOLE words of the text — so "Envoy AI
 * Gateway", "Node.js" and "CI/CD" match, and "React" no longer matches inside
 * "actively", nor "Rust" inside "Trusted", nor "AWS" inside "laws" (a
 * substring check over the squashed text let all three through).
 */
export function filterTechStack(techStack: string[], groundingText: string): string[] {
  const terms = groundedTerms(groundingText);
  return techStack.filter((entry) => {
    const key = skillKey(entry);
    return key.length > 0 && terms.has(key);
  });
}

/** Longest technology name, in words, the grounding check recognises. */
const MAX_TERM_WORDS = 6;

/** Word separators. Hyphens and slashes split too, so "Envoy-based" names Envoy. */
const WORD_SEPARATOR = /[\s,;:!?()[\]{}"“”'‘|/\\-]+/;

/** Every key of 1–`MAX_TERM_WORDS` consecutive words of the text. */
function groundedTerms(text: string): Set<string> {
  const words = text
    .split(WORD_SEPARATOR)
    // "React's" names React.
    .map((word) => skillKey(word.replace(/[’']s$/i, "")))
    .filter((key) => key.length > 0);
  const terms = new Set<string>();
  for (let start = 0; start < words.length; start += 1) {
    let joined = "";
    for (let end = start; end < Math.min(words.length, start + MAX_TERM_WORDS); end += 1) {
      joined += words[end];
      terms.add(joined);
    }
  }
  return terms;
}

// ---------------------------------------------------------------------------
// The run
// ---------------------------------------------------------------------------

/**
 * The run's clock, measured from the request's start. The route allows 120 s
 * (`maxDuration`); browsing stops at 75 s so synthesis always has at least 40 s
 * and the save has 5. Each browsing step starts only if its minimum fits
 * before the deadline.
 *
 * Measured over Browserbase on 2026-10-23, five full runs: opening ~4.9 s
 * every time (it uploads the Stagehand extension), lookup 2.5–6.6 s, a
 * homepage or sub-page 5–10 s, synthesis 3.8–7.5 s; totals 32.8–55.2 s, and
 * 80.6 s when an upstream 429 burst stretched a homepage to 29 s. Browsing
 * twice overran 75 s by ~1.3 s (a step's last RPC), which the synthesis
 * window absorbs. The constants stand: the worst total left ~40 s spare.
 */
export const BROWSE_DEADLINE_MS = 75_000;
export const SYNTHESIS_DEADLINE_MS = 115_000;
/** A failed first synthesis is retried only with this much time left. */
export const SYNTHESIS_RETRY_MIN_MS = 20_000;
/** The pause before retrying a synthesis that failed on an upstream 429. */
const SYNTHESIS_RATE_LIMIT_PAUSE_MS = 5_000;

const STEP_MIN_MS = {
  open: 10_000,
  search: 5_000,
  ownership: 8_000,
  homepage: 15_000,
  subpage: 12_000,
} as const;

/** Upper bounds per step, so one slow site cannot eat the whole budget. */
const SEARCH_MAX_MS = 10_000;
const OWNERSHIP_GOTO_MAX_MS = 15_000;
const SUBPAGE_GOTO_MAX_MS = 15_000;

/** The Browserbase session's own expiry, in seconds (the SDK minimum is 60). */
export const SESSION_EXPIRY_SECONDS = 120;

/** How long the run waits for the browser to close; live closes took ~1 s. */
const CLOSE_MAX_MS = 5_000;

const MAX_OWNERSHIP_CHECKS = 2;

/**
 * gemini-2.5-flash until OpenRouter retired it (404) on 2026-12-07; 3.5
 * flash-lite costs the same per token and wrote a dossier on the first attempt
 * in the live check that day.
 */
const SYNTHESIS_MODEL = "google/gemini-3.5-flash-lite";
const SYNTHESIS_TEMPERATURE = 0.4;
/** Measured on gemini-2.5-flash: replies were 516–899 tokens; 800 would have cut off 5 of 6. */
const SYNTHESIS_MAX_TOKENS = 2048;

const HOMEPAGE_INSTRUCTION =
  "This is a company's homepage. Capture what the company actually does, who it's for, and any concrete signals (funding, customers, scale, mission, recent launches). Also judge whether this company is a staffing, recruiting or talent-placement firm that hires on behalf of client employers.";

const HOMEPAGE_SCHEMA = z.object({
  oneLiner: z.string().describe("What the company does in one sentence"),
  productSummary: z.string().describe("What they build/sell and who it's for"),
  signals: z.array(z.string()).describe("Funding, notable customers, scale, mission, recent news"),
  isStaffingOrRecruitingFirm: z
    .boolean()
    .describe("True only if the company's main business is placing candidates with client employers"),
});

const SUBPAGE_INSTRUCTION =
  "Extract substance that helps a candidate understand this company before applying: what they do, their values and how they work, the specific technologies and tools they use, notable projects or customers, and how the team operates. Ignore nav, footers, cookie banners, and generic marketing copy.";

const SUBPAGE_SCHEMA = z.object({
  keyPoints: z.array(z.string()),
  technologies: z.array(z.string()).describe("Specific languages, frameworks, tools, platforms"),
  valuesOrCulture: z.array(z.string()).describe("Stated values, working style, team norms"),
  notable: z.array(z.string()).describe("Customers, funding, scale, projects, awards"),
});

type HomepageResearch = { oneLiner: string; productSummary: string; signals: string[] };
type PageResearch = z.infer<typeof SUBPAGE_SCHEMA>;

type Gathered = {
  homepage: HomepageResearch | null;
  pages: PageResearch[];
  sources: string[];
  postedByRecruiter: boolean;
};

/** The slice of a browser the run uses — what a harness stubs. */
export type ResearchBrowser = {
  /** Navigates; resolves to the HTTP status, or null when there was none. */
  goto(url: string, timeoutMs: number): Promise<number | null>;
  url(): Promise<string>;
  /** The loaded page's name evidence and opening text, for the ownership check. */
  inspect(): Promise<{ url: string; title: string; siteName: string; text: string }>;
  anchors(): Promise<{ href: string; text: string }[]>;
  extract<S extends z.ZodType>(instruction: string, schema: S, timeoutMs: number): Promise<z.infer<S>>;
  close(): Promise<void>;
};

export type ResearchDeps = {
  now(): number;
  /** `retryUntil`: epoch ms of the browsing deadline, which bounds 429 backoff. */
  openBrowser(stats: BridgeStats, retryUntil: number): Promise<ResearchBrowser>;
  search(query: string): Promise<SearchResult[]>;
  synthesisClient(timeoutMs: number): Promise<GatewayClient>;
};

export type ResearchInput = {
  job: Job;
  profile: Profile;
  /** `Date.now()` when the request started; every deadline counts from here. */
  startedAt: number;
  browserbaseApiKey: string;
};

function defaultDeps(apiKey: string): ResearchDeps {
  return {
    now: () => Date.now(),
    openBrowser: async (stats, retryUntil) => {
      const aiClient = await createAiClient();
      const opened = await openBrowser(aiClient, {
        apiKey,
        apiTimeoutSeconds: SESSION_EXPIRY_SECONDS,
        stats,
        retryUntil,
      });
      const { page, stagehand } = opened;
      return {
        // "load", not "domcontentloaded": measured, roberthalf.com renders in
        // the browser — 20 characters of body text at DOMContentLoaded ("Skip
        // To Main Content"), 2,306 at load — so the earlier event made a real
        // homepage read as empty and hid that it is a staffing firm. Not
        // "networkidle", which analytics beacons can hold open indefinitely.
        goto: async (url, timeoutMs) => {
          const response = await page.goto(url, { timeout: timeoutMs, waitUntil: "load" });
          return response === null ? null : response.status();
        },
        url: () => page.url(),
        inspect: () =>
          page.evaluate(() => ({
            url: location.href,
            title: document.title,
            siteName:
              document.querySelector('meta[property="og:site_name"]')?.getAttribute("content") ?? "",
            text: (document.body?.innerText ?? "").slice(0, 2000),
          })),
        anchors: () =>
          page.evaluate(() =>
            Array.from(document.querySelectorAll<HTMLAnchorElement>("a[href]"))
              .slice(0, 500)
              .map((anchor) => ({ href: anchor.href, text: (anchor.textContent ?? "").trim().slice(0, 80) })),
          ),
        extract: async (instruction, schema, timeoutMs) => {
          const result = await stagehand.extract(instruction, schema, { timeout: timeoutMs });
          return result.data;
        },
        close: opened.close,
      };
    },
    search: (query) => searchWeb(apiKey, query, 5),
    synthesisClient: (timeoutMs) => createAiClient(timeoutMs),
  };
}

/**
 * Resolves with the promise's value, or rejects after `ms`. A late value is
 * handed to `onLate` — an opened browser that missed its deadline must still be
 * closed, or its session runs until Browserbase expires it.
 */
function withTimeout<T>(promise: Promise<T>, ms: number, onLate?: (value: T) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      settled = true;
      reject(new Error(`Timed out after ${ms} ms`));
    }, Math.max(0, ms));
    promise.then(
      (value) => {
        if (settled) {
          onLate?.(value);
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** Counts and enums only — never page text, prompt text or profile data. */
type Outcome = {
  company: "present" | "absent";
  siteSource: "search" | "guess" | "none";
  siteHost: string | null;
  searchFailed: boolean;
  browserFailed: boolean;
  closeTimedOut: boolean;
  rejected: { parked: number; unreachable: number; notOwned: number };
  homepage: "read" | "empty" | "failed" | "not_reached";
  pagesRead: number;
  stepFailures: number;
  skippedByDeadline: number;
  postedByRecruiter: boolean;
  bridge: BridgeStats;
  synthesisAttempts: number;
  /** Summed over attempts; the provider reports these, so cost is traceable per run. */
  synthesisTokens: { input: number; output: number };
  techStackFiltered: number;
  /** Per step, for calibrating the deadline constants against real sessions. */
  stepsMs: { open: number; lookup: number; homepage: number; subpages: number[] };
  browseMs: number;
  synthesisMs: number;
};

function hasContent(page: PageResearch): boolean {
  return [page.keyPoints, page.technologies, page.valuesOrCulture, page.notable].some((list) =>
    list.some((item) => !isBlankValue(item)),
  );
}

async function gather(
  browser: ResearchBrowser,
  companyName: string,
  searchResults: SearchResult[],
  outcome: Outcome,
  canStart: (minimumMs: number) => boolean,
  remaining: () => number,
  now: () => number,
  // Written into, not returned: what was gathered before an unexpected throw
  // survives it (the caller catches), instead of the whole run going thin.
  gathered: Gathered,
): Promise<void> {

  const candidates: { url: string; source: "search" | "guess" }[] = [];
  const fromSearch = pickSearchCandidate(companyName, searchResults);
  if (fromSearch !== null) {
    candidates.push({ url: fromSearch, source: "search" });
  }
  const guess = guessedDomain(companyName);
  const guessHost = guess === null ? null : hostOf(guess);
  const searchHost = fromSearch === null ? null : hostOf(fromSearch);
  if (
    guess !== null &&
    guessHost !== null &&
    (searchHost === null || registrableDomain(guessHost) !== registrableDomain(searchHost))
  ) {
    candidates.push({ url: guess, source: "guess" });
  }

  let site: { url: string; source: "search" | "guess" } | null = null;
  const lookupStarted = now();
  for (const candidate of candidates.slice(0, MAX_OWNERSHIP_CHECKS)) {
    if (!canStart(STEP_MIN_MS.ownership)) {
      break;
    }
    try {
      const status = await browser.goto(candidate.url, Math.min(remaining(), OWNERSHIP_GOTO_MAX_MS));
      if (status !== null && status >= 400) {
        outcome.rejected.unreachable += 1;
        continue;
      }
      const page = await browser.inspect();
      const verdict = judgeOwnership(companyName, page);
      if (verdict === "owned") {
        site = { url: page.url, source: candidate.source };
        break;
      }
      if (verdict === "parked") {
        outcome.rejected.parked += 1;
      } else {
        outcome.rejected.notOwned += 1;
      }
    } catch {
      outcome.rejected.unreachable += 1;
    }
  }
  outcome.stepsMs.lookup = now() - lookupStarted;

  if (site === null) {
    return;
  }
  outcome.siteSource = site.source;
  outcome.siteHost = hostOf(site.url);

  if (!canStart(STEP_MIN_MS.homepage)) {
    return;
  }

  let home: z.infer<typeof HOMEPAGE_SCHEMA>;
  const homepageStarted = now();
  try {
    // The ownership check left the browser on the accepted page.
    home = await browser.extract(HOMEPAGE_INSTRUCTION, HOMEPAGE_SCHEMA, remaining());
  } catch {
    outcome.homepage = "failed";
    outcome.stepFailures += 1;
    return;
  } finally {
    outcome.stepsMs.homepage = now() - homepageStarted;
  }

  if (isBlankValue(home.oneLiner) && isBlankValue(home.productSummary)) {
    outcome.homepage = "empty";
    return;
  }

  outcome.homepage = "read";
  gathered.homepage = {
    oneLiner: isBlankValue(home.oneLiner) ? "" : home.oneLiner.trim(),
    productSummary: isBlankValue(home.productSummary) ? "" : home.productSummary.trim(),
    signals: home.signals.filter((signal) => !isBlankValue(signal)),
  };
  gathered.sources.push(site.url);
  gathered.postedByRecruiter = home.isStaffingOrRecruitingFirm;
  outcome.postedByRecruiter = home.isStaffingOrRecruitingFirm;

  // A staffing firm's own pages describe the firm, never the hidden employer.
  if (home.isStaffingOrRecruitingFirm) {
    return;
  }

  let anchors: { href: string; text: string }[] = [];
  try {
    anchors = await browser.anchors();
  } catch {
    outcome.stepFailures += 1;
  }

  for (const subpage of pickSubpages(site.url, anchors)) {
    if (!canStart(STEP_MIN_MS.subpage)) {
      break;
    }
    const subpageStarted = now();
    try {
      const status = await browser.goto(subpage.url, Math.min(remaining(), SUBPAGE_GOTO_MAX_MS));
      if (status !== null && status >= 400) {
        outcome.stepFailures += 1;
        continue;
      }
      const finalUrl = await browser.url();
      if (gathered.sources.includes(finalUrl)) {
        continue;
      }
      const page = await browser.extract(SUBPAGE_INSTRUCTION, SUBPAGE_SCHEMA, remaining());
      if (hasContent(page)) {
        gathered.pages.push(page);
        gathered.sources.push(finalUrl);
        outcome.pagesRead += 1;
      }
    } catch {
      outcome.stepFailures += 1;
    } finally {
      outcome.stepsMs.subpages.push(now() - subpageStarted);
    }
  }

}

// ---------------------------------------------------------------------------
// Synthesis
// ---------------------------------------------------------------------------

const SYSTEM_PROMPT = `You are a sharp career strategist preparing a candidate to apply for a specific role.
You are given (a) research collected from the company's own website, (b) the job posting,
and (c) the candidate's profile. Produce a concise, concrete briefing that gives this
specific candidate an edge for this specific role.

Rules:
- Ground every company claim in the provided research or job posting. Never invent
  funding, customers, headcount, or facts. If research was thin, infer carefully from
  the job posting and say what's inferred.
- The job posting is a 500-character excerpt that ends mid-sentence. Do not claim
  details about the role that are not in the excerpt.
- techStack and culture list only what COMPANY RESEARCH or the job excerpt states.
  The matched and missing skill lists describe the CANDIDATE against the role; they are
  not evidence of the company's stack. Leave a list empty rather than pad it.
- When POSTED BY RECRUITER is yes, the recruiter is not the employer: say the employer
  is not disclosed, never describe the recruiter as the organization in the excerpt, take
  techStack and culture only from the excerpt, and aim smart questions at the recruiter.
- Wording such as "our client", "on behalf of" or "confidential" in the excerpt also
  means the employer is not disclosed, even when POSTED BY RECRUITER is no.
- Be specific to THIS candidate. Connect their actual skills and past work to this
  company's stack, product, and values. No generic advice that would apply to anyone.
- yourEdge, gapsToAddress and interviewPrep may credit the candidate only with skills
  and experience listed under CANDIDATE PROFILE (Skills or Work history). Never credit
  the candidate with a technology because the company uses it.
- Never say the candidate meets the role's requirements unless the excerpt states those
  requirements; say instead how their experience relates to what the company does.
- Turn the candidate's missing skills into a strategy: how to frame the gap honestly
  and what adjacent experience to lean on.
- Talking points and questions must reference real things from the research, the kind
  of detail that signals the candidate did their homework.
- Keep every item tight: one or two sentences. No fluff.`;

const stringList = (description: string) => ({
  type: "array",
  items: { type: "string" },
  description,
});

const DOSSIER_TOOL = {
  type: "function" as const,
  function: {
    name: "record_dossier",
    description: "Record the company briefing for this candidate and role.",
    parameters: {
      type: "object",
      required: [
        "companyOverview",
        "techStack",
        "culture",
        "whyThisRole",
        "yourEdge",
        "gapsToAddress",
        "smartQuestions",
        "interviewPrep",
      ],
      properties: {
        companyOverview: { type: "string", description: "What the company does, grounded in the research" },
        techStack: stringList("Technologies the company's pages or the posting name"),
        culture: stringList("Values and working style the company's pages or the posting state"),
        whyThisRole: { type: "string", description: "Why this role exists, from the posting" },
        yourEdge: stringList("Specific links between THIS candidate and this role"),
        gapsToAddress: stringList("Missing skills reframed as strategy"),
        smartQuestions: stringList("Questions that show real research"),
        interviewPrep: stringList("Topics to prepare for this role"),
      },
    },
  },
};

const trimmedList = z
  .array(z.string())
  .transform((items) => items.map((item) => item.trim()).filter((item) => item.length > 0));

const WRITTEN_SCHEMA = z.object({
  companyOverview: z.string().trim().min(1),
  techStack: trimmedList,
  culture: trimmedList,
  whyThisRole: z.string().trim().min(1),
  yourEdge: trimmedList,
  gapsToAddress: trimmedList,
  smartQuestions: trimmedList,
  interviewPrep: trimmedList,
});

type Written = z.infer<typeof WRITTEN_SCHEMA>;

function buildUserPrompt(job: Job, profile: Profile, gathered: Gathered): string {
  // A staffing firm's homepage was read only to recognise it as one. It
  // describes the recruiter, and measured: given it, the model spent the whole
  // overview on the recruiter (rankings, placement counts) and never said the
  // employer is undisclosed, in 2 of 2 runs.
  const researchText = gathered.postedByRecruiter
    ? `Not used: ${job.company ?? "the poster"} is a staffing firm, so its website describes the recruiter, not the employer.`
    : gathered.homepage === null
      ? "None — no company website could be read."
      : JSON.stringify({ homepage: gathered.homepage, pages: gathered.pages });
  // Only what the briefing needs: no name, contact details, salary or education.
  const workHistory = (profile.work_experience ?? []).map((role) => ({
    company: role.company,
    job_title: role.job_title,
    start_date: role.start_date,
    end_date: role.end_date,
    currently_working: role.currently_working,
    responsibilities: role.responsibilities,
  }));

  return [
    "COMPANY RESEARCH (from their website):",
    researchText,
    "",
    `POSTED BY RECRUITER: ${gathered.postedByRecruiter ? "yes" : "no"}`,
    "",
    "JOB POSTING:",
    `Title: ${job.title ?? "Not provided"}`,
    `Company: ${job.company ?? "Not provided"}`,
    `Description (excerpt): ${job.about_role ?? "Not provided"}`,
    `Candidate's skills this role matches (computed): ${(job.matched_skills ?? []).join(", ") || "none"}`,
    `Skills the role wants that the candidate lacks (computed): ${(job.missing_skills ?? []).join(", ") || "none"}`,
    "",
    "CANDIDATE PROFILE:",
    `Current title: ${profile.current_title ?? "Not provided"}`,
    `Experience: ${profile.years_experience ?? "unknown"} years, level ${profile.experience_level ?? "unknown"}`,
    `Skills: ${profile.skills.join(", ") || "none"}`,
    `Work history: ${JSON.stringify(workHistory)}`,
  ].join("\n");
}

/** One property of an untrusted value, without asserting its shape. */
function field(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
}

/** The first tool call whose arguments validate, or null. */
function readWritten(completion: unknown): Written | null {
  const choices = field(completion, "choices");
  const message = field(Array.isArray(choices) ? choices[0] : undefined, "message");
  const toolCalls = field(message, "tool_calls");
  if (!Array.isArray(toolCalls)) {
    return null;
  }

  for (const call of toolCalls) {
    const rawArguments = field(field(call, "function"), "arguments");
    if (typeof rawArguments !== "string") {
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawArguments);
    } catch {
      continue;
    }
    const result = WRITTEN_SCHEMA.safeParse(parsed);
    if (result.success) {
      return result.data;
    }
  }
  return null;
}

/** What the dossier may claim about the company: the research it was given, and the posting. */
function groundingText(job: Job, gathered: Gathered): string {
  const posting = [job.title ?? "", job.about_role ?? ""];
  if (gathered.postedByRecruiter) {
    return posting.join(" | ");
  }
  // Values only. Serialising the objects made their key names ("signals",
  // "pages", "productSummary") count as evidence for a stack entry.
  const research: string[] = [];
  if (gathered.homepage !== null) {
    research.push(gathered.homepage.oneLiner, gathered.homepage.productSummary, ...gathered.homepage.signals);
  }
  for (const page of gathered.pages) {
    research.push(...page.keyPoints, ...page.technologies, ...page.valuesOrCulture, ...page.notable);
  }
  return [...research, ...posting].join(" | ");
}

const UNDISCLOSED = /not disclosed|undisclosed|confidential/i;

/**
 * A staffing-firm dossier's overview always says the employer is undisclosed.
 * The prompt asks for it; this guarantees it, because the reader acts on the
 * difference between "Robert Half" and "a client of Robert Half".
 */
function withUndisclosedEmployer(overview: string, company: string | null): string {
  if (UNDISCLOSED.test(overview)) {
    return overview;
  }
  const poster = company ?? "This posting";
  return `The employer is not disclosed: ${poster} is a staffing firm recruiting on its behalf. ${overview}`;
}

/**
 * Researches the company behind one saved job. Never throws: null means no
 * dossier could be written, and why has been logged. Browsing failures do not
 * return null — the dossier is then written from the posting and the profile.
 * Every browser session it opens is closed before it returns.
 */
export async function researchCompany(
  input: ResearchInput,
  deps: ResearchDeps = defaultDeps(input.browserbaseApiKey),
): Promise<CompanyDossier | null> {
  const { job, profile, startedAt } = input;
  const stats = newBridgeStats();
  const outcome: Outcome = {
    company: job.company === null ? "absent" : "present",
    siteSource: "none",
    siteHost: null,
    searchFailed: false,
    browserFailed: false,
    closeTimedOut: false,
    rejected: { parked: 0, unreachable: 0, notOwned: 0 },
    homepage: "not_reached",
    pagesRead: 0,
    stepFailures: 0,
    skippedByDeadline: 0,
    postedByRecruiter: false,
    bridge: stats,
    synthesisAttempts: 0,
    synthesisTokens: { input: 0, output: 0 },
    techStackFiltered: 0,
    stepsMs: { open: 0, lookup: 0, homepage: 0, subpages: [] },
    browseMs: 0,
    synthesisMs: 0,
  };

  const remaining = () => startedAt + BROWSE_DEADLINE_MS - deps.now();
  const canStart = (minimumMs: number) => {
    if (remaining() >= minimumMs) {
      return true;
    }
    outcome.skippedByDeadline += 1;
    return false;
  };

  const gathered: Gathered = { homepage: null, pages: [], sources: [], postedByRecruiter: false };
  let browser: ResearchBrowser | null = null;
  const browseStarted = deps.now();

  try {
    const company = job.company;
    if (company !== null && canStart(STEP_MIN_MS.open)) {
      // The search needs no browser, so it runs while the session opens.
      const searching: Promise<SearchResult[]> = canStart(STEP_MIN_MS.search)
        ? withTimeout(
            deps.search(`${company} official website`),
            Math.min(remaining(), SEARCH_MAX_MS),
          ).catch(() => {
            outcome.searchFailed = true;
            return [];
          })
        : Promise.resolve([]);

      const openStarted = deps.now();
      try {
        browser = await withTimeout(deps.openBrowser(stats, startedAt + BROWSE_DEADLINE_MS), remaining(), (late) => {
          void late.close();
        });
      } catch (error) {
        // Not split by cause: a full concurrent-session plan would deserve its
        // own "the browser service was busy" copy, but Stagehand 4.2 catches
        // every session-create failure and rethrows one generic
        // `BrowserbaseSessionError` without the HTTP status or a `cause`, so a
        // 429 cannot be told from an auth or server error here.
        outcome.browserFailed = true;
        console.error("[agent/research] the browser could not be opened", error);
      } finally {
        outcome.stepsMs.open = deps.now() - openStarted;
      }

      const searchResults = await searching;
      if (browser !== null) {
        await gather(browser, company, searchResults, outcome, canStart, remaining, deps.now, gathered);
      }
    }
  } catch (error) {
    // Anything gather() did not expect: write from what was gathered so far.
    outcome.stepFailures += 1;
    console.error("[agent/research] browsing stopped early", error);
  } finally {
    if (browser !== null) {
      // Bounded: Stagehand's close RPC has no timeout of its own and the
      // Browserbase release behind it allows 60 s with retries, so a stall
      // there would starve synthesis after the run was charged. A close that
      // overruns carries on in the background, and `api_timeout` ends the
      // session regardless.
      await withTimeout(browser.close(), CLOSE_MAX_MS).catch((error: unknown) => {
        outcome.closeTimedOut = true;
        console.error("[agent/research] closing the browser overran its bound", error);
      });
    }
    outcome.browseMs = deps.now() - browseStarted;
  }

  const synthesisStarted = deps.now();
  const synthesisDeadline = startedAt + SYNTHESIS_DEADLINE_MS;
  const userPrompt = buildUserPrompt(job, profile, gathered);
  let written: Written | null = null;

  let lastFailureRateLimited = false;
  for (let attempt = 1; attempt <= 2 && written === null; attempt += 1) {
    // A retry straight after a 429 lands in the same burst; pause first, but
    // only if the retry would still have its minimum window afterwards.
    if (
      attempt === 2 &&
      lastFailureRateLimited &&
      synthesisDeadline - deps.now() - SYNTHESIS_RATE_LIMIT_PAUSE_MS >= SYNTHESIS_RETRY_MIN_MS
    ) {
      await new Promise((resolve) => setTimeout(resolve, SYNTHESIS_RATE_LIMIT_PAUSE_MS));
    }
    const left = synthesisDeadline - deps.now();
    if (left <= 0 || (attempt === 2 && left < SYNTHESIS_RETRY_MIN_MS)) {
      break;
    }
    outcome.synthesisAttempts += 1;
    try {
      const client = await deps.synthesisClient(left);
      const completion = await client.ai.chat.completions.create({
        model: SYNTHESIS_MODEL,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: userPrompt },
        ],
        temperature: SYNTHESIS_TEMPERATURE,
        maxTokens: SYNTHESIS_MAX_TOKENS,
        tools: [DOSSIER_TOOL],
        toolChoice: "required",
      });
      const usage = field(completion, "usage");
      const input = field(usage, "promptTokens");
      const output = field(usage, "completionTokens");
      outcome.synthesisTokens.input += typeof input === "number" ? input : 0;
      outcome.synthesisTokens.output += typeof output === "number" ? output : 0;
      written = readWritten(completion);
      if (written === null) {
        console.error("[agent/research] synthesis returned no usable dossier", { attempt });
      }
    } catch (error) {
      lastFailureRateLimited = isRateLimited(error);
      console.error("[agent/research] synthesis failed", { attempt }, error);
    }
  }
  outcome.synthesisMs = deps.now() - synthesisStarted;

  if (written === null) {
    console.info("[agent/research] outcome", JSON.stringify(outcome));
    return null;
  }

  const grounding = groundingText(job, gathered);
  const techStack = filterTechStack(written.techStack, grounding);
  outcome.techStackFiltered = written.techStack.length - techStack.length;
  // For a staffing firm, culture may come only from the posting. The same
  // grounding check applies: measured, one run listed the candidate's "Agile".
  const culture = gathered.postedByRecruiter
    ? filterTechStack(written.culture, grounding)
    : written.culture;
  const companyOverview = gathered.postedByRecruiter
    ? withUndisclosedEmployer(written.companyOverview, job.company)
    : written.companyOverview;
  console.info("[agent/research] outcome", JSON.stringify(outcome));

  return {
    ...written,
    companyOverview,
    techStack,
    culture,
    sources: gathered.sources,
    postedByRecruiter: gathered.postedByRecruiter,
    researchedAt: new Date(deps.now()).toISOString(),
  };
}
