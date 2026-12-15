import type { Baked } from "./bake";
import type { ChunkStat } from "./output";

export interface Issue {
  level: "error" | "warn";
  text: string;
}

export const BUDGET = {
  /** треугольники в окне 2×2 чанка (≈ то, что видит камера) */
  windowTris: 250_000,
  chunkGzBytes: 60 * 1024,
  doodadsPerChunk: 1200,
};

/** Достижимость, бюджеты, конфликты */
export function validate(b: Baked, stats: ChunkStat[]): Issue[] {
  const issues: Issue[] = b.warnings.map((w) => ({ level: "warn" as const, text: w }));
  const cw = b.nx - 1;
  const ch = b.nz - 1;
  const cell = (x: number, z: number) => [Math.floor((x - b.ox) / b.res), Math.floor((z - b.oz) / b.res)] as const;

  // BFS от первой точки появления игрока
  const start = b.objects.playerSpawns[0];
  if (!start) issues.push({ level: "error", text: "нет player_spawn" });
  const seen = new Uint8Array(cw * ch);
  if (start) {
    const [si, sj] = cell(start.x, start.z);
    if (!b.nav[sj * cw + si]) issues.push({ level: "error", text: `player_spawn ${start.id} стоит в непроходимом месте` });
    const q = new Int32Array(cw * ch);
    let head = 0, tail = 0;
    q[tail++] = sj * cw + si;
    seen[sj * cw + si] = 1;
    while (head < tail) {
      const k = q[head++];
      const i = k % cw, j = (k / cw) | 0;
      const nb = [i > 0 ? k - 1 : -1, i < cw - 1 ? k + 1 : -1, j > 0 ? k - cw : -1, j < ch - 1 ? k + cw : -1];
      for (const n of nb) if (n >= 0 && !seen[n] && b.nav[n]) { seen[n] = 1; q[tail++] = n; }
    }
    const reachableNear = (x: number, z: number, r: number) => {
      const [ci, cj] = cell(x, z);
      const rr = Math.ceil(r / b.res);
      for (let dj = -rr; dj <= rr; dj++) for (let di = -rr; di <= rr; di++) {
        const i = ci + di, j = cj + dj;
        if (i >= 0 && j >= 0 && i < cw && j < ch && seen[j * cw + i]) return true;
      }
      return false;
    };
    for (const it of b.objects.interactables) if (!reachableNear(it.x, it.z, (it.radius ?? 2.5) - 0.3)) issues.push({ level: "error", text: `не дойти до ${it.type} «${it.id}» (${it.x}, ${it.z})` });
    for (const s of b.spawns) if (!reachableNear(s.x, s.z, 1)) issues.push({ level: "error", text: `не дойти до спавна ${s.mob} (${s.x.toFixed(1)}, ${s.z.toFixed(1)})` });
    for (const p of b.objects.playerSpawns) if (!reachableNear(p.x, p.z, 1)) issues.push({ level: "error", text: `не дойти до точки ${p.id}` });
    const walk = b.nav.reduce((a, f) => a + (f ? 1 : 0), 0);
    const reach = seen.reduce((a, f) => a + f, 0);
    if (walk - reach > walk * 0.15) issues.push({ level: "warn", text: `${(((walk - reach) / walk) * 100).toFixed(0)}% проходимой площади недостижимо (замкнутые плато/поляны)` });
  }

  for (const s of b.spawns) {
    const [i, j] = cell(s.x, s.z);
    if (b.nav[j * cw + i] !== 1) issues.push({ level: "warn", text: `спавн ${s.mob} в воде или в препятствии (${s.x.toFixed(1)}, ${s.z.toFixed(1)})` });
  }

  // бюджеты
  const grid = new Map(stats.map((s) => [`${s.ci}_${s.cj}`, s]));
  let worst = { tris: 0, at: "" };
  for (const s of stats) {
    let t = 0;
    for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) t += grid.get(`${s.ci + di}_${s.cj + dj}`)?.tris ?? 0;
    if (t > worst.tris) worst = { tris: t, at: s.id };
    if (s.gzBytes > BUDGET.chunkGzBytes) issues.push({ level: "warn", text: `чанк ${s.id}: ${(s.gzBytes / 1024).toFixed(0)} КБ (лимит ${BUDGET.chunkGzBytes / 1024})` });
    if (s.doodads > BUDGET.doodadsPerChunk) issues.push({ level: "warn", text: `чанк ${s.id}: ${s.doodads} декораций (лимит ${BUDGET.doodadsPerChunk})` });
  }
  if (worst.tris > BUDGET.windowTris)
    issues.push({ level: "warn", text: `окно 2×2 у чанка ${worst.at}: ${(worst.tris / 1000).toFixed(0)} тыс. треугольников (лимит ${BUDGET.windowTris / 1000} тыс.) — нужен LOD или реже лес` });
  return issues;
}

/** Что в точке — для отладки рецептов */
export function inspectAt(b: Baked, x: number, z: number) {
  const { model } = b;
  const i = Math.round((x - b.ox) / b.res);
  const j = Math.round((z - b.oz) / b.res);
  const k = j * b.nx + i;
  const nb = model.biomeIds.length;
  const nm = model.materialIds.length;
  const top = (arr: [string, number][]) => arr.filter(([, w]) => w > 0.01).sort((a, c) => c[1] - a[1]).slice(0, 4).map(([n, w]) => `${n} ${(w * 100).toFixed(0)}%`).join(", ");
  const cw = b.nx - 1;
  const nav = b.nav[Math.min(b.nz - 2, j) * cw + Math.min(cw - 1, i)];
  const near = b.doodads
    .map((d) => ({ d, dist: Math.hypot(d.x - x, d.z - z) }))
    .filter((o) => o.dist < 6)
    .sort((a, c) => a.dist - c.dist)
    .slice(0, 6)
    .map(({ d, dist }) => `${d.c}${d.solid ? "" : "(декор)"} ${dist.toFixed(1)} м [${d.id}]`);
  return [
    `точка (${x}, ${z}) — регион: ${model.regionAt(x, z)?.name ?? "—"}`,
    `высота ${b.height[k].toFixed(2)} м, уклон ${b.slope[k].toFixed(0)}°, уровень утёса ${model.cliffLevel(x, z)}, вода ${b.water[k] > 0 ? b.water[k].toFixed(2) + " м" : "нет"}`,
    `до тропы ${b.pathDist[k].toFixed(1)} м, до утёса ${b.cliffDist[k].toFixed(1)} м, навигация: ${["стена", "проходимо", "мелководье"][nav]}`,
    `биомы: ${top(model.biomeIds.map((id, q) => [id, b.biome[k * nb + q]]))}`,
    `земля: ${top(model.materialIds.map((id, m) => [id, b.material[k * nm + m] / 255]))}`,
    `рядом: ${near.join("; ") || "ничего"}`,
  ].join("\n");
}
