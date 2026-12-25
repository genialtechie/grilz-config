import type { TenantPricing } from '../lib/tenant/schema';

type Tiers = NonNullable<TenantPricing['setPrices']>;

/** The table with one column's size as typed, kept between 2 and 32 teeth. Null when nothing should change: no number, the same size, or a size another column has. */
export const commitSetSize = (table: Tiers, index: number, text: string): Tiers | null => {
  const typed = Math.round(Number(text));
  if (!text.trim() || !Number.isFinite(typed)) return null;
  const size = Math.max(2, Math.min(32, typed));
  if (table.some((tier) => tier.size === size)) return null;
  return table.map((tier, at) => (at === index ? { ...tier, size } : tier));
};
