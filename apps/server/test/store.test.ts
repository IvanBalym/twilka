import { test } from "node:test";
import assert from "node:assert/strict";
import { MemoryStore } from "../src/store";
import { RateLimiter } from "../src/guard";
import { claimSession, releaseSession } from "../src/sessions";

const guest = (id: string) => ({ provider: "GUEST" as const, providerUserId: id, name: "Гость" });

test("с одного IP нельзя создавать гостей без ограничений", () => {
  const st = new MemoryStore(1000);
  let created = 0;
  for (let i = 0; i < 50; i++) if (st.getOrCreate(guest(`guest-${i}`), undefined, "1.2.3.4", 1000)) created++;
  assert.equal(created, 5);
  // другой IP не страдает
  assert.ok(st.getOrCreate(guest("other-guest"), undefined, "5.6.7.8", 1000));
  // уже созданный гость входит повторно без ограничений
  for (let i = 0; i < 10; i++) assert.ok(st.getOrCreate(guest("guest-0"), undefined, "1.2.3.4", 1000));
});

test("при переполнении вытесняются давние офлайн-персонажи, онлайн остаются", () => {
  const st = new MemoryStore(10);
  const ids: string[] = [];
  for (let i = 0; i < 10; i++) {
    const ch = st.getOrCreate({ provider: "TELEGRAM", providerUserId: `tg${i}` , name: "T" }, undefined, `ip${i}`, i)!;
    ids.push(ch.userId);
  }
  const online = { detachSession() {} };
  claimSession(ids[0], online, "s0"); // самый давний, но в игре
  st.getOrCreate({ provider: "TELEGRAM", providerUserId: "tg-new", name: "T" }, undefined, "ipX", 100);
  assert.ok(st.size <= 10);
  assert.ok(st.get(ids[0]), "онлайн-персонаж не вытеснен");
  assert.equal(st.get(ids[1]), undefined, "самый давний офлайн вытеснен");
  releaseSession(ids[0], "s0");
});

test("RateLimiter: всплеск, затем устойчивая частота", () => {
  const rl = new RateLimiter(3, 2, 0);
  assert.deepEqual([rl.take(0), rl.take(0), rl.take(0), rl.take(0)], [true, true, true, false]);
  assert.equal(rl.take(500), true); // +1 токен за 0.5 с
  assert.equal(rl.take(500), false);
});

test("вторая сессия аккаунта вытесняет первую", () => {
  const detached: string[] = [];
  const roomA = { detachSession: (s: string) => detached.push(`A:${s}`) };
  const roomB = { detachSession: (s: string) => detached.push(`B:${s}`) };
  claimSession("user-x", roomA, "s1");
  claimSession("user-x", roomB, "s2");
  assert.deepEqual(detached, ["A:s1"]);
  releaseSession("user-x", "s1"); // старая сессия не снимает новую
  claimSession("user-x", roomB, "s2");
  assert.deepEqual(detached, ["A:s1"]);
  releaseSession("user-x", "s2");
});
