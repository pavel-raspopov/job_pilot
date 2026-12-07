'use server';

import { createAuthActions } from '@insforge/sdk/ssr';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { env } from '@/lib/env';
import {
  PKCE_COOKIE,
  RETURN_PATH_COOKIE,
  oauthCookieOptions,
  safeReturnPath,
} from '@/lib/auth-flow';

type OAuthProvider = 'google' | 'github';

type SignInWithOAuthResult = {
  success: boolean;
  url?: string;
  error?: string;
};

/**
 * The origin the OAuth callback is pinned to.
 *
 * We never accept an origin from the client. In production it MUST come from
 * `NEXT_PUBLIC_APP_URL`: request headers (`host`, `x-forwarded-host`) are
 * caller-controlled, and a callback URL steered to another host hands that
 * host the user's authorization code. Development falls back to the `host`
 * header, where the only caller is the developer.
 */
async function resolveAppOrigin(): Promise<string> {
  if (process.env.NEXT_PUBLIC_APP_URL) {
    return process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, '');
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('NEXT_PUBLIC_APP_URL must be set in production');
  }
  const headerList = await headers();
  const host = headerList.get('host');
  const proto = headerList.get('x-forwarded-proto') ?? 'http';
  if (!host) {
    throw new Error('Cannot resolve app origin: no host header');
  }
  return `${proto}://${host}`;
}

export async function signInWithOAuthAction(
  provider: OAuthProvider,
  returnPath?: string | null,
): Promise<SignInWithOAuthResult> {
  try {
    const origin = await resolveAppOrigin();
    const redirectTo = `${origin}/callback`;

    const cookieStore = await cookies();
    const authActions = createAuthActions({
      baseUrl: env.NEXT_PUBLIC_INSFORGE_URL,
      anonKey: env.NEXT_PUBLIC_INSFORGE_ANON_KEY,
      cookies: cookieStore,
    });

    const { data, error } = await authActions.signInWithOAuth(provider, {
      redirectTo,
      skipBrowserRedirect: true,
    });

    if (error || !data?.url || !data.codeVerifier) {
      console.error('[actions/auth] signInWithOAuth', error ?? 'no url or verifier');
      return {
        success: false,
        error: 'Could not start sign-in. Please try again.',
      };
    }

    // Bound to this browser; /callback reads and deletes it. See lib/auth-flow.ts.
    cookieStore.set(PKCE_COOKIE, data.codeVerifier, oauthCookieOptions());
    cookieStore.set(
      RETURN_PATH_COOKIE,
      safeReturnPath(returnPath),
      oauthCookieOptions(),
    );

    return { success: true, url: data.url };
  } catch (error) {
    console.error('[actions/auth] signInWithOAuth exception', error);
    return {
      success: false,
      error: 'Could not start sign-in. Please try again.',
    };
  }
}

/**
 * Sign the current user out.
 *
 * Uses `createAuthActions` (full CookieStore) so the session cookies are
 * actually deleted. Then invalidates the router cache with
 * `revalidatePath('/', 'layout')` before redirecting to `/login`, so any
 * cached RSC payloads showing authenticated-only UI (e.g. the "Log out"
 * button in the Navbar) are refetched on the next navigation.
 */
export async function signOutAction(): Promise<never> {
  try {
    const cookieStore = await cookies();
    const authActions = createAuthActions({
      baseUrl: env.NEXT_PUBLIC_INSFORGE_URL,
      anonKey: env.NEXT_PUBLIC_INSFORGE_ANON_KEY,
      cookies: cookieStore,
    });
    const { error } = await authActions.signOut();
    if (error) {
      console.error('[actions/auth] signOut', error);
    }
  } catch (error) {
    console.error('[actions/auth] signOut exception', error);
  }

  revalidatePath('/', 'layout');
  redirect('/login');
}
