import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useFlashSale } from '../../lib/useFlashSale';
import { SaleHint } from '../SaleHint';
import { Loader2 } from 'lucide-react';
import { Turnstile, useTurnstile } from '../Turnstile';
import { AuthPage } from '../auth/AuthPage';
import { openCheckout } from '../../lib/openShop';
import { analyticsContext } from '../../lib/analytics';

// /signup: a jeweler starts a free trial on their own (MAG-91: three fields).
// We create the shop with its link from their Instagram handle or shop name,
// sign them in right here and send them to Stripe for their card. The shop goes
// live, and the 14 days start, when the card is in. The welcome
// email's link or code confirms the email later.

type Session = { access_token: string; refresh_token: string };

export default function SignupPage() {
  const sale = useFlashSale();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [instagram, setInstagram] = useState('');
  const [website, setWebsite] = useState('');
  const human = useTurnstile();
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [sentMessage, setSentMessage] = useState('');
  const [error, setError] = useState<{ field?: string; message: string } | null>(null);
  const opened = useRef(Date.now());

  useEffect(() => {
    document.title = 'Start your free trial · VVS Lab';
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
      // A new account goes on to add its card; an existing one signs in from the email and is asked there.
      if (body.session && body.slug && (await openCheckout(body.session, body.slug))) return;
      setSentMessage(body.message ?? '');
      setState('sent');
    } catch {
      human.renew();
      setError({ message: 'Couldn’t reach VVS Lab. Check your connection and try again.' });
      setState('idle');
    }
  };

  if (state === 'sent') {
    return (
      <AuthPage
        title={<>Check your <em>email</em></>}
        lead={sentMessage || <>We sent a link to <strong>{email}</strong>. Open it on this phone and add your card, and {name || 'your shop'} goes live.</>}
        foot={<p>Nothing there in a minute? Check spam, or email <a href="mailto:salesteam@magpollo.com">salesteam@magpollo.com</a>.</p>}
      />
    );
  }

  return (
    <AuthPage
      title={<>Your own 3D grillz <em>builder</em></>}
      lead={`Customers design their set, see your price, send you the order and try it on with their camera. Free for 14 days${sale ? '' : ', then $149 a month'}.`}
      foot={<p>Already have a shop? <a href="/dashboard">Sign in</a></p>}
    >
      <SaleHint />
      <form className="auth-form" onSubmit={submit} noValidate>
        <label className="auth-field">
          <span>Shop name</span>
          <input value={name} maxLength={60} required onChange={(event) => setName(event.target.value)} autoComplete="organization" />
          {error?.field === 'name' && <small className="auth-error">{error.message}</small>}
        </label>

        <label className="auth-field">
          <span>Email</span>
          <input type="email" value={email} required onChange={(event) => setEmail(event.target.value)} autoComplete="email" inputMode="email" />
          <small className={error?.field === 'email' ? 'auth-error' : undefined}>{error?.field === 'email' ? error.message : 'Design requests arrive here. You can add more later.'}</small>
        </label>

        <label className="auth-field">
          <span>Instagram <span className="auth-optional">(optional)</span></span>
          <div className="auth-prefix"><em>@</em><input value={instagram} maxLength={31} onChange={(event) => setInstagram(event.target.value.replace(/^@/, ''))} autoCapitalize="none" spellCheck={false} /></div>
          <small className={error?.field === 'instagram' ? 'auth-error' : undefined}>{error?.field === 'instagram' ? error.message : 'Your builder’s link uses it.'}</small>
        </label>

        <div className="auth-trap" aria-hidden="true">
          <label>Website<input tabIndex={-1} autoComplete="off" value={website} onChange={(event) => setWebsite(event.target.value)} /></label>
        </div>

        <Turnstile key={human.widget} onToken={human.onToken} />
        {error && !error.field && <p className="auth-error" role="alert">{error.message}</p>}

        <button className="auth-button" type="submit" disabled={state === 'sending'}>
          {state === 'sending' ? <><Loader2 className="auth-spinner" size={18} /> Creating your shop…</> : 'Start my free trial'}
        </button>
        <p className="auth-note">You’ll add a card next and pay nothing today. Cancel within 14 days and you won’t be charged. By continuing you agree to the <a href="/terms" target="_blank" rel="noopener">Terms</a> and <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a>.</p>
      </form>
    </AuthPage>
  );
}
