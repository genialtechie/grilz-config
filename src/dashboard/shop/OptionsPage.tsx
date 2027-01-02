import type { MyShop } from '../../admin/data';
import { toggleOption } from '../../admin/toggleOption';
import { cutPrice, type CutPrice } from '../../lib/pricing';
import { CHARMS, CUTS, INSCRIPTION_STYLES, MOLDS, type CutId } from '../../lib/renderSpec';
import type { TenantConfig } from '../../lib/tenant/schema';
import { Amount, Field, OptionRow, Section } from '../ui';
import { EditPage, useShopEdits } from './edits';

// The choices around the grillz themselves. Off means it's gone from the builder;
// on, its price is right beside it.

/** The first change to a fit's price writes every fit out, from what the shop charges now. */
const setCut = (c: TenantConfig, id: CutId, patch: Partial<CutPrice>) => {
  const cuts = { ...c.pricing.cuts };
  for (const cut of c.catalog.cuts) cuts[cut] ??= cutPrice(c.pricing, cut);
  cuts[id] = { ...cutPrice(c.pricing, id), ...cuts[id], ...patch };
  c.pricing.cuts = cuts;
  // Kept in step for anything that still reads the old flat price.
  if (id === 'permanent' && patch.amount !== undefined) c.pricing.extras.permanent = patch.amount;
};

export function OptionsPage({ shop }: { shop: MyShop }) {
  const edits = useShopEdits(shop, 'options', ['catalog', 'pricing']);
  return (
    <EditPage shop={shop} edits={edits}>
      {({ config: { catalog, pricing }, update }) => (
        <>
          <Section title="How they fit" hint="With both off, customers aren’t asked.">
            {CUTS.map((cut) => {
              const price = cutPrice(pricing, cut.id);
              return (
                <OptionRow key={cut.id} label={cut.label} detail={cut.detail} on={catalog.cuts.includes(cut.id)} onChange={(on) => update((c) => toggleOption(c, 'cuts', cut.id, on))}>
                  <span className="vd-pair">
                    <Amount label={cut.label} prefix="+$" value={price.amount} onChange={(value) => update((c) => setCut(c, cut.id, { amount: value }))} />
                    <select className="vd-input" aria-label={`${cut.label}, charged`} value={price.per} onChange={(event) => update((c) => setCut(c, cut.id, { per: event.target.value as CutPrice['per'] }))}>
                      <option value="order">per order</option>
                      <option value="arch">per arch</option>
                      <option value="tooth">per tooth</option>
                    </select>
                  </span>
                </OptionRow>
              );
            })}
          </Section>

          <Section title="How you get their teeth" hint="Keep at least one on.">
            {MOLDS.map((mold) => (
              <OptionRow key={mold.id} label={mold.label} detail={mold.detail} on={catalog.molds.includes(mold.id)} onChange={(on) => update((c) => toggleOption(c, 'molds', mold.id, on))}>
                <Amount label={`${mold.label}, per order`} prefix="+$" value={pricing.molds?.[mold.id] ?? 0} onChange={(value) => update((c) => { c.pricing.molds = { ...c.pricing.molds, [mold.id]: value }; })} />
              </OptionRow>
            ))}
          </Section>

          <Section title="Lettering">
            <OptionRow label="Names, words and numbers" detail="Customers type what goes on their teeth" on={catalog.inscription.enabled} onChange={(on) => update((c) => {
              c.catalog.inscription.enabled = on;
              if (on) for (const style of c.catalog.inscription.styles) c.pricing.inscription[style] ??= 0;
            })} />
            {catalog.inscription.enabled && INSCRIPTION_STYLES.map((style) => (
              <OptionRow key={style.id} label={style.label} detail={style.detail} on={catalog.inscription.styles.includes(style.id)} onChange={(on) => update((c) => {
                const now = c.catalog.inscription.styles;
                c.catalog.inscription.styles = INSCRIPTION_STYLES.map((item) => item.id).filter((id) => (id === style.id ? on : now.includes(id))) as typeof now;
                if (on) c.pricing.inscription[style.id] ??= 0;
              })}>
                <Amount label={style.label} prefix="+$" value={pricing.inscription[style.id]} onChange={(value) => update((c) => { c.pricing.inscription[style.id] = value; })} />
              </OptionRow>
            ))}
          </Section>

          <Section title="Charms" hint="Customers see them once they have a price.">
            <OptionRow label="One-of-one charms" detail="Small gold pieces on a tooth" on={Boolean(catalog.charms?.enabled)} onChange={(on) => update((c) => { c.catalog.charms = { enabled: on, ids: c.catalog.charms?.ids ?? CHARMS.map((charm) => charm.id) }; })}>
              <Amount label="Each charm" value={pricing.charms?.each} placeholder="Price" onEmpty={() => update((c) => { if (c.pricing.charms) delete c.pricing.charms.each; })} onChange={(value) => update((c) => { c.pricing.charms = { ...c.pricing.charms, each: value }; })} />
            </OptionRow>
            {catalog.charms?.enabled && (
              <div className="vd-chips">
                {CHARMS.map((charm) => {
                  const on = catalog.charms!.ids.includes(charm.id);
                  return <button key={charm.id} type="button" aria-pressed={on} onClick={() => update((c) => { const now = c.catalog.charms!.ids; c.catalog.charms!.ids = CHARMS.map((item) => item.id).filter((id) => (id === charm.id ? !on : now.includes(id))) as typeof now; })}>{charm.label}</button>;
                })}
              </div>
            )}
          </Section>

          <Section title="Also in your builder">
            <OptionRow label="Idea box" detail="Customers can describe an idea and add a photo" on={catalog.vision} onChange={(on) => update((c) => { c.catalog.vision = on; })} />
            <OptionRow label="Color coat" detail="A colored finish on any metal, no extra cost" on={Boolean(catalog.pvd)} onChange={(on) => update((c) => { if (on) c.catalog.pvd = true; else delete c.catalog.pvd; })} />
            <OptionRow label="Photo grillz" detail="Their picture on the teeth" on={catalog.types.includes('photo')} onChange={(on) => update((c) => toggleOption(c, 'types', 'photo', on))}>
              <Amount label="Photo grillz, per order" prefix="+$" value={pricing.extras.photo} onChange={(value) => update((c) => { c.pricing.extras.photo = value; })} />
            </OptionRow>
          </Section>
          {catalog.fangs && (
            <Section title="Fangs">
              <Field label="Your fangs price is for">
                <select className="vd-input" aria-label="Fangs, charged" value={pricing.fangsPer ?? 'set'} onChange={(event) => update((c) => { c.pricing.fangsPer = event.target.value as 'set' | 'fang'; })}>
                  <option value="fang">each fang</option>
                  <option value="set">the set</option>
                </select>
              </Field>
            </Section>
          )}
        </>
      )}
    </EditPage>
  );
}
