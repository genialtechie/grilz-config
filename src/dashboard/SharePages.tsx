import type { MyShop } from '../admin/data';
import { CopyLink, Section } from './ui';

export function LinkPage({ shop }: { shop: MyShop }) {
  return (
    <div className="vd-page">
      <Section title="Your link" hint="Send it when someone asks how much."><CopyLink slug={shop.slug} /></Section>
      <Section title="Put it in your Instagram bio">
        <ol className="vd-steps">
          <li>Copy the link above.</li>
          <li>In Instagram, open your profile and tap <b>Edit profile</b>.</li>
          <li>Tap <b>Links</b>, then <b>Add external link</b>, and paste it.</li>
        </ol>
      </Section>
    </div>
  );
}
