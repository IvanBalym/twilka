import { test } from "node:test";
import assert from "node:assert/strict";
import { createCharacter, derivedOf, switchForm, unlockForm, viewOf } from "../src/character";

test("смена облика на служебные ключи объекта отклоняется и не ломает персонажа", () => {
  const ch = createCharacter("u1", "Тест", "MALE");
  for (const bad of ["constructor", "__proto__", "toString", "valueOf", "", 42, null, undefined, {}]) {
    const res = switchForm(ch, bad);
    assert.equal(res.ok, false, String(bad));
    assert.equal(ch.activeForm, "HUMAN_BASE");
  }
  // персонаж по-прежнему считается
  assert.ok(derivedOf(ch).maxHp > 0);
  assert.equal(viewOf(ch).form.type, "HUMAN_BASE");
});

test("закрытую форму принять нельзя, открытую — можно", () => {
  const ch = createCharacter("u2", "Тест", "FEMALE");
  assert.equal(switchForm(ch, "SKELETON_FORM").ok, false);
  unlockForm(ch, "SKELETON_FORM");
  assert.equal(ch.activeForm, "SKELETON_FORM");
  assert.equal(switchForm(ch, "HUMAN_BASE").ok, true);
  assert.equal(ch.activeForm, "HUMAN_BASE");
  assert.equal(switchForm(ch, "SKELETON_FORM").ok, true);
});
