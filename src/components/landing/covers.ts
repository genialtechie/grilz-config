/** The plan's price, a month. */
const MONTH = 149;

/** "One set covers 2 months", from what they make on a set. */
export function covers(profit: number): string {
  if (profit <= 0) return 'Put in what you make on a set.';
  const months = Math.floor(profit / MONTH);
  if (months >= 1) return `One set covers ${months} ${months === 1 ? 'month' : 'months'}.`;
  return `You’d need ${Math.ceil(MONTH / profit)} sets a month to cover it.`;
}
