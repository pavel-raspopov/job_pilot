"use client";

import { useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Building2, Info, RefreshCw, Search } from "lucide-react";
import { parseCompanyDossier } from "@/lib/parse-job";
import { formatRelativeDate, safeExternalUrl } from "@/lib/utils";
import type { CompanyDossier } from "@/types";

/**
 * The Company Research card: the Research Company action and the dossier it
 * produces. Layout and states follow the change's shape brief
 * (`openspec/changes/add-company-research-agent/shape-brief.md`).
 *
 * The one client component on the details page, because the button is a
 * billed action with an in-flight state. Everything it shows on first render
 * comes from the server (`initialDossier`), so a reload shows exactly what was
 * saved; a completed run replaces it in place without a reload.
 */

const PRIMARY_BUTTON_CLASS =
  "flex shrink-0 items-center justify-center gap-2 self-start rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-foreground transition-opacity hover:opacity-90 focus:outline-none focus:ring-1 focus:ring-accent disabled:cursor-not-allowed disabled:opacity-60 sm:self-auto";

const SECONDARY_BUTTON_CLASS =
  "flex shrink-0 items-center justify-center gap-2 self-start rounded-md border border-border bg-surface px-4 py-2 text-sm font-medium text-text-primary transition-colors hover:bg-surface-secondary focus:outline-none focus:ring-1 focus:ring-accent disabled:cursor-not-allowed disabled:opacity-60 sm:self-auto";

const SECTION_HEADING_CLASS = "text-xs font-medium uppercase tracking-wide text-text-secondary";

const NETWORK_ERROR = "Could not reach JobPilot. Check your connection and try again.";
const SERVER_FAILURE_ERROR =
  "Company research stopped before it finished. It may have counted towards today's allowance. Reload the page to see whether it was saved before trying again.";
const IN_PROGRESS_ERROR =
  "Research is already running for this job, perhaps in another tab. Reload the page in a minute or two to see the result.";

type CompanyResearchProps = {
  jobId: string;
  company: string | null;
  initialDossier: CompanyDossier | null;
};

const ABSOLUTE_DATE = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

const subscribeToNothing = () => () => {};

/**
 * False during the server render and the hydration pass, true after. A
 * relative time reads `Date.now()`, which differs between the server render
 * and hydration, so React would see two different texts; the date alone is the
 * same on both (fixed locale and UTC), and the relative label replaces it once
 * the card is mounted.
 */
function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribeToNothing,
    () => true,
    () => false,
  );
}

/**
 * "Researched 2 hours ago", "Researched just now", "Researched Oct 1, 2026".
 * Before hydration, always the date form — see `useHydrated`.
 */
function researchedLabel(iso: string, hydrated: boolean): string {
  if (!hydrated) {
    const ms = Date.parse(iso);
    return Number.isFinite(ms) ? `Researched ${ABSOLUTE_DATE.format(ms)}` : "Researched";
  }
  const relative = formatRelativeDate(iso);
  if (relative === "") {
    return "Researched";
  }
  const lowered = relative === "Just now" || relative === "Yesterday" ? relative.toLowerCase() : relative;
  return `Researched ${lowered}`;
}

/** "tetrate.io/about" — what a reader needs to recognise a page, without the scheme. */
function sourceLabel(url: string): string {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname.replace(/\/$/, "");
    return `${parsed.hostname.replace(/^www\./, "")}${path}`;
  } catch {
    return url;
  }
}

function NotStated() {
  return <p className="text-sm text-text-muted">Not stated</p>;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="min-w-0">
      <h3 className={SECTION_HEADING_CLASS}>{title}</h3>
      <div className="mt-2">{children}</div>
    </section>
  );
}

function Prose({ text }: { text: string }) {
  return text.trim() === "" ? (
    <NotStated />
  ) : (
    <p className="break-words text-sm leading-6 text-text-primary">{text}</p>
  );
}

function BulletList({ items, markerClass }: { items: string[]; markerClass: string }) {
  if (items.length === 0) {
    return <NotStated />;
  }
  return (
    <ul className="space-y-2">
      {items.map((item, index) => (
        <li key={`${index}-${item}`} className="flex gap-2.5 text-sm leading-6 text-text-primary">
          <span aria-hidden="true" className={`mt-2.5 h-1 w-1 shrink-0 rounded-full ${markerClass}`} />
          <span className="min-w-0 break-words">{item}</span>
        </li>
      ))}
    </ul>
  );
}

function TechStack({ items }: { items: string[] }) {
  if (items.length === 0) {
    return <NotStated />;
  }
  return (
    <ul className="flex flex-wrap gap-2">
      {items.map((item, index) => (
        <li
          key={`${index}-${item}`}
          className="inline-flex max-w-full items-center rounded-full border border-border bg-surface-secondary px-3 py-1 text-xs font-medium break-words text-text-dark"
        >
          {item}
        </li>
      ))}
    </ul>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-md border border-border bg-surface-secondary px-3 py-2 text-sm text-text-primary">
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
      <p className="min-w-0">{children}</p>
    </div>
  );
}

type SourceLink = { href: string; label: string };

/** Only `http:`/`https:` sources become links; the page has already filtered, this holds anyway. */
function sourceLinks(sources: string[]): SourceLink[] {
  return sources.flatMap((source) => {
    const href = safeExternalUrl(source);
    return href === null ? [] : [{ href, label: sourceLabel(href) }];
  });
}

function Sources({ links }: { links: SourceLink[] }) {
  return (
    <section>
      <h3 className={SECTION_HEADING_CLASS}>Sources</h3>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
        {links.map((link, index) => (
          <li key={`${index}-${link.href}`} className="min-w-0">
            <a
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              className="break-all text-xs font-medium text-text-secondary underline-offset-2 hover:text-text-primary hover:underline focus:outline-none focus:ring-1 focus:ring-accent"
            >
              {link.label}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Dossier({ dossier, company }: { dossier: CompanyDossier; company: string | null }) {
  const links = sourceLinks(dossier.sources);
  const readWebsite = links.length > 0;
  return (
    <div className="flex flex-col gap-5">
      {(dossier.postedByRecruiter || !readWebsite) && (
        <div className="flex flex-col gap-2">
          {dossier.postedByRecruiter && (
            <Notice>
              The employer isn&apos;t disclosed.{" "}
              {company === null
                ? "This role was posted by a staffing firm recruiting on its behalf."
                : `${company} is a staffing firm recruiting on its behalf.`}
            </Notice>
          )}
          {!readWebsite && (
            <Notice>
              {company === null
                ? "The company's website couldn't be read"
                : `${company}'s website couldn't be read`}
              , so this briefing was written from the job posting and your profile.
            </Notice>
          )}
        </div>
      )}

      <div className="divide-y divide-border">
        <div className="pb-5">
          <Section title="Company overview">
            <Prose text={dossier.companyOverview} />
          </Section>
        </div>

        <div className="grid grid-cols-1 gap-5 py-5 sm:grid-cols-2 sm:gap-6">
          <Section title="Tech stack">
            <TechStack items={dossier.techStack} />
          </Section>
          <Section title="Culture">
            <BulletList items={dossier.culture} markerClass="bg-text-muted" />
          </Section>
        </div>

        <div className="py-5">
          <Section title="Why this role">
            <Prose text={dossier.whyThisRole} />
          </Section>
        </div>

        <div className="flex flex-col gap-5 py-5">
          {/* The one section written about the reader, so the one Iris surface
              in the dossier — colour inside the card, never on it. */}
          <section className="min-w-0 rounded-md bg-accent-muted p-4">
            <h3 className="text-xs font-medium uppercase tracking-wide text-accent-dark">Your edge</h3>
            <div className="mt-2">
              <BulletList items={dossier.yourEdge} markerClass="bg-accent" />
            </div>
          </section>
          <Section title="Gaps to address">
            <BulletList items={dossier.gapsToAddress} markerClass="bg-text-muted" />
          </Section>
        </div>

        <div className="grid grid-cols-1 gap-5 py-5 md:grid-cols-2 md:gap-6">
          <Section title="Smart questions">
            <BulletList items={dossier.smartQuestions} markerClass="bg-text-muted" />
          </Section>
          <Section title="Interview prep">
            <BulletList items={dossier.interviewPrep} markerClass="bg-text-muted" />
          </Section>
        </div>

        {readWebsite && (
          <div className="pt-5">
            <Sources links={links} />
          </div>
        )}
      </div>
    </div>
  );
}

function EmptyState({ company, running }: { company: string | null; running: boolean }) {
  return (
    <div className="py-12 text-center">
      <span
        className="mx-auto flex h-12 w-12 items-center justify-center rounded-md bg-surface-secondary"
        aria-hidden="true"
      >
        <Building2 className="h-6 w-6 text-text-muted" />
      </span>
      {running ? (
        <>
          <p className="mt-4 text-sm font-medium text-text-primary">
            {company === null ? "Researching…" : `Researching ${company}…`}
          </p>
          <p className="mt-1 text-sm text-text-muted">This can take up to about two minutes.</p>
        </>
      ) : (
        <>
          <p className="mt-4 text-sm font-medium text-text-primary">No research yet</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-text-muted">
            {/* A missing company is left out of the sentence, never replaced with
                a stand-in name — see `COMPANY_NOT_PROVIDED`. */}
            {company === null
              ? "Research the company's website and get a briefing for this role."
              : `Research ${company}'s website and get a briefing for this role.`}
          </p>
        </>
      )}
    </div>
  );
}

export function CompanyResearch({ jobId, company, initialDossier }: CompanyResearchProps) {
  const [dossier, setDossier] = useState<CompanyDossier | null>(initialDossier);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  // The guard, not `disabled`: `setRunning` lands a render later, so two clicks
  // in one tick would otherwise both start a billed run (Feature 08's rule).
  const inFlight = useRef(false);
  const router = useRouter();
  const hydrated = useHydrated();

  async function research() {
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    setRunning(true);
    setError(null);
    setAnnouncement(company === null ? "Researching…" : `Researching ${company}…`);

    try {
      const response = await fetch("/api/agent/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId }),
      });
      // Another request already holds this job's research lock; nothing was
      // charged. Our own copy, because it can say what to do next.
      if (response.status === 409) {
        setError(IN_PROGRESS_ERROR);
        setAnnouncement("");
        return;
      }
      // Every answer the route itself writes is JSON. Anything else — the
      // platform's own timeout page, a gateway error — means the request reached
      // the server and failed there, possibly after the run was charged, so
      // "check your connection" would be wrong.
      const isJson = (response.headers.get("content-type") ?? "").includes("application/json");
      let result: unknown = null;
      if (isJson) {
        try {
          result = await response.json();
        } catch {
          result = null;
        }
      }
      if (result === null) {
        setError(SERVER_FAILURE_ERROR);
        setAnnouncement("");
        return;
      }
      const success = typeof result === "object" && result !== null && "success" in result && result.success === true;
      const saved =
        success && typeof result === "object" && result !== null && "dossier" in result
          ? parseCompanyDossier(result.dossier)
          : null;

      if (saved !== null) {
        setDossier(saved);
        setAnnouncement("Research complete.");
        // The client router cache still holds this page as it was before the
        // run; without a refresh, Back/Forward restores "No research yet" and
        // invites a second, billed run (measured). This re-renders the page
        // with the saved dossier; this card keeps its own state meanwhile.
        router.refresh();
      } else {
        const message =
          typeof result === "object" && result !== null && "error" in result && typeof result.error === "string"
            ? result.error
            : "Company research failed. Please try again.";
        setError(message);
        setAnnouncement("");
      }
    } catch {
      setError(NETWORK_ERROR);
      setAnnouncement("");
    } finally {
      inFlight.current = false;
      setRunning(false);
    }
  }

  const hasDossier = dossier !== null;
  const pagesRead = dossier === null ? 0 : sourceLinks(dossier.sources).length;
  const buttonLabel = running ? "Researching…" : hasDossier ? "Research again" : "Research Company";
  const ButtonIcon = hasDossier ? RefreshCw : Search;

  return (
    <section className="rounded-2xl border border-border bg-surface p-6 shadow-card">
      <div className="flex flex-col gap-4 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-accent-muted"
            aria-hidden="true"
          >
            <Building2 className="h-4 w-4 text-accent" />
          </span>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-text-primary">Company Research</h2>
            {hasDossier && (
              <p className="mt-0.5 text-xs text-text-muted">
                <time dateTime={dossier.researchedAt}>{researchedLabel(dossier.researchedAt, hydrated)}</time>
                {" · "}
                {pagesRead === 0
                  ? "written from the job posting"
                  : `${pagesRead} ${pagesRead === 1 ? "page" : "pages"} read`}
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={research}
          disabled={running}
          className={hasDossier ? SECONDARY_BUTTON_CLASS : PRIMARY_BUTTON_CLASS}
        >
          <ButtonIcon className="h-4 w-4" aria-hidden="true" />
          {buttonLabel}
        </button>
      </div>

      {/* Always mounted, and outside the busy region, so its change is spoken. */}
      <p role="status" className="sr-only">
        {announcement}
      </p>

      {error !== null && (
        <p role="alert" className="mt-4 text-sm text-error">
          {error}
        </p>
      )}

      {hasDossier ? (
        <div
          aria-busy={running}
          className={running ? "mt-5 opacity-60 transition-opacity" : "mt-5 transition-opacity"}
        >
          <Dossier dossier={dossier} company={company} />
        </div>
      ) : (
        <EmptyState company={company} running={running} />
      )}
    </section>
  );
}
