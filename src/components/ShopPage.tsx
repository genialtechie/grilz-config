import { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { usePostHog } from '@posthog/react';
import { withMixpanel } from '../lib/analytics';
import { CreatorShell } from './creator/CreatorShell';
import { loadable } from '../lib/loadable';
import { TenantProvider } from '../lib/tenant/context';
import { inlineTenant, loadTenant, type LoadedTenant } from '../lib/tenant/loadTenant';
import { builderVersionOf } from '../lib/tenant/builderVersion';

// MAG-212: the builder a shop's customers get is per-shop. v2 shops render
// the Grill Creator Lab (creator/); v1 shops render the old five-step
// Configurator, which stays in the repo for exactly this. The version lives
// on the published config, so a draft flip only reaches customers on publish
// — and a shop previews itself on v2 with ?preview=<draft version> first.
const CreatorApp = loadable(() => import('./creator/CreatorApp'));
const OldBuilderApp = loadable(() => import('./Configurator'));
// The builder's code starts loading with this page, not after the shop's config arrives. The server's tag says
// which builder that is (as in CreatorShell); a wrong guess, like a draft on the other one, only loads later.
const oldBuilder = typeof document !== 'undefined' && document.querySelector('meta[name="vvs-builder"]')?.getAttribute('content') === 'v1';
void (oldBuilder ? OldBuilderApp : CreatorApp).preload();

// /b/<slug>: a shop's own builder. Loads the shop's published config, then
// renders the shared builder inside that shop's brand.

function StatePage({ title, text, action }: { title: string; text: string; action?: { label: string; href: string } }) {
  return (
    <main className="shop-state">
      <div className="shop-state__card">
        <h1>{title}</h1>
        <p>{text}</p>
        {action && (
          <a className="primary-button" href={action.href}>
            {action.label}
          </a>
        )}
      </div>
    </main>
  );
}

function Loading() {
  return (
    <div className="route-loader" role="status">
      <span />
      Loading the builder
    </div>
  );
}

export default function ShopPage({ slug: slugProp }: { slug?: string } = {}) {
  const params = useParams();
  const slug = slugProp ?? params.slug ?? '';
  const [search] = useSearchParams();
  // ?preview=<version>: a signed-in admin or shop member checking an unpublished draft.
  const previewVersion = Number(search.get('preview')) || null;
  // Back from the shop's Stripe checkout (?deposit=paid): the creator's after flow says so and shows "Order started".
  const posthog = usePostHog();
  // The page arrives with the shop's config in it, so the builder shows at once (drafts are always fetched).
  const [loaded, setLoaded] = useState<LoadedTenant | null>(() => (previewVersion ? null : inlineTenant(slug.toLowerCase())));
  const [attempt, setAttempt] = useState(0);
  // What `loaded` was started for: the state above already holds the page's config for the first run.
  const request = `${slug}|${attempt}|${previewVersion}`;
  const started = useRef(request);

  useEffect(() => {
    const abort = new AbortController();
    if (started.current !== request) {
      started.current = request;
      setLoaded(previewVersion ? null : inlineTenant(slug.toLowerCase()));
    }
    const load = async () => {
      let preview: { version: number; token: string | null } | undefined;
      if (previewVersion) {
        // The Supabase client only loads for previews, never for customers.
        const { accessToken } = await import('../admin/supabase');
        preview = { version: previewVersion, token: await accessToken().catch(() => null) };
      }
      const result = await loadTenant(slug.toLowerCase(), abort.signal, preview);
      if (abort.signal.aborted) return;
      // The page's copy can be a few minutes old; this answer is the latest. It replaces
      // the copy only when it differs (a new price list, a paused shop), and a failed
      // check keeps the builder that is already on screen.
      setLoaded((current) => {
        if (!current) return result;
        if (result.state === 'unavailable') return current;
        return JSON.stringify(current) === JSON.stringify(result) ? current : result;
      });
    };
    void load();
    return () => abort.abort();
  }, [slug, attempt, previewVersion, request]);

  useEffect(() => {
    if (loaded?.state !== 'ok') return;
    // Every event from this page is attributed to the shop.
    if (loaded.preview) return;
    posthog.register({ tenant: loaded.slug });
    posthog.group('tenant', loaded.slug);
    // Same tenant attribution for Mixpanel (its events otherwise lack it).
    withMixpanel((mp) => mp.set_group('tenant', loaded.slug));
    document.title = `Design your custom grillz · ${loaded.config.brand.name}`;
    return () => {
      posthog.unregister('tenant');
      withMixpanel((mp) => mp.unregister('tenant'));
    };
  }, [loaded, posthog]);

  if (!loaded) return <Loading />;
  if (loaded.state === 'not_found') {
    return <StatePage title="This builder isn’t open" text="The link may be wrong, or the shop hasn’t switched its builder on yet. Check with the shop that sent it." action={{ label: 'Shop owner? Sign in', href: '/dashboard' }} />;
  }
  if (loaded.state === 'sign_in') {
    return <StatePage title="Sign in to preview" text="Drafts are only visible to the shop's team and VVS Lab." action={{ label: 'Sign in', href: '/admin' }} />;
  }
  if (loaded.state === 'unavailable') {
    return (
      <main className="shop-state">
        <div className="shop-state__card">
          <h1>We couldn&apos;t load this builder</h1>
          <p>Check your connection and try again.</p>
          <button className="primary-button" type="button" onClick={() => setAttempt((value) => value + 1)}>
            Try again
          </button>
        </div>
      </main>
    );
  }
  if (loaded.status === 'offboarded') {
    return <StatePage title="This builder is closed" text={`${loaded.config.brand.name} no longer takes designs here. Contact the shop directly.`} />;
  }
  if (loaded.status !== 'live') {
    const { brand } = loaded.config;
    return (
      <StatePage
        title={`${brand.name} will be back soon`}
        text="This builder is taking a short break."
        action={brand.instagram ? { label: `Message @${brand.instagram}`, href: `https://ig.me/m/${brand.instagram}` } : undefined}
      />
    );
  }
  return (
    <>
    <TenantProvider slug={loaded.slug} config={loaded.config} demo={loaded.demo} version={loaded.version} preview={loaded.preview} promos={loaded.promos}>
      {/* Framed in the dashboard or in sign-up, the page round it says so, and this would cover the builder. */}
      {loaded.preview && window.parent === window && (
        <div className="preview-banner" role="status">
          Draft preview · v{loaded.version} · customers can&apos;t see this yet
        </div>
      )}
      {builderVersionOf(loaded.config) === 'v1' ? <OldBuilderApp fallback={<CreatorShell />} /> : <CreatorApp fallback={<CreatorShell />} />}
    </TenantProvider>
    </>
  );
}
