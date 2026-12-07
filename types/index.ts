export type WorkAuthorization =
  | "citizen"
  | "permanent_resident"
  | "visa_required";

export type ExperienceLevel = "junior" | "mid" | "senior" | "lead";

export type RemotePreference = "remote" | "onsite" | "hybrid" | "any";

export type EducationDegree =
  | "high_school"
  | "associate"
  | "bachelors"
  | "masters"
  | "phd";

export type WorkExperienceRole = {
  company: string;
  job_title: string;
  start_date: string;
  end_date: string | null;
  currently_working: boolean;
  responsibilities: string;
};

export type Education = {
  degree: EducationDegree | null;
  field: string;
  institution: string;
  year: string;
};

export type Profile = {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  location: string | null;
  current_title: string | null;
  experience_level: ExperienceLevel | null;
  years_experience: number | null;
  skills: string[];
  industries: string[];
  work_experience: WorkExperienceRole[] | null;
  education: Education | null;
  job_titles_seeking: string[];
  remote_preference: RemotePreference | null;
  preferred_locations: string[];
  salary_expectation: string | null;
  linkedin_url: string | null;
  portfolio_url: string | null;
  work_authorization: WorkAuthorization | null;
  /** The resume the user UPLOADED. Feature 07's extraction reads this key. */
  resume_pdf_url: string | null;
  resume_pdf_key: string | null;
  /**
   * The resume the app GENERATED from this profile — a separate storage object
   * from the uploaded one, so generating never destroys the extraction source.
   * The `resumes` bucket is private, so the url is a record, not a fetchable
   * link; downloads go through a short-lived signed URL.
   */
  generated_resume_url: string | null;
  generated_resume_key: string | null;
  is_complete: boolean;
};

/**
 * Education as a resume states it. Sub-fields the resume does not state are
 * **absent**, not null or empty.
 *
 * That distinction is load-bearing: the form merges this over whatever the user
 * already has, so an absent `degree` means "keep theirs" while `degree: null`
 * would mean "clear theirs". Sending the full `Education` shape with null and
 * "" placeholders collapsed the two, and a resume naming only an institution
 * wiped a degree, field and year the user had already filled in.
 */
export type ExtractedEducation = {
  degree?: EducationDegree;
  field?: string;
  institution?: string;
  year?: string;
};

/**
 * Profile fields recovered from a resume PDF by `POST /api/resume/extract`.
 * Every field is optional: the resume states what it states, and anything
 * absent must be left alone rather than blanked.
 */
export type ExtractedProfile = {
  full_name?: string;
  phone?: string;
  location?: string;
  linkedin_url?: string;
  portfolio_url?: string;
  work_authorization?: WorkAuthorization;
  current_title?: string;
  experience_level?: ExperienceLevel;
  years_experience?: number;
  skills?: string[];
  industries?: string[];
  job_titles_seeking?: string[];
  remote_preference?: RemotePreference;
  preferred_locations?: string[];
  salary_expectation?: string;
  education?: ExtractedEducation;
  work_experience?: WorkExperienceRole[];
};

/** Result shape of `POST /api/resume/extract`. Mirrors `ProfileActionResult`. */
export type ExtractActionResult = {
  success: boolean;
  error?: string;
  profile?: ExtractedProfile;
};

/**
 * Result shape of `POST /api/resume/generate`.
 *
 * `downloadUrl` is a **short-lived signed URL**, not the stored
 * `generated_resume_url` — the `resumes` bucket is private, so the stored value
 * is not directly fetchable. It expires within minutes; the UI must not present
 * it as a permanent link.
 */
export type GenerateActionResult = {
  success: boolean;
  error?: string;
  downloadUrl?: string;
};

/**
 * Result shape of `POST /api/agent/find`.
 *
 * All three counts describe **the search just performed**, not the user's stored
 * total: a user with 24 saved jobs whose search finds 3 must be told 3. The
 * saved counts come from the rows the database reports it actually inserted, so
 * the summary cannot contradict the list the page renders after refreshing —
 * even when two searches race on one listing.
 *
 * A search that legitimately finds nothing returns `success: true` with zeros —
 * the search ran, the market was empty.
 */
export type FindActionResult = {
  success: boolean;
  error?: string;
  /** Listings the provider returned, including ones already in the user's list. */
  jobsFound?: number;
  /** Rows this search inserted. Listings already saved are not saved again. */
  newJobs?: number;
  /** Of the `newJobs`, how many cleared the strong-match threshold. */
  strongMatches?: number;
};

/**
 * A company research dossier, as stored in `jobs.company_research`.
 *
 * The first eight fields are written by the synthesis model. The last three are
 * set by code and never by the model: `sources` is the pages actually read (empty
 * when no website was read), `postedByRecruiter` comes from the homepage reading,
 * and `researchedAt` is when the dossier was built — `jobs` has no research
 * timestamp of its own, and Feature 16 shows "Researched X — time ago".
 */
export type CompanyDossier = {
  companyOverview: string;
  techStack: string[];
  culture: string[];
  whyThisRole: string;
  yourEdge: string[];
  gapsToAddress: string[];
  smartQuestions: string[];
  interviewPrep: string[];
  sources: string[];
  postedByRecruiter: boolean;
  /** ISO 8601. */
  researchedAt: string;
};

/**
 * Result shape of `POST /api/agent/research`.
 *
 * `dossier` is present only when it was saved: the response never shows what a
 * reload of the page would not.
 */
export type ResearchActionResult = {
  success: boolean;
  error?: string;
  dossier?: CompanyDossier;
};

/** How a job was discovered. Mirrors the `jobs.source` CHECK constraint. */
export type JobSource = "search" | "url";

/**
 * A discovered job, scored against the user profile.
 *
 * Mirrors `public.jobs` in `db/migrations/001_initial_schema.sql` exactly,
 * including nullability — only `id`, `user_id`, `source` and `found_at` are
 * NOT NULL there, and the `text[]` columns carry no default, so they are
 * nullable here too (unlike `profiles.skills`, which defaults to `{}`).
 */
export type Job = {
  id: string;
  run_id: string | null;
  user_id: string;
  source: JobSource;
  source_url: string | null;
  external_apply_url: string | null;
  title: string | null;
  company: string | null;
  location: string | null;
  salary: string | null;
  job_type: string | null;
  about_role: string | null;
  responsibilities: string[] | null;
  requirements: string[] | null;
  nice_to_have: string[] | null;
  benefits: string[] | null;
  about_company: string | null;
  match_score: number | null;
  match_reason: string | null;
  matched_skills: string[] | null;
  missing_skills: string[] | null;
  /** Null when never researched, or when the stored value is not a dossier. */
  company_research: CompanyDossier | null;
  found_at: string;
};

/** Match-band filter on the Find Jobs list. */
export type MatchFilter = "all" | "high" | "low";

/** Sort order for the Find Jobs list. */
export type JobSort = "score" | "newest" | "oldest";

/**
 * The Find Jobs list's view state.
 *
 * Held in the URL rather than in component state, so a filtered view can be
 * linked, bookmarked and restored by reloading. `lib/job-list-params.ts` owns
 * both directions of that contract — parsing it out of `searchParams` and
 * writing it back into an href.
 */
export type JobListParams = {
  q: string;
  match: MatchFilter;
  sort: JobSort;
  page: number;
};

/**
 * The dashboard's four headline numbers, computed by `computeDashboardStats`
 * from the signed-in user's jobs. A `null` trend renders no chip; a `null`
 * average renders "—", never 0%.
 */
export type DashboardStats = {
  totalJobs: number;
  /** Percent growth of the total since 7 days ago. */
  totalJobsTrendPct: number | null;
  /** 0–100. */
  avgMatchRate: number | null;
  /**
   * Change of the average since 7 days ago, in percentage points (not a
   * relative percent). Rendered as "+3%", the way the design shows it.
   */
  avgMatchTrendPoints: number | null;
  companiesResearched: number;
  jobsThisWeek: number;
};

/**
 * One Recent Activity entry: a completed job search or a company research.
 * `at` is an ISO timestamp. Feature 16 builds these from `agent_runs` and
 * `jobs.company_research`.
 */
export type ActivityEntry =
  | { kind: "search"; id: string; jobCount: number; jobTitle: string; at: string }
  | { kind: "research"; id: string; company: string; at: string };

/** One category on a dashboard chart: a day or a score band. */
export type ChartPoint = { label: string; value: number };

/**
 * The three dashboard charts, computed from the same jobs read as
 * `DashboardStats`. Days are UTC calendar days, oldest first, ending today.
 */
export type DashboardCharts = {
  /** 7 points: researched jobs per day, labelled by weekday ("Mon"). */
  researchByDay: ChartPoint[];
  /** 30 points: jobs first found per day, labelled by month and day ("Dec 7"). */
  jobsByDay: ChartPoint[];
  /** 5 points: scored jobs per band, 0–19% to 80–100%. */
  scoreBands: ChartPoint[];
  /** Jobs with no match score, counted in no band. */
  unscoredJobs: number;
};
