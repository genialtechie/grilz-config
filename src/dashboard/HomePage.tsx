import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import { shopStats, viewStats, type MyShop, type ShopStats, type ViewStats } from '../admin/data';
import { RequestRow } from './requests/RequestRow';
import { useRequests } from './requests/requests';
import { CopyLink, Section, usd } from './ui';

// What a jeweler opens to (Charles, Jan 1 2027): who is waiting for a reply, then the
// week in one line, then the link.

const SHOWN = 5;

export function HomePage({ shop }: { shop: MyShop }) {
  const { list, error, retry } = useRequests();
  const [stats, setStats] = useState<ShopStats | null>(null);
  const [views, setViews] = useState<ViewStats | null>(null);
  const base = `/dashboard/${shop.slug}`;
  useEffect(() => {
    let gone = false;
    shopStats(shop.id, new Date(Date.now() - 7 * 864e5)).then((now) => !gone && setStats(now)).catch(() => undefined);
    viewStats(shop.id, 7).then((now) => !gone && setViews(now)).catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [shop.id]);

  const waiting = list?.filter((item) => item.status === 'new') ?? [];
  const numbers: [string, string][] = [
    ...(views?.available ? [[String(views.views ?? 0), 'viewed'], [String(views.finished ?? 0), 'designed']] as [string, string][] : []),
    ...(stats ? [[String(stats.leads), stats.leads === 1 ? 'request' : 'requests'], [usd(stats.value), 'asked for']] as [string, string][] : []),
  ];

  return (
    <div className="vd-page vd-page--list">
      <Section title="Needs a reply" action={waiting.length > SHOWN ? <Link to={`${base}/requests?status=new`}>See all {waiting.length}</Link> : undefined}>
        {error && !list ? <p className="vd-error" role="alert">{error} <button className="vd-textlink" type="button" onClick={retry}>Try again</button></p>
          : !list ? <p className="vd-hint" role="status">Loading…</p>
          : waiting.length ? <ul className="vd-list">{waiting.slice(0, SHOWN).map((item) => <RequestRow key={item.id} request={item} to={`${base}/requests/${item.id}`} showStatus={false} />)}</ul>
          : <p className="vd-hint">{list.length ? <>You’re all caught up. <Link to={`${base}/requests`}>See every request</Link></> : 'No requests yet. They show up here and in your email when someone sends you a design.'}</p>}
      </Section>
      {numbers.length > 0 && (
        <Section title="This week" action={<Link to={`${base}/stats`}>Stats</Link>}>
          <dl className="vd-numbers">{numbers.map(([value, label]) => <div key={label}><dd>{value}</dd><dt>{label}</dt></div>)}</dl>
        </Section>
      )}
      <Section title="Your link" action={<a href={`/b/${shop.slug}`} target="_blank" rel="noopener">Open <ExternalLink size={14} aria-hidden="true" /></a>}>
        <CopyLink slug={shop.slug} />
      </Section>
    </div>
  );
}
