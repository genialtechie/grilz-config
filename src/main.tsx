// First: takes an emailed sign-in token out of the URL before anything reads it.
import './lib/emailSignIn.ts';
import { StrictMode } from 'react';
import { PostHogProvider } from '@posthog/react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './index.css';
import App from './App.tsx';
import {
  filterAndEnrichAnalyticsEvent,
  initMixpanel,
  isInternalTraffic,
} from './lib/analytics.ts';

const postHogOptions = {
  api_host: import.meta.env.VITE_POSTHOG_HOST,
  defaults: '2026-05-30',
  capture_pageview: 'history_change',
  // Every visitor gets a person profile (first source, visit count, repeat visits), not only identified ones.
  person_profiles: 'always',
  before_send: filterAndEnrichAnalyticsEvent,
  // Uncaught errors and unhandled promise rejections go to PostHog error tracking (internal traffic is dropped by before_send).
  capture_exceptions: true,
  disable_session_recording: isInternalTraffic,
} as const;

// Mixpanel stays off when VITE_MIXPANEL_PROJECT_TOKEN is unset (local dev
// without the var, or before Vercel env vars are set after merge).
initMixpanel();

const start = () =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <PostHogProvider
        apiKey={import.meta.env.VITE_POSTHOG_PROJECT_TOKEN}
        options={postHogOptions}
      >
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </PostHogProvider>
    </StrictMode>
  );

// Before the app: the sample shop answers for the database from the first request.
if (__SAMPLE_SHOP__ && /^\/(dashboard|b)\/sample-shop(\/|$)/.test(window.location.pathname)) {
  void import('./lab/sampleShop.ts').then(({ installSampleShop }) => {
    installSampleShop();
    start();
  });
} else {
  start();
}
