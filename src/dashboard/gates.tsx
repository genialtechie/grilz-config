import { useEffect, useState, type ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { Download } from 'lucide-react';
import { exportShopData, startPlan, type MyShop } from '../admin/data';
import { AuthPage } from '../components/auth/AuthPage';
import { SaleHint } from '../components/SaleHint';
import { supabase } from '../admin/supabase';
import { needsCard, trialExpired } from '../lib/trial';
import { reasonText } from './ui';

// The pages that stand in for the dashboard: a sign-up that isn't finished, and a free
// trial that ended. Each says what happened and has the one button that fixes it.

/** Stripe tells us about the card a moment after sending them back, so look again for a while. */
const CARD_CHECKS = 15;

export async function downloadShopData(shop: MyShop) {
  const data = await exportShopData(shop);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  link.download = `${shop.slug}-vvslab-export-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
}

function CardGate({ shop, reload }: { shop: MyShop; reload: () => void }) {
  const [paid] = useState(() => new URLSearchParams(window.location.search).get('billing') === 'done');
  const [checks, setChecks] = useState(paid ? CARD_CHECKS : 0);
  useEffect(() => {
    if (!checks) return;
    const timer = window.setTimeout(() => {
      reload();
      setChecks(checks - 1);
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [checks, reload]);

  // Never the card button here: a second try would start a second plan.
  if (paid) return <AuthPage title="Turning your builder on…" lead={checks ? 'Your card is in. This takes a few seconds.' : 'Your card is in, but this is taking longer than usual. Refresh in a minute, or message VVS Lab.'} />;
  // Their prices, logo, builder and card are one flow (components/signup/SetupPage).
  if (shop.role !== 'staff') return <Navigate to={`/signup/${shop.slug}`} replace />;
  return <AuthPage title="This builder isn’t live yet." lead="Ask the shop owner to finish setting it up and add the card." foot={foot} />;
}

const foot = <p><a href="/dashboard">My shops</a> · <button className="auth-link" type="button" onClick={() => void supabase().auth.signOut()}>Sign out</button></p>;

export function TrialGate({ shop, reload, children }: { shop: MyShop; reload: () => void; children: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  if (needsCard(shop)) return <CardGate shop={shop} reload={reload} />;
  if (!trialExpired(shop)) return <>{children}</>;
  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    setNote('');
    setError('');
    try {
      await work();
    } catch (reason) {
      setError(reasonText(reason));
    }
    setBusy(false);
  };
  if (shop.role === 'staff') return <AuthPage title="The free trial has ended." lead="The builder isn’t taking designs right now. Ask the shop owner to start the plan." foot={foot} />;
  return (
    <AuthPage title="Your free trial has ended." lead="Your builder isn’t taking designs right now. Start your plan and it’s back on right away, with your prices and requests just as you left them." foot={foot}>
      <div className="auth-form">
        <SaleHint />
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button className="auth-button" type="button" disabled={busy} onClick={() => void act(async () => { window.location.href = (await startPlan(shop.id)).url; })}>Start your plan, $149 a month</button>
        <button className="auth-link auth-data" type="button" disabled={busy} onClick={() => void act(async () => { await downloadShopData(shop); setNote('Downloaded.'); })}><Download size={16} aria-hidden="true" /> Download your data</button>
        {note && <p role="status">{note}</p>}
      </div>
    </AuthPage>
  );
}
