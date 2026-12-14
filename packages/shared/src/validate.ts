import { FORMS, ITEMS, LOOT, MOBS, SKILLS, ZONES } from "./data";

/**
 * Безопасная проверка ключа: только собственные поля объекта.
 * `obj[key]` с ключом от клиента ("constructor", "__proto__", "toString") находит
 * унаследованные поля Object.prototype — такие ключи нельзя пускать в игровую логику.
 */
export function hasKey<T extends object>(obj: T, key: unknown): key is keyof T {
  return typeof key === "string" && Object.prototype.hasOwnProperty.call(obj, key);
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isRange = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && isNum(v[0]) && isNum(v[1]) && v[0] <= v[1];

/**
 * Проверка игрового контента (src/data/*.json): обязательные поля и перекрёстные ссылки.
 * Возвращает список ошибок; пустой список — всё в порядке.
 * Запускается при старте сервера и в тестах, чтобы опечатка в JSON не доезжала до игроков.
 */
export function validateContent(): string[] {
  const errors: string[] = [];
  const err = (where: string, msg: string) => errors.push(`${where}: ${msg}`);

  for (const [id, f] of Object.entries(FORMS)) {
    const w = `forms.${id}`;
    if (f.id !== id) err(w, `id "${f.id}" не совпадает с ключом`);
    if (f.rotation !== "SEQUENCE" && f.rotation !== "DECK") err(w, `неизвестный тип ротации "${f.rotation}"`);
    if (!isNum(f.maxLevel) || f.maxLevel < 1) err(w, "maxLevel должен быть ≥ 1");
    for (const s of f.skills || []) if (!hasKey(SKILLS, s)) err(w, `неизвестное умение "${s}"`);
    for (const s of f.defaultRotation || []) {
      if (!hasKey(SKILLS, s)) err(w, `defaultRotation: неизвестное умение "${s}"`);
      else if (!f.skills.includes(s)) err(w, `defaultRotation: умение "${s}" нет в skills формы`);
    }
    for (const it of f.starterItems || []) if (!hasKey(ITEMS, it)) err(w, `starterItems: неизвестный предмет "${it}"`);
    if (f.unlockItem && !hasKey(ITEMS, f.unlockItem)) err(w, `unlockItem: неизвестный предмет "${f.unlockItem}"`);
    if (f.parent && !hasKey(FORMS, f.parent)) err(w, `parent: неизвестная форма "${f.parent}"`);
  }

  for (const [id, s] of Object.entries(SKILLS)) {
    const w = `skills.${id}`;
    if (s.id !== id) err(w, `id "${s.id}" не совпадает с ключом`);
    if (s.target !== "enemy" && s.target !== "self") err(w, `неизвестная цель "${s.target}"`);
    if (!isNum(s.cooldownMs) || !isNum(s.manaCost)) err(w, "cooldownMs и manaCost должны быть числами");
    if (!Array.isArray(s.effects) || !s.effects.length) err(w, "нет effects");
  }

  for (const [id, it] of Object.entries(ITEMS)) {
    const w = `items.${id}`;
    if (it.id !== id) err(w, `id "${it.id}" не совпадает с ключом`);
    if (!isNum(it.gridW) || !isNum(it.gridH) || it.gridW < 1 || it.gridH < 1) err(w, "gridW/gridH должны быть ≥ 1");
    if (!isNum(it.weight)) err(w, "weight должен быть числом");
    if (it.use?.transform && !hasKey(FORMS, it.use.transform)) err(w, `use.transform: неизвестная форма "${it.use.transform}"`);
    for (const f of it.allowedForms || []) if (!hasKey(FORMS, f)) err(w, `allowedForms: неизвестная форма "${f}"`);
  }

  for (const [id, m] of Object.entries(MOBS)) {
    const w = `mobs.${id}`;
    if (m.id !== id) err(w, `id "${m.id}" не совпадает с ключом`);
    if (!hasKey(LOOT, m.lootTable)) err(w, `неизвестная таблица лута "${m.lootTable}"`);
    for (const k of ["hp", "atk", "def", "moveSpeed", "attackRange", "attackIntervalMs", "aggroRadius", "leashRadius", "scale"] as const) {
      if (!isNum(m[k])) err(w, `${k} должен быть числом`);
    }
    for (const ab of m.abilities || []) {
      if (ab.type === "summon" && !hasKey(MOBS, ab.mobId)) err(w, `способность ${ab.id}: неизвестный моб "${ab.mobId}"`);
    }
  }

  for (const [id, t] of Object.entries(LOOT)) {
    const w = `loot.${id}`;
    if (!isRange(t.gold)) err(w, "gold должен быть парой [min, max]");
    for (const d of t.drops || []) {
      if (!hasKey(ITEMS, d.item)) err(w, `неизвестный предмет "${d.item}"`);
      if (!isNum(d.chance) || d.chance < 0 || d.chance > 1) err(w, `шанс для "${d.item}" должен быть от 0 до 1`);
      if (d.qty && !isRange(d.qty)) err(w, `qty для "${d.item}" должен быть парой [min, max]`);
    }
  }

  for (const [id, z] of Object.entries(ZONES)) {
    const w = `zones.${id}`;
    if (z.id !== id) err(w, `id "${z.id}" не совпадает с ключом`);
    if (!z.spawnPoints?.default) err(w, "нет spawnPoints.default");
    if (!z.checkpoint) err(w, "нет checkpoint");
    for (const sp of z.mobSpawns || []) {
      if (!hasKey(MOBS, sp.mobId)) err(w, `mobSpawns: неизвестный моб "${sp.mobId}"`);
      if (sp.level && !isRange(sp.level)) err(w, `mobSpawns ${sp.mobId}: level должен быть парой [min, max]`);
    }
    const ids = new Set<string>();
    for (const it of z.interactables || []) {
      if (ids.has(it.id)) err(w, `повторяющийся id объекта "${it.id}"`);
      ids.add(it.id);
      if (it.type === "portal" || it.type === "dungeon_entrance") {
        const target = it.targetZone && hasKey(ZONES, it.targetZone) ? ZONES[it.targetZone] : undefined;
        if (!target) err(w, `${it.id}: неизвестная зона "${it.targetZone}"`);
        else if (it.targetSpawn && !target.spawnPoints?.[it.targetSpawn]) err(w, `${it.id}: в зоне "${target.id}" нет точки "${it.targetSpawn}"`);
      }
      for (const s of it.shop || []) {
        if (!hasKey(ITEMS, s)) err(w, `${it.id}: в магазине неизвестный предмет "${s}"`);
        else if (!((ITEMS[s].price ?? 0) > 0)) err(w, `${it.id}: у предмета "${s}" нет цены`);
      }
    }
  }

  return errors;
}
