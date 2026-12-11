/**
 * Builds data/obf-brands.json: skincare products of international brands
 * sold in Egypt (CeraVe, Garnier, Nivea…) from Open Beauty Facts, so the
 * product check finds them by name, not only by barcode
 * (docs/PRODUCT_SCAN.md). The Egyptian pharmacy listing has few of them.
 *
 * Kept per product: barcode, name (English or any, plus Arabic when given),
 * whether Open Beauty Facts tags it as sold in Egypt. Only products that have
 * an ingredient list there are kept, so a search result always leads to
 * something to describe; the ingredients themselves are still read live by
 * barcode. Left out: hair, make-up, fragrance, deodorant, oral and baby-nappy
 * products, and invalid or duplicate barcodes.
 *
 * Licence: this file is an extract of Open Beauty Facts, so it is itself
 * under the Open Database Licence (ODbL 1.0), with credit to Open Beauty
 * Facts contributors (owner decision 2026-12-11). The site offers it for
 * download at /data/obf-brands.json (public/data copy).
 *
 * Open Beauty Facts allows about 10 search requests a minute, so this takes a
 * few minutes. Run:
 *
 *   node scripts/import-obf-brands.mjs
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** Display name, Arabic name (as Egyptian shops write it), Open Beauty Facts brand tags. */
const BRANDS = [
  ['CeraVe', 'سيرافي', ['cerave']],
  ['Garnier', 'جارنييه', ['garnier', 'garnier-skin-active', 'garnier-ambre-solaire']],
  ['Nivea', 'نيفيا', ['nivea', 'nivea-men', 'nivea-sun']],
  ['Eucerin', 'يوسيرين', ['eucerin']],
  ['Neutrogena', 'نيوتروجينا', ['neutrogena']],
  ['The Ordinary', 'ذا أوردينري', ['the-ordinary']],
  ['La Roche-Posay', 'لاروش بوزيه', ['la-roche-posay']],
  ['Vichy', 'فيشي', ['vichy']],
  ['Bioderma', 'بيوديرما', ['bioderma']],
  ['Avène', 'أفين', ['avene', 'eau-thermale-avene']],
  ['Uriage', 'يورياج', ['uriage']],
  ['SVR', 'إس في آر', ['svr']],
  ['Nuxe', 'نوكس', ['nuxe']],
  ['Isdin', 'إيزدين', ['isdin']],
  ['Sesderma', 'سيسديرما', ['sesderma']],
  ['Cetaphil', 'سيتافيل', ['cetaphil']],
  ['Simple', 'سيمبل', ['simple']],
  ['Vaseline', 'فازلين', ['vaseline']],
  ['Dove', 'دوف', ['dove']],
  ["Pond's", 'بوندز', ['pond-s', 'ponds']],
  ['Olay', 'أولاي', ['olay']],
  ['Clean & Clear', 'كلين آند كلير', ['clean-clear', 'clean-and-clear']],
  ["Johnson's", 'جونسون', ['johnson-s', 'johnsons']],
  ['St. Ives', 'سانت إيفز', ['st-ives']],
  ['Himalaya', 'هيمالايا', ['himalaya', 'himalaya-herbals']],
  ["Palmer's", 'بالمرز', ['palmer-s', 'palmers']],
  ["L'Oréal Paris", 'لوريال باريس', ['l-oreal-paris', 'loreal-paris']],
  ['Carmex', 'كارمكس', ['carmex']],
];

const BASE = 'https://world.openbeautyfacts.org';
const USER_AGENT = 'SkinScanByDrMaher/1.0 (+https://skinscan.drmahermahmoud.com) brand import';
const FIELDS = [
  'code',
  'product_name',
  'product_name_en',
  'product_name_ar',
  'brands_tags',
  'ingredients_text',
  'ingredients_text_en',
  'ingredients_text_ar',
  'ingredients_tags',
  'categories_tags',
  'countries_tags',
].join(',');
const PAGE_SIZE = 100;
const PAUSE_MS = 6500; // about 9 search requests a minute
const OUT = path.join(process.cwd(), 'data', 'obf-brands.json');
const PUBLIC_OUT = path.join(process.cwd(), 'public', 'data', 'obf-brands.json');

/** Not skincare: matched against category tags and the product name. */
const NOT_SKINCARE =
  /hair|shampo|conditioner|apres-shampo|après-shampo|coloration|colorant|dye|deodor|déodor|antiperspirant|anti-transpirant|toothpaste|dentifrice|mouthwash|make-?up|maquillage|mascara|lipstick|rouge-a-levres|rouge à lèvres|foundation|fond de teint|eyeliner|eye-?shadow|nail|vernis|perfume|parfum|fragrance|eau de toilette|cologne|nappy|diaper|couche|razor|rasoir|shaving foam|mousse à raser|intim|concealer|anti-cernes|lip ?gloss|bronzer|talc|baby powder|powder (touch|soft)|women powder/i;

/** GS1 check digit (same rule as lib/products/barcode.ts). */
function validGtin(code) {
  if (!/^(\d{8}|\d{12,14})$/.test(code)) return false;
  let sum = 0;
  for (let i = code.length - 2, w = 3; i >= 0; i--, w = w === 3 ? 1 : 3) sum += Number(code[i]) * w;
  return (10 - (sum % 10)) % 10 === Number(code[code.length - 1]);
}

/** As lib/products/barcode.ts stores it: EAN-8 as 8 digits, the rest as 13-digit GTINs. */
function storedForm(code) {
  if (code.length === 8) return code;
  if (code.length === 12) return `0${code}`;
  if (code.length === 14) return code.startsWith('0') ? code.slice(1) : null;
  return code;
}

const clean = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function page(tag, n) {
  const url = `${BASE}/api/v2/search?brands_tags=${encodeURIComponent(tag)}&fields=${FIELDS}&page_size=${PAGE_SIZE}&page=${n}&sort_by=unique_scans_n`;
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } });
    if (response.ok) return response.json();
    if (attempt === 4) throw new Error(`Open Beauty Facts search failed for ${tag} page ${n}: HTTP ${response.status}`);
    await sleep(PAUSE_MS * attempt * 2);
  }
}

const products = [];
const seen = new Set();
const counts = [];
for (const [brand, ar, tags] of BRANDS) {
  let kept = 0;
  for (const tag of tags) {
    for (let n = 1; ; n++) {
      const body = await page(tag, n);
      await sleep(PAUSE_MS);
      for (const raw of body.products ?? []) {
        const code = clean(raw.code);
        if (!validGtin(code)) continue;
        const stored = storedForm(code);
        if (!stored || seen.has(stored)) continue;
        const name = clean(raw.product_name_en) || clean(raw.product_name);
        if (!name) continue;
        const hasList =
          !!(clean(raw.ingredients_text_en) || clean(raw.ingredients_text) || clean(raw.ingredients_text_ar)) ||
          (Array.isArray(raw.ingredients_tags) && raw.ingredients_tags.length > 0);
        if (!hasList) continue;
        const categories = Array.isArray(raw.categories_tags) ? raw.categories_tags.join(' ') : '';
        if (NOT_SKINCARE.test(`${categories} ${name}`)) continue;
        seen.add(stored);
        kept++;
        products.push({
          code: stored,
          name,
          ar: clean(raw.product_name_ar),
          brand,
          brandAr: ar,
          eg: Array.isArray(raw.countries_tags) && raw.countries_tags.includes('en:egypt'),
        });
      }
      const total = Number(body.count ?? 0);
      if (n * PAGE_SIZE >= total || !(body.products ?? []).length) break;
    }
  }
  counts.push(`${brand} ${kept}`);
  console.log(`${brand}: ${kept}`);
}

const file = {
  source: 'Open Beauty Facts',
  url: 'https://world.openbeautyfacts.org',
  licence: 'ODbL 1.0',
  licenceUrl: 'https://opendatacommons.org/licenses/odbl/1-0/',
  attribution: 'Open Beauty Facts contributors',
  changes:
    'Skincare products of brands sold in Egypt that have an ingredient list; barcode, name and brand only (scripts/import-obf-brands.mjs).',
  generated: new Date().toISOString().slice(0, 10),
  products,
};
const json = `${JSON.stringify(file, null, 0).replace(/\},\{/g, '},\n{')}\n`;
await writeFile(OUT, json);
await mkdir(path.dirname(PUBLIC_OUT), { recursive: true });
await writeFile(PUBLIC_OUT, json);
console.log(`obf-brands: ${products.length} products (${counts.join(', ')}) -> ${path.relative(process.cwd(), OUT)}`);
