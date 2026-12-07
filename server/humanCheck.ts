import { isPlatformHost } from '../src/lib/platformHost.js';
import { slugForHost, type TenantEnv } from './tenants.js';

/**
 * May the check page post its token to this origin (MAG-242)? Only a verified shop domain, or one of our own
 * hosts. The origin must be exactly scheme and host (no path, query or fragment), https, except local dev.
 */
export async function humanCheckOriginAllowed(origin: string, env: TenantEnv): Promise<boolean> {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.origin !== origin.replace(/\/$/, '')) return false;
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return false;
  if (isPlatformHost(url.host)) return true;
  return (await slugForHost(url.host, env)) !== null;
}

/** GET /api/human-check?origin=… → { allowed }. Never cached: a shop's domain can be verified at any time. */
export async function handleHumanCheckOrigin(origin: string | null, env: TenantEnv): Promise<Response> {
  const allowed = origin ? await humanCheckOriginAllowed(origin, env) : false;
  return Response.json({ allowed }, { headers: { 'Cache-Control': 'no-store' } });
}
