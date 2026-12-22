import { Link } from 'react-router-dom';
import { trackAnalyticsEvent } from '../../lib/analytics';

// What the front door, /jewelers and /pricing share: the top bar, the footer and the question list.

const INSTAGRAM_PROFILE = 'https://www.instagram.com/vvslab.io/';

export function Faq({ list }: { list: readonly (readonly [string, string])[] }) {
  return (
    <div className="vl-faq">
      {list.map(([q, a]) => (
        <details key={q}>
          <summary>{q}</summary>
          <p>{a}</p>
        </details>
      ))}
    </div>
  );
}

export function SiteBar() {
  return (
    <header className="vl-bar vl-gut">
      <Link to="/" className="vl-mark" aria-label="VVS Lab home">
        <img src="/assets/email/vvs-mark-3d.png" alt="" width={54} height={24} />
        <span>Lab</span>
      </Link>
      <nav className="vl-bar-r" aria-label="Account">
        <Link className="vl-pill" to="/dashboard" onClick={() => trackAnalyticsEvent('sign_in_clicked', { placement: 'header' })}>
          Sign in
        </Link>
        <Link className="vl-pill vl-ink" to="/signup" onClick={() => trackAnalyticsEvent('signup_cta_clicked', { placement: 'header' })}>
          Start free
        </Link>
      </nav>
    </header>
  );
}

export function SiteFoot({ note }: { note?: string }) {
  return (
    <footer className="vl-foot">
      <div className="vl-in">
        <span>VVS Lab</span>
        <a href={INSTAGRAM_PROFILE} target="_blank" rel="noreferrer" onClick={() => trackAnalyticsEvent('contact_clicked', { placement: 'footer_profile', channel: 'instagram_dm' })}>
          @vvslab.io
        </a>
        <a href="/configurator">Design your grillz</a>
        <a href="/jewelers">For jewelers</a>
        <a href="/pricing">Pricing</a>
        <a href="/privacy">Privacy</a>
        <a href="/terms">Terms</a>
        {note && <span className="vl-fnote">{note}</span>}
      </div>
    </footer>
  );
}
