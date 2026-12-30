import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { FLASH_SALE as SALE } from '../lib/flashSale';
import { useFlashSale } from '../lib/useFlashSale';
import './saleHint.css';

/** The sale's code as a button that copies it. */
export function CopyCode({ onCopy }: { onCopy?: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    onCopy?.();
    try {
      await navigator.clipboard.writeText(SALE.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // The clipboard can be blocked; the code can be read off the button.
    }
  };
  return (
    <button className="sale-code" type="button" onClick={() => void copy()} aria-label={copied ? `${SALE.code} copied` : `Copy the code ${SALE.code}`}>
      {SALE.code}
      {copied ? <Check size={14} strokeWidth={2.6} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
    </button>
  );
}

/** The code, where a shop signs up or is about to pay. Nothing without a sale. */
export function SaleHint() {
  const sale = useFlashSale();
  if (!sale) return null;
  return (
    <div className="sale-hint">
      <img src="/assets/vvs/sale/bow.webp" alt="" width={80} height={78} />
      <p>
        <b>Flash sale:</b> put in <CopyCode /> when you add your card. It’s ${SALE.price} a month for your first {SALE.months} months. Ends {SALE.endsWords}.
      </p>
    </div>
  );
}
