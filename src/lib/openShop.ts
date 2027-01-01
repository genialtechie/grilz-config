import { acceptInvites } from '../admin/data';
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
 * After sign-up: signs in, joins the new shop and goes on to its prices
 * (/signup/<shop>). False if the session didn't take.
 */
export async function openSetup(session: { access_token: string; refresh_token: string }, slug: string): Promise<boolean> {
  const { error } = await supabase().auth.setSession(session);
  if (error) return false;
  // The invite makes them the owner. The next page tries again if this didn't go through.
  await acceptInvites().catch(() => 0);
  // Back from there lands on their shop, not on a sign-up form that's already used.
  window.location.replace(`/signup/${slug}`);
  return true;
}
