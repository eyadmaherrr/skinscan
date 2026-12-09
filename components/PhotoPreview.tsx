/* eslint-disable @next/next/no-img-element -- local object URLs of the user's own photo; never uploaded to an image CDN */
'use client';

import { RefreshCw, ScanFace } from 'lucide-react';
import { useI18n } from './LocaleProvider';

interface Props {
  url: string;
  /** The face scan's photos of the head turned to each side (v5.5). */
  sideUrls?: string[];
  onAnalyze: () => void;
  onRetake: () => void;
}

export default function PhotoPreview({ url, sideUrls = [], onAnalyze, onRetake }: Props) {
  const { t } = useI18n();
  const multi = sideUrls.length > 0;
  return (
    <section className="stepCard glass" aria-labelledby="preview-title">
      <span className="eyebrow">{t.preview.step}</span>
      <h2 id="preview-title">{multi ? t.preview.titleMulti : t.preview.title}</h2>
      <p className="muted">{multi ? t.preview.subMulti : t.preview.sub}</p>
      <div className="photoFrame">
        <img src={url} alt={t.preview.alt} />
      </div>
      {multi ? (
        <ul className="previewSides">
          {sideUrls.map((side) => (
            <li key={side}>
              <img src={side} alt={t.preview.sideAlt} />
            </li>
          ))}
        </ul>
      ) : null}
      <div className="actions">
        <button type="button" className="btn btn-primary" onClick={onAnalyze}>
          <ScanFace size={18} aria-hidden /> {t.preview.analyze}
        </button>
        <button type="button" className="btn btn-ghost" onClick={onRetake}>
          <RefreshCw size={17} aria-hidden /> {multi ? t.preview.anotherMulti : t.preview.another}
        </button>
      </div>
    </section>
  );
}
