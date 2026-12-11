import obfBrands from '@/data/obf-brands.json';
import brandSites from '@/data/eg-brand-sites.json';
import type { Locale } from '../i18n';
import { looksLikeSunscreen, matchIngredients } from './ingredients';
import type { ProductInfo, ProductSource } from './types';

/**
 * Two more lists for the product check's name search (docs/PRODUCT_SCAN.md),
 * both server-only:
 *
 * - data/obf-brands.json: skincare products of international brands sold in
 *   Egypt (CeraVe, Garnier, Nivea…) from Open Beauty Facts, built by
 *   scripts/import-obf-brands.mjs. Names and barcodes only: choosing one looks
 *   its barcode up live like a scan. ODbL, like its source.
 * - data/eg-brand-sites.json: Egyptian brands no open database lists (Bobana,
 *   Raw African), from each brand's own store, built by
 *   scripts/import-brand-sites.mjs: names and the ingredients the product page
 *   names, no barcodes.
 */

export interface ObfBrandProduct {
  code: string;
  name: string;
  ar: string;
  brand: string;
  brandAr: string;
  /** Open Beauty Facts tags it as sold in Egypt. */
  eg: boolean;
}

interface BrandSite {
  id: string;
  name: string;
  ar: string;
  aliases: string[];
  site: string;
  products: { slug: string; name: string; ar: string; ingredients: string; url: string }[];
}

export interface BrandSiteProduct {
  /** "bobana/bobana-retinol-face-wash". */
  key: string;
  brand: Omit<BrandSite, 'products'>;
  slug: string;
  name: string;
  ar: string;
  ingredients: string;
  url: string;
}

export const OBF_BRAND_PRODUCTS = obfBrands.products as ObfBrandProduct[];
export const OBF_LIST_URL = '/data/obf-brands.json';

export const BRAND_SITE_CHECKED = brandSites.checked;
export const BRAND_SITE_PRODUCTS: BrandSiteProduct[] = (brandSites.brands as BrandSite[]).flatMap(({ products, ...brand }) =>
  products.map((p) => ({ ...p, key: `${brand.id}/${p.slug}`, brand })),
);

const byKey = new Map(BRAND_SITE_PRODUCTS.map((p) => [p.key, p]));

export function brandSiteProduct(key: string): BrandSiteProduct | null {
  return byKey.get(key) ?? null;
}

export function brandSiteName(product: BrandSiteProduct, locale: Locale): string {
  return locale === 'ar' && product.ar ? product.ar : product.name;
}

/** The brand's product page as the source of the name and ingredients. */
export function brandSiteSource(product: BrandSiteProduct): ProductSource {
  return {
    id: 'brandSite',
    name: product.brand.name,
    url: product.url,
    licence: null,
    licenceUrl: null,
    imageLicence: null,
    checked: BRAND_SITE_CHECKED,
  };
}

/** A brand-site product as the product check shows it; ingredients described from those its page names. */
export function brandSiteProductInfo(product: BrandSiteProduct, locale: Locale): ProductInfo {
  const { listed, matches } = matchIngredients({
    text: product.ingredients,
    sunscreen: looksLikeSunscreen(product.name),
  });
  return {
    code: null,
    name: brandSiteName(product, locale),
    brand: product.brand.name,
    quantity: null,
    image: null,
    ingredientsText: product.ingredients || null,
    ingredientsFrom: listed ? 'brandSite' : null,
    ingredientCount: listed,
    matches,
  };
}
