import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { billingPortal, cancelPlan, keepPlan, planStatus, startPlan, stayOnPlan, type MyShop, type PlanStatus } from '../admin/data';
import { SaleHint } from '../components/SaleHint';
import { hasCard, trialLengthDays } from '../lib/trial';

// The plan: what's paid and when, the card and invoices (Stripe's page), and
// cancelling. Cancelling shows up to two offers to stay, one at a time, each with
// a plain way on. The rules for who gets which offer are in server/cancelPlan.ts.

type Step = '49' | '75' | 'confirm' | 'done';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** One line on where the plan stands, from Stripe when it has answered. */
function planLine(shop: MyShop, plan: PlanStatus | null): string {
  if (shop.billing_status === 'past_due') return 'Your last payment didn’t go through. Update your card to keep your builder on.';
  if (shop.billing_status === 'canceled') return 'Your plan is cancelled. Start it again any time.';
  if (plan?.cancelsAt) return `Your plan is cancelled. Your builder stays on until ${day(plan.cancelsAt)} and you won’t be charged again.`;
  if (plan) {
    const first = plan.trialing ? 'First' : 'Next';
    if (plan.prepaid) return `VVS Lab · paid up to ${day(plan.next.date)}. Regular pricing after that.`;
    if (plan.coveredUntil) return `VVS Lab · ${first} payment ${day(plan.next.date)}: $${plan.next.amount}. It covers you to ${day(plan.coveredUntil)}.`;
    if (plan.next.amount < plan.regular) return `VVS Lab · ${first} payment ${day(plan.next.date)}: $${plan.next.amount}.`;
  }
  const date = shop.current_period_end ? day(shop.current_period_end) : null;
  if (shop.billing_status === 'active') return `VVS Lab · $149 a month${date ? `. Next payment ${date}` : ''}.`;
  if (shop.billing_status === 'trialing') return `Plan started. Your first payment is ${date ?? 'when your trial ends'}.`;
  if (shop.plan === 'trial') return `You’re on your ${trialLengthDays(shop)}-day free trial. Add your card to keep your builder on when it ends: $149 a month after the trial, cancel any time.`;
  return 'Your plan is managed by VVS Lab. Message us with any billing questions.';
}

export function PlanCard({ shop }: { shop: MyShop }) {
  const running = ['active', 'trialing'].includes(shop.billing_status ?? '');
  const [plan, setPlan] = useState<PlanStatus | null>(null);
  const [step, setStep] = useState<Step | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!running) return;
    let gone = false;
    // The card works without it: this only fills in the real price and dates.
    planStatus(shop.id).then((status) => !gone && setPlan(status), () => undefined);
    return () => {
      gone = true;
    };
  }, [running, shop.id]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setNote('');
    try {
      await work();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };
  const open = (link: () => Promise<{ url: string }>) => run(async () => {
    window.location.href = (await link()).url;
  });
  const close = () => {
    setStep(null);
    setError('');
  };
  // Asked again at the moment they cancel, so the dates and offers are today's.
  const begin = () => run(async () => {
    const status = await planStatus(shop.id);
    setPlan(status);
    setStep(status.cancelsAt ? 'done' : status.offers[0] ?? 'confirm');
  });
  const stay = (offer: '49' | '75') => run(async () => {
    const status = await stayOnPlan(shop.id, offer);
    setPlan(status);
    setStep(null);
    setNote(`Done. Your ${status.trialing ? 'first' : 'next'} payment is $${status.next.amount} on ${day(status.next.date)}.`);
  });
  const cancel = () => run(async () => {
    setPlan(await cancelPlan(shop.id));
    setStep('done');
  });
  const keep = () => run(async () => {
    setPlan(await keepPlan(shop.id));
    setStep(null);
    setNote('Your plan is back on. Nothing changes.');
  });

  return (
    <>
      <section className="admin-card admin-section">
        <h2>Plan</h2>
        <p className="admin-muted admin-section__hint">{planLine(shop, plan)}</p>
        {shop.plan === 'trial' && !hasCard(shop) && <SaleHint />}
        {note && <p className="admin-notice" role="status">{note}</p>}
        {error && !step && <p className="admin-error" role="alert">{error}</p>}
        <div className="dash-modal__actions">
          {running || shop.billing_status === 'past_due' ? (
            <button className="admin-button" type="button" disabled={busy} onClick={() => void open(() => billingPortal(shop.id))}>Manage billing</button>
          ) : shop.plan === 'trial' || shop.billing_status === 'canceled' ? (
            <button className="admin-button admin-button--primary" type="button" disabled={busy} onClick={() => void open(() => startPlan(shop.id))}>Start your plan</button>
          ) : null}
          {running && (plan?.cancelsAt
            ? <button className="admin-button admin-button--primary" type="button" disabled={busy} onClick={() => void keep()}>Keep my plan</button>
            : <button className="dash-quiet" type="button" disabled={busy} onClick={() => void begin()}>Cancel plan</button>)}
        </div>
      </section>
      {step && plan && (
        <CancelDialog
          step={step}
          plan={plan}
          busy={busy}
          error={error}
          onClose={close}
          onStay={(offer) => void stay(offer)}
          onNext={() => {
            setError('');
            if (step === '49' && plan.offers.includes('75')) setStep('75');
            else void cancel();
          }}
          onKeep={() => (step === 'done' ? void keep() : close())}
        />
      )}
    </>
  );
}

type DialogProps = { step: Step; plan: PlanStatus; busy: boolean; error: string; onClose: () => void; onStay: (offer: '49' | '75') => void; onNext: () => void; onKeep: () => void };

function CancelDialog({ step, plan, busy, error, onClose, onStay, onNext, onKeep }: DialogProps) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus?.(), [step]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const date = day(plan.next.date);
  const payment = plan.trialing ? 'first payment' : 'next payment';
  // The offers name the day they end and link to the price after, which the Terms spell out.
  const ends = <>This offer ends {plan.offerUntil && day(plan.offerUntil)}, then regular pricing. Cancel any time. <a href="/terms" target="_blank" rel="noreferrer">See terms</a></>;
  const heading = step === '49' ? 'Stay for $49 a month' : step === '75' ? (plan.offers[0] === '75' ? 'Stay: 3 months for $75' : 'Last offer: 3 months for $75') : step === 'confirm' ? 'Cancel your plan?' : 'Your plan is cancelled';
  return (
    <div className="dash-modal" role="presentation" onClick={(event) => event.target === event.currentTarget && !busy && onClose()}>
      <div className="dash-modal__card admin-card dash-cancel" role="dialog" aria-modal="true" aria-labelledby="cancel-title">
        <button className="admin-icon-button dash-modal__x" type="button" disabled={busy} onClick={onClose} aria-label="Close"><X size={16} /></button>
        <h2 id="cancel-title" ref={title} tabIndex={-1}>{heading}</h2>
        {step === '49' && (
          <>
            <p className="dash-cancel__price"><strong>$49</strong> a month for 3 months</p>
            <p>Starts with your {payment} on {date}. {ends}</p>
          </>
        )}
        {step === '75' && (
          <>
            <p className="dash-cancel__price"><strong>$75</strong> once, that’s $25 a month</p>
            <p>One payment on {date} covers 3 months. {ends}</p>
          </>
        )}
        {step === 'confirm' && <p>Your builder stays on until {day(plan.endsIfCancelled)} and you won’t be charged again.</p>}
        {step === 'done' && plan.cancelsAt && <p>Your builder stays on until {day(plan.cancelsAt)} and you won’t be charged again. You can download your leads for 90 days after that.</p>}
        {error && <p className="admin-error" role="alert">{error}</p>}
        <div className="dash-cancel__actions">
          {step === '49' && <button className="admin-button admin-button--primary" type="button" disabled={busy} onClick={() => onStay('49')}>Keep my plan for $49</button>}
          {step === '75' && <button className="admin-button admin-button--primary" type="button" disabled={busy} onClick={() => onStay('75')}>Get 3 months for $75</button>}
          {step === 'confirm' && <button className="admin-button admin-button--primary" type="button" disabled={busy} onClick={onKeep}>Keep my plan</button>}
          {step === 'done'
            ? <button className="admin-button" type="button" disabled={busy} onClick={onKeep}>Changed your mind? Keep my plan</button>
            : <button className="admin-button" type="button" disabled={busy} onClick={onNext}>{step === '49' && plan.offers.includes('75') ? 'No thanks, keep cancelling' : step === 'confirm' ? 'Cancel my plan' : 'No thanks, cancel my plan'}</button>}
        </div>
      </div>
    </div>
  );
}
