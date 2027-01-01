import { lazy, Suspense } from 'react';
import { loadable } from './lib/loadable';
import { pageFile } from './lib/pageFile';
import { Route, Routes } from 'react-router-dom';
import HumanCheck from './components/HumanCheck';
import { CreatorShell } from './components/creator/CreatorShell';
import LandingPage from './components/landing/LandingPage';
import { useTabTitle } from './components/landing/pageHooks';
import { CONFIGURATOR_TITLE } from './components/landing/titles';
import { OwnSiteTenant } from './lib/tenant/ownSite';
import './App.css';

// The builder routes swap in the moment their code arrives (see loadable); the rest are plain lazy routes.
// The shopper's builder is the Grill Creator Lab (creator/, Nov 17). The old five-step Configurator stays in
// the repo because v1 shops still render it (ShopPage routes on builderVersion) — it is also the switch-back target.
const CreatorApp = loadable(() => import('./components/creator/CreatorApp'));
const ShopPage = loadable<{ slug?: string }>(() => import('./components/ShopPage'));
const AdminApp = lazy(() => import('./admin/AdminApp'));
const DashboardApp = lazy(() => import('./dashboard/DashboardApp'));
const SignupPage = lazy(() => import('./components/signup/SignupPage'));
const SetupPage = lazy(pageFile(() => import('./components/signup/SetupPage')));
const JewelersPage = lazy(pageFile(() => import('./components/landing/JewelersPage')));
const PricingPage = lazy(pageFile(() => import('./components/landing/PricingPage')));
const ClaimPage = lazy(() => import('./components/claim/ClaimPage'));
const LabPage = import.meta.env.DEV ? lazy(() => import('./lab/LabPage')) : null;
const AfterLab = import.meta.env.DEV ? lazy(() => import('./lab/AfterLab')) : null;
const PrivacyPage = lazy(pageFile(() => import('./components/legal/LegalPage').then((module) => ({ default: module.PrivacyPage }))));
const TermsPage = lazy(pageFile(() => import('./components/legal/LegalPage').then((module) => ({ default: module.TermsPage }))));

// On a shop's own domain (build.theirshop.com) the server marks the page with
// <meta name="vvs-shop">, and "/" is that shop's builder instead of our landing page.
const customDomainShop = typeof document === 'undefined' ? null : document.querySelector<HTMLMetaElement>('meta[name="vvs-shop"]')?.content || null;

function ConfiguratorLoader() {
  return (
    <div className="route-loader" role="status">
      <span />
      Loading custom commerce experience
    </div>
  );
}

/** VVS Lab's own builder. */
function ConfiguratorPage() {
  useTabTitle(CONFIGURATOR_TITLE);
  return (
    <OwnSiteTenant>
      <CreatorApp fallback={<CreatorShell />} />
    </OwnSiteTenant>
  );
}

function App() {
  return (
    <Routes>
      <Route
        path="/"
        element={
          customDomainShop ? (
            <ShopPage slug={customDomainShop} fallback={<CreatorShell />} />
          ) : (
            <OwnSiteTenant>
              <LandingPage />
            </OwnSiteTenant>
          )
        }
      />
      <Route
        path="/configurator"
        element={<ConfiguratorPage />}
      />
      <Route
        path="/b/:slug/*"
        element={<ShopPage fallback={<CreatorShell />} />}
      />
      {LabPage && <Route path="/lab" element={<Suspense fallback={null}><LabPage /></Suspense>} />}
      {AfterLab && <Route path="/lab/after" element={<Suspense fallback={null}><AfterLab /></Suspense>} />}
      <Route path="/human-check" element={<HumanCheck />} />
      <Route path="/signup" element={<Suspense fallback={null}><SignupPage /></Suspense>} />
      <Route path="/signup/:slug" element={<Suspense fallback={null}><SetupPage /></Suspense>} />
      <Route path="/jewelers" element={<Suspense fallback={null}><JewelersPage /></Suspense>} />
      <Route path="/pricing" element={<Suspense fallback={null}><PricingPage /></Suspense>} />
      <Route path="/claim/*" element={<Suspense fallback={null}><ClaimPage /></Suspense>} />
      <Route path="/privacy" element={<Suspense fallback={null}><PrivacyPage /></Suspense>} />
      <Route path="/terms" element={<Suspense fallback={null}><TermsPage /></Suspense>} />
      <Route
        path="/dashboard/*"
        element={
          <Suspense fallback={<ConfiguratorLoader />}>
            <DashboardApp />
          </Suspense>
        }
      />
      <Route
        path="/admin/*"
        element={
          <Suspense fallback={<ConfiguratorLoader />}>
            <AdminApp />
          </Suspense>
        }
      />
    </Routes>
  );
}

export default App;
