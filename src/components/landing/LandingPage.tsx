import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { trackAnalyticsEvent } from '../../lib/analytics';
import '@fontsource/geist/400.css';
import '@fontsource/geist/500.css';
import '@fontsource/geist/600.css';
import { useTenant } from '../../lib/tenant/useTenant';
import { policyFaq } from '../../lib/tenant/policies';
import { fitLine, fittingsFor } from '../creator/after/afterLogic';
import { GETS, Q_GET, Q_SELL, WORDS } from './content';
import { INSTAGRAM_DM, usePageBackground, useReveal, useTabTitle } from './pageHooks';
import { GiftCard, PriceLine, SaleHow, SaleNote } from './Sale';
import { Faq, SiteBar, SiteFoot } from './shared';
import { showcaseBuilds } from './showcase';
import { HOME_TITLE } from './titles';
import './style.css';

// VVS Lab's front door: the page the owner signed off in the Creator Lab
// (docs/redesign/creator-lab, "the front door, final look", Nov 17). The hero sits
// over the live 3D piece, which turns through popular builds; below it, the strip
// of grillz words, what the jeweler receives, the price, questions and the close.

const HeroPiece = lazy(() => import('./HeroPiece'));

const BUILDER = '/configurator';
const SIGN_UP = '/signup';
/** How long each build stays on the piece (the prototype's pace). */
const SHOW_MS = 3800;

export default function LandingPage() {
  const tenant = useTenant();
  const builds = useMemo(() => showcaseBuilds(tenant), [tenant]);
  // MAG-211: the shoppers' questions, answered from the shop's config — and
  // the fit row says only what this shop offers, so the own site never
  // promises an in-store fitting (fittingsFor drops 'store' for vvslab).
  const fittings = useMemo(() => fittingsFor(tenant.config.catalog.molds, tenant.slug === 'vvslab'), [tenant.config.catalog.molds, tenant.slug]);
  const gets = useMemo(
    () =>
      GETS.map(([title, note]) => (title === 'The fit' ? ([title, fitLine(fittings)] as [string, string]) : ([title, note] as [string, string]))).filter(
        ([, note]) => note.length > 0,
      ),
    [fittings],
  );
  const getFaq = useMemo(() => [...Q_GET, ...policyFaq(tenant.config)], [tenant.config]);
  const [shown, setShown] = useState(0);
  const [pieceOn, setPieceOn] = useState(false);
  const [pieceReady, setPieceReady] = useState(false);
  const [qtab, setQtab] = useState<'get' | 'sell'>('get');
  const hero = useRef<HTMLElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const viewed = useRef(false);
  useReveal(page);

  useEffect(() => {
    if (viewed.current) return;
    viewed.current = true;
    trackAnalyticsEvent('commerce_landing_viewed', { page_path: window.location.pathname, landing_version: 'vvs_lab_front_door' });
  }, []);

  usePageBackground();
  useTabTitle(HOME_TITLE);

  // The 3D loads once the words have painted, so first paint never waits on three.js.
  useEffect(() => {
    const idle = window.requestIdleCallback ?? ((fn: () => void) => window.setTimeout(fn, 200));
    const cancel = window.cancelIdleCallback ?? window.clearTimeout;
    const id = idle(() => setPieceOn(true), { timeout: 1200 });
    return () => cancel(id);
  }, []);

  // The piece turns through the builds while the hero is on screen and the tab is visible.
  useEffect(() => {
    if (!pieceReady || builds.length < 2) return;
    let visible = true;
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
    });
    if (hero.current) io.observe(hero.current);
    const timer = window.setInterval(() => {
      if (visible && !document.hidden) setShown((i) => (i + 1) % builds.length);
    }, SHOW_MS);
    return () => {
      window.clearInterval(timer);
      io.disconnect();
    };
  }, [pieceReady, builds.length]);

  const onPieceReady = useCallback(() => setPieceReady(true), []);
  const build = builds[shown];

  const signup = (placement: string) => () => trackAnalyticsEvent('signup_cta_clicked', { placement });
  const design = (placement: string) => () => trackAnalyticsEvent('sample_configurator_cta_clicked', { placement });
  const dm = (placement: string) => () => trackAnalyticsEvent('contact_clicked', { placement, channel: 'instagram_dm' });

  return (
    <div className="vl" ref={page}>
      <SiteBar />

      <main>
        <section className="vl-hero" ref={hero} aria-labelledby="vl-h1">
          <div className={pieceReady ? 'vl-piece vl-piece--on' : 'vl-piece'} aria-hidden="true">
            {pieceOn && build && (
              <Suspense fallback={null}>
                <HeroPiece design={build.design} onReady={onPieceReady} />
              </Suspense>
            )}
          </div>
          <div className="vl-home vl-gut">
            {build && (
              <p className="vl-nowshow">
                <b aria-hidden="true" />
                <span>{build.caption}</span>
              </p>
            )}
            <h1 id="vl-h1">Design your grillz in 3D.</h1>
            <div className="vl-two">
              <p>
                See the price as you build.
                <br />
                Jewelers get orders with a deposit.
              </p>
            </div>
            <div className="vl-hcta">
              <Link className="vl-btn vl-ink" to={BUILDER} onClick={design('hero')}>
                Design your grillz
              </Link>
              <Link className="vl-btn" to="/jewelers" onClick={() => trackAnalyticsEvent('jewelers_page_clicked', { placement: 'hero' })}>
                Start free as a jeweler
              </Link>
            </div>
            {/* MAG-211 (decided Dec 1, 2026): the standard offer is $149/mo
                founding after a 14-day free trial, no card. Claim links and
                owner invites get the same 14 days (CLAIM_TRIAL_DAYS in
                src/lib/trial.ts, Dec 1 2026). Checkout charges $149: production
                STRIPE_PRICE_ID points at the $149 price since Dec 1, 2026
                (FOUNDING code archived). */}
            <PriceLine regular="Free to design · Shops: 14 days free, then $149/mo founding" sale="Free to design · Shops: 14 days free" />
            <SaleNote placement="home_hero" />
          </div>
        </section>

        <div className="vl-more">
          <div className="vl-words">
            <ul className="vl-sr" aria-label="Options in the builder">
              {WORDS.map((word) => (
                <li key={word}>{word}</li>
              ))}
            </ul>
            <div className="vl-track" aria-hidden="true">
              {[...WORDS, ...WORDS].map((word, i) => (
                <span key={i}>{word}</span>
              ))}
            </div>
          </div>

          <section className="vl-band" aria-labelledby="vl-send">
            <div className="vl-in vl-split">
              <div>
                <h2 id="vl-send">What happens when you hit send</h2>
                <p className="vl-lede">Your design reaches the jeweler exactly as you built it. Shops: this is every request.</p>
                <ul className="vl-gets">
                  {gets.map(([title, note]) => (
                    <li key={title}>
                      <b>{title}</b>
                      <span>{note}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <figure className="vl-phone" aria-label="Example of a new request on a jeweler’s phone">
                <div className="vl-scr">
                  <div className="vl-clock">
                    9:41<small>Monday, November 17</small>
                  </div>
                  <div className="vl-leadcard">
                    <div className="vl-top">
                      <i aria-hidden="true">VV</i>
                      <span>VVS Lab · now</span>
                    </div>
                    <div className="vl-mid">
                      <img src="/assets/options/grillz/look-iced-fangs.webp" alt="The customer’s design" width={84} height={84} loading="lazy" decoding="async" />
                      <div>
                        <b>New request from Dre</b>
                        <p>6 × 6 · 14K yellow gold · iced canines</p>
                      </div>
                    </div>
                    <div className="vl-tags">
                      <span>$3,840 quoted</span>
                      <span className="vl-paid">$960 deposit paid</span>
                      <span>Mold kit by mail</span>
                    </div>
                  </div>
                  <figcaption className="vl-exl">Example request</figcaption>
                </div>
              </figure>
            </div>
          </section>

          <section className="vl-band" aria-labelledby="vl-price">
            <div className="vl-in">
              <h2 id="vl-price">The price</h2>
              <div className="vl-pcards">
                <div className="vl-pcard">
                  <p className="vl-eyebrow">Designing</p>
                  <p className="vl-pbig">Free</p>
                  <p>You see your price as you build. Sending is free. A deposit starts your order and counts toward your grill.</p>
                  <Link className="vl-btn2 vl-ink" to={BUILDER} onClick={design('price_card')}>
                    Design your grillz
                  </Link>
                </div>
                <GiftCard
                  className="vl-pcard"
                  placement="price_card"
                  regular={
                    <p className="vl-pbig">
                      $149<span> a month</span>
                    </p>
                  }
                >
                  {(price, sale) => (
                    <>
                      <p className="vl-eyebrow">Shops</p>
                      {price}
                      <p>14 days free, no card. Your builder link, your prices, and requests and deposits sent straight to you.</p>
                      <div className="vl-btns2">
                        <Link className="vl-btn2 vl-ink" to={SIGN_UP} onClick={signup(sale ? 'price_card_sale' : 'price_card')}>
                          Start free
                        </Link>
                        <a className="vl-btn2" href={INSTAGRAM_DM} target="_blank" rel="noreferrer" onClick={dm('price_card')}>
                          DM “BUILD” for a demo
                        </a>
                      </div>
                      {sale && <SaleHow placement="price_card" />}
                    </>
                  )}
                </GiftCard>
              </div>
            </div>
          </section>

          <section className="vl-band" aria-labelledby="vl-questions">
            <div className="vl-in">
              <h2 id="vl-questions">Questions</h2>
              <div className="vl-qtabs" role="tablist" aria-label="Questions for">
                <button type="button" role="tab" id="vl-tab-get" aria-controls="vl-q-get" aria-selected={qtab === 'get'} onClick={() => setQtab('get')}>
                  Getting grillz
                </button>
                <button type="button" role="tab" id="vl-tab-sell" aria-controls="vl-q-sell" aria-selected={qtab === 'sell'} onClick={() => setQtab('sell')}>
                  Selling grillz
                </button>
              </div>
              <div className="vl-qcols" data-tab={qtab}>
                <div className="vl-qcol vl-get" id="vl-q-get" role="tabpanel" aria-labelledby="vl-h3-get">
                  <h3 id="vl-h3-get">Getting grillz</h3>
                  <Faq list={getFaq} />
                </div>
                <div className="vl-qcol vl-sell" id="vl-q-sell" role="tabpanel" aria-labelledby="vl-h3-sell">
                  <h3 id="vl-h3-sell">Selling grillz</h3>
                  <Faq list={Q_SELL} />
                </div>
              </div>
            </div>
          </section>

          <section className="vl-band vl-final" aria-labelledby="vl-close">
            <div className="vl-in">
              <h2 id="vl-close">Put it in your bio tonight.</h2>
              <p>14 days free, no card needed. Or DM “BUILD” and we’ll walk you through it.</p>
              <div className="vl-btns2">
                <Link className="vl-btn2 vl-ink" to={SIGN_UP} onClick={signup('final_cta')}>
                  Start free trial
                </Link>
                <a className="vl-btn2" href={INSTAGRAM_DM} target="_blank" rel="noreferrer" onClick={dm('final_cta')}>
                  DM “BUILD” for a demo
                </a>
              </div>
              <Link className="vl-shopline" to={BUILDER} onClick={design('final_cta')}>
                Or design your own grillz, free
              </Link>
            </div>
          </section>
        </div>
      </main>

      <SiteFoot note="Prices in the builder are the demo shop’s example prices." />
    </div>
  );
}
