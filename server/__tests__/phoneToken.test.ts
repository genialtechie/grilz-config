// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { firebaseTokenVerifier, verifyPhoneToken } from '../phoneAuth.js';

// Real RS256 tokens against local keys standing in for Google's: the check
// firebase-admin used to do (it crashed on Vercel, Dec 2) now runs on jose alone.
const PROJECT = 'vvs-lab-test';
let privateKey: CryptoKey;
let otherKey: CryptoKey;
let verifier: ReturnType<typeof firebaseTokenVerifier>;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey as CryptoKey;
  otherKey = (await generateKeyPair('RS256')).privateKey as CryptoKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  verifier = firebaseTokenVerifier(PROJECT, createLocalJWKSet({ keys: [jwk] }));
});

const token = (claims: Record<string, unknown> = {}, opts: { key?: CryptoKey; aud?: string; iss?: string; exp?: string; sub?: string } = {}) =>
  new SignJWT({ phone_number: '+14045550199', firebase: { sign_in_provider: 'phone' }, auth_time: Math.floor(Date.now() / 1000) - 10, ...claims })
    .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
    .setSubject(opts.sub ?? 'user-1')
    .setIssuer(opts.iss ?? `https://securetoken.google.com/${PROJECT}`)
    .setAudience(opts.aud ?? PROJECT)
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? '1h')
    .sign(opts.key ?? privateKey);

const env = { FIREBASE_PROJECT_ID: PROJECT };
const check = async (t: Promise<string>) => verifyPhoneToken(await t, env, verifier);

describe('Firebase phone tokens, checked with jose', () => {
  it('accepts a phone sign-in for this project and reads the phone', async () => {
    expect(await check(token())).toEqual({ ok: true, phone: '+14045550199', dev: false });
  });
  it('rejects another project, a forged signature, an expired token and a missing user', async () => {
    for (const bad of [
      token({}, { aud: 'someone-else' }),
      token({}, { iss: 'https://securetoken.google.com/someone-else' }),
      token({}, { key: otherKey }),
      token({}, { exp: '-1m' }),
      token({}, { sub: '' }),
      token({ auth_time: Math.floor(Date.now() / 1000) + 600 }),
    ]) expect(await check(bad)).toMatchObject({ ok: false, reason: 'invalid' });
  });
  it('rejects a non-phone sign-in', async () => {
    expect(await check(token({ firebase: { sign_in_provider: 'google.com' } }))).toMatchObject({ ok: false, reason: 'not_phone' });
  });
  it('fails closed against the live keys for a token it cannot verify', async () => {
    expect(await verifyPhoneToken('not.a.token', env)).toMatchObject({ ok: false, reason: 'invalid' });
  });
});
