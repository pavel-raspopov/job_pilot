import { updateSession, type CookieStore } from '@insforge/sdk/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { env } from '@/lib/env';

const PROTECTED_PREFIXES = ['/dashboard', '/profile', '/find-jobs'];

/**
 * Refresh the access token when it expires within this many seconds — longer
 * than the longest route's `maxDuration` (120 s). API routes call InsForge with
 * the cookie's token for their whole run; with the SDK's 60 s default, a token
 * that had 61 s left at the start of a two-minute research run expired
 * mid-run, and both synthesis calls failed with 401 after the run was charged
 * (measured 2026-10-23).
 */
const REFRESH_LEEWAY_SECONDS = 180;

type PendingCookie = {
  name: string;
  value: string;
  options?: Parameters<NextResponse['cookies']['set']>[2];
};

export async function proxy(request: NextRequest) {
  // The SDK's CookieStore.set/delete are declared as function overloads
  // ((name, value, options) | (options-object)). A single-signature arrow
  // implementation is not assignable to the overload union, so we cast the
  // object literal to CookieStore. At runtime updateSession only invokes the
  // (name, value, options) form, which Next.js request/response cookies
  // support directly.
  const requestCookies = {
    get: (name: string) => request.cookies.get(name),
    set: (name: string, value: string) => {
      request.cookies.set(name, value);
    },
    delete: (name: string) => {
      request.cookies.delete(name);
    },
  } as CookieStore;

  // Collected, not written straight onto a response: the pass-through response
  // must be built AFTER the refresh (below), and these then copied onto it.
  const pendingCookies: PendingCookie[] = [];
  const deletedCookies: string[] = [];
  const responseCookies = {
    get: (name: string) => pendingCookies.find((cookie) => cookie.name === name),
    set: (name: string, value: string, options?: PendingCookie['options']) => {
      pendingCookies.push({ name, value, options });
    },
    delete: (name: string) => {
      deletedCookies.push(name);
    },
  } as CookieStore;

  const { accessToken } = await updateSession({
    baseUrl: env.NEXT_PUBLIC_INSFORGE_URL,
    anonKey: env.NEXT_PUBLIC_INSFORGE_ANON_KEY,
    requestCookies,
    responseCookies,
    refreshLeewaySeconds: REFRESH_LEEWAY_SECONDS,
  });

  // Built only now: Next copies the request headers when this response is
  // constructed, and `updateSession` has just written the refreshed tokens into
  // the request's cookie header. Built earlier, the page or route handling this
  // very request would still read the old, expiring token — only the browser
  // would get the new one.
  const response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });
  for (const cookie of pendingCookies) {
    response.cookies.set(cookie.name, cookie.value, cookie.options);
  }
  for (const name of deletedCookies) {
    response.cookies.delete(name);
  }

  const isProtectedRoute = PROTECTED_PREFIXES.some((prefix) =>
    request.nextUrl.pathname.startsWith(prefix),
  );

  if (isProtectedRoute && !accessToken) {
    // Keep where the user was going; /login hands it to the OAuth action,
    // and lib/auth-flow.ts safeReturnPath re-validates it at the callback.
    const redirectUrl = new URL('/login', request.nextUrl.origin);
    redirectUrl.searchParams.set(
      'next',
      request.nextUrl.pathname + request.nextUrl.search,
    );
    return NextResponse.redirect(redirectUrl);
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico, sitemap.xml, robots.txt (metadata files)
     * - ingest (the PostHog proxy) and images / static image files
     *
     * Those are excluded because a refresh there buys nothing and races: a
     * PostHog beacon landing beside a page navigation inside the refresh
     * window made two requests refresh with the same refresh token at once,
     * and a single-use token would sign the user out on whichever lost.
     *
     * API routes ARE matched, for the session refresh only (none is in
     * PROTECTED_PREFIXES, so none is redirected). They call InsForge with the
     * cookie's token for up to `maxDuration`, and until Feature 13 nothing
     * refreshed it on that path: a user idle on a page past the token's
     * lifetime got 401s from every AI route.
     */
    '/((?!_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt|ingest|images/|.*\.(?:png|jpg|jpeg|svg|ico|webp)$).*)',
  ],
};
