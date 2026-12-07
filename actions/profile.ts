"use server";

import { revalidatePath } from "next/cache";
import { createInsforgeServer } from "@/lib/insforge-server";
import { parseProfileRow } from "@/lib/parse-profile";
import {
  getProfileCompletion,
  isEducationDegree,
  isExperienceLevel,
  isRemotePreference,
  isWorkAuthorization,
  stripBlankRoles,
} from "@/lib/profile-completion";
import { safeExternalUrl } from "@/lib/utils";
import type { Education, Profile, WorkExperienceRole } from "@/types";

const MAX_RESUME_BYTES = 5 * 1024 * 1024;

/**
 * "%PDF-". Checked against the actual bytes because `File.type` is taken from
 * the request's own multipart headers — a claim by the caller, not a fact about
 * the file. The client-side check is for the user; this one is for the file.
 */
const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d] as const;
const SAVE_ERROR = "Failed to save profile";
const UPLOAD_ERROR = "Failed to upload resume";

const FIELDS_ERROR = "Some fields need fixing before the profile can be saved.";

/**
 * Upper bounds on what one save may store. The form is the normal caller, but
 * a Server Action is a public endpoint: without caps, any signed-in user could
 * write megabytes into a row that every AI prompt and every page load then
 * reads back. The numbers sit well above anything a real profile uses.
 */
const TEXT_LIMITS = {
  full_name: 200,
  phone: 50,
  location: 200,
  current_title: 200,
  education_field: 200,
  education_institution: 200,
  education_year: 20,
  salary_expectation: 100,
  linkedin_url: 500,
  portfolio_url: 500,
} as const;
type LimitedTextField = keyof typeof TEXT_LIMITS;

const LIST_ITEM_MAX_LENGTH = 100;
const LIST_MAX_ITEMS = 50;
const ROLE_TEXT_MAX_LENGTH = 200;
const ROLE_DATE_MAX_LENGTH = 20;
const ROLE_RESPONSIBILITIES_MAX_LENGTH = 5_000;

/** `years_experience` is an integer column: 4.5 would reach Postgres and fail as a generic save error. */
const MAX_YEARS_EXPERIENCE = 80;

const FIELD_LABELS: Record<LimitedTextField, string> = {
  full_name: "Full name",
  phone: "Phone number",
  location: "Location",
  current_title: "Job title",
  education_field: "Field of study",
  education_institution: "Institution name",
  education_year: "Graduation year",
  salary_expectation: "Salary expectation",
  linkedin_url: "LinkedIn URL",
  portfolio_url: "Portfolio URL",
};

export type ProfileActionResult = {
  success: boolean;
  error?: string;
  completedNow?: boolean;
  /** Keyed by the form field `name`, so the form can mark the input itself. */
  fieldErrors?: Record<string, string>;
};

type FieldErrors = Record<string, string>;

function formText(formData: FormData, key: string): string | null {
  const value = formData.get(key);
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function limitedText(
  formData: FormData,
  key: LimitedTextField,
  fieldErrors: FieldErrors,
): string | null {
  const value = formText(formData, key);
  const limit = TEXT_LIMITS[key];
  if (value !== null && value.length > limit) {
    fieldErrors[key] = `${FIELD_LABELS[key]} must be ${limit} characters or fewer.`;
  }
  return value;
}

/**
 * Trimmed, de-blanked items, with an error recorded under `key` when the list
 * is longer or any item wider than the caps allow. Rejected rather than cut:
 * silently truncating would save something the user never typed.
 */
function checkedList(
  items: string[],
  key: string,
  label: string,
  fieldErrors: FieldErrors,
): string[] {
  const cleaned = items
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  if (cleaned.length > LIST_MAX_ITEMS) {
    fieldErrors[key] = `${label}: add at most ${LIST_MAX_ITEMS} entries.`;
  } else if (cleaned.some((item) => item.length > LIST_ITEM_MAX_LENGTH)) {
    fieldErrors[key] = `${label}: each entry must be ${LIST_ITEM_MAX_LENGTH} characters or fewer.`;
  }
  return cleaned;
}

function splitCommaList(value: string | null): string[] {
  if (value === null) {
    return [];
  }
  return value.split(",");
}

function parseJsonArray(raw: string | null): string[] {
  if (raw === null) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return [];
  }
}

/**
 * An http(s) URL, or null when the value is anything else. A bare
 * `linkedin.com/in/name` is how people paste a profile, so a value with no
 * scheme gets `https://`; a value that names any other scheme (`javascript:`,
 * `data:`, `mailto:`) is refused, because these are rendered as links. The
 * lookahead keeps `example.com:8080/x` from reading as a scheme.
 */
function normaliseWebUrl(value: string): string | null {
  const hasScheme = /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(value);
  const safe = safeExternalUrl(hasScheme ? value : `https://${value}`);
  if (safe === null) {
    return null;
  }
  return new URL(safe).hostname.includes(".") ? safe : null;
}

function webUrl(
  formData: FormData,
  key: "linkedin_url" | "portfolio_url",
  fieldErrors: FieldErrors,
): string | null {
  const value = limitedText(formData, key, fieldErrors);
  if (value === null || fieldErrors[key] !== undefined) {
    return value;
  }
  const normalised = normaliseWebUrl(value);
  if (normalised === null) {
    fieldErrors[key] = `${FIELD_LABELS[key]} must be a web address starting with http:// or https://.`;
  }
  return normalised;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function roleTooLong(role: WorkExperienceRole): boolean {
  return (
    role.company.length > ROLE_TEXT_MAX_LENGTH ||
    role.job_title.length > ROLE_TEXT_MAX_LENGTH ||
    role.start_date.length > ROLE_DATE_MAX_LENGTH ||
    (role.end_date?.length ?? 0) > ROLE_DATE_MAX_LENGTH ||
    role.responsibilities.length > ROLE_RESPONSIBILITIES_MAX_LENGTH
  );
}

function checkedRoles(
  raw: string | null,
  fieldErrors: FieldErrors,
): WorkExperienceRole[] {
  const roles = parseRolesJson(raw);
  if (roles.some(roleTooLong)) {
    fieldErrors.work_experience = `Work experience: company and title must be ${ROLE_TEXT_MAX_LENGTH} characters or fewer, responsibilities ${ROLE_RESPONSIBILITIES_MAX_LENGTH}.`;
  }
  return roles;
}

function parseRolesJson(raw: string | null): WorkExperienceRole[] {
  if (raw === null) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const roles: WorkExperienceRole[] = [];
    for (const item of parsed) {
      if (!isRecord(item)) {
        continue;
      }
      const currentlyWorking = item.currently_working === true;
      const endDate =
        typeof item.end_date === "string" && item.end_date.trim().length > 0
          ? item.end_date.trim()
          : null;
      roles.push({
        company: typeof item.company === "string" ? item.company.trim() : "",
        job_title:
          typeof item.job_title === "string" ? item.job_title.trim() : "",
        start_date:
          typeof item.start_date === "string" ? item.start_date.trim() : "",
        end_date: currentlyWorking ? null : endDate,
        currently_working: currentlyWorking,
        responsibilities:
          typeof item.responsibilities === "string"
            ? item.responsibilities.trim()
            : "",
      });
    }
    return stripBlankRoles(roles);
  } catch {
    return [];
  }
}

function optionalEnum<T extends string>(
  value: string | null,
  guard: (candidate: string) => candidate is T,
): { ok: true; value: T | null } | { ok: false } {
  if (value === null) {
    return { ok: true, value: null };
  }
  if (!guard(value)) {
    return { ok: false };
  }
  return { ok: true, value };
}

async function getAuthedClient(): Promise<
  | {
      ok: true;
      insforge: Awaited<ReturnType<typeof createInsforgeServer>>;
      userId: string;
      email: string | null;
    }
  | { ok: false; error: string }
> {
  const insforge = await createInsforgeServer();
  const { data, error } = await insforge.auth.getCurrentUser();
  if (error || !data?.user?.id) {
    return { ok: false, error: "You must be signed in to save your profile." };
  }
  return {
    ok: true,
    insforge,
    userId: data.user.id,
    email: data.user.email ?? null,
  };
}

async function loadProfileRow(
  insforge: Awaited<ReturnType<typeof createInsforgeServer>>,
  userId: string,
): Promise<Profile | null> {
  const { data, error } = await insforge.database
    .from("profiles")
    .select("*")
    .eq("id", userId)
    .limit(1);

  if (error) {
    console.error("[actions/profile] load", error);
    return null;
  }

  const rows: unknown = data;
  if (!Array.isArray(rows) || rows.length === 0) {
    return null;
  }
  return parseProfileRow(rows[0]);
}

function keyBelongsToUser(key: string, userId: string): boolean {
  const firstSegment = key.split("/")[0];
  return firstSegment === userId;
}

/**
 * True for exactly one save per user: the first that leaves the profile
 * complete. `is_complete` cannot decide this — clearing a field and refilling
 * it flips it false → true again, and the event re-fired each time. Instead
 * `completion_tracked_at` is stamped once and never cleared, and the stamp is a
 * conditional update, so of two concurrent saves only the one whose update
 * actually matched a row reports `true`.
 *
 * Runs after the profile write has succeeded, so its own failure is logged and
 * costs the analytics event, never the save.
 */
async function claimCompletionEvent(
  insforge: Awaited<ReturnType<typeof createInsforgeServer>>,
  userId: string,
): Promise<boolean> {
  try {
    const { data, error } = await insforge.database
      .from("profiles")
      .update({ completion_tracked_at: new Date().toISOString() })
      .eq("id", userId)
      .is("completion_tracked_at", null)
      .select("id");
    if (error) {
      console.error("[actions/profile] claim completion event", error);
      return false;
    }
    return Array.isArray(data) && data.length > 0;
  } catch (error) {
    console.error("[actions/profile] claim completion event", error);
    return false;
  }
}

export async function saveProfile(
  formData: FormData,
): Promise<ProfileActionResult> {
  try {
    const auth = await getAuthedClient();
    if (!auth.ok) {
      return { success: false, error: auth.error };
    }

    const workAuthorization = optionalEnum(
      formText(formData, "work_authorization"),
      isWorkAuthorization,
    );
    const experienceLevel = optionalEnum(
      formText(formData, "experience_level"),
      isExperienceLevel,
    );
    const remotePreference = optionalEnum(
      formText(formData, "remote_preference"),
      isRemotePreference,
    );
    const educationDegree = optionalEnum(
      formText(formData, "education_degree"),
      isEducationDegree,
    );

    if (
      !workAuthorization.ok ||
      !experienceLevel.ok ||
      !remotePreference.ok ||
      !educationDegree.ok
    ) {
      return { success: false, error: "One or more dropdown values are invalid." };
    }

    const fieldErrors: FieldErrors = {};

    const yearsRaw = formText(formData, "years_experience");
    let yearsExperience: number | null = null;
    if (yearsRaw !== null) {
      const parsed = Number(yearsRaw);
      if (
        !Number.isInteger(parsed) ||
        parsed < 0 ||
        parsed > MAX_YEARS_EXPERIENCE
      ) {
        fieldErrors.years_experience = `Years of experience must be a whole number from 0 to ${MAX_YEARS_EXPERIENCE}.`;
      } else {
        yearsExperience = parsed;
      }
    }

    const educationField = limitedText(formData, "education_field", fieldErrors);
    const educationInstitution = limitedText(
      formData,
      "education_institution",
      fieldErrors,
    );
    const educationYear = limitedText(formData, "education_year", fieldErrors);
    const education: Education | null =
      educationDegree.value === null &&
      educationField === null &&
      educationInstitution === null &&
      educationYear === null
        ? null
        : {
            degree: educationDegree.value,
            field: educationField ?? "",
            institution: educationInstitution ?? "",
            year: educationYear ?? "",
          };

    const completionInput = {
      full_name: limitedText(formData, "full_name", fieldErrors),
      phone: limitedText(formData, "phone", fieldErrors),
      location: limitedText(formData, "location", fieldErrors),
      work_authorization: workAuthorization.value,
      current_title: limitedText(formData, "current_title", fieldErrors),
      experience_level: experienceLevel.value,
      years_experience: yearsExperience,
      skills: checkedList(
        parseJsonArray(formText(formData, "skills")),
        "skills",
        "Skills",
        fieldErrors,
      ),
      work_experience: checkedRoles(
        formText(formData, "work_experience"),
        fieldErrors,
      ),
      education,
      job_titles_seeking: checkedList(
        splitCommaList(formText(formData, "job_titles_seeking")),
        "job_titles_seeking",
        "Job titles seeking",
        fieldErrors,
      ),
      remote_preference: remotePreference.value,
    };
    const industries = checkedList(
      parseJsonArray(formText(formData, "industries")),
      "industries",
      "Industries",
      fieldErrors,
    );
    const preferredLocations = checkedList(
      splitCommaList(formText(formData, "preferred_locations")),
      "preferred_locations",
      "Preferred locations",
      fieldErrors,
    );
    const salaryExpectation = limitedText(
      formData,
      "salary_expectation",
      fieldErrors,
    );
    const linkedinUrl = webUrl(formData, "linkedin_url", fieldErrors);
    const portfolioUrl = webUrl(formData, "portfolio_url", fieldErrors);

    const errorMessages = Object.values(fieldErrors);
    if (errorMessages.length > 0) {
      return {
        success: false,
        error: errorMessages.length === 1 ? errorMessages[0] : FIELDS_ERROR,
        fieldErrors,
      };
    }

    const completion = getProfileCompletion(completionInput);
    const existing = await loadProfileRow(auth.insforge, auth.userId);

    const payload = {
      id: auth.userId,
      full_name: completionInput.full_name,
      // Falls back to the stored address. The session is the authority on the
      // user's email, but if it ever returns without one, writing null would
      // erase a value that was already right.
      email: auth.email ?? existing?.email ?? null,
      phone: completionInput.phone,
      location: completionInput.location,
      current_title: completionInput.current_title,
      experience_level: completionInput.experience_level,
      years_experience: completionInput.years_experience,
      skills: completionInput.skills,
      industries,
      work_experience: completionInput.work_experience,
      education: completionInput.education,
      job_titles_seeking: completionInput.job_titles_seeking,
      remote_preference: completionInput.remote_preference,
      preferred_locations: preferredLocations,
      salary_expectation: salaryExpectation,
      linkedin_url: linkedinUrl,
      portfolio_url: portfolioUrl,
      work_authorization: completionInput.work_authorization,
      is_complete: completion.isComplete,
      updated_at: new Date().toISOString(),
    };

    if (existing === null) {
      const { error } = await auth.insforge.database
        .from("profiles")
        .insert([payload]);
      if (error) {
        console.error("[actions/profile] insert", error);
        return { success: false, error: SAVE_ERROR };
      }
    } else {
      const { error } = await auth.insforge.database
        .from("profiles")
        .update(payload)
        .eq("id", auth.userId);
      if (error) {
        console.error("[actions/profile] update", error);
        return { success: false, error: SAVE_ERROR };
      }
    }

    const completedNow = completion.isComplete
      ? await claimCompletionEvent(auth.insforge, auth.userId)
      : false;

    revalidatePath("/profile");
    return { success: true, completedNow };
  } catch (error) {
    console.error("[actions/profile] saveProfile", error);
    return { success: false, error: SAVE_ERROR };
  }
}

export async function uploadResume(
  formData: FormData,
): Promise<ProfileActionResult> {
  try {
    const auth = await getAuthedClient();
    if (!auth.ok) {
      return { success: false, error: auth.error };
    }

    const fileValue = formData.get("resume");
    if (!(fileValue instanceof File)) {
      return { success: false, error: "Choose a PDF resume to upload." };
    }

    if (fileValue.type !== "application/pdf") {
      return { success: false, error: "Resume must be a PDF." };
    }

    if (fileValue.size > MAX_RESUME_BYTES) {
      return { success: false, error: "Resume must be 5MB or smaller." };
    }

    const signature = new Uint8Array(
      await fileValue.slice(0, PDF_SIGNATURE.length).arrayBuffer(),
    );
    if (!PDF_SIGNATURE.every((byte, index) => signature[index] === byte)) {
      return { success: false, error: "Resume must be a PDF." };
    }

    const objectPath = `${auth.userId}/resume.pdf`;
    const { data: uploaded, error: uploadError } = await auth.insforge.storage
      .from("resumes")
      .upload(objectPath, fileValue);

    if (uploadError || !uploaded) {
      console.error("[actions/profile] upload", uploadError);
      return { success: false, error: UPLOAD_ERROR };
    }

    if (!keyBelongsToUser(uploaded.key, auth.userId)) {
      console.error("[actions/profile] upload key prefix mismatch", uploaded.key);
      await auth.insforge.storage.from("resumes").remove(uploaded.key);
      return { success: false, error: UPLOAD_ERROR };
    }

    const existing = await loadProfileRow(auth.insforge, auth.userId);
    const previousKey = existing?.resume_pdf_key ?? null;

    const resumeFields = {
      resume_pdf_url: uploaded.url,
      resume_pdf_key: uploaded.key,
      updated_at: new Date().toISOString(),
    };

    if (existing === null) {
      const { error } = await auth.insforge.database.from("profiles").insert([
        {
          id: auth.userId,
          email: auth.email,
          is_complete: false,
          ...resumeFields,
        },
      ]);
      if (error) {
        console.error("[actions/profile] resume insert", error);
        return { success: false, error: UPLOAD_ERROR };
      }
    } else {
      const { error } = await auth.insforge.database
        .from("profiles")
        .update(resumeFields)
        .eq("id", auth.userId);
      if (error) {
        console.error("[actions/profile] resume update", error);
        return { success: false, error: UPLOAD_ERROR };
      }
    }

    // Defensive, and currently unreachable: the object path is always
    // `{userId}/resume.pdf`, and the SDK documents standard PUT semantics
    // ("uploading to an existing key replaces the existing file"), so a
    // replacement returns the same key and there is nothing left behind. It
    // stays because the day the key scheme gains a hash or a timestamp is the
    // day every previous upload starts leaking.
    if (previousKey !== null && previousKey !== uploaded.key) {
      const { error: removeError } = await auth.insforge.storage
        .from("resumes")
        .remove(previousKey);
      if (removeError) {
        console.error("[actions/profile] remove previous resume", removeError);
      }
    }

    revalidatePath("/profile");
    return { success: true };
  } catch (error) {
    console.error("[actions/profile] uploadResume", error);
    return { success: false, error: UPLOAD_ERROR };
  }
}
