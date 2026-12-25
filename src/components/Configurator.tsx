import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { trackAnalyticsEvent } from '../lib/analytics';
import type { RootState } from '@react-three/fiber';
import { Link } from 'react-router-dom';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CreditCard,
  ImagePlus,
  Link2,
  Minus,
  MousePointer2,
  Move3d,
  Package,
  Plus,
  RotateCcw,
  ScanLine,
  Store,
  X,
} from 'lucide-react';
import Scene from './three/Scene';
import { ViewerBoundary } from './three/ViewerBoundary';
import { LeadCapture, RenderOverlay, type Lead, type LeadExtras } from './AiRender';
import { submitLead, type LeadReceipt } from '../lib/leads';
import { OptionCard } from './builder/OptionCard';
import { PromoField } from './builder/PromoField';
import type { Promo } from '../lib/promo';
import { capturePreview, captureToothMask } from '../lib/capturePreview';
import { capturePhotoStill, type PhotoStill } from '../lib/photoStage';
import { downscaleImage } from '../lib/downscaleImage';
import { useAiRender } from '../lib/hooks/useAiRender';
import { baseToothState, useGrillzCustomization } from '../lib/hooks/useGrillzCustomization';
import { toothCustomization } from '../lib/toothCustomization';
import { InscriptionEditor } from './builder/InscriptionEditor';
import { draftRow, inscriptionsFrom, newDraft, pickTooth, placeDrafts, unplaceDrafts, type InscriptionDraft } from '../lib/inscriptionDrafts';
import { designLink, hasDesignHash, openingDesign, sameDesign, saveDesign, setWithoutInscriptions, startingDesign, startingPoster, type DesignSnapshot } from '../lib/savedDesign';
import { randomizeDesign } from '../lib/randomize';
import {
  DIAMOND_GRADES,
  ICED_FINISHES,
  OPALS,
  PVD_COLORS,
  TOOTH_EXTRAS,
  VISION_MAX,
  gradePairsWithStone,
  gradesForStone,
  isGold,
  planMasks,
  groupTeeth,
  rivalsOf,
  sortExtras,
  summarizeDesign,
  type ExtraId,
  type RenderSpec,
  type SetOptions,
  type ToothDesign,
} from '../lib/renderSpec';
import { CUTS, FANG_OPTIONS, FANG_TEETH, GRILLZ_TYPES, label, METALS, opalOf, SETTINGS, STONES, STYLES } from '../lib/renderSpec';
import { depositFor, displayTotal, extraPrice, gradePrice, nearestOffered, offered, priceBreakdown, volumeHints } from '../lib/pricing';
import { fontPairClass, themeStyle } from '../lib/tenant/theme';
import { monogram } from '../lib/tenant/monogram';
import { useTenant } from '../lib/tenant/useTenant';
import { fittingsFor, pickFitting } from './creator/after/afterLogic';
import type { CloseUp, ToothCustomization, ViewRequest } from '../lib/types';
import { lookImage, shopLooks } from '../lib/startingLooks';

// Five steps, one question each (MAG-95): which teeth, what metal, what look,
// anything personal, then review and send. Order details (how the shop gets
// the fit, add-ons) live with the price at the end, not among design choices.
type StepId = 'teeth' | 'metal' | 'look' | 'vision' | 'photo';

const STEP_LABELS: Record<StepId, string> = {
  teeth: 'Teeth',
  metal: 'Metal',
  look: 'Look',
  vision: 'Make it yours',
  photo: 'Review & send',
};

/** For the smallest phones, so all five steps fit in one row. */
const STEP_SHORT: Record<StepId, string> = { teeth: 'Teeth', metal: 'Metal', look: 'Look', vision: 'Yours', photo: 'Review' };

const STEP_INTROS: Record<StepId, { title: string; text: string }> = {
  teeth: { title: 'Choose your teeth', text: 'Pick a set, or tap teeth on the model.' },
  metal: { title: 'Pick your metal', text: 'Colour and karat. The price updates as you go.' },
  look: { title: 'Choose the look', text: 'Plain or iced, the finish, then fangs and cut.' },
  vision: { title: 'Make it yours', text: 'Add a name or initials, or describe your idea.' },
  photo: { title: 'Review & send', text: 'Check your design and price, then send it for a studio photo.' },
};

const POPULAR = [
  { id: '6x6', label: '6 × 6', top: 6, bottom: 6 },
  { id: '8x8', label: '8 × 8', top: 8, bottom: 8 },
  { id: 'top6', label: '6 top', top: 6, bottom: 0 },
  { id: 'top8', label: '8 top', top: 8, bottom: 0 },
  { id: 'two', label: '2 piece', top: 2, bottom: 0 },
  { id: 'single', label: 'Single', top: 1, bottom: 0 },
  { id: '10x10', label: '10 × 10', top: 10, bottom: 10 },
  { id: 'full', label: 'Full set', top: 16, bottom: 16 },
] as const;

const MOLD_ICONS = { kit: Package, own: ScanLine, store: Store } as const;

const currencyFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});

// Discounts read "−$300": a true minus sign, not a hyphen.
const formatPrice = (value: number) => currencyFormatter.format(value).replace(/^-/, '\u2212');

function ShopBrand({ brand }: { brand: ReturnType<typeof useTenant>['config']['brand'] }) {
  return (
    <div className="brand-lockup shop-brand">
      {brand.logo ? (
        <img className="shop-brand__logo" src={brand.logo} alt={brand.name} fetchPriority="high" decoding="async" />
      ) : (
        <>
          {/* No logo yet: a monogram from the name (MAG-91). */}
          <span className="shop-brand__monogram" aria-hidden="true">{monogram(brand.name)}</span>
          <span className="shop-brand__wordmark">{brand.name}</span>
        </>
      )}
      {brand.instagram && (
        <a className="shop-brand__ig" href={`https://instagram.com/${brand.instagram}`} target="_blank" rel="noreferrer">
          @{brand.instagram}
        </a>
      )}
    </div>
  );
}

type LookGroupId = 'type' | 'stones' | 'grade' | 'setting' | 'finish' | 'extras' | 'fangs' | 'cut';

/**
 * One group of the Look step (MAG-148). On phones it is a row that names the
 * current choice and opens on a tap, one at a time, so every group is in reach
 * without scrolling past the others. On wider screens every group stays open.
 */
function LookGroup({
  id,
  title,
  summary,
  collapsible,
  open,
  onToggle,
  revealed,
  children,
}: {
  id: LookGroupId;
  title: string;
  summary: string;
  collapsible: boolean;
  open: boolean;
  onToggle: (id: LookGroupId) => void;
  revealed?: boolean;
  children: ReactNode;
}) {
  if (!collapsible) {
    return (
      <fieldset className={revealed ? 'control-group control-group--revealed' : 'control-group'}>
        <legend>{title}</legend>
        {children}
      </fieldset>
    );
  }
  return (
    <section className={open ? 'look-group look-group--open' : 'look-group'}>
      <h2 className="look-group__heading">
        <button type="button" aria-expanded={open} aria-controls={`look-group-${id}`} onClick={() => onToggle(id)}>
          <span className="look-group__title">{title}</span>
          <span className="look-group__value">{summary}</span>
          <ChevronDown size={16} aria-hidden="true" />
        </button>
      </h2>
      <div id={`look-group-${id}`} className="look-group__body" role="group" aria-label={title} hidden={!open}>
        {children}
      </div>
    </section>
  );
}

/** Does a media query match, kept up to date. */
function useMedia(query: string) {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && Boolean(window.matchMedia?.(query).matches));
  useEffect(() => {
    const list = window.matchMedia?.(query);
    if (!list) return;
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener('change', update);
    return () => list.removeEventListener('change', update);
  }, [query]);
  return matches;
}

/** On a shop's own domain the server marks the page (see App.tsx); the builder is then at "/". */
const onCustomDomain = () => typeof document !== 'undefined' && Boolean(document.querySelector('meta[name="vvs-shop"]'));

/** Everything "Start over" clears, for its Undo. */
type ResetSnapshot = { design: DesignSnapshot; inspiration: string | null; step: StepId };

function Configurator() {
  const tenant = useTenant();
  const { catalog, hints } = tenant;
  // MAG-211: VVS Lab's own site has no store yet, so no in-store fitting
  // there — the same guard the new builder's after flow uses. Jeweler shops
  // are untouched: ownSite is false for every slug but vvslab, and
  // fittingsFor is the identity then. (The vvslab config also leaves 'store'
  // out of its molds; this holds the rule even if the config is ever edited
  // to include it, and keeps a saved 'store' design off the spec.)
  const ownSite = tenant.slug === 'vvslab';
  const molds = useMemo(() => fittingsFor(catalog.molds.map((mold) => mold.id), ownSite), [catalog.molds, ownSite]);
  const hasCapturedOpen = useRef(false);
  const openedAt = useRef(Date.now());
  // A design from a shared link, or the one this customer left on this device (MAG-148).
  const [start] = useState(() => startingDesign(tenant));
  const [step, setStep] = useState<StepId>('teeth');
  const [panelOpen, setPanelOpen] = useState(true);
  const [base, setBase] = useState<ToothDesign>(start?.snapshot.base ?? tenant.defaultTooth);
  const [overrides, setOverrides] = useState<Record<number, ToothDesign>>(start?.snapshot.overrides ?? {});
  const [pickMode, setPickMode] = useState(false);
  const [pickedTeeth, setPickedTeeth] = useState<number[]>([]);
  // Once a customer has styled a tooth on its own, the tip on the model moves on.
  const [triedPicking, setTriedPicking] = useState(false);
  const coarsePointer = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  const [setOptions, setSetOptions] = useState<SetOptions>(() => (start ? { ...start.snapshot.set, inscriptions: [] } : tenant.defaultSet));
  const [inscriptionDrafts, setInscriptionDrafts] = useState<InscriptionDraft[]>(() =>
    start?.snapshot.drafts.length ? start.snapshot.drafts : [newDraft(catalog.inscriptionStyles[0]?.id)],
  );
  /** Which inscription is choosing its teeth on the model, if any. */
  const [inscriptionPicking, setInscriptionPicking] = useState<number | null>(null);
  const [inspiration, setInspiration] = useState<string | null>(null);
  const [inspirationError, setInspirationError] = useState<string | null>(null);
  const [depositReached, setDepositReached] = useState(false);
  const [promo, setPromo] = useState<Promo | null>(null);
  const threeState = useRef<RootState | null>(null);
  // A still of the design the builder opens on, up until the 3D model is drawn.
  const [poster] = useState(() => startingPoster(start?.snapshot ?? null, openingDesign(tenant)));
  // After "Start over": what it cleared, for a few seconds' Undo.
  const [undoReset, setUndoReset] = useState<ResetSnapshot | null>(null);
  // The camera: in close on the teeth an option changes, and the fixed views (MAG-148).
  const [closeUp, setCloseUp] = useState<CloseUp | null>(null);
  const [view, setView] = useState<ViewRequest | null>(null);
  // Look on phones: one group open at a time, Type first (MAG-148).
  const compactLook = useMedia('(max-width: 860px)');
  const [lookOpen, setLookOpen] = useState<LookGroupId | null>('type');
  // One-tap starting designs the shop sells all of (MAG-148).
  const looks = useMemo(() => shopLooks(tenant), [tenant]);
  const [linkState, setLinkState] = useState<{ status: 'copied' | 'manual'; link: string } | null>(null);
  const panelScroll = useRef<HTMLDivElement | null>(null);
  // Phones show the options in a short bottom sheet: say when more sits below.
  const [moreBelow, setMoreBelow] = useState(false);
  const stepPills = useRef<HTMLElement | null>(null);
  const [pillEdges, setPillEdges] = useState({ start: false, end: false });
  const [scrolledStep, setScrolledStep] = useState<string | null>(null);
  const render = useAiRender(tenant.slug);
  const [lead, setLead] = useState<Lead | null>(null);
  const [receipt, setReceipt] = useState<LeadReceipt | null>(null);
  /** The design as it was sent, with its receipt. */
  const sent = useRef<{ spec: string; receipt: LeadReceipt | null } | null>(null);
  const [depositError, setDepositError] = useState('');
  const [depositBusy, setDepositBusy] = useState(false);
  const [showPhoto, setShowPhoto] = useState(false);
  // "Roll it" (MAG-213): null until the customer types, then their budget in
  // whole dollars; the roll message holds the nothing-fits note when no set fits.
  const [budgetInput, setBudgetInput] = useState<string | null>(null);
  const [rollMessage, setRollMessage] = useState<string | null>(null);
  const {
    selectedTeeth,
    toggleToothSelection,
    setRowCount,
    clearAllTeeth,
    resetAll,
    setSelectedTeeth,
  } = useGrillzCustomization(start?.snapshot.teeth);

  const selectedSet = useMemo(() => new Set(selectedTeeth), [selectedTeeth]);
  const upperCount = selectedTeeth.filter((index) => index < 16).length;
  const lowerCount = selectedTeeth.length - upperCount;
  const designFor = (index: number) => overrides[index] ?? base;

  const teethDesigns = useMemo(
    () => selectedTeeth.map((index) => ({ index, ...(overrides[index] ?? base) })),
    [selectedTeeth, overrides, base],
  );
  const anyIced = teethDesigns.some((tooth) => tooth.type === 'iced');
  const isMixed = new Set(teethDesigns.map((tooth) => JSON.stringify({ ...tooth, index: 0 }))).size > 1;

  // When picking teeth, the cards reflect the first picked tooth; otherwise the shared design.
  const activePicked = pickedTeeth.filter((index) => selectedSet.has(index));
  const shown: ToothDesign = pickMode && activePicked.length ? designFor(activePicked[0]) : base;
  const pickingNothing = pickMode && activePicked.length === 0;

  const hasVisionStep = catalog.vision || catalog.inscriptionStyles.length > 0;
  const steps: StepId[] = ['teeth', 'metal', 'look', ...(hasVisionStep ? (['vision'] as const) : []), 'photo'];
  const stepIndex = Math.max(0, steps.indexOf(step));
  const nextStep = steps.at(stepIndex + 1);

  useEffect(() => {
    const el = panelScroll.current;
    if (!el) return;
    const update = () => setMoreBelow(el.scrollHeight - el.scrollTop - el.clientHeight > 24);
    update();
    el.addEventListener('scroll', update, { passive: true });
    // The step's content changes height as options open (e.g. stones), and the panel with the window.
    const observer = new ResizeObserver(update);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => {
      el.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, [step, panelOpen]);

  // The step pills scroll sideways (six don't fit the panel): bring the current
  // one to the middle, and fade whichever edge has more pills behind it.
  useEffect(() => {
    const row = stepPills.current;
    const active = row?.querySelector<HTMLElement>('[aria-current="step"]');
    if (!row) return;
    // Scroll the row itself, never the page (or the website around an embed).
    if (active) {
      const offset = active.getBoundingClientRect().left - row.getBoundingClientRect().left;
      row.scrollTo({ left: row.scrollLeft + offset - (row.clientWidth - active.offsetWidth) / 2, behavior: 'smooth' });
    }
    const update = () => setPillEdges({ start: row.scrollLeft > 4, end: row.scrollWidth - row.scrollLeft - row.clientWidth > 4 });
    update();
    row.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(row);
    return () => {
      row.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, [step, panelOpen]);
  const prevStep = stepIndex > 0 ? steps.at(stepIndex - 1) : undefined;

  // An inscription only counts once it has text and sits on teeth in the set. Typed text
  // sits on the front teeth until the customer picks teeth for it (MAG-148).
  const placedDrafts = placeDrafts(inscriptionDrafts, selectedSet);
  const inscriptions = inscriptionsFrom(placedDrafts, selectedSet);
  const inscriptionsKey = JSON.stringify(inscriptions);
  // Fangs are built on the upper canines: without one in the set there's nothing to put a fang on.
  const canHaveFangs = selectedTeeth.some((index) => FANG_TEETH.includes(index));
  const fangsOn = setOptions.fangs && canHaveFangs;
  const effectiveSet: SetOptions = { ...setOptions, fangs: fangsOn, inscriptions };
  const pricing = priceBreakdown(tenant.config.pricing, teethDesigns, effectiveSet, tenant.config.catalog.addOns, promo);
  // Live volume-discount hint (MAG-216): the next set-price tier within
  // reach, recomputed from the same table as the total above.
  const volumeHintList = volumeHints(tenant.config.pricing, teethDesigns);
  const deposit = depositFor(tenant.config.deposit, pricing.total, tenant.config.pricing.display);
  const brand = tenant.config.brand;
  const priceHidden = tenant.config.pricing.display === 'hidden';
  /** A shop with no photo allowance never gets one: don't offer it. */
  const takesPhotos = tenant.config.ai.monthlyGenerations > 0;
  const totalText = (value: number) => displayTotal(tenant.config.pricing, value, formatPrice).text;
  const totalCost = pricing.total;
  // "Roll it" prefill: $200 above the floored $100 of the current total, so
  // the roll always has at least $100 of headroom ($101-$200) to improve on
  // what the customer already has (a prefill equal to the total, or $1
  // above it, could only keep or downgrade). A shop that hides its prices
  // starts empty: the prefill would give the total away.
  const rollPrefill = priceHidden ? '' : String(Math.max(1, Math.floor(totalCost / 100) * 100 + 200));

  // What the 3D model shows: every tooth in the set wears its design from the
  // first frame (the builder opens on a finished set, and choosing teeth adds
  // and removes finished caps). Picked teeth are marked while styling them.
  const pickingInscription = step === 'vision' && inscriptionPicking !== null;
  // On Metal and Look a tap on a tooth styles it on its own (MAG-95), so taps select there too.
  const styleStep = step === 'metal' || step === 'look';
  const canMix = styleStep && selectedTeeth.length > 1;
  const isSelectionMode = step === 'teeth' || pickMode || pickingInscription || canMix;
  const highlighted = step === 'teeth'
    ? selectedTeeth
    : pickingInscription
      ? placedDrafts[inscriptionPicking!]?.teeth ?? []
      : activePicked;
  const customizations = useMemo<ToothCustomization[]>(
    () =>
      Array.from({ length: 32 }, (_, index) => {
        if (!selectedSet.has(index)) return { ...baseToothState };
        return toothCustomization(overrides[index] ?? base, { fangs: setOptions.fangs, cut: setOptions.cut }, index);
      }),
    [base, overrides, selectedSet, setOptions.fangs, setOptions.cut],
  );

  const handleToothClick = (index: number) => {
    if (step === 'teeth') {
      toggleToothSelection(index);
      return;
    }
    if (pickingInscription) {
      const which = inscriptionPicking!;
      const other = placedDrafts.find((_, i) => i !== which);
      const { draft, done } = pickTooth(inscriptionDrafts[which], index, selectedSet, other ? draftRow(other) : null);
      setInscriptionDrafts((previous) => previous.map((item, i) => (i === which ? draft : item)));
      if (done) setInscriptionPicking(null);
      return;
    }
    if (!canMix || !selectedSet.has(index)) return;
    if (!pickMode) {
      setPickMode(true);
      setPickedTeeth([index]);
      setTriedPicking(true);
      return;
    }
    setPickedTeeth((previous) =>
      previous.includes(index) ? previous.filter((item) => item !== index) : [...previous, index],
    );
  };

  // Iced from a shop's all-in price table (MAG-97): combinations it doesn't offer are hidden,
  // and a change that would land on one moves the stone, then the karat, to one it does.
  const shopPricing = tenant.config.pricing;
  const icedTable = Boolean(shopPricing.icedPerTooth);
  const stoneIds = catalog.stones.map((stone) => stone.id);
  const karatIds = catalog.karats.map((karat) => karat.id);
  const withPatch = (design: ToothDesign, patch: Partial<ToothDesign>) => {
    const next = { ...design, ...patch };
    // Iced teeth take no named extras (MAG-204 review): switching a tooth to
    // iced drops them, so a design can never carry an extra it cannot show.
    if (next.type === 'iced') next.extras = [];
    // A PVD coat only lives on a plain tooth: switching away from plain
    // drops it, the same way — an iced face is covered in stones, and a
    // coat would hide a photo.
    if (next.type !== 'plain') next.pvd = undefined;
    // A diamond grade only applies to iced teeth, and only the tiers for the
    // tooth's stone (MAG-215): leaving iced, or switching to a stone the grade
    // doesn't pair with, drops it.
    if (next.type !== 'iced' || (next.grade && !gradePairsWithStone(next.grade, next.stone))) next.grade = undefined;
    return nearestOffered(shopPricing, next, stoneIds, karatIds) ?? design;
  };
  const icedOffers = (design: Partial<ToothDesign>) => offered(shopPricing, { ...shown, type: 'iced', ...design });
  const icedStone = shown.type === 'iced' ? shown.stone : undefined;
  const icedPossible = nearestOffered(shopPricing, { ...shown, type: 'iced' }, stoneIds, karatIds) !== null;

  /** The tooth that shows the set's stones best: a front tooth (a picked one while styling single teeth). */
  const showcaseTooth = () => {
    const pool = activePicked.length ? activePicked : selectedTeeth;
    const iced = pool.filter((index) => designFor(index).type === 'iced');
    const candidates = iced.length ? iced : pool;
    return [...candidates].sort((a, b) => Math.abs((a % 16) - 7.5) + (a >= 16 ? 0.1 : 0) - (Math.abs((b % 16) - 7.5) + (b >= 16 ? 0.1 : 0)))[0];
  };

  // Applies a design change to every tooth, or only to the picked teeth.
  const applyDesign = (patch: Partial<ToothDesign>) => {
    // Stones and settings differ stone by stone: go in close to show it. Any other choice: back out.
    const tooth = showcaseTooth();
    setCloseUp(tooth !== undefined && (patch.stone || patch.setting || patch.grade) ? { teeth: [tooth], fill: 0.42 } : null);
    if (pickMode) {
      if (!activePicked.length) return;
      setOverrides((previous) => {
        const next = { ...previous };
        activePicked.forEach((index) => {
          next[index] = withPatch(previous[index] ?? base, patch);
        });
        return next;
      });
      return;
    }
    setBase((previous) => withPatch(previous, patch));
    setOverrides((previous) =>
      Object.fromEntries(Object.entries(previous).map(([index, design]) => [index, withPatch(design, patch)])),
    );
  };

  const toggleLookGroup = (id: LookGroupId) => {
    // Another group: the camera comes back from any close-up.
    setCloseUp(null);
    setLookOpen((current) => (current === id ? null : id));
    trackAnalyticsEvent('sample_look_group_toggled', { group: id, open: lookOpen !== id });
  };

  // A named extra on or off the teeth being styled, per tooth.
  const toggleExtra = (id: ExtraId) => {
    const current = shown.extras ?? [];
    applyDesign({ extras: sortExtras(current.includes(id) ? current.filter((item) => item !== id) : [...current.filter((item) => !rivalsOf(id).includes(item)), id]) });
  };

  const updateSet = (patch: Partial<SetOptions>) => {
    // Fangs on: turn to a canine to show one. Any other set choice: back out.
    const canine = FANG_TEETH.find((index) => selectedSet.has(index));
    setCloseUp(patch.fangs && canine !== undefined ? { teeth: [canine], fill: 0.3, turn: true } : null);
    setSetOptions((previous) => ({ ...previous, ...patch }));
  };

  const renderSpec = useMemo<RenderSpec | null>(
    () => (teethDesigns.length ? { ...setOptions, mold: pickFitting(molds, setOptions.mold), fangs: fangsOn, inscriptions, teeth: teethDesigns } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setOptions, fangsOn, teethDesigns, inscriptionsKey, molds],
  );
  const designLines = renderSpec ? summarizeDesign(renderSpec, tenant.config.catalog.addOns, tenant.config.catalog.cuts) : [];

  const designProperties = () => ({
    selected_teeth: selectedTeeth.length,
    upper_teeth: upperCount,
    lower_teeth: lowerCount,
    mixed_design: isMixed,
    metal: base.metal,
    karat: isGold(base.metal) ? base.karat : 'none',
    grillz_type: base.type,
    style: base.style,
    pvd_coat: base.pvd ?? 'none',
    any_iced: anyIced,
    fangs: fangsOn,
    cut: setOptions.cut,
    has_vision: setOptions.vision.trim().length > 0,
    inscription_style: inscriptions[0]?.style ?? 'none',
    inscriptions: inscriptions.length,
    inscription_font: inscriptions[0]?.font ?? 'none',
    has_inspiration: Boolean(inspiration),
    estimated_total: totalCost,
    promo_code: Boolean(pricing.promo?.amount),
  });

  type Capture = { spec: RenderSpec; preview: string; masks: { kind: string; indices: number[]; mask: string }[]; photo: PhotoStill | null };

  /** The 3D capture (and tooth masks for mixed designs), taken after the next paint. */
  const captureDesign = () =>
    new Promise<Capture | null>((resolve) => {
      if (!threeState.current || !renderSpec) return resolve(null);
      const state = threeState.current;
      const spec = renderSpec;
      // Let the focus/keyboard paint first; the high-res capture takes a frame.
      window.requestAnimationFrame(() => {
        try {
          const preview = capturePreview(state, spec.teeth.map((tooth) => tooth.index), groupTeeth(spec.teeth).length > 1);
          // The photo stage's still: the exact piece, posed and lit for the AI photo (MAG-76).
          let photo: PhotoStill | null = null;
          try {
            photo = capturePhotoStill(state, spec.teeth.map((tooth) => tooth.index));
          } catch {
            photo = null;
          }
          // Only the photo made without a still uses masks: one per tooth group that differs. Each is slow to draw.
          const masks = photo
            ? []
            : planMasks(spec).map((plan) => ({
                kind: plan.kind,
                indices: plan.indices,
                mask: captureToothMask(state, plan.indices, plan.kind === 'fangs' ? 90 : 0),
              }));
          resolve({ spec, preview, masks, photo });
        } catch {
          resolve(null);
        }
      });
    });

  const renderCapture = (capture: Capture, receipt: LeadReceipt | null) => {
    trackAnalyticsEvent('sample_render_started', { ...designProperties(), masked_groups: planMasks(capture.spec).length });
    void render.start(capture.preview, capture.spec, inspiration, capture.masks, receipt, capture.photo).then((result) => {
      if (result.ok) {
        trackAnalyticsEvent('sample_render_completed', { ...designProperties(), render_seconds: result.seconds });
      } else if (result.reason !== 'aborted') {
        trackAnalyticsEvent('sample_render_failed', { ...designProperties(), reason: result.reason });
      }
    });
  };

  const startRender = async () => {
    const capture = await captureDesign();
    // Trying again for the design that was sent: its photo still belongs with the lead.
    if (capture) renderCapture(capture, sent.current && JSON.stringify(capture.spec) === sent.current.spec ? sent.current.receipt : null);
  };

  const handleLeadSubmit = async (submitted: Lead, extras: LeadExtras): Promise<string | null> => {
    if (tenant.preview) return 'This is a preview. Publish the shop to take designs.';
    const capture = await captureDesign();
    if (!capture) return 'Something went wrong with the 3D view. Refresh and try again.';
    // Renders start only once the lead is stored: each one costs money, and
    // visitors who abandon the form never see it.
    const photo = render.rendersLeft > 0 && takesPhotos;
    const outcome = await submitLead({
      tenant: tenant.slug,
      configVersion: tenant.version,
      name: submitted.name,
      contact: submitted.contact,
      email: submitted.email || undefined,
      note: submitted.note || undefined,
      spec: capture.spec,
      preview: capture.preview,
      photo,
      turnstile: extras.turnstile ?? undefined,
      promo: promo?.code,
      website: extras.website,
      elapsedMs: Date.now() - openedAt.current,
    });
    if (!outcome.ok) {
      // The code stopped applying since it was checked: drop it so the price shown is the one they'd get.
      if (outcome.code === 'promo') setPromo(null);
      trackAnalyticsEvent('sample_lead_failed', { ...designProperties(), reason: outcome.code });
      return outcome.error;
    }
    setLead(submitted);
    setReceipt(outcome.receipt);
    sent.current = { spec: JSON.stringify(capture.spec), receipt: outcome.receipt };
    // No photo coming: the 3D model stays in view.
    setShowPhoto(photo);
    // The demo's leads are Magpollo's own prospects; a shop's customers stay out of our analytics.
    trackAnalyticsEvent('sample_lead_submitted', {
      ...designProperties(),
      ...(tenant.demo
        ? {
            lead_name: submitted.name,
            lead_contact: submitted.contact,
            lead_note: submitted.note || undefined,
            $set: { name: submitted.name, contact: submitted.contact },
          }
        : { has_email: Boolean(submitted.email) }),
      render_status_at_submit: render.status,
    });
    trackAnalyticsEvent('sample_configuration_completed', designProperties());
    if (photo && render.status === 'idle') renderCapture(capture, outcome.receipt);
    return null;
  };

  const regenerate = () => {
    setShowPhoto(true);
    void startRender();
  };

  useEffect(() => {
    if (hasCapturedOpen.current) return;
    hasCapturedOpen.current = true;
    trackAnalyticsEvent('sample_configurator_opened');
  }, []);

  const goTo = (target: StepId) => {
    if (target !== 'teeth' && selectedTeeth.length === 0) return;
    if (step === 'teeth' && target !== 'teeth') {
      trackAnalyticsEvent('sample_design_started', { selected_teeth: selectedTeeth.length });
    }
    if (target === 'photo' && step !== 'photo') {
      trackAnalyticsEvent('sample_design_reviewed', { placement: 'stepper', ...designProperties() });
    }
    if (step === 'photo' && target !== 'photo') {
      // The design may change, so the next photo is generated fresh.
      render.reset();
      setShowPhoto(false);
      setDepositReached(false);
    }
    trackAnalyticsEvent('sample_step_viewed', { step: target });
    setCloseUp(null);
    if (target === 'look' && step !== 'look') setLookOpen('type');
    setPickMode(false);
    setPickedTeeth([]);
    setInscriptionPicking(null);
    setStep(target);
    setPanelOpen(true);
    panelScroll.current?.scrollTo({ top: 0 });
  };

  /** The design as it stands, for saving, the link and Undo. */
  const snapshot = (): DesignSnapshot => {
    return { teeth: selectedTeeth, base, overrides, set: setWithoutInscriptions(setOptions), drafts: inscriptionDrafts };
  };

  const restoreDesign = (design: DesignSnapshot) => {
    setSelectedTeeth(design.teeth);
    setBase(design.base);
    setOverrides(design.overrides);
    setSetOptions({ ...design.set, inscriptions: [] });
    setInscriptionDrafts(design.drafts.length ? design.drafts : [newDraft(catalog.inscriptionStyles[0]?.id)]);
  };

  const handleReset = () => {
    // No "are you sure?": it clears at once, and Undo puts it all back.
    setUndoReset({ design: snapshot(), inspiration, step });
    trackAnalyticsEvent('sample_start_over', designProperties());
    setLinkState(null);
    setCloseUp(null);
    render.reset();
    setLead(null);
    setReceipt(null);
    sent.current = null;
    setDepositError('');
    setShowPhoto(false);
    setDepositReached(false);
    resetAll();
    setBase(tenant.defaultTooth);
    setOverrides({});
    setPickMode(false);
    setPickedTeeth([]);
    setSetOptions(tenant.defaultSet);
    setInspiration(null);
    setInscriptionDrafts([newDraft(catalog.inscriptionStyles[0]?.id)]);
    setInscriptionPicking(null);
    setStep('teeth');
    setPanelOpen(true);
  };

  const startFromLook = (id: string) => {
    const found = looks.find(({ look }) => look.id === id);
    if (!found) return;
    const { design } = found;
    setSelectedTeeth(design.teeth);
    setBase(design.base);
    setOverrides(design.overrides);
    // Only the look's own choices change: cut, fit, add-ons and any text stay as they are.
    setSetOptions((previous) => ({ ...previous, fangs: design.set.fangs }));
    setCloseUp(null);
    trackAnalyticsEvent('sample_look_started', { look: id });
  };

  // "Roll it" (MAG-213): build a random set inside the customer's budget from
  // what this shop sells. Only the teeth and their designs change — the cut,
  // fit, add-ons and any text stay as they are.
  const rollRandomSet = () => {
    const budget = Math.floor(Number((budgetInput ?? rollPrefill).replace(/[^0-9.]/g, '')));
    if (!Number.isFinite(budget) || budget <= 0) {
      setRollMessage('Enter a budget in whole dollars.');
      return;
    }
    const result = randomizeDesign(tenant, budget, snapshot());
    if (!result.ok) {
      setRollMessage(
        `Nothing fits $${budget.toLocaleString()} here — the cheapest set is $${result.minTotal.toLocaleString()}.`,
      );
      return;
    }
    const { snapshot: rolled, total } = result;
    setSelectedTeeth(rolled.teeth);
    setBase(rolled.base);
    setOverrides(rolled.overrides);
    setSetOptions((previous) => ({ ...previous, fangs: rolled.set.fangs }));
    setCloseUp(null);
    setRollMessage(null);
    trackAnalyticsEvent('sample_randomize_rolled', { budget, total });
  };
  const lookActive = (design: DesignSnapshot) =>
    design.teeth.join() === selectedTeeth.join() &&
    JSON.stringify(design.base) === JSON.stringify(base) &&
    JSON.stringify(design.overrides) === JSON.stringify(overrides) &&
    design.set.fangs === setOptions.fangs;

  const undoStartOver = () => {
    if (!undoReset) return;
    restoreDesign(undoReset.design);
    setInspiration(undoReset.inspiration);
    setStep(undoReset.step);
    setUndoReset(null);
    trackAnalyticsEvent('sample_start_over_undone', { step: undoReset.step });
  };

  // The Undo offer goes after a few seconds.
  useEffect(() => {
    if (!undoReset) return;
    const timer = window.setTimeout(() => setUndoReset(null), 6500);
    return () => window.clearTimeout(timer);
  }, [undoReset]);

  // Keep the design on this device, per shop, so a refresh or a trip to Instagram doesn't lose it.
  const savedKey = JSON.stringify([selectedTeeth, base, overrides, setOptions, inscriptionDrafts]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const current = snapshot();
      // An empty set or the untouched opening design: nothing worth keeping.
      saveDesign(tenant.slug, current.teeth.length && !sameDesign(current, openingDesign(tenant)) ? current : null);
    }, 400);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedKey, tenant.slug]);

  // A shared link: say whether it opened, then take the design out of the address so edits aren't confused with it.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (start?.source === 'saved') trackAnalyticsEvent('sample_design_restored', { source: 'saved' });
    if (!hasDesignHash(window.location.hash)) return;
    trackAnalyticsEvent('sample_design_restored', { source: 'link', valid: start?.source === 'link' });
    try {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    } catch {
      // Some frames don't allow it; the hash just stays.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const copyDesignLink = async () => {
    const link = designLink(snapshot(), tenant.slug, window.location.origin, onCustomDomain());
    trackAnalyticsEvent('sample_design_link_copied', designProperties());
    try {
      await navigator.clipboard.writeText(link);
      setLinkState({ status: 'copied', link });
    } catch {
      // Inside some embeds the clipboard is off limits: show the link to copy by hand.
      setLinkState({ status: 'manual', link });
    }
  };

  const reserveDeposit = () => {
    trackAnalyticsEvent('sample_deposit_clicked', { ...designProperties(), deposit, mold: setOptions.mold });
    const { mode, link } = tenant.config.deposit;
    if (!tenant.demo && mode === 'link' && link) window.open(link, '_blank', 'noopener');
    if (!tenant.demo && mode === 'stripe' && receipt) {
      // Card deposit on the shop's own Stripe account. Open the tab first so it
      // isn't blocked as a popup, then send it to Stripe's checkout page.
      const tab = window.open('', '_blank');
      setDepositError('');
      setDepositBusy(true);
      void fetch('/api/deposit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId: receipt.leadId, token: receipt.token }) })
        .then(async (response) => {
          const body = (await response.json().catch(() => ({}))) as { url?: string; message?: string };
          if (!response.ok || !body.url) throw new Error(body.message ?? 'Card deposits aren’t available right now. The shop will reach out to you.');
          if (tab) tab.location.href = body.url;
          else window.location.href = body.url;
          // Not after Start over: the next design sent has its own deposit to pay.
          if (sent.current?.receipt === receipt) setDepositReached(true);
        })
        .catch((error: Error) => {
          tab?.close();
          setDepositError(error.message);
        })
        .finally(() => setDepositBusy(false));
      // The button stays until Stripe's page opens, so a failure shows and can be tried again.
      return;
    }
    setDepositReached(true);
  };

  const handleInspiration = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setInspirationError('Choose an image file.');
      return;
    }
    try {
      setInspiration(await downscaleImage(file, 1024));
      setInspirationError(null);
    } catch {
      setInspirationError('That image could not be read. Try a JPG or PNG.');
    }
  };

  // Styling teeth one by one: tap a tooth on the model (the tip there says so), or this
  // link at the top of the step. While it's on, a note says which teeth the options change.
  const pickNote = pickMode && (
    <div className="pick-note" role="status">
      <MousePointer2 size={15} />
      <span>
        {activePicked.length
          ? `Styling ${activePicked.length} ${activePicked.length === 1 ? 'tooth' : 'teeth'} on ${activePicked.length === 1 ? 'its' : 'their'} own. Tap more on the model.`
          : 'Tap the teeth on the model you want to style on their own.'}
      </span>
      <button
        type="button"
        onClick={() => {
          setPickMode(false);
          setPickedTeeth([]);
        }}
      >
        Done
      </button>
    </div>
  );
  const mixLink = !pickMode && canMix && (
    <div className="mix-link">
      <button className="text-button text-button--left" type="button" onClick={() => {
          setPickMode(true);
          setTriedPicking(true);
        }}>
        <MousePointer2 size={14} /> Style single teeth
      </button>
      <small>{isMixed ? 'Mixed design: the options below change every tooth.' : 'Or tap a tooth on the model.'}</small>
    </div>
  );

  // The tip on the model: what a tap or drag does right now, and the easy-to-miss things.
  const zoomTip = coarsePointer ? 'Drag to turn · pinch to zoom' : 'Drag to turn · scroll to zoom';
  const modelTip = step === 'teeth'
    ? 'Tap a tooth to add or remove it'
    : pickingInscription
      ? 'Tap the teeth for the letters'
      : pickMode
        ? 'Tap teeth to add or remove them'
        : canMix && !triedPicking
          ? `Tip: tap a tooth to give it its own ${step === 'metal' ? 'metal' : 'look'}`
          : canMix
            ? `Tap a tooth to style it on its own · ${coarsePointer ? 'pinch' : 'scroll'} to zoom`
            : `${zoomTip} · tap a tooth to look closer`;

  const intro = step === 'look' && catalog.cuts.length === 0 ? { ...STEP_INTROS.look, text: 'Plain or iced, the finish, then fangs.' } : STEP_INTROS[step];

  return (
    <main
      className={tenant.demo ? 'configurator-shell' : `configurator-shell shop-shell ${fontPairClass(brand)}`}
      style={tenant.demo ? undefined : themeStyle(brand)}
    >
      <header className="builder-header">
        {tenant.demo ? (
          <Link className="brand-lockup" to="/" aria-label="VVS Lab by Magpollo, back to home">
            <span className="brand-primary">
              <img className="brand-mark" src="/assets/vvs/logo-mark.png" alt="VVS" width="640" height="281" />
              <span className="brand-lab">LAB</span>
            </span>
            <span className="brand-by">
              by <img src="/assets/magpollo-logo.svg" alt="Magpollo" />
            </span>
          </Link>
        ) : (
          <ShopBrand brand={brand} />
        )}
        <div className="header-actions">
          <button className="icon-button" type="button" onClick={handleReset} aria-label="Start over" title="Start over">
            <RotateCcw size={18} strokeWidth={1.8} />
          </button>
          <div className="header-total">
            <small>Estimated total</small>
            <strong>{totalText(totalCost)}</strong>
          </div>
        </div>
      </header>

      <div className={panelOpen ? 'builder-workspace' : 'builder-workspace builder-workspace--closed'}>
        <section className="visualizer" aria-label="Interactive 3D grillz preview">
          <ViewerBoundary
            onError={(error) => trackAnalyticsEvent('sample_3d_failed', { reason: error.message.slice(0, 200) })}
          >
          <Scene
            // v1's layout treats 861–899px as desktop (compactLook is 860), so
            // the fallback framing must too — otherwise the piece frames
            // smaller/lower in that band than live shops are used to.
            overlayBreakpoint={860}
            customizations={customizations}
            selectedTeeth={highlighted}
            isSelectionMode={isSelectionMode}
            // Choosing teeth: a tooth in the set shows as its finished cap, so no marking is needed.
            selectionLook={step === 'teeth' ? 'none' : styleStep ? 'outline' : 'fill'}
            toggleToothSelection={handleToothClick}
            inscriptions={inscriptions}
            photoImage={inspiration}
            poster={poster}
            closeUp={closeUp}
            view={view}
            onUserControl={() => setCloseUp(null)}
            onReady={(state) => {
              threeState.current = state;
              // Dev only: lets the visual checks reach the 3D view.
              if (import.meta.env.DEV) (window as unknown as { __vvs?: RootState }).__vvs = state;
            }}
          />
          </ViewerBoundary>

          {showPhoto && (
            <RenderOverlay
              status={render.status}
              image={render.image}
              preview={render.preview}
              error={render.error}
              startedAt={render.startedAt}
              // One OpenAI edit of the photo still (MAG-76): about 30 seconds.
              expectedSeconds={32}
              canRetry={render.rendersLeft > 0}
              onRetry={startRender}
              onClose={() => setShowPhoto(false)}
            />
          )}

          <div className="viewer-views" role="group" aria-label="Turn the model">
            {(['left', 'front', 'right'] as const).map((side) => (
              <button
                key={side}
                type="button"
                onClick={() => {
                  setCloseUp(null);
                  setView({ side });
                  trackAnalyticsEvent('sample_view_changed', { view: side, step });
                }}
              >
                {side === 'left' ? 'Left' : side === 'front' ? 'Front' : 'Right'}
              </button>
            ))}
          </div>

          <div className="viewer-status">
            <span className="status-dot" />
            <span>{upperCount} top · {lowerCount} bottom</span>
          </div>

          <div className="viewer-instructions" aria-hidden="true">
            {isSelectionMode ? <MousePointer2 size={16} /> : <Move3d size={16} />}
            <span>{modelTip}</span>
          </div>

          <button
            className="panel-toggle"
            type="button"
            onClick={() => setPanelOpen((open) => !open)}
            aria-label={panelOpen ? 'Hide customization panel' : 'Show customization panel'}
            title={panelOpen ? 'Hide controls' : 'Show controls'}
          >
            {panelOpen ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
            <span>{panelOpen ? 'Hide controls' : 'Show controls'}</span>
          </button>
        </section>

        <aside className={`builder-panel${panelOpen ? '' : ' builder-panel--closed'}`} aria-label="Product configuration controls">
          <nav ref={stepPills} className={`step-pills${pillEdges.start ? ' step-pills--fade-start' : ''}${pillEdges.end ? ' step-pills--fade-end' : ''}`} aria-label="Builder steps">
            {steps.map((id, index) => (
              <button
                key={id}
                type="button"
                className={`step-pill${id === step ? ' step-pill--active' : ''}${index < stepIndex ? ' step-pill--done' : ''}`}
                onClick={() => goTo(id)}
                disabled={id !== 'teeth' && selectedTeeth.length === 0}
                aria-current={id === step ? 'step' : undefined}
              >
                <span className="step-pill__number">{index < stepIndex ? <Check size={11} strokeWidth={3} /> : index + 1}</span>
                <span className="step-pill__label">{STEP_LABELS[id]}</span>
                <span className="step-pill__short" aria-hidden="true">{STEP_SHORT[id]}</span>
              </button>
            ))}
          </nav>

          <div className="panel-scroll-wrap">
          <div className="panel-scroll" ref={panelScroll} onScroll={(event) => { if (event.currentTarget.scrollTop > 8) setScrolledStep(step); }}>
            <div className="panel-view" key={step}>
              <div className="panel-heading panel-heading--compact">
                <h1>{intro.title}</h1>
                <p>{intro.text}</p>
              </div>

              {step === 'teeth' && (
                <>
                  {looks.length > 0 && (
                    <fieldset className="control-group">
                      <legend>Start from a look</legend>
                      <div className="look-tiles">
                        {looks.map(({ look, design }) => (
                          <button
                            key={look.id}
                            type="button"
                            className={lookActive(design) ? 'look-tile look-tile--selected' : 'look-tile'}
                            aria-pressed={lookActive(design)}
                            onClick={() => startFromLook(look.id)}
                          >
                            <img src={lookImage(look.id)} alt="" loading="lazy" decoding="async" />
                            <span>{look.label}</span>
                          </button>
                        ))}
                      </div>
                    </fieldset>
                  )}
                  <fieldset className="control-group">
                    <legend>Roll a set in your budget</legend>
                    <label>
                      <span>Budget</span>
                      <input
                        className="vision-input"
                        type="text"
                        inputMode="numeric"
                        aria-label="Budget in dollars"
                        value={budgetInput ?? rollPrefill}
                        onChange={(event) => {
                          setBudgetInput(event.target.value);
                          setRollMessage(null);
                        }}
                      />
                    </label>
                    <button className="option-button" type="button" onClick={rollRandomSet}>
                      <strong>Roll it</strong>
                    </button>
                    {rollMessage ? (
                      <small className="field-hint field-hint--warn">{rollMessage}</small>
                    ) : (
                      <small className="field-hint">Picks a random set from what this shop sells — you can tweak it after.</small>
                    )}
                  </fieldset>
                  <fieldset className="control-group">
                    <legend>Popular sets</legend>
                    <div className="preset-grid preset-grid--four">
                      {POPULAR.map((preset) => (
                        <button
                          key={preset.id}
                          className={upperCount === preset.top && lowerCount === preset.bottom ? 'option-button option-button--selected' : 'option-button'}
                          type="button"
                          onClick={() => {
                            setRowCount('top', preset.top);
                            setRowCount('bottom', preset.bottom);
                          }}
                        >
                          <strong>{preset.label}</strong>
                        </button>
                      ))}
                    </div>
                  </fieldset>

                  <fieldset className="control-group">
                    <legend>Fine-tune</legend>
                    {([['top', 'Top teeth', upperCount], ['bottom', 'Bottom teeth', lowerCount]] as const).map(([row, title, count]) => (
                      <div className="row-counter" key={row}>
                        <span>{title}</span>
                        <div>
                          <button type="button" onClick={() => setRowCount(row, count - (count > 2 ? 2 : 1))} disabled={count === 0} aria-label={`Fewer ${title.toLowerCase()}`}>
                            <Minus size={15} />
                          </button>
                          <strong>{count === 16 ? 'All' : count}</strong>
                          <button type="button" onClick={() => setRowCount(row, count + (count >= 2 ? 2 : 1))} disabled={count === 16} aria-label={`More ${title.toLowerCase()}`}>
                            <Plus size={15} />
                          </button>
                        </div>
                      </div>
                    ))}
                    <button className="text-button text-button--left" type="button" onClick={clearAllTeeth} disabled={!selectedTeeth.length}>
                      Clear selection
                    </button>
                  </fieldset>
                </>
              )}

              {step === 'metal' && (
                <>
                  {pickNote}
                  {mixLink}
                  <div className="option-grid">
                    {catalog.metals.filter((metal) => !icedStone || karatIds.some((karat) => icedOffers({ metal: metal.id, karat }))).map((metal) => (
                      <OptionCard
                        key={metal.id}
                        label={metal.label}
                        hint={hints.metal(metal.id, isGold(metal.id) ? shown.karat : '10k', icedStone)}
                        image={metal.image}
                        swatch={metal.swatch}
                        selected={shown.metal === metal.id}
                        disabled={pickingNothing}
                        onSelect={() => applyDesign({ metal: metal.id })}
                      />
                    ))}
                  </div>
                  {isGold(shown.metal) && (
                    <fieldset className="control-group control-group--revealed">
                      <legend>Karat</legend>
                      <div className="segmented-control segmented-control--three">
                        {catalog.karats.filter((karat) => !icedStone || icedOffers({ karat: karat.id })).map((karat) => (
                          <button
                            key={karat.id}
                            className={shown.karat === karat.id ? 'segment segment--selected' : 'segment'}
                            type="button"
                            disabled={pickingNothing}
                            onClick={() => applyDesign({ karat: karat.id })}
                          >
                            {karat.label}
                            <small>{hints.metal(shown.metal, karat.id, icedStone)}</small>
                          </button>
                        ))}
                      </div>
                    </fieldset>
                  )}
                </>
              )}

              {step === 'look' && (
                <>
                  {pickNote}
                  {mixLink}
                  <LookGroup
                    id="type"
                    title="Type"
                    summary={label(GRILLZ_TYPES, shown.type)}
                    collapsible={compactLook}
                    open={lookOpen === 'type'}
                    onToggle={toggleLookGroup}
                  >
                    <div className="option-grid option-grid--three">
                      {catalog.types.map((type) => (
                        <OptionCard
                          key={type.id}
                          label={type.label}
                          // Iced isn't offered in every metal: then it says so rather than switching the metal.
                          detail={type.id === 'iced' && !icedPossible ? `Not offered in ${label(METALS, shown.metal).toLowerCase()}` : undefined}
                          hint={hints.type(type.id)}
                          image={type.image}
                          selected={shown.type === type.id}
                          disabled={pickingNothing || (type.id === 'iced' && !icedPossible)}
                          onSelect={() => {
                            applyDesign({ type: type.id });
                            // Iced: the stones are the next thing to choose.
                            if (type.id === 'iced') setLookOpen('stones');
                          }}
                        />
                      ))}
                    </div>
                    {/* Photo grillz: the picture can go on straight away (it also sits under Make it yours). */}
                    {shown.type === 'photo' && (
                      inspiration ? (
                        <div className="inspiration-preview inspiration-preview--compact">
                          <img src={inspiration} alt="Your photo for the grillz" />
                          <span>Your photo is on the teeth</span>
                          <button type="button" onClick={() => setInspiration(null)} aria-label="Remove photo"><X size={15} /></button>
                        </div>
                      ) : (
                        <label className="upload-button upload-button--compact">
                          <ImagePlus size={16} />
                          Add your photo
                          <input type="file" accept="image/*" onChange={handleInspiration} />
                        </label>
                      )
                    )}
                    {shown.type === 'photo' && inspirationError && <div className="inline-note" role="alert">{inspirationError}</div>}
                  </LookGroup>
                  {/* Iced: the stones come straight after the choice, in the same step. */}
                  {(shown.type === 'iced' || (!pickMode && anyIced)) && (
                    <>
                      <LookGroup
                        id="stones"
                        title="Stones"
                        summary={label(STONES, shown.stone)}
                        collapsible={compactLook}
                        open={lookOpen === 'stones'}
                        onToggle={toggleLookGroup}
                        revealed
                      >
                        <div className="option-grid option-grid--three">
                          {catalog.stones.filter((stone) => !icedTable || icedOffers({ stone: stone.id })).map((stone) => (
                            <OptionCard
                              key={stone.id}
                              label={stone.label}
                              detail={stone.detail}
                              hint={hints.stone(stone.id, shown.metal, shown.karat)}
                              image={stone.image}
                              selected={shown.stone === stone.id}
                              disabled={pickingNothing}
                              onSelect={() => applyDesign({ stone: stone.id })}
                            />
                          ))}
                        </div>
                      </LookGroup>
                      {/* A grade refines the stone: only the tiers for this stone are offered (moissanite has none). */}
                      {gradesForStone(shown.stone).some((grade) => catalog.grades.some((offered) => offered.id === grade.id)) && (
                      <LookGroup
                        id="grade"
                        title="Diamond grade"
                        summary={shown.grade ? label(DIAMOND_GRADES, shown.grade) : 'None'}
                        collapsible={compactLook}
                        open={lookOpen === 'grade'}
                        onToggle={toggleLookGroup}
                        revealed
                      >
                        <div className="option-grid option-grid--three">
                          <OptionCard
                            label="None"
                            detail="Standard stone quality"
                            hint={hints.extra(0, true)}
                            selected={shown.grade === undefined}
                            disabled={pickingNothing}
                            onSelect={() => applyDesign({ grade: undefined })}
                          />
                          {gradesForStone(shown.stone)
                            .filter((grade) => catalog.grades.some((offered) => offered.id === grade.id))
                            .map((grade) => (
                              <OptionCard
                                key={grade.id}
                                label={grade.label}
                                detail={grade.detail}
                                hint={hints.extra(gradePrice(tenant.config.pricing, grade.id), true)}
                                selected={shown.grade === grade.id}
                                disabled={pickingNothing}
                                onSelect={() => applyDesign({ grade: grade.id })}
                              />
                            ))}
                        </div>
                        <small className="field-hint">Per tooth, on top of the stone price. Only the tiers for this stone are shown: Grown VVS goes with lab diamonds, the Natural tiers with natural diamonds.</small>
                      </LookGroup>
                      )}
                      <LookGroup
                        id="setting"
                        title="Setting"
                        summary={label(SETTINGS, shown.setting)}
                        collapsible={compactLook}
                        open={lookOpen === 'setting'}
                        onToggle={toggleLookGroup}
                        revealed
                      >
                        <div className="option-grid option-grid--three">
                          {catalog.settings.map((setting) => (
                            <OptionCard
                              key={setting.id}
                              label={setting.label}
                              detail={setting.detail}
                              hint={hints.setting(setting.id)}
                              image={setting.image}
                              selected={shown.setting === setting.id}
                              disabled={pickingNothing}
                              onSelect={() => applyDesign({ setting: setting.id })}
                            />
                          ))}
                        </div>
                      </LookGroup>
                    </>
                  )}
                  <LookGroup
                    id="finish"
                    title="Finish"
                    summary={`${label(STYLES, shown.style)}${opalOf(shown) ? ` · ${label(OPALS, opalOf(shown)!)}` : ''}${shown.pvd ? ` · ${label(PVD_COLORS, shown.pvd)} PVD` : ''}`}
                    collapsible={compactLook}
                    open={lookOpen === 'finish'}
                    onToggle={toggleLookGroup}
                  >
                    <div className="option-grid option-grid--three">
                      {catalog.styles.map((style) => (
                        <OptionCard
                          key={style.id}
                          label={style.label}
                          detail={style.detail}
                          hint={hints.style(style.id)}
                          image={style.image}
                          selected={shown.style === style.id}
                          // Iced teeth take open face or opals (stones round the frame), or none.
                          disabled={pickingNothing || (shown.type === 'iced' && style.id !== 'solid' && !ICED_FINISHES.includes(style.id))}
                          onSelect={() => applyDesign({ style: style.id })}
                        />
                      ))}
                    </div>
                    {opalOf(shown) && (
                      <div className="opal-row" role="group" aria-label="Opal colour">
                        <span>Opal</span>
                        {OPALS.map((opal) => (
                          <button
                            key={opal.id}
                            type="button"
                            className={(shown.opal ?? 'white') === opal.id ? 'opal-choice is-selected' : 'opal-choice'}
                            onClick={() => applyDesign({ opal: opal.id })}
                            aria-pressed={(shown.opal ?? 'white') === opal.id}
                            disabled={pickingNothing}
                          >
                            <i style={{ background: opal.swatch }} />
                            {opal.label}
                          </button>
                        ))}
                      </div>
                    )}
                    {catalog.pvd && shown.type === 'plain' && (
                      <div className="opal-row" role="group" aria-label="PVD colour coat">
                        <span>PVD coat</span>
                        {PVD_COLORS.map((color) => (
                          <button
                            key={color.id}
                            type="button"
                            className={shown.pvd === color.id ? 'opal-choice is-selected' : 'opal-choice'}
                            onClick={() => applyDesign({ pvd: color.id })}
                            aria-pressed={shown.pvd === color.id}
                            disabled={pickingNothing}
                          >
                            <i style={{ background: color.swatch }} />
                            {color.label}
                          </button>
                        ))}
                        <button
                          type="button"
                          className={!shown.pvd ? 'opal-choice is-selected' : 'opal-choice'}
                          onClick={() => applyDesign({ pvd: undefined })}
                          aria-pressed={!shown.pvd}
                          disabled={pickingNothing}
                        >
                          <i style={{ background: 'linear-gradient(135deg, #fff 46%, var(--muted) 47%, var(--muted) 53%, #fff 54%)' }} />
                          None
                        </button>
                      </div>
                    )}
                    {shown.type === 'iced' && (
                      <small className="field-hint">
                        {catalog.styles.some((style) => style.id === 'opals')
                          ? 'Iced teeth take Solid, Open-face or Opals: open face and opals set the stones round the frame, with the tooth or an opal in the middle.'
                          : 'Iced teeth take Solid or Open-face: open face sets the stones round the frame and leaves the middle open.'}
                      </small>
                    )}
                  </LookGroup>
                  {catalog.extras.length > 0 && shown.type !== 'iced' && (
                    <LookGroup
                      id="extras"
                      title="Extras"
                      summary={(shown.extras ?? []).map((id) => label(TOOTH_EXTRAS, id)).join(', ') || 'None'}
                      collapsible={compactLook}
                      open={lookOpen === 'extras'}
                      onToggle={toggleLookGroup}
                    >
                      <div className="choice-list">
                        {catalog.extras.map((extra) => {
                          const on = (shown.extras ?? []).includes(extra.id);
                          const hint = hints.extra(extraPrice(tenant.config.pricing, extra.id), true);
                          return (
                            <button
                              key={extra.id}
                              className={on ? 'choice-row choice-row--selected' : 'choice-row'}
                              type="button"
                              role="checkbox"
                              aria-checked={on}
                              disabled={pickingNothing}
                              onClick={() => toggleExtra(extra.id)}
                            >
                              <Plus size={17} />
                              <span><strong>{extra.label}</strong>{(extra.detail || hint) && <small>{[extra.detail, hint].filter(Boolean).join(' · ')}</small>}</span>
                              <span className="check-indicator">{on && <Check size={13} />}</span>
                            </button>
                          );
                        })}
                      </div>
                      <small className="field-hint">Per tooth, on the teeth you are styling — or the whole set when you are styling it as one.</small>
                    </LookGroup>
                  )}
                  {catalog.fangs && (
                    <LookGroup
                      id="fangs"
                      title="Fangs"
                      summary={fangsOn ? 'Fangs' : 'No fangs'}
                      collapsible={compactLook}
                      open={lookOpen === 'fangs'}
                      onToggle={toggleLookGroup}
                    >
                      <div className="option-grid option-grid--two">
                        {FANG_OPTIONS.map((option) => (
                          <OptionCard
                            key={option.id}
                            label={option.label}
                            detail={option.id === 'yes' && !canHaveFangs ? 'Add your upper canines first' : option.detail}
                            hint={option.id === 'yes' ? hints.fangs() : hints.extra(0)}
                            image={option.image}
                            disabled={option.id === 'yes' && !canHaveFangs}
                            selected={fangsOn === (option.id === 'yes')}
                            onSelect={() => updateSet({ fangs: option.id === 'yes' })}
                          />
                        ))}
                      </div>
                    </LookGroup>
                  )}
                  {catalog.cuts.length > 0 && (
                  <LookGroup
                    id="cut"
                    title="Cut"
                    summary={label(CUTS, setOptions.cut)}
                    collapsible={compactLook}
                    open={lookOpen === 'cut'}
                    onToggle={toggleLookGroup}
                  >
                    <div className="option-grid option-grid--two option-grid--switch">
                      {catalog.cuts.map((cut) => (
                        <OptionCard
                          key={cut.id}
                          label={cut.label}
                          detail={cut.detail}
                          hint={hints.cut(cut.id)}
                          image={cut.image}
                          selected={setOptions.cut === cut.id}
                          onSelect={() => updateSet({ cut: cut.id })}
                        />
                      ))}
                    </div>
                  </LookGroup>
                  )}
                </>
              )}

              {step === 'vision' && (
                <>
                {catalog.inscriptionStyles.length > 0 && (
                <fieldset className="control-group">
                  <legend>Initials or text <em className="legend-optional">Optional</em></legend>
                  <InscriptionEditor
                    drafts={placedDrafts}
                    onChange={(drafts) => setInscriptionDrafts(unplaceDrafts(drafts))}
                    picking={inscriptionPicking}
                    onPicking={setInscriptionPicking}
                    styles={catalog.inscriptionStyles}
                    hint={hints.inscription}
                    rows={[0, 1].filter((row) => selectedTeeth.some((index) => Math.floor(index / 16) === row))}
                  />
                </fieldset>
                )}
                {catalog.vision && (
                <fieldset className="control-group">
                  <legend>Your idea <em className="legend-optional">Optional</em></legend>
                  <textarea
                    className="vision-input"
                    value={setOptions.vision}
                    onChange={(event) => updateSet({ vision: event.target.value.slice(0, VISION_MAX) })}
                    placeholder={teethDesigns.some((tooth) => tooth.type === 'photo')
                      ? "Describe the photo placement, e.g. my daughter's portrait across the front two"
                      : 'A skyline, a pattern, a vibe…'}
                    rows={4}
                    maxLength={VISION_MAX}
                  />
                  <small className="field-hint">{setOptions.vision.length}/{VISION_MAX}</small>
                  {inspiration ? (
                    <div className="inspiration-preview">
                      <img src={inspiration} alt="Your reference upload" />
                      <span>{teethDesigns.some((tooth) => tooth.type === 'photo') ? 'Photo for your grillz' : 'Inspiration image'}</span>
                      <button type="button" onClick={() => setInspiration(null)} aria-label="Remove image"><X size={15} /></button>
                    </div>
                  ) : (
                    <label className="upload-button">
                      <ImagePlus size={16} />
                      {teethDesigns.some((tooth) => tooth.type === 'photo') ? 'Upload the photo for your grillz' : 'Upload inspiration (photo or screenshot)'}
                      <input type="file" accept="image/*" onChange={handleInspiration} />
                    </label>
                  )}
                  {inspirationError && <div className="inline-note" role="alert">{inspirationError}</div>}
                </fieldset>
                )}
                </>
              )}

              {step === 'photo' && (
                <>
                  <div className="review-hero">
                    <div>
                      <strong>Custom {selectedTeeth.length}-tooth set</strong>
                      <span>{designLines.join(' · ')}</span>
                    </div>
                    <nav className="review-edit" aria-label="Change your design">
                      <span>Edit</span>
                      {steps.filter((id) => id !== 'photo').map((id) => (
                        <button key={id} type="button" onClick={() => goTo(id)}>{STEP_LABELS[id]}</button>
                      ))}
                    </nav>
                    <div className="design-link">
                      <button className="text-button text-button--left" type="button" onClick={() => void copyDesignLink()}>
                        <Link2 size={14} /> {linkState?.status === 'copied' ? 'Link copied' : 'Copy link to this design'}
                      </button>
                      {linkState?.status === 'manual' && (
                        <input
                          className="design-link__field"
                          readOnly
                          value={linkState.link}
                          aria-label="Link to this design"
                          onFocus={(event) => event.currentTarget.select()}
                          ref={(node) => node?.select()}
                        />
                      )}
                    </div>
                  </div>

                  {molds.length > 0 && (
                    <fieldset className="control-group">
                      <legend>How we get your fit</legend>
                      <div className="choice-list">
                        {molds.map((id) => {
                          const option = catalog.molds.find((mold) => mold.id === id)!;
                          const Icon = MOLD_ICONS[option.id];
                          const fee = tenant.config.pricing.molds?.[option.id] ?? 0;
                          return (
                            <button
                              key={option.id}
                              className={setOptions.mold === option.id ? 'choice-row choice-row--selected' : 'choice-row'}
                              type="button"
                              role="radio"
                              aria-checked={setOptions.mold === option.id}
                              onClick={() => updateSet({ mold: option.id })}
                            >
                              <Icon size={17} />
                              <span><strong>{option.label}</strong><small>{[option.detail, fee ? hints.extra(fee) : null].filter(Boolean).join(' · ')}</small></span>
                              <span className="radio-indicator">{setOptions.mold === option.id && <span />}</span>
                            </button>
                          );
                        })}
                      </div>
                    </fieldset>
                  )}
                  {(tenant.config.catalog.addOns ?? []).length > 0 && (
                    <fieldset className="control-group">
                      <legend>Add-ons <em className="legend-optional">Optional</em></legend>
                      <div className="choice-list">
                        {(tenant.config.catalog.addOns ?? []).map((addOn) => {
                          const on = (setOptions.addOns ?? []).includes(addOn.id);
                          const hint = hints.extra(addOn.price, addOn.per === 'tooth');
                          return (
                            <button
                              key={addOn.id}
                              className={on ? 'choice-row choice-row--selected' : 'choice-row'}
                              type="button"
                              role="checkbox"
                              aria-checked={on}
                              onClick={() => updateSet({ addOns: on ? (setOptions.addOns ?? []).filter((id) => id !== addOn.id) : [...(setOptions.addOns ?? []), addOn.id] })}
                            >
                              <Plus size={17} />
                              <span><strong>{addOn.label}</strong>{(addOn.detail || hint) && <small>{[addOn.detail, hint].filter(Boolean).join(' · ')}</small>}</span>
                              <span className="check-indicator">{on && <Check size={13} />}</span>
                            </button>
                          );
                        })}
                      </div>
                    </fieldset>
                  )}

                  {!priceHidden && (
                    <details className="review-breakdown">
                      <summary>See the price breakdown</summary>
                      <dl className="review-list">
                        {pricing.lines.map((line) => (
                          <div key={line.label}><dt>{line.label}</dt><dd>{formatPrice(line.amount)}</dd></div>
                        ))}
                      </dl>
                    </details>
                  )}
                  {volumeHintList.map((hint) => (
                    <p key={hint.key} className="inline-note">
                      {hint.more} more {hint.label} {hint.more === 1 ? 'tooth' : 'teeth'} → −${hint.saving}/tooth
                    </p>
                  ))}
                  {tenant.promos && (
                    <PromoField
                      shop={tenant.slug}
                      applied={promo}
                      minOrder={pricing.promo && !pricing.promo.amount ? pricing.promo.minOrder : undefined}
                      locked={Boolean(lead)}
                      formatPrice={formatPrice}
                      onChange={setPromo}
                    />
                  )}
                  <div className="total-row">
                    <span>{priceHidden ? 'Price' : 'Estimated total'}</span>
                    <strong>{priceHidden ? `Confirmed by ${brand.name}` : totalText(totalCost)}</strong>
                  </div>

                  <LeadCapture
                    renderStatus={render.status}
                    renderImage={render.image}
                    renderPreview={render.preview}
                    lead={lead}
                    designLines={designLines}
                    total={priceHidden ? 'Price on request' : totalText(totalCost)}
                    demo={tenant.demo}
                    shopName={brand.name}
                    onSubmit={handleLeadSubmit}
                    onShowPhoto={() => setShowPhoto(true)}
                  />

                  {lead && takesPhotos && render.status === 'idle' && (
                    <button className="secondary-button" type="button" onClick={regenerate} disabled={render.rendersLeft === 0}>
                      Get a photo of this version
                    </button>
                  )}

                  {lead && !depositReached && (
                    <>
                      {deposit !== null && (tenant.demo || tenant.config.deposit.mode === 'link' || (tenant.config.deposit.mode === 'stripe' && receipt)) && (
                        <button className="primary-button" type="button" onClick={reserveDeposit} disabled={depositBusy}>
                          <CreditCard size={17} />
                          {priceHidden ? 'Hold your spot' : 'Reserve with deposit'}
                          <span>{formatPrice(deposit)}</span>
                        </button>
                      )}
                      {depositError && <p className="inline-note" role="alert">{depositError}</p>}
                      {!tenant.demo && (deposit === null || tenant.config.deposit.mode === 'stripe') && (
                        <p className="fine-print">{brand.name} will reach out on {lead.contact} to confirm your design and next steps.</p>
                      )}
                    </>
                  )}

                  {depositReached && tenant.demo && (
                    <div className="deposit-note" role="status">
                      <Check size={18} />
                      <p>
                        Demo: on a live store this opens the jeweler&apos;s own checkout (Stripe or Shopify) for the{' '}
                        {formatPrice(deposit ?? 0)} deposit, with the design, photo and fit choice attached to the order.
                      </p>
                    </div>
                  )}

                  {tenant.demo && <p className="fine-print">Sample pricing shown. A jeweler sets their own prices, options and deposit.</p>}
                  {!tenant.demo && brand.poweredBy && (
                    <p className="powered-by">
                      Powered by <a href="https://vvslab.io/?utm_source=shop&utm_medium=powered_by" target="_blank" rel="noreferrer">VVS Lab</a>
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
          <div className={`panel-more${moreBelow && scrolledStep !== step ? ' panel-more--on' : ''}`} aria-hidden={!moreBelow}>
            {scrolledStep !== step && (
              <button
                type="button"
                className="panel-more__button"
                tabIndex={moreBelow ? 0 : -1}
                onClick={() => {
                  const el = panelScroll.current;
                  if (!el) return;
                  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                  el.scrollBy({ top: Math.round(el.clientHeight * 0.7), behavior: reduce ? 'auto' : 'smooth' });
                }}
              >
                More options <ChevronDown size={14} />
              </button>
            )}
          </div>
          </div>

          <footer className="panel-footer">
            <div className="panel-footer__total">
              <small>{priceHidden ? 'Price' : 'Total'}</small>
              <strong>{priceHidden ? 'On request' : totalText(totalCost)}</strong>
            </div>
            {prevStep && (
              <button className="icon-button" type="button" onClick={() => goTo(prevStep)} aria-label={`Back to ${STEP_LABELS[prevStep]}`}>
                <ChevronLeft size={18} />
              </button>
            )}
            {/* Happy with the defaults? Straight to the price, photo and send. */}
            {nextStep && nextStep !== 'photo' && selectedTeeth.length > 0 && (
              <button className="secondary-button panel-footer__review" type="button" onClick={() => goTo('photo')}>
                Review
              </button>
            )}
            {nextStep && (
              <button className="primary-button panel-footer__next" type="button" onClick={() => goTo(nextStep)} disabled={!selectedTeeth.length}>
                <span className="panel-footer__prefix">Next: </span>{STEP_LABELS[nextStep]}
                <ChevronRight size={17} />
              </button>
            )}
          </footer>
        </aside>
      </div>
      {undoReset && (
        <div className="undo-toast" role="status">
          <span>Design cleared</span>
          <button type="button" onClick={undoStartOver}>
            Undo
          </button>
        </div>
      )}
    </main>
  );
}

export default Configurator;
