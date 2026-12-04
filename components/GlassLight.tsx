'use client';

import { useEffect } from 'react';

/**
 * Liquid Glass pointer light: the glass card under a mouse pointer
 * catches a soft highlight that follows it (app/liquid-glass.css, ported from drmahermahmoud.com; reads
 * --lg-mx / --lg-my in the card's --glass background).
 *
 * Only for a real mouse, and not with reduced motion. One card at a
 * time, at most one style write per frame; nothing runs on touch.
 */
export default function GlassLight() {
  useEffect(() => {
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (!finePointer.matches || reducedMotion.matches) return;

    let card: HTMLElement | null = null;
    let frame = 0;
    let x = 0;
    let y = 0;

    const clear = () => {
      if (!card) return;
      card.style.removeProperty('--lg-mx');
      card.style.removeProperty('--lg-my');
      card = null;
    };

    const paint = () => {
      frame = 0;
      if (!card) return;
      const box = card.getBoundingClientRect();
      card.style.setProperty('--lg-mx', `${Math.round(x - box.left)}px`);
      card.style.setProperty('--lg-my', `${Math.round(y - box.top)}px`);
    };

    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>('.glass') : null;
      if (target !== card) {
        clear();
        card = target;
      }
      if (!card) return;
      x = event.clientX;
      y = event.clientY;
      if (!frame) frame = requestAnimationFrame(paint);
    };

    const root = document.documentElement;
    document.addEventListener('pointermove', onMove, { passive: true });
    root.addEventListener('mouseleave', clear);
    return () => {
      document.removeEventListener('pointermove', onMove);
      root.removeEventListener('mouseleave', clear);
      cancelAnimationFrame(frame);
      clear();
    };
  }, []);

  return null;
}
