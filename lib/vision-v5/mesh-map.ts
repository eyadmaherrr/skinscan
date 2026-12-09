/**
 * Dr Maher Vision AI v5.5 — linking the views of one scan.
 *
 * The 478 Face Mesh landmarks are the same skin points in every photo of a
 * scan, so a triangle mesh over them (Delaunay on the front view) gives:
 *  - how squarely each patch of skin faces the camera in each photo
 *    (the triangle's normal from the landmarks' x, y and depth), and
 *  - where a point found in one photo lies in another (same triangle, same
 *    barycentric coordinates).
 * Coordinates are canonical-frame pixels of each view (frame.ts).
 */

export interface ViewGeometry {
  /** x, y per landmark (canonical pixels). */
  pts: Float32Array;
  /** Depth per landmark, on the x scale (smaller = nearer the camera). */
  depth: Float32Array;
}

/** Triangles (index triples) with a positive signed area in the view they were built from. */
export type Triangles = Uint32Array;

// ---------------------------------------------------------------- Delaunay

/**
 * Delaunay triangulation (Bowyer–Watson) of 2D points. Returns index
 * triples with positive orientation ((b−a)×(c−a) > 0 in the given axes).
 */
export function delaunay(pts: Float32Array): Triangles {
  const n = pts.length / 2;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    minX = Math.min(minX, pts[i * 2]);
    maxX = Math.max(maxX, pts[i * 2]);
    minY = Math.min(minY, pts[i * 2 + 1]);
    maxY = Math.max(maxY, pts[i * 2 + 1]);
  }
  const span = Math.max(maxX - minX, maxY - minY, 1) * 20;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  // Points n, n+1, n+2 form a super-triangle containing every point.
  const X = new Float64Array(n + 3);
  const Y = new Float64Array(n + 3);
  for (let i = 0; i < n; i++) {
    X[i] = pts[i * 2];
    Y[i] = pts[i * 2 + 1];
  }
  X[n] = cx - span;
  Y[n] = cy - span;
  X[n + 1] = cx + span;
  Y[n + 1] = cy - span;
  X[n + 2] = cx;
  Y[n + 2] = cy + span;

  interface Tri {
    a: number;
    b: number;
    c: number;
    ux: number;
    uy: number;
    r2: number;
  }
  const make = (a: number, b: number, c: number): Tri => {
    const ax = X[a];
    const ay = Y[a];
    const bx = X[b];
    const by = Y[b];
    const qx = X[c];
    const qy = Y[c];
    const d = 2 * (ax * (by - qy) + bx * (qy - ay) + qx * (ay - by));
    const a2 = ax * ax + ay * ay;
    const b2 = bx * bx + by * by;
    const c2 = qx * qx + qy * qy;
    const ux = d === 0 ? ax : (a2 * (by - qy) + b2 * (qy - ay) + c2 * (ay - by)) / d;
    const uy = d === 0 ? ay : (a2 * (qx - bx) + b2 * (ax - qx) + c2 * (bx - ax)) / d;
    return { a, b, c, ux, uy, r2: d === 0 ? Infinity : (ax - ux) ** 2 + (ay - uy) ** 2 };
  };

  let tris: Tri[] = [make(n, n + 1, n + 2)];
  for (let p = 0; p < n; p++) {
    const px = X[p];
    const py = Y[p];
    const bad: Tri[] = [];
    const keep: Tri[] = [];
    for (const t of tris) {
      if ((px - t.ux) ** 2 + (py - t.uy) ** 2 < t.r2 * (1 - 1e-12)) bad.push(t);
      else keep.push(t);
    }
    // Boundary of the cavity: edges used by exactly one bad triangle.
    const edges = new Map<string, [number, number]>();
    for (const t of bad) {
      for (const [u, v] of [
        [t.a, t.b],
        [t.b, t.c],
        [t.c, t.a],
      ]) {
        const key = u < v ? `${u},${v}` : `${v},${u}`;
        if (edges.has(key)) edges.delete(key);
        else edges.set(key, [u, v]);
      }
    }
    for (const [u, v] of edges.values()) keep.push(make(u, v, p));
    tris = keep;
  }

  const out: number[] = [];
  for (const t of tris) {
    if (t.a >= n || t.b >= n || t.c >= n) continue;
    const area = (X[t.b] - X[t.a]) * (Y[t.c] - Y[t.a]) - (X[t.c] - X[t.a]) * (Y[t.b] - Y[t.a]);
    if (Math.abs(area) < 1e-9) continue;
    if (area > 0) out.push(t.a, t.b, t.c);
    else out.push(t.a, t.c, t.b);
  }
  return Uint32Array.from(out);
}

// ---------------------------------------------------------------- facing

/**
 * Per triangle: cosine of the angle between its surface normal and the
 * camera axis in this view (1 = facing the camera squarely, ≤ 0 = turned
 * away or hidden). A triangle facing the camera keeps the winding it had in
 * the front view; one turned away flips it.
 */
export function facing(view: ViewGeometry, tris: Triangles): Float32Array {
  const out = new Float32Array(tris.length / 3);
  const { pts, depth } = view;
  for (let t = 0; t < out.length; t++) {
    const a = tris[t * 3];
    const b = tris[t * 3 + 1];
    const c = tris[t * 3 + 2];
    const ux = pts[b * 2] - pts[a * 2];
    const uy = pts[b * 2 + 1] - pts[a * 2 + 1];
    const uz = depth[b] - depth[a];
    const vx = pts[c * 2] - pts[a * 2];
    const vy = pts[c * 2 + 1] - pts[a * 2 + 1];
    const vz = depth[c] - depth[a];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    out[t] = len > 0 ? nz / len : 0;
  }
  return out;
}

/**
 * How squarely each masked area faces the camera: area-weighted mean of
 * max(0, cos) over the triangles whose centre lies in the mask (canonical
 * pixels of this view, row-major w wide). NaN when no triangle falls inside.
 */
export function maskFacing(view: ViewGeometry, tris: Triangles, cos: Float32Array, mask: Uint8Array, w: number): number {
  const h = mask.length / w;
  let s = 0;
  let n = 0;
  for (let t = 0; t < cos.length; t++) {
    const a = tris[t * 3];
    const b = tris[t * 3 + 1];
    const c = tris[t * 3 + 2];
    const x = Math.floor((view.pts[a * 2] + view.pts[b * 2] + view.pts[c * 2]) / 3);
    const y = Math.floor((view.pts[a * 2 + 1] + view.pts[b * 2 + 1] + view.pts[c * 2 + 1]) / 3);
    if (x < 0 || y < 0 || x >= w || y >= h || !mask[y * w + x]) continue;
    // Triangle area in 3D (projected area / cos), so turned-away skin still counts by its real size.
    const ux = view.pts[b * 2] - view.pts[a * 2];
    const uy = view.pts[b * 2 + 1] - view.pts[a * 2 + 1];
    const vx = view.pts[c * 2] - view.pts[a * 2];
    const vy = view.pts[c * 2 + 1] - view.pts[a * 2 + 1];
    const projected = Math.abs(ux * vy - uy * vx) / 2;
    const area = projected / Math.max(0.2, Math.abs(cos[t]));
    s += area * Math.max(0, cos[t]);
    n += area;
  }
  return n > 0 ? s / n : NaN;
}

// ---------------------------------------------------------------- mapping

export interface Located {
  triangle: number;
  /** Barycentric weights of the triangle's corners. */
  u: number;
  v: number;
  w: number;
}

/**
 * The triangle containing (x, y) in a view, among the triangles that face
 * the camera there (cos ≥ minCos), so folded-over skin is never used.
 */
export function locate(view: ViewGeometry, tris: Triangles, cos: Float32Array, x: number, y: number, minCos = 0.15): Located | null {
  const { pts } = view;
  let best: Located | null = null;
  let bestCos = -Infinity;
  for (let t = 0; t < cos.length; t++) {
    if (cos[t] < minCos) continue;
    const a = tris[t * 3];
    const b = tris[t * 3 + 1];
    const c = tris[t * 3 + 2];
    const ax = pts[a * 2];
    const ay = pts[a * 2 + 1];
    const bx = pts[b * 2];
    const by = pts[b * 2 + 1];
    const cx = pts[c * 2];
    const cy = pts[c * 2 + 1];
    const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(d) < 1e-9) continue;
    const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d;
    const v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
    const w = 1 - u - v;
    const eps = -1e-6;
    if (u < eps || v < eps || w < eps) continue;
    // Where triangles overlap on the photo (a nose edge), take the one facing the camera most.
    if (cos[t] > bestCos) {
      bestCos = cos[t];
      best = { triangle: t, u, v, w };
    }
  }
  return best;
}

/** The same skin point in another view. */
export function project(loc: Located, tris: Triangles, to: ViewGeometry): [number, number] {
  const a = tris[loc.triangle * 3];
  const b = tris[loc.triangle * 3 + 1];
  const c = tris[loc.triangle * 3 + 2];
  return [
    loc.u * to.pts[a * 2] + loc.v * to.pts[b * 2] + loc.w * to.pts[c * 2],
    loc.u * to.pts[a * 2 + 1] + loc.v * to.pts[b * 2 + 1] + loc.w * to.pts[c * 2 + 1],
  ];
}

/** Local length scale between two views at a triangle (target px per source px). */
export function triangleScale(tris: Triangles, t: number, from: ViewGeometry, to: ViewGeometry): number {
  const a = tris[t * 3];
  const b = tris[t * 3 + 1];
  const c = tris[t * 3 + 2];
  const area = (v: ViewGeometry) =>
    Math.abs((v.pts[b * 2] - v.pts[a * 2]) * (v.pts[c * 2 + 1] - v.pts[a * 2 + 1]) - (v.pts[c * 2] - v.pts[a * 2]) * (v.pts[b * 2 + 1] - v.pts[a * 2 + 1]));
  const af = area(from);
  return af > 0 ? Math.sqrt(area(to) / af) : 1;
}
