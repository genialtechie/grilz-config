// The flash sale (Dec 28 2026 to Jan 10 2027, 5 shops): $49 a month for the
// first 3 months, then the regular $149. The discount itself is the FLASH49
// code in Stripe ($100 off for 3 months). These words have to match it.
// The pages show it only while /api/sale says the code still works
// (server/flashSale.ts), so it takes itself down. Remove this file and what
// imports it once the sale is over.

export const FLASH_SALE = {
  code: 'FLASH49',
  price: 49,
  regular: 149,
  months: 3,
  ends: '2027-01-10T21:00:00-05:00',
  endsWords: 'Sunday, January 10 at 9pm Eastern',
} as const;

export type SaleOn = { on: true; left: number | null; of: number | null; ends: string };
export type SaleStatus = { on: false } | SaleOn;

/** "4 of 5 left" */
export const saleLeft = (sale: SaleOn) => (sale.left === null ? null : sale.of ? `${sale.left} of ${sale.of} left` : `${sale.left} left`);
