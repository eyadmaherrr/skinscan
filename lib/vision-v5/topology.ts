/**
 * Indices into MediaPipe Face Mesh V2's 478 landmarks used by v5.
 * "A" is the eye/side on the left of the image (the person's right),
 * "B" the one on the right of the image.
 */

export const IRIS_A = 468;
export const IRIS_B = 473;
export const IRIS_RING_A = [469, 470, 471, 472] as const;
export const IRIS_RING_B = [474, 475, 476, 477] as const;

/** Eye outlines, outer corner first, along the lower lid to the inner corner, then back along the upper lid. */
export const EYE_A = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246] as const;
export const EYE_B = [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466] as const;
export const LOWER_LID_A = [33, 7, 163, 144, 145, 153, 154, 155, 133] as const;
export const LOWER_LID_B = [263, 249, 390, 373, 374, 380, 381, 382, 362] as const;
export const EYE_OUTER_A = 33;
export const EYE_INNER_A = 133;
export const EYE_OUTER_B = 263;
export const EYE_INNER_B = 362;
/** Upper / lower lid midpoints (eye opening). */
export const LID_TOP_A = 159;
export const LID_BOTTOM_A = 145;
export const LID_TOP_B = 386;
export const LID_BOTTOM_B = 374;

export const BROW_A = [70, 63, 105, 66, 107, 55, 65, 52, 53, 46] as const;
export const BROW_B = [300, 293, 334, 296, 336, 285, 295, 282, 283, 276] as const;
export const BROW_UPPER_A = [70, 63, 105, 66, 107] as const;
export const BROW_UPPER_B = [300, 293, 334, 296, 336] as const;

export const LIPS_OUTER = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185] as const;
export const MOUTH_CORNER_A = 61;
export const MOUTH_CORNER_B = 291;
export const UPPER_LIP_TOP = 0;
export const LOWER_LIP_BOTTOM = 17;
export const INNER_LIP_TOP = 13;
export const INNER_LIP_BOTTOM = 14;

/** Face silhouette, clockwise from the top of the forehead. */
export const FACE_OVAL = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93,
  234, 127, 162, 21, 54, 103, 67, 109,
] as const;

export const FOREHEAD_TOP = 10;
export const NOSE_BRIDGE = 6;
export const NOSE_ROOT = 168;
export const NOSE_TIP = 1;
export const SUBNASALE = 2;
export const ALA_A = 129;
export const ALA_B = 358;
/** Strip along the base of the nose containing both nostril openings. */
export const NOSTRILS = [64, 98, 97, 2, 326, 327, 294, 331, 94, 102] as const;
export const CHIN_BOTTOM = 152;
export const CHEEK_EDGE_A = 234;
export const CHEEK_EDGE_B = 454;
