import type { Locale } from '../i18n';
import { normalizeBarcode } from './barcode';
import { brandSiteByBarcode, brandSiteProduct, brandSiteProductInfo, brandSiteSource } from './brands';
import { EG_SOURCE, egById, egByBarcode, egProductInfo } from './egypt';
import { lookupProduct } from './open-beauty-facts';
import type { ProductInfo, ProductSource } from './types';

export type LookupResult = { found: true; product: ProductInfo; sources: ProductSource[] } | { found: false };

/**
 * A barcode in every source, best evidence first:
 * 1. Open Beauty Facts with an ingredient list (the full list from the pack);
 * 2. the Egyptian pharmacy listing (main active ingredients), keeping Open
 *    Beauty Facts' name and photo when it knows the product without a list;
 * 2b. an Egyptian brand's own store (the ingredients its page names), with
 *    Open Beauty Facts' picture and size when it has the product;
 * 3. Open Beauty Facts without ingredients.
 * When Open Beauty Facts is down, an Egyptian listing is still shown; without
 * one the error (ProductDbUnavailable) goes to the caller.
 */
export async function lookupBarcode(code: string, locale: Locale): Promise<LookupResult> {
  const eg = egByBarcode(code);
  const site = eg ? null : brandSiteByBarcode(code);
  let obf: Awaited<ReturnType<typeof lookupProduct>> = null;
  try {
    obf = await lookupProduct(code, locale);
  } catch (error) {
    if (!eg && !site) throw error;
  }

  if (obf && obf.product.ingredientCount > 0) return { found: true, product: obf.product, sources: [obf.source] };
  if (site) {
    const listing = brandSiteProductInfo(site, locale);
    if (!obf) return { found: true, product: listing, sources: [brandSiteSource(site)] };
    // The brand's page names the ingredients; Open Beauty Facts may add a picture and size.
    return {
      found: true,
      product: { ...listing, quantity: obf.product.quantity, image: obf.product.image },
      sources: [obf.source, brandSiteSource(site)],
    };
  }
  if (eg) {
    const listing = egProductInfo(eg, locale);
    if (!obf) return { found: true, product: { ...listing, code }, sources: [EG_SOURCE] };
    return {
      found: true,
      product: {
        ...listing,
        code,
        // Arabic pages keep the Arabic name from the Egyptian listing.
        name: (locale === 'ar' ? listing.name : obf.product.name) ?? listing.name,
        brand: obf.product.brand ?? listing.brand,
        quantity: obf.product.quantity,
        image: obf.product.image,
      },
      sources: [obf.source, EG_SOURCE],
    };
  }
  if (obf) return { found: true, product: obf.product, sources: [obf.source] };
  return { found: false };
}

/** An Egyptian listing chosen from a name search; listings with a barcode go through lookupBarcode. */
async function lookupEgListing(id: number, locale: Locale): Promise<LookupResult> {
  const eg = egById(id);
  if (!eg) return { found: false };
  if (eg.barcode) return lookupBarcode(eg.barcode, locale);
  return { found: true, product: egProductInfo(eg, locale), sources: [EG_SOURCE] };
}

/**
 * A product chosen from a name search (lib/products/search.ts): "eg:631",
 * "obf:<barcode>" (looked up like a scan), "site:<brand>/<product>", or a
 * bare number (an Egyptian listing, from pages loaded before ids had
 * prefixes). Unknown ids are not found.
 */
export async function lookupSearchHit(id: string | number, locale: Locale): Promise<LookupResult> {
  if (typeof id === 'number') return lookupEgListing(id, locale);
  const [kind, rest] = [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)];
  if (kind === 'eg' && /^\d{1,9}$/.test(rest)) return lookupEgListing(Number(rest), locale);
  if (kind === 'obf') {
    const code = /^\d{8,14}$/.test(rest) ? normalizeBarcode(rest) : null;
    return code ? lookupBarcode(code, locale) : { found: false };
  }
  if (kind === 'site') {
    const product = brandSiteProduct(rest);
    if (product) return { found: true, product: brandSiteProductInfo(product, locale), sources: [brandSiteSource(product)] };
  }
  return { found: false };
}
