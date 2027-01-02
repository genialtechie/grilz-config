/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_POSTHOG_PROJECT_TOKEN: string;
  readonly VITE_POSTHOG_HOST: string;
  /** Mixpanel project token ("Magpollo" project). Optional: the app runs
   *  without it and Mixpanel simply stays off until it is set. */
  readonly VITE_MIXPANEL_PROJECT_TOKEN?: string;
  /** Optional: where "Start your plan" goes until card billing ships (e.g. a Stripe Payment Link). */
  readonly VITE_PLAN_PAYMENT_LINK?: string;
  /** Firebase web app config for shopper phone codes (src/lib/phoneAuth.ts). Without them, dev codes. */
  readonly VITE_FIREBASE_API_KEY?: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN?: string;
  readonly VITE_FIREBASE_PROJECT_ID?: string;
  readonly VITE_FIREBASE_APP_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** Set by vite.config.ts: whether this build has the sample shop. */
declare const __SAMPLE_SHOP__: boolean;
