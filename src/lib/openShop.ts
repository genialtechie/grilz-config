import { acceptInvites, myShops, startPlan } from '../admin/data';
import { supabase } from '../admin/supabase';

/**
 * Signs in with the session signup or a claim link hands back (MAG-91) and
 * opens the shop's dashboard. False if the session didn't take.
 */
export async function openShop(session: { access_token: string; refresh_token: string }, slug: string): Promise<boolean> {
  const { error } = await supabase().auth.setSession(session);
  if (error) return false;
  window.location.assign(`/dashboard/${slug}`);
  return true;
}

/**
 * After sign-up: signs in, joins the new shop and goes to Stripe for the card.
 * If Stripe can't open, their dashboard asks for the card instead. False if the
 * session didn't take.
 */
export async function openCheckout(session: { access_token: string; refresh_token: string }, slug: string): Promise<boolean> {
  const { error } = await supabase().auth.setSession(session);
  if (error) return false;
  const dashboard = `/dashboard/${slug}`;
  let next = dashboard;
  try {
    // The invite makes them the owner, and only the owner can start the plan.
    await acceptInvites();
    const shop = (await myShops()).find((item) => item.slug === slug);
    if (shop) next = (await startPlan(shop.id)).url;
  } catch {
    // The dashboard has the same step, with the error if it happens again.
  }
  // Back from Stripe lands on their shop, not on a sign-up form that's already used.
  window.history.replaceState(null, '', dashboard);
  window.addEventListener('pageshow', (event) => event.persisted && window.location.reload());
  window.location.assign(next);
  return true;
}
