import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Check, MessageCircle } from 'lucide-react';
import { displayContact } from '../lib/contact';
import { FLASH_SALE } from '../lib/flashSale';
import { trialDaysLeft } from '../lib/trial';
import { useFlashSale } from '../lib/useFlashSale';
import { breakable } from './breakable';
import { createClaimLink, extendTrial, inviteMember, lastSignIn, setLeadStatus, toDoRows, type TenantRow } from './data';
import { agoWord, endsWord, firstText, senderName, textLink, toDo, toDoCount, type Customer, type ToDo } from './toDo';

// /admin: what needs someone today, most urgent first. The shop list is at /admin/shops.

const FIRST = 3;
const EXTEND_DAYS = 7;
const usd = (value: number) => `$${Number(value).toLocaleString('en-US')}`;
const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const people = (count: number) => `${count} ${count === 1 ? 'person' : 'people'}`;

function Group<T>({ title, hint, items, row }: { title: string; hint?: string; items: T[]; row: (item: T) => ReactNode }) {
  const [all, setAll] = useState(false);
  if (!items.length) return null;
  const shown = all ? items : items.slice(0, FIRST);
  return (
    <section className="to-do">
      <h2>{title} <span className="admin-muted">{items.length}</span></h2>
      {hint && <p className="admin-muted to-do__hint">{hint}</p>}
      <div className="admin-card">
        {shown.map(row)}
        {items.length > shown.length && <button className="to-do__more" type="button" onClick={() => setAll(true)}>Show {items.length - shown.length} more</button>}
      </div>
    </section>
  );
}

/** One line: what it is, what to do, and what came of the last tap. */
function Row({ title, children, actions, note }: { title: ReactNode; children: ReactNode; actions: ReactNode; note?: ReactNode }) {
  return (
    <div className="to-do__row">
      <div><strong>{title}</strong><p className="admin-muted">{children}</p>{note}</div>
      <div className="to-do__actions">{actions}</div>
    </div>
  );
}

/** Runs a row's action once at a time, and keeps what it said. */
function useAction() {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: ReactNode; bad?: boolean } | null>(null);
  const run = async (work: () => Promise<ReactNode | void>) => {
    setBusy(true);
    setSaid(null);
    try {
      const text = await work();
      if (text) setSaid({ text });
    } catch (reason) {
      setSaid({ text: reason instanceof Error ? reason.message : String(reason), bad: true });
    } finally {
      setBusy(false);
    }
  };
  const note = said && <p className={said.bad ? 'admin-error' : 'to-do__said'} role={said.bad ? 'alert' : 'status'}>{said.text}</p>;
  return { busy, run, note };
}

/** Copies a link and says so; the link stays on screen, since a browser can refuse the clipboard. */
async function copied(url: string, more: ReactNode = null) {
  const ok = await navigator.clipboard.writeText(url).then(() => true, () => false);
  return <>{ok ? 'Copied: ' : 'Copy this: '}<span className="to-do__url">{breakable(url)}</span>{more}</>;
}

const ShopName = ({ shop }: { shop: TenantRow }) => <Link className="admin-link" to={`/admin/shops/${shop.slug}`}>{shop.name}</Link>;

function TrialRow({ shop, requests, code, done }: { shop: TenantRow; requests: number; code: string | null; done: () => void }) {
  const { busy, run, note } = useAction();
  const [seen, setSeen] = useState<string | null | undefined>();
  useEffect(() => {
    let gone = false;
    // Only a detail: without it the row still says what matters.
    lastSignIn(shop.id).then((at) => !gone && setSeen(at)).catch(() => undefined);
    return () => { gone = true; };
  }, [shop.id]);
  const pay = `${window.location.origin}/pay/${shop.slug}${code ? `?code=${code}` : ''}`;
  // Stripe can't hold a trial under 48 hours (checkoutTrialEnd): the card is charged right away.
  const chargedToday = trialDaysLeft(shop) <= 2;
  return (
    <Row
      title={<ShopName shop={shop} />}
      note={note}
      actions={
        <>
          <button className="admin-button admin-button--small admin-button--primary" type="button" disabled={busy} onClick={() => void run(() => copied(pay, chargedToday ? <><br />They’re charged the day they pay.</> : null))}>Copy pay link</button>
          <button className="admin-button admin-button--small" type="button" disabled={busy} onClick={() => void run(async () => { await extendTrial(shop.id, { days: EXTEND_DAYS }); done(); })}>Extend {EXTEND_DAYS} days</button>
        </>
      }
    >
      <span className="to-do__soon">Ends {endsWord(shop.trial_ends_at as string)}.</span> No card.{requests ? ` ${people(requests)} waiting on them.` : ' No one waiting on them.'}
      {seen === undefined ? '' : seen ? ` Last signed in ${agoWord(seen)}.` : ' Never signed in.'}
    </Row>
  );
}

function CustomerRow({ customer, sender, done }: { customer: Customer; sender: string; done: () => void }) {
  const { busy, run, note } = useAction();
  const lead = customer.newest;
  const mark = (status: string) => run(async () => {
    await Promise.all(customer.ids.map((id) => setLeadStatus(id, status)));
    done();
  });
  return (
    <Row
      title={<>{lead.name} · {usd(lead.total)}</>}
      note={note}
      actions={
        <>
          <a className="admin-button admin-button--small admin-button--primary" href={textLink(lead.contact, firstText(lead, sender))}><MessageCircle size={14} /> Text</a>
          <button className="admin-button admin-button--small" type="button" disabled={busy} onClick={() => void mark('contacted')}><Check size={14} /> Mark texted</button>
          <button className="admin-button admin-button--small" type="button" disabled={busy} onClick={() => void mark('lost')}>Not a customer</button>
        </>
      }
    >
      {(lead.spec?.summary ?? []).join(' · ')}<br />
      {displayContact(lead.contact)} · sent {agoWord(lead.created_at)}{customer.ids.length > 1 ? ` · ${customer.ids.length} designs` : ''}
    </Row>
  );
}

function UnopenedRow({ shop, invite, claimUntil, done }: ToDo['unopened'][number] & { done: () => void }) {
  const { busy, run, note } = useAction();
  const [sure, setSure] = useState(false);
  // Only a link's hash is stored, so an old one can't be shown again, and a new one cancels it.
  const claim = () => {
    if (claimUntil && !sure) return setSure(true);
    void run(async () => copied((await createClaimLink(shop.id)).url));
    setSure(false);
  };
  return (
    <Row
      title={<ShopName shop={shop} />}
      note={<>{sure && <p className="to-do__soon" role="alert">A new link stops the one you already sent from working. Tap again to make it.</p>}{note}</>}
      actions={
        <>
          <button className="admin-button admin-button--small admin-button--primary" type="button" disabled={busy} onClick={claim}>{sure ? 'Yes, make a new link' : 'New claim link'}</button>
          {invite && <button className="admin-button admin-button--small" type="button" disabled={busy} onClick={() => void run(async () => { await inviteMember(shop.id, invite.email, 'owner'); done(); return `Sent to ${invite.email}.`; })}>Email invite again</button>}
        </>
      }
    >
      {invite ? `Invited ${agoWord(invite.created_at)} (${invite.email}).` : 'No invite sent.'} {claimUntil ? `A claim link is open until ${day(claimUntil)}.` : 'No claim link open.'}
    </Row>
  );
}

export function ToDoPage({ email }: { email?: string }) {
  const [list, setList] = useState<ToDo | null>(null);
  const [error, setError] = useState('');
  const sale = useFlashSale();
  const load = useCallback(() => toDoRows().then((rows) => { setList(toDo(rows)); setError(''); }).catch((reason: Error) => setError(reason.message)), []);
  useEffect(() => {
    void load();
  }, [load]);
  const count = list ? toDoCount(list) : 0;
  const done = () => void load();
  return (
    <main className="admin-main">
      <h1>To do</h1>
      {error && <p className="admin-error" role="alert">{error}</p>}
      {!list && !error && <p className="admin-muted">Loading…</p>}
      {list && <p className="admin-muted">{count ? `${count} ${count === 1 ? 'thing needs' : 'things need'} someone.` : 'Nothing needs you right now.'}</p>}
      {list && (
        <>
          <Group title="Trials ending" items={list.trials} row={(item) => <TrialRow key={item.shop.id} {...item} code={sale ? FLASH_SALE.code : null} done={done} />} />
          <Group title="Our customers to text" hint="Designed on vvslab.io and confirmed their number." items={list.customers} row={(item) => <CustomerRow key={item.key} customer={item} sender={senderName(email)} done={done} />} />
          <Group
            title="Shops sitting on a customer"
            hint="Still marked new 12 hours later."
            items={list.waiting}
            row={({ shop, people: waiting }) => (
              <Row key={shop.id} title={<ShopName shop={shop} />} actions={<Link className="admin-button admin-button--small" to={`/admin/shops/${shop.slug}`}>Open shop</Link>}>
                {waiting.length > 1 ? `${people(waiting.length)} waiting. Newest: ` : ''}{waiting[0].newest.name}, {usd(waiting[0].newest.total)}, sent {agoWord(waiting[0].newest.created_at)}.
              </Row>
            )}
          />
          <Group title="Shops that haven’t signed in" items={list.unopened} row={(item) => <UnopenedRow key={item.shop.id} {...item} done={done} />} />
        </>
      )}
    </main>
  );
}
