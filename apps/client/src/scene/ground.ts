/**
 * Высота земли под точкой — общая для юнитов, лута, эффектов и камеры.
 * В подземельях (старые зоны) — 0, в открытом мире — из загруженных чанков.
 */
let provider: (x: number, z: number) => number = () => 0;

export function groundY(x: number, z: number) {
  return provider(x, z);
}

export function setGroundProvider(fn: ((x: number, z: number) => number) | null) {
  provider = fn ?? (() => 0);
}
