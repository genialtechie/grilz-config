// The grillz design catalog: every option in the builder, validation, and the
// AI render prompt. Shared by the browser and /api/render. Prices and which
// options a shop sells live in its tenant config (src/lib/tenant).
// The client sends a structured design; the prompt is always built on the
// server so the endpoint cannot be used as a general-purpose image generator.

const card = (id: string) => `/assets/options/grillz/${id}.webp`;

export const GRILLZ_TYPES = [
  { id: 'plain', label: 'Plain', detail: 'Solid polished metal', image: card('type-plain') },
  { id: 'iced', label: 'Iced out', detail: 'Set with stones', image: card('type-iced') },
  { id: 'photo', label: 'Photo grillz', detail: 'Your image on the teeth', image: card('type-photo') },
] as const;

export const METALS = [
  { id: 'yellow', label: 'Yellow gold', swatch: '#d9ad45', image: card('metal-yellow'), render: 'yellow gold, warm rich gold colour' },
  { id: 'white', label: 'White gold', swatch: '#e4e2da', image: card('metal-white'), render: 'white gold, cool bright rhodium-plated white metal (not champagne, not yellow)' },
  { id: 'rose', label: 'Rose gold', swatch: '#c28b83', image: card('metal-rose'), render: 'rose gold, soft pinkish copper-gold colour' },
  // One grade, no karat: a gold-coloured dental alloy, priced on its own.
  { id: 'dental', label: 'Dental gold', swatch: '#d6b566', image: card('metal-dental'), render: 'dental gold, a polished pale yellow gold-coloured alloy' },
  { id: 'silver', label: 'Sterling silver', swatch: '#c9cdd1', image: card('metal-silver'), render: 'sterling silver, bright cool silver' },
  { id: 'platinum', label: 'Platinum', swatch: '#bec5c9', image: card('metal-platinum'), render: 'platinum, cool bright silver-white metal' },
] as const;

export const KARATS = [
  { id: '10k', label: '10K', detail: 'Most durable' },
  { id: '14k', label: '14K', detail: 'Richer colour' },
  { id: '18k', label: '18K', detail: 'Premium' },
  { id: '22k', label: '22K', detail: 'Deepest yellow, softest' },
] as const;

export const STYLES = [
  { id: 'solid', label: 'Solid', detail: 'Clean mirror polish', image: card('style-solid'), render: 'a smooth mirror-polished solid finish' },
  { id: 'open-face', label: 'Open-face', detail: 'Metal frame, tooth shows', image: card('style-open-face'), render: 'open-face windows: each of these teeth is a thin metal outline frame with the natural white tooth visible in the middle' },
  { id: 'diamond-cut', label: 'Diamond-cut', detail: 'Faceted, throws light', image: card('style-diamond-cut'), render: 'a diamond-cut finish: sharp geometric facets cut into the metal that throw bright light' },
  { id: 'diamond-dust', label: 'Diamond-dust', detail: 'Sparkly textured metal', image: card('style-diamond-dust'), render: 'a diamond-dust finish: a fine sparkling glitter texture across the metal surface' },
  { id: 'engraving', label: 'Engraving', detail: 'Hand-engraved patterns', image: card('style-engraving'), render: 'ornate hand-engraved scroll patterns across the metal surface' },
  { id: 'opals', label: 'Opals', detail: 'Inlaid opal stones', image: card('style-opals'), render: 'an inlaid opal panel set into the front of each tooth' },
] as const;

/** The opal's colour, for the opals style. */
export const OPALS = [
  { id: 'white', label: 'White', swatch: '#e9eef2', render: 'milky white opal with soft rainbow play-of-colour' },
  { id: 'fire', label: 'Fire', swatch: '#e2552b', render: 'fiery orange-red fire opal with flashes of gold and green' },
  { id: 'blue', label: 'Blue', swatch: '#2f6fd0', render: 'deep blue opal with flashes of green and violet' },
] as const;

/**
 * PVD colour coat colours (MAG-214): a coloured coating on a tooth's
 * metal, under the stones on an iced one — colour costs nothing extra on any metal (Haleem, Nov 25). The
 * ticket's seven colours are authoritative — the teardown says "8 colors" in
 * one line but lists these seven.
 */
export const PVD_COLORS = [
  { id: 'pink', label: 'Pink', swatch: '#e2477f', render: 'a vivid pink PVD colour coat' },
  { id: 'royal-blue', label: 'Royal blue', swatch: '#2246c9', render: 'a royal blue PVD colour coat' },
  { id: 'black', label: 'Black', swatch: '#17171a', render: 'a black PVD colour coat' },
  { id: 'red', label: 'Red', swatch: '#c41f32', render: 'a red PVD colour coat' },
  { id: 'light-blue', label: 'Light blue', swatch: '#7fb3e8', render: 'a light blue PVD colour coat' },
  { id: 'purple', label: 'Purple', swatch: '#7b3fd4', render: 'a purple PVD colour coat' },
  { id: 'green', label: 'Green', swatch: '#2e9e5b', render: 'a green PVD colour coat' },
] as const;

export const SETTINGS = [
  { id: 'honeycomb', label: 'Honeycomb', detail: 'Tight hexagon pavé', image: card('setting-honeycomb'), render: 'tight pave: small round stones packed edge to edge in a honeycomb pattern, covering the whole face with no gaps or openings' },
  { id: 'mosaic', label: 'Mosaic', detail: 'Mixed stone sizes', image: card('setting-mosaic'), render: 'a mosaic setting of mixed stone sizes, larger stones surrounded by smaller ones' },
  { id: 'prong', label: 'Prong', detail: 'Uniform rows', image: card('setting-prong'), render: 'a uniform prong setting in neat rows of equal round stones' },
] as const;

/**
 * Named extras a shop can sell per tooth (MAG-204): decorations on a tooth
 * beyond its finish. Fang, open face, diamond dust and engraving are NOT here
 * — fang is the set-level Fangs option and the other three are finishes
 * (STYLES), each with its own price already, so nothing is charged twice.
 */
export const TOOTH_EXTRAS = [
  { id: 'cross', label: 'Cross', detail: 'Cut out of the cap, or set in an open face', render: 'a plain Latin cross' },
  { id: 'star', label: 'Star', detail: 'Cut out of the cap, or set in an open face', render: 'a five-pointed star' },
  { id: 'heart', label: 'Heart', detail: 'Cut out of the cap, or set in an open face', render: 'a heart' },
  { id: 'lightning', label: 'Lightning bolt', detail: 'A lightning bolt on the tooth', render: 'a lightning bolt inlaid in the front of the tooth' },
  { id: '3d', label: '3D design', detail: 'A raised 3D shape on the tooth', render: 'a raised three-dimensional shape on the front of the tooth' },
  { id: 'diamond-shapes', label: 'Diamond shapes', detail: 'Diamond-shaped stones or cut-outs', render: 'diamond-shaped stones set into the front of the tooth' },
  { id: '3d-animal', label: '3D animal', detail: 'A raised 3D animal on the tooth', render: 'a raised three-dimensional animal on the front of the tooth' },
  { id: 'starburst', label: 'Starburst', detail: 'A starburst pattern cut into the metal', render: 'a starburst pattern cut into the front of the tooth' },
  { id: 'pineapple', label: 'Pineapple', detail: 'Chunky raised blocks, like pineapple skin', render: 'a pineapple cut: deep crossing grooves cut into the metal over the whole face, leaving rows of chunky raised polished blocks like pineapple skin (a cut pattern, no fruit and no stones)' },
  { id: 'princess', label: 'Princess', detail: 'Rows of small squares cut into the metal', render: 'a princess cut: a tight grid of small faceted squares cut into the metal itself in straight rows over the whole face, each square catching the light (metal only, no stones)' },
  { id: 'nugget', label: 'Nugget', detail: 'Rugged polished chunks, like a gold nugget', render: 'a nugget cut: the whole face broken by deep irregular grooves into random polished chunks, like the surface of a raw gold nugget' },
  { id: 'enamel-fill', label: 'Enamel colour fill', detail: 'Coloured enamel inlaid in the design', render: 'coloured enamel inlaid in the front of the tooth' },
  { id: 'brushed', label: 'Brushed', detail: 'A brushed matte finish', render: 'a brushed matte finish on the front of the tooth' },
  { id: 'laser', label: 'Laser', detail: 'Laser-etched detail', render: 'laser-etched detail on the front of the tooth' },
] as const;

export const STONES = [
  { id: 'moissanite', label: 'Moissanite', detail: 'VVS, passes diamond tester', image: card('stone-moissanite'), render: 'moissanite stones' },
  { id: 'lab', label: 'Lab diamond', detail: 'Real diamond, lab-grown', image: card('stone-lab'), render: 'lab-grown diamonds' },
  { id: 'natural', label: 'Natural diamond', detail: 'VS clarity', image: card('stone-natural'), render: 'natural diamonds' },
] as const;

/**
 * Coloured stones on an iced tooth (MAG-201): real pieces mix a ruby or a sapphire into white ice. The
 * colour sits on top of the tooth's own stone (moissanite, lab, natural), which stays the white ice round it.
 */
export const GEMS = [
  { id: 'ruby', label: 'Ruby', swatch: '#b0102a', render: 'deep red ruby', plural: 'deep red rubies' },
  { id: 'sapphire', label: 'Sapphire', swatch: '#1c3fae', render: 'deep blue sapphire', plural: 'deep blue sapphires' },
  { id: 'emerald', label: 'Emerald', swatch: '#0c7a4a', render: 'rich green emerald', plural: 'rich green emeralds' },
  { id: 'blue-diamond', label: 'Blue diamond', swatch: '#6fb4e6', render: 'icy light blue diamond', plural: 'icy light blue diamonds' },
] as const;

/** Where a coloured stone goes: one large stone in white ice, or every stone on the tooth. */
export const GEM_LAYOUTS = [
  { id: 'centre', label: 'One centre stone', detail: 'White ice round it' },
  { id: 'full', label: 'Whole tooth', detail: 'Every stone in colour' },
] as const;

/**
 * Diamond grade tiers in the ice step (MAG-215): the quality of the stones
 * on an iced tooth, priced per tooth on top of the stone price (Trax: Grown
 * VVS +$250, Natural SI-VS +$450, Natural VS1 +$650). A tier pairs with one
 * stone — grown is lab-grown, natural is a natural diamond — so the picker
 * only shows the tiers for the tooth's stone; moissanite has no tiers (its
 * quality is already "VVS, passes diamond tester").
 */
export const DIAMOND_GRADES = [
  { id: 'grown-vvs', label: 'Grown VVS', detail: 'Lab-grown diamond, VVS clarity', render: 'lab-grown diamonds, VVS clarity', stone: 'lab' },
  { id: 'natural-si-vs', label: 'Natural SI-VS', detail: 'Natural diamond, SI-VS clarity', render: 'natural diamonds, SI-VS clarity', stone: 'natural' },
  { id: 'natural-vs1', label: 'Natural VS1', detail: 'Natural diamond, VS1 clarity', render: 'natural diamonds, VS1 clarity', stone: 'natural' },
] as const;

export const FANG_OPTIONS = [
  { id: 'no', label: 'No fangs', detail: 'Natural canines', image: card('fangs-no') },
  { id: 'yes', label: 'Fangs', detail: 'Extended canine caps', image: card('fangs-yes') },
] as const;

export const CUTS = [
  { id: 'deep', label: 'Deep cut', detail: 'Natural tooth lines, removable', image: card('cut-deep') },
  { id: 'permanent', label: 'Permanent look', detail: 'Seamless, custom-fit cap', image: card('cut-permanent') },
] as const;

export const MOLDS = [
  { id: 'kit', label: 'Mold kit by mail', detail: 'We ship a kit, you send it back' },
  { id: 'own', label: 'I have a mold or scan', detail: 'Dentist mold or STL file' },
  { id: 'store', label: 'In-store fitting', detail: 'Book a visit' },
] as const;

type Id<T extends readonly { id: string }[]> = T[number]['id'];
export type GrillzType = Id<typeof GRILLZ_TYPES>;
export type MetalId = Id<typeof METALS>;
export type KaratId = Id<typeof KARATS>;
export type StyleId = Id<typeof STYLES>;
export type SettingId = Id<typeof SETTINGS>;
export type StoneId = Id<typeof STONES>;
export type GradeId = Id<typeof DIAMOND_GRADES>;
export type ExtraId = Id<typeof TOOTH_EXTRAS>;
export type CutId = Id<typeof CUTS>;
export type MoldId = Id<typeof MOLDS>;
export type OpalId = Id<typeof OPALS>;
export type PvdColorId = Id<typeof PVD_COLORS>;
export type GemId = Id<typeof GEMS>;
export type GemLayoutId = Id<typeof GEM_LAYOUTS>;

/** The design of one tooth. Teeth in a set can differ (e.g. front two plain, rest iced). */
export type ToothDesign = {
  metal: MetalId;
  karat: KaratId;
  type: GrillzType;
  style: StyleId;
  setting: SettingId;
  stone: StoneId;
  /** Diamond grade tier, for iced teeth (absent = the stone's standard quality). */
  grade?: GradeId;
  /** A coloured stone, for iced teeth (absent = all white ice). */
  gem?: GemId;
  /** Where the coloured stone goes ('centre' when absent; a border of stones has no room for one, so there it is always the whole border). */
  gemLayout?: GemLayoutId;
  /** The opal's colour, for the opals style (white when absent). */
  opal?: OpalId;
  /**
   * A PVD colour coat on the metal (MAG-214), on plain and iced teeth. A
   * coating, not a finish: it sits on whatever style the tooth has, and on an
   * iced tooth it colours the metal around the stones. Free on any metal.
   */
  pvd?: PvdColorId;
  /** Named extras on this tooth, in catalog order (absent = none). */
  extras?: ExtraId[];
};

/** Options that apply to the whole set. */
export const INSCRIPTION_STYLES = [
  { id: 'cut', label: 'Diamond-cut', detail: 'Bold faceted letters', render: 'bold raised diamond-cut metal letters with sharp faceted edges that catch the light' },
  { id: 'iced', label: 'Iced letters', detail: 'Letters set with stones', render: 'raised letters paved with small sparkling stones' },
  { id: 'engraved', label: 'Engraved', detail: 'Cut into the metal', render: 'crisp letters engraved into the metal surface' },
] as const;
export type InscriptionStyleId = Id<typeof INSCRIPTION_STYLES>;

export const INSCRIPTION_FONTS = [
  { id: 'block', label: 'Block', render: 'bold block capitals' },
  { id: 'script', label: 'Script', render: 'flowing cursive script, joined letters' },
] as const;
export type InscriptionFontId = Id<typeof INSCRIPTION_FONTS>;

/** Coloured enamel laid into engraved letters. */
export const ENAMELS = [
  { id: 'pink', label: 'Pink', swatch: '#e2477f' },
  { id: 'red', label: 'Red', swatch: '#c41f32' },
  { id: 'black', label: 'Black', swatch: '#17171a' },
  { id: 'blue', label: 'Blue', swatch: '#2259c9' },
  { id: 'white', label: 'White', swatch: '#f3f1ec' },
] as const;
export type EnamelId = Id<typeof ENAMELS>;

/** Characters across the whole inscription, and per tooth it spans. */
export const INSCRIPTION_MAX = 12;
export const INSCRIPTION_PER_TOOTH = 6;
/** At most this many teeth under one inscription, and one inscription per row. */
export const INSCRIPTION_SPAN_MAX = 8;
export const INSCRIPTION_CHARS = /[^A-Za-z0-9&$#!.' -]/g;
const INSCRIPTION_PATTERN = /^[A-Za-z0-9&$#!.' -]{1,12}$/;

/**
 * Letters on the set. They can run across neighbouring teeth in one row
 * (`teeth`, in index order), in block capitals or script, and engraved
 * letters can be filled with coloured enamel. The 3D view draws them, so
 * the photo starts from the exact letters (MAG-76).
 */
export type Inscription = { text: string; teeth: number[]; style: InscriptionStyleId; font: InscriptionFontId; enamel: EnamelId | null };

export const inscriptionRow = (inscription: Pick<Inscription, 'teeth'>) => (inscription.teeth[0] < 16 ? 'upper' : 'lower');

/**
 * One-of-one charms: small raised pieces built onto the face of one tooth (the Creator Lab's charms,
 * Nov 18). Every one is an original design drawn for VVS Lab: plain motifs (a shield, a crown, an owl),
 * no brand marks or characters. The 3D builds them in code (three/redesign/charms.ts). A shop turns
 * them on in its catalogue; one it hasn't priced is quoted by the shop.
 */
export const CHARMS = [
  { id: 'crest', label: 'Crest', detail: 'Quartered enamel shield', render: 'a small gold shield charm quartered in deep red and green enamel with a gold cross' },
  { id: 'emblem', label: 'Emblem', detail: 'Gold triangle, one stone', render: 'a small solid gold triangle charm with a raised edge and one round stone set at its centre' },
  { id: 'winged-heart', label: 'Winged heart', detail: 'Gold heart, iced wings', render: 'a small gold heart charm with a pair of feathered gold wings set with small stones' },
  { id: 'crown', label: 'Crown', detail: 'Five points, three stones', render: 'a small five-pointed gold crown charm set with two blue stones and a clear one' },
  { id: 'hat', label: 'Pointed hat', detail: 'Brown enamel, gold band', render: 'a small crooked pointed hat charm in brown enamel with a gold band' },
  { id: 'broom', label: 'Broom', detail: 'Lies across the teeth', render: 'a small gold broomstick charm with brown enamel bristles, lying sideways' },
  { id: 'owl', label: 'Owl', detail: 'Blue-stone eyes', render: 'a small gold owl charm with blue stone eyes and a row of small stones down its chest' },
  { id: 'ruby-potion', label: 'Ruby potion', detail: 'Round flask, red stone', render: 'a small round gold-framed flask charm filled with a deep red cabochon stone' },
  { id: 'emerald-potion', label: 'Emerald potion', detail: 'Round flask, green stone', render: 'a small round gold-framed flask charm filled with a deep green cabochon stone' },
  { id: 'sapphire', label: 'Sapphire', detail: 'Domed stone in a bezel', render: 'a domed oval blue sapphire cabochon in a gold bezel with four gold beads' },
] as const;
export type CharmId = (typeof CHARMS)[number]['id'];
/** A charm on one tooth of the set. One charm a tooth. */
export type Charm = { id: CharmId; tooth: number };

/** A shop's own extra (rush order, carrier case…): defined in its config, not the platform catalog. */
export type AddOn = { id: string; label: string; detail?: string; price: number; per: 'order' | 'tooth' };
export const ADD_ON_ID = /^[a-z0-9-]{1,40}$/;
export const MAX_ADD_ONS = 8;

export type SetOptions = {
  fangs: boolean;
  cut: CutId;
  /** Ids of the shop's add-ons the customer picked. */
  addOns?: string[];
  /** How the shop gets the customer's fit (mail-in kit, own mold or scan, in store). */
  mold?: MoldId;
  vision: string;
  /** Up to two: one on the upper row, one on the lower. */
  inscriptions: Inscription[];
  /** One-of-one charms, one a tooth, in tooth order. Absent (older designs and clients) = none. */
  charms?: Charm[];
};

export type RenderTooth = ToothDesign & { index: number };
export type RenderSpec = SetOptions & { teeth: RenderTooth[] };

export const VISION_MAX = 500;

export const DEFAULT_TOOTH: ToothDesign = {
  metal: 'yellow',
  karat: '10k',
  type: 'plain',
  style: 'solid',
  setting: 'honeycomb',
  stone: 'moissanite',
};

export const DEFAULT_SET: SetOptions = { fangs: false, cut: 'deep', vision: '', inscriptions: [] };

export const isGold = (metal: MetalId) => metal === 'yellow' || metal === 'white' || metal === 'rose';

/**
 * An iced tooth takes no finish except open face (stones on the rim, the
 * natural tooth showing through the middle) or opals (an opal centre inside a
 * border of stones, MAG-169).
 */
export const icedOpenFace = (tooth: Pick<ToothDesign, 'type' | 'style'>) => tooth.type === 'iced' && tooth.style === 'open-face';
export const icedOpal = (tooth: Pick<ToothDesign, 'type' | 'style'>) => tooth.type === 'iced' && tooth.style === 'opals';
/** The finishes an iced tooth can take besides solid (each sets its stones round a border). */
export const ICED_FINISHES: readonly StyleId[] = ['open-face', 'opals'];
/** An iced tooth with a finish: stones round a border, something else in the middle. */
export const icedBorder = (tooth: Pick<ToothDesign, 'type' | 'style'>) => icedOpenFace(tooth) || icedOpal(tooth);

export const label = <T extends readonly { id: string; label: string }[]>(list: T, id: string) =>
  list.find((item) => item.id === id)?.label ?? id;

/** The opal colour a tooth shows (only for the opals style, on a plain or iced tooth). */
export const opalOf = (tooth: ToothDesign): OpalId | null => ((tooth.type === 'plain' || tooth.type === 'iced') && tooth.style === 'opals' ? tooth.opal ?? 'white' : null);

/** The stone a grade tier pairs with (grown = lab-grown, natural = a natural diamond). */
export const gradeStone = (grade: GradeId): StoneId => DIAMOND_GRADES.find((item) => item.id === grade)!.stone;
/** Whether a grade tier pairs with a stone (moissanite takes no grade). */
export const gradePairsWithStone = (grade: GradeId | undefined, stone: StoneId) => grade !== undefined && gradeStone(grade) === stone;
/** The tiers a stone can take, in ticket order. */
export const gradesForStone = (stone: StoneId) => DIAMOND_GRADES.filter((item) => item.stone === stone);
/** The grade a tooth shows (only on iced teeth, and only its stone's tiers). */
export const gradeOf = (tooth: ToothDesign): GradeId | null => (tooth.type === 'iced' && tooth.grade && gradePairsWithStone(tooth.grade, tooth.stone) ? tooth.grade : null);

/** The coloured stone a tooth shows and where (only on iced teeth). */
export const gemOf = (tooth: ToothDesign): { id: GemId; layout: GemLayoutId } | null =>
  tooth.type === 'iced' && tooth.gem ? { id: tooth.gem, layout: icedBorder(tooth) ? 'full' : tooth.gemLayout ?? 'centre' } : null;

/** "Ruby centre stone", "Ruby stones": a coloured stone in words, for summaries, prices and emails. */
export const gemWords = (gem: { id: GemId; layout: GemLayoutId }) => `${label(GEMS, gem.id)} ${gem.layout === 'full' ? 'stones' : 'centre stone'}`;

/** The decorations the 3D builds as a real shape (MAG-201 step 4). One a tooth. */
export const SHAPES = ['heart', 'star', 'cross'] as const satisfies readonly ExtraId[];
export type ShapeId = (typeof SHAPES)[number];
/**
 * How the shape is made: a window cut through the cap; a solid shape inside an open face; the piece itself, a
 * thick shape with no cap behind it ("3D design" picked with it); or standing on a face that can't be cut.
 */
export type ShapeLook = 'cutout' | 'framed' | 'piece' | 'raised';
export const shapeOf = (tooth: ToothDesign): { id: ShapeId; look: ShapeLook } | null => {
  const id = tooth.type === 'iced' ? undefined : SHAPES.find((shape) => tooth.extras?.includes(shape));
  if (!id) return null;
  if (tooth.type === 'photo' || tooth.style === 'opals') return { id, look: 'raised' };
  return { id, look: tooth.extras!.includes('3d') ? 'piece' : tooth.style === 'open-face' ? 'framed' : 'cutout' };
};

/** Patterns cut into the metal itself, over the whole face (MAG-201). One a tooth, on top of whatever finish it has. */
export const FACE_CUTS = ['princess', 'pineapple', 'nugget'] as const satisfies readonly ExtraId[];
export type FaceCutId = (typeof FACE_CUTS)[number];
/** The pattern cut into a tooth's cap; none on iced teeth, whose face is stones. */
export const faceCutOf = (tooth: ToothDesign): FaceCutId | null => (tooth.type === 'iced' ? null : FACE_CUTS.find((id) => tooth.extras?.includes(id)) ?? null);

/** The coat a tooth wears: plain or iced metal takes one, a photo doesn't (it would hide the picture). */
export const coatOf = (tooth: ToothDesign): PvdColorId | null => (tooth.type === 'photo' ? null : tooth.pvd ?? null);

/** Only one of each of these fits on a tooth: one shape, one pattern. */
const ONE_OF: readonly (readonly ExtraId[])[] = [SHAPES, FACE_CUTS];
/** The extras that make way when `id` is picked: the others of its kind. */
export const rivalsOf = (id: ExtraId): readonly ExtraId[] => ONE_OF.find((kind) => kind.includes(id))?.filter((other) => other !== id) ?? [];
/** A list with only the first shape and the first pattern kept, so nobody pays for one the tooth can't show. */
export const onePerTooth = (extras: readonly ExtraId[]) => extras.filter((id, k) => !extras.slice(0, k).some((before) => rivalsOf(id).includes(before)));

const designKey = (tooth: ToothDesign) =>
  [tooth.metal, isGold(tooth.metal) ? tooth.karat : '', tooth.type, tooth.type === 'iced' && !icedBorder(tooth) ? 'solid' : tooth.style, tooth.type === 'iced' ? `${tooth.setting}/${tooth.stone}${gradeOf(tooth) ? `/${tooth.grade}` : ''}${gemOf(tooth) ? `/${gemOf(tooth)!.id}-${gemOf(tooth)!.layout}` : ''}` : '', opalOf(tooth) ?? '', coatOf(tooth) ?? '', (tooth.extras ?? []).join(',')].join('|');

/** Groups teeth that share a design, largest group first. */
export const groupTeeth = <T extends ToothDesign & { index: number }>(teeth: T[]) => {
  const groups = new Map<string, T[]>();
  teeth.forEach((tooth) => groups.set(designKey(tooth), [...(groups.get(designKey(tooth)) ?? []), tooth]));
  return [...groups.values()].sort((a, b) => b.length - a.length);
};

export const describeTooth = (tooth: ToothDesign) => {
  const metal = `${label(METALS, tooth.metal)}${isGold(tooth.metal) ? ` ${label(KARATS, tooth.karat)}` : ''}`;
  const grade = gradeOf(tooth) ? `, ${label(DIAMOND_GRADES, gradeOf(tooth)!)}` : '';
  const surface =
    tooth.type === 'iced'
      ? `Iced${icedOpenFace(tooth) ? ' open face' : icedOpal(tooth) ? ` with ${label(OPALS, opalOf(tooth)!).toLowerCase()} opal centre` : ''} · ${label(SETTINGS, tooth.setting)} · ${label(STONES, tooth.stone)}${grade}${gemOf(tooth) ? ` · ${gemWords(gemOf(tooth)!)}` : ''}`
      : tooth.type === 'photo'
        ? 'Photo'
        : opalOf(tooth)
          ? `${label(OPALS, opalOf(tooth)!)} opals`
          : label(STYLES, tooth.style);
  const extraStyle = tooth.type === 'photo' && tooth.style !== 'solid' ? ` + ${label(STYLES, tooth.style)}` : '';
  // A PVD coat is a property of the surface, so it reads with the finish,
  // before the extras — and never on photo teeth, which take none.
  const coat = coatOf(tooth) ? ` · ${label(PVD_COLORS, coatOf(tooth)!)} PVD coat` : '';
  // Iced teeth take no extras (MAG-204 review): the face is covered edge to
  // edge, so a stored extra is not charged and is not described either.
  const extras = tooth.type === 'iced' ? '' : (tooth.extras ?? []).map((id) => label(TOOTH_EXTRAS, id)).join(', ');
  return `${metal} · ${surface}${coat}${extraStyle}${extras ? ` + ${extras}` : ''}`;
};

/** "“Lainee” in script, engraved with pink enamel, across 6 lower teeth": for the order summary and emails. */
export const describeInscription = (inscription: Inscription) => {
  const finish = `${label(INSCRIPTION_STYLES, inscription.style)}${inscription.enamel ? ` with ${label(ENAMELS, inscription.enamel).toLowerCase()} enamel` : ''}`;
  const where = inscription.teeth.length === 1 ? `on ${wearerToothName(inscription.teeth[0])}` : `across ${inscription.teeth.length} ${inscriptionRow(inscription)} teeth`;
  return `"${inscription.text}" in ${label(INSCRIPTION_FONTS, inscription.font).toLowerCase()}, ${finish.toLowerCase()}, ${where}`;
};

/** "Crown charm on the upper left central incisor": for the order summary and emails. */
export const describeCharm = (charm: Charm) => `${label(CHARMS, charm.id)} charm on the ${wearerToothName(charm.tooth)}`;

/** `offeredCuts`: the cuts the shop sells; a design from a shop with none doesn't claim one. Omit it to always name the cut. */
export const summarizeDesign = (spec: RenderSpec, addOns: readonly Pick<AddOn, 'id' | 'label'>[] = [], offeredCuts?: readonly string[]): string[] => {
  const upper = spec.teeth.filter((tooth) => tooth.index < 16).length;
  const lines = [`${upper} top + ${spec.teeth.length - upper} bottom`];
  const groups = groupTeeth(spec.teeth);
  groups.forEach((group) => lines.push(groups.length > 1 ? `${group.length}× ${describeTooth(group[0])}` : describeTooth(group[0])));
  if (spec.fangs) lines.push('Fangs');
  spec.inscriptions.forEach((inscription) => lines.push(describeInscription(inscription)));
  (spec.charms ?? []).forEach((charm) => lines.push(describeCharm(charm)));
  if (!offeredCuts || offeredCuts.includes(spec.cut)) lines.push(label(CUTS, spec.cut));
  (spec.addOns ?? []).forEach((id) => lines.push(addOns.find((addOn) => addOn.id === id)?.label ?? id));
  if (spec.mold) lines.push(`Fit: ${label(MOLDS, spec.mold)}`);
  return lines;
};

// ---- Validation (server side) ----
const oneOf = <T extends readonly { id: string }[]>(list: T, value: unknown): value is Id<T> =>
  typeof value === 'string' && list.some((item) => item.id === value);

/** Named extras in catalog order (the order they display in). */
export const sortExtras = (extras: readonly ExtraId[]) =>
  [...extras].sort((a, b) => TOOTH_EXTRAS.findIndex((item) => item.id === a) - TOOTH_EXTRAS.findIndex((item) => item.id === b));

/** Which options a shop sells; validation rejects anything else. Omit to allow the whole catalog. */
export type EnabledOptions = {
  metals: readonly string[];
  karats: readonly string[];
  types: readonly string[];
  styles: readonly string[];
  settings: readonly string[];
  stones: readonly string[];
  cuts: readonly string[];
  fangs: boolean;
  inscription: { enabled: boolean; styles: readonly string[] };
  vision: boolean;
  addOns?: readonly Pick<AddOn, 'id'>[];
  molds?: readonly string[];
  /** Charms the shop sells; absent or off = none. */
  charms?: { enabled: boolean; ids: readonly string[] };
  /** Named tooth extras the shop sells; absent = none. */
  extras?: readonly string[];
  /** PVD colour coat (MAG-214): the shop offers it; absent = not offered. */
  pvd?: boolean;
  /** Diamond grade tiers the shop sells; absent = none. */
  grades?: readonly string[];
  /** Coloured stones the shop sets; absent = none. */
  gems?: readonly string[];
};

/** Most charms on one design: one a tooth, on a full set. */
export const CHARM_MAX = 32;

const parseTooth = (value: unknown): RenderTooth | null => {
  if (!value || typeof value !== 'object') return null;
  const tooth = value as Record<string, unknown>;
  if (typeof tooth.index !== 'number' || !Number.isInteger(tooth.index) || tooth.index < 0 || tooth.index > 31) return null;
  if (!oneOf(METALS, tooth.metal) || !oneOf(KARATS, tooth.karat) || !oneOf(GRILLZ_TYPES, tooth.type)) return null;
  if (!oneOf(STYLES, tooth.style) || !oneOf(SETTINGS, tooth.setting) || !oneOf(STONES, tooth.stone)) return null;
  if (tooth.grade !== undefined && !oneOf(DIAMOND_GRADES, tooth.grade)) return null;
  if (tooth.gem !== undefined && !oneOf(GEMS, tooth.gem)) return null;
  if (tooth.gemLayout !== undefined && !oneOf(GEM_LAYOUTS, tooth.gemLayout)) return null;
  if (tooth.opal !== undefined && !oneOf(OPALS, tooth.opal)) return null;
  if (tooth.pvd !== undefined && !oneOf(PVD_COLORS, tooth.pvd)) return null;
  if (tooth.extras !== undefined) {
    if (!Array.isArray(tooth.extras) || !tooth.extras.every((id) => oneOf(TOOTH_EXTRAS, id))) return null;
    if (new Set(tooth.extras).size !== tooth.extras.length) return null;
  }
  const opal = tooth.style === 'opals' && tooth.opal && tooth.opal !== 'white' ? { opal: tooth.opal as OpalId } : {};
  // A grade pairs with one stone (grown = lab-grown, natural = a natural
  // diamond) and only applies to iced teeth: a grade that doesn't pair, or
  // one on a plain or photo tooth, is stripped — the same shape as opal,
  // which only survives on the opals style.
  const grade = tooth.type === 'iced' && tooth.grade && gradePairsWithStone(tooth.grade as GradeId, tooth.stone) ? { grade: tooth.grade as GradeId } : {};
  // A coloured stone only lives on an iced tooth. Its layout is kept only when it says something:
  // 'centre' is the default, and a border of stones has just the one way to wear it.
  const gem = tooth.type === 'iced' && tooth.gem ? { gem: tooth.gem as GemId, ...(tooth.gemLayout === 'full' && !ICED_FINISHES.includes(tooth.style) ? { gemLayout: 'full' as const } : {}) } : {};
  // Extras never apply to iced teeth — same invariant as withPatch, which
  // strips them when a tooth switches to iced. The parse boundary enforces
  // it too, so a design posted straight to the server can't carry extras
  // that silently reappear (and become chargeable) if the tooth later
  // switches back to solid.
  const extras = tooth.type === 'iced' ? {} : tooth.extras?.length ? { extras: sortExtras(tooth.extras as ExtraId[]) } : {};
  // A PVD coat would hide a photo, so a photo tooth takes none. Same
  // invariant as withPatch. On an iced tooth it colours the metal around the stones.
  const pvd = tooth.type !== 'photo' && tooth.pvd ? { pvd: tooth.pvd as PvdColorId } : {};
  return { index: tooth.index, metal: tooth.metal, karat: tooth.karat, type: tooth.type, style: tooth.style, setting: tooth.setting, stone: tooth.stone, ...grade, ...gem, ...opal, ...pvd, ...extras };
};

/** One inscription from the client, or null if it isn't valid. Accepts the old single-tooth shape. */
const parseInscription = (value: unknown, inSet: Set<number>): Inscription | null => {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.text !== 'string' || !INSCRIPTION_PATTERN.test(raw.text.trim())) return null;
  if (!oneOf(INSCRIPTION_STYLES, raw.style)) return null;
  const teeth = Array.isArray(raw.teeth) ? raw.teeth : [raw.tooth];
  if (!teeth.length || teeth.length > INSCRIPTION_SPAN_MAX || !teeth.every((index) => typeof index === 'number' && inSet.has(index))) return null;
  const sorted = [...(teeth as number[])].sort((a, b) => a - b);
  // Neighbouring teeth in one row.
  if (sorted.some((index, i) => i > 0 && index !== sorted[i - 1] + 1) || Math.floor(sorted[0] / 16) !== Math.floor(sorted.at(-1)! / 16)) return null;
  const text = raw.text.trim();
  if (text.length > INSCRIPTION_PER_TOOTH * sorted.length) return null;
  const font = raw.font === undefined ? 'block' : raw.font;
  if (!oneOf(INSCRIPTION_FONTS, font)) return null;
  const enamel = raw.enamel === undefined || raw.enamel === null ? null : raw.enamel;
  if (enamel !== null && !oneOf(ENAMELS, enamel)) return null;
  // Enamel fills engraved letters; raised or iced letters have nowhere to hold it.
  // Block letters are capitals (as the builder shows and draws them); script keeps the customer's case.
  return { text: font === 'block' ? text.toUpperCase() : text, teeth: sorted, style: raw.style, font, enamel: raw.style === 'engraved' ? enamel : null };
};

const sells = (tooth: RenderTooth, enabled: EnabledOptions) =>
  enabled.metals.includes(tooth.metal) &&
  (!isGold(tooth.metal) || enabled.karats.includes(tooth.karat)) &&
  enabled.types.includes(tooth.type) &&
  (tooth.type === 'iced'
    ? enabled.settings.includes(tooth.setting) && enabled.stones.includes(tooth.stone) && (!icedBorder(tooth) || enabled.styles.includes(tooth.style))
    : enabled.styles.includes(tooth.style)) &&
  (!tooth.pvd || enabled.pvd) &&
  (tooth.grade === undefined || (enabled.grades ?? []).includes(tooth.grade)) &&
  (tooth.gem === undefined || (enabled.gems ?? []).includes(tooth.gem)) &&
  (tooth.extras ?? []).every((extra) => (enabled.extras ?? []).includes(extra));

export const parseRenderSpec = (value: unknown, enabled?: EnabledOptions): RenderSpec | null => {
  if (!value || typeof value !== 'object') return null;
  const spec = value as Record<string, unknown>;
  if (!Array.isArray(spec.teeth) || spec.teeth.length === 0 || spec.teeth.length > 32) return null;
  const teeth = spec.teeth.map(parseTooth);
  if (teeth.some((tooth) => tooth === null)) return null;
  if (new Set(teeth.map((tooth) => tooth!.index)).size !== teeth.length) return null;
  if (!oneOf(CUTS, spec.cut) || typeof spec.fangs !== 'boolean') return null;
  if (typeof spec.vision !== 'string' || spec.vision.length > VISION_MAX) return null;
  // Older clients send one `inscription` on one tooth.
  const rawInscriptions = Array.isArray(spec.inscriptions) ? spec.inscriptions : spec.inscription ? [spec.inscription] : [];
  if (rawInscriptions.length > 2) return null;
  const inSet = new Set((teeth as RenderTooth[]).map((tooth) => tooth.index));
  const inscriptions = rawInscriptions.map((raw) => parseInscription(raw, inSet));
  if (inscriptions.some((inscription) => inscription === null)) return null;
  if (new Set(inscriptions.map((inscription) => inscriptionRow(inscription!))).size !== inscriptions.length) return null;
  const addOns = spec.addOns ?? [];
  if (!Array.isArray(addOns) || addOns.length > MAX_ADD_ONS || !addOns.every((id) => typeof id === 'string' && ADD_ON_ID.test(id))) return null;
  if (new Set(addOns).size !== addOns.length) return null;
  if (spec.mold !== undefined && !oneOf(MOLDS, spec.mold)) return null;
  // Charms: optional (older clients send none), one a tooth, on teeth in the set.
  const rawCharms = spec.charms ?? [];
  if (!Array.isArray(rawCharms) || rawCharms.length > CHARM_MAX) return null;
  const charms = rawCharms.map((raw): Charm | null => {
    if (!raw || typeof raw !== 'object') return null;
    const { id, tooth } = raw as Record<string, unknown>;
    return oneOf(CHARMS, id) && typeof tooth === 'number' && inSet.has(tooth) ? { id, tooth } : null;
  });
  if (charms.some((charm) => charm === null) || new Set(charms.map((charm) => charm!.tooth)).size !== charms.length) return null;
  if (enabled) {
    if (charms.length && !(enabled.charms?.enabled && charms.every((charm) => enabled.charms!.ids.includes(charm!.id)))) return null;
    if (spec.mold !== undefined && enabled.molds && !enabled.molds.includes(spec.mold as string)) return null;
    const offered = new Set((enabled.addOns ?? []).map((addOn) => addOn.id));
    if (!addOns.every((id) => offered.has(id))) return null;
    if (!(teeth as RenderTooth[]).every((tooth) => sells(tooth, enabled))) return null;
    // A shop with no cuts has none to check against: the stored one is replaced below, never priced.
    if ((enabled.cuts.length > 0 && !enabled.cuts.includes(spec.cut)) || (spec.fangs && !enabled.fangs)) return null;
    if (inscriptions.some((inscription) => !(enabled.inscription.enabled && enabled.inscription.styles.includes(inscription!.style)))) return null;
    if (!enabled.vision && spec.vision.trim()) return null;
  }
  return {
    teeth: (teeth as RenderTooth[]).sort((a, b) => a.index - b.index),
    // Fangs are built on the upper canines: a set without one has none to charge for.
    fangs: fangCount(teeth as RenderTooth[], spec.fangs) > 0,
    cut: enabled && enabled.cuts.length === 0 ? 'deep' : spec.cut,
    // Upper row first.
    inscriptions: (inscriptions as Inscription[]).sort((a, b) => a.teeth[0] - b.teeth[0]),
    // Keep the customer's note to plain printable text: marks and joiners are part of Hindi, Thai, Persian and others, but a joiner left behind by an emoji is not.
    vision: spec.vision.replace(/\uFE0F/g, '').replace(/[^\u200D\u200C\p{L}\p{M}\p{N}\p{P}\p{Zs}$+=<>^`|~]/gu, ' ').replace(/([\p{L}\p{M}][\u200C\u200D]+)|[\u200C\u200D]+/gu, '$1').trim(),
    ...(addOns.length ? { addOns: addOns as string[] } : {}),
    ...(spec.mold !== undefined ? { mold: spec.mold as MoldId } : {}),
    ...(charms.length ? { charms: (charms as Charm[]).sort((a, b) => a.tooth - b.tooth) } : {}),
  };
};

// ---- Prompt ----
const TOOTH_NAMES = ['central incisor', 'lateral incisor', 'canine', 'first premolar', 'second premolar', 'molar'];

const toothName = (index: number) => {
  const row = index < 16 ? 'upper' : 'lower';
  const position = index % 16;
  const fromCentre = position < 8 ? 7 - position : position - 8;
  return `${row} ${TOOTH_NAMES.at(Math.min(fromCentre, 5))}`;
};

const describeLocation = (indices: number[], allCount: number) => {
  if (indices.length === allCount) return 'all of the grillz teeth';
  const counts = new Map<string, number>();
  indices.forEach((index) => counts.set(toothName(index), (counts.get(toothName(index)) ?? 0) + 1));
  return [...counts.entries()].map(([name, count]) => (count > 1 ? `the ${count} ${name}s` : `one ${name}`)).join(', ');
};

const pick = <T extends readonly { id: string }[]>(list: T, id: string): T[number] => list.find((item) => item.id === id)!;

/** A heart, star or cross as it is really made, for the render prompt. */
const shapeRender = ({ id, look }: { id: ShapeId; look: ShapeLook }) => {
  const name = pick(TOOTH_EXTRAS, id).render;
  if (look === 'cutout') return `${name} cut clean through the middle of the metal cap, the natural tooth showing in the opening, with a thin raised polished lip round the cut`;
  if (look === 'framed') return `${name} in solid rounded polished metal standing in the open window of the frame, joined to it`;
  if (look === 'piece') return `${name} as the piece itself instead of a cap: thick rounded polished metal${id === 'cross' ? '' : ', open in the middle so the bare tooth shows through'}, standing in front of the tooth, a little wider than it, held by a slim metal band along the biting edge`;
  return `${name} in raised rounded polished metal on the front`;
};

/** The named extras on a tooth, as render-prompt text ('' when there are none — and never on iced teeth, which take no extras). */
const extrasSuffix = (tooth: ToothDesign) => {
  if (tooth.type === 'iced') return '';
  const extras = tooth.extras ?? [];
  if (!extras.length) return '';
  const shape = shapeOf(tooth);
  const parts = extras.flatMap((id) => {
    if ((SHAPES as readonly string[]).includes(id)) return id === shape?.id ? [shapeRender(shape)] : [];
    // "3D design" with a shape is how the shape is made, already said.
    return id === '3d' && shape?.look === 'piece' ? [] : [pick(TOOTH_EXTRAS, id).render];
  });
  return `, with ${parts.join(' and ')}`;
};

/** The stones on an iced tooth, as render-prompt text: a grade names the exact stones when one is picked. */
const stoneRender = (tooth: ToothDesign) => {
  const gem = gemOf(tooth);
  return gem?.layout === 'full' ? pick(GEMS, gem.id).plural : whiteStoneRender(tooth);
};
const whiteStoneRender = (tooth: ToothDesign) => (gradeOf(tooth) ? pick(DIAMOND_GRADES, gradeOf(tooth)!).render : pick(STONES, tooth.stone).render);

const describeDesign = (tooth: ToothDesign) => {
  const metal = `${isGold(tooth.metal) ? `${tooth.karat.toUpperCase()} ` : ''}${pick(METALS, tooth.metal).render}`;
  // A PVD coat tints the metal itself, so it reads on the metal phrase —
  // every plain-tooth branch below carries it, and on an iced tooth it is
  // the metal between and around the stones. Photo teeth take no coat.
  const colour = coatOf(tooth) ? pick(PVD_COLORS, coatOf(tooth)!).render : '';
  const coat = !colour ? '' : tooth.type === 'iced' ? `, coated in ${colour} so the rim, prongs and all metal showing between the stones are that colour while the stones stay clean and uncoated` : `, coated in ${colour}`;
  const suffix = extrasSuffix(tooth);
  if (icedOpenFace(tooth)) {
    return `${metal}${coat}, iced open face: each tooth is a metal outline frame paved edge to edge with sparkling ${stoneRender(tooth)} set in ${pick(SETTINGS, tooth.setting).render}, and the natural white tooth shows through the open middle of the frame${suffix}`;
  }
  if (icedOpal(tooth)) {
    return `${metal}${coat}, opal inlay with a pave stone border: the middle of each tooth's face is an inlaid ${pick(OPALS, opalOf(tooth)!).render}, framed all round by a narrow border of sparkling ${stoneRender(tooth)} in a ${label(SETTINGS, tooth.setting).toLowerCase()} setting; the stones stay on the border and never cover the opal${suffix}`;
  }
  if (tooth.type === 'iced') {
    // Stones cover the whole face of an iced tooth, so other finishes (engraving…) do not apply.
    const gem = gemOf(tooth);
    if (gem?.layout === 'centre') {
      return `${metal}${coat}, fully iced out with one coloured stone: a single larger round ${pick(GEMS, gem.id).render} sits in the middle of the front face of each of these teeth, held by four small prongs, and the rest of the face is covered edge to edge in sparkling colourless ${stoneRender(tooth)} set in ${pick(SETTINGS, tooth.setting).render}; solid, no openings or cut-outs${suffix}`;
    }
    return `${metal}${coat}, fully iced out: the entire front face is covered edge to edge in sparkling ${stoneRender(tooth)} set in ${pick(SETTINGS, tooth.setting).render}; solid, no openings or cut-outs${suffix}`;
  }
  if (tooth.type === 'photo') {
    return `${metal} with a custom photo-realistic picture engraved and enamelled on the front, based on the reference image if one is provided${suffix}`;
  }
  const opal = opalOf(tooth);
  if (opal) return `${metal}${coat} with ${pick(STYLES, tooth.style).render}: ${pick(OPALS, opal).render}${suffix}`;
  return `${metal}${coat} with ${pick(STYLES, tooth.style).render}${suffix}`;
};

const rowText = (count: number, row: 'upper' | 'lower') =>
  count === 0 ? `no grillz on the ${row} teeth` : count === 16 ? `every ${row} tooth` : `${count} ${row} teeth`;

const shortDesign = (tooth: ToothDesign) => {
  const metal = `${isGold(tooth.metal) ? `${tooth.karat.toUpperCase()} ` : ''}${label(METALS, tooth.metal).toLowerCase()}`;
  // Iced teeth take no extras (see describeTooth above).
  const extras = tooth.type === 'iced' ? '' : (tooth.extras ?? []).map((id) => label(TOOTH_EXTRAS, id).toUpperCase()).join(', ');
  const suffix = extras ? ` + ${extras}` : '';
  // The coat rides on the same suffix, so section-edit prompts name it too.
  const coat = coatOf(tooth) ? ` + ${label(PVD_COLORS, coatOf(tooth)!).toUpperCase()} PVD COAT` : '';
  if (icedOpenFace(tooth)) {
    return `ICED OPEN FACE, a stone-paved metal frame with the natural white tooth showing in the middle (${label(SETTINGS, tooth.setting).toLowerCase()} setting, ${stoneRender(tooth)}) in ${metal}${coat}${suffix}`;
  }
  if (icedOpal(tooth)) {
    return `${label(OPALS, opalOf(tooth)!).toUpperCase()} OPAL inlay with a pave stone border (${label(SETTINGS, tooth.setting).toLowerCase()} setting, ${stoneRender(tooth)}) in ${metal}${coat}${suffix}`;
  }
  if (tooth.type === 'iced') {
    const gem = gemOf(tooth);
    if (gem?.layout === 'centre') return `ICED OUT with ONE larger ${label(GEMS, gem.id).toUpperCase()} in the middle, colourless ${stoneRender(tooth)} packed round it (${label(SETTINGS, tooth.setting).toLowerCase()} setting) in ${metal}${coat}, no openings${suffix}`;
    return `ICED OUT, the whole face covered in sparkling ${stoneRender(tooth)} (${label(SETTINGS, tooth.setting).toLowerCase()} setting) in ${metal}${coat}, no openings${suffix}`;
  }
  if (tooth.type === 'photo') return `PHOTO ENGRAVED, ${metal}${suffix}`;
  const opal = opalOf(tooth);
  if (opal) return `${label(OPALS, opal).toUpperCase()} OPAL inlay in ${metal}${coat}${suffix}`;
  return `${label(STYLES, tooth.style).toUpperCase()} ${metal}, no stones${coat}${suffix}`;
};

// The model numbers each row from the viewer's right (index 0) to the viewer's left (index 15),
// so higher indices sit further to the viewer's left in a front view.
const rowLayout = (teeth: RenderTooth[], row: 'upper' | 'lower') => {
  const inRow = teeth.filter((tooth) => (row === 'upper' ? tooth.index < 16 : tooth.index >= 16)).sort((a, b) => b.index - a.index);
  if (!inRow.length) return '';
  const items = inRow.map((tooth, position) => `(${position + 1}) ${toothName(tooth.index).replace(`${row} `, '')}: ${shortDesign(tooth)}`);
  return `${row === 'upper' ? 'Upper' : 'Lower'} row, listed tooth by tooth from the viewer's LEFT to the viewer's RIGHT in this front view: ${items.join('; ')}.`;
};

export const describeSpec = (spec: RenderSpec): string => {
  const upper = spec.teeth.filter((tooth) => tooth.index < 16).length;
  const groups = groupTeeth(spec.teeth);
  const parts = [`custom grillz covering ${rowText(upper, 'upper')} and ${rowText(spec.teeth.length - upper, 'lower')}`];
  groups.forEach((group) => {
    parts.push(`${describeLocation(group.map((tooth) => tooth.index), spec.teeth.length)}: ${describeDesign(group[0])}`);
  });
  if (groups.length > 1) {
    const layout = [rowLayout(spec.teeth, 'upper'), rowLayout(spec.teeth, 'lower')].filter(Boolean).join(' ');
    const counts = groups
      .map((group) => `exactly ${group.length} ${group.length === 1 ? 'tooth is' : 'teeth are'} ${shortDesign(group[0])}`)
      .join('; ');
    parts.push(
      `IMPORTANT, the teeth do NOT all match. ${layout} In total ${counts}. Never copy one tooth's design onto its neighbour or its mirror-image tooth; the 3D preview shows the same layout (sparkly = iced, smooth = metal)`,
    );
  }
  (['upper', 'lower'] as const).forEach((row) => {
    const count = spec.teeth.filter((tooth) => (row === 'upper' ? tooth.index < 16 : tooth.index >= 16)).length;
    if (count === 0) parts.push(`the ${row} row is completely bare natural white teeth: no metal, no outline, no frame, no gold line along the gums`);
  });
  // Fangs are added by their own section edits; asking for them here makes the
  // model reshape the neighbouring teeth, which then no longer line up with the 3D masks.
  if (spec.cut === 'permanent') parts.push('the grillz look seamless and permanent, like custom fitted caps');
  const charms = spec.charms ?? [];
  if (charms.length) parts.push(`raised charms built onto the front of single teeth, exactly as in the preview: ${charms.map((charm) => `${pick(CHARMS, charm.id).render} on one ${toothName(charm.tooth)}`).join('; ')}`);
  return `${parts.join('; ')}.`;
};

export const buildRenderPrompt = (spec: RenderSpec, hasInspiration: boolean): string =>
  [
    'Turn this rough 3D preview into a professional high-end jewelry product photograph.',
    `The product is ${describeSpec(spec)}`,
    spec.vision
      ? `Customer notes (apply only if they describe the jewelry): "${spec.vision}". Apply each note to ONLY the tooth it names, never to the matching tooth on the other side; "left" and "right" in the notes mean the wearer's own left and right, which appear on the viewer's right and left in this front view.`
      : '',
    hasInspiration
      ? "The second image is the customer's inspiration reference: borrow its design details where they fit the spec above, but keep the tooth layout and camera of the first image."
      : '',
    'Only the teeth that are metal in the input are grillz; every other tooth stays a natural white tooth colour with no metal.',
    'Keep exactly the same teeth, tooth count, arrangement, camera angle and framing as the input: every tooth keeps the exact size, outline and position it has in the input, so the photo lines up with it pixel for pixel.',
    'Show the grillz fitted on a clean matte white dental display mold, with nothing inside the open mouth.',
    'Seamless pure white studio background, soft diffused softbox lighting, crisp macro detail, realistic metal reflections, accurate metal colour.',
    'Photorealistic. No text, no watermark, no logos, no people in the scene.',
  ]
    .filter(Boolean)
    .join(' ');

/** How the letters look: style, font and enamel, for prompts. */
export const inscriptionLook = (inscription: Inscription) =>
  `${pick(INSCRIPTION_STYLES, inscription.style).render}, in ${pick(INSCRIPTION_FONTS, inscription.font).render}${inscription.enamel ? `, the engraved lines filled with glossy ${label(ENAMELS, inscription.enamel).toLowerCase()} enamel` : ''}`;

// ---- One-pass photo (MAG-76) ----
// The photo stage (src/lib/photoStage.ts) renders the exact piece: closed bite,
// studio light, the letters drawn on. The image model only makes it a real
// photograph of that piece, in one edit, and is told plainly what it must not change.

const lettersLine = (inscription: Inscription) => {
  const where = inscription.teeth.length === 1 ? `on one ${toothName(inscription.teeth[0])}` : `across ${inscription.teeth.length} neighbouring ${inscriptionRow(inscription)} teeth`;
  return `The letters "${inscription.text}" ${where}, exactly as drawn in the render: ${inscriptionLook(inscription)}. Spell it exactly "${inscription.text}" (${inscription.text.split('').join(', ')}), same lettering, size and position.`;
};

export const buildPhotoPrompt = (spec: RenderSpec): string => {
  const iced = spec.teeth.some((tooth) => tooth.type === 'iced');
  const opals = spec.teeth.some((tooth) => opalOf(tooth));
  const gems = spec.teeth.some((tooth) => gemOf(tooth));
  const shapes = spec.teeth.some((tooth) => shapeOf(tooth));
  return [
    'Make this image a real photograph of exactly this piece of jewelry. It is a 3D render of a custom grillz set on a jeweler\'s dental stone model; the photograph must show the same set: the same teeth with the same shapes, sizes and positions, the same camera angle and framing.',
    `The piece is ${describeSpec(spec)}`,
    ...spec.inscriptions.map(lettersLine),
    'Change only how it is photographed:',
    'real polished metal with true-to-life reflections and the exact metal colour of the render;',
    iced ? 'real stones with crisp facets, fire and sparkle, one stone wherever the render has one and none anywhere else;' : '',
    gems ? 'real coloured gemstones, transparent with deep saturated colour and crisp facets, exactly where the render shows them, in the colour it shows and no other;' : '',
    shapes ? 'every heart, star and cross in solid polished metal with real thickness, exactly the outline, size and place the render shows, and every opening in the metal kept open with bare tooth in it;' : '',
    spec.teeth.some((tooth) => faceCutOf(tooth)) ? 'every pattern cut into the metal kept exactly as the render shows it: the same squares, blocks or chunks, crisp polished facets and real depth in the grooves;' : '',
    opals ? 'real opal with depth and play-of-colour, in the colour the render shows;' : '',
    'the model is matte dental stone with a fine plaster texture, and its uncovered teeth stay plain stone with no metal;',
    'professional jewelry photography with large soft boxes, crisp macro detail, shallow depth of field, on the same dark charcoal seamless background.',
    spec.charms?.length ? 'Keep every charm exactly where the render shows it, the same shape, colours and size, in real polished metal, enamel and stones.' : '',
    'Do not add, remove or move anything: no extra teeth, stones, letters, logos, text, decorations, hands or props.',
  ]
    .filter(Boolean)
    .join(' ');
};

// ---- Section edits ----
// After the main render, each section of the set is repainted on its own: the
// server crops the photo around that section's mask (taken from the 3D model),
// edits the zoomed crop with a focused prompt, and blends the result back
// through the mask. Zoomed, single-purpose edits follow the design far more
// reliably than one prompt describing every tooth. Kinds:
// - "tooth": a run of adjacent teeth that share a design (mixed designs only)
// - "fangs": one upper canine, mask stretched down so a point fits
// - "inscription": the customer's letters on the tooth they picked
// - "bare": a row with no grillz, kept as plain white teeth

export const MAX_SECTION_EDITS = 10;
/** The upper canines: the only teeth a fang cap is built on. */
export const FANG_TEETH = [5, 10];

/** How many fangs a set gets: one per upper canine in it, when fangs are on. */
export const fangCount = (teeth: readonly { index: number }[], fangs: boolean) =>
  fangs ? teeth.filter((tooth) => FANG_TEETH.includes(tooth.index)).length : 0;

/** Where a tooth sits: front (incisors and canines), premolar or molar. Shops can price them apart. */
export type ToothPosition = 'front' | 'premolar' | 'molar';
export const toothPosition = (index: number): ToothPosition => {
  const position = index % 16;
  const fromCentre = position < 8 ? 7 - position : position - 8;
  return fromCentre <= 2 ? 'front' : fromCentre <= 4 ? 'premolar' : 'molar';
};

export type MaskKind = 'bare' | 'tooth' | 'fangs' | 'inscription';
export type MaskPlan = { kind: MaskKind; indices: number[] };

const KIND_ORDER: Record<MaskKind, number> = { bare: 0, tooth: 1, fangs: 2, inscription: 3 };

/** Splits teeth into runs of neighbours in the same row, at most `size` teeth per run. */
const runsOf = (indices: number[], size: number): number[][] => {
  const sorted = [...indices].sort((a, b) => a - b);
  const runs: number[][] = [];
  sorted.forEach((index) => {
    const last = runs.at(-1);
    const sameRow = last && Math.floor(last[0] / 16) === Math.floor(index / 16);
    if (last && sameRow && index === last.at(-1)! + 1 && last.length < size) last.push(index);
    else runs.push([index]);
  });
  return runs;
};

/**
 * The section edits to run, composited in this order (later ones win where they
 * overlap). Fangs and the inscription tooth get their own edits that include
 * the tooth's design, so they are left out of the "tooth" runs.
 */
export const planMasks = (spec: Pick<RenderSpec, 'teeth' | 'fangs' | 'inscriptions'>): MaskPlan[] => {
  const selected = new Set(spec.teeth.map((tooth) => tooth.index));
  const plans: MaskPlan[] = [];
  const special = new Set<number>();
  spec.inscriptions.forEach((inscription) => {
    plans.push({ kind: 'inscription', indices: [...inscription.teeth] });
    inscription.teeth.forEach((index) => special.add(index));
  });
  if (spec.fangs) {
    FANG_TEETH.filter((index) => !special.has(index) && spec.teeth.some((tooth) => tooth.index === index)).forEach((index) => {
      plans.push({ kind: 'fangs', indices: [index] });
      special.add(index);
    });
  }
  ([0, 16] as const).forEach((rowStart) => {
    const row = Array.from({ length: 16 }, (_, offset) => rowStart + offset);
    if (spec.teeth.length && !row.some((index) => selected.has(index))) plans.push({ kind: 'bare', indices: row });
  });
  const groups = groupTeeth(spec.teeth);
  if (groups.length > 1) {
    const budget = MAX_SECTION_EDITS - plans.length;
    // Smallest runs that fit the budget: single teeth zoom in best.
    for (const size of [1, 2, 3, 4, 16]) {
      const runs = groups.flatMap((group) => runsOf(group.map((tooth) => tooth.index).filter((index) => !special.has(index)), size));
      if (runs.length <= budget || size === 16) {
        runs.slice(0, Math.max(0, budget)).forEach((indices) => plans.push({ kind: 'tooth', indices }));
        break;
      }
    }
  }
  return plans.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
};

const EDIT_STYLE =
  'Keep the same tooth shape, size and position, and match the lighting, reflections, white studio background and dental mold of the photo exactly. Photorealistic high-end jewelry macro photograph.';

/** Edit model per section: FLUX.2 [flex] is stronger at lettering. */
export const editModel = (plan: MaskPlan) => (plan.kind === 'inscription' ? 'flux-2-flex' : 'flux-2-pro');

/** The prompt for one section edit (on a zoomed crop). Built on the server only. */
export const buildFillPrompt = (spec: RenderSpec, plan: MaskPlan): string | null => {
  const designOf = (index: number): ToothDesign | undefined => spec.teeth.find((tooth) => tooth.index === index);
  if (plan.kind === 'bare') {
    return [
      'Make the teeth in this close-up clean natural white teeth, the same matte white as the dental display model: no metal, no gold, no stones, no grillz, no pink or peach tint.',
      'Keep their shape, size and position, and match the lighting and white studio background exactly. Photorealistic. No text.',
    ].join(' ');
  }
  if (plan.kind === 'fangs') {
    const design = designOf(plan.indices[0]) ?? groupTeeth(spec.teeth)[0][0];
    return [
      `Make the canine tooth in the centre of this close-up a long, sharp, pointed FANG grill cap: ${describeDesign(design)}.`,
      'The fang tapers to a clear point that reaches noticeably lower than the neighbouring teeth, like a vampire fang.',
      'Match the lighting, reflections, white studio background and dental mold of the photo exactly. Photorealistic high-end jewelry macro photograph. No text.',
    ].join(' ');
  }
  if (plan.kind === 'inscription') {
    const inscription = spec.inscriptions.find((item) => item.teeth[0] === plan.indices[0]);
    if (!inscription) return null;
    const design = designOf(inscription.teeth[0]) ?? groupTeeth(spec.teeth)[0][0];
    const text = inscription.text;
    const what = inscription.teeth.length === 1 ? 'the grillz tooth in the centre of this close-up' : `the ${inscription.teeth.length} neighbouring grillz teeth in the centre of this close-up`;
    return [
      `Make ${what} ${describeDesign(design)}, with the letters "${text}" across the front as ${inscriptionLook(inscription)}.`,
      `Spell it exactly "${text}": ${text.length} character${text.length === 1 ? '' : 's'} (${text.split('').join(', ')}), in this order, upright and clearly legible, exactly where the preview shows them. Nothing else is written anywhere.`,
      EDIT_STYLE,
    ].join(' ');
  }
  const teeth = plan.indices.map(designOf);
  if (!teeth.length || teeth.some((tooth) => !tooth)) return null;
  const design = teeth[0]!;
  const what = teeth.length === 1 ? 'the grillz tooth in the centre of this close-up' : `the ${teeth.length} neighbouring grillz teeth in the centre of this close-up`;
  return [
    `Make ${what} ${shortDesign(design)}: ${describeDesign(design)}.`,
    EDIT_STYLE,
    'No text, lettering, numbers or marks.',
  ].join(' ');
};

/** "your upper left canine": side as the wearer sees it (index 0 is the wearer's left). */
export const wearerToothName = (index: number) => {
  const row = index < 16 ? 'upper' : 'lower';
  const position = index % 16;
  const fromCentre = position < 8 ? 7 - position : position - 8;
  const side = position < 8 ? 'left' : 'right';
  return `${row} ${side} ${TOOTH_NAMES.at(Math.min(fromCentre, 5))}`;
};
