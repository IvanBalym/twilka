import { test } from "node:test";
import assert from "node:assert/strict";
import { getObstacles, getZone, isFree } from "@twilka/shared";
import { applyClientMove, moveBudgetCap, type MoveState } from "../src/movement";

const SPEED = 5;
const village = getZone("village")!;
const dungeon = getZone("dungeon")!;

function state(x: number, z: number, now: number): MoveState {
  return { x, z, moveBudget: moveBudgetCap(SPEED), lastMoveAt: now };
}

test("обычная ходьба (15 сообщений/с) принимается", () => {
  let now = 1_000_000;
  const s = state(0, 5, now);
  const step = SPEED / 15;
  for (let i = 1; i <= 30; i++) {
    now += 1000 / 15;
    assert.equal(applyClientMove(village, s, 0, 5 + step * i, SPEED, now), "accepted", `шаг ${i}`);
  }
});

test("спам сообщениями не ускоряет героя (спидхак)", () => {
  let now = 1_000_000;
  const s = state(0, 5, now);
  const startZ = s.z;
  // 100 сообщений в секунду, каждое просит сдвиг 0.4 (старый допуск на сообщение)
  for (let i = 0; i < 100; i++) {
    now += 10;
    applyClientMove(village, s, 0, s.z + 0.39, SPEED, now);
  }
  const travelled = s.z - startZ;
  // за 1 секунду — не больше скорости с допуском плюс стартовый запас
  assert.ok(travelled <= SPEED * 1.35 + moveBudgetCap(SPEED) + 1e-6, `прошёл ${travelled.toFixed(2)}`);
  assert.ok(travelled < 15, "раньше получалось ~39");
});

test("телепорт после простоя отклоняется", () => {
  const now = 1_000_000;
  const s = state(0, 5, now);
  assert.equal(applyClientMove(village, s, 0, 12, SPEED, now + 1000), "rejected");
  assert.equal(s.z, 5);
});

test("нельзя пройти сквозь препятствие, даже если обе точки свободны", () => {
  // ищем препятствие (колонну, дерево), у которого свободны точки по обе стороны
  let found: { zone: typeof village; a: { x: number; z: number }; b: { x: number; z: number } } | null = null;
  for (const zone of [dungeon, village, getZone("forest")!]) {
    for (const o of getObstacles(zone)) {
      const off = o.r + 0.7;
      if (2 * off > moveBudgetCap(SPEED) - 0.1) continue;
      for (const [ax, az, bx, bz] of [
        [o.x - off, o.z, o.x + off, o.z],
        [o.x, o.z - off, o.x, o.z + off],
      ]) {
        if (isFree(zone, ax, az) && isFree(zone, bx, bz)) {
          found = { zone, a: { x: ax, z: az }, b: { x: bx, z: bz } };
          break;
        }
      }
      if (found) break;
    }
    if (found) break;
  }
  assert.ok(found, "нашлось препятствие для проверки");
  const now = 1_000_000;
  const s = state(found.a.x, found.a.z, now);
  assert.equal(applyClientMove(found.zone, s, found.b.x, found.b.z, SPEED, now + 1000), "rejected");
  assert.equal(s.x, found.a.x);
  assert.equal(s.z, found.a.z);
});

test("нечисловые координаты игнорируются", () => {
  const s = state(0, 5, 0);
  assert.equal(applyClientMove(village, s, "1", null, SPEED, 100), "ignored");
  assert.equal(applyClientMove(village, s, NaN, 5, SPEED, 200), "ignored");
  assert.equal(s.x, 0);
});
