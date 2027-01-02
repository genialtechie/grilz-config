import type { MyShop } from '../../admin/data';
import { DEFAULT_POLICIES, type PolicyKey } from '../../lib/tenant/policies';
import { Section } from '../ui';
import { EditPage, useShopEdits } from './edits';

const TITLES: Record<PolicyKey, string> = { delivery: 'How long it takes', returns: 'Returns', warranty: 'Warranty' };

/** What the shop promises. An empty one shows our words, which promise nothing for them. */
export function PoliciesPage({ shop }: { shop: MyShop }) {
  const edits = useShopEdits(shop, 'policies', ['policies']);
  return (
    <EditPage shop={shop} edits={edits} beside={false}>
      {({ config, update }) => (
        <Section hint="Customers read these before they send you their design. Leave one empty and they see the gray words.">
          {(Object.keys(TITLES) as PolicyKey[]).map((key) => (
            <label className="vd-policy" key={key}>
              <span>{TITLES[key]}</span>
              <textarea className="vd-input" rows={3} maxLength={400} value={config.policies?.[key] ?? ''} placeholder={DEFAULT_POLICIES[key]}
                onChange={(event) => update((c) => {
                  const { [key]: _old, ...rest } = c.policies ?? {};
                  const next = event.target.value ? { ...rest, [key]: event.target.value } : rest;
                  if (Object.keys(next).length) c.policies = next;
                  else delete c.policies;
                })} />
            </label>
          ))}
        </Section>
      )}
    </EditPage>
  );
}
