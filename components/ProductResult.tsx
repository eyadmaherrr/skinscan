'use client';

import Image from 'next/image';
import { CalendarDays, Info, ScanBarcode } from 'lucide-react';
import { fill, useI18n } from './LocaleProvider';
import { bookingLink } from '@/lib/public-config';
import { format } from '@/lib/messages';
import { benefitSummary, type Source } from '@/lib/products/ingredients';
import type { ProductInfo, ProductSource } from '@/lib/products/types';

/** The Egyptian Drug Authority's public register search (Cosmetics is one of its categories; it asks for a code, so we only link to it). */
const EDA_SEARCH_URL = 'https://eservices.edaegypt.gov.eg/EDASearch/SearchRegDrugs.aspx';

interface Props {
  product: ProductInfo;
  sources: ProductSource[];
  onAnother: () => void;
}

/** "Is it registered in Egypt? Search the Egyptian Drug Authority register…" — a pointer, not a check we made. */
export function EdaLink() {
  const { t } = useI18n();
  const r = t.product.result;
  return (
    <>
      {fill(r.eda, {
        eda: (
          <a href={EDA_SEARCH_URL} target="_blank" rel="noopener noreferrer" className="inlineLink">
            {r.edaName}
          </a>
        ),
      })}
    </>
  );
}

/** The Open Beauty Facts extract behind name search, offered under ODbL like its source (public/data). */
const OBF_LIST_URL = '/data/obf-brands.json';

function SourceLine({ source }: { source: ProductSource }) {
  const { t } = useI18n();
  const r = t.product.result;
  const link = (href: string, text: string) => (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inlineLink">
      {text}
    </a>
  );
  if (source.id === 'brandSite') {
    return (
      <p className="fine productAttribution">
        {fill(r.attributionBrand, { source: link(source.url, source.name), date: <span dir="ltr">{source.checked}</span> })}
      </p>
    );
  }
  const egypt = source.id === 'egDrugs';
  return (
    <p className="fine productAttribution">
      {fill(egypt ? r.attributionEg : r.attribution, {
        source: link(source.url, source.name),
        licence: source.licenceUrl ? link(source.licenceUrl, egypt ? r.licenceEg : r.licence) : egypt ? r.licenceEg : r.licence,
      })}
      {source.imageLicence ? ` ${r.imageCredit}` : null}
      {source.id === 'openBeautyFacts' ? <> {fill(r.obfList, { list: link(OBF_LIST_URL, r.obfListName) })}</> : null}
    </p>
  );
}

/**
 * A looked-up product: what its well-established ingredients are commonly
 * used for (answer first), then those ingredients, then the full list,
 * sources and attribution. Book a consultation is the one primary action
 * (docs/UX_RULES.md G1).
 */
export default function ProductResult({ product, sources: dataSources, onAnother }: Props) {
  const { t: messages, locale } = useI18n();
  const t = messages.product;
  const r = t.result;
  const join = (items: string[]) => items.join(locale === 'ar' ? '، ' : ', ');
  const summary = benefitSummary(product.matches);
  const sources = [...new Map(product.matches.flatMap((m) => m.sources).map((s: Source) => [s.url, s])).values()];
  const name = product.name ?? r.unnamed;
  // The Egyptian pharmacy listing and the brands' own pages name some ingredients only, not the full list from the pack.
  const actives = product.ingredientsFrom === 'egDrugs';
  const brandSite = product.ingredientsFrom === 'brandSite';
  const partial = actives
    ? { listedAs: r.listedAsActives, noneDescribed: r.noneDescribedActives, note: r.activesNote, title: r.activesTitle }
    : brandSite
      ? { listedAs: r.listedAsBrand, noneDescribed: r.noneDescribedBrand, note: r.brandNote, title: r.brandTitle }
      : null;
  const meta = [product.brand, product.quantity].filter(Boolean).join(' · ');

  return (
    <article className="productResult" aria-labelledby="product-title">
      <section className="glass productCard">
        <header className="productHead">
          {product.image ? (
            <span className="productImage">
              <Image src={product.image} alt={r.imageAlt} width={96} height={96} unoptimized />
            </span>
          ) : (
            <span className="productImage productImageEmpty" aria-hidden>
              <ScanBarcode size={30} />
            </span>
          )}
          <div className="productTitle">
            <span className="eyebrow">{r.found}</span>
            <h1 id="product-title" tabIndex={-1} dir="auto">
              {name}
            </h1>
            {meta ? <p className="productMeta">{meta}</p> : null}
            {product.code ? (
              <p className="productMeta">{fill(r.barcode, { code: <span dir="ltr">{product.code}</span> })}</p>
            ) : null}
          </div>
        </header>

        <p className="productNotAdvice">
          <Info size={16} aria-hidden /> {r.notAdvice}
        </p>

        {product.ingredientCount === 0 ? (
          <div className="productEmpty" role="status">
            <h2>{r.noIngredientsTitle}</h2>
            <p>{r.noIngredients}</p>
          </div>
        ) : product.matches.length === 0 ? (
          <div className="productEmpty" role="status">
            <h2>{r.noneDescribedTitle}</h2>
            <p>{format(partial ? partial.noneDescribed : r.noneDescribed, { count: product.ingredientCount })}</p>
          </div>
        ) : (
          <>
            <h2 className="productSection">{r.helpsTitle}</h2>
            <ul className="benefitList">
              {summary.map(({ benefit, from }) => (
                <li key={benefit}>
                  <b>{t.benefits[benefit]}</b>
                  <span>{join(from.map((key) => t.ingredients[key]))}</span>
                </li>
              ))}
            </ul>

            <h2 className="productSection">{r.ingredientsTitle}</h2>
            <ul className="ingredientList">
              {product.matches.map((match) => (
                <li key={match.key}>
                  <b>{t.ingredients[match.key]}</b>
                  <span className="ingredientListed">
                    {fill(partial ? partial.listedAs : r.listedAs, { name: <span dir="auto">{match.asListed}</span> })}
                  </span>
                  <span>{format(r.usedFor, { benefits: join(match.benefits.map((b) => t.benefits[b])) })}</span>
                </li>
              ))}
            </ul>
            <p className="muted small">{r.amountNote}</p>
          </>
        )}
        {partial ? <p className="muted small">{partial.note}</p> : null}

        {product.ingredientsText ? (
          <details className="productDetails">
            <summary>{partial ? partial.title : r.fullList}</summary>
            <p dir="auto">{product.ingredientsText}</p>
          </details>
        ) : null}

        {sources.length ? (
          <details className="productDetails">
            <summary>{r.sources}</summary>
            <ol dir="ltr" lang="en">
              {sources.map((s) => (
                <li key={s.url}>
                  <a href={s.url} target="_blank" rel="noopener noreferrer" className="inlineLink">
                    {s.label}
                  </a>
                </li>
              ))}
            </ol>
          </details>
        ) : null}

        {dataSources.map((source) => (
          <SourceLine key={source.id} source={source} />
        ))}
        <p className="fine productAttribution">
          <EdaLink />
        </p>
      </section>

      <div className="actions productActions">
        <a className="btn btn-primary" href={bookingLink(locale)}>
          <CalendarDays size={18} aria-hidden /> {r.book}
        </a>
        <button type="button" className="btn btn-ghost" onClick={onAnother}>
          <ScanBarcode size={18} aria-hidden /> {r.another}
        </button>
      </div>
    </article>
  );
}
