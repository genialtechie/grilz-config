import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleHumanCheckOrigin, humanCheckOriginAllowed } from '../humanCheck';
import { isOwnTurnstileHost, verifyTurnstile } from '../spam';

// MAG-242: the check runs on vvslab.io in an iframe for shop domains, so the token must name one of our hosts,
// and the check page only posts to a verified shop origin (or one of ours).

const env = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service-key', TURNSTILE_SECRET_KEY: 'secret' };
const TOKEN = 'token-long-enough-1234';

afterEach(() => vi.unstubAllGlobals());

const siteverify = (body: object) => {
  const fetch = vi.fn(async () => Response.json(body));
  vi.stubGlobal('fetch', fetch);
  return fetch;
};
// tenant_domains lookup: rows for one domain (or none).
const domainRows = (rows: object[]) => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json(rows)));
};

describe('verifyTurnstile: the token must be issued for one of our hosts', () => {
  it('accepts a token issued on our own domain, subdomains and local dev', async () => {
    for (const hostname of ['vvslab.io', 'vvslab.magpollo.com', 'new.vvslab.magpollo.com', 'localhost', '127.0.0.1']) {
      siteverify({ success: true, hostname });
      expect(await verifyTurnstile(TOKEN, '1.2.3.4', env), hostname).toBe(true);
    }
  });

  it('refuses a valid token issued for a shop domain', async () => {
    siteverify({ success: true, hostname: 'slumgoddessgrillz.com' });
    expect(await verifyTurnstile(TOKEN, '1.2.3.4', env)).toBe(false);
  });

  it('refuses a token with no hostname, or a hostname that only looks like ours', async () => {
    for (const body of [{ success: true }, { success: true, hostname: 'notvvslab.io' }, { success: true, hostname: 'vvslab.io.evil.com' }]) {
      siteverify(body);
      expect(await verifyTurnstile(TOKEN, '1.2.3.4', env), JSON.stringify(body)).toBe(false);
    }
  });

  it('refuses a token Cloudflare rejects, whatever the host', async () => {
    siteverify({ success: false, hostname: 'vvslab.io' });
    expect(await verifyTurnstile(TOKEN, '1.2.3.4', env)).toBe(false);
  });

  it('passes when Turnstile is not configured, without asking Cloudflare', async () => {
    const fetch = siteverify({ success: true, hostname: 'vvslab.io' });
    expect(await verifyTurnstile(TOKEN, '1.2.3.4', { ...env, TURNSTILE_SECRET_KEY: undefined })).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('matches our hosts exactly or as a subdomain', () => {
    expect(isOwnTurnstileHost('vvslab.io')).toBe(true);
    expect(isOwnTurnstileHost('shop.vvslab.io')).toBe(true);
    expect(isOwnTurnstileHost('evilvvslab.io')).toBe(false);
    expect(isOwnTurnstileHost(undefined)).toBe(false);
  });
});

describe('humanCheckOriginAllowed: where the check page may post its token', () => {
  it('allows our own hosts without a lookup', async () => {
    const fetch = siteverify([]);
    expect(await humanCheckOriginAllowed('https://vvslab.io', env)).toBe(true);
    expect(await humanCheckOriginAllowed('https://vvslab.magpollo.com', env)).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('allows a verified shop domain', async () => {
    domainRows([{ tenants: { slug: 'gold-check-one', status: 'live' } }]);
    expect(await humanCheckOriginAllowed('https://build.goldcheck-one.com', env)).toBe(true);
  });

  it('refuses a domain that is not a verified shop domain', async () => {
    domainRows([]);
    expect(await humanCheckOriginAllowed('https://evil-check-two.com', env)).toBe(false);
  });

  it('refuses anything that is not a bare https origin', async () => {
    const fetch = siteverify([]);
    for (const origin of ['https://vvslab.io/path', 'https://vvslab.io?x=1', 'https://vvslab.io#x', 'http://vvslab.io', 'javascript:alert(1)', 'not a url', '']) {
      expect(await humanCheckOriginAllowed(origin, env), origin).toBe(false);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('allows local dev over http, and only there', async () => {
    expect(await humanCheckOriginAllowed('http://localhost:5173', env)).toBe(true);
    expect(await humanCheckOriginAllowed('http://goldcheck-three.com', env)).toBe(false);
  });

  it('answers the route as JSON that is never cached', async () => {
    const response = await handleHumanCheckOrigin('https://vvslab.io', env);
    expect(await response.json()).toEqual({ allowed: true });
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await (await handleHumanCheckOrigin(null, env)).json()).toEqual({ allowed: false });
  });
});
