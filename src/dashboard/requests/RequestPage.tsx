import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { BadgeCheck, Instagram, Mail, MessageCircle, Phone, Trash2 } from 'lucide-react';
import { leadPrice, type MyShop } from '../../admin/data';
import { LEAD_STATUSES, STATUS_LABEL } from '../../admin/leadsCsv';
import { breakable } from '../../admin/breakable';
import { displayContact } from '../../lib/contact';
import { Dialog, Empty, reasonText, Section, usd } from '../ui';
import { firstName, isPhone, messageLink, textLink, useRequests, type Request } from './requests';

const when = (iso: string) => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const PICTURE: Record<string, string> = { rendering: 'The photo is still being made.', paused: 'This is the 3D picture. There was no photo for this one.', failed: 'This is the 3D picture. The photo didn’t work out.' };

function Notes({ request }: { request: Request }) {
  const { addNote } = useRequests();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await addNote(request, text.trim());
      setText('');
    } catch (reason) {
      setError(reasonText(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title="Notes">
      {request.history.length > 0 && (
        <ul className="vd-history">
          {request.history.map((item, index) => (
            <li key={index} data-type={item.type}>
              <p>{item.type === 'note' ? String(item.data.text ?? '') : `Moved to ${STATUS_LABEL[String(item.data.to)] ?? item.data.to}`}</p>
              <time dateTime={item.created_at}>{when(item.created_at)}</time>
            </li>
          ))}
        </ul>
      )}
      <form className="vd-note-form" onSubmit={submit}>
        <input className="vd-input" value={text} maxLength={1000} aria-label="Add a note" placeholder="Add a note. Only your team sees it" onChange={(event) => setText(event.target.value)} />
        <button className="vd-button" type="submit" disabled={busy || !text.trim()}>Add</button>
      </form>
      {error && <p className="vd-error" role="alert">{error}</p>}
    </Section>
  );
}

export function RequestPage({ shop }: { shop: MyShop }) {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { list, more, error: failed, retry, setStatus, remove } = useRequests();
  const request = list?.find((item) => item.id === id);
  const [price, setPrice] = useState<Awaited<ReturnType<typeof leadPrice>>>(null);
  const [moved, setMoved] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const found = Boolean(request);

  useEffect(() => {
    if (!found) return;
    let gone = false;
    setPrice(null);
    setMoved(false);
    // Only the line-by-line price waits for it; the total is already here.
    leadPrice(id).then((row) => !gone && setPrice(row)).catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [id, found]);

  if (!request) {
    if (failed) return <div className="vd-page"><p className="vd-error" role="alert">{failed}</p><button className="vd-button" type="button" onClick={retry}>Try again</button></div>;
    if (!list || more) return <div className="vd-page"><p className="vd-hint" role="status">Loading…</p></div>;
    return <Empty title="This request isn’t here"><p>It may have been deleted.</p></Empty>;
  }

  const change = async (status: string) => {
    setError('');
    setMoved(false);
    try {
      await setStatus(request, status);
    } catch (reason) {
      setError(reasonText(reason));
    }
  };
  // Reaching out moves a new request along (Charles, Jan 1 2027). They can put it back.
  const reach = () => {
    if (request.status !== 'new') return;
    void setStatus(request, 'contacted').then(() => setMoved(true)).catch((reason) => setError(reasonText(reason)));
  };
  const name = firstName(request.name);
  const phone = isPhone(request.contact);
  const main = phone
    ? <a className="vd-button vd-button--main" href={textLink(request, shop.name)} onClick={reach}><MessageCircle size={17} aria-hidden="true" /> Text {name}</a>
    : <a className="vd-button vd-button--main" href={messageLink(request)} target="_blank" rel="noopener" onClick={reach}><Instagram size={17} aria-hidden="true" /> Message {name}</a>;
  const lines = price?.lines?.filter((line) => line.amount) ?? [];

  return (
    <div className="vd-detail">
      <div className="vd-detail__main">
        {request.image ? <img className="vd-detail__picture" src={request.image} alt={`${request.name}’s design`} /> : <div className="vd-detail__picture vd-detail__picture--none">No picture for this one</div>}
        {PICTURE[request.render_status] && request.image && <p className="vd-hint">{PICTURE[request.render_status]}</p>}
        <Section title="Design">
          <ul className="vd-lines">{(request.spec.summary ?? []).map((line) => <li key={line}>{line}</li>)}</ul>
          {request.note && <blockquote>“{request.note}”</blockquote>}
        </Section>
        <Section title="Price">
          <dl className="vd-facts">
            {lines.map((line, index) => <div key={index}><dt>{line.label}</dt><dd>{line.amount < 0 ? `−${usd(-line.amount)}` : usd(line.amount)}</dd></div>)}
            <div data-total=""><dt>Total</dt><dd>{usd(request.total)}</dd></div>
          </dl>
          {price?.quoted?.length ? <p className="vd-hint">Not in the total, you price it: {price.quoted.join(', ')}.</p> : null}
        </Section>
        <Notes request={request} />
      </div>
      <aside className="vd-detail__side">
        <div className="vd-detail__reach">
          {main}
          {moved && <p className="vd-hint" role="status">Marked Contacted. <button className="vd-textlink" type="button" onClick={() => void change('new')}>Put back to New</button></p>}
          {error && <p className="vd-error" role="alert">{error}</p>}
        </div>
        <dl className="vd-props">
          <div><dt>Status</dt><dd>
            <select className="vd-input" aria-label="Status" value={request.status} onChange={(event) => void change(event.target.value)}>
              {LEAD_STATUSES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </dd></div>
          <div><dt>Price</dt><dd><strong>{usd(request.total)}</strong></dd></div>
          <div><dt>{phone ? 'Phone' : 'Instagram'}</dt><dd><span className="vd-select">{breakable(displayContact(request.contact))}</span>{request.phone_verified && <small className="vd-ok" title="They proved this number with a texted code"><BadgeCheck size={14} aria-hidden="true" /> Verified</small>}</dd></div>
          {request.email && <div><dt>Email</dt><dd><span className="vd-select">{breakable(request.email)}</span></dd></div>}
          {request.deposit !== null && <div><dt>Deposit</dt><dd>{usd(request.deposit)}</dd></div>}
          {request.promo?.amount ? <div><dt>Promo code</dt><dd>{request.promo.code}, {usd(request.promo.amount)} off</dd></div> : null}
          <div><dt>Sent</dt><dd>{when(request.created_at)}</dd></div>
          {request.source.utm_source && <div><dt>Came from</dt><dd>{request.source.utm_source}</dd></div>}
          <div><dt>Emailed to you</dt><dd className={request.delivery === 'email_failed' ? 'vd-error' : undefined}>{request.delivery === 'email_failed' ? 'It didn’t go through' : request.delivery === 'email_skipped' ? 'No' : request.delivery === 'email_sent' || request.notified_at ? 'Yes' : 'Waiting for the photo'}</dd></div>
        </dl>
        <div className="vd-detail__other">
          {phone && <a className="vd-button" href={`tel:${request.contact}`} onClick={reach}><Phone size={16} aria-hidden="true" /> Call</a>}
          {request.email && <a className="vd-button" href={`mailto:${request.email}`} onClick={reach}><Mail size={16} aria-hidden="true" /> Email</a>}
        </div>
        {shop.role !== 'staff' && <button className="vd-textlink vd-detail__delete" type="button" onClick={() => setAsking(true)}><Trash2 size={15} aria-hidden="true" /> Delete this customer’s data</button>}
      </aside>
      {asking && (
        <Dialog title={`Delete ${request.name}’s data?`} onClose={() => !busy && setAsking(false)} actions={<>
          <button className="vd-button vd-button--danger" type="button" disabled={busy} onClick={() => {
            setBusy(true);
            remove(request).then(() => navigate(`/dashboard/${shop.slug}/requests`, { replace: true })).catch((reason) => {
              setError(reasonText(reason));
              setAsking(false);
              setBusy(false);
            });
          }}>{busy ? 'Deleting…' : 'Delete for good'}</button>
          <button className="vd-button" type="button" disabled={busy} onClick={() => setAsking(false)}>Keep it</button>
        </>}>
          <p>Their request, picture and notes go for good. Do this when a customer asks you to.</p>
        </Dialog>
      )}
    </div>
  );
}
