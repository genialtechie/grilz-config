import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { Turnstile, useTurnstile } from '../Turnstile';
import { openSetup } from '../../lib/openShop';
import { analyticsContext } from '../../lib/analytics';
import { codeDigits, verifyEmailCode } from '../../dashboard/emailCode';
import { Frame } from './Frame';

// /signup: step 1 of a jeweler setting up on their own (MAG-91: three fields).
// We create the shop, switched off, with its link from their Instagram handle or
// shop name, and sign them in right here. /signup/<shop> (SetupPage) takes it from
// there: prices, logo, their builder, then the card that puts it live.

type Session = { access_token: string; refresh_token: string };

/** The link the server will pick when it's free (slugFromHandle and slugFromName in server/signup.ts). */
const linkName = (instagram: string, name: string) =>
  (instagram.replace(/[._]+/g, ' ').trim() || name)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');

function CheckEmail({ email, slug, again }: { email: string; slug?: string; again: () => void }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    const failed = await verifyEmailCode(email, code);
    if (!failed) return window.location.assign(slug ? `/signup/${slug}` : '/dashboard');
    setError(failed);
    setBusy(false);
  };
  return (
    <Frame>
      <main className="su-main">
        <div className="su-head">
          <h1>Check your email.</h1>
          <p>We sent a link and a 6-digit code to <strong>{email}</strong>. Use either one to carry on.</p>
        </div>
        <form className="su-form" onSubmit={(event) => void submit(event)}>
          <label className="su-field">
            <span>Code</span>
            <input className="su-code" value={code} onChange={(event) => setCode(codeDigits(event.target.value))} inputMode="numeric" autoComplete="one-time-code" placeholder="123456" required />
          </label>
          {error && <p className="su-error" role="alert">{error}</p>}
          <button className="su-button" type="submit" disabled={busy || code.length !== 6}>{busy ? 'Checking…' : 'Continue'}</button>
        </form>
        <p className="su-muted">Nothing there? Check spam, or <button className="su-link" type="button" onClick={again}>try another email</button>.</p>
      </main>
    </Frame>
  );
}

export default function SignupPage() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [instagram, setInstagram] = useState('');
  const [website, setWebsite] = useState('');
  const human = useTurnstile();
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [slug, setSlug] = useState<string>();
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  const opened = useRef(Date.now());

  useEffect(() => {
    document.title = 'Set up your grillz builder · VVS Lab';
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setState('sending');
    try {
      const turnstile = await human.take();
      const response = await fetch('/api/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, instagram, turnstile, website, elapsedMs: Date.now() - opened.current, analytics: analyticsContext() }),
      });
      const body = (await response.json().catch(() => ({}))) as { message?: string; field?: string; slug?: string; session?: Session };
      if (!response.ok) {
        human.renew();
        setError({ field: body.field, message: body.message ?? 'Something went wrong. Try again.' });
        setState('idle');
        return;
      }
      // A new account carries on to its prices; an existing one signs in from the email first.
      if (body.session && body.slug && (await openSetup(body.session, body.slug))) return;
      setSlug(body.slug);
      setState('sent');
    } catch {
      human.renew();
      setError({ message: 'Couldn’t reach VVS Lab. Check your connection and try again.' });
      setState('idle');
    }
  };

  const again = () => {
    human.renew();
    setState('idle');
  };
  if (state === 'sent') return <CheckEmail email={email} slug={slug} again={again} />;

  const link = linkName(instagram, name);
  return (
    <Frame step={1} wide side={<a href="/dashboard">Sign in</a>}>
      <form className="su-main su-account" onSubmit={(event) => void submit(event)} noValidate>
        <img className="su-hero" src="/assets/vvs/jewelers/fangs.webp" alt="Iced gold grillz with fangs, from the 3D builder" width={720} height={480} />
        <div className="su-account__body">
          <div className="su-head">
            <h1>Set up your grillz builder.</h1>
            <p>Customers design a set in 3D, see your price and send you the order.</p>
          </div>
          <div className="su-form">
            <label className="su-field">
              <span>Shop name</span>
              <input value={name} maxLength={60} required onChange={(event) => setName(event.target.value)} autoComplete="organization" />
              {error?.field === 'name' && <small className="su-error" role="alert">{error.message}</small>}
            </label>
            <label className="su-field">
              <span>Email for your orders</span>
              <input type="email" value={email} required onChange={(event) => setEmail(event.target.value)} autoComplete="email" inputMode="email" />
              {error?.field === 'email' && <small className="su-error" role="alert">{error.message}</small>}
            </label>
            <label className="su-field">
              <span>Instagram (optional)</span>
              <input value={instagram ? `@${instagram}` : ''} placeholder="@" maxLength={32} onChange={(event) => setInstagram(event.target.value.replace(/^@+/, ''))} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
              {error?.field === 'instagram'
                ? <small className="su-error" role="alert">{error.message}</small>
                : link && <small>Your link: vvslab.io/b/<strong>{link}</strong></small>}
            </label>
            <div className="su-trap" aria-hidden="true">
              <label>Website<input tabIndex={-1} autoComplete="off" value={website} onChange={(event) => setWebsite(event.target.value)} /></label>
            </div>
            <Turnstile key={human.widget} onToken={human.onToken} />
          </div>
          <div className="su-foot">
            {error && !error.field && <p className="su-error" role="alert">{error.message}</p>}
            <button className="su-button" type="submit" disabled={state === 'sending'}>
              {state === 'sending' ? <><Loader2 className="su-spin" size={18} aria-hidden="true" /> Creating your shop…</> : 'Continue'}
            </button>
            <p className="su-fine">14 days free. You add a card at the end and pay $0 today. By continuing you agree to the <a href="/terms" target="_blank" rel="noopener">Terms</a> and <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a>.</p>
          </div>
        </div>
      </form>
    </Frame>
  );
}
