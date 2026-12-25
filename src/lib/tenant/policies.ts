// What a shop tells shoppers about delivery, returns and warranty (MAG-211).
// The answers live in the shop's config (TenantConfig.policies), not in the
// components: the landing FAQ and the after-Done screen both read them from
// here. A shop that hasn't written its own gets the platform's generic
// answers, which say the shop confirms the details — no timeline or promise
// is invented for a shop that never gave one.
import type { TenantConfig } from './schema.js';

export type PolicyKey = 'delivery' | 'returns' | 'warranty';
export type Policies = { [K in PolicyKey]?: string };

export const POLICY_QUESTIONS: Record<PolicyKey, string> = {
  delivery: 'How long does delivery take?',
  returns: 'Can I return my grillz?',
  warranty: 'Is there a warranty?',
};

/**
 * The generic answers, for a shop that hasn't written its own. They say what
 * is true for every shop — grillz are made to order after the fitting, and
 * the shop confirms the rest — and nothing more.
 */
export const DEFAULT_POLICIES: Record<PolicyKey, string> = {
  delivery: 'Every grill is made to order, after your fitting. The shop confirms how long yours takes when you send your design.',
  returns: 'A finished grill is made for your teeth, so it can’t be returned. If the fit isn’t right, contact the shop — fit fixes are between you and the shop.',
  warranty: 'What’s covered — stones, fit and finish — is the shop’s call on each piece. Ask the shop what your grill is covered for before you pay.',
};

const POLICY_ORDER: PolicyKey[] = ['delivery', 'returns', 'warranty'];

/** One answer: the shop's own words when it wrote them, else the generic ones. */
export const policyAnswer = (config: Pick<TenantConfig, 'policies'>, key: PolicyKey): string =>
  config.policies?.[key]?.trim() || DEFAULT_POLICIES[key];

/** The three questions, in order, with the shop's answers. */
export const policyFaq = (config: Pick<TenantConfig, 'policies'>): [string, string][] =>
  POLICY_ORDER.map((key) => [POLICY_QUESTIONS[key], policyAnswer(config, key)] as [string, string]);

/**
 * While the shop types: keep the raw text, spaces and all. Trimming here would
 * delete the space as soon as it's typed. Only an empty answer is dropped.
 */
export const setPolicyText = (policies: Policies | undefined, key: PolicyKey, raw: string): Policies | undefined => {
  const next: Policies = { ...policies, [key]: raw };
  return Object.values(next).some(Boolean) ? next : undefined;
};

/** Whether leaving the box changes anything: an untouched or already trimmed answer doesn't. */
export const policyNeedsCommit = (policies: Policies | undefined, key: PolicyKey): boolean => commitPolicyText(policies, key)?.[key] !== policies?.[key];

/** On blur (and so before Save): trim, and a blank answer becomes undefined (the generic one). */
export const commitPolicyText = (policies: Policies | undefined, key: PolicyKey): Policies | undefined => {
  const next: Policies = { ...policies, [key]: (policies?.[key] ?? '').trim() || undefined };
  return Object.values(next).some(Boolean) ? next : undefined;
};
