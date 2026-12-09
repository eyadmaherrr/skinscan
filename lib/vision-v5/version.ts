/**
 * Dr Maher Vision AI v5 — identity of the analysis engine.
 *
 * v5 is a new engine, written from scratch (December 2026). It does not reuse
 * the v4 measurement code: skin colour is separated into melanin and
 * hemoglobin with an optical-density model, surface relief is read from the
 * shading layer that model leaves behind, and shine from the specular part
 * of a dichromatic reflection model. The open-source models it runs are
 * listed in docs/AI_SOURCES.md.
 */

export const ENGINE_V5 = 'Dr Maher Vision AI v5.5';
/**
 * 5.5 (December 2026): the guided face scan sends the front and both sides
 * of the face; multiview.ts combines them. A single photo (upload) is
 * analysed exactly as in 5.0.0.
 */
export const METHODOLOGY_V5 = '5.5.0';
