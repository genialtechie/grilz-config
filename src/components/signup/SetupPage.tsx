import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Camera, Check, Copy, Loader2 } from 'lucide-react';
import { acceptInvites, currentRow, goLive, myShops, readPriceList, startPlan, uploadLogo, type MyShop } from '../../admin/data';
import { supabase } from '../../admin/supabase';
import { loadShopConfig, publishChange, type Loaded } from '../../dashboard/shopConfig';
import { logoFile } from '../../dashboard/shrinkImage';
import { trackAnalyticsEvent } from '../../lib/analytics';
import { FLASH_SALE } from '../../lib/flashSale';
import { applyTable, emptyTable, hasPrices, sampleQuote, tableFrom, tableIssues, type PriceTable } from '../../lib/priceTable';
import { addRead, noReview, reviewCount, type Review } from '../../lib/readPrices';
import { monogram } from '../../lib/tenant/monogram';
import { needsCard, TRIAL_DAYS } from '../../lib/trial';
import { useFlashSale } from '../../lib/useFlashSale';
import { Frame } from './Frame';
import { PriceListBox } from './PriceListBox';
import { PriceTableForm } from './PriceTableForm';

// /signup/<shop>: the rest of sign-up, once the shop exists (MAG-261; order picked
// by Charles, Jan 1 2027): prices, logo, their own builder, then the card. Nothing
// is live until their prices are in and Stripe has the card. Every step saves, so
// someone who leaves comes back to the step they were on. Shops that are already
// on, and anyone who isn't the owner, go to the dashboard.

type Step = 'prices' | 'logo' | 'builder' | 'card' | 'live';
const NUMBER: Record<Step, number | undefined> = { prices: 2, logo: 3, builder: 4, card: 4, live: undefined };

/** Stripe tells us about the card a moment after sending them back, so look again for a while. */
const CARD_CHECKS = 15;
const usd = (value: number) => `$${value.toLocaleString('en-US')}`;

const draftKey = (slug: string) => `vvs-setup-prices:${slug}`;
/** Prices typed but not saved yet: phones drop a tab when someone goes to look up their price list. */
type Draft = { table: PriceTable; review: Review };
const readDraft = (slug: string): Draft | null => {
  try {
    const saved = JSON.parse(localStorage.getItem(draftKey(slug)) ?? 'null') as { table?: Partial<PriceTable>; review?: Partial<Review> } | null;
    return saved?.table ? { table: { ...emptyTable(), ...saved.table }, review: { ...noReview(), ...saved.review } } : null;
  } catch {
    return null;
  }
};
const writeDraft = (slug: string, draft: Draft | null) => {
  try {
    if (draft) localStorage.setItem(draftKey(slug), JSON.stringify(draft));
    else localStorage.removeItem(draftKey(slug));
  } catch {
    // Private mode: the table lives as long as the tab does.
  }
};
const message = (reason: unknown) => (reason instanceof Error ? reason.message : 'Something went wrong. Try again.');

function Logo({ loaded }: { loaded: Loaded }) {
  const { brand } = loaded.config;
  return (
    <div className="su-shop">
      {brand.logo ? <img src={brand.logo} alt="" /> : <span aria-hidden="true">{monogram(brand.name)}</span>}
      <strong>{brand.name}</strong>
    </div>
  );
}

function Prices({ shop, loaded, paid, onSaved }: { shop: MyShop; loaded: Loaded; paid: boolean; onSaved: (next: Loaded) => void }) {
  const { slug } = shop;
  const [{ table, review }, setDraft] = useState<Draft>(() => readDraft(slug) ?? { table: tableFrom(loaded.config), review: noReview() });
  const [filled, setFilled] = useState(false);
  const top = useRef<HTMLParagraphElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const page = useRef<HTMLElement>(null);
  const issues = useMemo(() => tableIssues(table), [table]);
  const sample = useMemo(() => sampleQuote(loaded.config, table), [loaded.config, table]);
  useEffect(() => writeDraft(slug, { table, review }), [slug, table, review]);
  const ready = hasPrices(table);
  // A set we're asking about is one thing to check, not two.
  const left = issues.filter((issue) => issue.at === 'row' || !review.sets[issue.id]).length + reviewCount(review);
  useEffect(() => {
    if (filled) top.current?.scrollIntoView({ block: 'center' });
  }, [filled]);

  const submit = async () => {
    if (left) {
      const first = page.current?.querySelector<HTMLElement>('[data-check]');
      first?.scrollIntoView({ block: 'center' });
      first?.querySelector<HTMLElement>('input, select')?.focus({ preventScroll: true });
      return;
    }
    setBusy(true);
    setError('');
    try {
      const next = await publishChange(slug, (config) => applyTable(config, table));
      writeDraft(slug, null);
      onSaved(next);
    } catch (reason) {
      setError(message(reason));
      setBusy(false);
    }
  };

  return (
    <main className="su-main su-split" ref={page}>
      <div>
        <div className="su-head">
          <h1>What do you charge?</h1>
          {paid && <p role="status">Your card is in. Put your prices in and you can go live.</p>}
        </div>
        <PriceListBox
          read={(list) => readPriceList(shop.id, list)}
          onRead={(prices) => {
            setDraft((now) => addRead(now.table, prices, now.review));
            setFilled(true);
            trackAnalyticsEvent('signup_prices_read', { shop: slug, to_check: prices.check.length, left_out: prices.leftOut.length });
          }}
        />
        {filled && (
          <p className="su-note su-filled" role="status" ref={top}>
            <strong>Filled in from your list.</strong> {left ? (left === 1 ? '1 thing to check below.' : `${left} things to check below.`) : 'Look it over, then tap These are right.'}
          </p>
        )}
        {review.leftOut.length > 0 && (
          <details className="su-left">
            <summary>{review.leftOut.length === 1 ? '1 price on your list has no box here' : `${review.leftOut.length} prices on your list have no box here`}</summary>
            <ul>{review.leftOut.map((item) => <li key={item}>{item}</li>)}</ul>
          </details>
        )}
        <PriceTableForm
          table={table}
          issues={issues}
          review={review}
          onChange={(next) => setDraft((now) => ({ ...now, table: next }))}
          onReview={(next) => setDraft((now) => ({ ...now, review: next }))}
        />
      </div>
      <div className="su-foot su-quote">
        <div className="su-quote__shop"><Logo loaded={loaded} /></div>
        <div className="su-quote__line" aria-live="polite">
          <span>Your customer sees<b>{sample?.label ?? 'Add a price to see it'}</b></span>
          <strong>{sample ? usd(sample.total) : ''}</strong>
        </div>
        {error && <p className="su-error" role="alert">{error}</p>}
        <button className="su-button" data-waiting={left > 0 || undefined} type="button" disabled={busy || !ready} onClick={() => void submit()}>
          {busy ? 'Saving…' : !ready ? 'Add at least one price' : left ? (left === 1 ? 'Check 1 more thing' : `Check ${left} things`) : 'These are right'}
        </button>
      </div>
    </main>
  );
}

function LogoStep({ shop, loaded, onSaved, onNext }: { shop: MyShop; loaded: Loaded; onSaved: (next: Loaded) => void; onNext: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const has = Boolean(loaded.config.brand.logo);
  const pick = async (picked: File | undefined) => {
    if (!picked || busy) return;
    setBusy(true);
    setError('');
    try {
      const url = await uploadLogo(shop.id, await logoFile(picked));
      onSaved(await publishChange(shop.slug, (config) => ({ ...config, brand: { ...config.brand, logo: url } })));
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="su-main">
      <div className="su-head">
        <h1>Add your logo.</h1>
        <p>It goes at the top of your builder. A photo of your sign or card works too.</p>
      </div>
      <div className="su-card su-card--flush">
        <Logo loaded={loaded} />
        <img className="su-card__set" src="/assets/vvs/jewelers/gold.webp" alt="" width={720} height={480} />
      </div>
      <label className="su-button su-button--plain su-file" data-busy={busy || undefined}>
        {busy ? <Loader2 className="su-spin" size={18} aria-hidden="true" /> : <Camera size={18} aria-hidden="true" />}
        {busy ? 'Saving…' : has ? 'Use a different one' : 'Add a logo or photo'}
        <input type="file" accept="image/*" disabled={busy} onChange={(event) => { void pick(event.target.files?.[0]); event.target.value = ''; }} />
      </label>
      {error && <p className="su-error" role="alert">{error}</p>}
      <div className="su-foot"><button className="su-button" type="button" disabled={busy} onClick={onNext}>{has ? 'Continue' : 'Skip for now'}</button></div>
    </main>
  );
}

function BuilderStep({ shop, loaded, onPrices, onNext }: { shop: MyShop; loaded: Loaded; onPrices: () => void; onNext: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [version, setVersion] = useState<number | null>(currentRow(loaded.configs)?.version ?? null);
  // After a save the loaded rows can be from before it: ask for the version that is there now.
  useEffect(() => {
    let gone = false;
    void loadShopConfig(shop.slug, true).then((now) => !gone && now && setVersion(currentRow(now.configs).version)).catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [shop.slug, loaded]);
  const next = async () => {
    setBusy(true);
    setError('');
    try {
      await onNext();
    } catch (reason) {
      setError(message(reason));
      setBusy(false);
    }
  };
  return (
    <main className="su-main su-main--builder">
      <div className="su-head">
        <h1>Your builder is ready.</h1>
        <p>Only you can see it for now. <button className="su-link" type="button" onClick={onPrices}>Change prices</button></p>
      </div>
      <div className="su-card su-card--flush su-frame">{version && <iframe key={version} title="Your builder" src={`/b/${shop.slug}?preview=${version}`} />}</div>
      <div className="su-foot">
        {error && <p className="su-error" role="alert">{error}</p>}
        <button className="su-button" type="button" disabled={busy} onClick={() => void next()}>{busy ? 'Turning it on…' : 'Go live'}</button>
      </div>
    </main>
  );
}

function CardStep({ shop, cameBack }: { shop: MyShop; cameBack: boolean }) {
  const sale = useFlashSale();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [first] = useState(() => new Date(Date.now() + TRIAL_DAYS * 864e5).toLocaleDateString('en-US', { month: 'long', day: 'numeric' }));
  const add = async () => {
    setBusy(true);
    setError('');
    try {
      window.location.assign((await startPlan(shop.id)).url);
    } catch (reason) {
      setError(message(reason));
      setBusy(false);
    }
  };
  // The phone's own Back from Stripe can show this page as it was left, button and all.
  useEffect(() => {
    const shown = (event: PageTransitionEvent) => event.persisted && setBusy(false);
    window.addEventListener('pageshow', shown);
    return () => window.removeEventListener('pageshow', shown);
  }, []);
  return (
    <main className="su-main">
      {cameBack && <p className="su-note" role="status"><strong>No card added yet.</strong> Your prices and logo are saved, and your builder is off until the card is in.</p>}
      <div className="su-head">
        <h1>Add a card to go live.</h1>
        <p>Your builder turns on right after. Cancel before {first} and you pay nothing.</p>
      </div>
      <dl className="su-card su-bill">
        <div><dt>Today</dt><dd>$0</dd></div>
        {sale && <div><dt>From {first}, for {FLASH_SALE.months} months</dt><dd>${FLASH_SALE.price} a month</dd></div>}
        <div><dt>{sale ? 'After that' : `From ${first}`}</dt><dd>${FLASH_SALE.regular} a month</dd></div>
      </dl>
      {sale && (
        <div className="su-sale">
          <img src="/assets/vvs/sale/bow.webp" alt="" width={80} height={78} />
          <p><strong>Flash sale price is on.</strong></p>
        </div>
      )}
      <div className="su-foot">
        {error && <p className="su-error" role="alert">{error}</p>}
        <button className="su-button" type="button" disabled={busy} onClick={() => void add()}>{busy ? 'Opening Stripe…' : 'Add card'}</button>
        <p className="su-fine">Your card goes in on Stripe’s secure page.</p>
      </div>
    </main>
  );
}

function Live({ slug }: { slug: string }) {
  const [copied, setCopied] = useState(false);
  const host = window.location.host;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/b/${slug}`);
      setCopied(true);
    } catch {
      // No clipboard here: the link is on screen, and one tap selects it.
    }
  };
  return (
    <main className="su-main">
      <img className="su-live" src="/assets/vvs/jewelers/fangs.webp" alt="" width={720} height={480} />
      <div className="su-head su-head--big">
        <h1>You’re live.</h1>
        <p>Put this link in your Instagram bio, and send it when someone asks how much.</p>
      </div>
      <div className="su-card su-share">
        <span className="su-share__link">{host}/b/<strong>{slug}</strong></span>
        <button className="su-button" type="button" onClick={() => void copy()}>{copied ? <Check size={18} aria-hidden="true" /> : <Copy size={18} aria-hidden="true" />}{copied ? 'Copied' : 'Copy link'}</button>
      </div>
      <p className="su-muted">In Instagram: <b>Edit profile</b>, <b>Links</b>, <b>Add external link</b>, then paste.</p>
      <div className="su-foot"><a className="su-button su-button--plain" href={`/dashboard/${slug}`}>Open my dashboard</a></div>
    </main>
  );
}

/** Where a shop picks up: whatever it hasn't done yet. */
const nextStep = (loaded: Loaded): Step => (loaded.config.pricing.source === 'default' ? 'prices' : loaded.config.brand.logo ? 'builder' : 'logo');

export default function SetupPage() {
  const { slug = '' } = useParams();
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const paid = search.get('billing') === 'done';
  const cameBack = search.get('card') === 'back';
  const [shop, setShop] = useState<MyShop | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [step, setStep] = useState<Step | null>(null);
  const [checks, setChecks] = useState(CARD_CHECKS);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  const show = useCallback((next: Step) => {
    setStep(next);
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    document.title = 'Set up your shop · VVS Lab';
  }, []);

  useEffect(() => {
    let gone = false;
    const leave = () => navigate(`/dashboard/${slug}`, { replace: true });
    const load = async () => {
      const { data } = await supabase().auth.getSession();
      if (gone) return;
      // The dashboard has the sign-in, and sends a shop that isn't finished back here.
      if (!data.session) return leave();
      await acceptInvites().catch(() => 0);
      const mine = (await myShops()).find((item) => item.slug === slug);
      if (gone) return;
      if (!mine || mine.role === 'staff') return leave();
      const on = mine.status === 'live' && paid;
      if (!on && mine.status !== 'draft') return leave();
      const config = await loadShopConfig(slug, true);
      if (gone) return;
      if (!config) throw new Error('Couldn’t open your shop. Try again.');
      // A shop we're building, or one finished but for the switch: its prices aren't this page's to redo.
      if (!on && !needsCard(mine) && config.config.pricing.source !== 'default') return leave();
      setShop(mine);
      setLoaded(config);
      setStep(on ? 'live' : cameBack && needsCard(mine) && config.config.pricing.source !== 'default' ? 'card' : nextStep(config));
    };
    setError('');
    load().catch((reason) => !gone && setError(message(reason)));
    return () => {
      gone = true;
    };
  }, [slug, paid, cameBack, navigate, attempt]);

  const waiting = Boolean(paid && shop && needsCard(shop));
  useEffect(() => {
    if (!waiting || !checks) return;
    const timer = window.setTimeout(() => {
      void myShops()
        .then((list) => {
          const now = list.find((item) => item.slug === slug);
          if (now && !needsCard(now)) {
            setShop(now);
            if (now.status === 'live') show('live');
          }
        })
        .catch(() => undefined)
        .finally(() => setChecks((left) => left - 1));
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [waiting, checks, slug, show]);

  useEffect(() => {
    if (step && !waiting) trackAnalyticsEvent('signup_step_viewed', { step, shop: slug });
  }, [step, waiting, slug]);

  if (error) {
    return (
      <Frame>
        <main className="su-main">
          <div className="su-head"><h1>That didn’t load.</h1><p>{error}</p></div>
          <button className="su-button" type="button" onClick={() => setAttempt((value) => value + 1)}>Try again</button>
        </main>
      </Frame>
    );
  }
  if (!shop || !loaded || !step) return <Frame><main className="su-main" role="status"><p className="su-muted">Opening your shop…</p></main></Frame>;
  // Never the card button here: a second try would start a second plan.
  if (waiting) {
    return (
      <Frame step={4}>
        <main className="su-main" aria-live="polite">
          <div className="su-head">
            <h1>Turning your builder on…</h1>
            {/* Previews use Stripe's sandbox, which doesn't report to the real database. */}
            <p>{window.location.hostname.endsWith('.vercel.app') ? 'This is a test version of the site, so a test card doesn’t turn the shop on. On vvslab.io this takes a few seconds, then you see your link.' : checks ? 'Your card is in. This takes a few seconds.' : 'Your card is in, but this is taking longer than usual. Refresh in a minute, or message VVS Lab.'}</p>
          </div>
        </main>
      </Frame>
    );
  }

  const back: Partial<Record<Step, Step>> = { logo: 'prices', builder: 'logo', card: 'builder' };
  const previous = back[step];
  return (
    <Frame step={NUMBER[step]} back={previous ? () => show(previous) : undefined} wide={step === 'prices' || step === 'builder'}>
      {step === 'prices' && <Prices shop={shop} loaded={loaded} paid={!needsCard(shop)} onSaved={(next) => { setLoaded(next); show('logo'); }} />}
      {step === 'logo' && <LogoStep shop={shop} loaded={loaded} onSaved={setLoaded} onNext={() => show('builder')} />}
      {step === 'builder' && (
        <BuilderStep
          shop={shop}
          loaded={loaded}
          onPrices={() => show('prices')}
          onNext={async () => {
            if (needsCard(shop)) return show('card');
            // The card came first (an emailed pay link): nothing left but the switch.
            await goLive(shop.id);
            show('live');
          }}
        />
      )}
      {step === 'card' && <CardStep shop={shop} cameBack={cameBack} />}
      {step === 'live' && <Live slug={slug} />}
    </Frame>
  );
}
