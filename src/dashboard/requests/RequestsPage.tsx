import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, Search } from 'lucide-react';
import type { MyShop } from '../../admin/data';
import { LEAD_STATUSES, leadsCsv } from '../../admin/leadsCsv';
import { displayContact } from '../../lib/contact';
import { CopyLink, Empty } from '../ui';
import { RequestRow } from './RequestRow';
import { useRequests } from './requests';

export function RequestsPage({ shop }: { shop: MyShop }) {
  const { list, more, error, retry } = useRequests();
  // In the address, so Back from a request returns to the same list.
  const [search, setSearch] = useSearchParams();
  const filter = search.get('status') ?? 'all';
  const [query, setQuery] = useState('');

  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (list ?? []).filter((item) => (filter === 'all' || item.status === filter)
      && (!needle || [item.name, item.contact, displayContact(item.contact), item.email ?? '', item.note ?? '', (item.spec.summary ?? []).join(' ')].some((text) => text.toLowerCase().includes(needle))));
  }, [list, filter, query]);

  const download = () => {
    const blob = new Blob([`${String.fromCharCode(0xfeff)}${leadsCsv(shown, shown.flatMap((item) => item.history))}`], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${shop.slug}-requests-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  if (!list) {
    return error
      ? <div className="vd-page"><p className="vd-error" role="alert">{error}</p><button className="vd-button" type="button" onClick={retry}>Try again</button></div>
      : <div className="vd-page"><p className="vd-hint" role="status">Loading…</p></div>;
  }
  if (!list.length) {
    return (
      <Empty title="No requests yet">
        <p>Put your link in your Instagram bio. When someone sends you a design, it shows up here and in your email.</p>
        <CopyLink slug={shop.slug} />
      </Empty>
    );
  }
  const filters = [['all', 'All', list.length] as const, ...LEAD_STATUSES.map(([id, label]) => [id, label, list.filter((item) => item.status === id).length] as const)];
  return (
    <>
      <div className="vd-tools">
        <div className="vd-filters" role="group" aria-label="Show">
          {filters.map(([id, label, count]) => <button key={id} type="button" aria-pressed={filter === id} onClick={() => setSearch(id === 'all' ? {} : { status: id }, { replace: true })}>{label} <small>{count}</small></button>)}
        </div>
        <label className="vd-search"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Search requests" placeholder="Name, number or design" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        <button className="vd-icon" type="button" aria-label="Download as a spreadsheet" title="Download as a spreadsheet" disabled={more || !shown.length} onClick={download}><Download size={17} /></button>
      </div>
      {error && <p className="vd-error" role="alert">{error}</p>}
      {shown.length ? (
        <ul className="vd-list">{shown.map((item) => <RequestRow key={item.id} request={item} to={`/dashboard/${shop.slug}/requests/${item.id}`} />)}</ul>
      ) : (
        <Empty title="Nothing here"><p>{query ? 'No request matches that.' : 'No requests with this status.'}</p></Empty>
      )}
    </>
  );
}
