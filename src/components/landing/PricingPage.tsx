import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import '@fontsource/geist/400.css';
import '@fontsource/geist/500.css';
import '@fontsource/geist/600.css';
import { trackAnalyticsEvent } from '../../lib/analytics';
import { PRICING as WORDS } from '../../lib/sitePages';
import { covers } from './covers';
import { INSTAGRAM_DM, usePageBackground, usePageTitle, useReveal } from './pageHooks';
import { GiftCard, SaleHow } from './Sale';
import { Faq, SiteBar, SiteFoot } from './shared';
import './style.css';
import './pages.css';

// /pricing: one plan, what's in it, and how the trial works (MAG-92; owner, Dec 22).

const signup = (placement: string) => () => trackAnalyticsEvent('signup_cta_clicked', { placement });

function Worth() {
  const [profit, setProfit] = useState(400);
  return (
    <div className="vl-worth">
      <label htmlFor="vl-profit">{WORDS.worth.label}</label>
      <div className="vl-money">
        <span aria-hidden="true">$</span>
        <input
          id="vl-profit"
          inputMode="numeric"
          value={profit ? String(profit) : ''}
          placeholder="0"
          onChange={(event) => setProfit(Math.min(99999, Number(event.target.value.replace(/\D/g, '')) || 0))}
        />
      </div>
      <p aria-live="polite">{covers(profit)}</p>
    </div>
  );
}

export default function PricingPage() {
  const page = useRef<HTMLDivElement>(null);
  const viewed = useRef(false);
  const [opened, setOpened] = useState(false);
  useReveal(page);
  usePageBackground();
  usePageTitle(WORDS.title);
  useEffect(() => {
    if (viewed.current) return;
    viewed.current = true;
    trackAnalyticsEvent('commerce_landing_viewed', { page_path: window.location.pathname, landing_version: 'pricing' });
  }, []);
  const { plan, shoppers, worth, how, close } = WORDS;

  return (
    <div className="vl vl-page" ref={page}>
      <SiteBar />
      <main>
        <section className="vl-phead" aria-labelledby="vl-h1">
          <div className="vl-in">
            <h1 id="vl-h1">{opened ? WORDS.sale.heading : WORDS.heading}</h1>
            <p className="vl-lede">{opened ? WORDS.sale.lede : WORDS.lede}</p>
          </div>
        </section>
        <div className="vl-more">
          <div className="vl-in vl-plans">
            <GiftCard
              as="section"
              className="vl-plan"
              labelledBy="vl-plan"
              placement="pricing_plan"
              onOpen={() => setOpened(true)}
              regular={
                <p className="vl-pbig">
                  {plan.amount}
                  <span> {plan.per}</span>
                </p>
              }
            >
              {(price, sale) => (
                <>
                  <div className="vl-plan-top">
                    <h2 id="vl-plan" className="vl-plan-name">
                      {plan.name}
                    </h2>
                    {price}
                    {!sale && <p>{plan.note}</p>}
                    <Link className="vl-btn2 vl-ink" to="/signup" onClick={signup(sale ? 'pricing_plan_sale' : 'pricing_plan')}>
                      Start 14 days free
                    </Link>
                    {sale && <SaleHow placement="pricing_plan" />}
                  </div>
                  <ul>
                    {plan.list.map((line) => (
                      <li key={line}>
                        <Check size={17} strokeWidth={2.4} aria-hidden="true" />
                        {line}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </GiftCard>
            <section className="vl-shoppers" aria-labelledby="vl-shoppers">
              <h2 id="vl-shoppers" className="vl-plan-name">
                {shoppers.name}
              </h2>
              <p className="vl-free">{shoppers.amount}</p>
              <p>{shoppers.note}</p>
              <Link className="vl-shopline" to="/configurator" onClick={() => trackAnalyticsEvent('sample_configurator_cta_clicked', { placement: 'pricing' })}>
                Design your grillz
              </Link>
            </section>
          </div>

          <section className="vl-band vl-band--open" aria-labelledby="vl-worth">
            <div className="vl-in vl-split">
              <div>
                <h2 id="vl-worth">{worth.heading}</h2>
                <p className="vl-lede">{worth.lede}</p>
              </div>
              <Worth />
            </div>
          </section>

          <section className="vl-band" aria-labelledby="vl-how">
            <div className="vl-in">
              <h2 id="vl-how">{how.heading}</h2>
              <dl className="vl-when">
                {(opened ? WORDS.sale.how : how.list).map(([when, what]) => (
                  <div key={when} className="vl-rise">
                    <dt>{when}</dt>
                    <dd>{what}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </section>

          <section className="vl-band" aria-labelledby="vl-questions">
            <div className="vl-in vl-ask">
              <h2 id="vl-questions">{WORDS.faqHeading}</h2>
              <div className="vl-qcol">
                <Faq list={WORDS.faq} />
              </div>
            </div>
          </section>

          <section className="vl-band vl-final" aria-labelledby="vl-close">
            <div className="vl-in">
              <h2 id="vl-close">{close.heading}</h2>
              <p>{close.note}</p>
              <div className="vl-btns2">
                <Link className="vl-btn2 vl-ink" to="/signup" onClick={signup('pricing_close')}>
                  Start free
                </Link>
                <a className="vl-btn2" href={INSTAGRAM_DM} target="_blank" rel="noreferrer" onClick={() => trackAnalyticsEvent('contact_clicked', { placement: 'pricing_close', channel: 'instagram_dm' })}>
                  DM us a question
                </a>
              </div>
              <Link className="vl-shopline" to="/jewelers">
                See how it works
              </Link>
            </div>
          </section>
        </div>
      </main>
      <SiteFoot />
    </div>
  );
}
