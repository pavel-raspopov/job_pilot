/**
 * Shared pieces of the OAuth sign-in flow: the short-lived cookies that carry
 * state from `signInWithOAuthAction` to `/callback`, the return-path guard, and
 * the fixed error messages the login page may show.
 *
 * Why the PKCE verifier lives in a cookie: the SDK's server-side
 * `signInWithOAuth` returns `codeVerifier` and, when the caller ignores it,
 * falls back to `sessionStorage` — which on Node 26 is ONE store shared by the
 * whole server process (and on Node ≤24 does not exist at all). Every sign-in
 * then overwrote every other's verifier, and a deploy on an LTS runtime could
 * not sign anyone in. An httpOnly cookie binds the verifier to the browser that
 * started the flow, which is also what makes the code useless to anyone else.
 */

export const PKCE_COOKIE = 'jp_oauth_verifier';
export const RETURN_PATH_COOKIE = 'jp_oauth_next';

/** Ten minutes: long enough for a provider consent screen, no longer. */
export const OAUTH_COOKIE_MAX_AGE = 600;

export function oauthCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: OAUTH_COOKIE_MAX_AGE,
  };
}

export const DEFAULT_AFTER_LOGIN = '/dashboard';

const RETURNABLE_PREFIXES = ['/dashboard', '/profile', '/find-jobs'];

/**
 * Accept only a same-origin app path the proxy would have protected. Anything
 * else — absolute URLs, protocol-relative `//host`, backslash tricks, other
 * paths — falls back to the dashboard, so the parameter can never become an
 * open redirect.
 */
export function safeReturnPath(raw: string | null | undefined): string {
  if (!raw || raw.length > 512) return DEFAULT_AFTER_LOGIN;
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) {
    return DEFAULT_AFTER_LOGIN;
  }
  let pathname: string;
  try {
    const parsed = new URL(raw, 'http://placeholder.invalid');
    if (parsed.origin !== 'http://placeholder.invalid') return DEFAULT_AFTER_LOGIN;
    pathname = parsed.pathname;
  } catch {
    return DEFAULT_AFTER_LOGIN;
  }
  const allowed = RETURNABLE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  return allowed ? raw : DEFAULT_AFTER_LOGIN;
}

/**
 * The only messages `/login?error=` can display. The query carries a code,
 * never text, so a crafted link cannot put arbitrary words in the app's own
 * alert box.
 */
export const LOGIN_ERRORS = {
  missing_code: 'Sign-in did not return an authentication code. Please try again.',
  expired: 'Your sign-in took too long or was started in another browser. Please try again.',
  failed: 'Could not complete sign-in. Please try again.',
} as const;

export type LoginErrorCode = keyof typeof LOGIN_ERRORS;

export function loginErrorMessage(code: string | null): string | null {
  if (!code) return null;
  return code in LOGIN_ERRORS
    ? LOGIN_ERRORS[code as LoginErrorCode]
    : LOGIN_ERRORS.failed;
}
