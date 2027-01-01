import { X } from 'lucide-react';
import { COLUMNS, GOLD_COLORS, ROWS, SET_SIZES, rowName, type ColumnId, type Issue, type PriceTable, type RowId, type TableExtra } from '../../lib/priceTable';

// The one price screen (Haleem, Jan 1 2027): typing prices in and checking prices
// we read from a photo or a pasted list use the same table. It only shows and
// changes a PriceTable; where the table came from is the page's business.

const EXTRAS: { id: TableExtra; label: string; per: string; image: string }[] = [
  { id: 'fangs', label: 'Fangs', per: 'Per fang', image: '/assets/vvs/jewelers/fangs.webp' },
  { id: 'open-face', label: 'Open face', per: 'Per tooth', image: '/assets/vvs/jewelers/open.webp' },
  { id: 'heart', label: 'Heart cut-outs', per: 'Per tooth', image: '/assets/vvs/jewelers/heart.webp' },
  { id: 'nugget', label: 'Nugget cut', per: 'Per tooth', image: '/assets/vvs/jewelers/nugget.webp' },
];

/** What was typed as whole dollars; nothing (or zero) is an empty box. A pasted "$149.99" is $149, not $14,999. */
const dollars = (text: string): number | undefined => {
  const value = Number(text.split('.')[0].replace(/\D/g, '').slice(0, 5));
  return value > 0 ? value : undefined;
};
const shown = (value: number | null | undefined, sign = '$') => (value ? `${sign}${value.toLocaleString('en-US')}` : '');

function Price({ label, value, onChange, sign = '$', wrong = false }: { label: string; value: number | null | undefined; onChange: (value: number | undefined) => void; sign?: string; wrong?: boolean }) {
  return (
    <input
      className="su-price"
      aria-label={label}
      aria-invalid={wrong || undefined}
      data-filled={Boolean(value) || undefined}
      inputMode="numeric"
      autoComplete="off"
      placeholder={sign}
      value={shown(value, sign)}
      onChange={(event) => onChange(dollars(event.target.value))}
    />
  );
}

export function PriceTableForm({ table, onChange, issues }: { table: PriceTable; onChange: (table: PriceTable) => void; issues: Issue[] }) {
  const setCell = (row: RowId, column: ColumnId, value: number | undefined) => {
    const cells = { ...table.cells[row] };
    if (value) cells[column] = value;
    else delete cells[column];
    onChange({ ...table, cells: { ...table.cells, [row]: cells } });
  };
  const setExtra = (id: TableExtra, value: number | undefined) => {
    const extras = { ...table.extras };
    if (value) extras[id] = value;
    else delete extras[id];
    onChange({ ...table, extras });
  };
  const changeSet = (id: number, patch: Partial<PriceTable['sets'][number]>) => onChange({ ...table, sets: table.sets.map((set) => (set.id === id ? { ...set, ...patch } : set)) });
  const addSet = () => {
    const priced = ROWS.find((row) => table.cells[row.id]?.solid);
    onChange({ ...table, sets: [...table.sets, { id: Math.max(0, ...table.sets.map((set) => set.id)) + 1, size: null, metal: priced?.id ?? '10k', price: null }] });
  };
  const rowIssues = issues.filter((issue) => issue.at === 'row');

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
                  {COLUMNS.map((column) => (
                    <td key={column.id} data-check={(missing && column.id === 'solid') || undefined}>
                      <Price label={`${row.name}, ${column.label.toLowerCase()}, per tooth`} value={table.cells[row.id]?.[column.id]} wrong={missing && column.id === 'solid'} onChange={(value) => setCell(row.id, column.id, value)} />
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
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
        <p className="su-muted">Added to the tooth price.</p>
        <ul className="su-extras">
          {EXTRAS.map((extra) => (
            <li key={extra.id}>
              <img src={extra.image} alt="" width={66} height={44} loading="lazy" decoding="async" />
              <span>{extra.label}<small>{extra.per}</small></span>
              <Price label={`${extra.label}, ${extra.per.toLowerCase()}`} sign="+$" value={table.extras[extra.id]} onChange={(value) => setExtra(extra.id, value)} />
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="su-sets">
        <h2 id="su-sets">Whole-set prices</h2>
        <p className="su-muted">If you charge one price for a solid set, it replaces the per-tooth math.</p>
        {table.sets.map((set) => {
          const issue = issues.find((item) => item.at === 'set' && item.id === set.id);
          return (
            <div key={set.id} className="su-set" data-check={Boolean(issue) || undefined}>
              <div>
                <select aria-label="Set size" value={set.size ?? ''} onChange={(event) => changeSet(set.id, { size: Number(event.target.value) || null })}>
                  <option value="">Set size</option>
                  {SET_SIZES.map((item) => <option key={item.size} value={item.size}>{item.label}</option>)}
                </select>
                <select aria-label="Metal" value={set.metal} onChange={(event) => changeSet(set.id, { metal: event.target.value as RowId })}>
                  {ROWS.map((row) => <option key={row.id} value={row.id}>{rowName(row.id)}</option>)}
                </select>
                <Price label="Price for the whole set" value={set.price} onChange={(value) => changeSet(set.id, { price: value ?? null })} />
                <button type="button" className="su-x" aria-label="Remove this set price" onClick={() => onChange({ ...table, sets: table.sets.filter((item) => item.id !== set.id) })}><X size={18} aria-hidden="true" /></button>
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
