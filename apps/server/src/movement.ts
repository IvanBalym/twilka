import { isFree, MOVE_TOLERANCE_ABS, MOVE_TOLERANCE_MULT, type ZoneDef } from "@twilka/shared";

/**
 * Проверка позиции, присланной клиентом.
 *
 * У каждого игрока есть «бюджет пути»: он пополняется со скоростью moveSpeed × допуск
 * и ограничен сверху запасом примерно на полсекунды (сглаживает рывки сети).
 * Каждый принятый шаг тратит бюджет на свою длину. Поэтому частые сообщения
 * не дают двигаться быстрее — в отличие от старого фиксированного допуска на каждое сообщение.
 * Кроме того, проверяется весь отрезок пути, а не только конечная точка: сквозь деревья не пройти.
 */
export interface MoveState {
  x: number;
  z: number;
  /** оставшийся бюджет пути, в единицах мира */
  moveBudget: number;
  lastMoveAt: number;
}

/** Запас бюджета: сколько секунд движения можно «накопить» стоя на месте */
export const MOVE_BURST_SEC = 0.5;
/** Шаг проверки отрезка пути на препятствия */
const PATH_STEP = 0.2;

export function moveBudgetCap(speed: number): number {
  return speed * MOVE_TOLERANCE_MULT * MOVE_BURST_SEC + MOVE_TOLERANCE_ABS;
}

/** Свободен ли весь отрезок (x0,z0) → (x1,z1) */
export function pathFree(zone: ZoneDef, x0: number, z0: number, x1: number, z1: number): boolean {
  const d = Math.hypot(x1 - x0, z1 - z0);
  const steps = Math.max(1, Math.ceil(d / PATH_STEP));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (!isFree(zone, x0 + (x1 - x0) * t, z0 + (z1 - z0) * t)) return false;
  }
  return true;
}

export type MoveResult = "accepted" | "rejected" | "ignored";

/**
 * Применить присланную позицию к состоянию. Возвращает:
 * - accepted — позиция принята;
 * - rejected — слишком далеко или сквозь препятствие, клиента нужно поправить;
 * - ignored — позиция не изменилась (или пришли не числа).
 */
export function applyClientMove(zone: ZoneDef, s: MoveState, mx: unknown, mz: unknown, speed: number, now: number): MoveResult {
  const elapsed = Math.max(0, Math.min(1, (now - s.lastMoveAt) / 1000));
  s.lastMoveAt = now;
  s.moveBudget = Math.min(moveBudgetCap(speed), s.moveBudget + speed * MOVE_TOLERANCE_MULT * elapsed);

  if (typeof mx !== "number" || typeof mz !== "number" || !Number.isFinite(mx) || !Number.isFinite(mz)) return "ignored";
  const d = Math.hypot(mx - s.x, mz - s.z);
  if (d <= 0.01) return "ignored";
  if (d > s.moveBudget || !pathFree(zone, s.x, s.z, mx, mz)) return d > 0.05 ? "rejected" : "ignored";
  s.moveBudget -= d;
  s.x = mx;
  s.z = mz;
  return "accepted";
}
