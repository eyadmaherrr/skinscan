/**
 * Plain-language wording for hair results, for patients and anyone without
 * medical training. Used by the patient report (components/hair/PatientReport.tsx)
 * and the first draft of the doctor's note (components/hair/QuickReport.tsx).
 *
 * It explains what was measured and how to read a change between visits. It
 * does not judge a value as normal or abnormal: the engine is not validated
 * against annotated images, and most values are relative to the photo
 * (docs/HAIR_AI.md), so that judgement stays with the doctor.
 *
 * Values are read back from the text the doctor approved. The engine writes
 * that text in a fixed form (lib/hair-ai/engine.ts); the patterns below match
 * only that form. Text a doctor rewrote in their own words is shown as they
 * wrote it, with the plain title and explanation around it.
 * tests/hair-plain.test.ts runs the engine and checks every result it can
 * produce is understood here, so the two stay in step.
 */

export type Bi = { en: string; ar: string };

export type Meter = { kind: 'bar'; share: number } | { kind: 'steps'; level: 0 | 1 | 2 };

export interface PlainFinding {
  /** Engine key, or null for a result a doctor added. */
  key: string | null;
  title: Bi;
  /** Short value to show large ("23%", "Low"); null when there is none. */
  big: Bi | null;
  /** Small label after the big value ("of the scalp"). */
  unit: Bi | null;
  /** One plain sentence with the value in it. */
  line: Bi;
  meter: Meter | null;
  /** What the measurement is, in everyday words. */
  meaning: Bi | null;
  /** How to read a change at later visits. */
  overTime: Bi | null;
  /** Shown first; the rest go under "More details". */
  main: boolean;
  /** Not measured on this photo. */
  withheld: boolean;
}

/** The results a patient sees first, in this order. */
export const MAIN_KEYS = ['hair_coverage', 'hair_density_cm2', 'thin_shaft_share', 'shaft_thickness', 'scalp_redness', 'scaling'];

/** English names the engine gives each result (older reports have no key). */
const KEY_BY_NAME: Record<string, string> = {
  'Visible hair shafts in this image': 'visible_hair_count',
  'Estimated hair density': 'hair_density_cm2',
  'Scalp area covered by hair': 'hair_coverage',
  'Areas with less visible hair': 'reduced_coverage_areas',
  'Typical shaft thickness': 'shaft_thickness',
  'Variation in shaft thickness': 'shaft_thickness_variation',
  'Thin (fine) shafts': 'thin_shaft_share',
  'Follicular units with a visible exit point': 'follicular_units',
  'Openings with no visible hair': 'openings_without_hair',
  'Yellow-dot-like spots': 'yellow_dot_like',
  'Scalp redness': 'scalp_redness',
  'Scale / flaking': 'scaling',
  'Redness around openings': 'perifollicular_redness',
};

export function findingKey(key: string | null | undefined, nameEn: string): string | null {
  if (key && key !== 'doctor') return key;
  return KEY_BY_NAME[nameEn.trim()] ?? null;
}

const bi = (en: string, ar: string): Bi => ({ en, ar });
const num = (s: string) => Number(s);
const fmt = (v: number) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 10) / 10));
/** "1 hair", "12 hairs". */
const count = (n: string, one: string, many: string) => `${n} ${n === '1' ? one : many}`;

/** "about a quarter" for 25%. */
export function shareWords(pct: number): Bi {
  if (pct < 7) return bi('very little', 'جزءًا صغيرًا جدًا');
  if (pct < 15) return bi('about a tenth', 'نحو العُشر');
  if (pct < 22) return bi('about a fifth', 'نحو الخُمس');
  if (pct < 29) return bi('about a quarter', 'نحو الربع');
  if (pct < 40) return bi('about a third', 'نحو الثلث');
  if (pct < 47) return bi('almost half', 'أقل قليلًا من النصف');
  if (pct < 54) return bi('about half', 'نحو النصف');
  if (pct < 62) return bi('a little more than half', 'أكثر قليلًا من النصف');
  if (pct < 72) return bi('about two thirds', 'نحو الثلثين');
  if (pct < 85) return bi('about three quarters', 'نحو ثلاثة أرباع');
  return bi('almost all', 'تقريبًا كل');
}

const TITLES: Record<string, Bi> = {
  visible_hair_count: bi('Hairs counted in the photo', 'عدد الشعيرات في الصورة'),
  hair_density_cm2: bi('How many hairs grow in a small area', 'عدد الشعر في مساحة صغيرة'),
  hair_coverage: bi('How much of the scalp is covered by hair', 'كم من فروة الرأس يغطيه الشعر'),
  reduced_coverage_areas: bi('Patches with less hair', 'أماكن بشعر أقل'),
  shaft_thickness: bi('How thick the hairs are', 'سُمك الشعرة'),
  shaft_thickness_variation: bi('How even the hairs are in thickness', 'مدى تساوي سُمك الشعر'),
  thin_shaft_share: bi('How many hairs are thin', 'كم شعرة رفيعة'),
  follicular_units: bi('Hairs that grow from the same spot', 'الشعر الذي ينمو من نفس المكان'),
  openings_without_hair: bi('Tiny dots with no hair', 'نقاط صغيرة بلا شعر'),
  yellow_dot_like: bi('Tiny yellowish dots', 'نقاط صغيرة مصفرة'),
  scalp_redness: bi('Redness of the scalp skin', 'احمرار جلد فروة الرأس'),
  scaling: bi('Flakes (like dandruff)', 'القشور (مثل القشرة)'),
  perifollicular_redness: bi('Redness around the hair roots', 'احمرار حول جذور الشعر'),
};

const MEANING: Record<string, Bi> = {
  visible_hair_count: bi(
    'Every hair the computer could follow in the photo. It changes with how the hair was parted, so it means most next to the same spot at your next visit.',
    'كل شعرة استطاع الكمبيوتر تتبّعها في الصورة. يتغيّر العدد حسب طريقة فرق الشعر، لذلك يفيد أكثر عند مقارنته بنفس المكان في زيارتك القادمة.',
  ),
  hair_density_cm2: bi(
    'Counted from the photo and the size of the area the device shows. A square centimetre is about the size of a fingernail.',
    'محسوب من الصورة ومن حجم المساحة التي يُظهرها الجهاز. السنتيمتر المربع بحجم ظفر الإصبع تقريبًا.',
  ),
  hair_coverage: bi(
    'How much of the photographed skin is hidden by hair. More hairs, and thicker hairs, make this number higher.',
    'كم من الجلد في الصورة يغطيه الشعر. كلما زاد عدد الشعر أو زاد سُمكه ارتفع هذا الرقم.',
  ),
  reduced_coverage_areas: bi(
    'The photo is split into 16 parts and each is compared with the rest of the same photo. A part with less hair can be a thinner patch, or simply the line where the hair was parted for the photo.',
    'تُقسَّم الصورة إلى ١٦ جزءًا ويُقارَن كل جزء بباقي الصورة نفسها. الجزء الذي به شعر أقل قد يكون مكانًا أخف، أو مجرد خط فرق الشعر عند التصوير.',
  ),
  shaft_thickness: bi(
    'The usual thickness of one hair in this photo.',
    'السُمك المعتاد للشعرة الواحدة في هذه الصورة.',
  ),
  shaft_thickness_variation: bi(
    'How much your hairs differ in thickness from each other. When some hairs grow thinner than the rest, this number rises.',
    'مدى اختلاف سُمك شعرك من شعرة لأخرى. عندما تنمو بعض الشعيرات أرفع من الباقي يرتفع هذا الرقم.',
  ),
  thin_shaft_share: bi(
    'Hair that is getting weaker often grows back thinner before it falls out, so doctors follow how many hairs are thin.',
    'الشعر الذي يضعف كثيرًا ما ينمو أرفع قبل أن يسقط، لذلك يتابع الأطباء عدد الشعيرات الرفيعة.',
  ),
  follicular_units: bi(
    'Hairs grow in small groups of 1 to 4 from the same tiny opening in the skin. Doctors look at how many hairs share each opening: fewer hairs per opening can go with thinning.',
    'ينمو الشعر في مجموعات صغيرة من ١ إلى ٤ شعرات من نفس الفتحة الصغيرة في الجلد. يهتم الأطباء بعدد الشعيرات في كل فتحة: قلة الشعر في الفتحة قد تصاحب ضعف الشعر.',
  ),
  openings_without_hair: bi(
    'These can be empty hair openings, hairs broken off at the skin, or simply colour in the skin. Only your doctor can tell which.',
    'قد تكون فتحات شعر فارغة، أو شعرًا مكسورًا عند الجلد، أو مجرد لون في الجلد. طبيبك وحده يستطيع أن يحدد.',
  ),
  yellow_dot_like: bi(
    'Usually hair openings filled with skin oil or flakes; the light can also make spots look yellow. Your doctor decides what they mean.',
    'غالبًا فتحات شعر ممتلئة بدهون الجلد أو القشور، وقد يجعل الضوء بعض البقع تبدو صفراء. طبيبك يحدد معناها.',
  ),
  scalp_redness: bi(
    'Redness can come from irritation, inflammation, scratching or rubbing. The camera’s light changes colours too, so compare only photos from the same device.',
    'قد ينتج الاحمرار عن تهيّج أو التهاب أو حكّ أو احتكاك. ضوء الكاميرا يغيّر الألوان أيضًا، فقارن فقط بين صور من نفس الجهاز.',
  ),
  scaling: bi(
    'White or yellowish flakes on the skin, like dandruff. Dust, fluff or hair products can look the same.',
    'قشور بيضاء أو مصفرة على الجلد مثل القشرة. الغبار أو الوبر أو منتجات الشعر قد تبدو مثلها.',
  ),
  perifollicular_redness: bi(
    'Redness right where hairs come out of the skin can mean irritation around the roots; your doctor checks it.',
    'الاحمرار في مكان خروج الشعر من الجلد قد يعني تهيّجًا حول الجذور؛ طبيبك يفحصه.',
  ),
};

const OVER_TIME: Record<string, Bi> = {
  hair_density_cm2: bi('At later visits, a higher number means more hairs in the same area.', 'في الزيارات القادمة، الرقم الأعلى يعني شعرًا أكثر في نفس المساحة.'),
  hair_coverage: bi(
    'At later visits, a higher number in the same spot means more hair covering it (when the photos are taken the same way).',
    'في الزيارات القادمة، الرقم الأعلى في نفس المكان يعني شعرًا أكثر يغطيه (عند التصوير بنفس الطريقة).',
  ),
  shaft_thickness: bi(
    'At later visits, a higher number means thicker hairs (with the same device and zoom).',
    'في الزيارات القادمة، الرقم الأعلى يعني شعرًا أسمك (بنفس الجهاز ونفس التكبير).',
  ),
  shaft_thickness_variation: bi('At later visits, a lower number means your hairs are more even.', 'في الزيارات القادمة، الرقم الأقل يعني أن شعرك أكثر تساويًا.'),
  thin_shaft_share: bi('At later visits, a lower number means fewer thin hairs.', 'في الزيارات القادمة، الرقم الأقل يعني شعيرات رفيعة أقل.'),
  follicular_units: bi('At later visits, more hairs per opening means fuller hair.', 'في الزيارات القادمة، شعر أكثر في كل فتحة يعني شعرًا أكثف.'),
  scalp_redness: bi('At later visits, less redness on the same device means calmer skin.', 'في الزيارات القادمة، احمرار أقل بنفس الجهاز يعني جلدًا أهدأ.'),
  scaling: bi('At later visits, fewer flakes means a cleaner, calmer scalp.', 'في الزيارات القادمة، قشور أقل تعني فروة رأس أنظف وأهدأ.'),
};

const LEVEL: Record<string, { level: 0 | 1 | 2; word: Bi; sentence: Bi }> = {
  low: { level: 0, word: bi('Low', 'منخفض'), sentence: bi('There is little redness on the scalp skin', 'الاحمرار في جلد فروة الرأس قليل') },
  moderate: { level: 1, word: bi('Moderate', 'متوسط'), sentence: bi('There is some redness on the scalp skin', 'يوجد بعض الاحمرار في جلد فروة الرأس') },
  marked: { level: 2, word: bi('Clear', 'واضح'), sentence: bi('The scalp skin looks clearly red', 'جلد فروة الرأس محمرّ بوضوح') },
};

/**
 * Plain wording for one result. `value` is the approved text (English and
 * Arabic) as the report stores it.
 */
export function plainFinding(input: { key?: string | null; name: Bi; value: Bi }): PlainFinding {
  const key = findingKey(input.key, input.name.en);
  const text = input.value.en.trim();
  const base: PlainFinding = {
    key,
    title: (key && TITLES[key]) || input.name,
    big: null,
    unit: null,
    line: input.value,
    meter: null,
    meaning: (key && MEANING[key]) || null,
    overTime: (key && OVER_TIME[key]) || null,
    main: key !== null && MAIN_KEYS.includes(key),
    withheld: false,
  };
  if (!key) return base;

  if (/^Not (assessed|reported)/.test(text)) {
    return {
      ...base,
      overTime: null,
      withheld: true,
      line: /bright/i.test(text)
        ? bi('Not measured on this photo: the light was too bright to judge it.', 'لم يُقَس في هذه الصورة: كان الضوء قويًا جدًا للحكم عليه.')
        : bi('Not measured on this photo: it did not show this clearly enough.', 'لم يُقَس في هذه الصورة: لم تُظهره الصورة بوضوح كافٍ.'),
    };
  }

  let m: RegExpMatchArray | null;
  switch (key) {
    case 'visible_hair_count':
      if ((m = text.match(/^(\d+) shafts$/))) {
        const n = m[1];
        return {
          ...base,
          big: bi(n, n),
          unit: bi(n === '1' ? 'hair' : 'hairs', 'شعرة'),
          line: bi(`${count(n, 'hair', 'hairs')} could be counted in this photo.`, `أمكن عدّ ${n} شعرة في هذه الصورة.`),
        };
      }
      break;
    case 'hair_density_cm2':
      if ((m = text.match(/^≈ (\d+) hairs\/cm²/))) {
        const n = m[1];
        return {
          ...base,
          big: bi(n, n),
          unit: bi('hairs per cm²', 'شعرة في السم²'),
          line: bi(`About ${n} hairs grow in each square centimetre (about the size of a fingernail).`, `ينمو نحو ${n} شعرة في كل سنتيمتر مربع (بحجم ظفر الإصبع تقريبًا).`),
        };
      }
      break;
    case 'hair_coverage':
      if ((m = text.match(/^(\d+(?:\.\d+)?)% of the visible field$/))) {
        const p = Math.round(num(m[1]));
        const w = shareWords(p);
        return {
          ...base,
          big: bi(`${p}%`, `${p}٪`),
          unit: bi('of the scalp', 'من فروة الرأس'),
          meter: { kind: 'bar', share: p / 100 },
          line: bi(`Hair covers ${w.en} of the scalp in this photo.`, `يغطي الشعر ${w.ar} فروة الرأس في هذه الصورة.`),
        };
      }
      break;
    case 'reduced_coverage_areas':
      if ((m = text.match(/^(\d+) of 16 image areas/))) {
        const n = m[1];
        return {
          ...base,
          big: bi(`${n} / 16`, `${n} / 16`),
          unit: bi('parts of the photo', 'أجزاء من الصورة'),
          line: bi(`${n} of the 16 parts of this photo have much less hair than the rest of it.`, `${n} من أجزاء الصورة الـ١٦ بها شعر أقل بكثير من باقيها.`),
        };
      }
      break;
    case 'shaft_thickness':
      if ((m = text.match(/^≈ (\d+(?:\.\d+)?) µm/))) {
        const v = fmt(num(m[1]));
        return {
          ...base,
          big: bi(v, v),
          unit: bi('micrometres', 'ميكرومتر'),
          line: bi(
            `A hair here is about ${v} micrometres thick. For comparison, a sheet of printer paper is about 100.`,
            `سُمك الشعرة هنا نحو ${v} ميكرومتر. للمقارنة، سُمك ورقة الطباعة نحو 100.`,
          ),
        };
      }
      if ((m = text.match(/^≈ (\d+(?:\.\d+)?) px wide/))) {
        const v = fmt(num(m[1]));
        return {
          ...base,
          big: bi(v, v),
          unit: bi('photo pixels', 'بكسل في الصورة'),
          line: bi(
            `A hair here is about ${v} photo pixels wide. Without a ruler in the photo this is not in millimetres, so it only means something next to your other photos from the same device.`,
            `عرض الشعرة هنا نحو ${v} بكسل في الصورة. بدون مسطرة في الصورة لا يُقاس بالمليمتر، لذلك يفيد فقط عند مقارنته بصورك الأخرى من نفس الجهاز.`,
          ),
        };
      }
      break;
    case 'shaft_thickness_variation':
      if ((m = text.match(/^(\d+)% \(coefficient of variation\)$/))) {
        const p = m[1];
        return {
          ...base,
          big: bi(`${p}%`, `${p}٪`),
          unit: bi('difference', 'اختلاف'),
          line: bi(`Your hairs differ in thickness by about ${p}% on average.`, `يختلف سُمك شعرك بنحو ${p}٪ في المتوسط.`),
        };
      }
      break;
    case 'thin_shaft_share':
      if ((m = text.match(/^(\d+)% thin, (\d+)% thick \((.*)\)$/))) {
        const p = num(m[1]);
        const absolute = m[3].includes('µm');
        return {
          ...base,
          big: bi(`${p}%`, `${p}٪`),
          unit: bi('of hairs are thin', 'من الشعر رفيع'),
          meter: { kind: 'bar', share: p / 100 },
          line: bi(
            `About ${p} of every 100 hairs in this photo are thin${absolute ? ' (30 micrometres or less)' : ' (much thinner than the thickest hairs in the same photo)'}.`,
            `نحو ${p} من كل 100 شعرة في هذه الصورة رفيعة${absolute ? ' (30 ميكرومتر أو أقل)' : ' (أرفع بكثير من أسمك شعر في نفس الصورة)'}.`,
          ),
        };
      }
      break;
    case 'follicular_units':
      if ((m = text.match(/^(\d+) units, (\d+(?:\.\d+)?) hairs per unit/))) {
        const n = m[1];
        const avg = fmt(num(m[2]));
        return {
          ...base,
          big: bi(avg, avg),
          unit: bi('hairs per opening', 'شعرة في كل فتحة'),
          line:
            n === '1'
              ? bi(
                  `1 opening where hairs come out of the skin was clear enough to see; about ${avg === '1' ? 'one hair comes' : `${avg} hairs come`} out of it.`,
                  `ظهرت بوضوح فتحة واحدة يخرج منها الشعر من الجلد؛ يخرج منها نحو ${avg === '1' ? 'شعرة واحدة' : `${avg} شعرة`}.`,
                )
              : bi(
                  `${n} openings where hairs come out of the skin were clear enough to see; about ${avg === '1' ? 'one hair comes' : `${avg} hairs come`} out of each.`,
                  `ظهرت بوضوح ${Number(n) <= 10 ? `${n} فتحات` : `${n} فتحة`} يخرج منها الشعر من الجلد؛ يخرج من كل منها نحو ${avg === '1' ? 'شعرة واحدة' : `${avg} شعرة`}.`,
                ),
        };
      }
      break;
    case 'openings_without_hair':
      if ((m = text.match(/^(\d+) dark round openings/))) {
        const n = m[1];
        return {
          ...base,
          big: bi(n, n),
          unit: bi(n === '1' ? 'dot' : 'dots', 'نقطة'),
          line: bi(`${count(n, 'tiny dark dot', 'tiny dark dots')} with no hair coming out.`, `${n} نقطة داكنة صغيرة لا يخرج منها شعر.`),
        };
      }
      break;
    case 'yellow_dot_like':
      if ((m = text.match(/^(\d+) yellowish round spots/))) {
        const n = m[1];
        return { ...base, big: bi(n, n), unit: bi(n === '1' ? 'dot' : 'dots', 'نقطة'), line: bi(`${count(n, 'tiny yellowish dot', 'tiny yellowish dots')}.`, `${n} نقطة صغيرة مصفرة.`) };
      }
      break;
    case 'scalp_redness':
      if ((m = text.match(/^Redness index a\* [\d.-]+ \((low|moderate|marked)\); (\d+)% of the scalp/))) {
        const lv = LEVEL[m[1]];
        const focal = num(m[2]);
        return {
          ...base,
          big: lv.word,
          unit: null,
          meter: { kind: 'steps', level: lv.level },
          line:
            focal > 0
              ? bi(
                  `${lv.sentence.en}; about ${focal}% of it looks clearly redder than the rest.`,
                  `${lv.sentence.ar}؛ ونحو ${focal}٪ منه أكثر احمرارًا بوضوح من الباقي.`,
                )
              : bi(`${lv.sentence.en}, and the colour is even.`, `${lv.sentence.ar}، ولونه متساوٍ.`),
        };
      }
      break;
    case 'scaling':
      if (/^No scale-like patches seen$/.test(text)) {
        return { ...base, big: bi('None', 'لا توجد'), line: bi('No flakes were seen in this photo.', 'لم تظهر قشور في هذه الصورة.') };
      }
      if ((m = text.match(/^(\d+) pale scale-like patches covering (\d+(?:\.\d+)?)% of the visible scalp(, some yellowish)?$/))) {
        const p = fmt(num(m[2]));
        return {
          ...base,
          big: bi(`${p}%`, `${p}٪`),
          unit: bi('of the skin', 'من الجلد'),
          line: bi(
            `Flakes cover about ${p}% of the skin in this photo${m[3] ? '; some look yellowish' : ''}.`,
            `تغطي القشور نحو ${p}٪ من الجلد في هذه الصورة${m[3] ? '؛ وبعضها مصفر' : ''}.`,
          ),
        };
      }
      break;
    case 'perifollicular_redness':
      if (/^Redder around openings/.test(text)) {
        return { ...base, big: bi('Yes', 'نعم'), line: bi('The skin right around where hairs come out looks redder than elsewhere.', 'الجلد حول مكان خروج الشعر يبدو أكثر احمرارًا من باقي الجلد.') };
      }
      if (/^No clear extra redness around openings/.test(text)) {
        return { ...base, big: bi('No', 'لا'), line: bi('No extra redness around where hairs come out.', 'لا يوجد احمرار إضافي حول مكان خروج الشعر.') };
      }
      break;
  }
  // The doctor's own wording: keep it, with the plain title and explanation.
  return base;
}

/** Short explanations of the few words a report cannot avoid. */
export const GLOSSARY: { term: Bi; text: Bi }[] = [
  { term: bi('Scalp', 'فروة الرأس'), text: bi('The skin on your head that hair grows from.', 'جلد الرأس الذي ينمو منه الشعر.') },
  {
    term: bi('Hair opening (follicle)', 'فتحة الشعر (البصيلة)'),
    text: bi('The tiny pocket in the skin that a hair grows out of.', 'الجيب الصغير في الجلد الذي تنمو منه الشعرة.'),
  },
  {
    term: bi('Trichoscope', 'جهاز فحص الشعر (الترايكوسكوب)'),
    text: bi('A small camera-microscope that takes close-up photos of the scalp.', 'كاميرا صغيرة مكبّرة تلتقط صورًا قريبة لفروة الرأس.'),
  },
  { term: bi('Micrometre (µm)', 'ميكرومتر'), text: bi('One thousandth of a millimetre.', 'جزء من ألف من المليمتر.') },
];
