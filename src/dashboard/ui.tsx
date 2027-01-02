import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Check, Copy } from 'lucide-react';
import { breakable } from '../admin/breakable';

// The dashboard's shared pieces, in the Magpollo Engine's look (MAG-261): lists with
// hairlines on one white panel, labels on the left, no cards. Classes are vd- (desk.css).

/** A titled part of a page. */
export function Section({ title, hint, action, children }: { title?: string; hint?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="vd-section">
      {(title || action) && (
        <div className="vd-section__head">
          {title && <h2>{title}</h2>}
          {action}
        </div>
      )}
      {hint && <p className="vd-hint">{hint}</p>}
      {children}
    </section>
  );
}

/** A label with its control on the right (under it on a phone when it's wide). */
export function Field({ label, hint, error, wide = false, children }: { label: string; hint?: ReactNode; error?: string; wide?: boolean; children: ReactNode }) {
  return (
    <label className={`vd-field${wide ? ' vd-field--wide' : ''}`}>
      <span>{label}{hint && <small>{hint}</small>}</span>
      <div>
        {children}
        {error && <small className="vd-error" role="alert">{error}</small>}
      </div>
    </label>
  );
}

export function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className="vd-switch" onClick={() => onChange(!on)}><i /></button>;
}

/** Something customers can pick: on or off, and what it costs while it's on. */
export function OptionRow({ label, detail, on, onChange, children }: { label: string; detail?: string; on: boolean; onChange: (on: boolean) => void; children?: ReactNode }) {
  return (
    <div className="vd-option" data-on={on || undefined}>
      <Switch label={label} on={on} onChange={onChange} />
      <span>{label}{detail && <small>{detail}</small>}</span>
      {on && children && <div className="vd-option__price">{children}</div>}
    </div>
  );
}

const readNumber = (text: string, negative: boolean): number | undefined => {
  const clean = text.replace('−', '-').replace(/[^\d.-]/g, '');
  if (!/^-?\d*\.?\d*$/.test(clean) || !/\d/.test(clean)) return undefined;
  const value = Number(clean);
  return Number.isFinite(value) && (negative || value >= 0) ? value : undefined;
};

/** A number with its unit. Keeps what's typed as typed; an empty box is 0, unless `onEmpty` says what it means. */
export function Amount({ label, value, onChange, onEmpty, prefix = '$', suffix, negative = false, max = 100_000, placeholder = '0' }: { label: string; value: number | undefined; onChange: (value: number) => void; onEmpty?: () => void; prefix?: string; suffix?: string; negative?: boolean; max?: number; placeholder?: string }) {
  const show = (amount: number | undefined) => (amount === undefined ? '' : String(amount));
  const [text, setText] = useState(show(value));
  const typed = useRef<number | undefined>(value);
  useEffect(() => {
    // Changed from outside (Undo, another control), not by this box.
    if (value !== typed.current) setText(show(value));
    typed.current = value;
  }, [value]);
  return (
    <span className="vd-amount">
      {prefix && <em>{prefix}</em>}
      <input
        aria-label={label}
        inputMode={negative ? 'text' : 'decimal'}
        autoComplete="off"
        placeholder={placeholder}
        value={text}
        onChange={(event) => {
          const raw = event.target.value;
          setText(raw);
          const next = raw.trim() === '' ? (onEmpty ? undefined : 0) : readNumber(raw, negative);
          if (next === undefined) return raw.trim() === '' ? onEmpty?.() : undefined;
          typed.current = Math.min(max, next);
          onChange(typed.current);
        }}
        onBlur={() => setText(show(value))}
      />
      {suffix && <em>{suffix}</em>}
    </span>
  );
}

/** One of a few. */
export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void }) {
  return (
    <div className="vd-choice" role="group" aria-label={label}>
      {options.map(([id, text]) => <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>{text}</button>)}
    </div>
  );
}

export function useCopy() {
  const [copied, setCopied] = useState(false);
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // The clipboard can be blocked; the text on screen selects in one tap.
    }
  };
  return { copied, copy };
}

/** The shop's link, with Copy. */
export function CopyLink({ slug }: { slug: string }) {
  const { copied, copy } = useCopy();
  return (
    <div className="vd-link">
      <span>{breakable(`${window.location.host}/b/`)}<b>{slug}</b></span>
      <button className="vd-button" type="button" onClick={() => void copy(`${window.location.origin}/b/${slug}`)}>{copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}{copied ? 'Copied' : 'Copy'}</button>
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="vd-empty"><strong>{title}</strong>{children}</div>;
}

/** A question before something that can't be taken back. */
export function Dialog({ title, children, actions, onClose }: { title: string; children?: ReactNode; actions: ReactNode; onClose: () => void }) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>('button')?.focus();
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && close.current();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      before?.focus?.();
    };
  }, []);
  return (
    <div className="vd-modal" role="presentation" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div className="vd-modal__box" role="dialog" aria-modal="true" aria-labelledby={id} ref={box}>
        <h2 id={id}>{title}</h2>
        {children}
        <div className="vd-modal__actions">{actions}</div>
      </div>
    </div>
  );
}

export function Tabs({ label, items, current }: { label: string; items: readonly { to: string; label: string }[]; current: string }) {
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    bar.current?.querySelector('[aria-current]')?.scrollIntoView?.({ inline: 'center', block: 'nearest' });
  }, [current]);
  return (
    <nav className="vd-tabs" aria-label={label} ref={bar}>
      {items.map((item) => <Link key={item.to} to={item.to} aria-current={item.to === current ? 'page' : undefined}>{item.label}</Link>)}
    </nav>
  );
}

export const usd = (value: number) => `$${Math.round(Number(value)).toLocaleString('en-US')}`;
export const reasonText = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason));

/** "5m", "2h", "3d", then the date. */
export const ago = (iso: string, now = Date.now()) => {
  const minutes = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`;
  if (minutes < 7 * 24 * 60) return `${Math.floor(minutes / 1440)}d`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};
