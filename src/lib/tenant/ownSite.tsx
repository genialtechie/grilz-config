import { useEffect, useState, type ReactNode } from 'react';
import { TenantProvider } from './context';
import { inlineTenant, loadTenant, type LoadedTenant } from './loadTenant';
import { OWN_SITE_CONFIG } from './vvslab';

// VVS Lab's own site (the landing page and /configurator) reads the demo shop
// from admin like every other shop (Dec 2): whatever is published for
// "vvslab" in admin — prices, catalog, charms, answers — is what shoppers see.
// The bundled copy shows at once and stays when the server can't answer, so
// the own site never shows a loading screen or goes down with the database.

export const OWN_SITE_SLUG = 'vvslab';

type OwnSite = Extract<LoadedTenant, { state: 'ok' }>;

/** The bundled own site: what shows before admin's answer arrives, and if it never does. */
export const BUNDLED_OWN_SITE: OwnSite = {
  state: 'ok',
  slug: OWN_SITE_SLUG,
  demo: true,
  status: 'live',
  version: 0,
  config: OWN_SITE_CONFIG,
  preview: false,
  promos: false,
};

/**
 * Which own site to show once admin answers: admin's published config when it
 * loaded and is live; otherwise what is already on screen. The own site is
 * never paused or closed from here — a failed or odd answer keeps the builder up.
 */
export function pickOwnSite(current: OwnSite, result: LoadedTenant): OwnSite {
  if (result.state !== 'ok' || result.slug !== OWN_SITE_SLUG || result.status !== 'live') return current;
  return JSON.stringify(current) === JSON.stringify(result) ? current : result;
}

/** Admin's answer from an earlier page of this visit, so the builder opens on it when reached by a link in the app. */
let answered: OwnSite | null = null;

/** What the own site opens on: the visit's last answer, else the config the page came with, else the bundled copy. */
export function openingOwnSite(): OwnSite {
  if (answered) return answered;
  const inline = inlineTenant(OWN_SITE_SLUG);
  return inline ? pickOwnSite(BUNDLED_OWN_SITE, inline) : BUNDLED_OWN_SITE;
}

/** Takes admin's answer, and keeps it for the visit's next page. */
export function takeOwnSite(current: OwnSite, result: LoadedTenant): OwnSite {
  answered = pickOwnSite(current, result);
  return answered;
}

export function OwnSiteTenant({ children }: { children: ReactNode }) {
  const [site, setSite] = useState<OwnSite>(openingOwnSite);
  useEffect(() => {
    const abort = new AbortController();
    void loadTenant(OWN_SITE_SLUG, abort.signal).then((result) => {
      if (!abort.signal.aborted) setSite((current) => takeOwnSite(current, result));
    });
    return () => abort.abort();
  }, []);
  return (
    <TenantProvider slug={site.slug} config={site.config} demo={site.demo} version={site.version} promos={site.promos}>
      {children}
    </TenantProvider>
  );
}
