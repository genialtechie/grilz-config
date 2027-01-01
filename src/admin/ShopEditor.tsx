import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Archive, ArrowLeft, Eye, EyeOff, Pause, Play, Rocket, Save, Trash2, Upload, X } from 'lucide-react';
import { CHARMS, CUTS, DIAMOND_GRADES, GEM_LAYOUTS, GEMS, GRILLZ_TYPES, INSCRIPTION_STYLES, KARATS, MAX_ADD_ONS, METALS, MOLDS, SETTINGS, STONES, STYLES, TOOTH_EXTRAS, type CutId, type ExtraId, type GradeId } from '../lib/renderSpec';
import { describeChanges } from '../lib/tenant/diff';
import { CUT_UNITS, FONT_PAIRS, PRICE_DISPLAYS, parseTenantConfig, type ICED_KEYS, type TenantConfig, type TenantPricing } from '../lib/tenant/schema';
import { cutPrice, feeLabel, icedOpalPrice, icedOpenFacePrice, metalPerTooth, patchIcedOpal, patchIcedOpenFace, type CutPrice } from '../lib/pricing';
import { contrast, usableAccent } from '../lib/tenant/theme';
import { getTenant, currentRow, goLive, offboardShop, pauseShop, publishAsMember, saveDraft, setStatus, STATUS_LABEL, tenantConfigs, uploadLogo, extendTrial, latestTrialExtension, latestBuilderFlip, type BuilderFlip, type ConfigRow, type TenantRow, type TrialExtension } from './data';
import { BUILDER_VERSION_LABEL, builderVersionOf, switchBackDeadline, type BuilderVersion } from '../lib/tenant/builderVersion';
import { adminStatus, ADMIN_STATUS_LABEL, hasCard, trialDisplay, trialExpired } from '../lib/trial';
import { LeadsPanel } from './LeadsPanel';
import { TeamPanel } from '../dashboard/TeamPanel';
import { ClaimLinkCard } from './ClaimLinkCard';
import { WebsitePanel } from '../dashboard/WebsitePanel';
import { MARKET_DEFAULTS } from '../lib/metalMarket';
import { commitPolicyText, DEFAULT_POLICIES, POLICY_QUESTIONS, policyNeedsCommit, type PolicyKey, setPolicyText } from '../lib/tenant/policies';
import { MarketPricing } from './MarketPricing';
import { StripeConnect } from '../dashboard/StripeConnect';
import { SAMPLE_PRICING } from './templates';
import { toggleOption, type OptionList } from './toggleOption';
import { moneyKeystroke } from './moneyInput';
import { commitSetSize } from './setSize';
import { logoFile } from '../dashboard/shrinkImage';

// One page per shop: edit the config as a draft, preview it, publish it, and
// switch the shop live or paused. Validation is the same zod schema the API
// uses, so a config that saves here is one the builder can load.
//
// mode="shop" is the jeweler's own dashboard: drafts save as they type, the
// preview sits beside the form, publishing shows what changes first and goes
// through the server (which keeps plan-controlled fields), and admin-only
// controls (status, AI allowance, footer, test-shop notes) are hidden.

type Mode = 'admin' | 'shop';
/** `unsaved` holds the save for edits typed in the last moment, for the cards above the editor (see ShopTab). It answers with the reason when they can't be saved. */
type EditorProps = { mode?: Mode; slug?: string; role?: 'admin' | 'owner' | 'staff'; unsaved?: MutableRefObject<(() => Promise<string | void>) | null> };

type Option = { id: string; label: string };
type Loaded = { tenant: TenantRow; configs: ConfigRow[] };

const FONT_LABEL: Record<(typeof FONT_PAIRS)[number], string> = { 'modern-sans': 'Modern sans', 'serif-classic': 'Classic serif', editorial: 'Editorial' };
const DISPLAY_LABEL: Record<(typeof PRICE_DISPLAYS)[number], string> = { exact: 'Exact price', from: '"From" price', hidden: 'Price on request' };

const RESET_LABEL: Record<string, string> = { 'ai.monthlyGenerations': 'AI photo allowance', 'brand.poweredBy': '"Powered by VVS Lab" footer' };

/** The ticket's grade prices (MAG-215): seeded when a tier is switched on, and the shop can change them in Prices below. */
const GRADE_PRICES: Record<GradeId, number> = { 'grown-vvs': 250, 'natural-si-vs': 450, 'natural-vs1': 650 };

const parseRow = (row: ConfigRow | undefined): TenantConfig | null => {
  if (!row) return null;
  const parsed = parseTenantConfig(row.config);
  return parsed.ok ? parsed.config : null;
};

const startingConfig = (configs: ConfigRow[]): TenantConfig | null => {
  const row = currentRow(configs);
  if (!row) return null;
  const parsed = parseTenantConfig(row.config);
  return parsed.ok ? parsed.config : (row.config as TenantConfig);
};

function Section({ id, title, hint, children }: { id?: string; title: string; hint?: string; children: ReactNode }) {
  const ref = useRef<HTMLElement | null>(null);
  // A link to #<id> (the deposit offer, MAG-91) opens the editor at this section.
  useEffect(() => {
    if (id && window.location.hash === `#${id}`) ref.current?.scrollIntoView({ block: 'start' });
  }, [id]);
  return (
    <section ref={ref} id={id} className="admin-card admin-section">
      <h2>{title}</h2>
      {hint && <p className="admin-muted admin-section__hint">{hint}</p>}
      {children}
    </section>
  );
}

function Issue({ issues, path }: { issues: Map<string, string>; path: string }) {
  const hit = [...issues.entries()].find(([key]) => key === path || key.startsWith(`${path}.`));
  return hit ? <small className="admin-error">{hit[1]}</small> : null;
}

export function Money({ label, value, onChange, step = 5, suffix = '', min = 0, disabled = false }: { label: string; value: number | undefined; onChange: (value: number) => void; step?: number; suffix?: string; min?: number; disabled?: boolean }) {
  // The raw text, held so a half-typed number survives: a type="number"
  // input sanitizes a lone "-" to "" on read AND on controlled write, so a
  // negative could never be typed at all — it landed as +$60 (MAG-219
  // re-review F1). Fields that allow negatives (min < 0) are therefore
  // type="text" (inputMode="decimal" keeps the numeric keyboard) and publish
  // through moneyKeystroke, which holds back intermediates ("-", "6.").
  // The effect keeps the field in sync when the draft changes from outside
  // (a toggle seeding a price, or a labour fallback following its style
  // price). A blur reverts text that never parsed (e.g. pasted letters).
  const [text, setText] = useState(value === undefined ? '' : String(value));
  useEffect(() => { setText(value === undefined ? '' : String(value)); }, [value]);
  return (
    <label className={`admin-field admin-field--money${disabled ? ' admin-field--disabled' : ''}`}>
      <span>{label}</span>
      <div className="admin-prefix">
        {!suffix && <em>$</em>}
        <input
          type={min < 0 ? 'text' : 'number'}
          inputMode="decimal"
          min={min}
          step={step}
          value={text}
          disabled={disabled}
          onChange={(event) => {
            const raw = event.target.value;
            setText(raw);
            const parsed = moneyKeystroke(raw);
            if (parsed !== undefined) onChange(parsed);
          }}
          onBlur={() => setText(value === undefined ? '' : String(value))}
        />
        {suffix && <em>{suffix}</em>}
      </div>
    </label>
  );
}

type IcedKey = (typeof ICED_KEYS)[number];
const pickOptions = <T extends Option>(list: readonly T[], ids: readonly string[]) => list.filter((item) => ids.includes(item.id));

/** The iced columns a shop's catalog has: dental gold, silver and platinum by name, gold by karat. */
const icedColumns = (catalog: TenantConfig['catalog']): { key: IcedKey; label: string }[] => [
  ...(catalog.metals.includes('dental') ? [{ key: 'dental' as const, label: 'Dental gold' }] : []),
  ...(catalog.metals.includes('silver') ? [{ key: 'silver' as const, label: 'Silver' }] : []),
  ...(catalog.metals.includes('platinum') ? [{ key: 'platinum' as const, label: 'Platinum' }] : []),
  ...(catalog.metals.some((metal) => metal === 'yellow' || metal === 'white' || metal === 'rose') ? pickOptions(KARATS, catalog.karats).map((karat) => ({ key: karat.id, label: karat.label })) : []),
];

/** Today's iced price as metal plus stones: the starting table when a shop switches to all-in prices. */
const startingIcedTable = (pricing: TenantPricing, catalog: TenantConfig['catalog']) =>
  Object.fromEntries(
    catalog.stones.map((stone) => [
      stone,
      Object.fromEntries(
        icedColumns(catalog).map(({ key }) => {
          const metal = key === 'dental' || key === 'silver' || key === 'platinum' ? metalPerTooth(pricing, key, '10k') : metalPerTooth(pricing, 'yellow', key);
          return [key, Math.round(metal + (pricing.stonePerTooth[stone] ?? 0))];
        }),
      ),
    ]),
  );

/** All-in iced prices: a row per stone, a column per metal or gold karat. A blank cell is a combination the shop doesn't offer. */
function IcedTable({ pricing, catalog, onChange }: { pricing: TenantPricing; catalog: TenantConfig['catalog']; onChange: (table: TenantPricing['icedPerTooth']) => void }) {
  const columns = icedColumns(catalog);
  const table = pricing.icedPerTooth ?? {};
  const setCell = (stone: string, key: IcedKey, text: string) => {
    const row = { ...table[stone as keyof typeof table] };
    if (text === '') delete row[key];
    else row[key] = Math.max(0, Number(text));
    onChange({ ...table, [stone]: row });
  };
  return (
    <div className="admin-iced-table" style={{ gridTemplateColumns: `minmax(110px, 1.4fr) repeat(${columns.length}, minmax(64px, 1fr))` }}>
      <span />
      {columns.map((column) => <strong key={column.key}>{column.label}</strong>)}
      {pickOptions(STONES, catalog.stones).map((stone) => (
        <Fragment key={stone.id}>
          <strong>{stone.label}</strong>
          {columns.map((column) => (
            <input
              key={column.key}
              type="number"
              inputMode="decimal"
              min={0}
              step={5}
              placeholder="—"
              aria-label={`${stone.label}, ${column.label}, all-in per tooth`}
              value={table[stone.id]?.[column.key] ?? ''}
              onChange={(event) => setCell(stone.id, column.key, event.target.value)}
            />
          ))}
        </Fragment>
      ))}
    </div>
  );
}

/** A set size. What's typed is kept as typed until Enter or leaving the box, so 1 on the way to 16 isn't turned into 2. */
function SetSizeInput({ size, onCommit }: { size: number; onCommit: (text: string) => void }) {
  const [text, setText] = useState(String(size));
  useEffect(() => { setText(String(size)); }, [size]);
  return (
    <input
      type="number"
      inputMode="numeric"
      min={2}
      max={32}
      step={1}
      aria-label="Set size in teeth"
      value={text}
      onChange={(event) => setText(event.target.value)}
      onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
      onBlur={() => {
        // Back to the saved size; a new one arrives through `size`.
        setText(String(size));
        onCommit(text);
      }}
    />
  );
}

/** Set prices (MAG-204): a row per metal (gold by karat), a column per set size. A cell is what the whole set costs in that metal; blank means no set price, so that metal stays per tooth. */
/** The most set-price tiers a shop can keep, plain and iced together (the schema's limit). */
const SET_TIER_LIMIT = 8;

function SetPricesTable({ pricing, catalog, kind, onChange }: { pricing: TenantPricing; catalog: TenantConfig['catalog']; kind: 'plain' | 'iced'; onChange: (table: TenantPricing['setPrices']) => void }) {
  const rows = icedColumns(catalog);
  const iced = kind === 'iced';
  const all = pricing.setPrices ?? [];
  // This table shows only its own kind of tier. Saving writes the other kind back unchanged.
  const table = all.filter((tier) => (tier.type === 'iced') === iced);
  const save = (next: NonNullable<TenantPricing['setPrices']>) =>
    onChange([...all.filter((tier) => (tier.type === 'iced') !== iced), ...next.map((tier) => (iced ? { ...tier, type: 'iced' as const } : tier))]);
  const setCell = (index: number, key: IcedKey, text: string) => {
    const next = table.map((tier, at) => (at === index ? { ...tier, prices: { ...tier.prices } } : tier));
    const tier = next[index];
    if (text === '') delete tier.prices[key];
    else tier.prices[key] = Math.max(0, Number(text));
    save(next);
  };
  const setSize = (index: number, text: string) => {
    const next = commitSetSize(table, index, text);
    if (next) save(next);
  };
  return (
    <div>
      <div className="admin-iced-table" style={{ gridTemplateColumns: `minmax(110px, 1.4fr) repeat(${table.length}, minmax(64px, 1fr))` }}>
        <span />
        {table.map((tier, index) => (
          <span key={index} className="admin-set-size">
            <SetSizeInput size={tier.size} onCommit={(text) => setSize(index, text)} />
            <button className="admin-icon-button" type="button" aria-label={`Remove the ${tier.size}-tooth set size`} onClick={() => save(table.filter((_, at) => at !== index))}>
              <X size={13} />
            </button>
          </span>
        ))}
        {rows.map((row) => (
          <Fragment key={row.key}>
            <strong>{row.label}</strong>
            {table.map((tier, index) => (
              <input
                key={index}
                type="number"
                inputMode="decimal"
                min={0}
                step={5}
                placeholder="—"
                aria-label={`${row.label}, ${tier.size} teeth, whole set price`}
                value={tier.prices[row.key] ?? ''}
                onChange={(event) => setCell(index, row.key, event.target.value)}
              />
            ))}
          </Fragment>
        ))}
      </div>
      {all.length < SET_TIER_LIMIT && (() => {
        // The smallest size not already in the table, so Add can never create
        // an unsavable duplicate (MAG-204 review): with the table ending at
        // 32, "last + 4" capped at 32 used to duplicate it.
        const used = new Set(table.map((tier) => tier.size));
        const nextSize = Array.from({ length: 31 }, (_, i) => i + 2).find((size) => !used.has(size));
        if (nextSize === undefined) return null;
        return (
          <button
            className="admin-button admin-button--small"
            type="button"
            onClick={() => save([...table, { size: nextSize, prices: {} }])}
          >
            Add a set size
          </button>
        );
      })()}
      {(() => {
        // A set price above what the teeth cost one by one is almost always
        // a typo — and the dangerous typo runs the other way, a per-tooth
        // price typed into a set cell selling the whole set for that price,
        // which no check can catch (a set price below per tooth is the
        // normal discount). Flag the checkable direction (MAG-204 review).
        const overpriced = table.flatMap((tier) => rows.flatMap((row) => {
          const price = tier.prices[row.key];
          if (price === undefined) return [];
          const perTooth = row.key === 'dental' || row.key === 'silver' || row.key === 'platinum' ? metalPerTooth(pricing, row.key, '10k') : metalPerTooth(pricing, 'yellow', row.key);
          return price > tier.size * perTooth ? [`${row.label} · ${tier.size} teeth: $${price} is more than ${tier.size} × $${perTooth} = $${tier.size * perTooth}`] : [];
        }));
        if (!overpriced.length) return null;
        return <p className="admin-muted admin-section__hint">Check these — the set price is higher than the teeth cost one by one, so customers pay the set price: {overpriced.join('; ')}.</p>;
      })()}
    </div>
  );
}

function Checks({ options, selected, onToggle }: { options: readonly Option[]; selected: readonly string[]; onToggle: (id: string, on: boolean) => void }) {
  return (
    <div className="admin-checks">
      {options.map((option) => (
        <label key={option.id} className="admin-check">
          <input type="checkbox" checked={selected.includes(option.id)} onChange={(event) => onToggle(option.id, event.target.checked)} />
          {option.label}
        </label>
      ))}
    </div>
  );
}

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

// The last save per shop. An editor that opens while the one before it is still saving waits for it.
const saves = new Map<string, Promise<unknown>>();

export function ShopEditor({ mode = 'admin', slug: slugProp, role = 'admin', unsaved }: EditorProps = {}) {
  const params = useParams();
  const slug = slugProp ?? params.slug ?? '';
  const shop = mode === 'shop';
  const canPublish = role !== 'staff';
  const canUpload = role !== 'staff';
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [config, setConfig] = useState<TenantConfig | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string; link?: { href: string; label: string } } | null>(null);
  const [tab, setTab] = useState<'setup' | 'leads' | 'team' | 'website'>('setup');
  const [emailsText, setEmailsText] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [showPreview, setShowPreview] = useState(() => typeof window === 'undefined' || window.innerWidth > 1080);
  const [previewKey, setPreviewKey] = useState(0);
  const [cardReady, setCardReady] = useState(false);
  const [extendDate, setExtendDate] = useState('');
  const [lastExtension, setLastExtension] = useState<TrialExtension | null>(null);
  const [lastFlip, setLastFlip] = useState<BuilderFlip | null>(null);
  const ownUnsaved = useRef<(() => Promise<string | void>) | null>(null);
  const pending = unsaved ?? ownUnsaved;

  const reload = useCallback(async () => {
    await saves.get(slug);
    const result = await getTenant(slug);
    setLoaded(result);
    const start = result ? startingConfig(result.configs) : null;
    setConfig(start);
    setEmailsText(start?.leads.email.join(', ') ?? '');
    setDirty(false);
  }, [slug]);

  useEffect(() => {
    reload().catch((reason: Error) => setNotice({ kind: 'error', text: reason.message }));
  }, [reload]);

  // Admin only: who last extended this shop's trial, and when.
  useEffect(() => {
    if (shop || !loaded?.tenant.id) return;
    latestTrialExtension(loaded.tenant.id).then(setLastExtension).catch(() => undefined);
  }, [shop, loaded?.tenant.id]);

  // Who last flipped this shop's builder version, and when (MAG-212).
  useEffect(() => {
    if (!loaded?.tenant.id) return;
    latestBuilderFlip(loaded.tenant.id).then(setLastFlip).catch(() => undefined);
  }, [loaded?.tenant.id]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const parsed = useMemo(() => (config ? parseTenantConfig(config) : null), [config]);
  const issues = useMemo(() => new Map(parsed && !parsed.ok ? parsed.issues.map((issue) => [issue.path, issue.message]) : []), [parsed]);

  // Leaving (another tab, closing Advanced) saves what the timer below hasn't yet.
  // Declared first: on the way out it runs before that effect clears the save.
  useEffect(() => () => void pending.current?.(), [pending]);

  // Shop mode: save the draft a moment after they stop typing, then refresh the
  // preview. The form keeps what they typed meanwhile.
  useEffect(() => {
    if (!shop || !dirty || !loaded || !config || !parsed) return;
    if (!parsed.ok) {
      // Nothing to save until it's fixed, and a card's save must not throw these edits away.
      pending.current = async () => parsed.issues[0]?.message ?? 'The config has errors.';
      return () => {
        pending.current = null;
      };
    }
    let work: Promise<string | void> | null = null;
    const save = () => {
      window.clearTimeout(timer);
      if (work) return work;
      const snapshot = JSON.stringify(config);
      const { tenant } = loaded;
      const before = saves.get(slug);
      work = (async () => {
        await before;
        // Read again for the versions: a teammate may have started or published a draft since.
        const configs = await tenantConfigs(tenant.id);
        const row = await saveDraft(tenant, configs, config, false);
        // The row as the database has it, which can reset what the plan controls.
        setLoaded({ tenant, configs: [row, ...configs.filter((item) => item.id !== row.id)].sort((a, b) => b.version - a.version) });
        setConfig((current) => {
          if (current && JSON.stringify(current) === snapshot) setDirty(false);
          return current;
        });
        setPreviewKey((key) => key + 1);
      })().catch((reason: Error) => {
        work = null;
        const text = `Couldn't save: ${reason.message}`;
        setNotice({ kind: 'error', text });
        return text;
      });
      saves.set(slug, work);
      return work;
    };
    const timer = window.setTimeout(save, 1200);
    pending.current = save;
    return () => {
      window.clearTimeout(timer);
      pending.current = null;
    };
  }, [shop, dirty, loaded, config, parsed, slug, pending]);

  if (!loaded && !notice) return <main className="admin-main"><p className="admin-muted">Loading…</p></main>;
  if (!loaded || !config) {
    return (
      <main className="admin-main">
        {!shop && <Link to="/admin/shops" className="admin-back"><ArrowLeft size={15} /> Shops</Link>}
        <p className="admin-error">{notice?.text ?? 'Shop not found.'}</p>
      </main>
    );
  }

  const { tenant, configs } = loaded;
  // The admin never claims a shop is live when its trial has ended: the public page already gates it, so the pill matches what customers see.
  const status = adminStatus(tenant);
  const trial = trialDisplay(tenant);
  const trialLine =
    trial.kind === 'trial'
      ? `Trial ends ${fmtDate(trial.endsAt)} — ${trial.daysLeft} day${trial.daysLeft === 1 ? '' : 's'} left.`
      : trial.kind === 'ended'
        ? `Trial ended ${fmtDate(trial.endsAt)} — the page is paused until the trial is extended or a card is added.`
        : trial.kind === 'paid'
          ? `Paid${trial.renewsAt ? ` — renews ${fmtDate(trial.renewsAt)}` : ''}.`
          : tenant.plan === 'trial'
            ? 'On trial, with no end date set.'
            : 'No trial started yet.';
  // The extend buttons only make sense on a shop that has a trial to extend:
  // a founding or paid shop has none (the server rejects those too), and a
  // trial with no end date yet stays extendable — extending gives it an end.
  const canExtend = (trial.kind === 'trial' || trial.kind === 'ended' || tenant.plan === 'trial') && !hasCard(tenant);
  const draft = configs.find((row) => row.status === 'draft');
  const published = configs.find((row) => row.status === 'published');
  const liveConfig = parseRow(published);
  const changes = describeChanges(liveConfig, config);

  const update = (change: (next: TenantConfig) => void) => {
    setConfig((current) => {
      if (!current) return current;
      const next = structuredClone(current);
      change(next);
      // A price set here, by hand, makes the shop's prices its own: the quick questions stop offering to redo them (MAG-90).
      const source = next.pricing.source;
      if ((source === 'default' || source === 'quick') && JSON.stringify({ ...next.pricing, source: null }) !== JSON.stringify({ ...current.pricing, source: null })) next.pricing.source = 'custom';
      return next;
    });
    setDirty(true);
    setNotice(null);
  };

  const toggle = (list: OptionList, id: string, on: boolean) => update((next) => toggleOption(next, list, id, on));

  const run = async (label: string, work: () => Promise<string | null>) => {
    setBusy(label);
    setNotice(null);
    try {
      const text = await work();
      if (text) setNotice({ kind: 'ok', text });
    } catch (reason) {
      setNotice({ kind: 'error', text: reason instanceof Error ? reason.message : String(reason) });
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    await saves.get(slug);
    const fresh = shop ? await getTenant(slug) : loaded;
    const row = await saveDraft(fresh?.tenant ?? tenant, fresh?.configs ?? configs, config, !shop);
    await reload();
    setPreviewKey((key) => key + 1);
    return row;
  };

  const onSave = () => run('save', async () => `Draft v${(await save()).version} saved.`);
  // Preview is a plain link to the saved draft: scripted tabs are blocked or
  // detached by some browsers (including in-app ones), links never are.
  const previewHref = (version: number) => `${window.location.origin}/b/${tenant.slug}?preview=${version}`;
  const onSaveAndPreview = () =>
    void run('preview', async () => {
      const row = await save();
      setNotice({ kind: 'ok', text: `Draft v${row.version} saved.`, link: { href: previewHref(row.version), label: 'Open preview' } });
      return null;
    });

  const onPublishShop = () =>
    run('publish', async () => {
      const row = dirty || !draft ? await save() : draft;
      const result = await publishAsMember(row.id);
      setConfirming(false);
      await reload();
      const kept = result.reset.map((path) => RESET_LABEL[path] ?? path);
      const base = result.live ? `Published. Customers see v${result.version} within a minute.` : `Published v${result.version}. Customers see it once you switch your builder on (top of this page).`;
      return kept.length ? `${base} ${kept.join(' and ')} stay as your plan sets them.` : base;
    });

  const onPublish = () =>
    run('publish', async () => {
      const row = dirty || !draft ? await save() : draft;
      // Through the server, which also clears the cached shop page.
      const { version } = await publishAsMember(row.id);
      await reload();
      return tenant.status === 'live' ? `v${version} is live. Customers see it within a minute.` : `v${version} published. Switch the shop live when it's ready.`;
    });
  const onStatus = (next: Exclude<TenantRow['status'], 'offboarded'>) =>
    run('status', async () => {
      // Through the server, which also clears the cached shop page. It refuses to put a closed shop or one
      // whose trial has ended back live; an admin still can.
      if (next === 'paused' && tenant.status !== 'offboarded') await pauseShop(tenant.id);
      else if (next === 'live' && tenant.status !== 'offboarded' && !trialExpired(tenant)) await goLive(tenant.id);
      else await setStatus(tenant.id, next);
      await reload();
      return next === 'live' ? `${config.brand.name} is live at /b/${tenant.slug}.` : `${config.brand.name} is ${STATUS_LABEL[next].toLowerCase()}.`;
    });
  // Admin only: extend the trial. A shop paused because its trial ended comes back live; the extension is logged with who did it.
  const onExtend = (option: { days: number } | { date: string }) =>
    run('trial', async () => {
      const result = await extendTrial(tenant.id, option);
      await reload();
      setLastExtension(await latestTrialExtension(tenant.id).catch(() => null));
      return `Trial extended to ${fmtDate(result.endsAt)}.${result.restored ? ' The page is live again.' : ''}`;
    });
  const onOffboard = () =>
    run('status', async () => {
      try {
        const result = await offboardShop(tenant.id);
        return `${result.message} Leads are deleted in 90 days.`;
      } finally {
        await reload();
      }
    });

  const onLogo = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) return setNotice({ kind: 'error', text: 'Logos must be under 2 MB.' });
    await run('logo', async () => {
      const url = await uploadLogo(tenant.id, await logoFile(file));
      update((next) => {
        next.brand.logo = url;
      });
      return 'Logo uploaded. Save the draft to keep it.';
    });
  };

  const accentShown = usableAccent(config.brand.accent || '#000000');
  const accentAdjusted = /^#[0-9a-f]{6}$/i.test(config.brand.accent) && accentShown.toLowerCase() !== config.brand.accent.toLowerCase();
  const { catalog, pricing, deposit } = config;
  const pick = <T extends Option>(list: readonly T[], ids: readonly string[]) => list.filter((item) => ids.includes(item.id));
  // The first edit to a fit's price writes every fit out, starting from what the shop charges now.
  const setCut = (next: TenantConfig, id: CutId, patch: Partial<CutPrice>) => {
    const cuts = { ...next.pricing.cuts };
    next.catalog.cuts.forEach((cut) => {
      cuts[cut] ??= cutPrice(next.pricing, cut);
    });
    cuts[id] = { ...cutPrice(next.pricing, id), ...cuts[id], ...patch };
    next.pricing.cuts = cuts;
    // Kept in step for anything that still reads the old flat price.
    if (id === 'permanent' && patch.amount !== undefined) next.pricing.extras.permanent = patch.amount;
  };

  return (
    <main className="admin-main">
      {!shop && <Link to="/admin/shops" className="admin-back"><ArrowLeft size={15} /> Shops</Link>}
      <div className="admin-title-row">
        <div>
          <h1>{config.brand.name}</h1>
          {shop ? (
            <p className="admin-muted">
              <span className={`admin-pill admin-pill--${status}`}>{ADMIN_STATUS_LABEL[status]}</span>{' '}
              {dirty ? 'Saving…' : draft ? (changes.length ? `${changes.length} unpublished change${changes.length > 1 ? 's' : ''}` : 'Draft matches your live page') : 'Up to date'}
            </p>
          ) : (
            <p className="admin-muted">
              <span className={`admin-pill admin-pill--${status}`}>{ADMIN_STATUS_LABEL[status]}</span>{' '}
              /b/{tenant.slug} · live config {published ? `v${published.version}` : 'none yet'}
              {draft ? ` · draft v${draft.version}` : ''}{dirty ? ' · unsaved changes' : ''}
            </p>
          )}
        </div>
        {shop ? (
          <div className="admin-actions">
            <button className="admin-button dash-preview-toggle" type="button" onClick={() => setShowPreview((value) => !value)}>
              {showPreview ? <EyeOff size={15} /> : <Eye size={15} />} {showPreview ? 'Hide preview' : 'Preview'}
            </button>
            {canPublish ? (
              <button className="admin-button admin-button--primary" type="button" onClick={() => setConfirming(true)} disabled={!!busy || !parsed?.ok || (!dirty && (!draft || !changes.length))}>
                <Rocket size={15} /> Publish
              </button>
            ) : (
              <span className="admin-muted">The owner publishes changes.</span>
            )}
          </div>
        ) : (
        <div className="admin-actions">
          <button className="admin-button" type="button" onClick={onSave} disabled={!!busy || !parsed?.ok}><Save size={15} /> Save draft</button>
          {draft && !dirty ? (
            <a className="admin-button" href={previewHref(draft.version)} target="_blank" rel="noopener"><Eye size={15} /> Preview</a>
          ) : (
            <button className="admin-button" type="button" onClick={onSaveAndPreview} disabled={!!busy || !parsed?.ok}><Eye size={15} /> Save &amp; preview</button>
          )}
          <button className="admin-button admin-button--primary" type="button" onClick={onPublish} disabled={!!busy || !parsed?.ok || (!dirty && !draft)}><Rocket size={15} /> Publish</button>
          {tenant.status === 'live' ? (
            <button className="admin-button" type="button" onClick={() => onStatus('paused')} disabled={!!busy}><Pause size={15} /> Pause</button>
          ) : (
            <button className="admin-button" type="button" onClick={() => onStatus('live')} disabled={!!busy || !published}><Play size={15} /> Go live</button>
          )}
          {tenant.status === 'offboarded' ? (
            <button className="admin-button" type="button" disabled={!!busy} onClick={() => void onOffboard()} title="Runs any offboarding step that didn't finish">
              <Archive size={15} /> Finish offboarding
            </button>
          ) : (
            <button className="admin-button" type="button" disabled={!!busy} onClick={() => {
              if (window.confirm(`Offboard ${config.brand.name}? The page closes, their plan ends at the end of the paid period (no further charges), and their custom domain is removed. The team keeps read access to export leads for 90 days, then leads and logos are deleted. The link stays reserved.`)) void onOffboard();
            }}><Archive size={15} /> Offboard</button>
          )}
        </div>
        )}
      </div>
      {notice && (
        <p className={notice.kind === 'ok' ? 'admin-notice' : 'admin-error admin-notice'} role="status">
          {notice.text}
          {notice.link && <> <a href={notice.link.href} target="_blank" rel="noopener">{notice.link.label} ↗</a></>}
        </p>
      )}
      {parsed && !parsed.ok && (
        <div className="admin-card admin-issues" role="alert">
          <strong>Fix before saving</strong>
          <ul>{parsed.issues.slice(0, 6).map((issue) => <li key={issue.path}>{issue.path}: {issue.message}</li>)}</ul>
        </div>
      )}

      {confirming && (
        <div className="admin-card dash-confirm" role="dialog" aria-label="Publish changes">
          <div className="dash-confirm__head">
            <strong>Publish {changes.length} change{changes.length === 1 ? '' : 's'}?</strong>
            <button className="admin-icon-button" type="button" aria-label="Cancel" onClick={() => setConfirming(false)}><X size={15} /></button>
          </div>
          <ul>{changes.slice(0, 30).map((change, index) => <li key={index}><span className="admin-muted">{change.area}</span> {change.text}</li>)}</ul>
          {changes.length > 30 && <p className="admin-muted">…and {changes.length - 30} more.</p>}
          <div className="admin-actions">
            <button className="admin-button" type="button" onClick={() => setConfirming(false)}>Keep editing</button>
            <button className="admin-button admin-button--primary" type="button" disabled={!!busy} onClick={() => void onPublishShop()}><Rocket size={15} /> {busy === 'publish' ? 'Publishing…' : 'Publish now'}</button>
          </div>
        </div>
      )}

      {!shop && (
      <div className="admin-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'setup'} className={tab === 'setup' ? 'is-active' : ''} type="button" onClick={() => setTab('setup')}>Setup</button>
        <button role="tab" aria-selected={tab === 'leads'} className={tab === 'leads' ? 'is-active' : ''} type="button" onClick={() => setTab('leads')}>Leads</button>
        <button role="tab" aria-selected={tab === 'team'} className={tab === 'team' ? 'is-active' : ''} type="button" onClick={() => setTab('team')}>Team</button>
        <button role="tab" aria-selected={tab === 'website'} className={tab === 'website' ? 'is-active' : ''} type="button" onClick={() => setTab('website')}>Share</button>
      </div>
      )}

      {tab === 'website' && !shop ? (
        <WebsitePanel shop={{ ...tenant, role: 'admin' }} embedded />
      ) : tab === 'team' && !shop ? (
        <>
          {tenant.kind === 'shop' && tenant.status !== 'offboarded' && <ClaimLinkCard tenantId={tenant.id} shopName={config.brand.name} />}
          <TeamPanel shop={{ ...tenant, role: 'admin' }} embedded />
        </>
      ) : tab === 'leads' && !shop ? (
        <LeadsPanel tenantId={tenant.id} shopName={config.brand.name} />
      ) : (
        <div className={shop && showPreview ? 'dash-editor' : ''}>
        <div className="admin-sections">
          {!shop && tenant.kind === 'shop' && (
            <Section title="Trial" hint="The trial lives in the database, not Stripe — a card on file ends it and starts the plan. The jeweler gets a warning 7 days and 1 day before it ends, and so does Haleem.">
              <p>{trialLine}</p>
              {lastExtension && (
                <p className="admin-muted">
                  Last extended {fmtDate(lastExtension.at)}
                  {lastExtension.data.days ? ` by ${lastExtension.data.days} days` : lastExtension.data.date ? ` to ${lastExtension.data.date}` : ''}.
                </p>
              )}
              {canExtend && (
                <>
                  <div className="admin-actions">
                    {[7, 14, 30].map((days) => (
                      <button key={days} className="admin-button" type="button" disabled={!!busy} onClick={() => void onExtend({ days })}>+{days} days</button>
                    ))}
                  </div>
                  <div className="admin-grid" style={{ marginTop: 12 }}>
                    <label className="admin-field">
                      <span>Extend to a date</span>
                      <input type="date" value={extendDate} onChange={(event) => setExtendDate(event.target.value)} />
                    </label>
                    <div className="admin-field">
                      <span>&nbsp;</span>
                      <button className="admin-button" type="button" disabled={!!busy || !extendDate} onClick={() => void onExtend({ date: extendDate })}>Extend to date</button>
                    </div>
                  </div>
                  <p className="admin-muted">Extending a shop paused by its trial brings the page back live.</p>
                </>
              )}
            </Section>
          )}
          <Section title="Builder version" hint="Which builder your customers get. The new builder is the Grill Creator Lab; the old builder is the five-step builder. The flip only reaches customers when you publish — preview the draft first, then publish.">
            <p>
              Live now: <strong>{BUILDER_VERSION_LABEL[builderVersionOf(liveConfig)]}</strong>
              {builderVersionOf(config) !== builderVersionOf(liveConfig) && (
                <> · draft: <strong>{BUILDER_VERSION_LABEL[builderVersionOf(config)]}</strong> — save &amp; preview, then publish to flip customers over</>
              )}
            </p>
            {lastFlip && (
              <p className="admin-muted">
                Last flipped {fmtDate(lastFlip.at)} ({BUILDER_VERSION_LABEL[lastFlip.data.from as BuilderVersion]} → {BUILDER_VERSION_LABEL[lastFlip.data.to as BuilderVersion]}).
                {lastFlip.data.to === 'v2' && <> You can switch back to the old builder until {fmtDate(switchBackDeadline(lastFlip.at).toISOString())} — after that, only VVS Lab can flip it back.</>}
              </p>
            )}
            <p className="admin-muted">Every flip is logged with who did it and when, and the version it replaced is kept — switching back restores the old builder on the same prices.</p>
            <div className="admin-actions">
              {builderVersionOf(config) === 'v1' ? (
                <button className="admin-button" type="button" disabled={!!busy} onClick={() => update((next) => { next.builderVersion = 'v2'; })}>Switch the draft to the new builder (v2)</button>
              ) : (
                <button className="admin-button" type="button" disabled={!!busy} onClick={() => update((next) => { next.builderVersion = 'v1'; })}>Switch the draft back to the old builder (v1)</button>
              )}
            </div>
          </Section>
          <Section title="Brand">
            <div className="admin-grid">
              <label className="admin-field">
                <span>Shop name</span>
                <input value={config.brand.name} maxLength={60} onChange={(event) => update((next) => { next.brand.name = event.target.value; })} />
                <Issue issues={issues} path="brand.name" />
              </label>
              <label className="admin-field">
                <span>Instagram</span>
                <div className="admin-prefix"><em>@</em>
                  <input value={config.brand.instagram ?? ''} onChange={(event) => update((next) => { next.brand.instagram = event.target.value.replace(/^@/, '').trim() || undefined; })} />
                </div>
                <Issue issues={issues} path="brand.instagram" />
              </label>
              <label className="admin-field">
                <span>Phone</span>
                <input value={config.brand.phone ?? ''} placeholder="(404) 555-0100" onChange={(event) => update((next) => { next.brand.phone = event.target.value.trim() || undefined; })} />
              </label>
              <label className="admin-field">
                <span>Fonts</span>
                <select value={config.brand.fontPair} onChange={(event) => update((next) => { next.brand.fontPair = event.target.value as TenantConfig['brand']['fontPair']; })}>
                  {FONT_PAIRS.map((pair) => <option key={pair} value={pair}>{FONT_LABEL[pair]}</option>)}
                </select>
              </label>
              <label className="admin-field">
                <span>Accent colour</span>
                <div className="admin-color">
                  <input type="color" value={/^#[0-9a-f]{6}$/i.test(config.brand.accent) ? config.brand.accent : '#000000'} onChange={(event) => update((next) => { next.brand.accent = event.target.value.toUpperCase(); })} aria-label="Pick accent colour" />
                  <input value={config.brand.accent} maxLength={7} onChange={(event) => update((next) => { next.brand.accent = event.target.value; })} />
                </div>
                {accentAdjusted ? (
                  <small className="admin-muted">Too light to read on the page, so text uses <span className="admin-swatch" style={{ background: accentShown }} /> {accentShown} (contrast {contrast(accentShown, '#faf8f5').toFixed(1)}).</small>
                ) : null}
                <Issue issues={issues} path="brand.accent" />
              </label>
              <div className="admin-field">
                <span>Logo</span>
                <div className="admin-logo">
                  {config.brand.logo ? <img src={config.brand.logo} alt="" /> : <span className="admin-muted">No logo: the shop name is shown as a wordmark.</span>}
                  {canUpload && (
                  <label className="admin-button admin-button--small"><Upload size={14} /> Upload
                    <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(event) => void onLogo(event.target.files?.[0])} />
                  </label>
                  )}
                  {config.brand.logo && canUpload && <button className="admin-icon-button" type="button" aria-label="Remove logo" onClick={() => update((next) => { delete next.brand.logo; })}><Trash2 size={14} /></button>}
                </div>
              </div>
            </div>
            {!shop && (
            <label className="admin-check">
              <input type="checkbox" checked={config.brand.poweredBy} onChange={(event) => update((next) => { next.brand.poweredBy = event.target.checked; })} />
              Show &quot;Powered by VVS Lab&quot; in the footer
            </label>
            )}
          </Section>

          <Section title="Delivery, returns & warranty" hint="What shoppers are told on the landing page's questions and on Your grill before they send. Leave one blank and the site says the shop confirms the details — nothing is promised for the shop.">
            <div className="admin-grid">
              {(['delivery', 'returns', 'warranty'] as PolicyKey[]).map((key) => (
                <label className="admin-field" key={key}>
                  <span>{POLICY_QUESTIONS[key]}</span>
                  <textarea
                    value={config.policies?.[key] ?? ''}
                    placeholder={DEFAULT_POLICIES[key]}
                    maxLength={400}
                    rows={3}
                    onChange={(event) => update((next) => { next.policies = setPolicyText(next.policies, key, event.target.value); })}
                    onBlur={() => { if (policyNeedsCommit(config.policies, key)) update((next) => { next.policies = commitPolicyText(next.policies, key); }); }}
                  />
                  <Issue issues={issues} path={`policies.${key}`} />
                </label>
              ))}
            </div>
          </Section>

          <Section title="What they sell" hint="Anything switched off disappears from every step of the builder.">
            <h3>Metals</h3><Checks options={METALS} selected={catalog.metals} onToggle={(id, on) => toggle('metals', id, on)} />
            <h3>Gold karats</h3><Checks options={KARATS} selected={catalog.karats} onToggle={(id, on) => toggle('karats', id, on)} />
            <h3>Types</h3><Checks options={GRILLZ_TYPES} selected={catalog.types} onToggle={(id, on) => toggle('types', id, on)} />
            <h3>Finishes</h3><Checks options={STYLES} selected={catalog.styles} onToggle={(id, on) => toggle('styles', id, on)} />
            <div className="admin-checks">
              <label className="admin-check"><input type="checkbox" checked={Boolean(catalog.pvd)} onChange={(event) => update((next) => {
                next.catalog.pvd = event.target.checked || undefined;
                // The coat is free — colour costs nothing extra on any metal
                // (Haleem, Nov 25): the checkbox only turns the colours on
                // or off, there is no price to seed or require.
              })} /> PVD colour coat</label>
            </div>
            {catalog.types.includes('iced') && (
              <>
                <h3>Stone settings</h3><Checks options={SETTINGS} selected={catalog.settings} onToggle={(id, on) => toggle('settings', id, on)} />
                <h3>Stones</h3><Checks options={STONES} selected={catalog.stones} onToggle={(id, on) => toggle('stones', id, on)} />
                <h3>Diamond grades</h3>
                <Checks
                  options={DIAMOND_GRADES}
                  selected={catalog.grades ?? []}
                  onToggle={(id, on) => update((next) => {
                    const grades = (next.catalog.grades ?? []) as GradeId[];
                    const order = DIAMOND_GRADES.map((item) => item.id);
                    next.catalog.grades = (on ? [...grades, id as GradeId] : grades.filter((item) => item !== id)).sort((a, b) => order.indexOf(a) - order.indexOf(b));
                    // The ticket fixes the tier prices ($250/$450/$650):
                    // switching one on seeds its price, so the shop is never
                    // blocked on a price it didn't set — and a price left over
                    // in this draft (toggled off, then back on before saving)
                    // is kept as it was. A shop can change the price in the
                    // Prices section below; the schema still blocks saving a
                    // tier with no price at all ("Add a price for grown-vvs.").
                    if (on) next.pricing.gradePerTooth = { ...next.pricing.gradePerTooth, [id]: next.pricing.gradePerTooth?.[id as GradeId] ?? GRADE_PRICES[id as GradeId] };
                  })}
                />
                <h3>Coloured stones</h3>
                <Checks
                  options={GEMS}
                  selected={catalog.gems ?? []}
                  onToggle={(id, on) => update((next) => {
                    const chosen = next.catalog.gems ?? [];
                    next.catalog.gems = GEMS.map((item) => item.id).filter((item) => (item === id ? on : chosen.includes(item)));
                  })}
                />
              </>
            )}
            <h3>Fit</h3><Checks options={CUTS} selected={catalog.cuts} onToggle={(id, on) => toggle('cuts', id, on)} />
            <h3>Molds</h3><Checks options={MOLDS} selected={catalog.molds} onToggle={(id, on) => toggle('molds', id, on)} />
            <h3>Tooth extras</h3>
            <Checks
              options={TOOTH_EXTRAS}
              selected={catalog.extras ?? []}
              onToggle={(id, on) => update((next) => {
                const extras = (next.catalog.extras ?? []) as ExtraId[];
                const order = TOOTH_EXTRAS.map((item) => item.id);
                next.catalog.extras = (on ? [...extras, id as ExtraId] : extras.filter((item) => item !== id)).sort((a, b) => order.indexOf(a) - order.indexOf(b));
                // No price is seeded here: a new extra has no price until the
                // shop sets one in the Prices section below, and saving stays
                // blocked until it does ("Add a price for cross."). Seeding
                // $0 would offer it free — and $0 is also a price a shop can
                // choose on purpose (brushed, laser), so an invented $0 is
                // indistinguishable from an intended one (MAG-204 review).
                // A price left over in this draft (toggled off, then back on
                // before saving) is kept as it was.
              })}
            />
            <h3>Extras</h3>
            <div className="admin-checks">
              <label className="admin-check"><input type="checkbox" checked={catalog.fangs} onChange={(event) => update((next) => { next.catalog.fangs = event.target.checked; })} /> Fangs</label>
              <label className="admin-check"><input type="checkbox" checked={catalog.vision} onChange={(event) => update((next) => { next.catalog.vision = event.target.checked; })} /> Ideas &amp; inspiration upload</label>
              <label className="admin-check"><input type="checkbox" checked={catalog.inscription.enabled} onChange={(event) => update((next) => {
                next.catalog.inscription.enabled = event.target.checked;
                if (event.target.checked) next.catalog.inscription.styles.forEach((style) => { next.pricing.inscription[style] ??= SAMPLE_PRICING.inscription[style] ?? 0; });
              })} /> Inscriptions</label>
              <label className="admin-check"><input type="checkbox" checked={Boolean(catalog.charms?.enabled)} onChange={(event) => update((next) => {
                next.catalog.charms = { enabled: event.target.checked, ids: next.catalog.charms?.ids ?? CHARMS.map((charm) => charm.id) };
              })} /> One-of-one charms</label>
            </div>
            {catalog.inscription.enabled && (
              <Checks options={INSCRIPTION_STYLES} selected={catalog.inscription.styles} onToggle={(id, on) => update((next) => {
                const styles = next.catalog.inscription.styles;
                next.catalog.inscription.styles = (on ? [...styles, id] : styles.filter((item) => item !== id)) as typeof styles;
                if (on) next.pricing.inscription[id as keyof typeof next.pricing.inscription] ??= SAMPLE_PRICING.inscription[id as keyof typeof SAMPLE_PRICING.inscription] ?? 0;
              })} />
            )}
            {catalog.charms?.enabled && (
              <Checks options={CHARMS} selected={catalog.charms.ids} onToggle={(id, on) => update((next) => {
                const ids = next.catalog.charms!.ids;
                next.catalog.charms!.ids = (on ? [...ids, id] : ids.filter((item) => item !== id)) as typeof ids;
              })} />
            )}
            <Issue issues={issues} path="catalog" />
          </Section>

          <Section title="Prices" hint={mode === 'shop' ? 'Per tooth unless noted. Promo codes are on the Share tab.' : 'Per tooth unless noted.'}>
            <div className="admin-radios">
              {PRICE_DISPLAYS.map((mode) => (
                <label key={mode} className="admin-check"><input type="radio" name="display" checked={pricing.display === mode} onChange={() => update((next) => { next.pricing.display = mode; })} /> {DISPLAY_LABEL[mode]}</label>
              ))}
            </div>
            <div className="admin-grid admin-grid--prices">
              <label className="admin-field">
                <span>Fee name</span>
                <input type="text" maxLength={40} placeholder="Service fee" value={pricing.baseLabel ?? ''} onChange={(event) => update((next) => { next.pricing.baseLabel = event.target.value || undefined; })} />
              </label>
              <Money label={`${feeLabel(pricing)} (per order)`} value={pricing.base} onChange={(value) => update((next) => { next.pricing.base = value; })} />
              <Money label="Minimum order" value={pricing.minimumOrder} onChange={(value) => update((next) => { next.pricing.minimumOrder = value; })} />
            </div>
            <h3>Metal</h3>
            <div className="admin-radios">
              <label className="admin-check"><input type="radio" name="metal-pricing" checked={!pricing.market?.enabled} onChange={() => update((next) => { if (next.pricing.market) next.pricing.market.enabled = false; })} /> Fixed price per tooth</label>
              <label className="admin-check"><input type="radio" name="metal-pricing" checked={Boolean(pricing.market?.enabled)} onChange={() => update((next) => { next.pricing.market = { ...MARKET_DEFAULTS, ...next.pricing.market, enabled: true }; })} /> Linked to the live metal price</label>
            </div>
            {pricing.market?.enabled && (
              <MarketPricing
                pricing={pricing}
                metals={catalog.metals}
                karats={catalog.karats}
                update={(change) => update((next) => { change(next.pricing.market!); })}
              />
            )}
            {pricing.market?.enabled && <h3>Fallback fixed prices</h3>}
            <div className="admin-grid admin-grid--prices">
              {pick(METALS, catalog.metals).map((metal) => (
                <Money key={metal.id} label={metal.label} value={pricing.metalPerTooth[metal.id]} onChange={(value) => update((next) => { next.pricing.metalPerTooth[metal.id] = value; })} />
              ))}
            </div>
            {catalog.metals.some((metal) => ['yellow', 'white', 'rose'].includes(metal)) && (
              <>
                <h3>Karat multiplier (gold)</h3>
                <div className="admin-grid admin-grid--prices">
                  {pick(KARATS, catalog.karats).map((karat) => (
                    <Money key={karat.id} label={karat.label} step={0.05} suffix="×" value={pricing.karatMultiplier[karat.id]} onChange={(value) => update((next) => { next.pricing.karatMultiplier[karat.id] = value; })} />
                  ))}
                </div>
              </>
            )}
            <h3>Colour surcharge</h3>
            <p className="admin-muted admin-section__hint">Extra per tooth for this metal, any karat.</p>
            <div className="admin-grid admin-grid--prices">
              {pick(METALS, catalog.metals).map((metal) => (
                <Money
                  key={metal.id}
                  label={`${metal.label} extra`}
                  value={pricing.colourSurcharge?.[metal.id] ?? 0}
                  onChange={(value) => update((next) => {
                    const surcharge = { ...next.pricing.colourSurcharge };
                    if (value) surcharge[metal.id] = value;
                    else delete surcharge[metal.id];
                    next.pricing.colourSurcharge = Object.keys(surcharge).length ? surcharge : undefined;
                  })}
                />
              ))}
            </div>
            <h3>Finish</h3>
            <p className="admin-muted admin-section__hint">Negative = cheaper than Solid (e.g. −$60 open-face), shown as a saving.</p>
            <div className="admin-grid admin-grid--prices">
              {pick(STYLES, catalog.styles).map((style) => (
                <Money key={style.id} label={style.label} min={-100_000} value={pricing.stylePerTooth[style.id]} onChange={(value) => update((next) => { next.pricing.stylePerTooth[style.id] = value; })} />
              ))}
            </div>
            {(catalog.extras?.length ?? 0) > 0 && (
              <>
                <h3>Tooth extras</h3>
                <div className="admin-grid admin-grid--prices">
                  {pick(TOOTH_EXTRAS, catalog.extras ?? []).map((extra) => (
                    <Money key={extra.id} label={extra.label} value={pricing.extraPerTooth?.[extra.id] ?? 0} onChange={(value) => update((next) => { next.pricing.extraPerTooth = { ...next.pricing.extraPerTooth, [extra.id]: value }; })} />
                  ))}
                </div>
              </>
            )}
            {catalog.types.includes('iced') && (
              <>
                <h3>Stones and settings</h3>
                <div className="admin-grid admin-grid--prices">
                  {pick(STONES, catalog.stones).map((stone) => (
                    <Money key={stone.id} label={stone.label} value={pricing.stonePerTooth[stone.id]} onChange={(value) => update((next) => { next.pricing.stonePerTooth[stone.id] = value; })} />
                  ))}
                  {pick(SETTINGS, catalog.settings).map((setting) => (
                    <Money key={setting.id} label={`${setting.label} setting`} value={pricing.settingPerTooth[setting.id]} onChange={(value) => update((next) => { next.pricing.settingPerTooth[setting.id] = value; })} />
                  ))}
                </div>
                {(catalog.grades?.length ?? 0) > 0 && (
                  <>
                    <h3>Diamond grades</h3>
                    <p className="admin-muted admin-section__hint">Per tooth, on top of the stone price.</p>
                    <div className="admin-grid admin-grid--prices">
                      {pick(DIAMOND_GRADES, catalog.grades ?? []).map((grade) => (
                        <Money key={grade.id} label={grade.label} value={pricing.gradePerTooth?.[grade.id] ?? 0} onChange={(value) => update((next) => { next.pricing.gradePerTooth = { ...next.pricing.gradePerTooth, [grade.id]: value }; })} />
                      ))}
                    </div>
                  </>
                )}
                {(catalog.gems?.length ?? 0) > 0 && (
                  <>
                    <h3>Coloured stones</h3>
                    <p className="admin-muted admin-section__hint">Per tooth, on top of the stone price. Each stone needs both prices before you can save.</p>
                    <div className="admin-grid admin-grid--prices">
                      {pick(GEMS, catalog.gems ?? []).flatMap((gem) => GEM_LAYOUTS.map((layout) => (
                        <Money
                          key={`${gem.id}-${layout.id}`}
                          label={`${gem.label} · ${layout.label.toLowerCase()}`}
                          value={pricing.gemPerTooth?.[gem.id]?.[layout.id]}
                          onChange={(value) => update((next) => {
                            // Half-filled while they type the second price; saving needs both (schema.ts).
                            const row = { ...next.pricing.gemPerTooth?.[gem.id], [layout.id]: value } as { centre: number; full: number };
                            next.pricing.gemPerTooth = { ...next.pricing.gemPerTooth, [gem.id]: row };
                          })}
                        />
                      )))}
                    </div>
                  </>
                )}
                <h3>Iced, all-in per tooth</h3>
                <p className="admin-muted admin-section__hint">Metal + stones in one price, by karat. Setting/grades still add. Blank = not offered.</p>
                <label className="admin-check">
                  <input type="checkbox" checked={Boolean(pricing.icedPerTooth)} onChange={(event) => update((next) => { if (event.target.checked) next.pricing.icedPerTooth = startingIcedTable(next.pricing, next.catalog); else { delete next.pricing.icedPerTooth; delete next.pricing.icedUsesSetPrices; } })} />
                  <span>Price iced teeth all-in by metal and karat</span>
                </label>
                {pricing.icedPerTooth && <IcedTable pricing={pricing} catalog={catalog} onChange={(table) => update((next) => { next.pricing.icedPerTooth = table; })} />}
                {pricing.icedPerTooth && (
                  <label className="admin-check">
                    <input type="checkbox" checked={Boolean(pricing.icedUsesSetPrices)} onChange={(event) => update((next) => { if (event.target.checked) next.pricing.icedUsesSetPrices = true; else delete next.pricing.icedUsesSetPrices; })} />
                    <span>Set prices lower iced sets too</span>
                  </label>
                )}
                {catalog.styles.includes('open-face') && (
                  <>
                    <h3>Iced open face</h3>
                    <p className="admin-muted admin-section__hint">Fewer stones than a full face — share of stone + setting price.</p>
                    <div className="admin-grid admin-grid--prices">
                      <Money label="Share of stone price" step={5} suffix="%" value={pricing.icedOpenFace?.stoneShare ?? 100} onChange={(value) => update((next) => { next.pricing.icedOpenFace = patchIcedOpenFace(next.pricing.icedOpenFace, { stoneShare: Math.min(100, value) }); })} />
                      <Money label="Iced open-face price" min={-100_000} disabled={!icedOpenFacePrice(pricing).custom} value={icedOpenFacePrice(pricing).perTooth} onChange={(value) => update((next) => { next.pricing.icedOpenFace = patchIcedOpenFace(next.pricing.icedOpenFace, { perTooth: value }); })} />
                    </div>
                    <label className="admin-check">
                      <input type="checkbox" checked={icedOpenFacePrice(pricing).custom} onChange={(event) => update((next) => {
                        const on = event.target.checked;
                        // Turning it on starts from what iced teeth cost now, so nothing jumps.
                        next.pricing.icedOpenFace = patchIcedOpenFace(next.pricing.icedOpenFace, on
                          ? { custom: true, perTooth: next.pricing.icedOpenFace?.perTooth ?? icedOpenFacePrice(next.pricing).perTooth }
                          : { custom: false });
                      })} />
                      <span>Set a separate price for iced open-face teeth</span>
                    </label>
                    <p className="admin-muted admin-section__hint">Off: uses your open-face price (min $0). On: uses the price above, even below $0.</p>
                  </>
                )}
                {catalog.styles.includes('opals') && (
                  <>
                    <h3>Iced opal</h3>
                    <p className="admin-muted admin-section__hint">Opal centre, stones round it — share of stone + setting price.</p>
                    <div className="admin-grid admin-grid--prices">
                      <Money label="Share of stone price" step={5} suffix="%" value={icedOpalPrice(pricing).stoneShare} onChange={(value) => update((next) => { next.pricing.icedOpal = patchIcedOpal(next.pricing.icedOpal, { stoneShare: Math.min(100, value) }); })} />
                      <Money label="Opal and labour" min={-100_000} disabled={!icedOpalPrice(pricing).custom} value={icedOpalPrice(pricing).perTooth} onChange={(value) => update((next) => { next.pricing.icedOpal = patchIcedOpal(next.pricing.icedOpal, { perTooth: value }); })} />
                    </div>
                    <label className="admin-check">
                      <input type="checkbox" checked={icedOpalPrice(pricing).custom} onChange={(event) => update((next) => {
                        const on = event.target.checked;
                        // Turning it on starts from what iced teeth cost now, so nothing jumps.
                        next.pricing.icedOpal = patchIcedOpal(next.pricing.icedOpal, on
                          ? { custom: true, perTooth: next.pricing.icedOpal?.perTooth ?? icedOpalPrice(next.pricing).perTooth }
                          : { custom: false });
                      })} />
                      <span>Set a separate price for iced opal teeth</span>
                    </label>
                    <p className="admin-muted admin-section__hint">Off: uses your Opals price (min $0). On: uses the price above, even below $0.</p>
                  </>
                )}
              </>
            )}
            <h3>Set-size discounts</h3>
            <p className="admin-muted admin-section__hint">E.g. 5% off from 8 teeth. Biggest reached applies.</p>
            {(pricing.volume ?? []).map((tier, index) => (
              <div key={index} className="admin-grid admin-grid--prices admin-tier">
                <Money label="From (teeth)" step={1} suffix="teeth" value={tier.minTeeth} onChange={(value) => update((next) => { next.pricing.volume![index].minTeeth = Math.round(value); })} />
                <Money label="Discount" step={1} suffix="% off" value={tier.percentOff} onChange={(value) => update((next) => { next.pricing.volume![index].percentOff = value; })} />
                <button className="admin-icon-button" type="button" aria-label="Remove this discount" onClick={() => update((next) => { next.pricing.volume = next.pricing.volume!.filter((_, i) => i !== index); })}><Trash2 size={14} /></button>
              </div>
            ))}
            {(pricing.volume?.length ?? 0) < 4 && (
              <button className="admin-button admin-button--small" type="button" onClick={() => update((next) => { const tiers = next.pricing.volume ?? []; const last = tiers.at(-1); next.pricing.volume = [...tiers, { minTeeth: last ? Math.min(32, last.minTeeth + 4) : 8, percentOff: last ? Math.min(90, last.percentOff + 5) : 5 }]; })}>
                Add a set-size discount
              </button>
            )}
            <h3>Set prices</h3>
            <p className="admin-muted admin-section__hint">Whole-set price by metal. Biggest size reached. % discount still applies to other metals. Not for live-market metal.</p>
            <label className="admin-check">
              <input type="checkbox" checked={Boolean(pricing.setPrices)} onChange={(event) => update((next) => { if (event.target.checked) next.pricing.setPrices = [12, 16, 20, 24].map((size) => ({ size, prices: {} })); else delete next.pricing.setPrices; })} />
              <span>Price whole sets by metal and karat</span>
            </label>
            {pricing.setPrices && (
              <>
                <SetPricesTable kind="plain" pricing={pricing} catalog={catalog} onChange={(table) => update((next) => { next.pricing.setPrices = table; })} />
                <div className="admin-iced-sets">
                  <h4>Iced sets</h4>
                  <p className="admin-muted">This price is the whole iced set, stones included.</p>
                  <SetPricesTable kind="iced" pricing={pricing} catalog={catalog} onChange={(table) => update((next) => { next.pricing.setPrices = table; })} />
                </div>
              </>
            )}
            <h3>Back teeth</h3>
            <p className="admin-muted admin-section__hint">Share of a front tooth: 100% = same, 125% = a quarter more.</p>
            <div className="admin-grid admin-grid--prices">
              {(['premolar', 'molar'] as const).map((position) => (
                <Money key={position} label={position === 'premolar' ? 'Premolars' : 'Molars'} step={5} suffix="%" value={pricing.positions?.[position] ?? 100} onChange={(value) => update((next) => { next.pricing.positions = { premolar: 100, molar: 100, ...next.pricing.positions, [position]: value }; })} />
              ))}
            </div>
            <h3>Extras</h3>
            <div className="admin-grid admin-grid--prices">
              {catalog.fangs && <Money label="Fangs" value={pricing.extras.fangs} onChange={(value) => update((next) => { next.pricing.extras.fangs = value; })} />}
              {catalog.fangs && (
                <label className="admin-field">
                  <span>Fangs charged</span>
                  <select value={pricing.fangsPer ?? 'set'} onChange={(event) => update((next) => { next.pricing.fangsPer = event.target.value as 'set' | 'fang'; })}>
                    <option value="set">Per set</option>
                    <option value="fang">Per fang</option>
                  </select>
                </label>
              )}
              {pick(CUTS, catalog.cuts).map((cut) => (
                <Fragment key={cut.id}>
                  <Money label={cut.label} value={cutPrice(pricing, cut.id).amount} onChange={(value) => update((next) => setCut(next, cut.id, { amount: value }))} />
                  <label className="admin-field">
                    <span>{cut.label} charged</span>
                    <select value={cutPrice(pricing, cut.id).per} onChange={(event) => update((next) => setCut(next, cut.id, { per: event.target.value as CutPrice['per'] }))}>
                      {CUT_UNITS.map((unit) => <option key={unit} value={unit}>{{ order: 'Per order', arch: 'Per arch (top, bottom)', tooth: 'Per tooth' }[unit]}</option>)}
                    </select>
                  </label>
                </Fragment>
              ))}
              {catalog.types.includes('photo') && <Money label="Photo artwork" value={pricing.extras.photo} onChange={(value) => update((next) => { next.pricing.extras.photo = value; })} />}
              {pick(MOLDS, catalog.molds).map((mold) => (
                <Money key={mold.id} label={`${mold.label} (fit)`} value={pricing.molds?.[mold.id] ?? 0} onChange={(value) => update((next) => { next.pricing.molds = { ...next.pricing.molds, [mold.id]: value }; })} />
              ))}
              {catalog.inscription.enabled && pick(INSCRIPTION_STYLES, catalog.inscription.styles).map((style) => (
                <Money key={style.id} label={`Inscription · ${style.label}`} value={pricing.inscription[style.id]} onChange={(value) => update((next) => { next.pricing.inscription[style.id] = value; })} />
              ))}
            </div>
            {catalog.charms?.enabled && (
              <>
                <h3>Charms</h3>
                <p className="admin-muted admin-section__hint">Customers only see charms once they have a price.</p>
                <div className="admin-grid admin-grid--prices">
                  <Money label="Charm, each" value={pricing.charms?.each} onChange={(value) => update((next) => { next.pricing.charms = { ...next.pricing.charms, each: value }; })} />
                </div>
              </>
            )}
            <Issue issues={issues} path="pricing" />
          </Section>

          <Section title="Add-ons" hint="Extras customers can tick on the builder (rush order, case, kit…).">
            {(catalog.addOns ?? []).map((addOn, index) => (
              <div key={addOn.id} className="admin-addon">
                <label className="admin-field">
                  <span>Name</span>
                  <input value={addOn.label} maxLength={40} placeholder="Rush order (2 weeks)" onChange={(event) => update((next) => { next.catalog.addOns![index].label = event.target.value; })} />
                </label>
                <label className="admin-field">
                  <span>Detail (optional)</span>
                  <input value={addOn.detail ?? ''} maxLength={80} placeholder="Jump the queue" onChange={(event) => update((next) => { const value = event.target.value; if (value) next.catalog.addOns![index].detail = value; else delete next.catalog.addOns![index].detail; })} />
                </label>
                <Money label="Price" value={addOn.price} onChange={(value) => update((next) => { next.catalog.addOns![index].price = value; })} />
                <label className="admin-field">
                  <span>Charged</span>
                  <select value={addOn.per} onChange={(event) => update((next) => { next.catalog.addOns![index].per = event.target.value as 'order' | 'tooth'; })}>
                    <option value="order">Per order</option>
                    <option value="tooth">Per tooth</option>
                  </select>
                </label>
                <button className="admin-icon-button" type="button" aria-label={`Remove ${addOn.label || 'this add-on'}`} onClick={() => update((next) => { next.catalog.addOns = next.catalog.addOns!.filter((_, i) => i !== index); })}><Trash2 size={14} /><span className="admin-addon__remove">Remove</span></button>
              </div>
            ))}
            {(catalog.addOns?.length ?? 0) < MAX_ADD_ONS && (
              <button
                className="admin-button admin-button--small"
                type="button"
                onClick={() => update((next) => { next.catalog.addOns = [...(next.catalog.addOns ?? []), { id: `addon-${Date.now().toString(36)}`, label: '', price: 0, per: 'order' }]; })}
              >
                Add an add-on
              </button>
            )}
            <Issue issues={issues} path="catalog.addOns" />
          </Section>

          <Section id="deposit" title="Deposit" hint="Optional. Customers see it after they send their design. Card deposits go straight to your own Stripe account.">
            <div className="admin-radios">
              <label className="admin-check"><input type="radio" name="deposit" checked={deposit.mode === 'none'} onChange={() => update((next) => { next.deposit.mode = 'none'; })} /> No deposit</label>
              <label className="admin-check"><input type="radio" name="deposit" checked={deposit.mode === 'link'} onChange={() => update((next) => { next.deposit.mode = 'link'; })} /> Shop&apos;s payment link</label>
              <label className={cardReady ? 'admin-check' : 'admin-check admin-check--disabled'}><input type="radio" name="deposit" disabled={!cardReady && deposit.mode !== 'stripe'} checked={deposit.mode === 'stripe'} onChange={() => update((next) => { next.deposit.mode = 'stripe'; })} /> Card, through Stripe</label>
            </div>
            <StripeConnect tenantId={tenant.id} canManage={role !== 'staff'} onStatus={(status) => setCardReady(status.chargesEnabled)} />
            {deposit.mode !== 'none' && (
              <>
                {deposit.mode === 'link' && (
                  <label className="admin-field">
                    <span>Payment link</span>
                    <input type="url" placeholder="https://cash.app/$shop or a Square/Stripe link" value={deposit.link ?? ''} onChange={(event) => update((next) => { next.deposit.link = event.target.value.trim() || undefined; })} />
                    <Issue issues={issues} path="deposit.link" />
                  </label>
                )}
                <div className="admin-radios">
                  <label className="admin-check"><input type="radio" name="rule" checked={deposit.rule.type === 'fixed'} onChange={() => update((next) => { next.deposit.rule = { type: 'fixed', amount: 100 }; })} /> Fixed amount</label>
                  <label className="admin-check"><input type="radio" name="rule" checked={deposit.rule.type === 'percent'} onChange={() => update((next) => { next.deposit.rule = { type: 'percent', value: 25, min: 100, roundTo: 10 }; })} /> % of the estimate</label>
                </div>
                <div className="admin-grid admin-grid--prices">
                  {deposit.rule.type === 'fixed' ? (
                    <Money label="Deposit" value={deposit.rule.amount} onChange={(value) => update((next) => { if (next.deposit.rule.type === 'fixed') next.deposit.rule.amount = value; })} />
                  ) : (
                    <>
                      <Money label="Percent" step={1} suffix="%" value={deposit.rule.value} onChange={(value) => update((next) => { if (next.deposit.rule.type === 'percent') next.deposit.rule.value = value; })} />
                      <Money label="At least" value={deposit.rule.min} onChange={(value) => update((next) => { if (next.deposit.rule.type === 'percent') next.deposit.rule.min = value; })} />
                    </>
                  )}
                </div>
                <Issue issues={issues} path="deposit.rule" />
              </>
            )}
          </Section>

          <Section title="Leads and AI photos">
            <label className="admin-field">
              <span>Send leads to (up to 5 emails, comma separated)</span>
              <input
                value={emailsText}
                placeholder="orders@theirshop.com"
                onChange={(event) => {
                  setEmailsText(event.target.value);
                  update((next) => { next.leads.email = event.target.value.split(/[\s,;]+/).map((item) => item.trim().toLowerCase()).filter(Boolean); });
                }}
              />
              {tenant.kind !== 'shop' && !shop && <small className="admin-muted">Test shop: leads go to Magpollo whatever is set here.</small>}
              <Issue issues={issues} path="leads" />
            </label>
            {shop ? (
              <p>Your plan includes <strong>{(liveConfig ?? config).ai.monthlyGenerations} AI photos a month</strong>.</p>
            ) : (
            <div className="admin-grid admin-grid--prices">
              <Money label="AI photos per month" step={10} suffix="photos" value={config.ai.monthlyGenerations} onChange={(value) => update((next) => { next.ai.monthlyGenerations = Math.round(value); })} />
            </div>
            )}
            <small className="admin-muted">Mixed designs use more than one generation each. At the limit, customers still send their design and see the 3D view instead of a photo.</small>
          </Section>
        </div>
        {shop && showPreview && (
          <aside className="dash-preview" aria-label="Preview of your page">
            <div className="dash-preview__bar">
              <span>{draft ? `Preview · draft` : 'Your live page'}</span>
              <a href={draft ? previewHref(draft.version) : `/b/${tenant.slug}`} target="_blank" rel="noopener">Open ↗</a>
            </div>
            <div className="dash-preview__frame">
              <iframe key={`${previewKey}-${draft?.version ?? 0}`} title="Preview of your page" src={draft ? `/b/${tenant.slug}?preview=${draft.version}` : `/b/${tenant.slug}`} />
            </div>
          </aside>
        )}
        </div>
      )}
    </main>
  );
}
