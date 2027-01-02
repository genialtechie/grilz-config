import { DEFAULT_SET, DEFAULT_TOOTH, STYLES, TOOTH_EXTRAS, type MetalId, type RenderTooth, type StoneId } from './renderSpec';
import { metalPerTooth, priceBreakdown } from './pricing';
import { COLUMNS, emptyTable, GOLD_COLORS, ROWS, tableIssues, type ColumnId, type Issue, type PriceTable, type RowId, type TableExtra } from './priceTable';
import type { TenantConfig, TenantPricing } from './tenant/schema';

// The price table on the dashboard, over a shop that already has prices. Sign-up writes
// a whole price list from the table (applyTable); here only the boxes that changed are
// written, so everything the table can't show (grades, discounts, live gold, add-ons,
// fees) keeps working exactly as the shop set it.

const STONES: StoneId[] = ['moissanite', 'lab', 'natural'];
const FINISHES = ['open-face', 'diamond-cut', 'diamond-dust'] as const satisfies readonly TableExtra[];
const SHAPES = ['heart', 'star', 'nugget'] as const satisfies readonly TableExtra[];
type Karat = Extract<RowId, `${string}k`>;
const isKarat = (row: RowId): row is Karat => row.endsWith('k');
const isColor = (metal: MetalId): metal is 'yellow' | 'white' | 'rose' => metal === 'yellow' || metal === 'white' || metal === 'rose';
const sellsRow = (config: TenantConfig, row: RowId) =>
  isKarat(row) ? config.catalog.metals.some(isColor) && config.catalog.karats.includes(row) : config.catalog.metals.includes(row as MetalId);

/** The set price the shop typed, not today's market price. */
const fixed = (pricing: TenantPricing): TenantPricing => (pricing.market ? { ...pricing, market: undefined } : pricing);
const solidPrice = (config: TenantConfig, row: RowId) =>
  isKarat(row) ? metalPerTooth(fixed(config.pricing), config.catalog.metals.find(isColor) ?? 'yellow', row) : metalPerTooth(fixed(config.pricing), row as MetalId, '10k');

/** What the table shows for a shop: its own prices, whichever way they were set. */
export function tableOf(config: TenantConfig): PriceTable {
  const { catalog, pricing } = config;
  const table = emptyTable();
  const plain = catalog.types.includes('plain');
  const stones = catalog.types.includes('iced') ? catalog.stones : [];
  for (const { id } of ROWS) {
    if (!sellsRow(config, id)) continue;
    const cells: Partial<Record<ColumnId, number>> = {};
    const solid = solidPrice(config, id);
    if (plain && solid) cells.solid = solid;
    for (const stone of stones) {
      // Without an all-in table an iced tooth is its metal plus its stones.
      const value = pricing.icedPerTooth ? pricing.icedPerTooth[stone]?.[id] : solid + (pricing.stonePerTooth[stone] ?? 0);
      if (value) cells[stone] = value;
    }
    if (Object.keys(cells).length) table.cells[id] = cells;
  }
  const colors = catalog.metals.filter(isColor);
  if (colors.length) table.colors = colors;
  if (catalog.fangs) table.extras.fangs = pricing.extras.fangs;
  for (const id of FINISHES) if (catalog.styles.includes(id)) table.extras[id] = pricing.stylePerTooth[id] ?? 0;
  for (const id of SHAPES) if (catalog.extras?.includes(id)) table.extras[id] = pricing.extraPerTooth?.[id] ?? 0;
  let next = 1;
  for (const tier of pricing.setPrices ?? []) {
    for (const { id } of ROWS) if (tier.prices[id] !== undefined) table.sets.push({ id: next++, size: tier.size, metal: id, ...(tier.type ? { iced: true } : {}), price: tier.prices[id]! });
  }
  return table;
}

/** Only what this edit got wrong. A price list that already broke one of the table's rules, and works, isn't held up by it. */
export function newIssues(before: PriceTable, after: PriceTable): Issue[] {
  const key = (table: PriceTable) => (issue: Issue) => {
    if (issue.at === 'row') return `${issue.row}:${issue.text}`;
    const set = table.sets.find((item) => item.id === issue.id);
    return `${set?.size}:${set?.metal}:${Boolean(set?.iced)}:${set?.price}:${issue.text}`;
  };
  const known = new Set(tableIssues(before).map(key(before)));
  return tableIssues(after).filter((issue) => !known.has(key(after)(issue)));
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const inOrder = <T extends string>(list: readonly T[], order: readonly string[]) => [...new Set(list)].sort((a, b) => order.indexOf(a) - order.indexOf(b));

/** The config with the boxes that differ between the two tables written into it. */
export function editTable(config: TenantConfig, before: PriceTable, after: PriceTable): TenantConfig {
  if (same(before, after)) return config;
  const next = structuredClone(config);
  const { catalog, pricing } = next;
  const cell = (table: PriceTable, row: RowId, column: ColumnId) => table.cells[row]?.[column] || undefined;
  const has = (row: RowId) => COLUMNS.some((column) => cell(after, row, column.id));
  const changed = (column: ColumnId) => ROWS.filter(({ id }) => cell(before, id, column) !== cell(after, id, column)).map(({ id }) => id);

  // ---------- Iced ----------
  const icedChanged = STONES.some((stone) => changed(stone).length);
  const solidChanged = changed('solid');
  // Typing an iced price makes it all-in, starting from what each one costs today. Until then, metal plus stones keeps working.
  if (icedChanged && !pricing.icedPerTooth) {
    pricing.icedPerTooth = {};
    for (const stone of STONES) {
      const cells = Object.fromEntries(ROWS.flatMap(({ id }) => (cell(before, id, stone) ? [[id, cell(before, id, stone)!]] : [])));
      if (Object.keys(cells).length) pricing.icedPerTooth[stone] = cells;
    }
  }
  if (icedChanged) {
    for (const stone of STONES) {
      for (const row of changed(stone)) {
        const cells = { ...pricing.icedPerTooth![stone] };
        const value = cell(after, row, stone);
        if (value) cells[row] = value;
        else delete cells[row];
        pricing.icedPerTooth![stone] = cells;
      }
    }
    const stones = STONES.filter((stone) => ROWS.some(({ id }) => cell(after, id, stone)));
    for (const stone of stones) pricing.stonePerTooth[stone] ??= 0;
    if (stones.length) catalog.stones = stones;
    else delete pricing.icedPerTooth;
    catalog.types = inOrder([...catalog.types.filter((type) => type !== 'iced'), ...(stones.length ? (['iced'] as const) : [])], ['plain', 'iced', 'photo']);
  }

  // ---------- Metals ----------
  if (icedChanged || solidChanged.length || !same(before.colors, after.colors)) {
    const karats = ROWS.map((row) => row.id).filter(isKarat).filter(has);
    const colors = karats.length ? GOLD_COLORS.map((color) => color.id).filter((color) => after.colors.includes(color)) : [];
    const others = ROWS.map((row) => row.id).filter((row) => !isKarat(row) && has(row)) as MetalId[];
    const first = catalog.metals.find(isColor);
    const typed = karats.find((karat) => cell(after, karat, 'solid'));
    // Gold is one price times each karat's share, so a karat's price moves its share and leaves the others alone.
    const base = (first && pricing.metalPerTooth[first]) || (typed ? cell(after, typed, 'solid')! : 0);
    for (const color of colors) pricing.metalPerTooth[color] ??= base;
    for (const metal of colors) if (!pricing.metalPerTooth[metal]) pricing.metalPerTooth[metal] = base;
    for (const karat of karats) {
      const price = cell(after, karat, 'solid');
      if (price && base && (solidChanged.includes(karat) || pricing.karatMultiplier[karat] === undefined)) pricing.karatMultiplier[karat] = price / base;
      else pricing.karatMultiplier[karat] ??= 1;
    }
    for (const metal of others) {
      if (solidChanged.includes(metal as RowId) || pricing.metalPerTooth[metal] === undefined) pricing.metalPerTooth[metal] = cell(after, metal as RowId, 'solid') ?? pricing.metalPerTooth[metal] ?? 0;
    }
    if (karats.length) catalog.karats = karats;
    const metals = [...colors, ...others];
    if (metals.length) catalog.metals = metals;
    // Without an all-in table, an iced price is this metal plus stones: a new metal price must not move it behind their back.
    if (solidChanged.length && !pricing.icedPerTooth && catalog.types.includes('iced')) {
      pricing.icedPerTooth = {};
      for (const stone of catalog.stones) pricing.icedPerTooth[stone] = Object.fromEntries(ROWS.flatMap(({ id }) => (cell(after, id, stone) ? [[id, cell(after, id, stone)!]] : [])));
    }
  }
  if (solidChanged.length) {
    const solid = ROWS.some(({ id }) => cell(after, id, 'solid'));
    const types = [...catalog.types.filter((type) => type !== 'plain'), ...(solid ? (['plain'] as const) : [])];
    if (types.length) catalog.types = inOrder(types, ['plain', 'iced', 'photo']);
  }

  // ---------- Extras ----------
  const extra = (id: TableExtra) => after.extras[id];
  const moved = (id: TableExtra) => before.extras[id] !== extra(id);
  if (moved('fangs')) {
    if (!catalog.fangs) pricing.fangsPer = 'fang';
    catalog.fangs = extra('fangs') !== undefined;
    if (catalog.fangs) pricing.extras.fangs = extra('fangs')!;
  }
  for (const id of FINISHES.filter(moved)) {
    catalog.styles = inOrder([...catalog.styles.filter((style) => style !== id), ...(extra(id) !== undefined ? [id] : [])], STYLES.map((style) => style.id));
    if (extra(id) !== undefined) pricing.stylePerTooth[id] = extra(id)!;
  }
  for (const id of SHAPES.filter(moved)) {
    catalog.extras = inOrder([...(catalog.extras ?? []).filter((item) => item !== id), ...(extra(id) !== undefined ? [id] : [])], TOOTH_EXTRAS.map((item) => item.id));
    if (extra(id) !== undefined) pricing.extraPerTooth = { ...pricing.extraPerTooth, [id]: extra(id)! };
  }

  // ---------- Whole sets ----------
  if (!same(before.sets, after.sets)) {
    const sets = after.sets.filter((set) => set.size && set.price);
    const tiers = new Map<string, NonNullable<TenantPricing['setPrices']>[number]>();
    for (const set of sets) {
      const key = `${set.size}:${set.iced ? 'iced' : 'solid'}`;
      const tier = tiers.get(key) ?? { size: set.size!, ...(set.iced ? { type: 'iced' as const } : {}), prices: {} };
      tier.prices[set.metal] = set.price!;
      tiers.set(key, tier);
    }
    if (tiers.size) pricing.setPrices = [...tiers.values()].sort((a, b) => a.size - b.size);
    else delete pricing.setPrices;
    // An iced set price typed here is meant to be charged.
    const iced = (table: PriceTable) => table.sets.filter((set) => set.iced).map(({ size, metal, price }) => ({ size, metal, price }));
    if (!same(iced(before), iced(after)) && iced(after).length) pricing.icedSetsOverTable = true;
  }

  pricing.source = 'custom';
  return next;
}

const SIX_TOP = [5, 6, 7, 8, 9, 10];

/** What a customer sees for a 6 top, in the first thing the shop sells. Nothing while gold follows the market: that price is worked out on the server. */
export function quoteOf(config: TenantConfig): { label: string; total: number } | null {
  if (config.pricing.market?.enabled) return null;
  const table = tableOf(config);
  for (const column of COLUMNS) {
    const row = ROWS.find((item) => table.cells[item.id]?.[column.id]);
    if (!row) continue;
    const metal = (isKarat(row.id) ? config.catalog.metals.find(isColor) ?? 'yellow' : row.id) as MetalId;
    const setting = config.catalog.settings.includes('honeycomb') ? 'honeycomb' : config.catalog.settings[0];
    const tooth = { ...DEFAULT_TOOTH, metal, karat: isKarat(row.id) ? row.id : DEFAULT_TOOTH.karat, ...(column.id === 'solid' ? {} : { type: 'iced' as const, stone: column.id, setting }) };
    return { label: `6 top, ${row.name}, ${column.label.toLowerCase()}`, total: priceBreakdown(config.pricing, SIX_TOP.map((index) => ({ ...tooth, index }) as RenderTooth), DEFAULT_SET).total };
  }
  return null;
}
