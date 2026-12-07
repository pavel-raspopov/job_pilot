import { createServerClient } from '@insforge/sdk/ssr';
import { cookies } from 'next/headers';
import { cache } from 'react';
import { env } from '@/lib/env';

/**
 * InsForge server client for **read-only** session use.
 *
 * Use this in Server Components, Server Actions, and Route Handlers when you
 * only need to read the current user or query the database on their behalf.
 *
 * ⚠️ **Do NOT use this to sign in, sign out, or exchange OAuth codes.**
 * `createServerClient` receives the cookie store as read-only, so any call
 * that needs to WRITE session cookies (e.g. `auth.signOut()`,
 * `auth.exchangeOAuthCode()`, `auth.signInWithPassword()`) will silently fail
 * to persist the new session state.
 *
 * For cookie-writing auth calls, use `createAuthActions({ ..., cookies })`
 * directly from `@insforge/sdk/ssr` inside a Server Action or Route Handler.
 */
export async function createInsforgeServer() {
  const cookieStore = await cookies();

  return createServerClient({
    baseUrl: env.NEXT_PUBLIC_INSFORGE_URL,
    anonKey: env.NEXT_PUBLIC_INSFORGE_ANON_KEY,
    cookies: cookieStore,
  });
}

/**
 * The signed-in user for this request, or null — one InsForge round trip per
 * request however many server components ask. The app layout, the Navbar and
 * both homepage CTAs each used to call `getCurrentUser()` themselves.
 *
 * For display decisions only: pages and routes that gate data on the user
 * still check `error` from their own call.
 */
export const getSessionUser = cache(async () => {
  const insforge = await createInsforgeServer();
  const { data } = await insforge.auth.getCurrentUser();
  return data?.user ?? null;
});
