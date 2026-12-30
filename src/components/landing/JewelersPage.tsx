import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import '@fontsource/geist/400.css';
import '@fontsource/geist/500.css';
import '@fontsource/geist/600.css';
import { trackAnalyticsEvent } from '../../lib/analytics';
import { JEWELERS as WORDS } from '../../lib/sitePages';
import { Demo } from './Demo';
import { INSTAGRAM_DM, usePageBackground, usePageTitle, useReveal } from './pageHooks';
import { PriceLine, SaleNote } from './Sale';
import { Faq, SiteBar, SiteFoot } from './shared';
import './style.css';
import './pages.css';

// /jewelers: the front door for people who make and sell grillz (MAG-92; owner, Dec 22).

const signup = (placement: string) => () => trackAnalyticsEvent('signup_cta_clicked', { placement });

export default function JewelersPage() {
  const page = useRef<HTMLDivElement>(null);
  const viewed = useRef(false);
  useReveal(page);
  usePageBackground();
  usePageTitle(WORDS.title);
  useEffect(() => {
    if (viewed.current) return;
    viewed.current = true;
    trackAnalyticsEvent('commerce_landing_viewed', { page_path: window.location.pathname, landing_version: 'jewelers' });
  }, []);

  return (
    <div className="vl vl-page" ref={page}>
      <SiteBar />
      <main>
        <section className="vl-jhero" aria-labelledby="vl-h1">
          <div className="vl-in vl-jhero-in">
            <div className="vl-jhero-words">
              <h1 id="vl-h1">{WORDS.heading}</h1>
              <p className="vl-lede">{WORDS.lede}</p>
              <div className="vl-btns2">
                <Link className="vl-btn2 vl-ink" to="/signup" onClick={signup('jewelers_hero')}>
                  Start free
                </Link>
                <Link className="vl-btn2" to="/pricing">
                  See pricing
                </Link>
              </div>
              <PriceLine regular="14 days free, no card. Then $149 a month." sale="14 days free, no card." />
              <SaleNote placement="jewelers_hero" />
            </div>
            <Demo />
          </div>
        </section>

        <div className="vl-more">
          <section className="vl-band" aria-labelledby="vl-dms">
            <div className="vl-in vl-versus">
              <div className="vl-versus-words">
                <h2 id="vl-dms">{WORDS.dms.heading}</h2>
                <p className="vl-lede">{WORDS.dms.lede}</p>
              </div>
              <div className="vl-versus-two">
                <figure className="vl-dm vl-rise" aria-label={WORDS.dms.threadLabel}>
                  {WORDS.dms.thread.map(([who, text]) => (
                    <p key={text} className={who === 'you' ? 'vl-you' : undefined}>
                      <span className="vl-sr">{who === 'you' ? 'You: ' : 'Customer: '}</span>
                      {text}
                    </p>
                  ))}
                  <figcaption>In DMs</figcaption>
                </figure>
                <figure className="vl-req vl-rise" aria-label={WORDS.dms.requestLabel}>
                  <div className="vl-leadcard">
                    <div className="vl-top">
                      <i aria-hidden="true">VV</i>
                      <span>VVS Lab · now</span>
                    </div>
                    <img src="/assets/vvs/jewelers/fangs.webp" alt="The customer’s design: iced teeth with fangs" width={720} height={480} loading="lazy" decoding="async" />
                    <div>
                      <b>New request from Dre</b>
                      <p>6 top · 10K yellow gold · iced · fangs</p>
                    </div>
                    <div className="vl-tags">
                      <span>$1,990 quoted</span>
                      <span>Phone checked</span>
                      <span>Mold kit by mail</span>
                    </div>
                  </div>
                  <figcaption>With your builder link</figcaption>
                </figure>
              </div>
            </div>
          </section>

          <section className="vl-band" aria-labelledby="vl-steps">
            <div className="vl-in">
              <h2 id="vl-steps">{WORDS.steps.heading}</h2>
              <ol className="vl-steps">
                {WORDS.steps.list.map(([title, note]) => (
                  <li key={title} className="vl-rise">
                    <h3>{title}</h3>
                    <p>{note}</p>
                  </li>
                ))}
              </ol>
            </div>
          </section>

          <section className="vl-band" aria-labelledby="vl-picks">
            <div className="vl-in">
              <h2 id="vl-picks">{WORDS.picks.heading}</h2>
              <p className="vl-lede">{WORDS.picks.lede}</p>
              <ul className="vl-picks">
                {WORDS.picks.list.map(([id, label]) => (
                  <li key={id} className="vl-rise">
                    <img src={`/assets/vvs/jewelers/${id}.webp`} alt={`${label} grillz in the 3D builder`} width={720} height={480} loading="lazy" decoding="async" />
                    <span>{label}</span>
                  </li>
                ))}
              </ul>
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
              <h2 id="vl-close">{WORDS.close.heading}</h2>
              <p>{WORDS.close.note}</p>
              <div className="vl-btns2">
                <Link className="vl-btn2 vl-ink" to="/signup" onClick={signup('jewelers_close')}>
                  Start free
                </Link>
                <a className="vl-btn2" href={INSTAGRAM_DM} target="_blank" rel="noreferrer" onClick={() => trackAnalyticsEvent('contact_clicked', { placement: 'jewelers_close', channel: 'instagram_dm' })}>
                  DM us a question
                </a>
              </div>
            </div>
          </section>
        </div>
      </main>
      <SiteFoot />
    </div>
  );
}
