import { useEffect, useMemo, useRef, useState } from 'react';
import { readPriceList, type MyShop } from '../../admin/data';
import { PriceListBox } from '../../components/signup/PriceListBox';
import { PriceTableForm } from '../../components/signup/PriceTableForm';
import { trackAnalyticsEvent } from '../../lib/analytics';
import { applyTable, emptyTable, hasPrices, type PriceTable } from '../../lib/priceTable';
import { editTable, newIssues, quoteOf, tableOf } from '../../lib/priceTableEdit';
import { addRead, noReview, reviewCount, type Review } from '../../lib/readPrices';
import type { TenantConfig } from '../../lib/tenant/schema';
import { usd } from '../ui';
import { EditPage, SaveBar, useShopEdits, type Edits } from './edits';
import { MorePricing } from './MorePricing';

// The one place to set prices: sign-up's table over whatever the shop charges now,
// with the rest (grades, discounts, back teeth…) closed underneath. Only boxes that
// were changed are written (lib/priceTableEdit), so special pricing stays as it was.

type Draft = { table: PriceTable; review: Review };
const left = new Map<string, Draft>();

const startOf = (config: TenantConfig): PriceTable => (config.pricing.source === 'default' ? emptyTable() : tableOf(config));

function Prices({ shop, edits }: { shop: MyShop; edits: Edits }) {
  const { config, saved, owner } = edits;
  const example = saved.pricing.source === 'default';
  const before = useMemo(() => startOf(saved), [saved]);
  const [{ table, review }, setDraft] = useState<Draft>(() => left.get(shop.id) ?? { table: before, review: noReview() });
  const [filled, setFilled] = useState(false);
  const top = useRef<HTMLParagraphElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const change = (next: (now: Draft) => Draft) => {
    setDraft(next);
    edits.setError('');
  };
  const typed = JSON.stringify(table) !== JSON.stringify(before);
  const dirty = typed || edits.dirty;
  useEffect(() => {
    if (typed) left.set(shop.id, { table, review });
    else left.delete(shop.id);
  }, [typed, shop.id, table, review]);
  useEffect(() => {
    if (filled) top.current?.scrollIntoView({ block: 'center' });
  }, [filled]);

  const issues = useMemo(() => newIssues(before, table), [before, table]);
  const final = useMemo(() => (example ? (hasPrices(table) ? applyTable(config, table) : config) : editTable(config, before, table)), [example, config, before, table]);
  const sample = useMemo(() => (hasPrices(table) ? quoteOf(final) : null), [final, table]);
  const toCheck = issues.filter((issue) => issue.at === 'row' || !review.sets[issue.id]).length + reviewCount(review);

  const reset = (next: PriceTable) => {
    left.delete(shop.id);
    setDraft({ table: next, review: noReview() });
    setFilled(false);
  };
  const save = async () => {
    if (!hasPrices(table)) {
      edits.setError('Add at least one price.');
      return false;
    }
    if (toCheck) {
      const first = page.current?.querySelector<HTMLElement>('[data-check]');
      first?.scrollIntoView({ block: 'center' });
      first?.querySelector<HTMLElement>('input, select')?.focus({ preventScroll: true });
      return false;
    }
    const ok = await edits.save(final);
    // The boxes now show what was saved; `saved` follows with the next render.
    if (ok) reset(startOf(final));
    return ok;
  };

  return (
    <div ref={page} className="vd-prices">
      {example && shop.status === 'live' && <p className="vd-note">Customers see our example prices until you save yours.</p>}
      {config.pricing.market?.enabled && <p className="vd-note">Your metal follows the live market price. The solid prices below are only used if the market price can’t be loaded. Change that under More pricing.</p>}
      {owner && (
        <PriceListBox
          read={(list) => readPriceList(shop.id, list)}
          onRead={(prices) => {
            change((now) => addRead(now.table, prices, now.review));
            setFilled(true);
            trackAnalyticsEvent('dashboard_prices_read', { shop: shop.slug, to_check: prices.check.length, left_out: prices.leftOut.length });
          }}
        />
      )}
      {filled && (
        <p className="vd-note" role="status" ref={top}>
          <strong>Filled in from your list.</strong> {toCheck ? (toCheck === 1 ? '1 thing to check below.' : `${toCheck} things to check below.`) : 'Look it over, then save.'}
        </p>
      )}
      {review.leftOut.length > 0 && (
        <details className="su-left">
          <summary>{review.leftOut.length === 1 ? '1 price on your list has no box here' : `${review.leftOut.length} prices on your list have no box here`}</summary>
          <ul>{review.leftOut.map((item) => <li key={item}>{item}</li>)}</ul>
        </details>
      )}
      <PriceTableForm
        table={table}
        issues={issues}
        review={review}
        fangsPer={config.catalog.fangs ? config.pricing.fangsPer ?? 'set' : 'fang'}
        onChange={(next) => change((now) => ({ ...now, table: next }))}
        onReview={(next) => change((now) => ({ ...now, review: next }))}
      />
      {/* With our example prices there is nothing of theirs to add to yet. */}
      {!example && <MorePricing edits={edits} />}
      {owner && (
        <SaveBar
          edits={edits}
          live={shop.status === 'live'}
          dirty={dirty}
          onSave={save}
          onUndo={() => { edits.undo(); reset(before); }}
          label={toCheck ? (toCheck === 1 ? 'Check 1 more thing' : `Check ${toCheck} things`) : 'Save'}
          always={sample && <p className="vd-quote" aria-live="polite"><span>Your customer sees<small>{sample.label}</small></span><strong>{usd(sample.total)}</strong></p>}
        />
      )}
    </div>
  );
}

export function PricesPage({ shop }: { shop: MyShop }) {
  const edits = useShopEdits(shop, 'prices', ['catalog', 'pricing']);
  return <EditPage shop={shop} edits={edits} bar={<></>}>{(ready) => <Prices key={shop.id} shop={shop} edits={ready} />}</EditPage>;
}
