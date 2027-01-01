import { describe, expect, it } from 'vitest';
import { TEMPLATES } from '../../admin/templates';
import { priceBreakdown, offered } from '../pricing';
import { applyTable, COLUMNS, emptyTable, hasPrices, ROWS, sampleQuote, tableFrom, tableIssues, type PriceTable } from '../priceTable';
import { DEFAULT_SET, DEFAULT_TOOTH, isGold, type KaratId, type MetalId, type RenderTooth, type SetOptions, type StoneId, type ToothDesign } from '../renderSpec';
import { parseTenantConfig } from '../tenant/schema';

// What a jeweler types at sign-up is what customers are charged: no more, no less, and nothing they left empty.

const start = TEMPLATES[0].build('Gold Lab');
const table = (extra: Partial<PriceTable> = {}): PriceTable => ({
  cells: {
    '10k': { solid: 150, moissanite: 225, lab: 310 },
    '14k': { solid: 210, moissanite: 285 },
    '18k': { solid: 281 },
    silver: { solid: 80, moissanite: 155 },
    dental: { solid: 95 },
  },
  colors: ['yellow', 'rose'],
  extras: { fangs: 50, heart: 40 },
  sets: [{ id: 1, size: 12, metal: 'silver', price: 800 }],
  ...extra,
});
const config = (input: PriceTable) => {
  const parsed = parseTenantConfig(applyTable(start, input));
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return parsed.config;
};
const total = (input: PriceTable, design: Partial<ToothDesign>, teeth = 1, set: Partial<SetOptions> = {}) =>
  priceBreakdown(config(input).pricing, Array.from({ length: teeth }, (_, i) => ({ ...DEFAULT_TOOTH, ...design, index: 5 + i }) as RenderTooth), { ...DEFAULT_SET, ...set }).total;

describe('the sign-up price table', () => {
  it('charges every price exactly as typed, in every gold color, with no fee added', () => {
    const input = table({ sets: [] });
    for (const row of ROWS) {
      for (const column of COLUMNS) {
        const typed = input.cells[row.id]?.[column.id];
        if (!typed) continue;
        const karat = row.id.endsWith('k') ? (row.id as KaratId) : undefined;
        for (const metal of karat ? (['yellow', 'rose'] as MetalId[]) : [row.id as MetalId]) {
          const design = { metal, ...(karat ? { karat } : {}), ...(column.id === 'solid' ? {} : { type: 'iced' as const, stone: column.id }) };
          expect(total(input, design), `${metal} ${row.id} ${column.id}`).toBe(typed);
        }
      }
    }
  });

  it('never offers what was left empty', () => {
    const made = config(table());
    expect(made.catalog).toMatchObject({ metals: ['yellow', 'rose', 'silver', 'dental'], karats: ['10k', '14k', '18k'], types: ['plain', 'iced'], stones: ['moissanite', 'lab'], styles: ['solid'], extras: ['heart'], fangs: true, cuts: [] });
    expect(made.catalog.inscription.enabled).toBe(false);
    for (const row of ROWS) {
      for (const stone of ['moissanite', 'lab'] as StoneId[]) {
        const metal = (row.id.endsWith('k') ? 'yellow' : row.id) as MetalId;
        const karat = (isGold(metal) ? row.id : '10k') as KaratId;
        expect(offered(made.pricing, { type: 'iced', metal, karat, stone }), `${row.id} ${stone}`).toBe(Boolean(table().cells[row.id]?.[stone]));
      }
    }
  });

  it('adds extras and uses whole-set prices', () => {
    expect(total(table(), { extras: ['heart'] })).toBe(190);
    expect(total(table(), { metal: 'silver' }, 12)).toBe(800);
    expect(total(table(), { metal: 'silver' }, 6)).toBe(480);
  });

  it('works for a shop that only does solid, or only iced', () => {
    expect(config({ ...emptyTable(), cells: { silver: { solid: 80 } } }).catalog).toMatchObject({ metals: ['silver'], types: ['plain'], fangs: false });
    const iced = { ...emptyTable(), cells: { '14k': { moissanite: 285 } } };
    expect(tableIssues(iced)).toEqual([]);
    expect(config(iced).catalog).toMatchObject({ metals: ['yellow'], karats: ['14k'], types: ['iced'] });
    expect(total(iced, { karat: '14k', type: 'iced' })).toBe(285);
  });

  it('comes back as it was typed, and our example prices come back empty', () => {
    const { sets, ...rest } = table();
    expect(tableFrom(config(table()))).toEqual({ ...rest, sets: sets.map((set) => ({ ...set, id: 1 })) });
    expect(hasPrices(tableFrom(start))).toBe(false);
  });

  it('asks about what it can’t settle, and only that', () => {
    expect(tableIssues(table())).toEqual([]);
    expect(tableIssues(table({ cells: { '10k': { solid: 150 }, '14k': { lab: 300 } }, sets: [] }))).toMatchObject([{ at: 'row', row: '14k' }]);
    expect(tableIssues(table({ sets: [{ id: 1, size: null, metal: '10k', price: 900 }] }))).toMatchObject([{ at: 'set', id: 1 }]);
    expect(tableIssues(table({ sets: [{ id: 1, size: 6, metal: 'platinum', price: 900 }] }))).toMatchObject([{ at: 'set', id: 1 }]);
    expect(tableIssues(table({ sets: [{ id: 1, size: 6, metal: '10k', price: 900 }, { id: 2, size: 6, metal: '10k', price: 950 }] }))).toMatchObject([{ at: 'set', id: 2 }]);
  });

  it('shows what a customer would see', () => {
    expect(sampleQuote(start, table())).toEqual({ label: '6 top, 10K gold, solid', total: 900 });
    expect(sampleQuote(start, table({ sets: [{ id: 1, size: 6, metal: '10k', price: 840 }] }))?.total).toBe(840);
    expect(sampleQuote(start, emptyTable())).toBeNull();
  });
});
