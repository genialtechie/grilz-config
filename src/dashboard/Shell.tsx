import { useEffect, useState, type ReactNode } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { BarChart3, ChevronLeft, ExternalLink, House, Inbox, LogOut, Menu, Settings, Share2, Store, X, type LucideIcon } from 'lucide-react';
import type { MyShop } from '../admin/data';
import { supabase } from '../admin/supabase';
import { TrialGate } from './gates';
import { HomePage } from './HomePage';
import { PromoCodes } from './PromoCodes';
import { PromptLine } from './PromptLine';
import { RequestPage } from './requests/RequestPage';
import { RequestsPage } from './requests/RequestsPage';
import { RequestsProvider, useRequests } from './requests/requests';
import { DataPage, NotificationsPage, PaymentsPage, PlanPage } from './SettingsPages';
import { LinkPage } from './SharePages';
import { LookPage } from './shop/LookPage';
import { OptionsPage } from './shop/OptionsPage';
import { PoliciesPage } from './shop/PoliciesPage';
import { PricesPage } from './shop/PricesPage';
import { StatsPage } from './StatsPage';
import { TeamPanel } from './TeamPanel';
import { Tabs } from './ui';
import { DomainCard, EmbedSection } from './WebsitePanel';
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '../components/signup/signup.css';

// The dashboard's frame (MAG-261): the Magpollo Engine's gray ground and one white
// panel, VVS Lab's name and black buttons. Menu on the left; behind a button on a phone.

const MENU: { path: string; label: string; icon: LucideIcon }[] = [
  { path: '', label: 'Home', icon: House },
  { path: '/requests', label: 'Requests', icon: Inbox },
  { path: '/shop', label: 'Shop', icon: Store },
  { path: '/share', label: 'Share', icon: Share2 },
  { path: '/stats', label: 'Stats', icon: BarChart3 },
  { path: '/settings', label: 'Settings', icon: Settings },
];
const SHOP_TABS = [['', 'Prices'], ['/options', 'Options'], ['/look', 'Look'], ['/policies', 'Policies']] as const;
const SHARE_TABS = [['', 'Link'], ['/website', 'Website'], ['/promos', 'Promo codes']] as const;
const SETTINGS_TABS = [['/payments', 'Payments'], ['/team', 'Team'], ['/notifications', 'Notifications'], ['/domain', 'Domain'], ['/data', 'Your data']] as const;

function MenuList({ base, current }: { base: string; current: string }) {
  const { list } = useRequests();
  const waiting = list?.filter((item) => item.status === 'new').length ?? 0;
  return (
    <nav aria-label="Dashboard">
      {MENU.map(({ path, label, icon: Icon }) => (
        <Link key={label} to={`${base}${path}`} aria-current={current === path ? 'page' : undefined}>
          <Icon size={17} aria-hidden="true" /><span>{label}</span>
          {path === '/requests' && waiting > 0 && <small aria-label={`${waiting} waiting`}>{waiting}</small>}
        </Link>
      ))}
    </nav>
  );
}

function Sidebar({ shops, shop, email, current, open, onClose }: { shops: MyShop[]; shop: MyShop; email: string; current: string; open: boolean; onClose: () => void }) {
  return (
    <>
      {open && <div className="vd-shade" role="presentation" onClick={onClose} />}
      <div className="vd-side" data-open={open || undefined}>
        <div className="vd-side__top">
          <img src="/assets/email/vvs-mark-3d.png" alt="VVS Lab" width={50} height={22} />
          <div><strong>{shop.name}</strong>{shops.length > 1 && <Link to="/dashboard">Switch shop</Link>}</div>
          <button className="vd-icon vd-side__x" type="button" aria-label="Close menu" onClick={onClose}><X size={19} /></button>
        </div>
        <MenuList base={`/dashboard/${shop.slug}`} current={current} />
        <div className="vd-side__foot">
          <a href={`/b/${shop.slug}`} target="_blank" rel="noopener"><ExternalLink size={17} aria-hidden="true" /><span>Open your builder</span></a>
          <button type="button" onClick={() => void supabase().auth.signOut()}><LogOut size={17} aria-hidden="true" /><span>Sign out<small>{email}</small></span></button>
        </div>
      </div>
    </>
  );
}

/** Where old links go: emails we already sent, Stripe coming back, bookmarks. */
function oldLink(rest: string, search: string, hash: string): string | null {
  const query = new URLSearchParams(search);
  if (rest === '/website') return '/share';
  if (rest === '/team') return '/settings/team';
  if (rest === '/shop' && (hash === '#deposit' || query.has('stripe'))) return '/settings/payments';
  return null;
}

function Page({ shops, shop, email, reload }: { shops: MyShop[]; shop: MyShop; email: string; reload: () => void }) {
  const { pathname, search, hash } = useLocation();
  const { list } = useRequests();
  const [open, setOpen] = useState(false);
  const base = `/dashboard/${shop.slug}`;
  const rest = pathname.slice(base.length).replace(/\/$/, '');
  const current = MENU.find((item) => item.path && (rest === item.path || rest.startsWith(`${item.path}/`))) ?? MENU[0];
  const request = rest.startsWith('/requests/') ? list?.find((item) => rest.endsWith(item.id)) : undefined;
  const title = rest.startsWith('/requests/') ? request?.name ?? 'Request' : current.label;
  const owner = shop.role !== 'staff';

  useEffect(() => {
    setOpen(false);
    window.scrollTo?.(0, 0);
  }, [pathname]);
  useEffect(() => {
    document.title = `${title} · ${shop.name}`;
  }, [title, shop.name]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const moved = oldLink(rest, search, hash);
  if (moved) return <Navigate to={`${base}${moved}`} replace />;

  const tabbed = (root: string, items: readonly (readonly [string, string])[], page: ReactNode) => (
    <><Tabs label={current.label} current={`${base}${rest}`} items={items.map(([path, label]) => ({ to: `${base}${root}${path}`, label }))} />{page}</>
  );
  const shopPage = (page: ReactNode) => tabbed('/shop', SHOP_TABS, page);
  const sharePage = (page: ReactNode) => tabbed('/share', SHARE_TABS, page);
  const settingsPage = (page: ReactNode) => tabbed('/settings', owner ? [['', 'Plan'], ...SETTINGS_TABS] : SETTINGS_TABS, page);

  return (
    <div className="vd">
      <Sidebar shops={shops} shop={shop} email={email} current={current.path} open={open} onClose={() => setOpen(false)} />
      <div className="vd-panel">
        <header className="vd-top">
          <button className="vd-icon vd-top__menu" type="button" aria-label="Open menu" aria-expanded={open} onClick={() => setOpen(true)}><Menu size={20} /></button>
          {rest.startsWith('/requests/') && <Link className="vd-top__back" to={`${base}/requests`} aria-label="All requests"><ChevronLeft size={18} aria-hidden="true" /><span>Requests</span></Link>}
          <h1>{title}</h1>
        </header>
        <PromptLine shop={shop} email={email} reload={reload} />
        <main>
          <Routes>
            <Route index element={<HomePage shop={shop} />} />
            <Route path="requests" element={<RequestsPage shop={shop} />} />
            <Route path="requests/:id" element={<RequestPage shop={shop} />} />
            <Route path="shop" element={shopPage(<PricesPage shop={shop} />)} />
            <Route path="shop/options" element={shopPage(<OptionsPage shop={shop} />)} />
            <Route path="shop/look" element={shopPage(<LookPage shop={shop} reload={reload} />)} />
            <Route path="shop/policies" element={shopPage(<PoliciesPage shop={shop} />)} />
            <Route path="share" element={sharePage(<LinkPage shop={shop} />)} />
            <Route path="share/website" element={sharePage(<div className="vd-page"><EmbedSection shop={shop} /></div>)} />
            <Route path="share/promos" element={sharePage(<div className="vd-page"><PromoCodes shop={shop} /></div>)} />
            <Route path="stats" element={<StatsPage shop={shop} />} />
            <Route path="settings" element={owner ? settingsPage(<PlanPage shop={shop} />) : <Navigate to={`${base}/settings/team`} replace />} />
            <Route path="settings/payments" element={settingsPage(<PaymentsPage shop={shop} />)} />
            <Route path="settings/team" element={settingsPage(<div className="vd-page"><TeamPanel shop={shop} /></div>)} />
            <Route path="settings/notifications" element={settingsPage(<NotificationsPage shop={shop} />)} />
            <Route path="settings/domain" element={settingsPage(<div className="vd-page"><DomainCard shop={shop} /></div>)} />
            <Route path="settings/data" element={settingsPage(<DataPage shop={shop} />)} />
            <Route path="*" element={<Navigate to={base} replace />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}

export function Shell({ shops, email, reload }: { shops: MyShop[]; email: string; reload: () => void }) {
  const { slug = '' } = useParams();
  const shop = shops.find((item) => item.slug === slug);
  if (!shop) return <Navigate to="/dashboard" replace />;
  return (
    <TrialGate shop={shop} reload={reload}>
      <RequestsProvider key={shop.id} shopId={shop.id}><Page shops={shops} shop={shop} email={email} reload={reload} /></RequestsProvider>
    </TrialGate>
  );
}
