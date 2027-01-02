import { DEFAULT_SET, DEFAULT_TOOTH, type ExtraId, type KaratId, type MetalId, type RenderTooth, type StoneId } from './renderSpec';
import { priceBreakdown } from './pricing';
import type { ICED_KEYS, TenantConfig, TenantPricing } from './tenant/schema';

// The price table a jeweler fills in at sign-up (MAG-261): what one tooth costs,
// by metal and stone, then extras and whole-set prices. Typing fills it today;
// reading a photo or a pasted list (MAG-258) will fill the same table.
//
// One rule everywhere: an empty box is not sold. Nothing is worked out or guessed
// for it, so a price the jeweler didn't give never reaches a customer.

export type RowId = (typeof ICED_KEYS)[number];
export type ColumnId = 'solid' | StoneId;
export type GoldColor = 'yellow' | 'white' | 'rose';
export type TableExtra = 'fangs' | 'open-face' | 'diamond-cut' | 'diamond-dust' | 'heart' | 'star' | 'nugget';
/** `iced`: the price is the whole iced set, stones included. */
export type SetRow = { id: number; size: number | null; metal: RowId; iced?: boolean; price: number | null };

export type PriceTable = {
  cells: Partial<Record<RowId, Partial<Record<ColumnId, number>>>>;
  colors: GoldColor[];
  /** 0 is free: they do it at no extra charge. Missing is not sold. */
  extras: Partial<Record<TableExtra, number>>;
  sets: SetRow[];
};

export const ROWS: { id: RowId; label: string; name: string; swatch: string }[] = [
  { id: '10k', label: '10K', name: '10K gold', swatch: '#e2b13c' },
  { id: '14k', label: '14K', name: '14K gold', swatch: '#dfa92f' },
  { id: '18k', label: '18K', name: '18K gold', swatch: '#d99a1c' },
  { id: '22k', label: '22K', name: '22K gold', swatch: '#cf8a0a' },
  { id: 'silver', label: 'Silver', name: 'Silver', swatch: '#d4d6d8' },
  { id: 'platinum', label: 'Platinum', name: 'Platinum', swatch: '#b9bdc2' },
  { id: 'dental', label: 'Dental', name: 'Dental gold', swatch: '#c9b98a' },
];
export const COLUMNS: { id: ColumnId; label: string }[] = [
  { id: 'solid', label: 'Solid' },
  { id: 'moissanite', label: 'Moissanite' },
  { id: 'lab', label: 'Lab diamond' },
  { id: 'natural', label: 'Natural diamond' },
];
export const GOLD_COLORS: { id: GoldColor; label: string; swatch: string }[] = [
  { id: 'yellow', label: 'Yellow', swatch: '#e2b13c' },
  { id: 'white', label: 'White', swatch: '#d9d9d6' },
  { id: 'rose', label: 'Rose', swatch: '#dc9a84' },
];
export const SET_SIZES: { size: number; label: string }[] = [
  { size: 4, label: '4 teeth' },
  { size: 6, label: '6 teeth' },
  { size: 8, label: '8 teeth' },
  { size: 10, label: '10 teeth' },
  { size: 12, label: '6 × 6' },
  { size: 16, label: '8 × 8' },
  { size: 20, label: '10 × 10' },
];

const STONES: StoneId[] = ['moissanite', 'lab', 'natural'];
const FINISHES = ['open-face', 'diamond-cut', 'diamond-dust'] as const satisfies readonly TableExtra[];
const SHAPES = ['heart', 'star', 'nugget'] as const satisfies readonly TableExtra[];
/** The schema's limit on set prices, counted by size and by solid or iced. */
const MAX_TIERS = 8;
const tierKey = (set: SetRow) => `${set.size}:${set.iced ? 'iced' : 'solid'}`;
const isKarat = (row: RowId): row is KaratId => row.endsWith('k');
export const rowName = (id: RowId) => ROWS.find((row) => row.id === id)!.name;

export const emptyTable = (): PriceTable => ({ cells: {}, colors: ['yellow'], extras: {}, sets: [] });

const price = (table: PriceTable, row: RowId, column: ColumnId) => {
  const value = table.cells[row]?.[column];
  return value && value > 0 ? value : undefined;
};
const sells = (table: PriceTable, column: ColumnId) => ROWS.some((row) => price(table, row.id, column));
const soldRows = (table: PriceTable) => ROWS.map((row) => row.id).filter((row) => COLUMNS.some((column) => price(table, row, column.id)));
export const hasPrices = (table: PriceTable) => soldRows(table).length > 0;

export type Issue = { at: 'row'; row: RowId; text: string } | { at: 'set'; id: number; text: string };

/** What has to be settled before these prices can be used. */
export function tableIssues(table: PriceTable): Issue[] {
  const issues: Issue[] = [];
  // A shop that sells solid sells it in every metal it lists, so each of them needs that price. Iced only is fine.
  if (sells(table, 'solid')) {
    for (const row of soldRows(table)) {
      if (!price(table, row, 'solid')) issues.push({ at: 'row', row, text: `Add your solid price for ${rowName(row)}, or clear its iced prices.` });
    }
  }
  const seen = new Set<string>();
  const tiers = new Set<string>();
  const oneStone = STONES.filter((stone) => sells(table, stone)).length === 1;
  for (const set of table.sets) {
    const key = `${tierKey(set)}:${set.metal}`;
    if (!set.size || !set.price) issues.push({ at: 'set', id: set.id, text: 'Finish this set price, or remove it.' });
    else if (set.iced && !STONES.some((stone) => price(table, set.metal, stone))) issues.push({ at: 'set', id: set.id, text: `Add an iced price per tooth for ${rowName(set.metal)} too. Smaller sets use it.` });
    // One iced set price covers every stone, so with two kinds the dearer one would sell at the cheaper one's price.
    else if (set.iced && !oneStone) issues.push({ at: 'set', id: set.id, text: 'Iced set prices only work with one kind of stone. Remove this one, or keep one stone.' });
    else if (!set.iced && !price(table, set.metal, 'solid')) issues.push({ at: 'set', id: set.id, text: `Add a price per tooth for ${rowName(set.metal)} too. Smaller sets use it.` });
    else if (seen.has(key)) issues.push({ at: 'set', id: set.id, text: 'You already have a price for this set.' });
    else if (!tiers.has(tierKey(set)) && tiers.size >= MAX_TIERS) issues.push({ at: 'set', id: set.id, text: 'That’s more set sizes than we can hold. Remove one.' });
    seen.add(key);
    tiers.add(tierKey(set));
  }
  return issues;
}

/** The shop's config with exactly what the table says: priced things on, everything else off, and no fee we made up. */
export function applyTable(config: TenantConfig, table: PriceTable): TenantConfig {
  const { catalog, pricing } = config;
  const rows = soldRows(table);
  const karats = rows.filter(isKarat);
  const solid = sells(table, 'solid');
  const stones = STONES.filter((stone) => sells(table, stone));
  const colors = GOLD_COLORS.map((color) => color.id).filter((color) => table.colors.includes(color));
  const metals: MetalId[] = [...(karats.length ? (colors.length ? colors : (['yellow'] as const)) : []), ...rows.filter((row) => !isKarat(row)) as MetalId[]];

  const baseKarat = karats.find((karat) => price(table, karat, 'solid'));
  const gold = baseKarat ? price(table, baseKarat, 'solid')! : 0;
  const metalPerTooth: TenantPricing['metalPerTooth'] = {};
  for (const metal of metals) metalPerTooth[metal] = isGoldColor(metal) ? gold : price(table, metal as RowId, 'solid') ?? 0;
  const karatMultiplier: TenantPricing['karatMultiplier'] = {};
  for (const karat of karats) karatMultiplier[karat] = gold ? (price(table, karat, 'solid') ?? gold) / gold : 1;

  const icedPerTooth: NonNullable<TenantPricing['icedPerTooth']> = {};
  for (const stone of stones) {
    const cells: Partial<Record<RowId, number>> = {};
    for (const row of rows) {
      const value = price(table, row, stone);
      if (value) cells[row] = value;
    }
    icedPerTooth[stone] = cells;
  }

  const offers = (id: TableExtra) => table.extras[id] !== undefined;
  const styles = FINISHES.filter(offers);
  const extras: ExtraId[] = SHAPES.filter(offers);
  const priced = table.sets.filter((set) => set.size && set.price);
  const setPrices = [...new Set(priced.map(tierKey))]
    .map((key) => {
      const tier = priced.filter((set) => tierKey(set) === key);
      return { size: tier[0].size!, ...(tier[0].iced ? { type: 'iced' as const } : {}), prices: Object.fromEntries(tier.map((set) => [set.metal, set.price!])) };
    })
    .sort((a, b) => a.size - b.size);

  return {
    ...config,
    catalog: {
      metals: metals.length ? metals : catalog.metals,
      karats: karats.length ? karats : catalog.karats,
      types: [...(solid || !stones.length ? (['plain'] as const) : []), ...(stones.length ? (['iced'] as const) : [])],
      styles: ['solid', ...styles],
      settings: ['honeycomb', 'prong'],
      stones: stones.length ? stones : catalog.stones,
      cuts: [],
      molds: catalog.molds,
      ...(extras.length ? { extras } : {}),
      fangs: offers('fangs'),
      inscription: { ...catalog.inscription, enabled: false },
      vision: catalog.vision,
      ...(catalog.charms ? { charms: { ...catalog.charms, enabled: false } } : {}),
    },
    pricing: {
      currency: pricing.currency,
      // The quick questions never rewrite a price list the shop typed in.
      source: 'custom',
      display: pricing.display,
      base: 0,
      minimumOrder: 0,
      metalPerTooth: metals.length ? metalPerTooth : pricing.metalPerTooth,
      karatMultiplier: karats.length ? karatMultiplier : pricing.karatMultiplier,
      stylePerTooth: { solid: 0, ...Object.fromEntries(styles.map((id) => [id, table.extras[id]!])) },
      stonePerTooth: pricing.stonePerTooth,
      settingPerTooth: { honeycomb: 0, prong: 0 },
      extras: { fangs: table.extras.fangs ?? 0, permanent: 0, photo: 0 },
      fangsPer: 'fang',
      inscription: pricing.inscription,
      ...(stones.length ? { icedPerTooth } : {}),
      ...(extras.length ? { extraPerTooth: Object.fromEntries(extras.map((id) => [id, table.extras[id as TableExtra]!])) } : {}),
      ...(setPrices.length ? { setPrices } : {}),
      ...(priced.some((set) => set.iced) ? { icedSetsOverTable: true } : {}),
    },
  };
}

const isGoldColor = (metal: MetalId): metal is GoldColor => metal === 'yellow' || metal === 'white' || metal === 'rose';

/** The table behind a config it made, to change prices again. The starting prices are ours, so they come back empty. */
export function tableFrom(config: TenantConfig): PriceTable {
  const { catalog, pricing } = config;
  if (pricing.source === 'default') return emptyTable();
  const table = emptyTable();
  const colors = catalog.metals.filter(isGoldColor);
  const plain = catalog.types.includes('plain');
  for (const { id } of ROWS) {
    const cells: Partial<Record<ColumnId, number>> = {};
    const gold = isKarat(id);
    const on = gold ? colors.length > 0 && catalog.karats.includes(id) : catalog.metals.includes(id as MetalId);
    if (!on) continue;
    const solid = gold ? Math.round((pricing.metalPerTooth[colors[0]] ?? 0) * (pricing.karatMultiplier[id] ?? 1)) : pricing.metalPerTooth[id as MetalId];
    if (plain && solid) cells.solid = solid;
    for (const stone of catalog.types.includes('iced') ? catalog.stones : []) {
      const value = pricing.icedPerTooth?.[stone]?.[id];
      if (value) cells[stone] = value;
    }
    if (Object.keys(cells).length) table.cells[id] = cells;
  }
  if (colors.length) table.colors = colors;
  if (catalog.fangs) table.extras.fangs = pricing.extras.fangs;
  for (const id of FINISHES) if (catalog.styles.includes(id)) table.extras[id] = pricing.stylePerTooth[id] ?? 0;
  for (const id of SHAPES) if (catalog.extras?.includes(id)) table.extras[id] = pricing.extraPerTooth?.[id] ?? 0;
  let next = 1;
  for (const tier of pricing.setPrices ?? []) {
    for (const { id } of ROWS) if (tier.prices[id]) table.sets.push({ id: next++, size: tier.size, metal: id, ...(tier.type ? { iced: true } : {}), price: tier.prices[id]! });
  }
  return table;
}

const SIX_TOP = [5, 6, 7, 8, 9, 10];

/** What a customer would see for a 6 top, from the first price there is: the real price engine, not a sum of our own. */
export function sampleQuote(config: TenantConfig, table: PriceTable): { label: string; total: number } | null {
  for (const column of COLUMNS) {
    const row = ROWS.find((item) => price(table, item.id, column.id));
    if (!row) continue;
    const metal: MetalId = isKarat(row.id) ? (table.colors[0] ?? 'yellow') : (row.id as MetalId);
    const tooth = { ...DEFAULT_TOOTH, metal, karat: isKarat(row.id) ? row.id : DEFAULT_TOOTH.karat, ...(column.id === 'solid' ? {} : { type: 'iced' as const, stone: column.id }) };
    const teeth: RenderTooth[] = SIX_TOP.map((index) => ({ ...tooth, index }) as RenderTooth);
    return { label: `6 top, ${row.name}, ${column.label.toLowerCase()}`, total: priceBreakdown(applyTable(config, table).pricing, teeth, DEFAULT_SET).total };
  }
  return null;
}
