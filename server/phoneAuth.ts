import { createHash } from 'node:crypto';

// Verified phones for shoppers (owner's pick, Nov 17: Firebase phone auth). The
// browser signs in with a texted code (src/lib/phoneAuth.ts) and sends the
// Firebase ID token; this checks its signature against Google's public keys
// (with jose, the way Firebase documents for third-party JWT libraries) and
// reads the phone Firebase verified. firebase-admin isn't used: its jwks-rsa
// dependency require()s an ES-module-only jose and crashed on Vercel (Dec 2).
//
// Dev mode: without Firebase, tokens "dev:<10 digits>" pass when
// ALLOW_DEV_PHONE=1, never on a Vercel production deployment.

export type PhoneEnv = {
  /** The service account JSON from Firebase (Project settings, Service accounts). */
  FIREBASE_SERVICE_ACCOUNT?: string;
  /** Enough on its own to check ID tokens (they are signed by Google; no secret needed). */
  FIREBASE_PROJECT_ID?: string;
  ALLOW_DEV_PHONE?: string;
  VERCEL_ENV?: string;
  /** Salt for the stored phone hash (falls back to LEAD_TOKEN_SECRET, then the service key). */
  PHONE_HASH_SECRET?: string;
  LEAD_TOKEN_SECRET?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
};

export type PhoneCheck = { ok: true; phone: string; dev: boolean } | { ok: false; reason: 'missing' | 'invalid' | 'not_phone' | 'unconfigured' };

/** What a verified Firebase ID token says (the fields used here). */
export type DecodedPhoneToken = { phone_number?: string; firebase?: { sign_in_provider?: string } };
export type TokenVerifier = (token: string) => Promise<DecodedPhoneToken>;

const E164 = /^\+[1-9]\d{6,14}$/;
const MAX_TOKEN = 4096;

const devAllowed = (env: PhoneEnv) => env.ALLOW_DEV_PHONE === '1' && env.VERCEL_ENV !== 'production';
export const firebaseConfigured = (env: PhoneEnv) => Boolean(env.FIREBASE_SERVICE_ACCOUNT || env.FIREBASE_PROJECT_ID);

/** "dev:4045550199" (or 1 + 10 digits) as +14045550199. */
const devPhone = (token: string): string | null => {
  const match = token.match(/^dev:\+?1?(\d{10})$/);
  return match ? `+1${match[1]}` : null;
};

const GOOGLE_KEYS = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
let cached: { key: string; verify: TokenVerifier } | null = null;

/** The Firebase project the tokens must come from. */
const projectIdOf = (env: PhoneEnv) => {
  if (env.FIREBASE_PROJECT_ID) return env.FIREBASE_PROJECT_ID;
  try {
    return env.FIREBASE_SERVICE_ACCOUNT ? ((JSON.parse(env.FIREBASE_SERVICE_ACCOUNT) as { project_id?: string }).project_id ?? '') : '';
  } catch {
    return '';
  }
};

type KeyGetter = Parameters<typeof import('jose').jwtVerify>[1];

/**
 * Checks a Firebase ID token the way verifyIdToken does: RS256, signed by one of
 * Google's securetoken keys, issued by and for this project, not expired, with a
 * user id and a sign-in time in the past. `keys` is swapped for local keys in tests.
 */
export function firebaseTokenVerifier(projectId: string, keys: KeyGetter): TokenVerifier {
  return async (token) => {
    const { jwtVerify } = await import('jose');
    const { payload } = await jwtVerify(token, keys, {
      algorithms: ['RS256'],
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
      clockTolerance: 5,
    });
    if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128) throw new Error('token has no user');
    if (typeof payload.auth_time !== 'number' || payload.auth_time > Date.now() / 1000 + 5) throw new Error('bad auth_time');
    return payload as DecodedPhoneToken;
  };
}

/** The verifier for this env, against Google's live keys (cached by jose), made once per instance. */
async function adminVerifier(env: PhoneEnv): Promise<TokenVerifier> {
  const projectId = projectIdOf(env);
  if (cached?.key === projectId) return cached.verify;
  if (!projectId) throw new Error('no Firebase project id');
  const { createRemoteJWKSet } = await import('jose');
  const verify = firebaseTokenVerifier(projectId, createRemoteJWKSet(new URL(GOOGLE_KEYS)));
  cached = { key: projectId, verify };
  return verify;
}

/**
 * The phone a token proves, or why not. Never throws. `verifier` replaces
 * firebase-admin in tests.
 */
export async function verifyPhoneToken(token: unknown, env: PhoneEnv, verifier?: TokenVerifier): Promise<PhoneCheck> {
  if (typeof token !== 'string' || !token.trim()) return { ok: false, reason: 'missing' };
  if (token.length > MAX_TOKEN) return { ok: false, reason: 'invalid' };
  if (token.startsWith('dev:')) {
    const phone = devAllowed(env) ? devPhone(token) : null;
    return phone ? { ok: true, phone, dev: true } : { ok: false, reason: 'invalid' };
  }
  if (!verifier && !firebaseConfigured(env)) return { ok: false, reason: 'unconfigured' };
  try {
    const decoded = await (verifier ?? (await adminVerifier(env)))(token);
    // Only a phone sign-in proves the phone (an account linked to one later doesn't count here).
    const phone = decoded.phone_number;
    if (decoded.firebase?.sign_in_provider !== 'phone' || typeof phone !== 'string' || !E164.test(phone)) return { ok: false, reason: 'not_phone' };
    return { ok: true, phone, dev: false };
  } catch (error) {
    // Expired, forged, another project's, or a malformed service account: all mean "not verified".
    console.error('phone token rejected', error instanceof Error ? error.message.slice(0, 160) : 'unknown');
    return { ok: false, reason: 'invalid' };
  }
}

/** A salted hash of the phone, so the free-build count never stores the number itself. */
export const phoneHash = (phone: string, env: PhoneEnv) =>
  createHash('sha256')
    .update(`phone:${env.PHONE_HASH_SECRET || env.LEAD_TOKEN_SECRET || env.SUPABASE_SERVICE_ROLE_KEY || ''}:${phone}`)
    .digest('hex')
    .slice(0, 40);
