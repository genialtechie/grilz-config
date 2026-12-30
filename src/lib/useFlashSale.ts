import { useEffect, useState } from 'react';
import type { SaleOn, SaleStatus } from './flashSale';

let asked: Promise<SaleOn | null> | undefined;
const ask = () =>
  (asked ??= fetch('/api/sale')
    .then((response) => (response.ok ? (response.json() as Promise<SaleStatus>) : null))
    .then((sale) => (sale?.on ? sale : null))
    .catch(() => null));

/** The sale while it's on; null before the answer is in, once it's over, or when there's no answer. */
export function useFlashSale(): SaleOn | null {
  const [sale, setSale] = useState<SaleOn | null>(null);
  useEffect(() => {
    let gone = false;
    let timer = 0;
    void ask().then((answer) => {
      const rest = answer ? Date.parse(answer.ends) - Date.now() : 0;
      if (gone || !answer || rest <= 0) return;
      setSale(answer);
      // A tab left open past the end stops offering it (timers can't wait longer than 24.8 days).
      if (rest < 2 ** 31) timer = window.setTimeout(() => setSale(null), rest);
    });
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
  }, []);
  return sale;
}
