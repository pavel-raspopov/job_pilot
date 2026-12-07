import { inflateSync } from "node:zlib";

/**
 * Profile links a resume PDF carries as clickable link annotations.
 *
 * A CV often shows only the word "LinkedIn" or "GitHub" and keeps the URL in
 * the link behind it. A model reading the page sees the word, never the URL, so
 * no prompt can make it return one: measured 2026-12-07 on both CVs in
 * `assets/`, every engine and model left `linkedin_url` empty. The URL is in the
 * file's bytes, though, so it is read from there instead — deterministic and
 * free.
 *
 * Annotations sit either in plain objects or, from PDF 1.5, inside compressed
 * object streams, so both the raw bytes and the Flate streams are searched.
 *
 * The input is an uploaded file, so every loop here is bounded: the work runs
 * synchronously on the request's event loop, and an unbounded one would stall
 * every other request on the server. The 2026-12-07 review measured the first
 * version (a regex over the whole input) at 11 s for 200 KB of unclosed
 * `/URI(` entries. Real CVs have 11-15 streams and 4-6 `/URI` entries; the caps
 * below are far above that and keep the worst case to tens of milliseconds.
 */

/** Total bytes all streams may inflate to. */
const MAX_INFLATED_BYTES = 8 * 1024 * 1024;
/** Streams tried, successful or not: a failed inflate costs time, not budget. */
const MAX_STREAMS = 1_000;
/** `/URI` entries read across the whole file. */
const MAX_URI_ENTRIES = 500;
/** Characters scanned for one URI string before it is abandoned. */
const MAX_URI_LENGTH = 2_048;

/**
 * A LinkedIn profile URL. The optional subdomain is `www.`, the mobile `m.`, or
 * a country site (`uk.`, `de.`); a query is tolerated because share links carry
 * `?trk=…` / `?originalSubdomain=…` tracking.
 */
const LINKEDIN_PROFILE =
  /^https?:\/\/(?:[a-z]{1,3}\.)?linkedin\.com\/in\/[^/?#\s]+\/?(?:[?#]\S*)?$/i;
const GITHUB_PROFILE =
  /^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9-]+)\/?(?:[?#]\S*)?$/i;

function decodeLiteral(body: string): string {
  return body.replace(/\\([0-7]{1,3}|[\s\S])/g, (_, escaped: string) => {
    if (/^[0-7]+$/.test(escaped)) return String.fromCharCode(parseInt(escaped, 8));
    const named: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" };
    return named[escaped] ?? (escaped === "\n" || escaped === "\r" ? "" : escaped);
  });
}

function decodeHex(body: string): string {
  const hex = body.replace(/\s+/g, "");
  let out = "";
  for (let i = 0; i < hex.length; i += 2) {
    out += String.fromCharCode(parseInt(hex.slice(i, i + 2).padEnd(2, "0"), 16));
  }
  return out;
}

/** A UTF-16BE string starts with its byte-order mark; anything else is bytes. */
function toText(latin1: string): string {
  if (!latin1.startsWith("þÿ")) return latin1;
  const body = Buffer.from(latin1.slice(2), "latin1");
  // swap16() throws on an odd length; a dangling byte cannot be a character.
  const even = body.subarray(0, body.length - (body.length % 2));
  return Buffer.from(even).swap16().toString("utf16le");
}

/**
 * The PDF string starting at `start` — a literal `( … )` with balanced
 * parentheses and backslash escapes, or a hex `< … >` — decoded, or undefined
 * when there is none, or when it does not close within MAX_URI_LENGTH.
 */
function readPdfString(source: string, start: number): string | undefined {
  const limit = Math.min(source.length, start + MAX_URI_LENGTH);
  const open = source[start];

  if (open === "<") {
    const close = source.slice(start + 1, limit).indexOf(">");
    if (close < 0) return undefined;
    const body = source.slice(start + 1, start + 1 + close);
    return /^[0-9A-Fa-f\s]*$/.test(body) ? toText(decodeHex(body)) : undefined;
  }

  if (open !== "(") return undefined;
  let depth = 1;
  for (let i = start + 1; i < limit; i++) {
    const char = source[i];
    if (char === "\\") {
      i += 1; // the escaped character, whatever it is
    } else if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth -= 1;
      if (depth === 0) return toText(decodeLiteral(source.slice(start + 1, i)));
    }
  }
  return undefined;
}

/** Every `/URI` value in the PDF, decoded and trimmed, in document order. */
export function linkUrisFromPdf(bytes: Uint8Array): string[] {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const raw = buffer.toString("latin1");
  const sources = [raw];

  let budget = MAX_INFLATED_BYTES;
  let attempts = 0;
  const streamStart = /stream\r?\n/g;
  let match: RegExpExecArray | null;
  while (
    budget > 0 &&
    attempts < MAX_STREAMS &&
    (match = streamStart.exec(raw)) !== null
  ) {
    const start = match.index + match[0].length;
    const end = raw.indexOf("endstream", start);
    if (end < 0) break;
    streamStart.lastIndex = end + "endstream".length;
    attempts += 1;
    try {
      const inflated = inflateSync(buffer.subarray(start, end), {
        maxOutputLength: budget,
      });
      budget -= inflated.length;
      const text = inflated.toString("latin1");
      if (text.includes("/URI")) sources.push(text);
    } catch (error) {
      // Over the cap: stop, or a file of many such streams would cost the cap
      // once per stream. Not Flate, or damaged: skip just this one.
      if (error instanceof Error && "code" in error && error.code === "ERR_BUFFER_TOO_LARGE") {
        break;
      }
    }
  }

  const uris: string[] = [];
  let entries = 0;
  for (const source of sources) {
    let at = source.indexOf("/URI");
    while (at >= 0 && entries < MAX_URI_ENTRIES) {
      entries += 1;
      let valueStart = at + "/URI".length;
      while (valueStart < source.length && /\s/.test(source[valueStart])) valueStart += 1;
      const uri = readPdfString(source, valueStart)?.trim();
      if (uri) uris.push(uri);
      at = source.indexOf("/URI", valueStart);
    }
  }
  return uris;
}

/**
 * Drops trailing `)` the URL cannot balance. Generators that escape parentheses
 * write the link as `(https://…/in/name\))`; the escape decodes to a real `)`
 * that is not part of the address, and left on it turns one profile into two.
 */
function stripUnbalancedParens(url: string): string {
  return url.includes("(") ? url : url.replace(/\)+$/, "");
}

/** Comparable form of a LinkedIn profile URL: its `/in/` slug, lower-cased. */
function linkedInSlug(url: string): string | undefined {
  const match = /linkedin\.com\/in\/([^/?#\s]+)/i.exec(stripUnbalancedParens(url));
  if (!match) return undefined;
  try {
    return decodeURIComponent(match[1]).toLowerCase();
  } catch {
    return match[1].toLowerCase(); // a malformed %-escape: compare it as written
  }
}

/** True when both URLs name the same LinkedIn profile, however written. */
export function sameLinkedInProfile(a: string, b: string): boolean {
  const slugA = linkedInSlug(a);
  return slugA !== undefined && slugA === linkedInSlug(b);
}

/**
 * One form per profile, so `www.`, `m.`, a country site, `http:`, a tracking
 * query, letter case and a trailing slash all read as the same link. Counted as
 * distinct, two spellings of one profile made `profileLinksFromPdf` call the
 * PDF ambiguous and return nothing.
 */
function canonicalLinkedIn(uri: string): string | undefined {
  const cleaned = stripUnbalancedParens(uri);
  if (!LINKEDIN_PROFILE.test(cleaned)) return undefined;
  const slug = linkedInSlug(cleaned);
  return slug ? `https://www.linkedin.com/in/${encodeURIComponent(slug)}` : undefined;
}

/** GitHub usernames are case-insensitive, so the case is folded as well. */
function canonicalGitHub(uri: string): string | undefined {
  const match = GITHUB_PROFILE.exec(stripUnbalancedParens(uri));
  return match ? `https://github.com/${match[1].toLowerCase()}` : undefined;
}

/** The one distinct canonical URL, or undefined when none or several. */
function onlyMatch(
  uris: string[],
  canonicalise: (uri: string) => string | undefined,
): string | undefined {
  const distinct = new Set<string>();
  for (const uri of uris) {
    const canonical = canonicalise(uri);
    if (canonical) distinct.add(canonical);
  }
  return distinct.size === 1 ? [...distinct][0] : undefined;
}

/**
 * The LinkedIn and GitHub profile links in a resume PDF. A field is set only
 * when the PDF links exactly one such profile: two distinct ones (a reference's
 * LinkedIn, a former employer's GitHub org) are ambiguous, and a wrong
 * identity link is worse than none.
 */
export function profileLinksFromPdf(bytes: Uint8Array): {
  linkedin_url?: string;
  github_url?: string;
} {
  const uris = linkUrisFromPdf(bytes);
  const links: { linkedin_url?: string; github_url?: string } = {};
  const linkedin = onlyMatch(uris, canonicalLinkedIn);
  const github = onlyMatch(uris, canonicalGitHub);
  if (linkedin) links.linkedin_url = linkedin;
  if (github) links.github_url = github;
  return links;
}
