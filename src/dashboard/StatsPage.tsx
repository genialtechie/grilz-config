import { useEffect, useState } from 'react';
import { shopStats, viewStats, type MyShop, type ShopStats, type ViewStats } from '../admin/data';
import { Choice, CopyLink, Empty, reasonText, Section, usd } from './ui';

// One line, left to right, the way a customer goes: opened the link, finished a set,
// sent it, paid. Then what they pick.

const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : '');
type Days = '7' | '30' | '90';

export function StatsPage({ shop }: { shop: MyShop }) {
  const [period, setPeriod] = useState<Days>('7');
  const days = Number(period);
  const [stats, setStats] = useState<{ now: ShopStats; before: number } | null>(null);
  const [views, setViews] = useState<ViewStats | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    // A slow reply for the period before this one must not land under the new label.
    let gone = false;
    setStats(null);
    setViews(null);
    setError('');
    Promise.all([shopStats(shop.id, new Date(Date.now() - days * 864e5)), shopStats(shop.id, new Date(Date.now() - 2 * days * 864e5))])
      // The longer one covers both periods.
      .then(([now, both]) => !gone && setStats({ now, before: both.leads - now.leads }))
      .catch((reason) => !gone && setError(reasonText(reason)));
    viewStats(shop.id, days).then((result) => !gone && setViews(result)).catch(() => !gone && setViews({ available: false }));
    return () => {
      gone = true;
    };
  }, [shop.id, days]);

  const now = stats?.now;
  const steps: [string, number, string][] = now && views ? [
    ...(views.available ? [['Opened your link', views.views ?? 0, ''], ['Finished a set', views.finished ?? 0, pct(views.finished ?? 0, views.views ?? 0)]] as [string, number, string][] : []),
    ['Sent it to you', now.leads, views.available ? pct(now.leads, views.finished ?? 0) : ''],
    ['Won', now.won, pct(now.won, now.leads)],
  ] : [];
  const change = stats && stats.before > 0 ? Math.round(((stats.now.leads - stats.before) / stats.before) * 100) : null;

  return (
    <div className="vd-page">
      <Choice label="Period" value={period} options={[['7', '7 days'], ['30', '30 days'], ['90', '90 days']] as const} onChange={setPeriod} />
      {error ? <p className="vd-error" role="alert">{error}</p> : !now || !views ? <p className="vd-hint" role="status">Loading…</p>
        : !now.leads && !views.views ? (
          <Empty title="Nothing to count yet"><p>Share your link, and you’ll see who opens it, who finishes a set and who sends it.</p><CopyLink slug={shop.slug} /></Empty>
        ) : (
          <>
            <Section title="From your link to an order">
              <ol className="vd-funnel">{steps.map(([label, value, share]) => <li key={label}><b>{value.toLocaleString('en-US')}</b><span>{label}</span>{share && <small>{share} of the step before</small>}</li>)}</ol>
              {Boolean(views.halfway) && <p className="vd-hint">{views.halfway} {views.halfway === 1 ? 'person' : 'people'} started a set and stopped.</p>}
            </Section>
            <Section title="Requests">
              <dl className="vd-facts">
                <div><dt>Asked for</dt><dd>{usd(now.value)}</dd></div>
                <div><dt>You replied to</dt><dd>{now.contacted} of {now.leads}</dd></div>
                <div><dt>Deposits paid</dt><dd>{now.deposits}</dd></div>
                <div><dt>Won</dt><dd>{usd(now.wonValue)}</dd></div>
                {change !== null && <div><dt>Compared with the {days} days before</dt><dd>{change > 0 ? `+${change}` : change}%</dd></div>}
              </dl>
              <p className="vd-hint">These follow the status you give each request.</p>
            </Section>
            {now.popular.length > 0 && (
              <Section title="What customers pick">
                <ol className="vd-popular">{now.popular.map((item) => <li key={item.label}><span>{item.label}</span><i style={{ width: `${Math.max(4, (item.count / now.popular[0].count) * 100)}%` }} /><small>{item.count}</small></li>)}</ol>
              </Section>
            )}
          </>
        )}
    </div>
  );
}
