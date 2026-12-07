/**
 * Anatomical scalp regions and the standard capture protocol for each.
 * Safe to import from client and server code.
 */

export const REGION_KEYS = [
  'frontal_hairline',
  'frontal',
  'mid_scalp',
  'vertex',
  'crown',
  'temporal_left',
  'temporal_right',
  'occipital',
] as const;

export type RegionKey = (typeof REGION_KEYS)[number];
export type RegionOrCustom = RegionKey | 'custom';

export function isRegion(value: unknown): value is RegionOrCustom {
  return value === 'custom' || (REGION_KEYS as readonly string[]).includes(value as string);
}

type Text = { en: string; ar: string };

export const REGIONS: Record<RegionKey, { name: Text; position: Text }> = {
  frontal_hairline: {
    name: { en: 'Frontal hairline', ar: 'خط الشعر الأمامي' },
    position: {
      en: 'Centre of the hairline, on the midline. Keep the device flat on the skin, hairline across the middle of the frame.',
      ar: 'منتصف خط الشعر على الخط الأوسط. ثبّت الجهاز مستويًا على الجلد وخط الشعر في منتصف الصورة.',
    },
  },
  frontal: {
    name: { en: 'Frontal scalp', ar: 'مقدمة فروة الرأس' },
    position: {
      en: 'About 2 cm behind the hairline on the midline. Part the hair along the midline first.',
      ar: 'حوالي ٢ سم خلف خط الشعر على الخط الأوسط. افرق الشعر على الخط الأوسط أولًا.',
    },
  },
  mid_scalp: {
    name: { en: 'Mid-scalp', ar: 'منتصف فروة الرأس' },
    position: {
      en: 'Halfway between the hairline and the vertex on the midline part.',
      ar: 'في منتصف المسافة بين خط الشعر وقمة الرأس على الفرق الأوسط.',
    },
  },
  vertex: {
    name: { en: 'Vertex', ar: 'قمة الرأس' },
    position: {
      en: 'Top of the head, where a line up from both ears meets the midline.',
      ar: 'أعلى الرأس، حيث يلتقي خط صاعد من الأذنين بالخط الأوسط.',
    },
  },
  crown: {
    name: { en: 'Crown', ar: 'التاج (الدوامة)' },
    position: {
      en: 'Centre of the hair whorl behind the vertex.',
      ar: 'مركز دوامة الشعر خلف قمة الرأس.',
    },
  },
  temporal_left: {
    name: { en: 'Left temporal', ar: 'الصدغ الأيسر' },
    position: {
      en: "Patient's left temple, 2 cm above the top of the ear, hair parted vertically.",
      ar: 'الصدغ الأيسر للمريض، ٢ سم فوق أعلى الأذن، مع فرق الشعر رأسيًا.',
    },
  },
  temporal_right: {
    name: { en: 'Right temporal', ar: 'الصدغ الأيمن' },
    position: {
      en: "Patient's right temple, 2 cm above the top of the ear, hair parted vertically.",
      ar: 'الصدغ الأيمن للمريض، ٢ سم فوق أعلى الأذن، مع فرق الشعر رأسيًا.',
    },
  },
  occipital: {
    name: { en: 'Occipital', ar: 'مؤخرة الرأس' },
    position: {
      en: 'Back of the head, 2 cm above the occipital bump on the midline (usually the reference donor area).',
      ar: 'مؤخرة الرأس، ٢ سم فوق النتوء القذالي على الخط الأوسط (عادة المنطقة المرجعية).',
    },
  },
};

export const PROTOCOL: { lighting: Text; framing: Text; checklist: Text[] } = {
  lighting: {
    en: 'Use the same light every visit: the device light at the same level, no window light or overhead glare on the scalp.',
    ar: 'استخدم نفس الإضاءة في كل زيارة: ضوء الجهاز بنفس الدرجة، دون ضوء نافذة أو وهج من الأعلى على فروة الرأس.',
  },
  framing: {
    en: 'Same magnification as last time, device perpendicular to the scalp, hair parted so the scalp is visible, the part line straight through the frame.',
    ar: 'نفس التكبير كالمرة السابقة، الجهاز عمودي على فروة الرأس، الشعر مفروق لتظهر فروة الرأس، وخط الفرق مستقيم عبر الصورة.',
  },
  checklist: [
    { en: 'Scalp clean and dry, no styling products', ar: 'فروة الرأس نظيفة وجافة، دون منتجات تصفيف' },
    { en: 'Region confirmed with the scalp map', ar: 'تم تأكيد المنطقة على خريطة فروة الرأس' },
    { en: 'Same device and magnification as the previous visit', ar: 'نفس الجهاز والتكبير كالزيارة السابقة' },
    { en: 'Hair parted, scalp visible, image in focus', ar: 'الشعر مفروق، فروة الرأس ظاهرة، والصورة واضحة' },
    { en: 'No glare, shadows or fingers in the frame', ar: 'لا وهج أو ظلال أو أصابع في الصورة' },
  ],
};

export function regionName(region: string, custom: string | null | undefined, locale: 'en' | 'ar'): string {
  if (region === 'custom') return custom?.trim() || (locale === 'ar' ? 'منطقة مخصصة' : 'Custom region');
  return REGIONS[region as RegionKey]?.name[locale] ?? region;
}

/** Same location for comparison purposes: same region key, and the same custom label for custom regions. */
export function sameLocation(
  a: { region: string; custom_region?: string | null },
  b: { region: string; custom_region?: string | null },
): boolean {
  if (a.region !== b.region) return false;
  if (a.region !== 'custom') return true;
  return (a.custom_region ?? '').trim().toLowerCase() === (b.custom_region ?? '').trim().toLowerCase();
}
