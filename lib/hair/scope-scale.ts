/**
 * Real size of a microscope photo.
 *
 * Without the width of the photographed area in millimetres, the engine can
 * only give photo pixels. A Dino-Lite shows its magnification on the focus
 * dial, and the maker publishes the area seen at each number, so the doctor
 * only has to pick the number.
 *
 * Widths are from the maker's table for the AM3111 (640 × 480), the model
 * listed today in place of the AM2111 the clinic has; no table for the AM2111
 * itself was found (checked 2026-12-27). They are rounded to whole
 * millimetres and hold only with the tip touching the skin. A photo of a
 * ruler gives the exact width, entered as "other".
 * https://www.dino-lite.eu/en/products/microscopes/basic/am3111
 */
export const DINO_ZOOMS = [
  { zoom: 20, mm: 20 },
  { zoom: 30, mm: 13 },
  { zoom: 40, mm: 10 },
  { zoom: 50, mm: 8 },
  { zoom: 200, mm: 2 },
] as const;

export const isDinoLite = (label: string | null | undefined): boolean => /dino[\s-]?lite/i.test(label ?? '');

export function mmForZoom(zoom: number | null): number | null {
  return DINO_ZOOMS.find((z) => z.zoom === zoom)?.mm ?? null;
}

export function zoomForMm(mm: number | null): number | null {
  return DINO_ZOOMS.find((z) => z.mm === mm)?.zoom ?? null;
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
