import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import type { Session } from '@supabase/supabase-js';
import { acceptInvites, myShops, type MyShop } from '../admin/data';
import { friendlyAuthError, supabase } from '../admin/supabase';
import { AuthPage } from '../components/auth/AuthPage';
import { takeEmailSignIn } from '../lib/emailSignIn';
import { codeDigits, verifyEmailCode } from './emailCode';
import { Shell } from './Shell';
import './desk.css';

// /dashboard: the jeweler's own console. Sign in with a magic link (accounts come
// from signup or a team invite), then work leads, change prices and options,
// see the week's numbers and manage the team. Row-level security limits every
// query to the shops the person belongs to.

function SignIn({ expired }: { expired?: boolean }) {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [error, setError] = useState('');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [checking, setChecking] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setState('sending');
    const { error: authError } = await supabase().auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      // Accounts come from signup or a team invite: an address without one gets no email.
      options: { emailRedirectTo: `${window.location.origin}/dashboard`, shouldCreateUser: false },
    });
    // Same answer whether or not the address has an account, so the form can't
    // be used to find out who's a customer.
    if (authError && !/signups? not allowed|not found|otp/i.test(authError.message)) {
      setError(friendlyAuthError(authError.message));
      setState('error');
    } else setState('sent');
  };

  const enterCode = async (event: FormEvent) => {
    event.preventDefault();
    setCodeError('');
    setChecking(true);
    // Signed in: the dashboard takes over from here.
    const failed = await verifyEmailCode(email, code);
    setChecking(false);
    if (failed) setCodeError(failed);
  };

  if (state === 'sent') {
    return (
      <AuthPage
        title="Check your email."
        lead={<>If <strong>{email}</strong> has a VVS Lab shop, a sign-in link is on its way. Tap it, or enter the 6-digit code from the email here.</>}
        foot={<p>Nothing there in a minute? Check spam, or <button className="auth-link" type="button" onClick={() => setState('idle')}>try another email</button>.</p>}
      >
        <form className="auth-form" onSubmit={enterCode}>
          <label className="auth-field">
            <span>Code</span>
            <input className="auth-code" value={code} onChange={(event) => setCode(codeDigits(event.target.value))} inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" placeholder="123456" required />
          </label>
          {codeError && <p className="auth-error" role="alert">{codeError}</p>}
          <button className="auth-button" type="submit" disabled={checking || code.length !== 6}>{checking ? 'Checking…' : 'Sign in'}</button>
        </form>
      </AuthPage>
    );
  }

  return (
    <AuthPage
      title={expired ? 'That link has expired.' : 'Sign in to your shop.'}
      lead={expired ? 'Sign-in links work once and expire after an hour. Enter your email and we’ll send a fresh one.' : 'We’ll email you a link. No password to remember.'}
      foot={<>
        <p>New to VVS Lab? <a href="/signup">Start a free trial</a></p>
        <p>Joining a shop’s team? Open the invite in your email.</p>
      </>}
    >
      <form className="auth-form" onSubmit={submit}>
        <label className="auth-field">
          <span>Email</span>
          <input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="email" inputMode="email" />
        </label>
        {state === 'error' && <p className="auth-error" role="alert">{error}</p>}
        <button className="auth-button" type="submit" disabled={state === 'sending'}>
          {state === 'sending' ? 'Sending…' : 'Email me a sign-in link'}
        </button>
      </form>
    </AuthPage>
  );
}

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

// /dashboard/welcome?token_hash=…&type=invite|magiclink&shop=<slug>: the link in
// our signup and team-invite emails. The browser client runs in PKCE mode, so it
// can't take the session from an implicit-flow link; it verifies the token
// itself, which also means a link scanner's GET doesn't spend it.
function Welcome() {
  const navigate = useNavigate();
  const started = useRef(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // main.tsx already took the token out of the URL (before analytics saw it).
    const link = takeEmailSignIn();
    if (!link) {
      setFailed(true);
      return;
    }
    const { tokenHash, type, shop } = link;
    void supabase()
      .auth.verifyOtp({ token_hash: tokenHash, type })
      .then(({ error }) => {
        if (error) setFailed(true);
        else navigate(SLUG.test(shop) ? `/dashboard/${shop}` : '/dashboard', { replace: true });
      });
  }, [navigate]);

  if (failed) return <SignIn expired />;
  return <AuthPage title="Signing you in…" lead="One moment." />;
}

function ShopPicker({ shops }: { shops: MyShop[] }) {
  if (shops.length === 1) return <Navigate to={`/dashboard/${shops[0].slug}`} replace />;
  return (
    <AuthPage title="Your shops." foot={<p><button className="auth-link" type="button" onClick={() => void supabase().auth.signOut()}>Sign out</button></p>}>
      <div className="auth-form">
        {shops.map((shop) => <Link key={shop.id} to={`/dashboard/${shop.slug}`} className="auth-button auth-button--quiet">{shop.name}</Link>)}
      </div>
    </AuthPage>
  );
}

export default function DashboardApp() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  // Shops (or the error loading them) belong to the person they were loaded for:
  // right after someone else signs in from an emailed link, the previous
  // person's list counts as still loading, never as the new person's.
  const [loaded, setLoaded] = useState<{ userId: string; shops: MyShop[] | null; error: string } | null>(null);
  const { pathname } = useLocation();
  const userId = session?.user.id;
  const current = loaded && loaded.userId === userId ? loaded : null;
  const shops = current?.shops ?? null;
  const error = current?.error ?? '';

  useEffect(() => {
    const db = supabase();
    void db.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = db.auth.onAuthStateChange((_event, next) => setSession(next));
    document.title = 'Your shop · VVS Lab';
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    // Per person, not per session object: token refreshes don't reload the shops.
    if (!userId) return;
    let cancelled = false;
    // Accept any pending invites for this email first, then list the shops.
    acceptInvites()
      .catch(() => 0)
      .then(() => myShops())
      .then((list) => !cancelled && setLoaded({ userId, shops: list, error: '' }))
      .catch((reason: Error) => !cancelled && setLoaded({ userId, shops: null, error: reason.message }));
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (pathname.replace(/\/$/, '') === '/dashboard/welcome') return <Welcome />;

  if (session === undefined || (session && !shops && !error)) return <div className="vd-loading" role="status">Opening your shop…</div>;
  if (!session) return <SignIn />;
  if (error || !shops?.length) {
    return (
      <AuthPage
        title={error ? 'Couldn’t load your shop.' : 'No shop yet.'}
        lead={error || <><strong>{session.user.email}</strong> isn’t on a shop’s team. Start your own, or ask the shop owner to invite this email.</>}
        foot={<p><button className="auth-link" type="button" onClick={() => void supabase().auth.signOut()}>Sign out</button></p>}
      >
        {!error && <a className="auth-button" href="/signup">Start a free trial</a>}
      </AuthPage>
    );
  }

  return (
    <Routes>
      <Route index element={<ShopPicker shops={shops} />} />
      <Route path=":slug/*" element={<Shell shops={shops} email={session.user.email ?? ''} reload={() => void myShops().then((list) => setLoaded({ userId: session.user.id, shops: list, error: '' }))} />} />
    </Routes>
  );
}
