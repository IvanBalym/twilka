import * as THREE from "three";
import type { WorldChunk, WorldIndex } from "@twilka/shared";
import { BED, nodeMaterial } from "./flora/pave";

const SKIRT = 2.5;

/** height grid of a chunk; lod 2 takes every other node. Materials live in textures (flora/looks.ts), not in vertices */
export function buildTerrain(c: WorldChunk, lod: 1 | 2, index: WorldIndex): THREE.BufferGeometry[] {
  const res = index.res, paved = index.groundOrder.map((id) => !!index.materials[id].pave);
  // the bed of a pavement lies lower: stones (flora/pave.ts) rise back to the walking height
  const bed = (i: number, j: number) => { let s = 0; for (const [a, b] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) if (paved[nodeMaterial(c, i + a, j + b)]) s++; return (BED * s) / 5; };
  const n = c.n, m = Math.floor((n - 1) / lod) + 1, pos = new Float32Array((m * m + 4 * m) * 3);
  let v = 0;
  for (let j = 0; j < m; j++)
    for (let i = 0; i < m; i++, v++) pos.set([c.x + i * lod * res, c.heights[j * lod * n + i * lod] / 100 - bed(i * lod, j * lod), c.z + j * lod * res], v * 3);
  // four quarters share the vertices: what is off the screen is not sent to the GPU
  const quarters: number[][] = [[], [], [], []], mid = (m - 1) / 2, of = (i: number, j: number) => quarters[(i >= mid ? 1 : 0) + (j >= mid ? 2 : 0)];
  for (let j = 0; j < m - 1; j++)
    for (let i = 0; i < m - 1; i++) {
      const idx = of(i, j), a = j * m + i, b = a + 1, d = a + m, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  // skirts: the chunk border copied downwards hides gaps between levels of detail
  const line = (f: (k: number) => number) => Array.from({ length: m }, (_, k) => f(k));
  const edges = [line((i) => i), line((i) => (m - 1) * m + i), line((j) => j * m), line((j) => j * m + m - 1)];
  for (const edge of edges) {
    const start = v;
    for (const s of edge) pos.set([pos[s * 3], pos[s * 3 + 1] - SKIRT, pos[s * 3 + 2]], v++ * 3);
    for (let k = 0; k < m - 1; k++) {
      const a = edge[k], b = edge[k + 1], idx = of(Math.min(a % m, b % m), Math.min((a / m) | 0, (b / m) | 0)), sa = start + k, sb = sa + 1;
      idx.push(a, b, sa, b, sb, sa, a, sa, b, b, sa, sb); // both sides
    }
  }
  const position = new THREE.BufferAttribute(pos, 3);
  // normals from heights: skirts don't tilt the border, so no seam between chunks
  const nrm = new Float32Array(pos.length), h = (i: number, j: number) => c.heights[Math.max(0, Math.min(n - 1, j)) * n + Math.max(0, Math.min(n - 1, i))] / 100;
  const t = new THREE.Vector3();
  for (let j = 0; j < m; j++)
    for (let i = 0; i < m; i++) {
      const a = i * lod, b = j * lod, x0 = Math.max(0, a - 1), x1 = Math.min(n - 1, a + 1), z0 = Math.max(0, b - 1), z1 = Math.min(n - 1, b + 1);
      t.set((h(x0, b) - h(x1, b)) / ((x1 - x0) * res), 1, (h(a, z0) - h(a, z1)) / ((z1 - z0) * res)).normalize().toArray(nrm, (j * m + i) * 3);
    }
  let s = m * m;
  for (const edge of edges) for (const q of edge) nrm.copyWithin(s++ * 3, q * 3, q * 3 + 3);
  const normal = new THREE.BufferAttribute(nrm, 3), size = index.chunkSize / 2;
  return quarters.map((idx, q) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", position);
    g.setAttribute("normal", normal);
    g.setIndex(idx);
    let lo = Infinity, hi = -Infinity;
    for (const k of idx) { const y = pos[k * 3 + 1]; if (y < lo) lo = y; if (y > hi) hi = y; }
    const center = new THREE.Vector3(c.x + size * ((q & 1) + 0.5), (lo + hi) / 2, c.z + size * ((q >> 1) + 0.5));
    g.boundingSphere = new THREE.Sphere(center, Math.hypot(size / 2, size / 2, (hi - lo) / 2) + 0.1);
    return g;
  });
}
