/**
 * Real size of a microscope photo.
 *
 * Without the width of the photographed area in millimetres, the engine can
 * only give photo pixels. A Dino-Lite shows its magnification on the focus
 * dial, and in focus the dial often stops between the printed numbers, so the
 * doctor types whatever number it shows.
 *
 * Width = 400 / number. That is the maker's table for the AM3111 (640 × 480),
 * the model listed today in place of the AM2111 the clinic has: 20× → 20 mm,
 * 30× → 13, 40× → 10, 50× → 8, 200× → 2. No table for the AM2111 itself was
 * found (checked 2026-12-27). It holds only with the tip touching the skin. A
 * photo of a ruler gives the exact width, entered in millimetres.
 * https://www.dino-lite.eu/en/products/microscopes/basic/am3111
 */
const MM_AT_1X = 400;
export const ZOOM_MIN = 10;
export const ZOOM_MAX = 300;

export const isDinoLite = (label: string | null | undefined): boolean => /dino[\s-]?lite/i.test(label ?? '');

/** Photo width in mm for the number on the dial; null when that is not a number the dial can show. */
export function mmForZoom(zoom: number | null): number | null {
  if (zoom === null || !(zoom >= ZOOM_MIN && zoom <= ZOOM_MAX)) return null;
  return Math.round((MM_AT_1X / zoom) * 1000) / 1000;
}

/** The whole dial number that gives this width, or null when the width was entered some other way. */
export function zoomForMm(mm: number | null): number | null {
  if (!mm) return null;
  const zoom = Math.round(MM_AT_1X / mm);
  const back = mmForZoom(zoom);
  return back !== null && Math.abs(back - mm) < 0.0006 ? zoom : null;
}

/** A typed number: Arabic digits, a decimal comma and a trailing × are fine. Null when it is not a number. */
export function typedNumber(text: string): number | null {
  const t = text
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[,٫]/g, '.')
    .replace(/[×xX\s]/g, '');
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}

// Cameras that are not a scope: the laptop's own, IR, phone links, virtual.
const NOT_SCOPE = /integrated|built-?in|facetime|front|rear|back camera|\bir\b|infrared|windows studio|virtual|obs|droidcam|phone link|continuity/i;

/**
 * The camera to open: a Dino-Lite when one is plugged in, else the one used
 * last, else the first that is not the computer's own. The Dino-Lite goes
 * before the last one used, so a clinic that changed microscopes does not stay
 * on the old one.
 */
export function chooseScope<T extends { deviceId: string; label: string }>(list: T[], saved: string | null): T | undefined {
  const last = list.find((d) => d.deviceId === saved);
  if (last && isDinoLite(last.label)) return last;
  return list.find((d) => isDinoLite(d.label)) ?? last ?? list.find((d) => d.label && !NOT_SCOPE.test(d.label));
}
