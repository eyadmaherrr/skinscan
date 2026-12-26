'use client';

import { Maximize2, Minus, Plus } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import { mediaUrl, useTr } from './client';

/**
 * Zoom/pan image viewer with the analysis overlay (SVG in image pixels).
 * Used for review (with editing) and for comparisons (two synced viewers).
 * View state is resolution-independent: zoom (1 = fit) and the image point
 * at the centre (fractions), so two images of different sizes stay in step.
 */

export interface Detection {
  id: string;
  kind: 'follicle' | 'shaft' | 'unit' | 'finding' | 'annotation';
  geometry: { type: 'point'; x: number; y: number; r: number } | { type: 'polyline'; points: { x: number; y: number }[] } | { type: 'rect'; x: number; y: number; w: number; h: number };
  attrs: Record<string, string | number | boolean | null>;
  confidence: number | null;
  origin: 'ai' | 'doctor';
}

export type Layer = 'follicle' | 'shaft' | 'unit' | 'finding' | 'annotation';
export interface View {
  zoom: number;
  cx: number;
  cy: number;
}
export const FIT: View = { zoom: 1, cx: 0.5, cy: 0.5 };
export type AddMode = 'none' | 'follicle' | 'shaft' | 'unit' | 'annotation';

export const LAYER_COLORS: Record<string, string> = {
  'shaft-thin': '#ff8a3d',
  'shaft-intermediate': '#ffd23f',
  'shaft-thick': '#3ddc84',
  shaft: '#ffd23f',
  'follicle-dark': '#ff4d6d',
  'follicle-yellow': '#f5c518',
  'follicle-empty': '#c77dff',
  follicle: '#4cc9f0',
  unit: '#4cc9f0',
  finding: '#ff5c5c',
  annotation: '#ff6bd6',
  doctor: '#00e5ff',
};

function colorOf(d: Detection): string {
  if (d.origin === 'doctor' && d.kind !== 'annotation') return LAYER_COLORS.doctor;
  if (d.kind === 'shaft') return LAYER_COLORS[`shaft-${d.attrs.category}`] ?? LAYER_COLORS.shaft;
  if (d.kind === 'follicle') {
    if (d.attrs.withHair === false) return LAYER_COLORS['follicle-empty'];
    return LAYER_COLORS[`follicle-${d.attrs.type}`] ?? LAYER_COLORS.follicle;
  }
  return LAYER_COLORS[d.kind] ?? '#fff';
}

interface Props {
  imageId: string;
  width: number;
  height: number;
  variant?: 'processed' | 'thumb';
  detections?: Detection[];
  layers?: Set<Layer>;
  highlight?: Set<string>;
  selected?: string | null;
  onSelect?: (id: string | null) => void;
  addMode?: AddMode;
  onAdd?: (kind: Exclude<AddMode, 'none'>, geometry: Detection['geometry']) => void;
  view?: View;
  onView?: (v: View) => void;
  /** Display rotation only (comparisons). */
  rotate?: 0 | 90 | 180 | 270;
  caption?: ReactNode;
  tall?: boolean;
  /** Inside a page the reader scrolls: the wheel and a one-finger swipe move the page, not the photo (Ctrl + wheel still zooms). */
  inPage?: boolean;
  /** Draws instead of the plain image (difference view). */
  canvas?: ReactNode;
  opacity?: number;
}

export default function ImageViewer(props: Props) {
  const { tr } = useTr();
  const { imageId, width: w, height: h, detections = [], layers, highlight, selected, onSelect, addMode = 'none', onAdd, rotate = 0 } = props;
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ cw: 0, ch: 0 });
  const [own, setOwn] = useState<View>(FIT);
  const view = props.view ?? own;
  const setView = useCallback((v: View) => (props.onView ? props.onView(v) : setOwn(v)), [props]);
  const [draft, setDraft] = useState<{ x: number; y: number }[]>([]);
  const drag = useRef<{ x: number; y: number; view: View; moved: boolean } | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ cw: el.clientWidth, ch: el.clientHeight }));
    ro.observe(el);
    setSize({ cw: el.clientWidth, ch: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // A new tool or image drops the half-drawn hair.
  const draftKey = `${addMode}:${imageId}`;
  const [draftFor, setDraftFor] = useState(draftKey);
  if (draftFor !== draftKey) {
    setDraftFor(draftKey);
    setDraft([]);
  }

  const swapped = rotate === 90 || rotate === 270;
  const ew = swapped ? h : w;
  const eh = swapped ? w : h;
  const fit = size.cw && size.ch ? Math.min(size.cw / ew, size.ch / eh) : 0;
  const scale = fit * view.zoom;
  const tx = size.cw / 2 - view.cx * ew * scale;
  const ty = size.ch / 2 - view.cy * eh * scale;

  const clampView = (v: View): View => ({ zoom: Math.min(12, Math.max(1, v.zoom)), cx: Math.min(1, Math.max(0, v.cx)), cy: Math.min(1, Math.max(0, v.cy)) });

  const zoomAt = (factor: number, mx = size.cw / 2, my = size.ch / 2) => {
    const s2 = fit * Math.min(12, Math.max(1, view.zoom * factor));
    const px = (mx - tx) / scale;
    const py = (my - ty) / scale;
    const tx2 = mx - px * s2;
    const ty2 = my - py * s2;
    setView(clampView({ zoom: s2 / fit, cx: (size.cw / 2 - tx2) / (ew * s2), cy: (size.ch / 2 - ty2) / (eh * s2) }));
  };

  // Wheel zoom (non-passive so the page does not scroll).
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (props.inPage && !e.ctrlKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  const toImage = (clientX: number, clientY: number) => {
    const r = box.current!.getBoundingClientRect();
    // Editing happens only without display rotation.
    return { x: (clientX - r.left - tx) / scale, y: (clientY - r.top - ty) / scale };
  };

  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, view, moved: false };
  };
  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true;
    if (d.moved && scale) setView(clampView({ zoom: d.view.zoom, cx: d.view.cx - dx / (ew * scale), cy: d.view.cy - dy / (eh * scale) }));
  };
  const onUp = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.moved || rotate) return;
    const p = toImage(e.clientX, e.clientY);
    if (p.x < 0 || p.y < 0 || p.x > w || p.y > h) return;
    if (addMode === 'follicle' || addMode === 'unit' || addMode === 'annotation') {
      onAdd?.(addMode, { type: 'point', x: Math.round(p.x), y: Math.round(p.y), r: addMode === 'unit' ? 14 : 8 });
      return;
    }
    if (addMode === 'shaft') {
      setDraft((cur) => [...cur, { x: Math.round(p.x), y: Math.round(p.y) }]);
      return;
    }
    // Select the nearest detection under the click.
    if (onSelect) {
      const tol = 10 / scale;
      let best: { id: string; dist: number } | null = null;
      for (const det of detections) {
        if (layers && !layers.has(det.kind)) continue;
        const dist = distanceTo(det, p);
        if (dist <= tol + (det.geometry.type === 'point' ? det.geometry.r : 0) && (!best || dist < best.dist)) best = { id: det.id, dist };
      }
      onSelect(best?.id ?? null);
    }
  };

  const finishShaft = () => {
    if (draft.length >= 2) onAdd?.('shaft', { type: 'polyline', points: draft });
    setDraft([]);
  };

  const shown = detections.filter((d) => !layers || layers.has(d.kind));

  return (
    <div>
      <div
        ref={box}
        className={`hair-viewer${props.tall ? ' tall' : ''}`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => (drag.current = null)}
        style={{ cursor: addMode !== 'none' ? 'crosshair' : 'grab', touchAction: props.inPage && view.zoom <= 1 ? 'pan-y' : undefined }}
        aria-label={tr('Image viewer: drag to move, scroll to zoom', 'عارض الصورة: اسحب للتحريك، ومرّر للتكبير')}
        role="img"
      >
        {props.caption && <span className="caption">{props.caption}</span>}
        {fit > 0 && (
          <div className="stage" style={{ width: ew, height: eh, transform: `translate(${tx}px, ${ty}px) scale(${scale})` }}>
            <div style={{ width: w, height: h, transformOrigin: '0 0', transform: rotateTransform(rotate, w, h), opacity: props.opacity ?? 1, position: 'relative' }}>
              {props.canvas ?? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={mediaUrl(imageId, props.variant ?? 'processed')} width={w} height={h} alt="" draggable={false} />
              )}
              {(shown.length > 0 || draft.length > 0) && (
                <svg className="overlay" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden>
                  {shown.map((d) => (
                    <Shape key={d.id} d={d} sel={selected === d.id} hi={highlight?.has(d.id) ?? false} sw={2 / (scale || 1)} />
                  ))}
                  {draft.length > 0 && (
                    <polyline points={draft.map((p) => `${p.x},${p.y}`).join(' ')} className="ov-shaft" stroke={LAYER_COLORS.doctor} strokeWidth={2.5 / (scale || 1)} strokeDasharray={`${6 / (scale || 1)} ${4 / (scale || 1)}`} />
                  )}
                </svg>
              )}
            </div>
          </div>
        )}
        <div className="zoombar" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
          {addMode === 'shaft' && draft.length > 0 && (
            <button type="button" onClick={finishShaft} style={{ paddingInline: 10 }}>
              {tr('Finish hair', 'إنهاء الشعرة')} ({draft.length})
            </button>
          )}
          <button type="button" onClick={() => zoomAt(1 / 1.4)} aria-label={tr('Zoom out', 'تصغير')}>
            <Minus size={16} />
          </button>
          <button type="button" onClick={() => setView(FIT)} aria-label={tr('Fit', 'ملاءمة')}>
            <Maximize2 size={15} />
          </button>
          <button type="button" onClick={() => zoomAt(1.4)} aria-label={tr('Zoom in', 'تكبير')}>
            <Plus size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}

function rotateTransform(rotate: number, w: number, h: number) {
  if (rotate === 90) return `translate(${h}px, 0) rotate(90deg)`;
  if (rotate === 180) return `translate(${w}px, ${h}px) rotate(180deg)`;
  if (rotate === 270) return `translate(0, ${w}px) rotate(270deg)`;
  return undefined;
}

function Shape({ d, sel, hi, sw }: { d: Detection; sel: boolean; hi: boolean; sw: number }) {
  const color = colorOf(d);
  const width = sel || hi ? sw * 2.2 : sw;
  const cls = sel ? 'ov-sel' : undefined;
  const dash = d.origin === 'doctor' ? `${sw * 4} ${sw * 2}` : undefined;
  const g = d.geometry;
  if (g.type === 'polyline')
    return <polyline className={`ov-shaft ${cls ?? ''}`} points={g.points.map((p) => `${p.x},${p.y}`).join(' ')} stroke={color} strokeWidth={width} strokeDasharray={dash} opacity={0.9} />;
  if (g.type === 'rect')
    return <rect className={cls} x={g.x} y={g.y} width={g.w} height={g.h} fill="none" stroke={color} strokeWidth={width} strokeDasharray={dash ?? `${sw * 5} ${sw * 3}`} />;
  if (d.kind === 'unit')
    return (
      <g className={cls}>
        <circle cx={g.x} cy={g.y} r={Math.max(g.r * 1.6, 12)} fill="none" stroke={color} strokeWidth={width} strokeDasharray={dash} />
        {d.attrs.hairs ? (
          <text x={g.x} y={g.y - Math.max(g.r * 1.6, 12) - 3} fill={color} fontSize={Math.max(14, sw * 9)} fontWeight={700} textAnchor="middle">
            {String(d.attrs.hairs)}
          </text>
        ) : null}
      </g>
    );
  if (d.kind === 'annotation')
    return (
      <g className={cls}>
        <circle cx={g.x} cy={g.y} r={Math.max(g.r, 6)} fill="none" stroke={color} strokeWidth={width} />
        {d.attrs.label ? (
          <text x={g.x + g.r + 4} y={g.y + 4} fill={color} fontSize={Math.max(14, sw * 8)}>
            {String(d.attrs.label)}
          </text>
        ) : null}
      </g>
    );
  return <circle className={`ov-follicle ${cls ?? ''}`} cx={g.x} cy={g.y} r={Math.max(g.r, 3)} stroke={color} strokeWidth={width} strokeDasharray={dash} />;
}

function distanceTo(d: Detection, p: { x: number; y: number }): number {
  const g = d.geometry;
  if (g.type === 'point') return Math.max(0, Math.hypot(g.x - p.x, g.y - p.y) - g.r);
  if (g.type === 'rect') {
    const inside = p.x >= g.x && p.x <= g.x + g.w && p.y >= g.y && p.y <= g.y + g.h;
    if (!inside) return Infinity;
    return Math.min(p.x - g.x, g.x + g.w - p.x, p.y - g.y, g.y + g.h - p.y);
  }
  let best = Infinity;
  for (let i = 1; i < g.points.length; i++) best = Math.min(best, segDist(p, g.points[i - 1], g.points[i]));
  return best;
}

function segDist(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
