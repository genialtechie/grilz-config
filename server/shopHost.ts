import { isPlatformHost } from '../src/lib/platformHost.js';
import { slugForHost, type TenantEnv } from './tenants.js';

/**
 * Does this request, arriving on this host, belong to the shop it names (MAG-243)? On our own hosts any shop may
 * be named. On a shop's own domain only that shop: a form on Gold Mouth's domain can't create a lead for Luckey.
 * No host fails closed.
 */
export async function hostMatchesShop(host: string | null, slug: string, env: TenantEnv): Promise<boolean> {
  if (!host) return false;
  if (isPlatformHost(host)) return true;
  return (await slugForHost(host, env)) === slug.toLowerCase();
}
