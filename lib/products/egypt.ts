import extract from '@/data/eg-products.json';
import type { Locale } from '../i18n';
import { looksLikeSunscreen, matchIngredients } from './ingredients';
import type { ProductInfo, ProductSource } from './types';

/**
 * Products sold in Egyptian pharmacies: the skincare part of the Egyptian
 * Drug Database (eg-drugs, CC BY 4.0), built by
 * scripts/import-eg-products.mjs into data/eg-products.json. It fills the
 * gap Open Beauty Facts leaves for Egypt: English and Arabic names, makers,
 * barcodes for about a quarter of the listings, and the main active
 * ingredients (not the full list from the pack). Server-only: the file stays
 * out of the browser bundle.
 */

interface EgProduct {
  id: number;
  name: string;
  ar: string;
  /** Main active ingredients, "+"-separated, lower case; may be empty. */
  active: string;
  /** "maker > Egyptian distributor". */
  company: string;
  barcode: string | null;
  category: string;
}

const PRODUCTS = extract.products as EgProduct[];

export const EG_SOURCE: ProductSource = {
  id: 'egDrugs',
  name: extract.source,
  url: extract.url,
  licence: 'CC BY 4.0',
  licenceUrl: extract.licenceUrl,
  imageLicence: null,
};

const byBarcode = new Map(PRODUCTS.filter((p) => p.barcode).map((p) => [p.barcode as string, p]));
const byId = new Map(PRODUCTS.map((p) => [p.id, p]));

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "pierre - fabre france > biotech egypt" → "Pierre - Fabre France". */
function brandOf(company: string): string | null {
  const maker = company.split('>')[0].trim();
  return maker ? maker.replace(/(^|[\s-])([a-z])/g, (_, sep: string, letter: string) => sep + letter.toUpperCase()) : null;
}

function nameOf(product: EgProduct, locale: Locale): string {
  return locale === 'ar' && product.ar ? product.ar : sentence(product.name);
}

export function egByBarcode(code: string): EgProduct | null {
  return byBarcode.get(code) ?? null;
}

export function egById(id: number): EgProduct | null {
  return byId.get(id) ?? null;
}

/** A listing as the product check shows it; ingredients described from its active-ingredient field. */
export function egProductInfo(product: EgProduct, locale: Locale): ProductInfo {
  const { listed, matches } = matchIngredients({
    text: product.active,
    sunscreen: looksLikeSunscreen(product.name, product.category),
  });
  return {
    code: product.barcode,
    name: nameOf(product, locale),
    brand: brandOf(product.company),
    quantity: null,
    image: null,
    ingredientsText: product.active ? product.active.split('+').map((a) => a.trim()).filter(Boolean).join(', ') : null,
    ingredientsFrom: listed ? 'egDrugs' : null,
    ingredientCount: listed,
    matches,
  };
}

/** Every listing for the product check's name search (lib/products/search.ts). */
export function egSearchEntries(): { id: string; text: string; name: (locale: Locale) => string; brand: string | null; barcode: string | null }[] {
  return PRODUCTS.map((p) => ({
    id: `eg:${p.id}`,
    text: `${p.name} ${p.ar} ${p.company}`,
    name: (locale: Locale) => nameOf(p, locale),
    brand: brandOf(p.company),
    barcode: p.barcode,
  }));
}
