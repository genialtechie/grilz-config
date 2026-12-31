// The words on /jewelers and /pricing (MAG-92), in one place: the pages show them and server/seo.ts gives the same
// text to search engines and AI answers, so the two can never say different things.
//
// Only what is true today: $149 a month after 14 days free (card added at sign-up), the founding price kept for 12 months
// (Terms), deposits through the shop's own Stripe account with no cut taken. No made-up shops, numbers or reviews.

export type Pair = readonly [title: string, note: string];

export const JEWELERS = {
  path: '/jewelers',
  title: 'Grillz Builder Software for Jewelers | VVS Lab',
  description:
    'Give your grillz customers a 3D builder with your prices in it. They design the set, see the price and send it to you. 14 days free, then $149 a month.',
  heading: 'Grillz builder software for jewelers.',
  lede: 'Your customer designs the set in 3D, sees your price and sends it to you. You stop typing quotes in DMs.',
  demo: {
    title: 'Try it like your customer would',
    price: 'Your customer sees',
    yours: 'You charge',
    note: 'Example prices. Yours go in when you set up your shop.',
  },
  dms: {
    heading: '“How much for a set?”',
    lede: 'You ask how many teeth, what gold, what stones. You work out a price, type it up, and they go quiet. With a builder link, they answer all of that before they reach you.',
    thread: [
      ['them', 'how much for grillz'],
      ['you', 'how many teeth? gold or silver?'],
      ['them', 'like 6 or 8, idk'],
      ['you', '10k or 14k? you want them iced?'],
      ['them', 'just give me a price'],
    ] as readonly (readonly ['them' | 'you', string])[],
    threadLabel: 'Example of a price conversation in DMs',
    requestLabel: 'Example of the same customer’s request from the builder',
  },
  steps: {
    heading: 'Set it up once',
    list: [
      ['Put your prices in', 'Metal by karat, stones, fangs, open face, whatever you charge for. If you don’t price something, customers don’t see it.'],
      ['Share your link', 'It works from your Instagram or TikTok bio, a story or a DM. You can also put it on your website or use your own .com.'],
      ['Get the whole order', 'You get their name and number, the exact teeth, metal and stones, the price they saw and a 3D picture. If you take deposits, that too.'],
    ] as Pair[],
  },
  picks: {
    heading: 'Sell what you make',
    lede: 'Turn on the styles you do and set your price for each one. These are pictures from the builder.',
    list: [
      ['gold', 'Solid gold'],
      ['iced', 'Iced out'],
      ['fangs', 'Iced fangs'],
      ['ruby', 'Ruby center stones'],
      ['open', 'Open face'],
      ['heart', 'Heart cut-outs'],
      ['nugget', 'Nugget cut'],
      ['princess', 'Princess cut'],
    ] as Pair[],
  },
  faqHeading: 'Questions jewelers ask',
  faq: [
    ['Do I need a website?', 'No. The builder has its own link, so your Instagram or TikTok bio is enough. If you already have a site, you can add it there with one line of code.'],
    ['Can I use my own .com?', 'Yes. Connect your domain and your builder opens there. If you don’t have a website yet, it can be your website.'],
    ['Whose prices do customers see?', 'Yours. You set them and you can change them any time from your phone. You can also show “from” prices or hide them.'],
    ['Do I still do the fitting?', 'Yes. You take the mold, confirm the final price and make the piece. The builder gets you the order. The work stays yours.'],
    ['Do you take a cut of my sales?', 'No. You pay $149 a month. Deposits go through your own Stripe account, and Stripe charges its normal card fee.'],
    ['Does it make the 3D file for casting?', 'No. You get the full design and a 3D picture to work from. It doesn’t export STL files.'],
    ['How long does setup take?', 'Your page goes live as soon as your card is in, with starting prices on it. Put your own prices and logo in, then share the link.'],
  ] as Pair[],
  close: { heading: 'Try it on your next customer.', note: '14 days free. Cancel before then and pay nothing.' },
} as const;

export const PRICING = {
  path: '/pricing',
  title: 'Pricing: $149 a Month for Jewelers | VVS Lab',
  description: 'VVS Lab costs jewelers $149 a month after a 14-day free trial. One plan, no cut of your sales, cancel any time. Designing grillz is free.',
  heading: 'One plan. $149 a month.',
  lede: 'Try it free for 14 days first. You pay nothing today.',
  /** While the flash sale is on (lib/flashSale.ts). */
  sale: {
    heading: 'One plan. A third of the price.',
    lede: '$49 a month for your first 3 months.',
    how: [
      ['Day 1', 'You sign up and add a card. You pay nothing, and your builder is live right away.'],
      ['14 days', 'Everything works. Share your link and take real orders.'],
      ['After that', 'It’s $49 a month for your first 3 months if you put in FLASH49 with your card. Cancel before day 14 and you pay nothing.'],
    ] as Pair[],
  },
  plan: {
    name: 'For jewelers',
    amount: '$149',
    per: 'a month',
    note: 'Founding price. Sign up now and it stays $149 for 12 months.',
    list: [
      'Your own 3D grillz builder, with your logo',
      'Your prices, changed any time',
      'Every design sent to your email and dashboard',
      'Customer phone numbers checked by text',
      'Customers try their set on with their own camera',
      'Deposits into your own Stripe account',
      'Works on your bio link, your website or your own .com',
      'Your team can log in too',
    ],
  },
  shoppers: { name: 'For customers', amount: 'Free', note: 'Anyone can design grillz and see the price. Sending a design to a shop is free too.' },
  worth: {
    heading: 'What does one set make you?',
    lede: 'Put in what you usually make on a set after gold and labor.',
    label: 'You make on one set',
  },
  how: {
    heading: 'How the trial works',
    list: [
      ['Day 1', 'You sign up and add a card. You pay nothing, and your builder is live right away.'],
      ['14 days', 'Everything works. Share your link and take real orders.'],
      ['After that', 'It’s $149 a month. Cancel before day 14 and you pay nothing.'],
    ] as Pair[],
  },
  faqHeading: 'Questions about paying',
  faq: [
    ['Do you take a cut of my sales?', 'No. It’s $149 a month and that’s all we charge. Stripe takes its normal card fee on deposits.'],
    ['Is there a setup fee?', 'No.'],
    ['Is there a contract?', 'No. It’s month to month. Cancel any time and it runs to the end of the month you paid for.'],
    ['What does founding price mean?', 'It’s the price for shops that join now. Yours stays $149 for 12 months, even if we raise it for new shops.'],
    ['What happens to my orders if I cancel?', 'Your page stops taking new designs. You can still download your customer requests for 90 days.'],
    ['Do my customers pay anything?', 'Not to us. Designing is free. If you ask for a deposit, it goes straight to you.'],
  ] as Pair[],
  close: { heading: 'See if it brings you a set.', note: '14 days free. Cancel before then and pay nothing.' },
} as const;
