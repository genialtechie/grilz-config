import { useRef, useState, type ClipboardEvent, type DragEvent } from 'react';
import { Loader2, Paperclip } from 'lucide-react';
import type { ReadPrices } from '../../lib/readPrices';
import { listFiles } from './listFiles';

// The box over the price table (MAG-258): their own price list goes in, as photos,
// a PDF or pasted text, and comes back as prices in the table below to check.

export function PriceListBox({ read, onRead }: { read: (list: { text: string; files: string[] }) => Promise<ReadPrices>; onRead: (prices: ReadPrices) => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);

  const send = async (picked: File[]) => {
    if (busy) return;
    if (!picked.length && /^\s*(https?:\/\/|www\.)\S+\s*$/i.test(text)) return setError('We can’t open links yet. Add a screenshot of it, or paste the prices.');
    setBusy(true);
    setError('');
    try {
      const list = await listFiles(picked);
      onRead(await read({ text: [text.trim(), list.text].filter(Boolean).join('\n\n'), files: list.files }));
      setText('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Couldn’t read that. Try again.');
    } finally {
      setBusy(false);
    }
  };
  const paste = (event: ClipboardEvent) => {
    const files = [...event.clipboardData.files];
    if (!files.length) return;
    event.preventDefault();
    void send(files);
  };
  const drop = (event: DragEvent) => {
    event.preventDefault();
    const files = [...event.dataTransfer.files];
    if (files.length) void send(files);
  };

  return (
    <section className="su-list" aria-labelledby="su-list" onDragOver={(event) => event.preventDefault()} onDrop={drop}>
      <h2 id="su-list">Already have a price list?</h2>
      <p className="su-muted">Add it here and we’ll fill in the prices below. You check them.</p>
      <div className="su-list__box" data-busy={busy || undefined}>
        <textarea aria-label="Your price list" rows={3} maxLength={12000} value={text} disabled={busy} placeholder="Paste your prices, or add a photo, screenshot or PDF" onChange={(event) => setText(event.target.value)} onPaste={paste} />
        <div>
          <button type="button" className="su-pill" disabled={busy} onClick={() => input.current?.click()}><Paperclip size={17} aria-hidden="true" /> Photo or file</button>
          <input ref={input} type="file" multiple hidden accept="image/*,application/pdf,text/plain,text/csv,.csv,.txt" onChange={(event) => { const files = [...(event.target.files ?? [])]; event.target.value = ''; if (files.length) void send(files); }} />
          {(text.trim() || busy) && <button type="button" className="su-pill su-pill--ink" disabled={busy} onClick={() => void send([])}>{busy ? <><Loader2 className="su-spin" size={17} aria-hidden="true" /> Reading…</> : 'Fill in my prices'}</button>}
        </div>
      </div>
      <p className="su-sr" role="status">{busy ? 'Reading your price list. This can take half a minute.' : ''}</p>
      {error && <p className="su-error" role="alert">{error}</p>}
    </section>
  );
}
