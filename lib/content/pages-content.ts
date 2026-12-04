import type { Locale } from '@/lib/i18n';

export interface PageBreadcrumb {
  name: string;
  path: string;
}

export interface ContentSection {
  title: string;
  lead?: string;
  paragraphs: string[];
  bulletPoints?: string[];
  callout?: {
    type: 'info' | 'tip' | 'clinical' | 'privacy';
    title: string;
    text: string;
  };
}

export interface ContentFaq {
  question: string;
  answer: string;
}

export interface EducationalPageData {
  slug: string;
  badge: string;
  title: string;
  subtitle: string;
  lastUpdated: string;
  reviewer: string;
  breadcrumbs: PageBreadcrumb[];
  sections: ContentSection[];
  faqs?: ContentFaq[];
  relatedTopics?: Array<{ title: string; path: string; description: string }>;
}

export const ABOUT_CONTENT: Record<Locale, EducationalPageData> = {
  en: {
    slug: '/about',
    badge: 'Clinic & Medical AI',
    title: 'About Dr. Maher Mahmoud Clinics & Vision AI',
    subtitle: 'Combining 15+ years of clinical dermatology excellence with ethical, privacy-first computer vision technology.',
    lastUpdated: 'October 2026',
    reviewer: 'Dr. Maher Mahmoud, Consultant Dermatologist',
    breadcrumbs: [
      { name: 'Home', path: '/' },
      { name: 'About', path: '/about' },
    ],
    sections: [
      {
        title: 'The Dr Maher Vision AI Initiative',
        paragraphs: [
          'In modern digital dermatology, commercial applications often rely on synthetic filters or black-box neural networks that hallucinate exaggerated skin flaws to sell cosmetics. Dr Maher Mahmoud initiated this project with a radically different mandate: uncompromising scientific honesty, local data privacy, and mathematical transparency.',
          'Dr Maher Vision AI v5.0 uses established computer-vision and colour-measurement methods. It describes visible skin characteristics instead of diagnosing conditions, measures them on defined areas of the face, and checks image quality before calculating any score.',
        ],
        callout: {
          type: 'privacy',
          title: 'The Zero-Storage Privacy Pledge',
          text: 'Your facial photos are never saved to disk, never stored in databases, and never transmitted to third-party cloud vision APIs. Every photo is decoded in volatile server RAM, measured locally using on-premise ONNX Runtime, and instantly discarded.',
        },
      },
      {
        title: 'Ethical & Non-Diagnostic Principles',
        paragraphs: [
          'SkinScan is designed as an educational and informational tool, not a medical diagnostic device. It does not diagnose cutaneous diseases, skin cancers, melasma, or systemic disorders.',
          'When image conditions are sub-optimal — such as inadequate lighting, heavy motion blur, or insufficient camera resolution — the engine refuses to guess. Instead, it provides actionable guidance on how to take a proper clinical-grade photograph.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Who developed Dr Maher Vision AI?',
        answer: 'The system was conceptualized and medically guided by Dr. Maher Mahmoud, Consultant Dermatologist, and engineered by a dedicated computer vision and machine learning engineering team.',
      },
      {
        question: 'Does SkinScan replace a consultation with Dr. Maher?',
        answer: 'No. SkinScan is an educational tool that highlights visible surface characteristics. For an accurate medical diagnosis, personalized treatment plan, or prescription therapies, an in-person clinical consultation is essential.',
      },
      {
        question: 'How do you ensure fairness across diverse skin tones?',
        answer: 'Dr Maher Vision AI v5.0 is designed not to favour any skin tone: colour is measured against each person\'s own skin, exposure is normalised with the whites of the eyes, and no threshold depends on how light or dark the skin is. Fairness across every skin tone has not been fully demonstrated yet (the test photos so far range from very light to tan skin), and the scores are not clinically validated.',
      },
    ],
  },
  ar: {
    slug: '/about',
    badge: 'العيادة والذكاء الاصطناعي الطبي',
    title: 'عن عيادات د. ماهر محمود وتقنية الذكاء الاصطناعي',
    subtitle: 'نجمع بين أكثر من 15 عامًا من الخبرة الإكلينيكية في طب الجلدية وتكنولوجيا الرؤية الحاسوبية الأخلاقية المرتكزة على الخصوصية.',
    lastUpdated: 'أكتوبر 2026',
    reviewer: 'د. ماهر محمود، استشاري الأمراض الجلدية',
    breadcrumbs: [
      { name: 'الرئيسية', path: '/' },
      { name: 'عن العيادة', path: '/about' },
    ],
    sections: [
      {
        title: 'مبادرة Dr Maher Vision AI',
        paragraphs: [
          'في عالم تطبيقات العناية بالبشرة الحديثة، تعتمد الكثير من البرامج التجارية على فلاتر تجميلية أو شبكات عصبية غامضة تبالغ في إظهار عيوب البشرة لترويج المستحضرات. وجّه الدكتور ماهر محمود بتطوير هذا النظام وفق معايير مغايرة تمامًا: الأمانة العلمية المطلقة، حماية الخصوصية التامة، والشفافية الحسابية.',
          'يعتمد محرك Dr Maher Vision AI v5.0 على أساليب معروفة في الرؤية الحاسوبية وقياس الألوان، ويصف الخصائص الظاهرة للبشرة دون تشخيص أي حالة، ويقيسها على مناطق محددة من الوجه بعد التحقق من جودة الصورة.',
        ],
        callout: {
          type: 'privacy',
          title: 'تعهد الخصوصية: صفر تخزين للصور',
          text: 'صور وجهك لا تُحفظ أبدًا على أي وسائط تخزين، ولا تُخزن في قواعد بيانات، ولا تُرسل لأي واجهات سحابية خارجية. تُعالج الصورة بالكامل في الذاكرة المؤقتة لخوادمنا وتُمسح فور الانتهاء من استخراج المقاييس.',
        },
      },
      {
        title: 'مبادئ الشفافية والمسؤولية الطبية',
        paragraphs: [
          'صُمم SkinScan كأداة استرشادية وتثقيفية، وليس كبديل عن الفحص الطبي المتخصص. النظام لا يشخص الأمراض الجلدية السريرية مثل الأكزيما، أو أورام الجلد، أو الأمراض المناعية.',
          'عندما تكون ظروف الصورة غير مثالية — كالإضاءة الضعيفة أو الاهتزاز أو نقص الدقة — يمتنع المحرك عن التخمين العشوائي، ويرشدك بلطف إلى كيفية التقاط صورة فوتوغرافية متوافقة مع متطلبات التحليل.',
        ],
      },
    ],
    faqs: [
      {
        question: 'من قام بتطوير نظام Dr Maher Vision AI؟',
        answer: 'تم ابتكار النظام وتحديده طبيًا بإشراف الدكتور ماهر محمود، استشاري الأمراض الجلدية، بالتعاون مع فريق هندسي متخصص في الرؤية الحاسوبية والذكاء الاصطناعي.',
      },
      {
        question: 'هل يغني الفحص عن زيارة عيادة د. ماهر محمود؟',
        answer: 'كلا. الفحص أداة توجيهية ترصد الخصائص السطحية للوجه. للتشخيص الطبي الدقيق ووصف العلاجات الدوائية أو الإجراءات الإكلينيكية، ينبغي استشارة الطبيب شخصيًا.',
      },
      {
        question: 'كيف يضمن النظام العدالة وملاءمة درجات البشرة المختلفة؟',
        answer: 'صُمم محرك Dr Maher Vision AI v5.0 بحيث لا ينحاز لأي لون بشرة: يُقاس اللون مقارنة ببشرة الشخص نفسه، وتُضبط الإضاءة باستخدام بياض العين، ولا تعتمد أي عتبة على درجة لون البشرة. لكن عدالته على كل درجات البشرة لم تثبت بالكامل بعد (صور الاختبار حتى الآن من البشرة شديدة الفتاحة إلى القمحية)، والنتائج غير معتمدة سريريًا.',
      },
    ],
  },
};

export const HOW_IT_WORKS_CONTENT: Record<Locale, EducationalPageData> = {
  en: {
    slug: '/how-it-works',
    badge: 'Computer Vision Architecture',
    title: 'How It Works — Inside Dr Maher Vision AI v5.0',
    subtitle: 'A step-by-step account of how Dr Maher Vision AI v5.0 measures a facial photo, and when it withholds a result instead of guessing.',
    lastUpdated: 'December 2026',
    reviewer: 'Dr. Maher Mahmoud Clinics Engineering Team',
    breadcrumbs: [
      { name: 'Home', path: '/' },
      { name: 'How It Works', path: '/how-it-works' },
    ],
    sections: [
      {
        title: 'Step 1: Receiving the Photo — In Memory Only',
        paragraphs: [
          'The photo is decoded in the server’s memory, turned upright from its camera orientation and limited in size. It is never written to disk, stored in a database or sent to another service, and it is discarded as soon as the analysis ends.',
        ],
      },
      {
        title: 'Step 2: Finding the Face and 478 Landmarks',
        paragraphs: [
          'MediaPipe BlazeFace finds the face; if there is no face or more than one, the scan stops and asks for a new photo. MediaPipe Face Mesh V2 then places 478 landmarks, including the irises, eyelids, brows, nose and lips. From them the engine reads the head pose, the smile and how open the eyes are.',
          'The face is levelled on the eye line and scaled to a standard size. Because the distance between the irises is about 63 mm in adults, every later measurement is made in millimetres.',
        ],
      },
      {
        title: 'Step 3: Where Skin Is Measured',
        paragraphs: [
          'Regions are drawn from the landmarks: forehead, nose, left and right cheeks, chin, left and right jaw, and the two under-eye bands (from just below the lower lid to about a quarter of the eye distance below it). The cheeks start below the under-eye band and stop at the mouth corners, clear of the nasolabial fold. Eyes, brows, lips and nostrils are never measured, and regions never overlap.',
          'MediaPipe’s Selfie Multiclass segmentation model only removes pixels it identifies as hair, clothing, glasses or background. It never decides on its own what counts as skin, because such models are less accurate on the darkest skin tones.',
        ],
      },
      {
        title: 'Step 4: Separating Pigment, Blood and Shadow',
        paragraphs: [
          'The photo is white-balanced from the whites of the eyes, so the colour of the light does not change the results. Light reflected by the skin’s surface (shine), which adds the same amount to every colour, is estimated and removed. Every remaining skin pixel is converted to optical density and separated into three maps — melanin, hemoglobin and shading — following the skin-colour model of Tsumura et al. Shading carries light and relief; the two colour maps carry pigment and blood colour.',
        ],
      },
      {
        title: 'Step 5: Checking the Photo Before Scoring',
        paragraphs: [
          'Before any score is calculated, the engine checks that the photo can support one. It asks for a retake when the face is too small or cut off, the head is turned or tilted, glasses or sunglasses cover the eye area, the photo is too dark, too bright, black-and-white or blurry, the light is strongly one-sided, a beauty filter or heavy editing is detected, or too much skin is covered.',
        ],
      },
      {
        title: 'Step 6: Six Measurements, Each with Its Own Confidence',
        paragraphs: [
          'Pigmentation and redness are the melanin and hemoglobin that stand out from the person’s own surrounding skin. Texture is fine relief (about 0.15–0.9 mm) on the shading map, with the camera’s noise subtracted. Blemishes are small round marks (about 2–5.6 mm) on the two colour maps. Shine is the share of skin with visible surface reflection, and under-eye darkness compares the under-eye band with the upper cheek on each side.',
          'Each result gets its own confidence from the photo’s resolution, sharpness, noise, lighting, head pose, expression and how much skin could be measured. A result below 40% confidence is withheld, with the reason, instead of guessed. The report, in English or Arabic, shows where on the face each characteristic was seen.',
        ],
        callout: {
          type: 'clinical',
          title: 'Not a Diagnosis',
          text: 'Scores describe how visible a characteristic is in this photo. They are calibrated on test photos, not clinically validated, and they do not diagnose any condition.',
        },
      },
    ],
    faqs: [
      {
        question: 'Why doesn’t Dr Maher Vision AI use generative AI (LLMs/Diffusion) to guess skin conditions?',
        answer: 'Generative models can invent plausible-looking details that are not in the photo. For a medical clinic that is not acceptable, so the engine relies only on measurements that can be explained and repeated.',
      },
      {
        question: 'Which AI models does it use?',
        answer: 'Three open models from Google’s MediaPipe — BlazeFace for face detection, Face Mesh V2 for the 478 landmarks and Selfie Multiclass for segmentation — plus, for the optional apparent-age estimate, a Vision Transformer trained on FairFace. All are licensed for commercial use and run on the clinic’s own server with ONNX Runtime.',
      },
      {
        question: 'How long does an analysis take?',
        answer: 'Usually about 5 seconds on a standard server CPU, and no more than about 10. Nothing is kept afterwards.',
      },
    ],
  },
  ar: {
    slug: '/how-it-works',
    badge: 'معمارية الرؤية الحاسوبية',
    title: 'كيف يعمل الفحص — داخل Dr Maher Vision AI v5.0',
    subtitle: 'شرح خطوة بخطوة لكيفية قياس Dr Maher Vision AI v5.0 لصورة الوجه، ومتى يمتنع عن إعطاء نتيجة بدلًا من التخمين.',
    lastUpdated: 'ديسمبر 2026',
    reviewer: 'الفريق الهندسي لعيادات د. ماهر محمود',
    breadcrumbs: [
      { name: 'الرئيسية', path: '/' },
      { name: 'كيف يعمل', path: '/how-it-works' },
    ],
    sections: [
      {
        title: 'الخطوة 1: استقبال الصورة — في الذاكرة فقط',
        paragraphs: [
          'تُفك الصورة في ذاكرة الخادم، وتُعدل وضعيتها بحسب اتجاه الكاميرا، ويُحدد حجمها. لا تُكتب الصورة على القرص ولا تُخزن في قاعدة بيانات ولا تُرسل إلى أي خدمة أخرى، وتُحذف فور انتهاء التحليل.',
        ],
      },
      {
        title: 'الخطوة 2: تحديد الوجه و478 نقطة تشريحية',
        paragraphs: [
          'يرصد نموذج MediaPipe BlazeFace الوجه؛ وإذا لم يوجد وجه أو وُجد أكثر من وجه، يتوقف الفحص ويطلب صورة جديدة. ثم يضع نموذج MediaPipe Face Mesh V2 عدد 478 نقطة تشريحية تشمل القزحيتين والجفون والحواجب والأنف والشفاه، ومنها يقرأ المحرك وضعية الرأس والابتسامة ومدى انفتاح العينين.',
          'يُعدَّل الوجه ليستوي على خط العينين ويُوحَّد حجمه. ولأن المسافة بين القزحيتين نحو 63 مم لدى البالغين، تُجرى كل القياسات التالية بالمليمتر.',
        ],
      },
      {
        title: 'الخطوة 3: أين يُقاس الجلد',
        paragraphs: [
          'تُرسم المناطق من النقاط التشريحية: الجبهة، والأنف، والوجنتان اليمنى واليسرى، والذقن، والفك الأيمن والأيسر، وشريطا ما تحت العينين (من أسفل الجفن السفلي مباشرة إلى نحو ربع المسافة بين العينين أسفله). تبدأ الوجنتان أسفل شريط ما تحت العين وتتوقفان عند زاويتي الفم بعيدًا عن الطية الأنفية الشفوية. لا تُقاس العينان والحاجبان والشفتان وفتحتا الأنف أبدًا، ولا تتداخل المناطق مطلقًا.',
          'يقتصر دور نموذج MediaPipe Selfie Multiclass على استبعاد البكسلات التي يحددها شعرًا أو ملابس أو نظارات أو خلفية، ولا يقرر وحده ما يُعد جلدًا، لأن هذه النماذج أقل دقة مع البشرة الأغمق.',
        ],
      },
      {
        title: 'الخطوة 4: فصل الصبغة عن الدم والظل',
        paragraphs: [
          'تُضبط ألوان الصورة اعتمادًا على بياض العينين، فلا يغيّر لون الإضاءة النتائج. ويُقدَّر الضوء المنعكس عن سطح الجلد (اللمعان) — الذي يضيف القدر نفسه إلى كل الألوان — ويُزال. ثم يُحوَّل كل بكسل متبقٍ من الجلد إلى كثافة ضوئية ويُفصل إلى ثلاث خرائط — الميلانين والهيموغلوبين والتظليل — وفق نموذج لون الجلد لـ Tsumura وزملائه. يحمل التظليل الضوء والتضاريس، وتحمل خريطتا اللون الصبغة ولون الدم.',
        ],
      },
      {
        title: 'الخطوة 5: فحص الصورة قبل حساب النتائج',
        paragraphs: [
          'قبل حساب أي نتيجة، يتحقق المحرك من أن الصورة تسمح بذلك. ويطلب إعادة التصوير إذا كان الوجه صغيرًا جدًا أو مقصوصًا، أو الرأس ملتفتًا أو مائلًا، أو غطت النظارات الطبية أو الشمسية منطقة العينين، أو كانت الصورة شديدة الظلام أو السطوع أو بالأبيض والأسود أو ضبابية، أو كانت الإضاءة جانبية بقوة، أو رُصد فلتر تجميل أو تعديل كثيف، أو كان جزء كبير من الجلد مغطى.',
        ],
      },
      {
        title: 'الخطوة 6: ستة قياسات، لكل منها ثقته الخاصة',
        paragraphs: [
          'التصبغ والاحمرار هما الميلانين والهيموغلوبين البارزان مقارنة ببشرة الشخص المحيطة نفسها. والملمس هو التضاريس الدقيقة (نحو 0.15–0.9 مم) في خريطة التظليل بعد طرح ضوضاء الكاميرا. والبقع علامات صغيرة مستديرة (نحو 2–5.6 مم) في خريطتي اللون. واللمعان هو نسبة الجلد ذات الانعكاس السطحي الظاهر، أما الهالات فتقارن شريط ما تحت العين بأعلى الوجنة في كل جانب.',
          'لكل نتيجة ثقتها الخاصة بحسب دقة الصورة ووضوحها وضوضائها وإضاءتها ووضعية الرأس وتعبير الوجه ومقدار الجلد الذي أمكن قياسه. وتُحجب أي نتيجة تقل ثقتها عن 40% مع ذكر السبب بدلًا من التخمين. ويعرض التقرير، بالعربية أو الإنجليزية، أين ظهرت كل خاصية على الوجه.',
        ],
        callout: {
          type: 'clinical',
          title: 'ليس تشخيصًا',
          text: 'تصف النتائج مدى ظهور الخاصية في هذه الصورة. وهي معايرة على صور اختبار وليست مُثبتة سريريًا، ولا تشخّص أي حالة.',
        },
      },
    ],
    faqs: [
      {
        question: 'لماذا لا يستخدم النظام نماذج توليدية (Generative AI) لتخمين مشاكل البشرة؟',
        answer: 'قد تختلق النماذج التوليدية تفاصيل تبدو مقنعة وهي غير موجودة في الصورة، وهذا غير مقبول في عيادة طبية؛ لذلك يعتمد المحرك فقط على قياسات يمكن تفسيرها وتكرارها.',
      },
      {
        question: 'ما نماذج الذكاء الاصطناعي المستخدمة؟',
        answer: 'ثلاثة نماذج مفتوحة من MediaPipe التابعة لـ Google — BlazeFace لتحديد الوجه، وFace Mesh V2 للنقاط التشريحية الـ 478، وSelfie Multiclass للتجزئة — إضافة إلى محول رؤية (Vision Transformer) مدرب على FairFace لتقدير العمر الظاهري الاختياري. جميعها مرخصة للاستخدام التجاري وتعمل على خادم العيادة نفسه عبر ONNX Runtime.',
      },
      {
        question: 'كم يستغرق التحليل؟',
        answer: 'نحو 5 ثوانٍ عادةً على معالج خادم عادي، ولا تزيد على 10 ثوانٍ تقريبًا، ولا يُحتفظ بشيء بعد ذلك.',
      },
    ],
  },
};

export const FEATURES_CONTENT: Record<Locale, EducationalPageData> = {
  en: {
    slug: '/features',
    badge: 'Anatomical Precision',
    title: '9 Facial Regions & 6 Skin Characteristics',
    subtitle: 'Different areas of the face behave differently. Dr Maher Vision AI v5.0 measures each characteristic once, then shows region by region where on the face it was seen.',
    lastUpdated: 'December 2026',
    reviewer: 'Dr. Maher Mahmoud, Consultant Dermatologist',
    breadcrumbs: [
      { name: 'Home', path: '/' },
      { name: 'Features', path: '/features' },
    ],
    sections: [
      {
        title: 'The Measured Facial Regions',
        paragraphs: [
          'Dr Maher Vision AI v5.0 draws its regions for each face from 478 landmarks, so they follow the shape of that face:',
        ],
        bulletPoints: [
          'Forehead: the skin above the brows; hair covering it is left out.',
          'Nose: the bridge and tip, not the nostrils.',
          'Left and right cheeks: below the under-eye band, stopping at the mouth corners and clear of the nasolabial fold.',
          'Chin, left jaw and right jaw: the lower face; a beard or stubble is detected and left out.',
          'Left and right under-eye bands: from just below the lower lid to about a quarter of the eye distance below it.',
        ],
      },
      {
        title: 'The 6 Analysed Skin Characteristics',
        paragraphs: [
          'Each characteristic is measured once, over the regions where it can be measured reliably:',
        ],
        bulletPoints: [
          '1. Spots & Blemishes: small red-toned or darker marks (about 2–5.6 mm) found on the blood-colour and pigment maps.',
          '2. Redness: blood colour (hemoglobin) that stands out from your own surrounding skin.',
          '3. Pigmentation: melanin that stands out from your own surrounding skin — sun spots, freckles, darker patches.',
          '4. Texture: fine relief of about 0.15–0.9 mm, with the camera’s noise subtracted.',
          '5. Shine: the share of skin showing visible surface reflection, weighted towards the T-zone.',
          '6. Under-Eye Darkness: the under-eye band compared with the upper cheek, and whether pigment, blood or shadow contributes most.',
        ],
        callout: {
          type: 'info',
          title: 'Unavailable Instead of Invented',
          text: 'If a region is covered by hair, too small in the photo, or the photo cannot support a result, it is reported as unavailable with the reason — never as a made-up score.',
        },
      },
    ],
    faqs: [
      {
        question: 'Why do the regions never overlap?',
        answer: 'Every measured pixel belongs to one region only, so nothing is counted twice and each region’s result can be reproduced.',
      },
      {
        question: 'Do the regions adapt to different face shapes?',
        answer: 'Yes. They are rebuilt for every face from its 478 landmarks, with distances measured in units of the eye distance, so they follow oval, round, square and heart-shaped faces alike.',
      },
    ],
  },
  ar: {
    slug: '/features',
    badge: 'دقة تشريحية متقدمة',
    title: '9 مناطق للوجه و6 خصائص للبشرة',
    subtitle: 'تختلف مناطق الوجه في خصائصها. يقيس محرك Dr Maher Vision AI v5.0 كل خاصية مرة واحدة، ثم يوضح منطقة بمنطقة أين ظهرت على الوجه.',
    lastUpdated: 'ديسمبر 2026',
    reviewer: 'د. ماهر محمود، استشاري الأمراض الجلدية',
    breadcrumbs: [
      { name: 'الرئيسية', path: '/' },
      { name: 'المميزات', path: '/features' },
    ],
    sections: [
      {
        title: 'مناطق الوجه المقاسة',
        paragraphs: [
          'يرسم محرك Dr Maher Vision AI v5.0 مناطقه لكل وجه من 478 نقطة تشريحية، فتتبع شكل ذلك الوجه:',
        ],
        bulletPoints: [
          'الجبهة: الجلد فوق الحاجبين، مع استبعاد ما يغطيه الشعر.',
          'الأنف: الجسر والطرف، دون فتحتي الأنف.',
          'الوجنتان اليمنى واليسرى: أسفل شريط ما تحت العين، وتتوقفان عند زاويتي الفم بعيدًا عن الطية الأنفية الشفوية.',
          'الذقن والفك الأيمن والأيسر: الجزء السفلي من الوجه؛ تُرصد اللحية أو الشعر النابت وتُستبعد.',
          'شريطا ما تحت العينين: من أسفل الجفن السفلي مباشرة إلى نحو ربع المسافة بين العينين أسفله.',
        ],
      },
      {
        title: 'خصائص البشرة الست التي يتم تحليلها',
        paragraphs: [
          'تُقاس كل خاصية مرة واحدة على المناطق التي يمكن قياسها فيها بموثوقية:',
        ],
        bulletPoints: [
          '1. البقع والشوائب: علامات صغيرة مائلة للاحمرار أو أغمق (نحو 2–5.6 مم) تُرصد في خريطتي لون الدم والصبغة.',
          '2. الاحمرار: لون الدم (الهيموغلوبين) البارز مقارنة ببشرتك المحيطة نفسها.',
          '3. التصبغ: الميلانين البارز مقارنة ببشرتك المحيطة نفسها — بقع الشمس والنمش والبقع الداكنة.',
          '4. الملمس: التضاريس الدقيقة بين 0.15 و0.9 مم تقريبًا بعد طرح ضوضاء الكاميرا.',
          '5. اللمعان: نسبة الجلد ذات الانعكاس السطحي الظاهر، مع وزن أكبر لمنطقة T.',
          '6. الهالات تحت العين: شريط ما تحت العين مقارنة بأعلى الوجنة، ومعرفة ما إذا كانت الصبغة أو الدم أو الظل هو المساهم الأكبر.',
        ],
        callout: {
          type: 'info',
          title: 'غير متاح بدلًا من نتيجة مختلقة',
          text: 'إذا كانت المنطقة مغطاة بالشعر أو صغيرة جدًا في الصورة، أو كانت الصورة لا تسمح بالقياس، تُعرض النتيجة على أنها غير متاحة مع ذكر السبب — ولا تُعرض درجة مختلقة أبدًا.',
        },
      },
    ],
    faqs: [
      {
        question: 'لماذا لا تتداخل المناطق أبدًا؟',
        answer: 'كل بكسل مقاس ينتمي إلى منطقة واحدة فقط، فلا يُحتسب شيء مرتين ويمكن تكرار نتيجة كل منطقة.',
      },
      {
        question: 'هل تتكيف المناطق مع اختلاف أشكال الوجوه؟',
        answer: 'نعم. يُعاد بناؤها لكل وجه من نقاطه التشريحية الـ 478، مع قياس المسافات بوحدة المسافة بين العينين، فتتبع الوجوه البيضاوية والدائرية والمربعة والقلبية على حد سواء.',
      },
    ],
  },
};

export const CONTACT_CONTENT: Record<Locale, EducationalPageData> = {
  en: {
    slug: '/contact',
    badge: 'Clinic Locations & Inquiries',
    title: 'Contact Dr. Maher Mahmoud Clinics',
    subtitle: 'Consult with our dermatology specialists in Cairo and Alexandria, or book an appointment online.',
    lastUpdated: 'October 2026',
    reviewer: 'Dr. Maher Mahmoud Clinics Administration',
    breadcrumbs: [
      { name: 'Home', path: '/' },
      { name: 'Contact', path: '/contact' },
    ],
    sections: [
      {
        title: 'Clinic Locations & Branches',
        paragraphs: [
          'Dr. Maher Mahmoud Clinics welcomes patients across multiple state-of-the-art facilities in Egypt equipped with the latest diagnostic and laser technologies.',
        ],
        bulletPoints: [
          'Cairo — Mohandessin Branch: Main clinical consultation center, laser suites, and dermatological surgery.',
          'Cairo — Nasr City Branch: Comprehensive dermatology, cosmetic injectables, and skin rejuvenation clinics.',
          'Alexandria Branch: Coastal medical center offering full dermatological consultations and aesthetic treatments.',
        ],
      },
      {
        title: 'Appointments & Digital Support',
        paragraphs: [
          'Appointments can be booked directly through our official booking portal or via WhatsApp. Our clinical coordination team is available Saturday through Thursday from 10:00 AM to 10:00 PM (Cairo Time).',
        ],
        callout: {
          type: 'clinical',
          title: 'Medical Inquiries',
          text: 'SkinScan results can be referenced during your in-person clinic consultation to help Dr. Maher and our dermatology team discuss your concerns.',
        },
      },
    ],
    faqs: [
      {
        question: 'Can I book an appointment directly through SkinScan?',
        answer: 'Yes! Click the "Book" button in the navigation bar to access Dr. Maher Mahmoud’s official appointment scheduling system.',
      },
      {
        question: 'Does the clinic offer virtual consultations?',
        answer: 'Yes, international patients and those residing outside Cairo/Alexandria can schedule remote video consultations through our coordination team.',
      },
    ],
  },
  ar: {
    slug: '/contact',
    badge: 'فروع العيادة والتواصل',
    title: 'اتصل بعيادات د. ماهر محمود',
    subtitle: 'استشر أطباء الجلدية في فروعنا بالقاهرة والإسكندرية، أو احجز موعد كشفك مباشرة عبر الإنترنت.',
    lastUpdated: 'أكتوبر 2026',
    reviewer: 'إدارة عيادات د. ماهر محمود',
    breadcrumbs: [
      { name: 'الرئيسية', path: '/' },
      { name: 'اتصل بنا', path: '/contact' },
    ],
    sections: [
      {
        title: 'فروع العيادات والمواقع',
        paragraphs: [
          'تستقبل عيادات د. ماهر محمود المراجعين في فروعها المجهزة بأحدث أجهزة الليزر والتشخيص الجلدي في جمهورية مصر العربية:',
        ],
        bulletPoints: [
          'فرع القاهرة — المهندسين: المركز الرئيسي للكشوفات الطبية، غرف الليزر المتطورة، وجراحات الجلد التجميلية.',
          'فرع القاهرة — مدينة نصر: عيادات متكاملة للأمراض الجلدية، حقن التجميل، وبرامج نضارة البشرة.',
          'فرع الإسكندرية: مركز طبي متكامل يقدم استشارات الجلدية المتقدمة وجلسات الليزر التخصصية.',
        ],
      },
      {
        title: 'حجز المواعيد والاستفسارات',
        paragraphs: [
          'يمكنك حجز موعد كشفك مباشرة عبر بوابة الحجز الإلكترونية أو بالتواصل المباشر مع خدمة العملاء عبر الواتساب. مواعيد العمل من السبت إلى الخميس من الساعة 10:00 صباحًا حتى 10:00 مساءً بتوقيت القاهرة.',
        ],
        callout: {
          type: 'clinical',
          title: 'الاستشارات الطبية',
          text: 'يمكنك عرض نتائج فحص SkinScan أثناء كشفك في العيادة لمناقشة الخصائص المرصودة مع الدكتور ماهر محمود وفريق الأطباء المتخصصين.',
        },
      },
    ],
    faqs: [
      {
        question: 'كيف يمكنني حجز موعد كشف في العيادة؟',
        answer: 'يمكنك الضغط على زر "احجز" في شريط التنقل العلوي للوصول المباشر إلى نظام حجز المواعيد لعيادات د. ماهر محمود.',
      },
      {
        question: 'هل تتوفر استشارات للمرضى خارج مصر؟',
        answer: 'نعم، يمكن للمرضى الدوليين والمقيمين خارج مصر تنسيق استشارات مرئية عن بُعد عبر فريق التنسيق الطبي بالعيادة.',
      },
    ],
  },
};

export const TOPICS_INDEX: Record<Locale, EducationalPageData> = {
  en: {
    slug: '/skin-analysis',
    badge: 'Educational Guide',
    title: 'Photographic Facial Skin Analysis Hub',
    subtitle: 'Evidence-based guides explaining how computer vision evaluates visible skin features, resolution constraints, and dermatological metrics.',
    lastUpdated: 'October 2026',
    reviewer: 'Dr. Maher Mahmoud, Consultant Dermatologist',
    breadcrumbs: [
      { name: 'Home', path: '/' },
      { name: 'Skin Analysis', path: '/skin-analysis' },
    ],
    sections: [
      {
        title: 'The Principles of Photographic Skin Analysis',
        paragraphs: [
          'Digital facial photography has revolutionized clinical dermatology and aesthetic consultations. However, capturing skin digitally introduces distinct optical and computational challenges that require disciplined scientific handling.',
          'A digital photograph captures light reflected from the skin surface (diffuse reflection and specular highlights). Unlike high-magnification clinical dermatoscopy, a smartphone photograph cannot visualize deep dermal architecture, histopathology, or cellular atypia. It excels, however, at quantifying macro-level surface characteristics: blemish frequency, localized erythema, pigment uniformity, and surface roughness.',
        ],
      },
      {
        title: 'Deep-Dive Topics',
        paragraphs: [
          'Explore our specialized clinical guides covering each visible skin metric evaluated by Dr Maher Vision AI v5.0:',
        ],
      },
    ],
    relatedTopics: [
      {
        title: 'Blemishes & Acne Marks',
        path: '/skin-analysis/acne',
        description: 'Multi-scale spot detection on blood-colour and pigment maps, with counts placed in Hayashi severity bands.',
      },
      {
        title: 'Pigmentation & Melanin Contrast',
        path: '/skin-analysis/pigmentation',
        description: 'Melanin separated from light and shadow to find sun spots, post-inflammatory marks and uneven tone.',
      },
      {
        title: 'Facial Redness & Erythema',
        path: '/skin-analysis/redness',
        description: 'Blood colour (hemoglobin) compared with your own skin: flushing, irritation and sensitive skin.',
      },
      {
        title: 'Skin Texture & Surface Roughness',
        path: '/skin-analysis/skin-texture',
        description: 'Fine-scale contrast analysis of visible facial microrelief and roughness (hydration cannot be measured from a photo).',
      },
      {
        title: 'Skin Shine & Sebum Reflection',
        path: '/skin-analysis/skin-shine',
        description: 'Distinguishing healthy radiant glow from excess specular T-zone oiliness.',
      },
      {
        title: 'Periorbital Under-Eye Darkness',
        path: '/skin-analysis/under-eye-darkness',
        description: 'Evaluating infraorbital darkness, vascular pooling, and orbital shadow contrast.',
      },
    ],
  },
  ar: {
    slug: '/skin-analysis',
    badge: 'دليل تثقيفي شامل',
    title: 'دليل تحليل بشرة الوجه الفوتوغرافي',
    subtitle: 'أدلة علمية مبسطة تشرح كيف تحلل الرؤية الحاسوبية ملامح البشرة، شروط دقة التصوير، والمقاييس الجلدية المعتمدة.',
    lastUpdated: 'أكتوبر 2026',
    reviewer: 'د. ماهر محمود، استشاري الأمراض الجلدية',
    breadcrumbs: [
      { name: 'الرئيسية', path: '/' },
      { name: 'تحليل البشرة', path: '/skin-analysis' },
    ],
    sections: [
      {
        title: 'مبادئ التحليل الفوتوغرافي للبشرة',
        paragraphs: [
          'أحدث التصوير الرقمي نقلة نوعية في استشارات الجلدية والطب التجميلي. ومع ذلك، فإن قياس خصائص الجلد رقميًا يرتبط بضوابط بصرية وحسابية تتطلب دقة علمية متناهية.',
          'تلتقط الصور الفوتوغرافية الضوء المنعكس من سطح الجلد (الانعكاس المشتت والانعكاس اللامع). وعلى عكس مجهر الجلد السريري (Dermatoscope)، لا تستطيع كاميرات الهواتف رؤية الخلايا العميقة للجلد، لكنها ممتازة في قياس الخصائص السطحية المظهرية: عدد البقع، الاحمرار السطحي، تجانس التصبغات، وخشونة الملمس.',
        ],
      },
      {
        title: 'الأدلة التخصصية المفصلة',
        paragraphs: [
          'تصفح أدلتنا التخصصية التي تشرح كل ميزة ومقياس يحلله محرك Dr Maher Vision AI v5.0:',
        ],
      },
    ],
    relatedTopics: [
      {
        title: 'البقع وآثار حب الشباب',
        path: '/skin-analysis/acne',
        description: 'رصد البقع متعدد المقاييس في خرائط لون الدم والصبغة، مع وضع العدد في فئات شدة هاياشي.',
      },
      {
        title: 'التصبغات وتوزيع الميلانين',
        path: '/skin-analysis/pigmentation',
        description: 'فصل الميلانين عن الضوء والظل لرصد البقع الشمسية وآثار ما بعد الالتهاب وتفاوت لون البشرة.',
      },
      {
        title: 'احمرار الوجه والحمامى',
        path: '/skin-analysis/redness',
        description: 'لون الدم (الهيموغلوبين) مقارنة ببشرتك نفسها: التورد والتهيج وحساسية البشرة.',
      },
      {
        title: 'ملمس البشرة والخشونة',
        path: '/skin-analysis/skin-texture',
        description: 'تحليل التباين الدقيق لتضاريس البشرة الظاهرة وخشونتها (لا يمكن قياس الترطيب من صورة).',
      },
      {
        title: 'لمعان البشرة وانعكاس الدهون',
        path: '/skin-analysis/skin-shine',
        description: 'التفرقة الدقيقة بين النضارة الصحية والدهنية المفرطة في منطقة الـ T-Zone.',
      },
      {
        title: 'الهالات السوداء ومحيط العينين',
        path: '/skin-analysis/under-eye-darkness',
        description: 'تقييم غمقان منطقة تحت العين، الظلال الوعائية، وتجويف مجرى الدموع.',
      },
    ],
  },
};

export const TOPIC_PAGES_CONTENT: Record<string, Record<Locale, EducationalPageData>> = {
  acne: {
    en: {
      slug: '/skin-analysis/acne',
      badge: 'Skin Topic Guide',
      title: 'Blemish & Acne Mark Analysis Guide',
      subtitle: 'How computer vision finds visible red-toned and darker spots, and how spot counts relate to the Hayashi severity bands.',
      lastUpdated: 'October 2026',
      reviewer: 'Dr. Maher Mahmoud, Consultant Dermatologist',
      breadcrumbs: [
        { name: 'Home', path: '/' },
        { name: 'Skin Analysis', path: '/skin-analysis' },
        { name: 'Blemishes & Acne', path: '/skin-analysis/acne' },
      ],
      sections: [
        {
          title: 'Visual Detection of Facial Spots',
          paragraphs: [
            'Facial blemishes show up in a photo as small, roughly round marks that are redder (more blood colour) or darker (more pigment) than the skin around them.',
            'Dr Maher Vision AI v5.0 first separates every skin pixel into melanin, hemoglobin and shading, then looks for small round marks on the hemoglobin map (red-toned) and the melanin map (darker) at four sizes, about 2 to 5.6 mm across, with multi-scale Difference-of-Gaussians filters (scale-space blob detection). A mark counts only when it stands out clearly from the camera noise and from the skin’s own fine texture. Working on the colour maps rather than on brightness keeps wrinkles and shadow folds from being counted as spots.',
          ],
        },
        {
          title: 'The Hayashi Severity Scale',
          paragraphs: [
            'In the dermatology literature (Hayashi et al.), acne severity is graded by counting inflammatory lesions on half of the face: mild 0–5, moderate 6–20, severe 21–50 and very severe more than 50. The engine counts red-toned spot candidates over the whole visible face and places the count in the same brackets as a rough guide, with limited confidence — it is not a clinical grade.',
          ],
          callout: {
            type: 'clinical',
            title: 'Diagnostic Distinction',
            text: 'Visual spot detection identifies visible candidate markings; it does not diagnose clinical acne vulgaris, rosacea papules, or folliculitis. Definitive diagnosis requires physical dermatological palpation.',
          },
        },
      ],
      faqs: [
        {
          question: 'Can the scan distinguish acne from freckles or moles?',
          answer: 'The engine separates red-toned marks (hemoglobin) from brown ones (melanin) by colour, but it cannot tell acne from freckles, moles or other lesions; that needs a dermatological examination.',
        },
      ],
    },
    ar: {
      slug: '/skin-analysis/acne',
      badge: 'دليل موضوعات البشرة',
      title: 'دليل تحليل البقع وآثار حب الشباب',
      subtitle: 'كيف ترصد الرؤية الحاسوبية البقع الظاهرة المائلة للاحمرار أو الأغمق، وعلاقة عددها بفئات شدة هاياشي.',
      lastUpdated: 'أكتوبر 2026',
      reviewer: 'د. ماهر محمود، استشاري الأمراض الجلدية',
      breadcrumbs: [
        { name: 'الرئيسية', path: '/' },
        { name: 'تحليل البشرة', path: '/skin-analysis' },
        { name: 'حب الشباب والبقع', path: '/skin-analysis/acne' },
      ],
      sections: [
        {
          title: 'الرصد البصري لبقع الوجه',
          paragraphs: [
            'تظهر بقع الوجه في الصورة كعلامات صغيرة مستديرة تقريبًا، أكثر احمرارًا (لون الدم) أو أغمق (صبغة) من الجلد المحيط بها.',
            'يفصل محرك Dr Maher Vision AI v5.0 أولًا كل بكسل من الجلد إلى ميلانين وهيموغلوبين وتظليل، ثم يبحث عن العلامات الصغيرة المستديرة في خريطة الهيموغلوبين (المائلة للاحمرار) وخريطة الميلانين (الأغمق) بأربعة أحجام من نحو 2 إلى 5.6 مم، باستخدام مرشحات الفرق بين غاوسيان متعددة المقاييس. ولا تُحتسب العلامة إلا إذا برزت بوضوح فوق ضوضاء الكاميرا وملمس الجلد الدقيق نفسه، والعمل على خرائط اللون بدلًا من السطوع يمنع احتساب التجاعيد وثنايا الظل كبقع.',
          ],
        },
        {
          title: 'مقياس هاياشي لشدة البقع',
          paragraphs: [
            'في مراجع طب الجلدية (هاياشي وزملاؤه)، تُصنف شدة حب الشباب بعدّ الحبوب الالتهابية على نصف الوجه: خفيف 0–5، متوسط 6–20، شديد 21–50، شديد جدًا أكثر من 50. يعدّ المحرك البقع المائلة للاحمرار على الوجه الظاهر كله ويضع العدد في الفئات نفسها كدليل تقريبي وبثقة محدودة، وليس تقييمًا سريريًا.',
          ],
          callout: {
            type: 'clinical',
            title: 'التفرقة التشخيصية',
            text: 'رصد البقع رقميًا يحدد العلامات الظاهرة فقط، ولا يعد تشخيصًا لحب الشباب الشائع أو الوردية. التشخيص الدقيق يتطلب فحص الطبيب الإكلينيكي.',
          },
        },
      ],
      faqs: [
        {
          question: 'هل يفرق الفحص بين آثار الحبوب والنمش والشامات؟',
          answer: 'يميز النظام لونيًا بين العلامات المائلة للاحمرار (الهيموغلوبين) والبنية (الميلانين)، لكنه لا يفرق بين حب الشباب والنمش والشامات وغيرها؛ فذلك يتطلب فحصًا جلديًا.',
        },
      ],
    },
  },
  pigmentation: {
    en: {
      slug: '/skin-analysis/pigmentation',
      badge: 'Skin Topic Guide',
      title: 'Facial Pigmentation & Melanin Guide',
      subtitle: 'Measuring melanin contrast, sun spots and uneven tone from a photo by separating pigment from light and shadow.',
      lastUpdated: 'October 2026',
      reviewer: 'Dr. Maher Mahmoud, Consultant Dermatologist',
      breadcrumbs: [
        { name: 'Home', path: '/' },
        { name: 'Skin Analysis', path: '/skin-analysis' },
        { name: 'Pigmentation', path: '/skin-analysis/pigmentation' },
      ],
      sections: [
        {
          title: 'Understanding Facial Hyperpigmentation',
          paragraphs: [
            'Melanin is the primary pigment responsible for human skin coloration, synthesized by melanocytes in the basal layer of the epidermis. Under ultraviolet (UV) radiation or hormonal stimuli, localized clusters of hyperactive melanocytes produce excess melanin, manifesting as solar lentigines (sun spots), post-inflammatory hyperpigmentation (PIH), or melasma.',
          ],
        },
        {
          title: 'Separating Pigment from Light and Shadow',
          paragraphs: [
            'Dr Maher Vision AI v5.0 white-balances the photo from the whites of the eyes, removes the light reflected by the skin’s surface and converts every skin pixel to optical density. Each pixel is then split into melanin, hemoglobin and shading, following the skin-colour model of Tsumura et al., in which shadows darken all colours equally while melanin absorbs blue light most. Pigmentation is the melanin that stands out from the same person’s skin within about 5 mm, beyond what camera noise and the face’s own natural variation explain; fold and wrinkle shadows are left out. Broad, faint patches larger than about 1 cm blend into that natural variation and may not be captured.',
          ],
        },
      ],
      faqs: [
        {
          question: 'Can the scan determine whether pigmentation is epidermal or dermal?',
          answer: 'No. Differentiating epidermal from deeper dermal pigmentation requires clinical Wood’s lamp examination or dermatoscopy.',
        },
      ],
    },
    ar: {
      slug: '/skin-analysis/pigmentation',
      badge: 'دليل موضوعات البشرة',
      title: 'دليل تصبغات الوجه وتوزيع الميلانين',
      subtitle: 'قياس تباين الميلانين والبقع الشمسية وعدم تجانس اللون من الصورة بفصل الصبغة عن الضوء والظل.',
      lastUpdated: 'أكتوبر 2026',
      reviewer: 'د. ماهر محمود، استشاري الأمراض الجلدية',
      breadcrumbs: [
        { name: 'الرئيسية', path: '/' },
        { name: 'تحليل البشرة', path: '/skin-analysis' },
        { name: 'التصبغات', path: '/skin-analysis/pigmentation' },
      ],
      sections: [
        {
          title: 'فهم تصبغات الوجه وفرط الميلانين',
          paragraphs: [
            'الميلانين هو الصبغة الطبيعية المسؤولة عن لون الجلد، وتنتجه الخلايا الصبغية في الطبقة القاعدية من البشرة. عند التعرض للشمس أو التغيرات الهرمونية، يفرز الميلانين بكثافة موضعيًا مسببًا البقع الشمسية، آثار الحبوب الداكنة، أو الكلف.',
          ],
        },
        {
          title: 'فصل الصبغة عن الضوء والظل',
          paragraphs: [
            'يضبط محرك Dr Maher Vision AI v5.0 ألوان الصورة اعتمادًا على بياض العينين، ويزيل الضوء المنعكس عن سطح الجلد، ثم يحوّل كل بكسل من الجلد إلى كثافة ضوئية. بعد ذلك يُفصل كل بكسل إلى ميلانين وهيموغلوبين وتظليل وفق نموذج لون الجلد لـ Tsumura وزملائه، حيث تُعتم الظلال كل الألوان بالتساوي بينما يمتص الميلانين الضوء الأزرق أكثر من غيره. التصبغ هو الميلانين البارز مقارنة ببشرة الشخص نفسه في محيط 5 مم تقريبًا، بما يتجاوز ضوضاء الكاميرا والتفاوت الطبيعي في الوجه، مع استبعاد ظلال الطيات والتجاعيد. وقد لا تُلتقط البقع الواسعة الباهتة الأكبر من 1 سم تقريبًا لأنها تذوب في ذلك التفاوت الطبيعي.',
          ],
        },
      ],
      faqs: [
        {
          question: 'هل يحدد الفحص عمق التصبغ (سطحي أم عميق)؟',
          answer: 'كلا. تحديد عمق التصبغ يتطلب فحصًا إكلينيكيًا في العيادة باستخدام مصباح وود (Wood’s Lamp) أو جهاز الديرموسكوب.',
        },
      ],
    },
  },
  redness: {
    en: {
      slug: '/skin-analysis/redness',
      badge: 'Skin Topic Guide',
      title: 'Facial Redness & Erythema Analysis Guide',
      subtitle: 'Evaluating facial flushing, irritation and visible redness against each person’s own skin.',
      lastUpdated: 'October 2026',
      reviewer: 'Dr. Maher Mahmoud, Consultant Dermatologist',
      breadcrumbs: [
        { name: 'Home', path: '/' },
        { name: 'Skin Analysis', path: '/skin-analysis' },
        { name: 'Redness', path: '/skin-analysis/redness' },
      ],
      sections: [
        {
          title: 'Physiology of Cutaneous Erythema',
          paragraphs: [
            'Facial redness is primarily driven by blood flow through the superficial cutaneous microvasculature. Capillary dilation in response to temperature, barrier impairment, or inflammatory cascades produces visible erythema, especially across the cheeks and nasal ala.',
          ],
        },
        {
          title: 'Measured Against Your Own Skin',
          paragraphs: [
            'Erythema presents differently across skin phototypes. In very light skin (Fitzpatrick I–II), redness appears as vibrant pink; in deep skin (Fitzpatrick V–VI), increased melanin masks superficial erythema, shifting its visual appearance toward purplish or dark tones.',
            'Dr Maher Vision AI v5.0 separates blood colour (hemoglobin) from pigment and shading in every skin pixel, after white-balancing the photo from the whites of the eyes. Redness is then measured against each person’s own skin within about 10 mm, so the same rule applies to every complexion and no threshold depends on skin tone. The skin-tone angle (ITA°) is recorded only to check fairness during testing, never to score.',
          ],
        },
      ],
      faqs: [
        {
          question: 'Does facial redness always mean rosacea?',
          answer: 'No. Transient redness can be triggered by exercise, spicy food, weather, or temporary barrier irritation. A medical examination is required to diagnose rosacea.',
        },
      ],
    },
    ar: {
      slug: '/skin-analysis/redness',
      badge: 'دليل موضوعات البشرة',
      title: 'دليل احمرار الوجه والحمامى الجلدية',
      subtitle: 'تقييم التورد والتهيج والاحمرار الظاهر مقارنة ببشرة الشخص نفسه.',
      lastUpdated: 'أكتوبر 2026',
      reviewer: 'د. ماهر محمود، استشاري الأمراض الجلدية',
      breadcrumbs: [
        { name: 'الرئيسية', path: '/' },
        { name: 'تحليل البشرة', path: '/skin-analysis' },
        { name: 'الاحمرار', path: '/skin-analysis/redness' },
      ],
      sections: [
        {
          title: 'فسيولوجيا احمرار الجلد (الحمامى)',
          paragraphs: [
            'ينشأ احمرار الوجه بشكل رئيسي من تدفق الدم في الشعيرات الدموية الدقيقة القريبة من سطح الجلد. يؤدي توسع هذه الشعيرات بفعل الحرارة أو ضعف حاجز البشرة أو الالتهاب إلى احمرار ملحوظ، خاصة في الخدين وجوانب الأنف.',
          ],
        },
        {
          title: 'القياس مقارنة ببشرتك نفسها',
          paragraphs: [
            'يختلف مظهر الاحمرار بين درجات البشرة المختلفة؛ ففي البشرة الفاتحة يظهر كدرجات وردية فاقعة، بينما في البشرة الداكنة تحجب صبغة الميلانين الاحمرار السطحي جزئيًا ليظهر بلون مائل للأرجواني أو البني الداكن.',
            'يفصل نظام Dr Maher Vision AI v5.0 لون الدم (الهيموغلوبين) عن الصبغة والتظليل في كل بكسل من الجلد، بعد ضبط ألوان الصورة من بياض العينين. ثم يُقاس الاحمرار مقارنة ببشرة الشخص نفسه في محيط 10 مم تقريبًا، فتُطبق القاعدة نفسها على كل ألوان البشرة ولا يعتمد أي حد على لون البشرة. أما زاوية تصنيف لون البشرة (ITA°) فتُسجل فقط للتحقق من العدالة أثناء الاختبار، ولا تدخل في حساب النتيجة.',
          ],
        },
      ],
      faqs: [
        {
          question: 'هل يعني احمرار الوجه دائمًا الإصابة بمرض الوردية؟',
          answer: 'كلا. قد ينتج الاحمرار المؤقت عن المجهود البدني، الأطعمة الحارة، الطقس، أو تحسس مؤقت في حاجز البشرة. تشخيص الوردية يتطلب تقييمًا طبيًا.',
        },
      ],
    },
  },
  'skin-texture': {
    en: {
      slug: '/skin-analysis/skin-texture',
      badge: 'Skin Topic Guide',
      title: 'Skin Texture & Surface Roughness Guide',
      subtitle: 'Analyzing visible facial microrelief, roughness and fine lines. Hydration itself cannot be measured from a photo.',
      lastUpdated: 'October 2026',
      reviewer: 'Dr. Maher Mahmoud, Consultant Dermatologist',
      breadcrumbs: [
        { name: 'Home', path: '/' },
        { name: 'Skin Analysis', path: '/skin-analysis' },
        { name: 'Texture', path: '/skin-analysis/skin-texture' },
      ],
      sections: [
        {
          title: 'Microrelief and Epidermal Geometry',
          paragraphs: [
            'Healthy human skin features an intricate geometric surface microrelief composed of fine triangular and polygonal plateaus separated by delicate furrows (sulci cutis).',
            'When the stratum corneum suffers from dehydration or impaired desquamation, surface microrelief becomes irregular, rough, and light-scattering, perceived visually as dull or uneven texture.',
          ],
        },
        {
          title: 'Fine-Relief Measurement',
          paragraphs: [
            'Dr Maher Vision AI v5.0 measures relief of about 0.15–0.9 mm on the shading map — brightness changes caused by the skin’s relief, with colour removed so freckles and redness do not count as roughness. The face is scaled to millimetres from the distance between the irises, and the camera’s own noise is estimated from the photo and subtracted, so darker skin and dim photos are not scored as rougher. Texture is measured only when the face is large enough in the photo.',
          ],
        },
      ],
      faqs: [
        {
          question: 'How can skin texture be improved?',
          answer: 'Topical hydrators (hyaluronic acid, ceramides), gentle chemical exfoliants (AHA/PHA), and clinical procedures such as microneedling or gentle laser resurfacing can significantly refine skin texture.',
        },
      ],
    },
    ar: {
      slug: '/skin-analysis/skin-texture',
      badge: 'دليل موضوعات البشرة',
      title: 'دليل ملمس البشرة والخشونة السطحية',
      subtitle: 'تحليل تضاريس الوجه الدقيقة الظاهرة وخشونتها والخطوط الدقيقة. لا يمكن قياس ترطيب البشرة نفسه من صورة.',
      lastUpdated: 'أكتوبر 2026',
      reviewer: 'د. ماهر محمود، استشاري الأمراض الجلدية',
      breadcrumbs: [
        { name: 'الرئيسية', path: '/' },
        { name: 'تحليل البشرة', path: '/skin-analysis' },
        { name: 'الملمس والخشونة', path: '/skin-analysis/skin-texture' },
      ],
      sections: [
        {
          title: 'تضاريس الجلد الدقيقة وهندسة البشرة',
          paragraphs: [
            'تتميز البشرة الصحية بشبكة هندسية دقيقة من الخطوط السطحية والتضاريس المجهرية تفصل بينها أخاديد رقيقة ومرنة.',
            'عندما تعاني الطبقة القرنية الخارجية من الجفاف أو بطء تجدد الخلايا، تصبح هذه التضاريس غير منتظمة وخشنة، مما يشتت انعكاس الضوء ويمنح البشرة مظهرًا باهتًا وغير متجانس.',
          ],
        },
        {
          title: 'قياس التضاريس الدقيقة',
          paragraphs: [
            'يقيس نظام Dr Maher Vision AI v5.0 التضاريس بين 0.15 و0.9 مم تقريبًا في خريطة التظليل — تغيرات السطوع الناتجة عن تضاريس الجلد بعد إزالة اللون، حتى لا يُحسب النمش أو الاحمرار خشونةً. يُحوَّل قياس الوجه إلى المليمترات من المسافة بين القزحيتين، وتُقدَّر ضوضاء الكاميرا من الصورة وتُطرح، حتى لا تُحسب البشرة الداكنة أو الصور الخافتة أكثر خشونة. ولا يُقاس الملمس إلا إذا كان الوجه كبيرًا بما يكفي في الصورة.',
          ],
        },
      ],
      faqs: [
        {
          question: 'كيف يمكن تحسين ملمس البشرة الخشنة؟',
          answer: 'بالمرطبات الحاوية على السيراميد وحمض الهيالورونيك، المقشرات اللطيفة (AHA)، والإجراءات الطبية بالعيادة مثل الديرمابن أو فراكشنال ليزر.',
        },
      ],
    },
  },
  'skin-shine': {
    en: {
      slug: '/skin-analysis/skin-shine',
      badge: 'Skin Topic Guide',
      title: 'Skin Shine & Sebum Reflection Guide',
      subtitle: 'Distinguishing a soft natural glow from concentrated surface shine with a light-reflection model.',
      lastUpdated: 'October 2026',
      reviewer: 'Dr. Maher Mahmoud, Consultant Dermatologist',
      breadcrumbs: [
        { name: 'Home', path: '/' },
        { name: 'Skin Analysis', path: '/skin-analysis' },
        { name: 'Skin Shine', path: '/skin-analysis/skin-shine' },
      ],
      sections: [
        {
          title: 'Specular Reflection vs. Radiant Glow',
          paragraphs: [
            'Light reflected from human facial skin consists of two components: diffuse subsurface scattering (producing healthy color and soft radiance) and specular Fresnel reflection from surface lipids (producing bright highlights).',
            'Excessive sebum secretion in the T-zone (forehead, nose, chin) creates a continuous lipid film that intensifies localized specular highlights, resulting in an oily sheen.',
          ],
        },
        {
          title: 'Detection Algorithms in Vision AI',
          paragraphs: [
            'Dr Maher Vision AI v5.0 uses the dichromatic reflection model: light reflected by the skin’s surface adds the same amount to every colour, so shiny skin looks whiter as well as brighter. After white-balancing from the whites of the eyes, the engine estimates for each pixel how much of its light comes from the surface, compared with the least shiny skin nearby. Only areas clearly brighter and whiter than the surrounding skin count as shine, weighted 60% for the T-zone (forehead, nose, chin) and 40% for the cheeks.',
          ],
        },
      ],
      faqs: [
        {
          question: 'Why does my skin look shiny in photos but dry in person?',
          answer: 'Camera flashes and directional smartphone lighting create harsh specular reflections on any natural skin oils, exaggerating the appearance of shine.',
        },
      ],
    },
    ar: {
      slug: '/skin-analysis/skin-shine',
      badge: 'دليل موضوعات البشرة',
      title: 'دليل لمعان البشرة وانعكاس الدهون',
      subtitle: 'التفرقة الدقيقة بين النضارة المتوهجة الصحية وزيادة الإفراز الدهني اللامع في منطقة الـ T-Zone.',
      lastUpdated: 'أكتوبر 2026',
      reviewer: 'د. ماهر محمود، استشاري الأمراض الجلدية',
      breadcrumbs: [
        { name: 'الرئيسية', path: '/' },
        { name: 'تحليل البشرة', path: '/skin-analysis' },
        { name: 'لمعان البشرة', path: '/skin-analysis/skin-shine' },
      ],
      sections: [
        {
          title: 'الانعكاس البصري اللامع مقابل النضارة الصحية',
          paragraphs: [
            'ينقسم الضوء المنعكس من بشرة الوجه إلى نوعين: انعكاس مشتت داخلي يعطي لون البشرة ونضارتها الطبيعية، وانعكاس سطحي حاد ناتج عن طبقة الزيوت الطبيعية.',
            'يؤدي فرط إفراز الغدد الدهنية في منطقة الجبهة والأنف والذقن (T-Zone) إلى تكوين طبقة زيتية عاكسة تعطي مظهر اللمعان الدهني المفرط.',
          ],
        },
        {
          title: 'خوارزميات رصد اللمعان في Dr Maher Vision AI',
          paragraphs: [
            'يستخدم محرك Dr Maher Vision AI v5.0 نموذج الانعكاس ثنائي اللون: الضوء المنعكس عن سطح الجلد يضيف القدر نفسه إلى كل الألوان، فيبدو الجلد اللامع أكثر بياضًا وسطوعًا. بعد ضبط الألوان من بياض العينين، يقدّر المحرك لكل بكسل نسبة ضوئه القادمة من السطح مقارنة بأقل الجلد لمعانًا حوله. ولا تُحتسب لمعانًا إلا المناطق الأسطع والأكثر بياضًا بوضوح من الجلد المحيط، بوزن 60% لمنطقة T (الجبهة والأنف والذقن) و40% للوجنتين.',
          ],
        },
      ],
      faqs: [
        {
          question: 'لماذا تبدو بشرتي لامعة في الصور بينما أشعر بجفافها؟',
          answer: 'فلاش الكاميرا والإضاءة المباشرة يعكسان الضوء بقوة حتى على أقل طبقة زيتية سطحية، مما يظهر لمعانًا مبالغًا فيه في الصور.',
        },
      ],
    },
  },
  'under-eye-darkness': {
    en: {
      slug: '/skin-analysis/under-eye-darkness',
      badge: 'Skin Topic Guide',
      title: 'Periorbital Under-Eye Darkness Guide',
      subtitle: 'Photographic evaluation of infraorbital skin darkness, vascular pooling, structural shadows, and periorbital hyperpigmentation.',
      lastUpdated: 'October 2026',
      reviewer: 'Dr. Maher Mahmoud, Consultant Dermatologist',
      breadcrumbs: [
        { name: 'Home', path: '/' },
        { name: 'Skin Analysis', path: '/skin-analysis' },
        { name: 'Under-Eye Darkness', path: '/skin-analysis/under-eye-darkness' },
      ],
      sections: [
        {
          title: 'Anatomy of the Infraorbital Zone',
          paragraphs: [
            'The skin surrounding the eyes is the thinnest on the human body (approximately 0.5 mm thick, compared to 2.0 mm on the cheeks). Because of this exceptional delicacy, underlying venous capillary plexuses and orbital fat pads directly influence surface appearance.',
            'Periorbital darkness typically stems from three distinct etiologies: true melanin hyperpigmentation, vascular pooling (stagnant microcirculation visible through translucent skin), and structural hollow shadows along the tear trough.',
          ],
        },
        {
          title: 'Digital Measurement Principles',
          paragraphs: [
            'Dr Maher Vision AI v5.0 compares the brightness of the under-eye band — from just below the lower lid to about a quarter of the eye distance below it — with the top of the cheek just below, on each side, and averages the two sides. The same colour separation used elsewhere then indicates whether pigment, blood or shadow contributed most. Overhead light casts shadows that look like dark circles, so uneven lighting, smiling and half-closed eyes lower the confidence of this result, and it is withheld when the eyes are nearly closed.',
          ],
        },
      ],
      faqs: [
        {
          question: 'Can eye creams completely cure under-eye dark circles?',
          answer: 'If the darkness is caused by structural orbital hollows or genetic thin skin, topical creams offer modest benefits; clinical dermal filler or laser treatments are often more effective.',
        },
      ],
    },
    ar: {
      slug: '/skin-analysis/under-eye-darkness',
      badge: 'دليل موضوعات البشرة',
      title: 'دليل الهالات السوداء ومحيط العينين',
      subtitle: 'التقييم الفوتوغرافي لغمقان أسفل العينين، الركود الوعائي، الظلال الهيكلية، والتصبغات المحيطة بالحجاج.',
      lastUpdated: 'أكتوبر 2026',
      reviewer: 'د. ماهر محمود، استشاري الأمراض الجلدية',
      breadcrumbs: [
        { name: 'الرئيسية', path: '/' },
        { name: 'تحليل البشرة', path: '/skin-analysis' },
        { name: 'الهالات السوداء', path: '/skin-analysis/under-eye-darkness' },
      ],
      sections: [
        {
          title: 'تشريح منطقة تحت العينين',
          paragraphs: [
            'جلد محيط العينين هو الأرق في جسم الإنسان على الإطلاق (سمكه حوالي 0.5 ملم فقط مقارنة بـ 2 ملم في الخد). بسبب هذه الرقة، تظهر الأوعية الدموية الدقيقة وتجاويف عظام الحجاج بوضوح على مظهر الجلد الخارجي.',
            'تنقسم الهالات السوداء إلى 3 أسباب رئيسية: تصبغ صبغي حقيقي (ميلانين)، ركود دموي وعائي شفاف، أو ظلال ناتجة عن تجويف مجرى الدموع (Tear Trough).',
          ],
        },
        {
          title: 'مبادئ القياس الرقمي في النظام',
          paragraphs: [
            'يقارن محرك Dr Maher Vision AI v5.0 سطوع شريط ما تحت العين — من أسفل الجفن السفلي مباشرة إلى نحو ربع المسافة بين العينين أسفله — بأعلى الوجنة الواقع تحته، لكل جانب، ثم يحسب متوسط الجانبين. ويبيّن فصل الألوان نفسه ما إذا كانت الصبغة أو الدم أو الظل هو المساهم الأكبر. ولأن الإضاءة العلوية تُلقي ظلالًا تشبه الهالات الداكنة، تنخفض ثقة هذه النتيجة مع الإضاءة غير المتوازنة والابتسامة والعينين شبه المغمضتين، وتُحجب إذا كانت العينان شبه مغلقتين.',
          ],
        },
      ],
      faqs: [
        {
          question: 'هل تعالج كريمات العين الهالات السوداء نهائيًا؟',
          answer: 'إذا كانت الهالات ناتجة عن تجويف عظمي أو رقة وراثية في الجلد، فإن الكريمات تقدم تحسنًا محدودًا، ويكون العلاج الإكلينيكي بحقن الفيلر أو جلسات الليزر أكثر فعالية.',
        },
      ],
    },
  },
};

