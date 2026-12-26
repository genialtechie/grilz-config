import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { identifyShopper, trackAnalyticsEvent } from '../../lib/analytics';
import type { RootState } from '@react-three/fiber';
import { useTenant } from '../../lib/tenant/useTenant';
import { fontPairClass, themeStyle } from '../../lib/tenant/theme';
import { monogram } from '../../lib/tenant/monogram';
import { baseToothState } from '../../lib/hooks/useGrillzCustomization';
import { toothCustomization } from '../../lib/toothCustomization';
import { downscaleImage } from '../../lib/downscaleImage';
import { depositFor, displayTotal, volumeHints } from '../../lib/pricing';
import { randomizeDesign } from '../../lib/randomize';
import { hasDesignHash, saveDesign, startingDesign } from '../../lib/savedDesign';
import { describeBuild } from '../../lib/describe';
import { confirmPhoneCode, forgetPhone, freshPhoneToken, rememberedPhone, startPhoneCode } from '../../lib/phoneAuth';
import { METALS, SETTINGS, STYLES, VISION_MAX, groupTeeth as groupSpecTeeth, label, planMasks, type ToothDesign } from '../../lib/renderSpec';
import type { PhotoStill } from '../../lib/photoStage';
import type { Frame, ToothCustomization, ViewRequest } from '../../lib/types';
import type { AfterDraft, CreatorDesign } from './contract';
import { AfterFlow } from './after/AfterFlow';
import { contactError, phoneDigits, type ContactError } from './after/afterLogic';
import { isDepositReturn, rememberName, rememberedName } from './after/sentRecord';
import { AiPanel, type AiMessage, type AiStep } from './AiPanel';
import { BuildPanel, type BuildAct } from './BuildPanel';
import { JawIcon, SparkIcon, TapIcon, ToothIcon, TurnIcon, UndoIcon } from './icons';
import { QuickQuestion, type Bubble } from './QuickQuestion';
import { StartPanel } from './StartPanel';
import { inRestPose } from './restPose';
import { useGrab } from './useGrab';
import { loadable } from '../../lib/loadable';
import { HOLDER_POSTER } from '../../lib/poster';
import { ViewerPoster } from '../ViewerPoster';
import { canUndo, freshHistory, openPart, track, undo as undoStep, back as backStep, type History } from './history';
import { nextTurn } from './views';
import { nextQuestion, seemsStuck, QUIET_AFTER_CLOSE_MS, QUIET_AFTER_KEEP_MS, UNDO_MS, type QuestionId } from './guide';
import {
  PARTS,
  apply,
  blankDesign,
  buildPrice,
  canHaveFangs,
  counts,
  centredRun,
  charmTooth,
  cleanLetters,
  fromSnapshot,
  fromSpec,
  groupTeeth,
  livePicks,
  matchingGroup,
  money,
  offeredDesign,
  offeredGroups,
  placeCharm,
  price,
  quickStones,
  selectionWord,
  setOptions,
  setRange,
  shopBuilds,
  summary,
  takenRow,
  tapLetters,
  withLine,
  toSnapshot,
  toSpec,
  toggleTooth,
  toothName,
  type Design,
  type GroupId,
  type Line,
  type PartId,
} from './model';
import logoMark from './logo-mark.webp';
import '@fontsource/geist/400.css';
import '@fontsource/geist/500.css';
import '@fontsource/geist/600.css';
import './creator.css';

// Not React.lazy in Suspense: once a fallback has shown, React holds the finished screen back for up to
// 500 ms. The chunk starts downloading as soon as this one loads.
const CreatorStage = loadable(() => import('./CreatorStage'));
void CreatorStage.preload();
/** No teeth picked: a stable empty list, so the 3D view isn't handed a new array on every render. */
const NO_TEETH: number[] = [];

type Mode = 'door' | 'build' | 'ai' | 'after';
type Visited = Partial<Record<PartId, boolean>>;
/** What Undo in the bubble puts back. */
type Snap = { design: Design; visited: Visited; picks: number[] };

const PHONE_WIDTH = 900;
const CLOSED = { ins: false, ins2: false, idea: false, charm: false };
const NO_PICK: { on: boolean; line: Line; anchor: number | null } = { on: false, line: 0, anchor: null };
const TOP = 60;
const RESEND_SECONDS = 30;
const AI_LEFT_KEY = 'vvs-ai-left:';

/** In someone else's page (public/embed.js, or a plain iframe on a shop's site): the frame is the whole screen. */
const framed = (() => {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
})();
const reduced = () => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
const buzz = () => {
  try {
    navigator.vibrate?.(8);
  } catch {
    // no vibration here
  }
};
const readLeft = (phone: string | undefined): number | null => {
  if (!phone) return null;
  try {
    const v = localStorage.getItem(AI_LEFT_KEY + phoneDigits(phone));
    return v === null ? null : Number(v);
  } catch {
    return null;
  }
};
const writeLeft = (phone: string, left: number) => {
  try {
    localStorage.setItem(AI_LEFT_KEY + phoneDigits(phone), String(left));
  } catch {
    // private mode: the count lives on the server anyway
  }
};

/** The top bar's price: it counts to the new total. */
/** `quote`: part of the design is quoted by the shop (charms), on top of this total. */
function PriceChip({ total, text, hidden, quote }: { total: number; text: (n: number) => string; hidden: boolean; quote: boolean }) {
  const [shown, setShown] = useState(total);
  const from = useRef(total);
  useEffect(() => {
    if (reduced()) {
      setShown(total);
      from.current = total;
      return;
    }
    const start = performance.now();
    const a = from.current;
    let frame = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / 380);
      const v = Math.round(a + (total - a) * (1 - Math.pow(1 - k, 3)));
      setShown(v);
      from.current = v;
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [total]);
  if (hidden) return null;
  return (
    <div className="pill price only-build" aria-live="polite" aria-label={`Estimate ${text(total)}${quote ? ', plus a quote for your charms' : ''}`}>
      <span>
        {text(shown)}
        {quote && <em> + quote</em>}
      </span>
      <small>est.</small>
    </div>
  );
}

/**
 * The Grill Creator Lab, built into the app (signed off by the owner on Nov 17): the start page, the build
 * strip, Select teeth with the amber glow, the quick question, Undo, "Describe it", and the panels that
 * grow by their handles. After Done it hands the design to the after track's AfterFlow.
 */
export default function CreatorApp() {
  const tenant = useTenant();
  const shop = tenant;
  const { catalog, config } = tenant;
  const showPrices = config.pricing.display !== 'hidden';
  const priceText = useCallback((n: number) => displayTotal(config.pricing, n, money).text, [config.pricing]);
  const shopName = config.brand.name;

  // ---------- the design and where we are ----------
  const [start] = useState(() => startingDesign(tenant));
  const [design, setDesign] = useState<Design>(() => (start ? fromSnapshot(shop, start.snapshot) : blankDesign(shop)));
  const [waiting, setWaiting] = useState(Boolean(start && start.snapshot.teeth.length));
  const [mode, setModeState] = useState<Mode>('door');
  const [part, setPart] = useState<PartId>('teeth');
  const [visited, setVisited] = useState<Visited>({});
  const [picks, setPicks] = useState<number[]>([]);
  const [nav, setNav] = useState<PartId[]>([]);
  const [history, setHistory] = useState<History>(freshHistory);
  const [picked, setPicked] = useState<string | null>(null);
  const [extraOpen, setExtraOpen] = useState(CLOSED);
  /** Choosing the letters' teeth on the 3D (the old builder's first tap, last tap). */
  const [insPick, setInsPick] = useState(NO_PICK);
  const [photo, setPhoto] = useState<string | null>(null);
  const [inspo, setInspo] = useState<string | null>(null);
  const [after, setAfter] = useState<CreatorDesign | null>(null);
  /** The estimate after Done, where the fitting, extras and a promo code change it. */
  const [afterTotal, setAfterTotal] = useState<number | null>(null);
  /** Their extras, note and promo code on Your grill: "Keep editing" closes that screen, not what they chose. */
  const afterDraft = useRef<AfterDraft | null>(null);
  const builds = useMemo(() => shopBuilds(shop).map((build) => ({ build, price: showPrices ? buildPrice(shop, build) : '' })), [shop, showPrices]);
  const breakdown = useMemo(() => price(shop, design), [shop, design]);
  // The next set-price tier within reach ("4 more 14K teeth → −$50/tooth", MAG-216): live in the build strip, not just the engine.
  const volHints = useMemo(() => {
    const spec = toSpec(design);
    return spec ? volumeHints(config.pricing, spec.teeth) : [];
  }, [config.pricing, design]);
  // Charms the shop quotes: every total says so (owner, Nov 18).
  const quoted = Boolean(breakdown.quoted?.length) && config.pricing.display !== 'hidden';

  // ---------- the stage ----------
  const [startBig, setStartBig] = useState(false);
  const [trayBig, setTrayBig] = useState(false);
  const [selOpen, setSelOpen] = useState(false);
  const [jaw, setJaw] = useState(false);
  const [view, setView] = useState<ViewRequest | null>(null);
  const turnAt = useRef(0);
  const [frame, setFrame] = useState<Frame | null>(null);
  const [toast, setToast] = useState<{ text: string; at: number } | null>(null);
  const three = useRef<RootState | null>(null);

  // ---------- the guide ----------
  const [bubble, setBubble] = useState<Bubble | null>(null);
  const undoSnap = useRef<{ snap: Snap; back: QuestionId | null; ms: number } | null>(null);
  const qSnap = useRef<Snap | null>(null);
  const qWhere = useRef<'top' | 'bottom' | 'both'>('both');
  const lastTouch = useRef(performance.now());
  const quietUntil = useRef(0);

  // ---------- AI ----------
  const [ai, setAi] = useState<{ step: AiStep; from: 'door' | 'build'; text: string; picture: string | null; messages: AiMessage[]; busy: boolean; error: string }>({
    step: 'talk',
    from: 'door',
    text: '',
    picture: null,
    messages: [],
    busy: false,
    error: '',
  });
  const [verified, setVerified] = useState(() => rememberedPhone());
  const [left, setLeft] = useState<number | null>(() => readLeft(rememberedPhone()?.phone));
  const [contact, setContact] = useState(() => ({ name: rememberedName(), phone: '' }));
  const [contactErr, setContactErr] = useState<ContactError | null>(null);
  const [code, setCode] = useState('');
  const [codeErr, setCodeErr] = useState('');
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [ideaWords, setIdeaWords] = useState<string[]>([]);
  const [ideaPicture, setIdeaPicture] = useState<string | null>(null);

  // ---------- roll a set in your budget (MAG-213) ----------
  const [rollBudget, setRollBudget] = useState('');
  const [rollMsg, setRollMsg] = useState<string | null>(null);

  // ---------- refs to measure ----------
  const root = useRef<HTMLDivElement | null>(null);
  const stage = useRef<HTMLElement | null>(null);
  const tray = useRef<HTMLElement | null>(null);
  const startPanel = useRef<HTMLDivElement | null>(null);
  const bubbleEl = useRef<HTMLDivElement | null>(null);
  const tools = useRef<HTMLDivElement | null>(null);
  const selBar = useRef<HTMLDivElement | null>(null);
  const selBtn = useRef<HTMLButtonElement | null>(null);
  const trayGrab = useGrab(tray, trayBig, setTrayBig, '.tgrab', '.thead');

  // A new visitor opens on the empty holder: its still shows until the model is drawn. A restored or
  // linked design has no still (it would flash the wrong set).
  const [stagePoster] = useState<string | null>(() => (start ? null : HOLDER_POSTER));
  const blank = design.teeth.length === 0;
  // The still is for a visitor who opened on the empty holder. Picking a preset before the model draws
  // doesn't take it away: the teeth appear over it, and the Scene fades it once the model is drawn.
  const [openedBlank] = useState(blank);
  const onReady = useCallback((state: RootState) => {
    three.current = state;
  }, []);
  const onStageError = useCallback((error: Error) => trackAnalyticsEvent('creator_3d_failed', { reason: error.message.slice(0, 200) }), []);
  const pk = useMemo(() => livePicks(design, picks), [design, picks]);
  const building = mode === 'build';
  const showSel = building && design.teeth.length > 0 && part !== 'teeth';

  const say = useCallback((text: string) => setToast({ text, at: Date.now() }), []);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3400);
    return () => window.clearTimeout(t);
  }, [toast]);

  const touch = useCallback(() => {
    lastTouch.current = performance.now();
  }, []);

  // ---------- opened ----------
  // The builder is a fixed app shell (mobile, Nov 30): while it is mounted the
  // document itself never scrolls, whatever the route behind it does. Restored
  // on unmount, so the landing page keeps its scroll.
  useEffect(() => {
    const root = document.documentElement;
    const overflow = root.style.overflow;
    const overscroll = root.style.overscrollBehavior;
    root.style.overflow = 'hidden';
    root.style.overscrollBehavior = 'none';
    return () => {
      root.style.overflow = overflow;
      root.style.overscrollBehavior = overscroll;
    };
  }, []);

  useEffect(() => {
    // A shopper who verified their phone on an earlier visit joins their profile before the first event.
    identifyShopper(rememberedPhone()?.token);
    trackAnalyticsEvent('creator_opened', { restored: start?.source ?? 'none', known_shopper: Boolean(rememberedPhone()) });
    // A shared link: take the design out of the address once it is read, so edits aren't confused with it.
    if (typeof window !== 'undefined' && hasDesignHash(window.location.hash)) {
      try {
        window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
      } catch {
        // some frames don't allow it
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Back from paying the deposit (?deposit=paid): straight to the after flow, which shows "Order started".
  useEffect(() => {
    if (!isDepositReturn()) return;
    const spec = toSpec(design) ?? { ...setOptions(design), teeth: [] };
    const total = price(shop, design).total;
    setAfter({ spec, summary: summary(design), total, deposit: depositFor(config.deposit, total, config.pricing.display), preview: '' });
    setWaiting(false);
    setMode('after');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the design on this device, per shop (the app's saved-design format).
  useEffect(() => {
    if (mode === 'door' && !waiting) return;
    const timer = window.setTimeout(() => saveDesign(tenant.slug, design.teeth.length ? toSnapshot(design) : null), 400);
    return () => window.clearTimeout(timer);
  }, [design, mode, waiting, tenant.slug]);

  // Undo: every change to the design while building is a step to go back to.
  useEffect(() => {
    if (mode !== 'build') return;
    setHistory((h) => track(h, JSON.stringify(design)));
  }, [design, mode]);

  const snap = (): Snap => ({ design, visited, picks });
  const unsnap = (s: Snap) => {
    setDesign(s.design);
    setVisited(s.visited);
    setPicks(s.picks);
  };

  const setMode = (m: Mode) => {
    setModeState(m);
    if (m !== 'build') {
      setPicks([]);
      setBubble(null);
      setSelOpen(false);
    }
  };

  // ---------- moving around ----------
  const startCreator = (d: Design, buildId: string | null) => {
    setDesign(d);
    setPicked(buildId);
    setHistory(freshHistory());
    setPart('teeth');
    setVisited({ teeth: true });
    setPicks([]);
    setNav([]);
    setExtraOpen(CLOSED);
    setInsPick(NO_PICK);
    setWaiting(false);
    setStartBig(false);
    // A new build: what they told the AI about the last one doesn't go to the shop with it.
    setIdeaWords([]);
    setIdeaPicture(null);
    // Nor does their inspiration photo. A rolled set starts from the design they had, so it keeps its idea.
    if (buildId || !d.teeth.length) setInspo(null);
    afterDraft.current = null;
    touch();
    setMode('build');
    trackAnalyticsEvent('creator_build_started', { build: buildId ?? 'empty', teeth: d.teeth.length });
  };
  const goDoor = () => {
    setSelOpen(false);
    setBubble(null);
    setWaiting(design.teeth.length > 0);
    setMode('door');
  };
  // "Roll a set in your budget" (MAG-213): the engine rolls a random set
  // inside the budget from what this shop sells, priced with the same engine
  // — the rolled total is exactly what the customer pays, and anything can be
  // tweaked after. The current design is the roll's starting point.
  const rollSet = () => {
    const budget = Math.floor(Number(rollBudget.replace(/[^0-9.]/g, '')));
    if (!Number.isFinite(budget) || budget <= 0) {
      setRollMsg('Enter a budget in whole dollars.');
      return;
    }
    const result = randomizeDesign(shop, budget, toSnapshot(design));
    if (!result.ok) {
      setRollMsg(`Nothing fits $${budget.toLocaleString()} here — the cheapest set is $${result.minTotal.toLocaleString()}.`);
      return;
    }
    setRollMsg(null);
    setRollBudget('');
    startCreator(fromSnapshot(shop, result.snapshot), null);
    say(`Rolled a set for $${result.total.toLocaleString()}. Tweak anything after.`);
  };
  const open = (p: PartId) => {
    if (bubble && !(bubble.kind === 'question' && (bubble.q === 'where' || bubble.q === 'many'))) setBubble(null);
    setNav((stack) => openPart(stack, part, p));
    setPart(p);
    setVisited((v) => ({ ...v, [p]: true }));
    setExtraOpen(CLOSED);
    setInsPick(NO_PICK);
    if (p === 'teeth') setPicks([]);
    setSelOpen(false);
  };
  const goBack = () => {
    const b = backStep(nav);
    if (!b.to) {
      goDoor();
      return;
    }
    setNav(b.stack);
    setPart(b.to);
    setVisited((v) => ({ ...v, [b.to!]: true }));
    if (b.to === 'teeth') setPicks([]);
  };

  const done = async () => {
    const spec = toSpec(design);
    if (!spec) return;
    let preview = '';
    let masks: CreatorDesign['masks'];
    let photo: PhotoStill | null = null;
    try {
      // The capture code comes with three.js, so it loads with the 3D, not with the panel.
      const { capturePreview, captureToothMask } = await import('../../lib/capturePreview');
      const { capturePhotoStill } = await import('../../lib/photoStage');
      if (three.current) {
        const state = three.current;
        inRestPose(state.scene, () => {
          preview = capturePreview(state, spec.teeth.map((t) => t.index), groupSpecTeeth(spec.teeth).length > 1);
          // The photo stage's still: the exact piece, posed and lit for the AI photo.
          try {
            photo = capturePhotoStill(state, spec.teeth.map((t) => t.index));
          } catch {
            photo = null;
          }
          // Only the photo made without a still uses masks: one per tooth group that differs (MAG-76). Each is slow to draw.
          if (!photo)
            masks = planMasks(spec).map((plan) => ({
              kind: plan.kind,
              indices: plan.indices,
              mask: captureToothMask(state, plan.indices, plan.kind === 'fangs' ? 90 : 0),
            }));
        });
        state.invalidate();
      }
    } catch {
      // no 3D (WebGL off): the design still goes on without a still
    }
    const total = breakdown.total;
    // What they typed comes first: the shop's copy is cut to length.
    const words = [design.idea.trim(), ...ideaWords].filter(Boolean).join(' / ');
    const picture = inspo ?? ideaPicture;
    setAfterTotal(null);
    setAfter({
      spec: { ...spec, vision: words.slice(0, VISION_MAX) },
      summary: summary(design),
      total,
      deposit: depositFor(config.deposit, total, config.pricing.display),
      preview,
      masks,
      photo,
      ...(words || picture ? { idea: { ...(words ? { words } : {}), ...(picture ? { picture } : {}) } } : {}),
    });
    trackAnalyticsEvent('creator_done', { teeth: spec.teeth.length, total, seconds: Math.round(performance.now() / 1000) });
    setMode('after');
  };

  // ---------- choices in the panel ----------
  const fileToUrl = async (file: File | null, max = 900) => (file ? downscaleImage(file, max).catch(() => null) : null);

  const act = (a: BuildAct) => {
    touch();
    if (a.type !== 'open' && a.type !== 'back' && a.type !== 'next' && bubble && !(bubble.kind === 'question' && (bubble.q === 'where' || bubble.q === 'many'))) setBubble(null);
    const targets = pk.length ? pk : design.teeth;
    switch (a.type) {
      case 'open':
        open(a.part);
        return;
      case 'back':
        goBack();
        return;
      case 'next': {
        const i = PARTS.findIndex((p) => p.id === part);
        if (PARTS[i + 1]) open(PARTS[i + 1].id);
        return;
      }
      case 'done':
        void done();
        return;
      case 'choice':
        buzz();
        setDesign(apply(shop, design, targets, a.choice, !pk.length));
        return;
      case 'set':
        buzz();
        setDesign(setRange(design, a.top, a.bottom));
        setPicked(null);
        return;
      case 'count': {
        const [t, b] = counts(design);
        const top = a.row === 'top' ? t + a.by : t;
        const bottom = a.row === 'bottom' ? b + a.by : b;
        setDesign(setRange(design, Math.max(0, Math.min(16, top)), Math.max(0, Math.min(16, bottom))));
        setPicked(null);
        return;
      }
      case 'fangs': {
        const on = !design.fangs;
        setDesign({ ...design, fangs: on });
        if (on && !canHaveFangs(design)) say('Fangs sit on the upper canines. Add 6 top teeth or more to see them.');
        return;
      }
      case 'perm': {
        const other = catalog.cuts.find((c) => c.id !== 'permanent')?.id ?? 'deep';
        setDesign({ ...design, cut: design.cut === 'permanent' ? other : 'permanent' });
        return;
      }
      case 'ins-toggle':
        setInsPick(NO_PICK);
        if (extraOpen.ins || design.initials.text || design.second.text) {
          setExtraOpen((o) => ({ ...o, ins: false, ins2: false }));
          setDesign(withLine(withLine(design, 0, { text: '', teeth: [] }), 1, { text: '', teeth: [] }));
        } else setExtraOpen((o) => ({ ...o, ins: true }));
        return;
      case 'ins2-toggle':
        setInsPick(NO_PICK);
        if (extraOpen.ins2 || design.second.text) {
          setExtraOpen((o) => ({ ...o, ins2: false }));
          setDesign(withLine(design, 1, { text: '', teeth: [] }));
        } else {
          // The second line starts in the first one's lettering and finish.
          setExtraOpen((o) => ({ ...o, ins2: true }));
          setDesign(withLine(design, 1, { text: '', teeth: [], font: design.initials.font, style: design.initials.style, enamel: design.initials.enamel }));
        }
        return;
      case 'ins-text':
        setDesign(withLine(design, a.line, { text: cleanLetters(a.text) }));
        return;
      case 'ins-style':
        setDesign(withLine(design, a.line, { style: a.style }));
        return;
      case 'ins-font':
        setDesign(withLine(design, a.line, { font: a.font }));
        return;
      case 'ins-enamel':
        setDesign(withLine(design, a.line, { enamel: a.enamel }));
        return;
      case 'ins-place':
        setInsPick(NO_PICK);
        setDesign(withLine(design, a.line, { teeth: centredRun(design, a.row, a.count) }));
        return;
      case 'ins-pick':
        setInsPick((p) => (p.on && p.line === a.line ? NO_PICK : { on: true, line: a.line, anchor: null }));
        setPicks([]);
        return;
      case 'charm-toggle':
        if (extraOpen.charm || Object.keys(design.charms).length) {
          setExtraOpen((o) => ({ ...o, charm: false }));
          setDesign({ ...design, charms: {} });
        } else setExtraOpen((o) => ({ ...o, charm: true }));
        return;
      case 'charm': {
        buzz();
        // No tooth picked: the charm goes on the first front tooth without one, which stays picked (the lab's rule).
        let on = pk;
        if (!on.length) {
          const k = charmTooth(design);
          if (k === null) return;
          on = [k];
          setPicks(on);
        }
        setDesign(placeCharm(design, on, a.id));
        return;
      }
      case 'idea-toggle':
        if (extraOpen.idea || design.idea.trim() || inspo) {
          setExtraOpen((o) => ({ ...o, idea: false }));
          setDesign({ ...design, idea: '' });
          setInspo(null);
        } else setExtraOpen((o) => ({ ...o, idea: true }));
        return;
      case 'idea':
        setDesign({ ...design, idea: a.text.slice(0, 400) });
        return;
      case 'photo':
        void fileToUrl(a.file, 1200).then((url) => url && setPhoto(url));
        return;
      case 'inspo':
        void fileToUrl(a.file).then((url) => url && setInspo(url));
        return;
    }
  };

  // A tap on the 3D (the lab's G.tap).
  const onTap = (k: number) => {
    touch();
    if (mode !== 'build') return;
    if (part === 'teeth') {
      const next = toggleTooth(design, k);
      setDesign(next);
      setPicked(null);
      setVisited((v) => ({ ...v, teeth: true }));
      buzz();
      if (bubble?.kind === 'question' && next.teeth.length) setBubble(null);
      return;
    }
    if (!design.teeth.includes(k)) {
      say('That tooth isn’t in your build. Add it in Teeth.');
      return;
    }
    if (part === 'extras' && insPick.on) {
      buzz();
      // The second line keeps to the row the first one isn't on.
      const taken = takenRow(design, insPick.line);
      if (taken !== null && (k < 16 ? 0 : 1) === taken) {
        say(`Your first letters are on the ${taken ? 'bottom' : 'top'} row. Tap a tooth on the ${taken ? 'top' : 'bottom'} row.`);
        return;
      }
      const t = tapLetters(design, insPick.anchor, k);
      setDesign(withLine(design, insPick.line, { teeth: t.teeth }));
      setInsPick(t.anchor === null ? NO_PICK : { on: true, line: insPick.line, anchor: t.anchor });
      return;
    }
    buzz();
    setPicks((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...livePicks(design, p), k]));
  };
  const onMissTap = () => {
    touch();
    if (mode === 'build' && part !== 'teeth') setPicks([]);
  };
  // The 3D view gets these two as fixed functions that call the latest handler, so a render here doesn't re-render it.
  const latestTap = useRef(onTap);
  latestTap.current = onTap;
  const latestMiss = useRef(onMissTap);
  latestMiss.current = onMissTap;
  const stageTap = useCallback((k: number) => latestTap.current(k), []);
  const stageMiss = useCallback(() => latestMiss.current(), []);

  const pickGroup = (g: GroupId | 'all') => {
    touch();
    setPicks(g === 'all' ? [] : groupTeeth(design.teeth, g));
    setSelOpen(false);
  };

  const doUndo = () => {
    touch();
    buzz();
    const u = undoStep(history);
    if (!u) return;
    const d = JSON.parse(u.design) as Design;
    setHistory(u.history);
    setDesign(d);
    setPicks((p) => p.filter((k) => d.teeth.includes(k)));
    setPicked(null);
    setBubble(null);
    say('Undone');
  };

  // ---------- the quick question ----------
  const QUESTIONS: Record<QuestionId, { title: string; answers: { id: string; label: string; more?: boolean }[] }> = useMemo(() => {
    const sells = <T extends { id: string }>(list: readonly T[], ids: string[]) => ids.filter((id) => list.some((x) => x.id === id));
    return {
      where: { title: 'Top, bottom or both?', answers: [{ id: 'top', label: 'Top' }, { id: 'bottom', label: 'Bottom' }, { id: 'both', label: 'Both' }] },
      many: { title: 'How many teeth?', answers: ['2', '4', '6', '8'].map((n) => ({ id: n, label: n })).concat([{ id: '16', label: 'All 16' }]) },
      metal: {
        title: 'Which metal?',
        answers: [...sells(catalog.metals, ['yellow', 'white', 'rose']).map((id) => ({ id, label: label(METALS, id) })), { id: 'more', label: 'More metals', more: true }],
      },
      finish: {
        title: 'Which finish?',
        answers: [...sells(catalog.styles, ['solid', 'diamond-cut', 'diamond-dust']).map((id) => ({ id, label: label(STYLES, id) })), { id: 'more', label: 'More finishes', more: true }],
      },
      stones: {
        title: 'Add stones?',
        answers: [
          { id: 'none', label: 'No stones' },
          ...(catalog.types.some((t) => t.id === 'iced') ? sells(catalog.settings, ['honeycomb', 'mosaic']).map((id) => ({ id, label: label(SETTINGS, id) })) : []),
          { id: 'more', label: 'More', more: true },
        ],
      },
      extras: {
        title: 'Anything extra?',
        answers: [...(catalog.fangs ? [{ id: 'fangs', label: 'Fangs' }] : []), ...(catalog.inscriptionStyles.length ? [{ id: 'ins', label: 'Initials' }] : []), { id: 'no', label: 'No extras' }],
      },
      happy: { title: 'Happy with it?', answers: [{ id: 'done', label: 'Done' }, { id: 'keep', label: 'Keep editing' }] },
    };
  }, [catalog]);

  const ask = (q: QuestionId) => setBubble({ kind: 'question', q, ...QUESTIONS[q] });
  const showUndo = (text: string, before: Snap, backTo: QuestionId | null, who = 'Changed', ms = UNDO_MS) => {
    undoSnap.current = { snap: before, back: backTo, ms };
    setBubble({ kind: 'undo', who, text });
  };

  // Seems stuck? Checked every second while building.
  const stuckState = useRef({ mode, bubble, hasTeeth: design.teeth.length > 0, trayBig, visited });
  stuckState.current = { mode, bubble, hasTeeth: design.teeth.length > 0, trayBig, visited };
  useEffect(() => {
    const id = window.setInterval(() => {
      const s = stuckState.current;
      if (seemsStuck({ building: s.mode === 'build', bubbleOpen: Boolean(s.bubble), now: performance.now(), quietUntil: quietUntil.current, lastTouch: lastTouch.current, hasTeeth: s.hasTeeth, panelBig: s.trayBig }))
        setBubble({ kind: 'question', q: nextQuestion(s.hasTeeth, s.visited), ...QUESTIONS[nextQuestion(s.hasTeeth, s.visited)] });
    }, 1000);
    return () => window.clearInterval(id);
  }, [QUESTIONS]);

  // "Changed … Undo" goes after a few seconds.
  useEffect(() => {
    if (bubble?.kind !== 'undo') return;
    const t = window.setTimeout(() => {
      setBubble(null);
      touch();
    }, undoSnap.current?.ms ?? UNDO_MS);
    return () => window.clearTimeout(t);
  }, [bubble, touch]);

  const scopeWords = () => (pk.length ? (pk.length === 1 ? `the ${toothName(pk[0])}` : `the ${pk.length} teeth you picked`) : `all ${design.teeth.length} teeth`);
  const teethWords = (d: Design) => {
    const [t, b] = counts(d);
    return `${t && b ? `${t} top and ${b} bottom teeth` : t ? `${t} top teeth` : `${b} bottom teeth`} picked`;
  };

  const answer = (v: string) => {
    touch();
    buzz();
    if (!bubble || bubble.kind !== 'question') return;
    const q = bubble.q;
    setBubble(null);
    const before = q === 'many' && qSnap.current ? qSnap.current : snap();
    const targets = pk.length ? pk : design.teeth;
    const whole = !pk.length;
    const paintAll = (patch: (t: ToothDesign) => ToothDesign) => {
      const designs = { ...design.designs };
      targets.forEach((k) => {
        designs[k] = offeredDesign(shop, patch(designs[k])) ?? designs[k];
      });
      return { ...design, designs, base: whole ? offeredDesign(shop, patch(design.base)) ?? design.base : design.base };
    };
    if (q === 'where') {
      qSnap.current = before;
      qWhere.current = v as 'top' | 'bottom' | 'both';
      setDesign(setRange(design, v === 'bottom' ? 0 : 6, v === 'top' ? 0 : 6));
      ask('many');
      return;
    }
    if (q === 'many') {
      const n = Number(v);
      const next = setRange(design, qWhere.current === 'bottom' ? 0 : n, qWhere.current === 'top' ? 0 : n);
      setDesign(next);
      setVisited((x) => ({ ...x, teeth: true }));
      setPart('teeth');
      qSnap.current = null;
      showUndo(teethWords(next), before, 'where');
      return;
    }
    if (v === 'more') {
      open(q as PartId);
      return;
    }
    let msg = '';
    let next = design;
    if (q === 'metal') {
      msg = `${label(METALS, v)} on ${scopeWords()}`;
      next = paintAll((t) => ({ ...t, metal: v as ToothDesign['metal'] }));
    }
    if (q === 'finish') {
      msg = `${label(STYLES, v)} on ${scopeWords()}`;
      next = paintAll((t) => ({ ...t, style: v as ToothDesign['style'], type: 'plain' }));
    }
    if (q === 'stones') {
      msg = v === 'none' ? `No stones on ${scopeWords()}` : `${label(SETTINGS, v)} stones on ${scopeWords()}`;
      next = paintAll((t) => (v === 'none' ? { ...t, type: 'plain' } : quickStones(t, v as ToothDesign['setting'])));
    }
    if (q === 'extras') {
      if (v === 'fangs') {
        next = { ...design, fangs: true };
        msg = 'Fangs added';
      }
      if (v === 'ins') {
        open('extras');
        setExtraOpen({ ...CLOSED, ins: true });
        return;
      }
    }
    if (q === 'happy') {
      if (v === 'done') {
        void done();
        return;
      }
      quietUntil.current = performance.now() + QUIET_AFTER_KEEP_MS;
    }
    if (q !== 'happy') setVisited((x) => ({ ...x, [q]: true }));
    setDesign(next);
    if (msg) showUndo(msg, before, q);
  };
  const closeBubble = () => {
    touch();
    setBubble(null);
    quietUntil.current = performance.now() + QUIET_AFTER_CLOSE_MS;
  };
  const undoBubble = () => {
    touch();
    buzz();
    const u = undoSnap.current;
    setBubble(null);
    if (!u) return;
    unsnap(u.snap);
    // Undoing an answer brings its question back.
    if (u.back) ask(u.back);
  };

  // ---------- AI ----------
  const known = Boolean(verified);
  const openAI = (from: 'door' | 'build', text?: string) => {
    setAi((a) => ({ ...a, from, step: 'talk', error: '', ...(text !== undefined ? { text } : {}) }));
    setBubble(null);
    setSelOpen(false);
    setMode('ai');
  };
  const leaveAI = () => {
    if (ai.from === 'build') setMode('build');
    else goDoor();
  };
  const aiPicture = (file: File | null) => {
    if (!file) {
      setAi((a) => ({ ...a, picture: null }));
      return;
    }
    void fileToUrl(file).then((url) => url && setAi((a) => ({ ...a, picture: url, error: '' })));
  };

  // What is on screen when the AI answers: they can leave its screen and carry on while it works.
  const latest = useRef({ design, visited, picks, mode });
  latest.current = { design, visited, picks, mode };
  /** A code or a build is being asked for: set at once, where `ai.busy` waits for a render. */
  const asking = useRef(false);
  /** Counts "start over": an answer for the design before it is dropped. */
  const aiRun = useRef(0);

  const runAI = async (token: string, phone: string, from: 'door' | 'build') => {
    const text = ai.text.trim();
    const pic = ai.picture;
    const fromStart = from === 'door';
    const run = aiRun.current;
    setAi((a) => ({ ...a, busy: true, error: '', step: 'talk' }));
    const result = await describeBuild({ tenant: tenant.slug, words: text || undefined, picture: pic ?? undefined, phoneToken: token, current: fromStart ? undefined : toSpec(design) ?? undefined });
    if (!result.ok) {
      if (result.code === 'no_builds_left') {
        setLeft(0);
        writeLeft(phone, 0);
      }
      if (result.code === 'unverified') {
        // A stale phone proof: forget it and ask for a new code.
        forgetPhone();
        setVerified(null);
        setAi((a) => ({ ...a, busy: false, step: 'contact' }));
        return;
      }
      setAi((a) => ({ ...a, busy: false, error: result.code === 'no_builds_left' ? '' : result.error }));
      trackAnalyticsEvent('creator_ai_failed', { code: result.code });
      return;
    }
    setLeft(result.buildsLeft);
    writeLeft(phone, result.buildsLeft);
    const now = latest.current;
    // They finished, or started over, while it worked: that design and what they typed after it stay.
    if (now.mode === 'after' || run !== aiRun.current) {
      setAi((a) => ({ ...a, busy: false }));
      return;
    }
    // MAG-211: an AI build undoes to the build it replaces, as it is when the answer
    // lands (from the start page: the one waiting there, or a blank set) — the undo
    // stack and the "AI built it" bubble both restore `before`.
    const wasBuilding = now.mode === 'build';
    const before: Snap = now.design.teeth.length || !fromStart ? { design: now.design, visited: now.visited, picks: now.picks } : { design: blankDesign(shop), visited: {}, picks: [] };
    const next = fromSpec(shop, result.spec, fromStart ? blankDesign(shop) : now.design);
    const note = result.note.replace(/^Built (it|the closest match)[.:]?\s*/i, '').trim();
    const [t, b] = counts(next);
    const allIced = next.teeth.every((k) => next.designs[k].type === 'iced');
    // From the start page it's a new build: the words for the last one go.
    if (text || fromStart) setIdeaWords((w) => [...(fromStart ? [] : w), ...(text ? [text] : [])]);
    if (pic || fromStart) setIdeaPicture(pic);
    if (fromStart) afterDraft.current = null;
    if (fromStart && !wasBuilding) {
      // Seed the undo stack with what the AI build replaces, so the tracking
      // effect (a design change in build mode) pushes it onto `past` and the
      // Undo tool steps back over the AI build to it.
      setHistory({ past: [], last: JSON.stringify(before.design) });
      setNav([]);
      // The last build's photo would go to the shop in place of the one the AI built from.
      setInspo(null);
    }
    setAi((a) => ({
      ...a,
      busy: false,
      text: '',
      picture: null,
      from: 'build',
      messages: [...a.messages, { me: text || 'A picture', picture: pic, title: result.closest ? 'Built the closest match' : 'Built it', hint: [summary(next), ...(note ? [note] : [])], set: { top: t, bottom: b, kind: allIced ? 'iced' : 'gold' } }],
    }));
    setDesign(next);
    setPicked(null);
    // Already back in the builder: they stay on the part they have open.
    if (!wasBuilding) {
      setPart('teeth');
      setPicks([]);
    }
    setVisited((v) => ({ ...v, teeth: true }));
    setWaiting(false);
    touch();
    setMode('build');
    showUndo(`${summary(next)}${note ? `. ${note.split(/(?<=\.)\s/)[0]}` : ''}`, before, null, 'AI built it', 10000);
    trackAnalyticsEvent('creator_ai_built', { closest: result.closest, left: result.buildsLeft, picture: Boolean(pic) });
  };

  const aiSend = async (from: 'door' | 'build' = ai.from) => {
    touch();
    if (asking.current || (!ai.text.trim() && !ai.picture)) return;
    if (verified) {
      if (left === 0) return;
      asking.current = true;
      setAi((a) => ({ ...a, busy: true, error: '' }));
      try {
        const token = await freshPhoneToken();
        await runAI(token ?? verified.token, verified.phone, from);
      } finally {
        asking.current = false;
      }
      return;
    }
    setContactErr(null);
    setAi((a) => ({ ...a, from, step: 'contact', error: '' }));
  };
  const sendCode = async (again = false) => {
    if (asking.current) return;
    const e = contactError(contact);
    setContactErr(e);
    if (e) {
      document.getElementById(e.field === 'name' ? 'aname' : 'aphone')?.focus();
      return;
    }
    asking.current = true;
    setAi((a) => ({ ...a, busy: true, error: '' }));
    setCodeErr('');
    const r = await startPhoneCode(phoneDigits(contact.phone));
    asking.current = false;
    // The code screen shows its own error, so a new code that couldn't be sent says so there.
    setAi((a) => ({ ...a, busy: false, ...(r.ok ? { step: 'code' as const } : again ? {} : { error: r.error }) }));
    if (!r.ok && again) setCodeErr(r.error);
    if (r.ok) {
      setCode('');
      setCodeErr('');
      setResendAt(Date.now() + RESEND_SECONDS * 1000);
      if (again) say('A new code is on its way.');
    }
  };
  const enterCode = async (value: string) => {
    setCode(value);
    setCodeErr('');
    if (value.length < 6 || asking.current) return;
    asking.current = true;
    setAi((a) => ({ ...a, busy: true }));
    const r = await confirmPhoneCode(phoneDigits(contact.phone), value);
    if (!r.ok) {
      asking.current = false;
      setAi((a) => ({ ...a, busy: false }));
      setCodeErr(r.error);
      return;
    }
    const v = { phone: r.phone, token: r.token };
    trackAnalyticsEvent('creator_phone_verified', { where: 'ai' });
    setVerified(v);
    setLeft(readLeft(r.phone));
    rememberName(contact.name);
    await runAI(r.token, r.phone, ai.from).finally(() => (asking.current = false));
  };
  useEffect(() => {
    if (ai.step !== 'code' || mode !== 'ai') return;
    const id = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [ai.step, mode]);

  // ---------- where the piece goes: the free part of the stage ----------
  const layout = useCallback(() => {
    const st = stage.current?.getBoundingClientRect();
    if (!st) return;
    const W = st.width;
    const H = st.height;
    const phone = W < PHONE_WIDTH;
    let next: Frame;
    if (mode === 'door') {
      const r = startPanel.current?.getBoundingClientRect();
      next = { top: TOP, bottom: Math.max(TOP + 140, (r ? r.top - st.top : H * 0.6) - 6), left: 0, right: W };
    } else {
      const t = tray.current?.getBoundingClientRect();
      // Select teeth: bottom right above the panel on a phone; beside the tools on a computer (above them when there's no room).
      const bar = selBar.current;
      if (bar && showSel && t) {
        if (phone) {
          bar.style.left = '';
          bar.style.bottom = `${Math.round(st.bottom - t.top + 12)}px`;
          root.current?.removeAttribute('data-selrow');
        } else {
          const tl = tools.current?.getBoundingClientRect();
          const w = selBtn.current?.offsetWidth ?? 140;
          if (tl && tl.right + 6 + w <= t.left - 16) {
            bar.style.left = `${Math.round(tl.right - st.left + 6)}px`;
            bar.style.bottom = `${Math.round(st.bottom - tl.bottom)}px`;
          } else if (tl) {
            bar.style.left = `${Math.round(tl.left - st.left)}px`;
            bar.style.bottom = `${Math.round(st.bottom - tl.top + 8)}px`;
          }
        }
      }
      // The bubble sits just above the panel on a phone, never over the piece.
      const bub = bubbleEl.current;
      if (bub && t) bub.style.bottom = phone ? `${Math.round(st.bottom - t.top + 10)}px` : '';
      if (!t) next = { top: TOP, bottom: H * 0.62, left: 0, right: W };
      else if (!phone) next = { top: TOP, bottom: H - (showSel ? 64 : 24), left: 0, right: t.left - st.left - 8 };
      else {
        let limit = t.top;
        if (bub) limit = Math.min(limit, bub.getBoundingClientRect().top);
        if (showSel && selBtn.current) limit = Math.min(limit, selBtn.current.getBoundingClientRect().top);
        next = { top: TOP, bottom: Math.max(TOP + 110, limit - st.top - 6), left: 0, right: W };
      }
    }
    setFrame((f) => (f && Math.abs(f.top - next.top) < 1 && Math.abs(f.bottom - next.bottom) < 1 && Math.abs(f.left - next.left) < 1 && Math.abs(f.right - next.right) < 1 ? f : next));
  }, [mode, showSel]);

  useLayoutEffect(() => {
    layout();
    const raf = requestAnimationFrame(layout);
    const later = window.setTimeout(layout, 450);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(later);
    };
  }, [layout, bubble, trayBig, startBig, part, ai.step, selOpen, design.teeth.length, waiting]);
  useEffect(() => {
    const ro = new ResizeObserver(() => layout());
    [stage.current, tray.current, startPanel.current].forEach((el) => el && ro.observe(el));
    window.addEventListener('resize', layout);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', layout);
    };
  }, [layout, mode]);

  // Select teeth closes on a tap anywhere else.
  useEffect(() => {
    if (!selOpen) return;
    const away = (event: PointerEvent) => {
      if (!(event.target as HTMLElement).closest('.seltool')) setSelOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [selOpen]);

  // ---------- the 3D's view of the design ----------
  const customizations = useMemo<ToothCustomization[]>(() => {
    const set3d = setOptions(design);
    return Array.from({ length: 32 }, (_, k) => (design.designs[k] && design.teeth.includes(k) ? toothCustomization(design.designs[k], set3d, k) : { ...baseToothState }));
  }, [design]);
  const inscriptions = useMemo(() => setOptions(design).inscriptions, [design]);
  const glowing = building && part !== 'teeth';

  const brand = config.brand;
  const own = tenant.demo;
  const hidden = config.pricing.display === 'hidden';
  const groups = offeredGroups(design.teeth);
  const groupHit = matchingGroup(design.teeth, pk);
  const resendIn = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const grabButton = (
    <button
      type="button"
      className="grab tgrab"
      aria-label={trayBig ? 'Show less' : 'Show more'}
      aria-expanded={trayBig}
      onClick={(event) => {
        if (event.detail === 0) trayGrab.resize(!trayBig);
      }}
    >
      <i />
    </button>
  );

  return (
    <div
      ref={root}
      className={own ? 'creator' : `creator shop ${fontPairClass(brand)}`}
      style={own ? undefined : themeStyle(brand)}
      data-mode={mode}
      data-framed={framed ? '' : undefined}
      data-empty={design.teeth.length ? undefined : ''}
      data-bub={bubble ? '' : undefined}
      data-change={showSel ? '' : undefined}
      onPointerDownCapture={touch}
      onKeyDownCapture={touch}
    >
      <section className="stage" ref={stage} aria-label="Grill creator">
          <CreatorStage
            customizations={customizations}
            selectedTeeth={glowing ? pk : NO_TEETH}
            isSelectionMode
            selectionLook={glowing ? 'glow' : 'none'}
            toggleToothSelection={stageTap}
            inscriptions={inscriptions}
            photoImage={photo}
            view={view}
            frame={frame}
            jawOpen={jaw}
            onMissTap={stageMiss}
            onUserControl={touch}
            onReady={onReady}
            onError={onStageError}
            poster={openedBlank ? stagePoster : null}
            fallback={openedBlank && stagePoster ? (
              <div className="viewer-canvas">
                <ViewerPoster src={stagePoster} frame={frame} placeholder />
              </div>
            ) : <div className="load">Setting the stage…</div>}
          />

        <header className="bar gut">
          {own ? (
            <Link className="mark own" to="/" aria-label="VVS Lab, home">
              <img className="vvs" src={logoMark} alt="" width="640" height="281" />
              <span>Lab</span>
            </Link>
          ) : (
            <button type="button" className="mark" aria-label={`${brand.name}, start page`} onClick={goDoor}>
              {brand.logo ? <img className="logo" src={brand.logo} alt="" /> : <i>{monogram(brand.name)}</i>}
              <span>{brand.name}</span>
            </button>
          )}
          <div className="bar-r">
            {(mode === 'build' || mode === 'after' || (mode === 'ai' && design.teeth.length > 0)) && <PriceChip total={mode === 'after' && afterTotal !== null ? afterTotal : breakdown.total} text={priceText} hidden={hidden} quote={quoted} />}
          </div>
        </header>
        <div className="pill toast" role="status" style={{ opacity: toast ? 1 : 0 }}>
          {toast?.text}
        </div>

        {building && (
          <div className="tools" ref={tools}>
            <button
              type="button"
              className="tool"
              aria-pressed={jaw}
              aria-label={jaw ? 'Close the mouth' : 'Open the mouth'}
              onClick={() => {
                touch();
                setJaw((o) => !o);
              }}
            >
              <JawIcon />
              <span>{jaw ? 'Close mouth' : 'Open mouth'}</span>
            </button>
            <button
              type="button"
              className="tool"
              aria-label="Turn the piece"
              onClick={() => {
                touch();
                const turned = nextTurn(turnAt.current);
                turnAt.current = turned.at;
                setView({ side: turned.side });
              }}
            >
              <TurnIcon />
              <span>Turn</span>
            </button>
            <button type="button" className="tool" disabled={!canUndo(history)} aria-label="Undo the last change" onClick={doUndo}>
              <UndoIcon />
              <span>Undo</span>
            </button>
            <button type="button" className="tool aibtn" aria-label="Describe it: AI builds the closest version" onClick={() => openAI('build')}>
              <SparkIcon />
              <span>Describe it</span>
            </button>
          </div>
        )}

        {showSel && (
          <div className="seltool" ref={selBar}>
            {selOpen && (
              <div className="selpop" id="selpop" role="group" aria-label="Which teeth your next choice changes">
                <div className="chips">
                  <button type="button" className="chip" aria-pressed={!pk.length} onClick={() => pickGroup('all')}>
                    Whole set
                  </button>
                  {groups.map((g) => (
                    <button type="button" key={g.id} className="chip" aria-pressed={groupHit === g.id} onClick={() => pickGroup(g.id)}>
                      {g.label}
                    </button>
                  ))}
                  {pk.length > 0 && !groupHit && (
                    <button type="button" className="chip" aria-pressed onClick={() => setSelOpen(false)}>
                      {pk.length} {pk.length === 1 ? 'tooth' : 'teeth'} picked
                    </button>
                  )}
                </div>
                <p className="selhint">
                  <TapIcon />
                  Or tap any tooth on the 3D to pick it.
                </p>
              </div>
            )}
            <button
              type="button"
              ref={selBtn}
              className="tool selbtn"
              aria-expanded={selOpen}
              aria-controls="selpop"
              onClick={() => {
                touch();
                setSelOpen((o) => !o);
              }}
            >
              <ToothIcon />
              <span>Select teeth</span>
              {pk.length > 0 && <b>{selectionWord(design.teeth, pk)}</b>}
            </button>
          </div>
        )}

        {mode === 'after' && frame && (
          // Where the studio photo develops (the after flow looks for this): the free part of the stage.
          <div className="after-spot" data-after-photo style={{ top: 0, left: frame.left, width: frame.right - frame.left, height: frame.bottom }} />
        )}

        {bubble && <QuickQuestion ref={bubbleEl} bubble={bubble} onAnswer={answer} onClose={closeBubble} onUndo={undoBubble} />}

        {mode === 'door' && (
          <StartPanel
            ref={startPanel}
            builds={builds}
            picked={picked}
            waiting={waiting && design.teeth.length ? summary(design) : null}
            big={startBig}
            setBig={setStartBig}
            aiText={ai.text}
            aiPicture={ai.picture}
            onAiText={(text) => setAi((a) => ({ ...a, text }))}
            onAiPicture={aiPicture}
            onAiSend={() => {
              openAI('door');
              void aiSend('door');
            }}
            rollBudget={rollBudget}
            rollMsg={rollMsg}
            onRollBudget={(value) => {
              setRollBudget(value);
              setRollMsg(null);
            }}
            onRoll={rollSet}
            onBuild={(id) => {
              const b = builds.find((x) => x.build.id === id);
              if (b) startCreator(b.build.design, id);
            }}
            onEmpty={() => startCreator(blankDesign(shop), null)}
            onContinue={() => {
              setWaiting(false);
              setVisited((v) => ({ teeth: true, ...v }));
              setMode('build');
            }}
          />
        )}

        {mode !== 'door' && (
          <aside className={trayBig ? 'tray big' : 'tray'} ref={tray} aria-label="Creator" onPointerDown={trayGrab.onPointerDown}>
            {mode === 'build' && (
              <BuildPanel
                shop={shop}
                design={design}
                picks={picks}
                part={part}
                visited={visited}
                open={extraOpen}
                insPick={insPick}
                photo={photo}
                inspo={inspo}
                showPrices={showPrices}
                totalText={`${priceText(breakdown.total)}${quoted ? ' + quote' : ''}`}
                volumeHints={volHints}
                grab={grabButton}
                act={act}
              />
            )}
            {mode === 'ai' && (
              <AiPanel
                step={ai.step}
                messages={ai.messages}
                text={ai.text}
                picture={ai.picture}
                busy={ai.busy}
                error={ai.error}
                known={known}
                left={left}
                shopName={shopName}
                name={contact.name}
                phone={contact.phone}
                contactError={contactErr}
                code={code}
                codeError={codeErr}
                resendIn={resendIn}
                grab={grabButton}
                onText={(text) => setAi((a) => ({ ...a, text }))}
                onPicture={aiPicture}
                onSend={() => void aiSend()}
                onBack={() => {
                  if (ai.step === 'talk' || (ai.from === 'door' && ai.step === 'contact')) leaveAI();
                  else setAi((a) => ({ ...a, step: 'talk' }));
                }}
                onHand={() => setMode('build')}
                onName={(name) => {
                  setContact((c) => ({ ...c, name }));
                  if (contactErr && !contactError({ ...contact, name })) setContactErr(null);
                }}
                onPhone={(phone) => {
                  setContact((c) => ({ ...c, phone }));
                  if (contactErr && !contactError({ ...contact, phone })) setContactErr(null);
                }}
                onSendCode={() => void sendCode()}
                onCode={(value) => void enterCode(value)}
                onWrongNumber={() => {
                  setCode('');
                  setAi((a) => ({ ...a, step: 'contact' }));
                }}
                onResend={() => void sendCode(true)}
              />
            )}
            {mode === 'after' && after && (
              <AfterFlow
                design={after}
                kept={afterDraft}
                onTotal={setAfterTotal}
                onKeepEditing={() => setMode('build')}
                onStartOver={() => {
                  aiRun.current += 1;
                  afterDraft.current = null;
                  setAfter(null);
                  setDesign(blankDesign(shop));
                  setPicked(null);
                  setWaiting(false);
                  setIdeaWords([]);
                  setIdeaPicture(null);
                  setInspo(null);
                  setPhoto(null);
                  saveDesign(tenant.slug, null);
                  setMode('door');
                }}
              />
            )}
          </aside>
        )}
      </section>
    </div>
  );
}
