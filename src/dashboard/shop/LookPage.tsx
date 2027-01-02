import { useEffect, useState } from 'react';
import { Camera } from 'lucide-react';
import { latestBuilderFlip, uploadLogo, type BuilderFlip, type MyShop } from '../../admin/data';
import { builderVersionOf, switchBackDeadline } from '../../lib/tenant/builderVersion';
import { monogram } from '../../lib/tenant/monogram';
import { usableAccent } from '../../lib/tenant/theme';
import { logoFile } from '../shrinkImage';
import { Choice, Field, reasonText, Section } from '../ui';
import { EditPage, useShopEdits, type Edits } from './edits';

const HEX = /^#[0-9a-f]{6}$/i;

/** Shops from before the new builder can move to it, and back for 30 days (MAG-212). */
function BuilderChoice({ shop, edits }: { shop: MyShop; edits: Edits }) {
  const [flip, setFlip] = useState<BuilderFlip | null>(null);
  const live = builderVersionOf(edits.saved);
  useEffect(() => {
    if (live === 'v2') latestBuilderFlip(shop.id).then(setFlip).catch(() => undefined);
  }, [live, shop.id]);
  const until = flip?.data.to === 'v2' ? switchBackDeadline(flip.at) : null;
  if (live === 'v2' && !(until && until.getTime() > Date.now())) return null;
  return (
    <Section title="Builder" hint={live === 'v1' ? 'You’re on our first builder. The new one is 3D.' : `You can go back to the first builder until ${until!.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}.`}>
      <Field label="Customers use" wide>
        <Choice label="Customers use" value={builderVersionOf(edits.config)} options={[['v2', 'New 3D builder'], ['v1', 'First builder']] as const} onChange={(value) => edits.update((c) => { c.builderVersion = value; })} />
      </Field>
    </Section>
  );
}

function Look({ shop, edits }: { shop: MyShop; edits: Edits }) {
  const { config: { brand }, update } = edits;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const upload = async (file: File | undefined) => {
    if (!file || busy) return;
    setBusy(true);
    setError('');
    try {
      const url = await uploadLogo(shop.id, await logoFile(file));
      update((c) => { c.brand.logo = url; });
    } catch (reason) {
      setError(reasonText(reason));
    } finally {
      setBusy(false);
    }
  };
  const shown = HEX.test(brand.accent) ? usableAccent(brand.accent) : null;
  return (
    <>
      <Section>
        <div className="vd-logo">
          {brand.logo ? <img src={brand.logo} alt="Your logo" /> : <i aria-hidden="true">{monogram(brand.name || shop.name)}</i>}
          <div>
            <strong>Logo</strong>
            <p className="vd-hint">{brand.logo ? 'It’s at the top of your builder.' : 'Customers see these initials until you add one. A photo of your sign or card works too.'}</p>
            <span className="vd-pair">
              <label className="vd-button vd-file"><Camera size={16} aria-hidden="true" /> {busy ? 'Adding…' : brand.logo ? 'Use a different one' : 'Add a logo or photo'}
                <input type="file" accept="image/*" disabled={busy} onChange={(event) => { void upload(event.target.files?.[0]); event.target.value = ''; }} />
              </label>
              {brand.logo && <button className="vd-button vd-button--quiet" type="button" onClick={() => update((c) => { delete c.brand.logo; })}>Remove</button>}
            </span>
            {error && <p className="vd-error" role="alert">{error}</p>}
          </div>
        </div>
      </Section>
      <Section title="Your shop">
        <Field label="Name"><input className="vd-input" maxLength={60} value={brand.name} onChange={(event) => update((c) => { c.brand.name = event.target.value; })} /></Field>
        <Field label="Instagram"><span className="vd-amount vd-amount--text"><em>@</em><input aria-label="Instagram" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={brand.instagram ?? ''} onChange={(event) => update((c) => { c.brand.instagram = event.target.value.replace(/^@/, '').trim() || undefined; })} /></span></Field>
        <Field label="Phone"><input className="vd-input" type="tel" maxLength={30} placeholder="(404) 555-0100" value={brand.phone ?? ''} onChange={(event) => update((c) => { c.brand.phone = event.target.value || undefined; })} /></Field>
      </Section>
      <Section title="Style">
        <Field label="Color" hint={shown && shown.toLowerCase() !== brand.accent.toLowerCase() ? 'Too light to read as text, so words use a darker one.' : undefined}>
          <span className="vd-color">
            <input type="color" aria-label="Pick a color" value={HEX.test(brand.accent) ? brand.accent : '#000000'} onChange={(event) => update((c) => { c.brand.accent = event.target.value.toUpperCase(); })} />
            <input className="vd-input" aria-label="Color code" maxLength={7} value={brand.accent} onChange={(event) => update((c) => { c.brand.accent = event.target.value; })} />
          </span>
        </Field>
        <Field label="Lettering" wide>
          <Choice label="Lettering" value={brand.fontPair} options={[['modern-sans', 'Modern'], ['serif-classic', 'Classic'], ['editorial', 'Magazine']] as const} onChange={(value) => update((c) => { c.brand.fontPair = value; })} />
        </Field>
      </Section>
      <BuilderChoice shop={shop} edits={edits} />
    </>
  );
}

export function LookPage({ shop, reload }: { shop: MyShop; reload: () => void }) {
  const edits = useShopEdits(shop, 'look', ['brand', 'builderVersion']);
  const name = edits.config ? (edits as Edits).saved.brand.name : '';
  // A new name shows in the menu too.
  useEffect(() => {
    if (name && name !== shop.name && shop.status !== 'draft') reload();
    // Once per name: a name the list doesn't pick up must not ask forever.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);
  return <EditPage shop={shop} edits={edits}>{(ready) => <Look shop={shop} edits={ready} />}</EditPage>;
}
