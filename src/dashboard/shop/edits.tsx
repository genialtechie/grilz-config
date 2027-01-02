import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check } from 'lucide-react';
import type { MyShop } from '../../admin/data';
import { parseTenantConfig, type TenantConfig } from '../../lib/tenant/schema';
import { liveConfig, loadShopConfig, publishChange, type Loaded } from '../shopConfig';
import { Dialog, reasonText } from '../ui';

// One page of shop settings (Charles, Jan 1 2027): change what you like, press Save
// once, and customers see it. Each page owns its part of the config, so saving one
// never touches what a teammate changed on another.

type Part = 'brand' | 'catalog' | 'pricing' | 'policies' | 'deposit' | 'leads' | 'builderVersion';

/** What's wrong, in words for a jeweler. The schema's own words are for us. */
export const plainIssue = ({ path, message }: { path: string; message: string }): string => {
  if (path === 'brand.name') return 'Your shop needs a name of at least 2 letters.';
  if (path === 'brand.instagram') return 'Check your Instagram name: letters, numbers, dots and underscores.';
  if (path === 'brand.accent') return 'Pick a color, or type one like #C9A45C.';
  if (path.startsWith('policies')) return 'Write at least a short sentence, or leave it empty.';
  if (path.startsWith('leads.email')) return /at most/i.test(message) ? 'Up to 5 emails.' : 'One of those emails isn’t right.';
  if (path === 'deposit.link') return 'Add your payment link. It starts with https://';
  if (path.startsWith('catalog.addOns')) return /name/i.test(message) ? message : 'Each extra needs a name.';
  if (path === 'catalog.settings') return 'Keep at least one stone setting on.';
  if (path === 'catalog.molds') return 'Keep at least one way to get their fit.';
  if (path.startsWith('catalog.inscription')) return 'Keep at least one lettering style on, or switch lettering off.';
  if (path.startsWith('catalog.charms')) return 'Keep at least one charm on, or switch charms off.';
  if (path.startsWith('pricing.volume')) return /one discount/.test(message) ? message : 'Discounts are 1 to 90%, from 2 to 32 teeth.';
  if (path.startsWith('pricing.positions')) return 'Back teeth are 25 to 400% of a front tooth.';
  return message;
};

// Edits left on a page (the phone's Back button) are there when they come back to it.
const left = new Map<string, TenantConfig>();

const pick = (config: TenantConfig, parts: readonly Part[]) => Object.fromEntries(parts.map((part) => [part, config[part]])) as Partial<TenantConfig>;

export type Edits = {
  config: TenantConfig;
  /** What customers see now. */
  saved: TenantConfig;
  loaded: Loaded;
  update: (change: (next: TenantConfig) => void) => void;
  dirty: boolean;
  undo: () => void;
  /** Resolves true once it's live. `final`: the config to save, when the page adds to it. */
  save: (final?: TenantConfig) => Promise<boolean>;
  busy: boolean;
  error: string;
  setError: (text: string) => void;
  /** Just saved: cleared by the next change. */
  done: boolean;
  /** Goes up with every save, for the builder beside the page. */
  version: number;
  owner: boolean;
};

export function useShopEdits(shop: MyShop, page: string, parts: readonly Part[]): Edits | { config: null; error: string; retry: () => void } {
  const { slug } = shop;
  const key = `${slug}:${page}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [edited, setEdited] = useState<TenantConfig | null>(null);
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const names = parts.join();

  useEffect(() => {
    let gone = false;
    setFailed('');
    loadShopConfig(slug, true)
      .then((result) => {
        if (gone) return;
        if (!result) throw new Error('Couldn’t open your shop’s settings. Try again.');
        setLoaded(result);
        const kept = left.get(key);
        setEdited(kept ? { ...liveConfig(result), ...pick(kept, names.split(',') as Part[]) } : null);
      })
      .catch((reason) => !gone && setFailed(reasonText(reason)));
    return () => {
      gone = true;
    };
  }, [slug, key, names, attempt]);

  const saved = useMemo(() => (loaded ? liveConfig(loaded) : null), [loaded]);
  const dirty = Boolean(edited && saved && JSON.stringify(pick(edited, parts)) !== JSON.stringify(pick(saved, parts)));
  useEffect(() => {
    if (dirty && edited) left.set(key, edited);
    else left.delete(key);
  }, [dirty, edited, key]);

  const update = useCallback((change: (next: TenantConfig) => void) => {
    setEdited((current) => {
      const next = structuredClone(current ?? saved!);
      change(next);
      return next;
    });
    setDone(false);
    setError('');
  }, [saved]);

  if (!loaded || !saved) return { config: null, error: failed, retry: () => setAttempt((count) => count + 1) };
  const config = edited ?? saved;
  const save = async (final: TenantConfig = config) => {
    // An email box left empty is no email.
    const parsed = parseTenantConfig({ ...saved, ...pick({ ...final, leads: { ...final.leads, email: final.leads.email.filter(Boolean) } }, parts) });
    if (!parsed.ok) {
      setError(plainIssue(parsed.issues[0]));
      return false;
    }
    setBusy(true);
    setError('');
    try {
      await publishChange(slug, (now) => ({ ...now, ...pick(parsed.config, parts) }));
      // Read back: the server has the last word on what the plan covers.
      const now = await loadShopConfig(slug, true);
      left.delete(key);
      if (now) setLoaded(now);
      setEdited(null);
      setDone(true);
      return true;
    } catch (reason) {
      setError(reasonText(reason));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return {
    config, saved, loaded, update, dirty, save, busy, error, setError, done,
    undo: () => {
      left.delete(key);
      setEdited(null);
      setError('');
    },
    version: loaded.configs.find((row) => row.status === 'published')?.version ?? loaded.configs[0]?.version ?? 0,
    owner: shop.role !== 'staff',
  };
}

/** Asks before a link takes them away from changes they haven't saved. */
function LeaveGuard({ dirty, onSave, onUndo }: { dirty: boolean; onSave: () => Promise<boolean>; onUndo: () => void }) {
  const navigate = useNavigate();
  const [to, setTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!dirty) return;
    const click = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!link || link.target === '_blank' || event.metaKey || event.ctrlKey || link.origin !== window.location.origin || link.pathname === window.location.pathname) return;
      event.preventDefault();
      event.stopPropagation();
      setTo(link.pathname + link.search);
    };
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    // Before the router's own click handler.
    window.addEventListener('click', click, true);
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('click', click, true);
      window.removeEventListener('beforeunload', warn);
    };
  }, [dirty]);
  if (!to) return null;
  return (
    <Dialog
      title="Save your changes first?"
      onClose={() => setTo(null)}
      actions={<>
        <button className="vd-button vd-button--main" type="button" disabled={busy} onClick={() => {
          setBusy(true);
          void onSave().then((ok) => {
            setBusy(false);
            setTo(null);
            if (ok) navigate(to);
          });
        }}>{busy ? 'Saving…' : 'Save'}</button>
        <button className="vd-button" type="button" disabled={busy} onClick={() => { onUndo(); setTo(null); navigate(to); }}>Leave without saving</button>
      </>}
    >
      <p>Customers don’t see them yet.</p>
    </Dialog>
  );
}

/** The one Save on a page. It shows up with the first change, and says when customers see it. */
export function SaveBar({ edits, live, onSave, onUndo, dirty = edits.dirty, label = 'Save', always }: { edits: Edits; live: boolean; onSave?: () => Promise<boolean>; onUndo?: () => void; dirty?: boolean; label?: string; always?: ReactNode }) {
  const save = onSave ?? (() => edits.save());
  const undo = onUndo ?? edits.undo;
  const open = dirty || edits.busy || Boolean(edits.error) || edits.done;
  return (
    <>
      <LeaveGuard dirty={dirty} onSave={save} onUndo={undo} />
      {(open || always) && (
        <div className="vd-save" data-open={open || undefined}>
          {always}
          <div className="vd-save__said" role="status">
            {edits.error ? <span className="vd-error">{edits.error}</span>
              : edits.busy ? null
              : dirty ? 'Not saved yet'
              : edits.done ? <><Check size={16} aria-hidden="true" /> {live ? 'Saved. Customers see this now.' : 'Saved.'}</> : null}
          </div>
          {(dirty || edits.busy) && (
            <div className="vd-save__buttons">
              <button className="vd-button" type="button" disabled={edits.busy} onClick={undo}>Undo</button>
              <button className="vd-button vd-button--main" type="button" disabled={edits.busy} onClick={() => void save()}>{edits.busy ? 'Saving…' : label}</button>
            </div>
          )}
        </div>
      )}
    </>
  );
}

const WIDE = '(min-width: 1240px)';
/** Their real builder beside the page, on screens with room. It catches up when they save. */
export function BuilderBeside({ slug, version }: { slug: string; version: number }) {
  const [wide, setWide] = useState(() => Boolean(window.matchMedia?.(WIDE).matches));
  useEffect(() => {
    const query = window.matchMedia?.(WIDE);
    if (!query) return;
    const change = () => setWide(query.matches);
    query.addEventListener('change', change);
    return () => query.removeEventListener('change', change);
  }, []);
  if (!wide) return null;
  return (
    <aside className="vd-beside" aria-label="Your builder">
      <p>Your builder<small>Updates when you save</small></p>
      <iframe key={version} title="Your builder" src={`/b/${slug}?preview=${version}`} />
    </aside>
  );
}

/** The page around the form: loading, a failed load, read-only for staff, and the builder beside it. */
export function EditPage({ shop, edits, beside = true, bar, children }: { shop: MyShop; edits: ReturnType<typeof useShopEdits>; beside?: boolean; bar?: ReactNode; children: (edits: Edits) => ReactNode }) {
  if (!edits.config) {
    return edits.error
      ? <div className="vd-page"><p className="vd-error" role="alert">{edits.error}</p><button className="vd-button" type="button" onClick={edits.retry}>Try again</button></div>
      : <div className="vd-page"><p className="vd-hint" role="status">Loading…</p></div>;
  }
  const ready = edits as Edits;
  return (
    <div className={`vd-edit${beside ? ' vd-edit--beside' : ''}`}>
      <div className="vd-edit__form">
        <div className="vd-page">
          {!ready.owner && <p className="vd-hint">Only the shop owner can change this page.</p>}
          <fieldset disabled={!ready.owner}>{children(ready)}</fieldset>
        </div>
        {ready.owner && (bar ?? <SaveBar edits={ready} live={shop.status === 'live'} />)}
      </div>
      {beside && <BuilderBeside slug={shop.slug} version={ready.version} />}
    </div>
  );
}
