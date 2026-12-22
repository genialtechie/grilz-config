import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { DEFAULT_SET, type ExtraId, type MetalId, type ToothDesign } from '../../lib/renderSpec';
import { JEWELERS } from '../../lib/sitePages';
import { OWN_SITE_PRICING } from '../../lib/tenant/vvslab';
import { trackAnalyticsEvent } from '../../lib/analytics';

// The demo at the top of /jewelers: a jeweler taps a style like a customer would, then changes what they charge and
// watches the customer's price follow. The piece is the builder's own 3D. The sum is the plain one a jeweler does in
// their head (teeth × their price), so it reads at a glance; the real builder adds fittings, fangs and the rest.

const HeroPiece = lazy(() => import('./HeroPiece'));

const run = (count: number, from: number) => Array.from({ length: count }, (_, i) => from + i);
const SETS = [
  { id: 'top6', label: '6 top', teeth: run(6, 5) },
  { id: 'bottom8', label: '8 bottom', teeth: run(8, 20) },
  { id: 'six6', label: '6 × 6', teeth: [...run(6, 5), ...run(6, 21)] },
] as const;
const METALS: { id: MetalId; label: string; dot: string }[] = [
  { id: 'yellow', label: 'Yellow gold', dot: '#e2b13c' },
  { id: 'white', label: 'White gold', dot: '#d9d9d6' },
  { id: 'rose', label: 'Rose gold', dot: '#dc9a84' },
];

const gold = OWN_SITE_PRICING.metalPerTooth.yellow!;
const iced = OWN_SITE_PRICING.icedPerTooth!.moissanite!['10k']!;
type Style = { id: string; label: string; design: Partial<ToothDesign> & { extras?: ExtraId[] }; price: number };
const STYLES: Style[] = [
  { id: 'solid', label: 'Solid', design: { type: 'plain', style: 'solid' }, price: gold },
  { id: 'open', label: 'Open face', design: { type: 'plain', style: 'open-face' }, price: gold + OWN_SITE_PRICING.stylePerTooth['open-face']! },
  { id: 'heart', label: 'Hearts', design: { type: 'plain', style: 'solid', extras: ['heart'] }, price: gold + OWN_SITE_PRICING.extraPerTooth!.heart! },
  { id: 'iced', label: 'Iced out', design: { type: 'iced', style: 'solid' }, price: iced },
  { id: 'ruby', label: 'Rubies', design: { type: 'iced', style: 'solid', gem: 'ruby', gemLayout: 'full' }, price: iced + OWN_SITE_PRICING.gemPerTooth!.ruby!.full },
];
const STEP = 10;
const money = (value: number) => `$${value.toLocaleString('en-US')}`;

export function Demo() {
  const [set, setSet] = useState<(typeof SETS)[number]>(SETS[0]);
  const [style, setStyle] = useState(STYLES[3]);
  const [metal, setMetal] = useState(METALS[0]);
  /** What they typed over the example price, by style. */
  const [own, setOwn] = useState<Record<string, number>>({});
  const [on, setOn] = useState(false);
  const [ready, setReady] = useState(false);
  const price = own[style.id] ?? style.price;

  // The 3D loads once the words have painted.
  useEffect(() => {
    const idle = window.requestIdleCallback ?? ((fn: () => void) => window.setTimeout(fn, 200));
    const cancel = window.cancelIdleCallback ?? window.clearTimeout;
    const id = idle(() => setOn(true), { timeout: 1200 });
    return () => cancel(id);
  }, []);

  const design = useMemo(() => {
    const base: ToothDesign = { metal: metal.id, karat: '10k', type: 'plain', style: 'solid', setting: 'honeycomb', stone: 'moissanite', ...style.design };
    return { teeth: [...set.teeth], base, overrides: {}, set: DEFAULT_SET };
  }, [metal, set, style]);
  const onReady = useCallback(() => setReady(true), []);
  const used = (control: string) => trackAnalyticsEvent('jewelers_demo_used', { control });
  const charge = (value: number) => {
    setOwn((before) => ({ ...before, [style.id]: Math.max(0, Math.min(9990, value)) }));
    used('price');
  };

  return (
    <div className="vl-demo" role="group" aria-label={JEWELERS.demo.title}>
      <div className={ready ? 'vl-demo-3d vl-demo-3d--on' : 'vl-demo-3d'} aria-hidden="true">
        {on && (
          <Suspense fallback={null}>
            <HeroPiece design={design} onReady={onReady} inBox />
          </Suspense>
        )}
      </div>
      <div className="vl-demo-in">
        <div className="vl-chips" role="group" aria-label="Style">
          {STYLES.map((item) => (
            <button key={item.id} type="button" aria-pressed={item.id === style.id} onClick={() => (setStyle(item), used('style'))}>
              {item.label}
            </button>
          ))}
        </div>
        <div className="vl-demo-row">
          <div className="vl-chips" role="group" aria-label="Teeth">
            {SETS.map((item) => (
              <button key={item.id} type="button" aria-pressed={item.id === set.id} onClick={() => (setSet(item), used('teeth'))}>
                {item.label}
              </button>
            ))}
          </div>
          <div className="vl-dots" role="group" aria-label="Metal">
            {METALS.map((item) => (
              <button key={item.id} type="button" aria-label={item.label} aria-pressed={item.id === metal.id} onClick={() => (setMetal(item), used('metal'))}>
                <i style={{ background: item.dot }} />
              </button>
            ))}
          </div>
        </div>
        <div className="vl-sum">
          <div className="vl-yours">
            <span id="vl-yours">{JEWELERS.demo.yours}</span>
            <div className="vl-step" role="group" aria-labelledby="vl-yours">
              <button type="button" aria-label={`Charge ${money(STEP)} less a tooth`} onClick={() => charge(price - STEP)}>
                −
              </button>
              <b>
                {money(price)}
                <small>/ tooth</small>
              </b>
              <button type="button" aria-label={`Charge ${money(STEP)} more a tooth`} onClick={() => charge(price + STEP)}>
                +
              </button>
            </div>
          </div>
          <div className="vl-theirs">
            <span>{JEWELERS.demo.price}</span>
            <b aria-live="polite">{money(price * set.teeth.length)}</b>
          </div>
        </div>
        <p className="vl-demo-note">{JEWELERS.demo.note}</p>
      </div>
    </div>
  );
}
