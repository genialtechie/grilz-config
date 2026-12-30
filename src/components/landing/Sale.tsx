import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { trackAnalyticsEvent } from '../../lib/analytics';
import { FLASH_SALE as SALE, saleLeft, type SaleOn } from '../../lib/flashSale';
import { useFlashSale } from '../../lib/useFlashSale';
import { CopyCode } from '../SaleHint';
import './sale.css';

// The flash sale on the price cards: the card is a present. A satin ribbon wraps
// it, the bow unties, and the sale price is what was inside. The knot is an iced
// tooth; it hops to the corner and ties itself back into a bow, where it stays.
// Each part of the bow is a render (public/assets/vvs/sale), so it can really untie.

const ART = '/assets/vvs/sale';
const PARTS = ['tail-l', 'tail-r', 'loop-l', 'loop-r', 'knot'] as const;

/** plain: the regular price, before the sale is known or once it's over. */
type Stage = 'plain' | 'wrapped' | 'open';

const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const loadArt = () =>
  Promise.all(
    [...PARTS, 'ribbon', 'tooth'].map((part) => {
      const image = new Image();
      image.src = `${ART}/${part}.webp`;
      return image.decode().catch(() => undefined);
    }),
  );

function Bow({ at }: { at: CSSProperties }) {
  return (
    <div className="sale-bow" style={at}>
      <div className="sale-bow-lift">
        <div className="sale-bow-in">
          {PARTS.map((part) => (
            <img key={part} className={`sale-${part}`} src={`${ART}/${part}.webp`} alt="" width={560} height={547} draggable={false} />
          ))}
          <i className="sale-glint" />
          <i className="sale-glint" />
          <i className="sale-glint" />
        </div>
      </div>
    </div>
  );
}

/**
 * A price card that turns into the sale when there is one. `regular` is the price
 * as it always was; `children` is the rest of the card.
 */
export function GiftCard({
  as: Tag = 'div',
  className,
  placement,
  regular,
  children,
  labelledBy,
  onOpen,
}: {
  as?: 'div' | 'section';
  className: string;
  placement: string;
  regular: ReactNode;
  children: (price: ReactNode, sale: SaleOn | null) => ReactNode;
  labelledBy?: string;
  onOpen?: () => void;
}) {
  const sale = useFlashSale();
  const card = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Stage>('plain');
  const [from, setFrom] = useState<CSSProperties>({});
  const opened = useRef(onOpen);
  opened.current = onOpen;

  const wrap = useCallback(() => {
    const box = card.current;
    if (!box) return;
    // Where the ribbons cross; sale.css has the corner the bow ends up in.
    const { width, height } = box.getBoundingClientRect();
    setFrom({ '--w': `${width}px`, '--cx': `${Math.round(width / 2)}px`, '--cy': `${Math.round(Math.min(height * 0.44, 210))}px` } as CSSProperties);
    setStage('wrapped');
  }, []);

  useEffect(() => {
    if (!sale) {
      setStage('plain');
      return;
    }
    const box = card.current;
    if (!box) return;
    let gone = false;
    let timer = 0;
    const open = () => {
      if (gone) return;
      setStage('open');
      opened.current?.();
    };
    if (still() || !('IntersectionObserver' in window)) {
      open();
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        io.disconnect();
        trackAnalyticsEvent('sale_seen', { placement });
        void loadArt().then(() => {
          if (gone) return;
          wrap();
          // The price changes as the ribbon slides off it.
          timer = window.setTimeout(open, 1750);
        });
      },
      { threshold: 0.35 },
    );
    io.observe(box);
    return () => {
      gone = true;
      io.disconnect();
      window.clearTimeout(timer);
    };
  }, [sale, placement, wrap]);

  const left = sale && saleLeft(sale);
  const price =
    stage === 'open' && sale ? (
      <div className="sale-price">
        <p className="sale-tag">
          Flash sale{left && <b>{left}</b>}
        </p>
        <p className="vl-pbig">
          <span className="vl-sr">
            ${SALE.price} a month for your first {SALE.months} months, instead of ${SALE.regular}
          </span>
          <span className="sale-now" aria-hidden="true">
            ${SALE.price}
          </span>
          <s className="sale-was" aria-hidden="true">
            ${SALE.regular}
          </s>
          <span className="sale-per" aria-hidden="true">
            {' '}
            a month
          </span>
        </p>
        <p className="sale-line">Your first {SALE.months} months for the price of 1.</p>
        <p className="sale-save">
          <img src={`${ART}/tooth.webp`} alt="" width={88} height={96} />
          <span>
            You save <b>${(SALE.regular - SALE.price) * SALE.months}</b>
          </span>
        </p>
      </div>
    ) : (
      regular
    );

  return (
    <Tag ref={card} className={`${className} sale-card`} data-stage={stage} aria-labelledby={labelledBy}>
      {children(price, stage === 'open' ? sale : null)}
      {stage !== 'plain' && (
        <div className="sale-art" aria-hidden="true">
          <div className="sale-wrap" style={from}>
            <i className="sale-r sale-r--l" />
            <i className="sale-r sale-r--r" />
            <i className="sale-r sale-r--t" />
            <i className="sale-r sale-r--b" />
          </div>
          <Bow at={from} />
        </div>
      )}
    </Tag>
  );
}

/** How to get it, under the button. */
export function SaleHow({ placement }: { placement: string }) {
  return (
    <p className="sale-how">
      Your 14 free days come first. Use <CopyCode onCopy={() => trackAnalyticsEvent('sale_code_copied', { placement })} /> when you add your card, by {SALE.endsWords}. Regular price is ${SALE.regular} a month.
    </p>
  );
}

/** Small print that names the regular price, which steps aside while the sale is on. */
export function PriceLine({ regular, sale }: { regular: string; sale: string }) {
  return <p className="vl-fine">{useFlashSale() ? sale : regular}</p>;
}

/** One line with the bow, where a page mentions the price in passing. Nothing without a sale. */
export function SaleNote({ placement }: { placement: string }) {
  const sale = useFlashSale();
  if (!sale) return null;
  return (
    <Link className="sale-note" to="/pricing" onClick={() => trackAnalyticsEvent('sale_note_clicked', { placement })}>
      <img src={`${ART}/bow.webp`} alt="" width={80} height={78} />
      <span>
        <b>Shop flash sale:</b> ${SALE.price}/mo for {SALE.months} months
      </span>
    </Link>
  );
}
