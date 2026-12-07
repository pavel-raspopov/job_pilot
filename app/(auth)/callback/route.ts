import { createAuthActions } from '@insforge/sdk/ssr';
import { cookies } from 'next/headers';
import { NextResponse, type NextRequest } from 'next/server';
import { env } from '@/lib/env';
import {
  PKCE_COOKIE,
  RETURN_PATH_COOKIE,
  safeReturnPath,
  type LoginErrorCode,
} from '@/lib/auth-flow';

function toLogin(origin: string, code: LoginErrorCode) {
  return NextResponse.redirect(new URL(`/login?error=${code}`, origin));
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('insforge_code');
  const origin = request.nextUrl.origin;
  const cookieStore = await cookies();

  // Read once and always delete: each verifier is single-use, and a stale one
  // must not linger for the next attempt.
  const verifier = cookieStore.get(PKCE_COOKIE)?.value;
  const returnPath = safeReturnPath(cookieStore.get(RETURN_PATH_COOKIE)?.value);
  cookieStore.delete(PKCE_COOKIE);
  cookieStore.delete(RETURN_PATH_COOKIE);

  if (!code) {
    return toLogin(origin, 'missing_code');
  }
  // No verifier means this browser did not start the flow (or it expired).
  // Refusing here is what stops a code minted for someone else from signing
  // this browser into their account.
  if (!verifier) {
    return toLogin(origin, 'expired');
  }

  try {
    const authActions = createAuthActions({
      baseUrl: env.NEXT_PUBLIC_INSFORGE_URL,
      anonKey: env.NEXT_PUBLIC_INSFORGE_ANON_KEY,
      cookies: cookieStore,
    });

    const { error } = await authActions.exchangeOAuthCode(code, verifier);

    if (error) {
      console.error('[auth/callback] exchangeOAuthCode', error);
      return toLogin(origin, 'failed');
    }
  } catch (error) {
    console.error('[auth/callback] exception', error);
    return toLogin(origin, 'failed');
  }

  return NextResponse.redirect(new URL(returnPath, origin));
}
