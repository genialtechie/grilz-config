import { isPlatformHost } from '../src/lib/platformHost.js';
import { lookupHost, type TenantEnv } from './tenants.js';

/**
 * Does this request, arriving on this host, belong to the shop it names (MAG-243)? On our own hosts any shop may
 * be named. On a shop's own domain only that shop: a form on Gold Mouth's domain can't create a lead for Luckey.
 * No host fails closed. 'unavailable': the database couldn't say, so the request is worth retrying.
 */
export async function shopOnHost(host: string | null, slug: string, env: TenantEnv): Promise<'yes' | 'no' | 'unavailable'> {
  if (!host) return 'no';
  if (isPlatformHost(host)) return 'yes';
  const lookup = await lookupHost(host, env);
  if (!lookup.ok) return 'unavailable';
  return lookup.slug === slug.toLowerCase() ? 'yes' : 'no';
}

/** The same as yes or no: a host that can't be looked up is a no. */
export const hostMatchesShop = async (host: string | null, slug: string, env: TenantEnv): Promise<boolean> => (await shopOnHost(host, slug, env)) === 'yes';
