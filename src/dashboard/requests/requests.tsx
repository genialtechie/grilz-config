import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { addLeadNote, deleteLeadData, LEADS_PAGE, listLeads, setLeadStatus } from '../../admin/data';
import { reasonText } from '../ui';

// The shop's requests, loaded once for the whole dashboard: Home, the list, an open
// request and the count in the menu all show the same ones.

export type Request = Awaited<ReturnType<typeof listLeads>>[number];

type Requests = {
  /** Null while the first page loads. */
  list: Request[] | null;
  /** Older pages are still coming in. */
  more: boolean;
  error: string;
  retry: () => void;
  setStatus: (request: Request, status: string) => Promise<void>;
  addNote: (request: Request, text: string) => Promise<void>;
  remove: (request: Request) => Promise<void>;
};

const Context = createContext<Requests | null>(null);
export const useRequests = () => useContext(Context)!;

/** Picture links last an hour, and new requests come in: look again when they return to the tab after a while. */
const STALE_MS = 5 * 60_000;

export function RequestsProvider({ shopId, children }: { shopId: string; children: ReactNode }) {
  const [list, setList] = useState<Request[] | null>(null);
  const [more, setMore] = useState(true);
  const [error, setError] = useState('');
  const [round, setRound] = useState(0);
  const loadedAt = useRef(0);

  useEffect(() => {
    let gone = false;
    setError('');
    const load = async () => {
      const seen = new Set<string>();
      let rows: Request[] = [];
      for (let from = 0; ; from += LEADS_PAGE) {
        const page = await listLeads(shopId, from);
        if (gone) return;
        // A request that arrives meanwhile moves the pages by one: skip one already on the list.
        rows = [...rows, ...page.filter((item) => !seen.has(item.id))];
        page.forEach((item) => seen.add(item.id));
        const done = page.length < LEADS_PAGE;
        // The newest page shows right away. On a second look the old list stays until the new one is whole.
        setList((now) => (done || !now || now.length <= rows.length ? rows : now));
        setMore(!done);
        if (done) break;
      }
      loadedAt.current = Date.now();
    };
    load().catch((reason) => !gone && setError(reasonText(reason)));
    return () => {
      gone = true;
    };
  }, [shopId, round]);

  useEffect(() => {
    const back = () => {
      if (document.visibilityState === 'visible' && loadedAt.current && Date.now() - loadedAt.current > STALE_MS) setRound((count) => count + 1);
    };
    window.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);
    return () => {
      window.removeEventListener('visibilitychange', back);
      window.removeEventListener('focus', back);
    };
  }, []);

  const patch = useCallback((id: string, change: (request: Request) => Request) => setList((now) => now?.map((item) => (item.id === id ? change(item) : item)) ?? null), []);

  const value = useMemo<Requests>(() => ({
    list, more, error,
    retry: () => setRound((count) => count + 1),
    setStatus: async (request, status) => {
      const from = request.status;
      patch(request.id, (item) => ({ ...item, status }));
      try {
        await setLeadStatus(request.id, status);
        patch(request.id, (item) => ({ ...item, history: [...item.history, { lead_id: request.id, type: 'status', created_at: new Date().toISOString(), data: { from, to: status } }] }));
      } catch (reason) {
        patch(request.id, (item) => ({ ...item, status: from }));
        throw reason;
      }
    },
    addNote: async (request, text) => {
      await addLeadNote(request, shopId, text);
      patch(request.id, (item) => ({ ...item, history: [...item.history, { lead_id: request.id, type: 'note', created_at: new Date().toISOString(), data: { text } }] }));
    },
    remove: async (request) => {
      await deleteLeadData(request.id);
      setList((now) => now?.filter((item) => item.id !== request.id) ?? null);
    },
  }), [list, more, error, patch, shopId]);

  return <Context.Provider value={value}>{children}</Context.Provider>;
}

/** "Fit: …" is for the bench; the row says what it is. */
export const designOf = (request: Pick<Request, 'spec'>) => (request.spec.summary ?? []).filter((line) => !/^fit:/i.test(line));
export const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
export const isPhone = (contact: string) => contact.startsWith('+');

/** Opens their messages with the first words written; they can change them before sending. */
export const textLink = (request: Request, shop: string) => {
  const design = designOf(request)[0];
  const body = `Hi ${firstName(request.name)}, it’s ${shop}. I got your grillz design${design ? ` (${design})` : ''}.`;
  return `sms:${request.contact}?&body=${encodeURIComponent(body)}`;
};
export const messageLink = (request: Request) => `https://ig.me/m/${encodeURIComponent(request.contact.replace(/^@/, ''))}`;
