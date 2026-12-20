# Мир Twilka: как собирать и править

Здесь лежат исходники открытого мира. Это рецепты и библиотеки, а не готовые данные. Утилита `world` собирает из них то, что читает игра. Устройство и планы описаны в [docs/WORLD_EDITOR.md](../docs/WORLD_EDITOR.md).

```
world/
├── world.jsonc        границы, seed, шаг утёса, порядок регионов, сквозные дороги
├── regions/*.jsonc    рецепты регионов: фигуры и шаги
├── materials.jsonc    материалы земли
├── biomes.jsonc       биомы с наследованием (земля, декор, частицы, атмосфера, мобы)
├── catalog.jsonc      модели для декора: радиус, «твёрдость», треугольники
├── sets.jsonc         наборы декора («стена елей», «кусты у троп»…)
├── edits.json         ручные правки поверх сборки
└── previews/          превью и отчёт последней сборки (коммитятся, их можно смотреть на GitHub)
```

Готовые данные для игры складываются в `apps/client/public/world/` (их нет в git, они собираются при `npm run build`).

## Команды

```bash
npm run world -- build                         # собрать + превью + проверки (≈2 с)
npm run world -- build --world ossuary_1       # instance (dungeon floor): world/instances/ossuary_1 → public/worlds/ossuary_1
npm run world -- build --all                   # open world + all instances
npm run world -- preview --layer height        # full | biome | height | walk | ground
npm run world -- preview --at 0,-100 --radius 25 --ppm 10   # крупный план
npm run world -- inspect --at 12,-40           # что в точке: высота, биом, земля, проходимость, объекты
npm run world -- validate                      # только проверки
npm run world -- stats                         # тяжёлые чанки: декор, треугольники, размер
```

## Система координат

- Единица — метр. **−Z — север**, то есть верх экрана и верх превью. +X — восток.
- Деревня стоит в (0, 44), склеп — в (0, −136).
- Один уровень утёса = 3.5 м.

## Шаги рецепта

| Шаг | Пример |
|---|---|
| `paint_biome` | `{ "biome": "lakeside", "shape": { "circle": [-52, -20, 24] }, "edge": 14 }` |
| `cliff` | `{ "level": 1, "jag": 0.6, "shape": { "polygon": [[x,z], …] } }` — плато; уровень абсолютный |
| `ramp` | `{ "from": [1, -79], "to": [0, -96], "width": 8 }` — проход между уровнями |
| `hill` | `{ "at": [30, -2], "radius": 14, "height": 3, "profile": "dome" }` — отрицательная высота даёт впадину |
| `flatten` | `{ "shape": …, "height": 0, "edge": 8 }` |
| `water` | `{ "shape": { "polygon": … }, "level": -0.55 }` — вода там, где дно ниже уровня; мелко до 0.7 м |
| `path` | `{ "spline": [[x,z], …], "width": 6, "material": "dirt_road" }` — красит землю, прорезает лес |
| `clearing` | `{ "at": [x, z], "radius": 6 }` |
| `decal` | `{ "id": "decal_tar_stain_01", "at": [x, z], "rot": 30, "scale": 1.2 }` — ground decal (`world/decals.jsonc`) |
| `decals` | `{ "ids": ["decal_roots_01", …], "shape": {…}, "count": 6, "scale": [0.8, 1.2] }` — scattered decals (local detail; general cover is `decals` in biomes.jsonc) |
| `place` | `{ "model": "Tree_1_A", "at": [x, z], "rot": 30, "scale": 1.2 }`; optional `"solid": false` (walk-through, e.g. a gate frame) , `"radius"` (collision radius, m, instead of catalog radius × scale) and `"float": true` (pivot on the water surface: sunk/floating models) |
| `scatter` | `{ "set": "crypt_ruins", "shape": …, "count": 8 }` |
| `interactable` | `{ "id", "type", "name", "action", "at", "radius", … }` — костёр, торговец, вход в подземелье |
| `building` | `{ "at", "w", "d", "h", "color", "roof" }` |
| `spawn` / `spawns_from_biome` | точный моб или N мобов из пула биома на тропах (`levelBy: north`) |
| `player_spawn` | точка появления игрока |
| `light`, `emitter`, `camera_region` | свет, частицы, особая камера |

Варианты фигур (`shape`): `circle [x,z,r]`, `rect [x1,z1,x2,z2]`, `polygon [[x,z]…]`, `spline [[x,z]…] + width`, `noise { scale, threshold, within }` и `"all"`.

## Как работают биомы

- **`vegetationTint`** — цвет листвы биома (`#hex`): клиент умножает на него tintable-материалы листвы моделей twilka-assets (атлас листвы почти нейтральный).
- **`particles`** — `[{ type, density }]`: тип — эффект `assets/models/fx/biome_<type>.json` (fireflies, butterflies, dragonflies, ground_fog, embers, chimney_smoke), density — множитель числа туч и частоты рождения.
- **Наследование** (`extends`): списки `ground`, `doodads` и `particles` дополняются; если перечислить их в `replace`, они заменяются.
- **`ground`**: запись с `weight` — обычная доля, ложится пятнами по шуму. Запись без `weight`, но с `where` — накладка поверх остального: камень на склонах, земля у троп.
- **`doodads`**: `density` — вероятность посадки в узле сетки набора (шаг `spacing`). `where` — условия места: `nearPath`, `awayFromPath`, `slopeAbove`, `nearWater`, `nearCliff` и другие.
- **`blocks: true`** — «чаща»: где правило работает в полную силу, местность непроходима, как лес в WC3.

## Ручные правки (`edits.json`)

```json
{ "ops": [
  { "op": "remove", "id": "1u1yjgh:-2:-55", "note": "дерево перекрывало вид на костёр" },
  { "op": "move",   "id": "p7", "to": [4, 22] },
  { "op": "add",    "model": "Rock_3_C", "at": [10, -30], "rot": 45, "scale": 2 }
] }
```

`id` объекта видно в `inspect`. Правки применяются после рецепта и переживают пересборку. Если объект исчез из рецепта, сборка предупредит. На превью правленые объекты обведены розовым.

## Порядок работы (для Claude и для человека)

1. Сформулировать замысел: биомы, ярусы, дороги, вода, точки интереса. Если работа идёт по референсу, сначала разобрать его.
2. Правки идут в рецепт региона (или новый регион в `world.jsonc → regions`), новые биомы и материалы — в библиотеки.
3. `npm run world -- build`, затем смотреть `previews/full.png`, `walk.png` и `REPORT.md`.
4. Исправлять, пока проверки не станут зелёными и картинка не совпадёт с замыслом. Детали — через `preview --at` и `inspect`.
5. Точечные доводки делать в `edits.json`, а не в рецепте.

## Instances (dungeon floors)

`world/instances/<id>/` holds a full world of its own — `world.jsonc`, `regions/`, optional `edits.json`, `previews/`,
`tiled/` — built with the shared catalog, sets, biomes and materials from `world/`. Every command takes `--world <id>`.
A zone in `packages/shared/src/data/zones.json` with `"world": "<id>"` (e.g. `dungeon` → `ossuary_1`) is loaded from
`public/worlds/<id>`: the legacy room fields of that zone are ignored; spawns, interactables, lights and the camera come
from the recipe. Rock-cut floors: `cliff` level 1 with `"shape": "all"`, then level 0 shapes for the halls (the last
matching cliff step wins); biome `catacomb`. The validator's "unreachable area" warning counts the rock tops.

Interactables take `"body": false` when the recipe places a real model there (crypt door, altar, chest): the label and
interaction stay, the placeholder body is not drawn. Biome `ambience` may set `sunColor` and `hemi`
(`{ "sky", "ground", "intensity" }`) — interiors use them to kill the daylight bounce.
