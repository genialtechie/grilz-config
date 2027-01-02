import { useEffect, useState } from 'react';
import { Download, Plus, X } from 'lucide-react';
import type { MyShop } from '../admin/data';
import type { TenantConfig } from '../lib/tenant/schema';
import { downloadShopData } from './gates';
import { EditPage, useShopEdits } from './shop/edits';
import { PlanCard } from './PlanCard';
import { liveConfig, loadShopConfig } from './shopConfig';
import { StripeConnect } from './StripeConnect';
import { Amount, Choice, Field, reasonText, Section } from './ui';

// Settings pages small enough to share a file. Team and Domain are their own panels.

export function PlanPage({ shop }: { shop: MyShop }) {
  const [photos, setPhotos] = useState<number | null>(null);
  useEffect(() => {
    let gone = false;
    loadShopConfig(shop.slug).then((loaded) => !gone && loaded && setPhotos(liveConfig(loaded).ai.monthlyGenerations)).catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [shop.slug]);
  return (
    <div className="vd-page">
      <PlanCard shop={shop} />
      {photos !== null && <p className="vd-hint">Your plan includes {photos} AI photos a month. After that, customers can still send you their design with the 3D picture.</p>}
    </div>
  );
}

/** How customers pay a deposit, and how much. */
export function PaymentsPage({ shop }: { shop: MyShop }) {
  const edits = useShopEdits(shop, 'payments', ['deposit']);
  const [cards, setCards] = useState(false);
  const setRule = (type: string) => (c: TenantConfig) => {
    c.deposit.rule = type === 'fixed' ? { type: 'fixed', amount: 100 } : { type: 'percent', value: 25, min: 100, roundTo: 10 };
  };
  return (
    <EditPage shop={shop} edits={edits} beside={false}>
      {({ config: { deposit, pricing }, update, saved }) => (
        <>
          <Section title="Deposit" hint="Customers are asked for it after they send you a design.">
            <Field label="How they pay" wide>
              <Choice label="How they pay" value={deposit.mode} options={[['none', 'No deposit'], ['stripe', 'By card'], ['link', 'My own link']] as const} onChange={(mode) => update((c) => { c.deposit.mode = mode; })} />
            </Field>
            {deposit.mode === 'link' && <Field label="Your payment link" wide><input className="vd-input" type="url" inputMode="url" autoCapitalize="none" placeholder="https://cash.app/$yourshop" value={deposit.link ?? ''} onChange={(event) => update((c) => { const link = event.target.value.trim(); if (link) c.deposit.link = link; else delete c.deposit.link; })} /></Field>}
            {deposit.mode === 'stripe' && !cards && saved.deposit.mode !== 'stripe' && <p className="vd-note">Connect Stripe below first. Then you can save this.</p>}
            {deposit.mode !== 'none' && (
              <>
                <Field label="How much" wide>
                  <Choice label="How much" value={deposit.rule.type} options={[['fixed', 'Same every time'], ['percent', 'Part of the price']] as const} onChange={(type) => update(setRule(type))} />
                </Field>
                {deposit.rule.type === 'fixed'
                  ? <Field label="Deposit"><Amount label="Deposit" value={deposit.rule.amount} onChange={(value) => update((c) => { if (c.deposit.rule.type === 'fixed') c.deposit.rule.amount = value; })} /></Field>
                  : <>
                    <Field label="Share of the price"><Amount label="Share of the price" prefix="" suffix="%" max={100} value={deposit.rule.value} onChange={(value) => update((c) => { if (c.deposit.rule.type === 'percent') c.deposit.rule.value = value; })} /></Field>
                    <Field label="Never less than"><Amount label="Smallest deposit" value={deposit.rule.min} onChange={(value) => update((c) => { if (c.deposit.rule.type === 'percent') c.deposit.rule.min = value; })} /></Field>
                  </>}
                {pricing.display === 'hidden' && deposit.rule.type === 'percent' && <p className="vd-note">You don’t show prices, so the deposit has to be the same every time.</p>}
              </>
            )}
          </Section>
          <Section title="Card payments" hint="Deposits go straight to your own Stripe account.">
            <StripeConnect tenantId={shop.id} canManage={shop.role !== 'staff'} onStatus={(status) => setCards(status.chargesEnabled)} />
          </Section>
        </>
      )}
    </EditPage>
  );
}

/** Who gets an email when a request comes in. */
export function NotificationsPage({ shop }: { shop: MyShop }) {
  const edits = useShopEdits(shop, 'notifications', ['leads']);
  return (
    <EditPage shop={shop} edits={edits} beside={false}>
      {({ config: { leads }, update }) => {
        const emails = leads.email.length ? leads.email : [''];
        return (
          <Section title="New requests" hint="We email each request here, with the picture and how to reach the customer.">
            {emails.map((email, index) => (
              <div className="vd-line" key={index}>
                <input className="vd-input" type="email" inputMode="email" autoCapitalize="none" aria-label={`Email ${index + 1}`} placeholder="orders@yourshop.com" value={email} onChange={(event) => update((c) => { const next = [...emails]; next[index] = event.target.value.trim().toLowerCase(); c.leads.email = next.length === 1 && !next[0] ? [] : next; })} />
                {emails.length > 1 && <button className="vd-icon" type="button" aria-label={`Remove ${email || 'this email'}`} onClick={() => update((c) => { c.leads.email = emails.filter((_, at) => at !== index); })}><X size={16} /></button>}
              </div>
            ))}
            {!leads.email.length && <p className="vd-note">Nobody gets an email right now. Requests still show up here.</p>}
            {leads.email.length > 0 && leads.email.length < 5 && <button className="vd-button" type="button" onClick={() => update((c) => { c.leads.email = [...emails, '']; })}><Plus size={16} aria-hidden="true" /> Add an email</button>}
          </Section>
        );
      }}
    </EditPage>
  );
}

export function DataPage({ shop }: { shop: MyShop }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  if (shop.role === 'staff') return <div className="vd-page"><p className="vd-hint">Only the shop owner can download the shop’s data.</p></div>;
  const download = async () => {
    setBusy(true);
    setNote(null);
    try {
      await downloadShopData(shop);
      setNote({ ok: true, text: 'Downloaded.' });
    } catch (reason) {
      setNote({ ok: false, text: reasonText(reason) });
    }
    setBusy(false);
  };
  return (
    <div className="vd-page">
      <Section title="Your data" hint="One file with your settings, every request with its notes, and your team. We keep requests for 24 months. If you leave VVS Lab, you can still download them for 90 days.">
        <button className="vd-button" type="button" disabled={busy} onClick={() => void download()}><Download size={16} aria-hidden="true" /> {busy ? 'Getting it ready…' : 'Download everything'}</button>
        {note && <p className={note.ok ? 'vd-hint' : 'vd-error'} role="status">{note.text}</p>}
      </Section>
    </div>
  );
}
