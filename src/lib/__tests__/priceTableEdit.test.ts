import { describe, expect, it } from 'vitest';
import { TEMPLATES } from '../../admin/templates';
import { priceBreakdown } from '../pricing';
import { applyTable, emptyTable, type PriceTable } from '../priceTable';
import { editTable, newIssues, quoteOf, tableOf } from '../priceTableEdit';
import { DEFAULT_SET, DEFAULT_TOOTH, type RenderTooth, type SetOptions, type ToothDesign } from '../renderSpec';
import { parseTenantConfig, type TenantConfig } from '../tenant/schema';
import { VVSLAB_CONFIG } from '../tenant/vvslab';

// Changing one price on the dashboard changes that price. Everything else a shop set, and the table can't show, stays.

const parse = (config: TenantConfig) => {
  const parsed = parseTenantConfig(config);
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return parsed.config;
};
/** A shop that uses everything the table has no box for. */
const special = (() => {
  const config = structuredClone(VVSLAB_CONFIG);
  Object.assign(config.pricing, {
    source: 'custom', base: 120, baseLabel: 'Mold fee', minimumOrder: 400,
    volume: [{ minTeeth: 8, percentOff: 10 }], positions: { premolar: 110, molar: 125 }, colourSurcharge: { rose: 15 },
    gradePerTooth: { 'grown-vvs': 250 }, gemPerTooth: { ruby: { centre: 40, full: 90 } }, extraPerTooth: { cross: 35, heart: 45 },
    setPrices: [{ size: 12, prices: { '10k': 1500 } }, { size: 24, prices: { silver: 1700 } }],
  });
  config.pricing.stylePerTooth['open-face'] = -60;
  config.catalog.grades = ['grown-vvs'];
  config.catalog.gems = ['ruby'];
  config.catalog.extras = ['cross', 'heart'];
  config.catalog.addOns = [{ id: 'rush', label: 'Rush order', price: 100, per: 'order' }];
  return parse(config);
})();
const shops: [string, TenantConfig][] = [['metal plus stones', parse({ ...structuredClone(VVSLAB_CONFIG), pricing: { ...structuredClone(VVSLAB_CONFIG.pricing), source: 'custom' } })], ['special pricing', special]];

const edit = (config: TenantConfig, change: (table: PriceTable) => void) => {
  const before = tableOf(config);
  const after = structuredClone(before);
  change(after);
  return parse(editTable(config, before, after));
};
const total = (config: TenantConfig, design: Partial<ToothDesign>, teeth = 1, set: Partial<SetOptions> = {}) =>
  priceBreakdown(config.pricing, Array.from({ length: teeth }, (_, at) => ({ ...DEFAULT_TOOTH, ...design, index: 5 + at }) as RenderTooth), { ...DEFAULT_SET, ...set }, config.catalog.addOns).total;
/** A spread of orders. */
const orders: [Partial<ToothDesign>, number][] = [
  [{ metal: 'yellow', karat: '10k' }, 1], [{ metal: 'yellow', karat: '14k' }, 6], [{ metal: 'rose', karat: '18k' }, 9], [{ metal: 'silver' }, 8], [{ metal: 'platinum' }, 2],
  [{ metal: 'yellow', karat: '10k' }, 11], [{ metal: 'yellow', karat: '14k', style: 'open-face' }, 4],
  [{ type: 'iced', metal: 'yellow', karat: '10k', stone: 'moissanite' }, 6], [{ type: 'iced', metal: 'white', karat: '14k', stone: 'lab', grade: 'grown-vvs' }, 2], [{ type: 'iced', metal: 'silver', stone: 'natural' }, 3],
];
const totals = (config: TenantConfig) => orders.map(([design, teeth]) => total(config, design, teeth));

describe.each(shops)('a shop with %s', (_name, shop) => {
  it('is left alone when nothing was changed', () => {
    expect(editTable(shop, tableOf(shop), tableOf(shop))).toBe(shop);
  });

  it('moves one karat and nothing else', () => {
    const next = edit(shop, (table) => { table.cells['14k']!.solid = 233; });
    const tooth = (config: TenantConfig) => tableOf(config).cells;
    expect(tooth(next)).toEqual({ ...tooth(shop), '14k': { ...tooth(shop)['14k'], solid: 233 } });
    const was = totals(shop);
    totals(next).forEach((now, at) => {
      if (!(orders[at][0].karat === '14k' && orders[at][0].type !== 'iced')) expect([at, now]).toEqual([at, was[at]]);
    });
  });

  it('keeps what the table has no box for', () => {
    const next = edit(shop, (table) => { table.cells.silver!.solid = 99; table.cells['10k']!.moissanite = 301; table.extras.fangs = 70; });
    for (const key of ['base', 'baseLabel', 'minimumOrder', 'volume', 'positions', 'colourSurcharge', 'gradePerTooth', 'gemPerTooth', 'settingPerTooth', 'inscription', 'display', 'cuts', 'setPrices', 'extraPerTooth'] as const) expect([key, next.pricing[key]]).toEqual([key, shop.pricing[key]]);
    for (const key of ['cuts', 'molds', 'grades', 'gems', 'addOns', 'inscription', 'vision', 'settings', 'extras', 'metals', 'karats'] as const) expect([key, next.catalog[key]]).toEqual([key, shop.catalog[key]]);
    expect(next.pricing.extras.fangs).toBe(70);
    expect(tableOf(next).cells['10k']!.moissanite).toBe(301);
  });

  it('charges the iced price that was typed', () => {
    const next = edit(shop, (table) => { table.cells['10k']!.moissanite = 400; });
    const one = (config: TenantConfig, price: number) => total({ ...config, pricing: { ...config.pricing, base: 0, minimumOrder: 0, settingPerTooth: { honeycomb: 0, mosaic: 0, prong: 0 } } }, { type: 'iced', metal: 'yellow', karat: '10k', stone: 'moissanite' }) - price;
    expect(one(next, 400)).toBe(0);
  });
});

describe('the dashboard price table', () => {
  it('stops selling a metal or a stone when its boxes are emptied, and brings it back', () => {
    const shop = shops[0][1];
    const without = edit(shop, (table) => { delete table.cells.silver; for (const row of Object.values(table.cells)) delete row!.natural; });
    expect(without.catalog.metals).not.toContain('silver');
    expect(without.catalog.stones).toEqual(shop.catalog.stones.filter((stone) => stone !== 'natural'));
    const back = edit(without, (table) => { table.cells.silver = { solid: 90 }; table.cells['22k'] = { solid: 400, moissanite: 480 }; });
    expect(back.catalog.metals).toContain('silver');
    expect(back.catalog.karats).toContain('22k');
    expect(tableOf(back).cells['22k']).toEqual({ solid: 400, moissanite: 480 });
  });

  it('turns solid or iced off when nothing in that column is left', () => {
    const shop = shops[0][1];
    expect(edit(shop, (table) => { for (const row of Object.values(table.cells)) { delete row!.moissanite; delete row!.lab; delete row!.natural; } }).catalog.types).not.toContain('iced');
    expect(edit(shop, (table) => { for (const row of Object.values(table.cells)) delete row!.solid; }).catalog.types).not.toContain('plain');
  });

  it('keeps a price below a plain tooth, and set sizes sign-up doesn’t offer', () => {
    expect(tableOf(special).extras['open-face']).toBe(-60);
    const next = edit(special, (table) => { table.sets[0].price = 1450; });
    expect(next.pricing.setPrices).toEqual([{ size: 12, prices: { '10k': 1450 } }, { size: 24, prices: { silver: 1700 } }]);
  });

  it('only asks about problems this edit made', () => {
    const before = tableOf(special);
    before.cells['18k'] = { moissanite: 500 };
    expect(newIssues(before, structuredClone(before))).toEqual([]);
    const after = structuredClone(before);
    after.cells.platinum = { lab: 900 };
    expect(newIssues(before, after)).toHaveLength(1);
  });

  it('reads back what sign-up wrote', () => {
    const table: PriceTable = { ...emptyTable(), cells: { '10k': { solid: 150, moissanite: 225 }, silver: { solid: 80 } }, colors: ['yellow', 'rose'], extras: { fangs: 50, star: 0 }, sets: [{ id: 1, size: 20, metal: '10k', iced: true, price: 4000 }] };
    expect(tableOf(parse(applyTable(TEMPLATES[0].build('Gold Lab'), table)))).toEqual(table);
  });

  it('shows the price a customer sees, and none while gold follows the market', () => {
    expect(quoteOf(special)?.total).toBe(total(special, { metal: 'yellow', karat: '10k' }, 6));
    expect(quoteOf({ ...special, pricing: { ...special.pricing, market: { enabled: true, gramsPerTooth: {}, labourPerTooth: {}, markupPercent: 0 } } })).toBeNull();
  });
});
