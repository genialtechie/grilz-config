import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { X } from 'lucide-react';
import { billingPortal, emailStatus, goLive, resendConfirmEmail, type MyShop } from '../admin/data';
import { onFreeTrial, trialDaysLeft } from '../lib/trial';
import { codeDigits, verifyEmailCode } from './emailCode';
import { useRequests } from './requests/requests';
import { liveConfig, loadShopConfig, settleWaiting, waitingEdits, type Loaded } from './shopConfig';
import { reasonText } from './ui';

// One thing at a time, in one line over the page: whatever matters most right now.
// It takes the place of the trial bar, the card pop-up, the email bar, the setup
// checklist, the logo card and the deposit offer.

const dismissKey = (shopId: string, what: string) => `vvs-dismissed:${shopId}:${what}`;
const dismissed = (shopId: string, what: string) => {
  try {
    return localStorage.getItem(dismissKey(shopId, what)) === '1';
  } catch {
    return false;
  }
};

function Line({ urgent, children, onClose }: { urgent?: boolean; children: ReactNode; onClose?: () => void }) {
  return (
    <div className="vd-prompt" data-urgent={urgent || undefined} role="status">
      <div>{children}</div>
      {onClose && <button className="vd-icon" type="button" aria-label="Not now" onClick={onClose}><X size={16} /></button>}
    </div>
  );
}

function ConfirmEmail({ email, slug, onDone }: { email: string; slug: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const [error, setError] = useState('');
  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setSaid('');
    try {
      await work();
    } catch (reason) {
      setError(reasonText(reason));
    } finally {
      setBusy(false);
    }
  };
  const resend = () => act(async () => {
    const result = await resendConfirmEmail(slug);
    if (result.confirmed) return onDone();
    setSaid(`Sent to ${email}.`);
    setOpen(true);
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void act(async () => {
      const failed = await verifyEmailCode(email, code);
      if (failed) setError(failed);
      else onDone();
    });
  };
  return (
    <Line urgent>
      <span>Confirm your email so requests reach you.</span>
      {open ? (
        <form className="vd-code" onSubmit={submit}>
          <input className="vd-input" aria-label="Code from the email" value={code} onChange={(event) => setCode(codeDigits(event.target.value))} inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" placeholder="6-digit code" required />
          <button className="vd-button vd-button--main" type="submit" disabled={busy || code.length !== 6}>Confirm</button>
        </form>
      ) : <button className="vd-textlink" type="button" onClick={() => setOpen(true)}>Enter the code</button>}
      <button className="vd-textlink" type="button" disabled={busy} onClick={() => void resend()}>Send it again</button>
      {said && <small>{said}</small>}
      {error && <small className="vd-error" role="alert">{error}</small>}
    </Line>
  );
}

export function PromptLine({ shop, email, reload }: { shop: MyShop; email: string; reload: () => void }) {
  const { pathname } = useLocation();
  const { list } = useRequests();
  const owner = shop.role !== 'staff';
  const base = `/dashboard/${shop.slug}`;
  const [confirmed, setConfirmed] = useState(true);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [justLive, setJustLive] = useState(false);
  const [round, setRound] = useState(0);

  useEffect(() => {
    emailStatus().then((status) => setConfirmed(status.confirmed)).catch(() => undefined);
  }, []);
  // Looked at again on each page, so a finished thing goes away.
  useEffect(() => {
    if (!owner) return;
    let gone = false;
    loadShopConfig(shop.slug).then((result) => !gone && setLoaded(result)).catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [owner, shop.slug, pathname, round]);

  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (reason) {
      setError(reasonText(reason));
    } finally {
      setBusy(false);
    }
  };
  const close = (what: string) => {
    try {
      localStorage.setItem(dismissKey(shop.id, what), '1');
    } catch {
      // Private mode: it comes back next time.
    }
    setRound((count) => count + 1);
  };
  const problem = error && <small className="vd-error" role="alert">{error}</small>;
  const trial = onFreeTrial(shop) ? trialDaysLeft(shop) : null;
  const trialLine = trial !== null && (
    <Line urgent={trial <= 3}>
      <span>{trial <= 1 ? 'Your free trial ends today.' : `Free trial, ${trial} days left.`}</span>
      {owner && <Link to={`${base}/settings`}>Add your card</Link>}
    </Line>
  );

  if (shop.billing_status === 'past_due') {
    return <Line urgent><span>Your last payment didn’t go through. Update your card to keep your builder on.</span>{owner && <button className="vd-textlink" type="button" disabled={busy} onClick={() => void act(async () => { window.location.href = (await billingPortal(shop.id)).url; })}>Update card</button>}{problem}</Line>;
  }
  if (!confirmed) return <ConfirmEmail email={email} slug={shop.slug} onDone={() => setConfirmed(true)} />;
  if (justLive) return <Line onClose={() => setJustLive(false)}><span><strong>You’re live.</strong> Put your link in your Instagram bio.</span><Link to={`${base}/share`}>Get your link</Link></Line>;
  if (shop.billing_status === 'canceled') return <Line urgent><span>Your plan is canceled.</span>{owner && <Link to={`${base}/settings`}>Start it again</Link>}</Line>;
  if (shop.status === 'draft' || shop.status === 'paused') {
    return (
      <Line urgent>
        <span>Your builder is off. Customers can’t open your link.</span>
        {owner && <button className="vd-textlink" type="button" disabled={busy} onClick={() => void act(async () => { await goLive(shop.id); setJustLive(true); reload(); })}>{busy ? 'Turning it on…' : 'Turn it on'}</button>}
        {problem}
      </Line>
    );
  }
  if (owner && loaded && waitingEdits(loaded)) {
    const settle = (keep: boolean) => void act(async () => { await settleWaiting(shop.slug, keep); setLoaded(await loadShopConfig(shop.slug, true)); });
    return (
      <Line>
        <span>You have older changes customers don’t see yet.</span>
        <button className="vd-textlink" type="button" disabled={busy} onClick={() => settle(true)}>Put them live</button>
        <button className="vd-textlink" type="button" disabled={busy} onClick={() => settle(false)}>Throw them away</button>
        {problem}
      </Line>
    );
  }
  if (trial !== null && trial <= 3) return trialLine || null;
  if (owner && loaded) {
    const config = liveConfig(loaded);
    if (config.pricing.source === 'default' && !pathname.endsWith('/shop')) return <Line urgent><span>Customers see our example prices.</span><Link to={`${base}/shop`}>Put yours in</Link></Line>;
    if (!config.brand.logo && !dismissed(shop.id, 'logo') && !pathname.endsWith('/look')) return <Line onClose={() => close('logo')}><span>Your builder has no logo yet.</span><Link to={`${base}/shop/look`}>Add it</Link></Line>;
    // Deposits start off (MAG-91): offered once requests come in.
    if (config.deposit.mode === 'none' && list?.length && !dismissed(shop.id, 'deposit') && !pathname.endsWith('/payments')) return <Line onClose={() => close('deposit')}><span>Take a deposit when someone sends you a design?</span><Link to={`${base}/settings/payments`}>Set it up</Link></Line>;
  }
  return trialLine || null;
}
