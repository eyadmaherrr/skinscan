import type { Locale } from '../i18n';
import { BRAND_SITE_PRODUCTS, OBF_BRAND_PRODUCTS, brandSiteByBarcode, brandSiteName } from './brands';
import { egByBarcode, egSearchEntries } from './egypt';
import { messages } from '../messages';
import { matchIngredients, normalizeName } from './ingredients';
import type { ProductSearchHit } from './types';

/**
 * Name search over every local list (docs/PRODUCT_SCAN.md): the Egyptian
 * pharmacy listing, Egyptian brands' own stores and international brands
 * sold in Egypt from Open Beauty Facts. Local files only: the typed text never
 * leaves the server.
 */

interface Entry {
  id: string;
  /** Normalised words of the names (English and Arabic) and the brand or maker. */
  words: string[];
  name: (locale: Locale) => string;
  brand: string | null;
  hasBarcode: boolean;
  /** Sold in Egypt for certain (pharmacy listing, Egyptian brand, or tagged so in Open Beauty Facts). */
  egypt: boolean;
  /** English sort key. */
  sort: string;
}

const words = (text: string) => normalizeName(text).split(' ').filter(Boolean);

/**
 * Arabic joins "and", "with", "for" and "the" to the next word (بالريتينول,
 * وفيتامين, للبشرة): the index also holds each Arabic word without them, so
 * "ريتينول" finds "غسول الوجه بالريتينول".
 */
const ARABIC_PREFIX = /^[وف]?[بلك]?(ال)?/;
function indexWords(text: string): string[] {
  const all = words(text);
  for (const word of [...all]) {
    const stem = word.replace(ARABIC_PREFIX, '');
    if (stem !== word && stem.length >= 2 && /^[ء-ي]/.test(stem)) all.push(stem);
  }
  return all;
}

function buildIndex(): Entry[] {
  const index: Entry[] = egSearchEntries().map((e) => ({
    id: e.id,
    words: indexWords(e.text),
    name: e.name,
    brand: e.brand,
    hasBarcode: !!e.barcode,
    egypt: true,
    sort: e.name('en'),
  }));
  const arIngredients = messages('ar').product.ingredients;
  for (const p of BRAND_SITE_PRODUCTS) {
    // A store with no Arabic product names (Eva): its products are also found
    // by the Arabic names of the ingredients we describe ("ايفا نياسيناميد").
    const ar = p.ar || matchIngredients({ text: p.ingredients }).matches.map((m) => arIngredients[m.key]).join(' ');
    index.push({
      id: `site:${p.key}`,
      words: indexWords(`${p.name} ${ar} ${p.brand.name} ${p.brand.ar} ${p.brand.aliases.join(' ')}`),
      name: (locale) => brandSiteName(p, locale),
      brand: p.brand.name,
      hasBarcode: !!p.barcode,
      egypt: true,
      sort: p.name,
    });
  }
  for (const p of OBF_BRAND_PRODUCTS) {
    // The same barcode in the pharmacy listing or a brand's store: that entry already leads to it.
    if (egByBarcode(p.code) || brandSiteByBarcode(p.code)) continue;
    index.push({
      id: `obf:${p.code}`,
      words: indexWords(`${p.name} ${p.ar} ${p.brand} ${p.brandAr}`),
      name: (locale) => (locale === 'ar' && p.ar ? p.ar : p.name),
      brand: p.brand,
      hasBarcode: true,
      egypt: p.eg,
      sort: p.name,
    });
  }
  return index;
}

let cached: Entry[] | null = null;
const index = () => (cached ??= buildIndex());

/**
 * Products whose names or brand have a word starting with every typed word
 * ("bobai sun", "بوباي", "cerave hydrat"). Products where every typed word
 * is a whole word come first ("ايفا" is Eva before "ايفاكلار", Effaclar),
 * then names (or brand + name) that start with the query, then products known
 * to be sold in Egypt. Word starts only, no fuzzy spelling, so results never
 * surprise.
 */
export function searchProducts(query: string, locale: Locale, limit = 12): { results: ProductSearchHit[]; more: boolean } {
  const terms = words(query);
  if (!terms.length) return { results: [], more: false };
  const first = terms.join(' ');
  const starts = (e: Entry) => {
    const name = normalizeName(e.name(locale));
    return name.startsWith(first) || (!!e.brand && normalizeName(`${e.brand} ${name}`).startsWith(first));
  };
  const found = index()
    .filter(({ words: w }) => terms.every((t) => w.some((word) => word.startsWith(t))))
    .map((entry) => ({ entry, whole: terms.every((t) => entry.words.includes(t)), starts: starts(entry) }));
  found.sort(
    (a, b) =>
      Number(b.whole) - Number(a.whole) ||
      Number(b.starts) - Number(a.starts) ||
      Number(b.entry.egypt) - Number(a.entry.egypt) ||
      a.entry.sort.localeCompare(b.entry.sort),
  );
  return {
    results: found.slice(0, limit).map(({ entry }) => ({
      id: entry.id,
      name: entry.name(locale),
      brand: entry.brand,
      hasBarcode: entry.hasBarcode,
    })),
    more: found.length > limit,
  };
}
