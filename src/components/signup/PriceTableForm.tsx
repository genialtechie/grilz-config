import { Star, X } from 'lucide-react';
import type { Review } from '../../lib/readPrices';
import { COLUMNS, GOLD_COLORS, ROWS, SET_SIZES, rowName, type ColumnId, type Issue, type PriceTable, type RowId, type TableExtra } from '../../lib/priceTable';

// The one price screen (Charles, Jan 1 2027): typing prices in and checking prices
// we read from a photo or a pasted list use the same table. It only shows and
// changes a PriceTable, and marks the boxes (`review`) a read wasn't sure about.

const EXTRAS: { id: TableExtra; label: string; per: string; image?: string }[] = [
  { id: 'fangs', label: 'Fangs', per: 'Per fang', image: '/assets/vvs/jewelers/fangs.webp' },
  { id: 'open-face', label: 'Open face', per: 'Per tooth', image: '/assets/vvs/jewelers/open.webp' },
  { id: 'diamond-cut', label: 'Diamond cut', per: 'Per tooth', image: '/assets/options/grillz/style-diamond-cut.webp' },
  { id: 'diamond-dust', label: 'Diamond dust', per: 'Per tooth', image: '/assets/options/grillz/style-diamond-dust.webp' },
  { id: 'heart', label: 'Heart cut-outs', per: 'Per tooth', image: '/assets/vvs/jewelers/heart.webp' },
  { id: 'star', label: 'Star cut-outs', per: 'Per tooth' },
  { id: 'nugget', label: 'Nugget cut', per: 'Per tooth', image: '/assets/vvs/jewelers/nugget.webp' },
];

/** What was typed as whole dollars; nothing is an empty box, and so is zero unless it can be free. A pasted "$149.99" is $149, not $14,999. */
const dollars = (text: string, free: boolean): number | undefined => {
  const digits = text.split('.')[0].replace(/\D/g, '').slice(0, 5);
  // An extra can cost less than a plain tooth (open face): "-60" is $60 off.
  const sign = free && /[-−]/.test(text) ? -1 : 1;
  return digits && (free || Number(digits) > 0) ? sign * Number(digits) || 0 : undefined;
};
const shown = (value: number | null | undefined, sign = '$') => (value ? `${value < 0 ? '−$' : sign}${Math.abs(value).toLocaleString('en-US')}` : '');

function Price({ label, value, onChange, onSeen, sign = '$', free = false, wrong = false }: { label: string; value: number | null | undefined; onChange: (value: number | undefined) => void; onSeen?: () => void; sign?: string; free?: boolean; wrong?: boolean }) {
  return (
    <input
      className="su-price"
      aria-label={label}
      aria-invalid={wrong || undefined}
      data-filled={Boolean(value) || (free && value === 0) || undefined}
      inputMode="numeric"
      autoComplete="off"
      placeholder={sign}
      value={free && value === 0 ? 'Free' : shown(value, sign)}
      onClick={onSeen}
      onChange={(event) => onChange(dollars(event.target.value, free))}
    />
  );
}

/** `fangsPer`: a shop from before sign-up's table can charge fangs for the set instead of each. */
export function PriceTableForm({ table, onChange, issues, review, onReview, fangsPer = 'fang' }: { table: PriceTable; onChange: (table: PriceTable) => void; issues: Issue[]; review: Review; onReview: (review: Review) => void; fangsPer?: 'fang' | 'set' }) {
  const asked = (key: string) => review.check.includes(key);
  const seen = (key: string) => asked(key) && onReview({ ...review, check: review.check.filter((item) => item !== key) });
  const settle = (id: number) => {
    if (!review.sets[id]) return;
    const sets = { ...review.sets };
    delete sets[id];
    onReview({ ...review, sets });
  };
  const setCell = (row: RowId, column: ColumnId, value: number | undefined) => {
    const cells = { ...table.cells[row] };
    if (value) cells[column] = value;
    else delete cells[column];
    onChange({ ...table, cells: { ...table.cells, [row]: cells } });
    seen(`${row}:${column}`);
  };
  const setExtra = (id: TableExtra, value: number | undefined) => {
    const extras = { ...table.extras };
    if (value !== undefined) extras[id] = value;
    else delete extras[id];
    onChange({ ...table, extras });
    seen(`extra:${id}`);
  };
  const changeSet = (id: number, patch: Partial<PriceTable['sets'][number]>) => onChange({ ...table, sets: table.sets.map((set) => (set.id === id ? { ...set, ...patch } : set)) });
  const addSet = () => {
    const priced = ROWS.find((row) => table.cells[row.id]?.solid);
    onChange({ ...table, sets: [...table.sets, { id: Math.max(0, ...table.sets.map((set) => set.id)) + 1, size: null, metal: priced?.id ?? '10k', price: null }] });
  };
  const rowIssues = issues.filter((issue) => issue.at === 'row');
  const unsureCells = review.check.filter((key) => !key.startsWith('extra:')).length;
  const unsureExtras = review.check.length - unsureCells;

  return (
    <div className="su-prices">
      <section aria-labelledby="su-teeth">
        <h2 id="su-teeth">Price per tooth</h2>
        <p className="su-muted">Iced prices include the metal. Leave a box empty if you don’t sell it, and customers won’t see it.</p>
        <table className="su-table">
          <thead>
            <tr>
              <th scope="col">Metal</th>
              {COLUMNS.map((column) => <th scope="col" key={column.id}>{column.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => {
              const missing = rowIssues.some((issue) => issue.row === row.id);
              return (
                <tr key={row.id}>
                  <th scope="row"><span><i style={{ background: row.swatch }} aria-hidden="true" />{row.label}</span></th>
                  {COLUMNS.map((column) => {
                    const key = `${row.id}:${column.id}`;
                    const wrong = (missing && column.id === 'solid') || asked(key);
                    return (
                      <td key={column.id} data-check={wrong || undefined}>
                        <Price label={`${row.name}, ${column.label.toLowerCase()}, per tooth`} value={table.cells[row.id]?.[column.id]} wrong={wrong} onSeen={() => seen(key)} onChange={(value) => setCell(row.id, column.id, value)} />
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
        {unsureCells > 0 && <p className="su-check" role="status">{unsureCells === 1 ? 'We weren’t sure about the outlined price. Tap it if it’s right, or type over it.' : 'We weren’t sure about the outlined prices. Tap each one if it’s right, or type over it.'}</p>}
        {rowIssues.map((issue) => <p className="su-check" role="status" key={issue.row}>{issue.text}</p>)}
      </section>

      <section aria-labelledby="su-colors">
        <h2 id="su-colors">Gold colors you sell</h2>
        <p className="su-muted">They all use the prices above.</p>
        <div className="su-chips">
          {GOLD_COLORS.map((color) => {
            const on = table.colors.includes(color.id);
            // The last one stays on: gold has to be some color.
            const toggle = () => {
              const next = on ? table.colors.filter((id) => id !== color.id) : [...table.colors, color.id];
              if (next.length) onChange({ ...table, colors: next });
            };
            return <button type="button" key={color.id} className="su-chip" aria-pressed={on} onClick={toggle}><i style={{ background: color.swatch }} aria-hidden="true" />{color.label}</button>;
          })}
        </div>
      </section>

      <section aria-labelledby="su-extras">
        <h2 id="su-extras">Extras</h2>
        <p className="su-muted">Added to the tooth price. Type 0 if it’s free.</p>
        <ul className="su-extras">
          {EXTRAS.map((item) => (item.id === 'fangs' && fangsPer === 'set' ? { ...item, per: 'Per set' } : item)).map((extra) => (
            <li key={extra.id} data-check={asked(`extra:${extra.id}`) || undefined}>
              {extra.image ? <img src={extra.image} alt="" width={66} height={44} loading="lazy" decoding="async" /> : <i className="su-star" aria-hidden="true"><Star size={22} /></i>}
              <span>{extra.label}<small>{extra.per}</small></span>
              <Price label={`${extra.label}, ${extra.per.toLowerCase()}`} sign="+$" free value={table.extras[extra.id]} wrong={asked(`extra:${extra.id}`)} onSeen={() => seen(`extra:${extra.id}`)} onChange={(value) => setExtra(extra.id, value)} />
            </li>
          ))}
        </ul>
        {unsureExtras > 0 && <p className="su-check" role="status">We weren’t sure about the outlined price. Tap it if it’s right, or type over it.</p>}
      </section>

      <section aria-labelledby="su-sets">
        <h2 id="su-sets">Whole-set prices</h2>
        <p className="su-muted">If you charge one price for a set, it replaces the per-tooth math.</p>
        {table.sets.map((set) => {
          const ask = review.sets[set.id];
          const issue = ask ? undefined : issues.find((item) => item.at === 'set' && item.id === set.id);
          const change = (patch: Partial<PriceTable['sets'][number]>) => {
            changeSet(set.id, patch);
            settle(set.id);
          };
          return (
            <div key={set.id} className="su-set" data-check={Boolean(issue || ask) || undefined}>
              {ask && (
                <div className="su-ask">
                  <strong>{ask.sizes.length > 1 ? `Your list says “${ask.quote}”. How many teeth is that?` : `Your list says “${ask.quote}”. Did we get it right?`}</strong>
                  <p>{ask.sizes.length > 1
                    ? ask.sizes.map((size) => <button type="button" className="su-pill" key={size} onClick={() => change({ size })}>{size} teeth</button>)
                    : <button type="button" className="su-pill" onClick={() => settle(set.id)}>Yes, that’s right</button>}</p>
                </div>
              )}
              <div>
                <select aria-label="Set size" value={set.size ?? ''} onChange={(event) => change({ size: Number(event.target.value) || null })}>
                  <option value="">Set size</option>
                  {set.size && !SET_SIZES.some((item) => item.size === set.size) && <option value={set.size}>{set.size} teeth</option>}
                  {SET_SIZES.map((item) => <option key={item.size} value={item.size}>{item.label}</option>)}
                </select>
                <select aria-label="Metal" value={`${set.metal}${set.iced ? ':iced' : ''}`} onChange={(event) => { const [metal, iced] = event.target.value.split(':'); change({ metal: metal as RowId, iced: iced ? true : undefined }); }}>
                  {ROWS.map((row) => <option key={row.id} value={row.id}>{rowName(row.id)}</option>)}
                  {ROWS.map((row) => <option key={`${row.id}:iced`} value={`${row.id}:iced`}>{row.label} iced</option>)}
                </select>
                <Price label="Price for the whole set" value={set.price} onChange={(value) => change({ price: value ?? null })} />
                <button type="button" className="su-x" aria-label="Remove this set price" onClick={() => { onChange({ ...table, sets: table.sets.filter((item) => item.id !== set.id) }); settle(set.id); }}><X size={18} aria-hidden="true" /></button>
              </div>
              {issue && <p className="su-check" role="status">{issue.text}</p>}
            </div>
          );
        })}
        <button type="button" className="su-pill" onClick={addSet}>Add a set price</button>
      </section>
    </div>
  );
}
