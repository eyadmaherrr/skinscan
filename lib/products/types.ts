import type { IngredientMatch } from './ingredients';

/** POST /api/product-lookup and /api/product-search — the response contracts (docs/PRODUCT_SCAN.md). */

export type ProductSourceId = 'openBeautyFacts' | 'egDrugs' | 'brandSite';

export interface ProductSource {
  id: ProductSourceId;
  name: string;
  /** The product's page (Open Beauty Facts, the brand's store) or the dataset's home (eg-drugs). */
  url: string;
  /** Licence of the product data; null for a brand's own store (facts read from its page). */
  licence: 'ODbL' | 'CC BY 4.0' | null;
  licenceUrl: string | null;
  /** Licence of the product photo, when this source supplied one. */
  imageLicence: 'CC BY-SA 3.0' | null;
  /** When the brand's page was read (brandSite only), YYYY-MM-DD. */
  checked?: string;
}

export interface ProductInfo {
  /** The barcode as looked up (EAN-8 or 13-digit GTIN); null for a product found by name that has none. */
  code: string | null;
  name: string | null;
  brand: string | null;
  quantity: string | null;
  /** The front-of-pack photo as a data: URL (fetched by the server, so the browser never contacts the database). */
  image: string | null;
  /** The ingredient list as published, or null when no source has one. */
  ingredientsText: string | null;
  /**
   * Where the ingredients come from: Open Beauty Facts has the full list from
   * the pack; the Egyptian pharmacy listing (eg-drugs) names main active
   * ingredients only; a brand's store (brandSite) names the ingredients its
   * product page highlights. Null when there are none.
   */
  ingredientsFrom: ProductSourceId | null;
  /** Ingredient names read from the list; 0 means there is no list to describe. */
  ingredientCount: number;
  /** Ingredients from the cited table (lib/products/ingredients.ts), in label order. */
  matches: IngredientMatch[];
}

export type ProductErrorCode = 'unauthenticated' | 'invalid_request' | 'invalid_barcode' | 'rate_limited' | 'unavailable';

export type ProductFailure = { success: false; error: { code: ProductErrorCode; message: string } };

export type ProductLookupResponse =
  | { success: true; found: true; product: ProductInfo; sources: ProductSource[] }
  | { success: true; found: false; code: string }
  | ProductFailure;

/** One product matching a typed name. */
export interface ProductSearchHit {
  /**
   * Looked up with { id }: "eg:631" (data/eg-products.json), "obf:3337875597197"
   * (data/obf-brands.json, a barcode) or "site:bobana/bobana-retinol-face-wash"
   * (data/eg-brand-sites.json).
   */
  id: string;
  name: string;
  brand: string | null;
  hasBarcode: boolean;
}

export type ProductSearchResponse = { success: true; results: ProductSearchHit[]; more: boolean } | ProductFailure;
