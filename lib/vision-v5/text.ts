import type { Locale } from '../i18n';
import type { MetricKey, QualityIssueCode, ScanErrorCode, ScoreBand } from '../skin-analysis/types';

/**
 * Every sentence the v5 engine returns, in English and Arabic. Wording
 * describes what is visible in the photo and never names a condition or
 * implies a diagnosis. Retake and error messages keep the wording the clinic
 * already approved for the scan page.
 */

export type RegionGroup = 'forehead' | 'nose' | 'cheeks' | 'chin' | 'underEyes' | 'jawline';

/** Why a result was withheld. */
export type WithheldReason = 'resolution' | 'coverage' | 'expression' | 'conditions' | 'eyes';

/** Non-blocking observations about the photo. */
export type NoteCode = 'side_light' | 'covered' | 'resolution' | 'expression' | 'colour_light' | 'compressed';

/** What dominated a visible under-eye difference. */
export type UnderEyeKind = 'pigment' | 'vascular' | 'shadow' | 'mixed';

export interface V5Text {
  regions: Record<RegionGroup, string>;
  joinList(names: string[]): string;
  explain: Record<MetricKey, Record<ScoreBand, (where: string, extra: string) => string>>;
  spotTones: { red: string; dark: string; mixed: string };
  underEyeKind: Record<UnderEyeKind, string>;
  shineCaveat: string;
  withheld: Record<WithheldReason, string>;
  quality: Record<QualityIssueCode, string>;
  errors: Record<ScanErrorCode, string>;
  notes: Record<NoteCode, string>;
  /** The guided face scan's photos (v5.5). */
  views: {
    three: string;
    two: string;
    sideNotUsed: string;
    /** Replaces the first entry of analysisLimitations when more than one photo was used. */
    limitationMulti: string;
  };
  spots: {
    none: string;
    summary(n: number, tone: string, where: string | null): string;
    limitations: string[];
    severityScale: string;
    failed: string;
    disabled: string;
  };
  age: {
    summary(min: number, max: number | null, pct: number): string;
    limitations: string[];
    failed: string;
    disabled: string;
    notConfigured: string;
    tooSmall: string;
  };
  analysisLimitations: string[];
}

const en: V5Text = {
  regions: {
    forehead: 'forehead',
    nose: 'nose',
    cheeks: 'cheeks',
    chin: 'chin',
    underEyes: 'under-eye area',
    jawline: 'jawline',
  },
  joinList: (n) => (n.length < 2 ? n.join('') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`),
  explain: {
    pigmentation: {
      minimal: () => 'Brown pigment looked evenly spread, with few darker spots or patches.',
      mild: (w) => `A few small spots or patches had more brown pigment than the skin around them, mainly on the ${w}.`,
      moderate: (w) => `Several darker spots or patches with extra brown pigment were visible, most noticeably on the ${w}.`,
      pronounced: (w) => `Darker spots or patches with extra brown pigment stood out clearly, especially on the ${w}.`,
    },
    redness: {
      minimal: () => 'Little redness stood out compared with your least red skin.',
      mild: (w) => `Some areas looked slightly redder than the rest of your skin, mainly on the ${w}.`,
      moderate: (w) => `Redness was visible compared with the rest of your skin, most noticeably on the ${w}.`,
      pronounced: (w) => `Redness stood out clearly compared with the rest of your skin, especially on the ${w}.`,
    },
    texture: {
      minimal: () => 'The skin surface looked smooth in this photo.',
      mild: (w) => `Some fine unevenness of the skin surface was visible, mainly on the ${w}.`,
      moderate: (w) => `Surface unevenness (fine bumps, lines or enlarged-looking pores) was visible, most noticeably on the ${w}.`,
      pronounced: (w) => `Surface unevenness was clearly visible across the ${w}.`,
    },
    blemishes: {
      minimal: () => 'Few distinct spots stood out from the surrounding skin.',
      mild: (w, t) => `A few distinct spots were visible${t}, mainly on the ${w}.`,
      moderate: (w, t) => `Several distinct spots were visible${t}, most noticeably on the ${w}.`,
      pronounced: (w, t) => `Many distinct spots were visible${t}, especially on the ${w}.`,
    },
    shine: {
      minimal: () => 'Little surface shine was visible in this lighting.',
      mild: (w) => `Some light shine was visible, mainly on the ${w}.`,
      moderate: (w) => `Noticeable shine was visible, mostly on the ${w}.`,
      pronounced: (w) => `Strong shine was visible, especially on the ${w}.`,
    },
    underEye: {
      minimal: () => 'The skin under your eyes looked about as light as the cheek skin just below it.',
      mild: (_, k) => `The skin under your eyes looked slightly darker than the cheek skin below it${k}.`,
      moderate: (_, k) => `The skin under your eyes looked visibly darker than the cheek skin below it${k}.`,
      pronounced: (_, k) => `The skin under your eyes looked clearly darker than the cheek skin below it${k}.`,
    },
  },
  spotTones: { red: ', mostly red-toned', dark: ', mostly brown-toned', mixed: '' },
  underEyeKind: {
    pigment: ', mostly from extra brown pigment',
    vascular: ', mostly from a deeper, bluish-red tone',
    shadow: ', mostly from shadow (the light and the shape of the area)',
    mixed: '',
  },
  shineCaveat: ' Shine depends strongly on the lighting when the photo was taken.',
  withheld: {
    resolution: 'The photo did not have enough detail to measure this reliably. A closer, sharper photo may allow it.',
    coverage: 'Not enough clear skin was visible in the relevant areas to measure this reliably.',
    expression:
      'Your expression folded the skin in this area, which can look like darker or textured skin. A photo with a relaxed, neutral expression is needed to measure this.',
    conditions: 'The photo conditions did not allow a reliable measurement. Brighter, even lighting and a sharp photo may help.',
    eyes: 'Your eyes looked closed or squinting, which hides the under-eye skin. A photo with your eyes open and relaxed is needed.',
  },
  quality: {
    no_face: 'We could not find a face in this photo. Please take a photo facing the camera directly.',
    multiple_faces: 'More than one face is visible. Please take a photo with only your face in the frame.',
    face_too_small: 'Your face is too small in the photo. Please move closer so your face fills the oval.',
    face_cropped: 'Part of your face is outside the photo. Please centre your whole face in the frame.',
    face_angle: 'Please look straight at the camera with your head level, not turned or tilted.',
    blurry: 'The photo is too blurry. Please hold the camera steady and make sure it is focused on your face.',
    too_dark: 'The photo is too dark. Please retake it in brighter, even lighting, facing a window or light source.',
    too_bright: 'The photo is overexposed. Please avoid direct flash or harsh light and retake it in soft, even lighting.',
    uneven_lighting: 'One side of your face is much darker than the other. Please face the light so it falls evenly on your face.',
    filter_detected:
      'The photo looks filtered or heavily edited (for example smoothing, sharpening or HDR effects). Please retake it with filters and effects turned off.',
    not_color: 'Please use a colour photo without black-and-white or colour filters.',
    sunglasses: 'Please remove your sunglasses and retake the photo.',
    glasses: 'Please remove your glasses so the skin around your eyes is visible, then retake the photo.',
    face_obstructed: 'Part of your face is covered. Please move hair, hands or face coverings away from your face.',
    insufficient_skin: 'Not enough facial skin is visible to analyse. Please pull hair back and face the camera directly.',
  },
  errors: {
    unauthenticated: 'Please sign in to your Dr. Maher Mahmoud Clinics account to run a skin scan.',
    invalid_request: 'Please choose a photo to scan.',
    unsupported_type: 'This file type is not supported. Please use a JPG, PNG or WebP photo.',
    file_too_large: 'This photo is too large. Please use a photo under the size limit.',
    image_unreadable: 'We could not read this image. Please try another photo.',
    image_quality: 'Please retake the photo in brighter, even lighting with your face looking directly at the camera.',
    rate_limited: 'You have run several scans in a short time. Please wait a few minutes and try again.',
    busy: 'The scanner is busy right now. Please try again in a moment.',
    timeout: 'The analysis took too long. Please try again, ideally with a smaller photo.',
    analysis_failed: 'Something went wrong while analysing the photo. Please try again.',
  },
  notes: {
    side_light: 'One side of your face was more brightly lit than the other.',
    covered: 'Some areas were covered (for example by hair or a beard) and were not analysed.',
    resolution: 'Photo resolution limited the measurement of fine detail such as texture.',
    expression: 'Your expression created skin folds that can affect some results; a relaxed, neutral expression gives the most reliable scan.',
    colour_light: 'The light in this photo was strongly coloured, which makes shine harder to judge.',
    compressed: 'The photo was strongly compressed, which can hide or imitate very small details.',
  },
  views: {
    three: 'Measured from three photos (the front and both sides of your face), so each cheek was seen face-on and spots were checked in more than one photo.',
    two: 'Measured from two photos: the front and one side of your face.',
    sideNotUsed:
      'A side photo could not be used (for example it was blurry or the head was not turned far enough), so that side was measured from the front photo.',
    limitationMulti: 'Scores describe what is visible in these photos and are not a medical assessment.',
  },
  spots: {
    none: 'No distinct spots stood out from the surrounding skin.',
    summary: (n, tone, where) =>
      `${n} distinct ${n === 1 ? 'spot was' : 'spots were'} found${tone}${where ? `, mostly on the ${where}` : ''}.`,
    limitations: [
      'Spots are found from colour and contrast. They are not specific to acne and can include freckles, moles or marks.',
      'Calling a spot "red-toned" or "brown-toned" describes how it looks, not what it is. Only a dermatologist can tell what a spot is.',
      'Counts are approximate and depend on the lighting, the camera and the distance.',
    ],
    severityScale:
      'Experimental: the number of red-toned spots per half face, placed on the count bands of the Hayashi acne grading criteria (≤5, 6–20, 21–50, >50). Not a diagnosis.',
    failed: 'Spot detection could not be completed for this photo.',
    disabled: 'Spot detection is switched off.',
  },
  age: {
    summary: (min, max, pct) =>
      max === null
        ? `Your skin looks like that of someone aged ${min} or over in this photo (model probability ${pct}%).`
        : `Your skin looks like that of someone aged ${min}–${max} in this photo (model probability ${pct}%).`,
    limitations: [
      'This is the age a face model associates with how the face looks in this photo, not a measure of skin health.',
      'Lighting, make-up, expression and camera processing all change the estimate.',
    ],
    failed: 'The apparent-age estimate could not be completed for this photo.',
    disabled: 'The apparent-age estimate is switched off.',
    notConfigured: 'The apparent-age model is not installed on this server.',
    tooSmall: 'The face was too small in the photo for an apparent-age estimate.',
  },
  analysisLimitations: [
    'Scores describe what is visible in this one photo and are not a medical assessment.',
    'Scores are not clinically validated; the calibration is provisional.',
  ],
};

const ar: V5Text = {
  regions: {
    forehead: 'الجبهة',
    nose: 'الأنف',
    cheeks: 'الخدين',
    chin: 'الذقن',
    underEyes: 'منطقة تحت العينين',
    jawline: 'خط الفك',
  },
  // Arabic "and" attaches to the next word: "الجبهة والأنف والخدين".
  joinList: (n) => n.join(' و'),
  explain: {
    pigmentation: {
      minimal: () => 'بدا الصبغ البني موزّعًا بشكل متجانس، مع قليل من البقع أو المساحات الأغمق.',
      mild: (w) => `ظهرت بعض البقع أو المساحات الصغيرة التي تحتوي على صبغ بني أكثر من البشرة المحيطة بها، خاصةً على ${w}.`,
      moderate: (w) => `ظهرت عدة بقع أو مساحات أغمق فيها صبغ بني زائد، وأوضحها على ${w}.`,
      pronounced: (w) => `برزت بقع أو مساحات أغمق فيها صبغ بني زائد بوضوح، خاصةً على ${w}.`,
    },
    redness: {
      minimal: () => 'لم يبرز احمرار يُذكر مقارنةً بأقل مناطق بشرتك احمرارًا.',
      mild: (w) => `بدت بعض المناطق أكثر احمرارًا قليلًا من بقية بشرتك، خاصةً على ${w}.`,
      moderate: (w) => `ظهر احمرار مقارنةً ببقية بشرتك، وأوضحه على ${w}.`,
      pronounced: (w) => `برز احمرار واضح مقارنةً ببقية بشرتك، خاصةً على ${w}.`,
    },
    texture: {
      minimal: () => 'بدا سطح البشرة ناعمًا في هذه الصورة.',
      mild: (w) => `ظهر عدم استواء دقيق في سطح البشرة، خاصةً على ${w}.`,
      moderate: (w) => `ظهر عدم استواء في سطح البشرة (نتوءات أو خطوط دقيقة أو مسام تبدو واسعة)، وأوضحه على ${w}.`,
      pronounced: (w) => `ظهر عدم استواء سطح البشرة بوضوح على ${w}.`,
    },
    blemishes: {
      minimal: () => 'لم تبرز بقع واضحة عن البشرة المحيطة.',
      mild: (w, t) => `ظهرت بضع بقع واضحة${t}، خاصةً على ${w}.`,
      moderate: (w, t) => `ظهرت عدة بقع واضحة${t}، وأوضحها على ${w}.`,
      pronounced: (w, t) => `ظهرت بقع واضحة كثيرة${t}، خاصةً على ${w}.`,
    },
    shine: {
      minimal: () => 'ظهر قليل من لمعان سطح البشرة في هذه الإضاءة.',
      mild: (w) => `ظهر لمعان خفيف، خاصةً على ${w}.`,
      moderate: (w) => `ظهر لمعان ملحوظ، معظمه على ${w}.`,
      pronounced: (w) => `ظهر لمعان قوي، خاصةً على ${w}.`,
    },
    underEye: {
      minimal: () => 'بدت البشرة تحت عينيك بنفس فتح بشرة الخد التي تحتها تقريبًا.',
      mild: (_, k) => `بدت البشرة تحت عينيك أغمق قليلًا من بشرة الخد التي تحتها${k}.`,
      moderate: (_, k) => `بدت البشرة تحت عينيك أغمق بشكل واضح من بشرة الخد التي تحتها${k}.`,
      pronounced: (_, k) => `بدت البشرة تحت عينيك أغمق بوضوح من بشرة الخد التي تحتها${k}.`,
    },
  },
  spotTones: { red: '، معظمها مائل إلى الاحمرار', dark: '، معظمها بني اللون', mixed: '' },
  underEyeKind: {
    pigment: '، ويرجع ذلك في الغالب إلى صبغ بني زائد',
    vascular: '، ويرجع ذلك في الغالب إلى لون أعمق مائل إلى الأزرق والأحمر',
    shadow: '، ويرجع ذلك في الغالب إلى الظل (الإضاءة وشكل المنطقة)',
    mixed: '',
  },
  shineCaveat: ' يعتمد اللمعان بدرجة كبيرة على الإضاءة وقت التقاط الصورة.',
  withheld: {
    resolution: 'لم تكن تفاصيل الصورة كافية لقياس ذلك بدقة. قد تسمح صورة أقرب وأوضح بقياسه.',
    coverage: 'لم يظهر قدر كافٍ من البشرة الواضحة في المناطق المعنية لقياس ذلك بدقة.',
    expression:
      'تعبير وجهك أحدث ثنيات في الجلد في هذه المنطقة، وقد تبدو كبشرة أغمق أو ذات ملمس. نحتاج إلى صورة بتعبير وجه هادئ ومحايد لقياس ذلك.',
    conditions: 'لم تسمح ظروف التصوير بقياس موثوق. قد تساعد إضاءة أقوى ومتساوية وصورة واضحة.',
    eyes: 'بدت عيناك مغمضتين أو مضيّقتين، ما يُخفي البشرة تحت العينين. نحتاج إلى صورة بعينين مفتوحتين ومسترخيتين.',
  },
  quality: {
    no_face: 'لم نتمكن من العثور على وجه في هذه الصورة. يُرجى التقاط صورة وأنت تنظر مباشرةً إلى الكاميرا.',
    multiple_faces: 'يظهر أكثر من وجه في الصورة. يُرجى التقاط صورة يظهر فيها وجهك فقط.',
    face_too_small: 'وجهك صغير جدًا في الصورة. يُرجى الاقتراب حتى يملأ وجهك الإطار البيضاوي.',
    face_cropped: 'جزء من وجهك خارج الصورة. يُرجى وضع وجهك بالكامل في منتصف الإطار.',
    face_angle: 'يُرجى النظر مباشرةً إلى الكاميرا مع إبقاء رأسك مستقيمًا دون التفات أو ميل.',
    blurry: 'الصورة غير واضحة. يُرجى تثبيت الكاميرا والتأكد من تركيزها على وجهك.',
    too_dark: 'الصورة مظلمة جدًا. يُرجى إعادة التصوير في إضاءة أقوى ومتساوية مع مواجهة نافذة أو مصدر ضوء.',
    too_bright: 'الصورة ساطعة أكثر من اللازم. يُرجى تجنّب الفلاش المباشر أو الضوء القوي وإعادة التصوير في إضاءة ناعمة ومتساوية.',
    uneven_lighting: 'أحد جانبي وجهك أغمق بكثير من الآخر. يُرجى مواجهة الضوء حتى يقع بالتساوي على وجهك.',
    filter_detected:
      'تبدو الصورة معدّلة أو عليها فلتر (مثل التنعيم أو زيادة الحدّة أو تأثيرات HDR). يُرجى إعادة التصوير مع إيقاف الفلاتر والتأثيرات.',
    not_color: 'يُرجى استخدام صورة ملوّنة دون فلاتر أبيض وأسود أو فلاتر ألوان.',
    sunglasses: 'يُرجى خلع النظارة الشمسية وإعادة التقاط الصورة.',
    glasses: 'يُرجى خلع النظارة حتى تظهر البشرة حول العينين، ثم إعادة التقاط الصورة.',
    face_obstructed: 'جزء من وجهك مغطّى. يُرجى إبعاد الشعر أو اليدين أو أي غطاء عن وجهك.',
    insufficient_skin: 'لا يظهر قدر كافٍ من بشرة الوجه للتحليل. يُرجى إرجاع الشعر للخلف والنظر مباشرةً إلى الكاميرا.',
  },
  errors: {
    unauthenticated: 'يُرجى تسجيل الدخول إلى حسابك في عيادات د. ماهر محمود لإجراء فحص البشرة.',
    invalid_request: 'يُرجى اختيار صورة للفحص.',
    unsupported_type: 'نوع الملف غير مدعوم. يُرجى استخدام صورة بصيغة JPG أو PNG أو WebP.',
    file_too_large: 'حجم الصورة كبير جدًا. يُرجى استخدام صورة أصغر من الحد المسموح.',
    image_unreadable: 'لم نتمكن من قراءة هذه الصورة. يُرجى تجربة صورة أخرى.',
    image_quality: 'يُرجى إعادة التقاط الصورة في إضاءة أقوى ومتساوية مع النظر مباشرةً إلى الكاميرا.',
    rate_limited: 'لقد أجريت عدة فحوصات في وقت قصير. يُرجى الانتظار بضع دقائق ثم المحاولة مرة أخرى.',
    busy: 'الفحص مشغول الآن. يُرجى المحاولة مرة أخرى بعد قليل.',
    timeout: 'استغرق التحليل وقتًا أطول من اللازم. يُرجى المحاولة مرة أخرى، ويُفضَّل بصورة أصغر.',
    analysis_failed: 'حدث خطأ أثناء تحليل الصورة. يُرجى المحاولة مرة أخرى.',
  },
  notes: {
    side_light: 'كان أحد جانبي وجهك مُضاءً أكثر من الآخر.',
    covered: 'كانت بعض المناطق مغطّاة (بالشعر أو اللحية مثلًا) ولم يتم تحليلها.',
    resolution: 'حدّت دقة الصورة من قياس التفاصيل الدقيقة مثل ملمس البشرة.',
    expression: 'أحدث تعبير وجهك ثنيات في الجلد قد تؤثر على بعض النتائج؛ تعبير الوجه الهادئ والمحايد يعطي أدق فحص.',
    colour_light: 'كانت الإضاءة في هذه الصورة ملوّنة بوضوح، ما يصعّب تقدير اللمعان.',
    compressed: 'الصورة مضغوطة بشدة، وقد يُخفي ذلك التفاصيل الصغيرة جدًا أو يحاكيها.',
  },
  views: {
    three: 'تم القياس من ثلاث صور (الوجه من الأمام ومن الجانبين)، فظهر كل خد بوضوح أمام الكاميرا، وتم التحقق من البقع في أكثر من صورة.',
    two: 'تم القياس من صورتين: الوجه من الأمام ومن أحد الجانبين.',
    sideNotUsed:
      'تعذّر استخدام إحدى صور الجانب (لأنها غير واضحة أو لأن الرأس لم يُدَر بما يكفي مثلًا)، فتم قياس هذا الجانب من الصورة الأمامية.',
    limitationMulti: 'تصف النتائج ما يظهر في هذه الصور فقط، وليست تقييمًا طبيًا.',
  },
  spots: {
    none: 'لم تبرز بقع واضحة عن البشرة المحيطة.',
    summary: (n, tone, where) =>
      `${n === 1 ? 'وُجدت بقعة واحدة واضحة' : n === 2 ? 'وُجدت بقعتان واضحتان' : `وُجدت ${n} بقع واضحة`}${tone}${where ? `، معظمها على ${where}` : ''}.`,
    limitations: [
      'تُكتشف البقع من اللون والتباين. وهي ليست خاصة بحب الشباب، وقد تشمل النمش أو الشامات أو علامات أخرى.',
      'وصف البقعة بأنها "مائلة إلى الاحمرار" أو "بنية اللون" وصف لمظهرها فقط ولا يحدد طبيعتها. طبيب الجلدية وحده يمكنه تحديد نوع البقعة.',
      'الأعداد تقريبية وتعتمد على الإضاءة والكاميرا والمسافة.',
    ],
    severityScale:
      'تجريبي: عدد البقع المائلة إلى الاحمرار في نصف الوجه، موزعًا على فئات العدّ في معايير هاياشي لتقدير حب الشباب (≤5، 6–20، 21–50، >50). ليس تشخيصًا.',
    failed: 'تعذّر إكمال اكتشاف البقع في هذه الصورة.',
    disabled: 'اكتشاف البقع متوقف.',
  },
  age: {
    summary: (min, max, pct) =>
      max === null
        ? `تبدو بشرتك في هذه الصورة كبشرة شخص عمره ${min} عامًا أو أكثر (احتمال النموذج ${pct}%).`
        : `تبدو بشرتك في هذه الصورة كبشرة شخص عمره بين ${min} و${max} عامًا (احتمال النموذج ${pct}%).`,
    limitations: [
      'هذا هو العمر الذي يربطه نموذج الوجه بمظهر الوجه في هذه الصورة، وليس مقياسًا لصحة البشرة.',
      'الإضاءة والمكياج وتعبير الوجه ومعالجة الكاميرا كلها تغيّر التقدير.',
    ],
    failed: 'تعذّر إكمال تقدير العمر الظاهري لهذه الصورة.',
    disabled: 'تقدير العمر الظاهري متوقف.',
    notConfigured: 'نموذج العمر الظاهري غير مثبّت على هذا الخادم.',
    tooSmall: 'كان الوجه صغيرًا جدًا في الصورة لتقدير العمر الظاهري.',
  },
  analysisLimitations: [
    'تصف النتائج ما يظهر في هذه الصورة فقط، وليست تقييمًا طبيًا.',
    'النتائج غير معتمدة سريريًا، والمعايرة مبدئية.',
  ],
};

export function v5Text(locale: Locale): V5Text {
  return locale === 'ar' ? ar : en;
}
