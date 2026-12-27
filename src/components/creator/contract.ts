// The hand-off points between the four build tracks (Nov 17). Change a type here only together with
// every track that uses it, and note it in docs/redesign/build/LOG.md.
import type { Promo } from '../../lib/promo';
import type { MoldId, RenderSpec } from '../../lib/renderSpec';
import type { PhotoStill } from '../../lib/photoStage';

/** What the builder hands to the screens after Done. */
export type CreatorDesign = {
  /** The full design, as POST /api/leads takes it. */
  spec: RenderSpec;
  /** One line for people: "6 × 6 · 14K yellow gold · iced canines". */
  summary: string;
  /** Estimate in dollars, from lib/pricing (the server recomputes it). */
  total: number;
  /** Deposit in dollars if the shop takes one, else null. */
  deposit: number | null;
  /** A still of the 3D (data URL) for the lead and the studio photo. */
  preview: string;
  /** Tooth masks for mixed designs (one per tooth group that differs), for a studio photo made without `photo`. */
  masks?: { kind: string; indices: number[]; mask: string }[];
  /** The photo stage's still (the exact piece, posed and lit), for the studio photo. */
  photo?: PhotoStill | null;
  /** Their own words and picture when the AI built it, sent to the shop as "their idea". */
  idea?: { words?: string; picture?: string };
};

/** What they filled in on Your grill, kept while they go back to change the design. */
export type AfterDraft = {
  name: string;
  phone: string;
  note: string;
  mold?: MoldId;
  addOns: string[];
  promoCode: string;
  promo: Promo | null;
  promoMessage: string;
  /** They tapped "Change" on the number this device remembers: `phone` is the new one. */
  changing?: boolean;
};

/** Props of the after-Done flow (Your grill → phone + code → Sent). Owned by the after track. */
export type AfterFlowProps = {
  design: CreatorDesign;
  /** Your grill starts from this and keeps it up to date; null for a new build, or once the design is sent. */
  kept?: { current: AfterDraft | null };
  /** The estimate as it stands here: the fitting, extras and a promo code change it. */
  onTotal?: (total: number) => void;
  /** Back to the builder with the design kept. */
  onKeepEditing: () => void;
  /** Start a new build from the start page. */
  onStartOver: () => void;
};
