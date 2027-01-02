import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { latestMetalPrices } from '../../admin/data';
import { toggleOption } from '../../admin/toggleOption';
import { hasMarketPrice, MARKET_DEFAULTS, marketPerTooth, type Spot } from '../../lib/metalMarket';
import { icedOpalPrice, icedOpenFacePrice, patchIcedOpal, patchIcedOpenFace } from '../../lib/pricing';
import { DIAMOND_GRADES, GEMS, isGold, KARATS, MAX_ADD_ONS, METALS, SETTINGS, TOOTH_EXTRAS, type ExtraId, type GradeId } from '../../lib/renderSpec';
import type { TenantConfig } from '../../lib/tenant/schema';
import { Amount, Choice, Field, OptionRow, Section, usd } from '../ui';
import type { Edits } from './edits';

// Everything the price table has no box for, closed until someone wants it
// (Charles, Jan 1 2027). Open from the start for a shop that already uses any of it.

/** What a grade starts at when it's switched on (MAG-215). */
const GRADE_PRICES: Record<GradeId, number> = { 'grown-vvs': 250, 'natural-si-vs': 450, 'natural-vs1': 650 };
const IN_TABLE = new Set<string>(['heart', 'star', 'nugget']);
const MORE_STYLES = [['engraving', 'Engraving'], ['opals', 'Opals']] as const;

export const usesMore = ({ catalog, pricing }: TenantConfig): boolean =>
  Boolean(
    pricing.base || pricing.minimumOrder || pricing.display !== 'exact' || pricing.market?.enabled || pricing.volume?.length || catalog.grades?.length || catalog.gems?.length || catalog.addOns?.length
    || Object.values(pricing.colourSurcharge ?? {}).some(Boolean) || Object.values(pricing.positions ?? {}).some((share) => share !== 100)
    || catalog.styles.some((style) => style === 'engraving' || style === 'opals') || catalog.extras?.some((id) => !IN_TABLE.has(id))
    || (catalog.types.includes('iced') && catalog.settings.some((id) => pricing.settingPerTooth[id])),
  );

function Market({ config, update }: { config: TenantConfig; update: Edits['update'] }) {
  const { catalog, pricing } = config;
  const market = pricing.market?.enabled ? pricing.market : null;
  const on = Boolean(market);
  const [spot, setSpot] = useState<Spot | null | undefined>(undefined);
  useEffect(() => {
    if (on) latestMetalPrices().then(setSpot).catch(() => setSpot(null));
  }, [on]);
  const metals = METALS.filter((metal) => catalog.metals.includes(metal.id) && hasMarketPrice(metal.id));
  return (
    <Section title="Live metal price" hint="Your metal prices move with the market, updated twice a day.">
      <OptionRow label="Follow the live price" on={on} onChange={(next) => update((c) => {
        if (next) c.pricing.market = { ...MARKET_DEFAULTS, ...c.pricing.market, enabled: true };
        else if (c.pricing.market) c.pricing.market.enabled = false;
      })} />
      {market && (
        <>
          <Field label="Your markup on the metal"><Amount label="Markup on the metal" prefix="" suffix="%" max={500} value={market.markupPercent} onChange={(value) => update((c) => { c.pricing.market!.markupPercent = value; })} /></Field>
          {metals.map((metal) => (
            <Field key={metal.id} label={metal.label} hint="Metal and labor per tooth">
              <span className="vd-pair">
                <Amount label={`${metal.label}, grams per tooth`} prefix="" suffix="g" max={50} value={market.gramsPerTooth[metal.id]} onChange={(value) => update((c) => { c.pricing.market!.gramsPerTooth[metal.id] = value; })} />
                <Amount label={`${metal.label}, labor per tooth`} value={market.labourPerTooth[metal.id]} onChange={(value) => update((c) => { c.pricing.market!.labourPerTooth[metal.id] = value; })} />
              </span>
            </Field>
          ))}
          {spot === undefined ? <p className="vd-hint">Loading today’s prices…</p> : spot === null ? <p className="vd-hint">No market price yet. Your own prices apply until the first one arrives.</p> : (
            <dl className="vd-facts">
              {metals.flatMap((metal) => (isGold(metal.id) ? KARATS.filter((karat) => catalog.karats.includes(karat.id)) : KARATS.slice(0, 1)).map((karat) => {
                const price = marketPerTooth(pricing, spot, metal.id, karat.id);
                return <div key={`${metal.id}:${karat.id}`}><dt>{metal.label}{isGold(metal.id) ? ` ${karat.label}` : ''} today</dt><dd>{price === null ? 'Add the grams' : `${usd(price)} a tooth`}</dd></div>;
              }))}
            </dl>
          )}
        </>
      )}
    </Section>
  );
}

export function MorePricing({ edits }: { edits: Edits }) {
  const { config, saved, update } = edits;
  const { catalog, pricing } = config;
  const [open] = useState(() => usesMore(saved) || edits.dirty);
  const iced = catalog.types.includes('iced');
  const metals = METALS.filter((metal) => catalog.metals.includes(metal.id));
  const grades = catalog.grades ?? [];
  const gems = catalog.gems ?? [];
  const shapes = catalog.extras ?? [];
  const tiers = pricing.volume ?? [];
  const addOns = catalog.addOns ?? [];
  const openFace = icedOpenFacePrice(pricing);
  const opal = icedOpalPrice(pricing);

  return (
    <details className="vd-more" open={open || undefined}>
      <summary>More pricing<small>Fees, grades, colored stones, discounts, back teeth</small></summary>

      <Section title="On every order">
        <Field label="Fee"><Amount label="Fee on every order" value={pricing.base} onChange={(value) => update((c) => { c.pricing.base = value; })} /></Field>
        {pricing.base > 0 && <Field label="What it’s called"><input className="vd-input" maxLength={40} placeholder="Service fee" value={pricing.baseLabel ?? ''} onChange={(event) => update((c) => { c.pricing.baseLabel = event.target.value || undefined; })} /></Field>}
        <Field label="Smallest order you take"><Amount label="Minimum order" value={pricing.minimumOrder} onChange={(value) => update((c) => { c.pricing.minimumOrder = value; })} /></Field>
        <Field label="What customers see" wide>
          <Choice label="What customers see" value={pricing.display} options={[['exact', 'The price'], ['from', '“From” a price'], ['hidden', 'No price']] as const} onChange={(value) => update((c) => { c.pricing.display = value; })} />
        </Field>
      </Section>

      <Section title="Discounts for bigger sets" hint="The biggest one they reach applies.">
        {tiers.map((tier, index) => (
          <div className="vd-line" key={index}>
            <span>From</span><Amount label="From how many teeth" prefix="" suffix="teeth" max={32} value={tier.minTeeth} onChange={(value) => update((c) => { c.pricing.volume![index].minTeeth = Math.round(value); })} />
            <Amount label="Percent off" prefix="" suffix="% off" max={90} value={tier.percentOff} onChange={(value) => update((c) => { c.pricing.volume![index].percentOff = value; })} />
            <button className="vd-icon" type="button" aria-label="Remove this discount" onClick={() => update((c) => { const rest = c.pricing.volume!.filter((_, at) => at !== index); if (rest.length) c.pricing.volume = rest; else delete c.pricing.volume; })}><Trash2 size={16} /></button>
          </div>
        ))}
        {tiers.length < 4 && <button className="vd-button" type="button" onClick={() => update((c) => { const now = c.pricing.volume ?? []; const last = now.at(-1); c.pricing.volume = [...now, { minTeeth: last ? Math.min(32, last.minTeeth + 4) : 8, percentOff: last ? Math.min(90, last.percentOff + 5) : 5 }]; })}>Add a discount</button>}
      </Section>

      <Section title="Back teeth" hint="Compared with a front tooth. 100% is the same price.">
        {([['premolar', 'Small back teeth', 'Premolars'], ['molar', 'Big back teeth', 'Molars']] as const).map(([id, label, hint]) => (
          <Field key={id} label={label} hint={hint}><Amount label={label} prefix="" suffix="%" max={400} value={pricing.positions?.[id] ?? 100} onChange={(value) => update((c) => { c.pricing.positions = { premolar: 100, molar: 100, ...c.pricing.positions, [id]: value }; })} /></Field>
        ))}
      </Section>

      {metals.length > 1 && (
        <Section title="Extra for a metal color" hint="Added to every solid tooth in that metal.">
          {metals.map((metal) => (
            <Field key={metal.id} label={metal.label}><Amount label={`Extra for ${metal.label}`} prefix="+$" value={pricing.colourSurcharge?.[metal.id] ?? 0} onChange={(value) => update((c) => {
              const extra = { ...c.pricing.colourSurcharge };
              if (value) extra[metal.id] = value;
              else delete extra[metal.id];
              if (Object.keys(extra).length) c.pricing.colourSurcharge = extra;
              else delete c.pricing.colourSurcharge;
            })} /></Field>
          ))}
        </Section>
      )}

      {iced && (
        <>
          <Section title="How stones are set" hint="Added to an iced tooth.">
            {SETTINGS.map((setting) => (
              <OptionRow key={setting.id} label={setting.label} detail={setting.detail} on={catalog.settings.includes(setting.id)} onChange={(on) => update((c) => {
                const price = c.pricing.settingPerTooth[setting.id];
                toggleOption(c, 'settings', setting.id, on);
                // A setting turned on for the first time is free until they price it: never our sample price.
                if (price === undefined) c.pricing.settingPerTooth[setting.id] = 0;
              })}>
                <Amount label={`${setting.label}, per tooth`} prefix="+$" value={pricing.settingPerTooth[setting.id]} onChange={(value) => update((c) => { c.pricing.settingPerTooth[setting.id] = value; })} />
              </OptionRow>
            ))}
          </Section>
          <Section title="Diamond grades" hint="Per tooth, on top of the diamond price.">
            {DIAMOND_GRADES.filter((grade) => catalog.stones.includes(grade.stone) || grades.includes(grade.id)).map((grade) => (
              <OptionRow key={grade.id} label={grade.label} detail={grade.detail} on={grades.includes(grade.id)} onChange={(on) => update((c) => {
                const now = c.catalog.grades ?? [];
                c.catalog.grades = DIAMOND_GRADES.map((item) => item.id).filter((id) => (id === grade.id ? on : now.includes(id)));
                if (on) c.pricing.gradePerTooth = { ...c.pricing.gradePerTooth, [grade.id]: c.pricing.gradePerTooth?.[grade.id] ?? GRADE_PRICES[grade.id] };
              })}>
                <Amount label={`${grade.label}, per tooth`} prefix="+$" value={pricing.gradePerTooth?.[grade.id]} onChange={(value) => update((c) => { c.pricing.gradePerTooth = { ...c.pricing.gradePerTooth, [grade.id]: value }; })} />
              </OptionRow>
            ))}
            {!catalog.stones.some((stone) => stone !== 'moissanite') && !grades.length && <p className="vd-hint">Add a diamond price in the table first.</p>}
          </Section>
          <Section title="Colored stones" hint="Per tooth, on top of the stone price: one center stone, or the whole tooth.">
            {GEMS.map((gem) => (
              <OptionRow key={gem.id} label={gem.label} on={gems.includes(gem.id)} onChange={(on) => update((c) => {
                const now = c.catalog.gems ?? [];
                c.catalog.gems = GEMS.map((item) => item.id).filter((id) => (id === gem.id ? on : now.includes(id)));
                if (on) c.pricing.gemPerTooth = { ...c.pricing.gemPerTooth, [gem.id]: c.pricing.gemPerTooth?.[gem.id] ?? { centre: 0, full: 0 } };
              })}>
                <span className="vd-pair">
                  {([['centre', 'one'], ['full', 'all']] as const).map(([layout, word]) => (
                    <Amount key={layout} label={`${gem.label}, ${layout === 'centre' ? 'one center stone' : 'whole tooth'}`} prefix="+$" suffix={word} value={pricing.gemPerTooth?.[gem.id]?.[layout]} onChange={(value) => update((c) => {
                      c.pricing.gemPerTooth = { ...c.pricing.gemPerTooth, [gem.id]: { centre: 0, full: 0, ...c.pricing.gemPerTooth?.[gem.id], [layout]: value } };
                    })} />
                  ))}
                </span>
              </OptionRow>
            ))}
          </Section>
          {(catalog.styles.includes('open-face') || catalog.styles.includes('opals')) && (
            <Section title="Iced open face and opals" hint="They hold fewer stones than a full iced tooth, so you can charge a share of the stones.">
              {catalog.styles.includes('open-face') && (
                <>
                  <Field label="Open face: share of the stones"><Amount label="Iced open face, share of the stone price" prefix="" suffix="%" max={100} value={openFace.stoneShare} onChange={(value) => update((c) => { c.pricing.icedOpenFace = patchIcedOpenFace(c.pricing.icedOpenFace, { stoneShare: value }); })} /></Field>
                  <OptionRow label="Its own price for iced open face" on={openFace.custom} onChange={(on) => update((c) => { c.pricing.icedOpenFace = patchIcedOpenFace(c.pricing.icedOpenFace, on ? { custom: true, perTooth: c.pricing.icedOpenFace?.perTooth ?? icedOpenFacePrice(c.pricing).perTooth } : { custom: false }); })}>
                    <Amount label="Iced open face, per tooth" negative prefix="+$" value={openFace.perTooth} onChange={(value) => update((c) => { c.pricing.icedOpenFace = patchIcedOpenFace(c.pricing.icedOpenFace, { perTooth: value }); })} />
                  </OptionRow>
                </>
              )}
              {catalog.styles.includes('opals') && (
                <>
                  <Field label="Opal: share of the stones"><Amount label="Iced opal, share of the stone price" prefix="" suffix="%" max={100} value={opal.stoneShare} onChange={(value) => update((c) => { c.pricing.icedOpal = patchIcedOpal(c.pricing.icedOpal, { stoneShare: value }); })} /></Field>
                  <OptionRow label="Its own price for iced opal" on={opal.custom} onChange={(on) => update((c) => { c.pricing.icedOpal = patchIcedOpal(c.pricing.icedOpal, on ? { custom: true, perTooth: c.pricing.icedOpal?.perTooth ?? icedOpalPrice(c.pricing).perTooth } : { custom: false }); })}>
                    <Amount label="Iced opal, per tooth" negative prefix="+$" value={opal.perTooth} onChange={(value) => update((c) => { c.pricing.icedOpal = patchIcedOpal(c.pricing.icedOpal, { perTooth: value }); })} />
                  </OptionRow>
                </>
              )}
            </Section>
          )}
        </>
      )}

      <Section title="More finishes and shapes" hint="Per tooth. Leave a price at 0 if it’s free.">
        {MORE_STYLES.map(([id, label]) => (
          <OptionRow key={id} label={label} on={catalog.styles.includes(id)} onChange={(on) => update((c) => {
            const price = c.pricing.stylePerTooth[id];
            toggleOption(c, 'styles', id, on);
            if (price === undefined) c.pricing.stylePerTooth[id] = 0;
          })}>
            <Amount label={`${label}, per tooth`} prefix="+$" negative value={pricing.stylePerTooth[id]} onChange={(value) => update((c) => { c.pricing.stylePerTooth[id] = value; })} />
          </OptionRow>
        ))}
        {TOOTH_EXTRAS.filter((extra) => !IN_TABLE.has(extra.id)).map((extra) => (
          <OptionRow key={extra.id} label={extra.label.replace('colour', 'color')} on={shapes.includes(extra.id)} onChange={(on) => update((c) => {
            const now = (c.catalog.extras ?? []) as ExtraId[];
            c.catalog.extras = TOOTH_EXTRAS.map((item) => item.id).filter((id) => (id === extra.id ? on : now.includes(id)));
            if (on) c.pricing.extraPerTooth = { ...c.pricing.extraPerTooth, [extra.id]: c.pricing.extraPerTooth?.[extra.id] ?? 0 };
          })}>
            <Amount label={`${extra.label}, per tooth`} prefix="+$" value={pricing.extraPerTooth?.[extra.id]} onChange={(value) => update((c) => { c.pricing.extraPerTooth = { ...c.pricing.extraPerTooth, [extra.id]: value }; })} />
          </OptionRow>
        ))}
      </Section>

      <Section title="Your own extras" hint="Rush orders, a case, a cleaning kit. Customers can add them to their order.">
        {addOns.map((addOn, index) => (
          <div className="vd-addon" key={addOn.id}>
            <input className="vd-input" aria-label="Name" maxLength={40} placeholder="Rush order" value={addOn.label} onChange={(event) => update((c) => { c.catalog.addOns![index].label = event.target.value; })} />
            <input className="vd-input" aria-label="A few words about it" maxLength={80} placeholder="Ready in 2 weeks" value={addOn.detail ?? ''} onChange={(event) => update((c) => { const text = event.target.value; if (text) c.catalog.addOns![index].detail = text; else delete c.catalog.addOns![index].detail; })} />
            <Amount label="Price" value={addOn.price} onChange={(value) => update((c) => { c.catalog.addOns![index].price = value; })} />
            <select className="vd-input" aria-label="Charged" value={addOn.per} onChange={(event) => update((c) => { c.catalog.addOns![index].per = event.target.value as 'order' | 'tooth'; })}>
              <option value="order">per order</option>
              <option value="tooth">per tooth</option>
            </select>
            <button className="vd-icon" type="button" aria-label={`Remove ${addOn.label || 'this extra'}`} onClick={() => update((c) => { const rest = c.catalog.addOns!.filter((_, at) => at !== index); if (rest.length) c.catalog.addOns = rest; else delete c.catalog.addOns; })}><Trash2 size={16} /></button>
          </div>
        ))}
        {addOns.length < MAX_ADD_ONS && <button className="vd-button" type="button" onClick={() => update((c) => { c.catalog.addOns = [...(c.catalog.addOns ?? []), { id: `addon-${Date.now().toString(36)}`, label: '', price: 0, per: 'order' }]; })}>Add an extra</button>}
      </Section>

      <Market config={config} update={update} />
    </details>
  );
}
