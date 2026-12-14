import { test } from "node:test";
import assert from "node:assert/strict";
import { hasKey, validateContent } from "@twilka/shared";

test("игровой контент (JSON) без ошибок и битых ссылок", () => {
  assert.deepEqual(validateContent(), []);
});

test("hasKey не пропускает унаследованные ключи", () => {
  const obj = { a: 1 };
  assert.equal(hasKey(obj, "a"), true);
  for (const k of ["constructor", "__proto__", "toString", "hasOwnProperty"]) assert.equal(hasKey(obj, k), false, k);
  assert.equal(hasKey(obj, 1), false);
  assert.equal(hasKey(obj, null), false);
});
