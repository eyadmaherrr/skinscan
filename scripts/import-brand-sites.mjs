/**
 * Builds data/eg-brand-sites.json: skincare products of Egyptian brands that
 * no open database lists (Bobana, Raw African, Eva), from each brand's own
 * online store. The product names in English and Arabic are read from the
 * store's public product feed. The ingredients are the ones each product page
 * names (owner decision 2026-12-11): transcribed by hand below for brands
 * whose pages have an ingredients section (Bobana, Raw African), or, for a
 * brand with `auto` (Eva, whose pages mostly name ingredients in the product
 * name), every ingredient of VOCABULARY that the product's name or
 * description mentions. They are not the full list from the pack.
 *
 * Barcodes: only from a store that uses the product's barcode as its own
 * product code (`skuBarcodes`, Bobana: Egyptian 622… EAN-13s). A product gets
 * one when exactly one valid barcode (check digit, GS1 length) is among its
 * variants' codes; otherwise none. Eva and Raw African use internal codes.
 *
 * To refresh: open each hand-listed product page, update its line below (add
 * new products, drop discontinued ones), set CHECKED to today and run
 *
 *   node scripts/import-brand-sites.mjs            (every brand)
 *   node scripts/import-brand-sites.mjs --only=eva (one brand; the others are kept from the current file)
 *
 * A product in the list but gone from the store stops the build.
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const CHECKED = '2026-12-11';
const USER_AGENT = 'SkinScanByDrMaher/1.0 (+https://skinscan.drmahermahmoud.com) brand import';
const OUT = path.join(process.cwd(), 'data', 'eg-brand-sites.json');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The stored form of lib/products/barcode.ts (EAN-13, or EAN-8), or null when the code is no valid barcode. */
function storedBarcode(raw) {
  const digits = String(raw ?? '').trim();
  if (!/^(\d{8}|\d{12,13})$/.test(digits)) return null;
  const body = digits.slice(0, -1).split('').reverse();
  const sum = body.reduce((total, d, i) => total + Number(d) * (i % 2 ? 1 : 3), 0);
  if ((10 - (sum % 10)) % 10 !== Number(digits.at(-1))) return null;
  return digits.length === 8 ? digits : digits.padStart(13, '0');
}

/** The product's barcode when its variants' codes hold exactly one. */
function productBarcode(p) {
  const codes = new Set(p.variants.map((v) => storedBarcode(v.sku)).filter(Boolean));
  return codes.size === 1 ? [...codes][0] : null;
}

/** Shopify's public product feed of a store, in English or Arabic, every page. */
async function feed(site, prefix = '') {
  const products = [];
  for (let page = 1; ; page++) {
    for (let attempt = 1; ; attempt++) {
      await sleep(3000);
      const response = await fetch(`${site}${prefix}/products.json?limit=250&page=${page}`, { headers: { 'User-Agent': USER_AGENT } });
      if (response.ok) {
        const batch = (await response.json()).products;
        products.push(...batch);
        if (batch.length < 250) return products;
        break;
      }
      // Stores answer 429 to quick repeat requests: wait and try again.
      if (response.status !== 429 || attempt === 5) throw new Error(`${site}${prefix}: HTTP ${response.status}`);
      await sleep(15000 * attempt);
    }
  }
}

/**
 * Ingredients looked for in a product's name and description (brands with
 * `auto`), each with the name recorded. Brands' own misspellings included.
 */
const VOCABULARY = [
  [/hy(al|la)uronic|hyaluronate/, 'hyaluronic acid'],
  [/nia?cinamide/, 'niacinamide'],
  [/vitamin\s*c\b|ascorbic/, 'vitamin c'],
  [/vitamin\s*a\b/, 'vitamin a'],
  [/\bretinol\b/, 'retinol'],
  [/vitamin\s*e\b|tocopher/, 'vitamin e'],
  [/vitamin\s*b5|panthenol/, 'panthenol'],
  [/salicylic/, 'salicylic acid'],
  [/glycolic/, 'glycolic acid'],
  [/lactic acid/, 'lactic acid'],
  [/azelaic/, 'azelaic acid'],
  [/benzoyl peroxide/, 'benzoyl peroxide'],
  [/glycerin/, 'glycerin'],
  [/\burea\b/, 'urea'],
  [/ceramide/, 'ceramides'],
  [/zinc oxide/, 'zinc oxide'],
  [/titanium dioxide/, 'titanium dioxide'],
  [/\bzinc\b(?! oxide)/, 'zinc'],
  [/collagen/, 'collagen'],
  [/aloe/, 'aloe vera'],
  [/shea/, 'shea butter'],
  [/\bhoney\b/, 'honey'],
  [/yogh?urt/, 'yoghurt'],
  [/cucumber/, 'cucumber'],
  [/milk protein/, 'milk proteins'],
  [/vaseline|petrolatum|petroleum jelly/, 'petrolatum'],
  [/pearl/, 'pearl extract'],
  [/charcoal/, 'charcoal'],
  [/rose ?water/, 'rose water'],
  [/coconut oil/, 'coconut oil'],
  [/argan/, 'argan oil'],
  [/jojoba/, 'jojoba oil'],
  [/almond oil/, 'almond oil'],
  [/tea tree/, 'tea tree oil'],
  [/caffeine/, 'caffeine'],
  [/allantoin/, 'allantoin'],
  [/squalane/, 'squalane'],
];
const NEGATED = /(free (of|from)|without|\bno)\s+([a-z-]+\s+){0,3}$/;

/** VOCABULARY entries mentioned in the text (not after "free from", "without", "no"), in the order they first appear. */
function namedIngredients(text) {
  const lower = text.toLowerCase();
  const found = [];
  for (const [pattern, name] of VOCABULARY) {
    const re = new RegExp(pattern.source, 'g');
    for (const match of lower.matchAll(re)) {
      if (NEGATED.test(lower.slice(Math.max(0, match.index - 40), match.index))) continue;
      found.push([match.index, name]);
      break;
    }
  }
  return [...new Set(found.sort((a, b) => a[0] - b[0]).map(([, name]) => name))].join(', ');
}

const plain = (html) => (html ?? '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ');

const BRANDS = [
  {
    id: 'bobana', name: 'Bobana', ar: 'بوبانا', aliases: ['بوبونا', 'bobona'], site: 'https://bobana-eg.com', skuBarcodes: true, 
    products: {
      'bobana-charcoal-peel-off-mask': 'activated charcoal, aloe vera, bergamot extract',
      'bobana-charcoal-scrub-gel': 'charcoal powder, charcoal beads, dimethicone, glycerin, stearic acid',
      'bobana-hyaluronic-acid-face-wash': 'hyaluronic acid 1.5%',
      'bobana-charcoal-face-wash': 'charcoal microbeads 5%',
      'bobana-vitamin-c-face-wash': 'vitamin c 10%',
      'bobana-retinol-face-wash': 'retinol 0.5%',
      'bobana-lip-balm-with-vitamin-a-cherry-flavor': 'vitamin a, beta-carotene',
      'bobana-lip-balm-with-vitamin-b5-cocoa-flavor': 'vitamin b5, beta-carotene, cocoa extract',
      'bobana-lip-balm-with-vitamin-c-kiwi-flavor': 'vitamin c, beta-carotene',
      'bobana-lip-balm-with-vitamin-e-hyaluronic-acid': 'vitamin e, hyaluronic acid, beta-carotene',
      'bobana-skin-revitalizing-rose-water-vitamin-e-sheet-mask': 'rose water, vitamin e',
      'bobana-skin-hydrating-pomegranate-hyaluronic-acid-sheet-mask': 'pomegranate, hyaluronic acid',
      'bobana-retinol-avocado-sheet-mask': 'avocado extract, retinol',
      'bobana-charcoal-vitamin-e-sheet-mask': 'activated charcoal, vitamin e',
      'bobana-skin-plumping-coconut-oil-hyaluronic-acid-sheet-mask': 'coconut oil, hyaluronic acid',
      'copy-of-bobana-hand-cream-with-coconut-milk-1': 'hyaluronic acid, vitamin e, almond oil',
      'copy-of-bobana-hand-cream-with-wild-roses-1': 'hyaluronic acid, vitamin e, olive oil',
      'copy-of-bobana-hand-cream-with-tropical-fruits': 'hyaluronic acid, vitamin e, jojoba oil',
      'bobana-charcoal-scrub': 'activated charcoal, oat proteins, glycerin',
      'marine-collagen-hyaluronic-acid-gel': 'marine collagen, hyaluronic acid',
      'bobana-creamy-makeup-remover-with-hyaluronic-acid': 'hyaluronic acid',
      'bobana-pomegranate-scrub-gel': 'pomegranate oil, pomegranate beads, dimethicone, glycerin',
      'bobana-body-wash-with-coconut-scent': 'hyaluronic acid, vitamin e',
      'bobana-body-wash-with-wild-roses': 'hyaluronic acid, vitamin e',
      'bobana-body-wash-with-tropical-fruits-scent': 'hyaluronic acid, vitamin e',
      'bobana-firming-whitening-milk-mask': 'milk, collagen',
      'bobana-sunscreen-lotion-150-ml-1-1-free': 'aloe vera, vitamin e',
      'copy-of-bobana-body-lotion-with-wild-roses-1': 'hyaluronic acid, vitamin e',
      'copy-of-bobana-body-lotion-with-wild-roses': 'hyaluronic acid, vitamin e',
      'bobana-body-lotion-with-wild-roses': 'hyaluronic acid, vitamin e',
      'moroccan-soap-with-natural-argan-oil': 'argan oil, vitamin a',
      'moroccan-soap-with-natural-olive-oil': 'olive oil, vitamin a',
      'marine-collagen-retinol-gel': 'marine collagen, retinol, niacinamide, jojoba oil, tea tree oil',
      'bobana-moisturizer-whitening-milk-mask': 'milk, vitamin e',
      'bobana-shea-butter-mud-mask': 'clay, shea butter',
      'bobana-sea-salt-mud-mask': 'dead sea mud',
      'bobana-whitening-milk-mask-with-vitamin-c': 'milk, vitamin c',
      'bobana-cleanser-whitening-milk-mask': 'milk, menthol',
      'bobana-honey-collagen-scrub': 'honey, collagen',
      'bobana-apricot-scrub': 'apricot extract, oat proteins, glycerin',
      'bobana-coffee-scrub': 'coffee extract, oat proteins',
      'bobana-gold-scrub': 'gold, oat proteins, glycerin',
      'bobana-gold-peel-off-mask': 'hyaluronic acid, retinol',
      'hyaluronic-acid-peel-off-mask': 'hyaluronic acid, aloe vera extract, wheat protein, vitamin e',
      'vitamin-c-peel-off-mask': 'vitamin c, unitone, glycerin',
      'marine-collagen-vitamin-c-gel': 'marine collagen, vitamin c, niacinamide, jojoba oil, tea tree oil',
      'bobana-vitamin-c-scrub-gel': 'vitamin c, dimethicone, glycerin',
      'bobana-natural-mud-mask': 'mud',
    },
  },
  {
    id: 'raw-african', name: 'Raw African', ar: 'راو أفريكان', aliases: ['الأفريقي الخام', 'rawafrican'], site: 'https://rawafrican.net', names: { 'clean-that-skin-face-wash': 'Clean That Skin! Face Wash', 'clean-that-skin-micellar-water-makeup-remover': 'Clean That Skin! Micellar Water & Makeup Remover' },
    products: {
      'oud-body-wash': 'almond extract, aloe vera extract',
      'african-blossom-body-wash': 'almond oil, aloe vera extract',
      'very-berry-body-wash': 'almond oil, aloe vera extract',
      'sweet-cherry-exfoliating-lip-polish': 'beeswax, sweet almond oil, shea butter, vitamin e, coconut oil, manuka honey',
      'cotton-candy-exfoliating-lip-polish': 'beeswax, sweet almond oil, shea butter, vitamin e, coconut oil, manuka honey',
      'coconut-heaven-exfoliating-lip-polish': 'beeswax, sweet almond oil, shea butter, vitamin e, coconut oil, manuka honey',
      'jojoba-oil': 'jojoba oil',
      'lip-serum': 'ceramides, orange essential oil',
      'urea-heel-cream': 'urea, shea butter, cocoa butter, menthol, almond oil, beeswax',
      'clean-that-skin-face-wash': 'hyaluronic acid, glycolic acid, chamomile extract, aloe vera extract',
      'clean-that-skin-micellar-water-makeup-remover': 'glycerin, cucumber extract, rose extract',
      'tea-tree-essential-oil': 'tea tree oil',
      'moroccan-argan-oil': 'argan oil',
      'sweet-almond-oil': 'sweet almond oil',
      'caffeine-eye-balm': 'caffeine, ceramides, jojoba oil, sweet almond oil, collagen, hyaluronic acid',
      'miracle-face-serum': 'niacinamide, panthenol, glycerin, rose water, aloe vera extract, glycolic acid, ceramides, hyaluronic acid',
      'sweet-cherry-tinted-lip-balm': 'coconut oil, sweet almond oil, cocoa butter, beeswax',
      'cotton-candy-tinted-lip-balm': 'coconut oil, sweet almond oil, cocoa butter, beeswax',
      'coconut-heaven-lip-balm': 'coconut oil, sweet almond oil, cocoa butter, beeswax',
      'raw-night-facial-cream': 'ceramides, hyaluronic acid, aloe vera extract, glycerin, cucumber extract, jojoba oil, almond oil, marine collagen, vitamin e',
      'grape-seed-oil': 'grape seed oil',
      'intense-hydration-cream': 'hyaluronic acid, marine collagen, argan oil, vitamin e, glycerin, jojoba oil, aloe vera extract, almond oil, benzophenone-3',
      'coconut-oil': 'coconut oil',
    },
  },
  {
    id: 'eva', name: 'Eva', ar: 'إيفا', aliases: ['ايفا', 'eva skin clinic', 'إيفا سكين كلينك'], site: 'https://shop.eva-cosmetics.com',
    // Skincare from the Skin Care, Skin Clinic and Sun & Sea lines; not kits, hair, oral, deodorant, make-up, tanning oil or baby products.
    auto: {
      include: /skin care|skin clinic|sun ?(&|and)? ?sea|evasiline|spotless|lip balm|lip scrub/i,
      exclude: /kit|routine|duo|bundle|free\b|copy|hair|mouthwash|deodor|antiperspirant|roll-on|splash|concealer|tanning|bebe|calendar|shower gel|hand wash/i,
    },
  },
];

const clean = (s) => s.replace(/\s+/g, ' ').trim();
/** "Eva Skin Care Cream With Honey For Normal Skin 55 gm" → without the size, so sizes of one product count once. */
const withoutSize = (name) => name.replace(/\s*[-–]?\s*\(?\d+(\.\d+)?\s*(ml|gm|g|l|liter|wipes[a-z ]*|ampoules[a-z0-9 ]*|sheet masks)\)?\s*$/i, '').trim();

const ONLY = process.argv.find((a) => a.startsWith('--only='))?.slice('--only='.length);
const current = ONLY ? JSON.parse(await readFile(OUT, 'utf8')) : null;

const brands = [];
for (const { products, names = {}, auto, skuBarcodes = false, ...brand } of BRANDS) {
  if (ONLY && brand.id !== ONLY) {
    const kept = current.brands.find((b) => b.id === brand.id);
    if (kept) brands.push(kept);
    continue;
  }
  const en = new Map((await feed(brand.site)).map((p) => [p.handle, p]));
  const ar = new Map((await feed(brand.site, '/ar')).map((p) => [p.id, p.title]));
  const seen = new Set();
  const list = [];
  if (auto) {
    for (const p of en.values()) {
      const name = withoutSize(clean(p.title));
      if (!auto.include.test(`${p.title} ${p.handle}`) || auto.exclude.test(`${p.title} ${p.handle}`)) continue;
      const ingredients = namedIngredients(`${p.title} ${plain(p.body_html)}`);
      if (!ingredients || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      let arName = withoutSize(clean(ar.get(p.id) ?? ''));
      if (!/[\u0600-\u06FF]/.test(arName)) arName = '';
      const barcode = skuBarcodes ? productBarcode(p) : null;
      list.push({ slug: p.handle, name, ar: arName, ingredients, barcode, url: `${brand.site}/products/${p.handle}` });
    }
    brands.push({ ...brand, products: list });
    continue;
  }
  for (const [handle, ingredients] of Object.entries(products)) {
    const p = en.get(handle);
    if (!p) throw new Error(`${brand.name}: ${handle} is no longer in the store; check it and update the list`);
    const name = names[handle] ?? clean(p.title).replace(/\s*\(?\s*1\s*\+\s*1 free\s*\)?/i, '').replace(/\s+150 ML$/i, ' 150 ml');
    if (seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    let arName = clean(ar.get(p.id) ?? '').replace(/\s*\(\s*1\s*\+\s*1 مجانا\s*\)/, '');
    if (arName === name) arName = '';
    const barcode = skuBarcodes ? productBarcode(p) : null;
    list.push({ slug: handle, name, ar: arName, ingredients, barcode, url: `${brand.site}/products/${handle}` });
  }
  brands.push({ ...brand, products: list });
}

const file = {
  note:
    'Skincare products of Egyptian brands that no open database lists, from each brand’s own online store: the product names (English and Arabic) and the ingredients the product page names (not the full list from the pack), and the barcode where the store uses it as its product code. Rebuild: see docs/PRODUCT_SCAN.md.',
  checked: CHECKED,
  brands,
};
await writeFile(OUT, `${JSON.stringify(file, null, 1)}\n`);
console.log(`eg-brand-sites: ${brands.map((b) => `${b.name} ${b.products.length}`).join(', ')} -> ${path.relative(process.cwd(), OUT)}`);
