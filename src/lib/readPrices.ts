import type { PriceTable, RowId, TableExtra } from './priceTable';

// A price list read by the server (server/readPrices.ts), put into the sign-up price
// table for the jeweler to check. No imports that run: the server uses this file too.

export const PRICE_ROWS = ['10k', '14k', '18k', '22k', 'silver', 'platinum', 'dental'] as const satisfies readonly RowId[];

export type ReadPrices = {
  cells: PriceTable['cells'];
  extras: PriceTable['extras'];
  /** `sizes`: every number of teeth it could mean. */
  sets: { sizes: number[]; metal: RowId; iced?: boolean; price: number; quote: string; check: boolean }[];
  colors: PriceTable['colors'];
  /** Boxes to look at again: "14k:moissanite", "extra:fangs". */
  check: string[];
  /** Prices on their list this table has no box for, in their words. */
  leftOut: string[];
};

/** What's still to look at after a read. Empty once they've typed, tapped or answered. */
export type Review = { check: string[]; sets: Record<number, { quote: string; sizes: number[] }>; leftOut: string[] };
export const noReview = (): Review => ({ check: [], sets: {}, leftOut: [] });

/** Puts what was read into the table. A price we read replaces the one in its box; everything else they typed stays. */
export function addRead(table: PriceTable, read: ReadPrices, before: Review = noReview()): { table: PriceTable; review: Review } {
  const cells = { ...table.cells };
  const fresh = new Set<string>();
  for (const [row, columns] of Object.entries(read.cells) as [RowId, NonNullable<PriceTable['cells'][RowId]>][]) {
    cells[row] = { ...cells[row], ...columns };
    for (const column of Object.keys(columns)) fresh.add(`${row}:${column}`);
  }
  for (const id of Object.keys(read.extras) as TableExtra[]) fresh.add(`extra:${id}`);

  let sets = [...table.sets];
  let next = Math.max(0, ...sets.map((set) => set.id)) + 1;
  const asks: Review['sets'] = { ...before.sets };
  for (const set of read.sets) {
    const size = set.sizes.length === 1 ? set.sizes[0] : null;
    sets = sets.filter((old) => !(old.metal === set.metal && Boolean(old.iced) === Boolean(set.iced) && (size ? old.size === size : old.size === null && old.price === set.price)));
    sets.push({ id: next, size, metal: set.metal, ...(set.iced ? { iced: true } : {}), price: set.price });
    if (!size || set.check) asks[next] = { quote: set.quote, sizes: set.sizes };
    next += 1;
  }
  const kept = new Set(sets.map((set) => set.id));
  return {
    table: { cells, extras: { ...table.extras, ...read.extras }, sets, colors: read.colors.length ? read.colors : table.colors },
    review: {
      check: [...new Set([...before.check.filter((key) => !fresh.has(key)), ...read.check])],
      sets: Object.fromEntries(Object.entries(asks).filter(([id]) => kept.has(Number(id)))),
      leftOut: [...new Set([...before.leftOut, ...read.leftOut])],
    },
  };
}

export const reviewCount = (review: Review) => review.check.length + Object.keys(review.sets).length;
