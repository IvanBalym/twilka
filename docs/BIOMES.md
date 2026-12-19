# Blackwick — биомы и референсы

Dec 19, 2026 · @Ivan

> Задачи по ассетам — `twilka-assets/TODO.md`, раздел «Итерация 3б — мир Blackwick». Карта мира и регионы — `docs/WORLD_MAP.md`.
> Имена базовых биомов ниже — старые ключи `style.json`. После шага 0 итерации 3 они переименованы:
> `deep_forest` → `forest`, `enchanted_glade` → `cursed_forest`, `autumn_frost` → `forest_autumn`,
> `storm_forest` → `forest_storm`; `village` и `crypt_approach` без изменений.

## Как пользоваться

Документ описывает, как выглядит каждый биом Blackwick, и даёт готовые промпты для референсов. Основа — библия мира (`LORE.md`), карта мира (`WORLD_MAP.md`) и правила стиля (`twilka-assets/docs/STYLE.md`, `style/style.json`). В конце — список ассетов окружения: что уже есть в `raw/` и какой минимум нужно доделать.

**Главные правила стиля, которые держат все биомы вместе:**

- **Настроение даёт свет, а не текстуры.** Земля, камни и дерево средней яркости и приглушённые; биом делают свет, туман, LUT и тинт листвы. Одна и та же ель в Pitchwood сине-бирюзовая, в Hornwood тёмно-зелёная, в Rimewater ржавая.
- **Свечение — меньше 1% кадра**, и цвет у него смысловой: `spirit_cyan` — природа и духи, `ooze_violet` — смола и паразиты, `fire_orange` — огонь и лампы, `frost_blue` — лёд, `arcane_pink` — тёмная магия, `void_green` — проклятия. Золото и красный в окружении не используем: они только для маркеров и телеграфов.
- **Смола — главный визуальный мотив мира.** Чёрная, глянцевая, с радужной плёнкой и фиолетовым отливом в тени. Она есть везде, но в разной дозе: капля на юге, озеро в центре.
- **Оилпанк, а не стимпанк.** Дерево, железо, смола, брезент, деготь. Латуни и шестерёнок почти нет; трубы клёпаные и чёрные от копоти, вышки деревянные.
- **Тёмная сказка с иронией.** Мир некрасив, но в нём есть уют: свет в окне, сохнущее бельё, табличка с канцелярской надписью.

**Как генерировать в Nano Banana.** На каждый биом делайте два кадра:

1. **Игровой вид** — камера как в игре: сверху под 58°, повёрнута на 45°, около 22 м до земли. По этому кадру проверяется читаемость.
2. **Настроение** — тот же биом с уровня глаз или широким планом. По нему ловятся свет, цвет и атмосфера.

К каждому промпту биома приклеивайте общий префикс. Он держит стиль одинаковым:

```
Stylized hand-painted 3D game environment for a dark fairy-tale ARPG, oilpunk setting: tar mining, black pitch, timber derricks, riveted soot-black pipes, no brass gears. Painterly clustered foliage with soft volume, chunky bevelled props, mid-value muted materials, mood created by light, fog and colour grading. Glowing accents are small and rare. Isometric game camera, 58 degrees down, rotated 45 degrees, about 22 metres from the ground, readable on a phone screen. No text, no UI, no logos, no close-up characters.
```

Для кадра настроения замените последнюю строку камеры на `Wide establishing shot at eye level.`

**Чего избегать во всех промптах:** фотореализм, неон, золотые и красные свечения в окружении, латунь и шестерёнки стимпанка, сочная насыщенная зелень «как в мультике», яркое синее небо без дымки.

**Схема описания биома:** ощущение · свет и небо · палитра · земля и высоты · растительность · постройки и знаковые места · жизнь · чего избегать · база в `style.json` · промпт.

## Ярус I (1–10): юг провинции

Юг — это окраина. Здесь смолы мало, и она пока в бочках и скважинах, а не под ногами. Тон: сырость, усталость, тёплые окна в темноте.

### Tarwell — посёлок на скважине (F13–F14)

*Посёлок, где все пахнут дёгтем, а дети играют в «вышку».*

- **Ощущение:** рабочий посёлок на одной скважине. Бедно, но живо: сохнет бельё, дымят печи, скрипит ворот Old Number One.
- **Свет и небо:** сумерки или пасмурный день; низкие тучи с моря. Тёплые окна и костёр на площади — `fire_orange`.
- **Палитра:** серо-бурое дерево, мокрый сланец, грязь цвета кофе с молоком, чёрные пятна дёгтя у скважины. Акцент — тёплый оранжевый.
- **Земля и высоты:** невысокий холм над Pitchwood; площадь из брусчатки, вокруг утоптанная грязь и лужи. С края холма видно лес внизу.
- **Растительность:** редкая трава и кусты в посёлке, плотный ельник сразу за частоколом.
- **Постройки:** частокол с двумя башнями и воротами; фахверковые дома и таверна; деревянная вышка Old Number One с воротом и бадьёй над чёрным стволом скважины; бочки смолы штабелями; трубопровод уходит на север. Satyr Row — кривые хижины сатиров на южной окраине.
- **Жизнь:** рабочие с кирками, бригадир у доски смен, сатиры-погонщики с козами, дети на бочках.
- **Избегать:** открыточной средневековой деревни; посёлок промышленный, а не сказочный.
- **База в style.json:** `village`, LUT `village_dusk`.

```
A small timber oil-mining village on a low hill at dusk. A palisade with two watchtowers, half-timbered houses with slate roofs and warm orange windows, a tavern, a cobbled square with a campfire. In the centre a tall wooden derrick with a winch and a bucket over a black well shaft, stacks of tar barrels, a riveted pipe running north. Muddy paths with puddles, laundry drying between houses, crooked huts of goat-herders at the edge. Overcast sky, low clouds from the sea, wet surfaces. Palette: grey-brown wood, wet slate, coffee-coloured mud, black tar stains, warm orange light.
```

### Pitchwood — ельник в ливень (C11–E14)

*«Не ставь палатку там, где земля блестит».*

- **Ощущение:** первый настоящий лес: тёмный, мокрый, шумный от дождя. Страшно, но ещё не смертельно.
- **Свет и небо:** ночь или поздний вечер, ливень, вспышки молний вдали. Свет холодный, сине-бирюзовый.
- **Палитра:** сине-бирюзовая хвоя, чёрно-серые стволы, мокрые камни. Акценты: фиолетовый отлив смоляных карманов (`ooze_violet`), редкие бирюзовые огоньки (`spirit_cyan`), фонарь лесорубов (`fire_orange`).
- **Земля и высоты:** холмы и овраги, ручьи, обрыв The Black Drop на западе; хвоя, грязь, галька в руслах, лужи.
- **Растительность:** густые ели всех размеров, около 8% сухих; папоротник, мшистые валуны, упавшие стволы.
- **Знаковые места:** смоляные карманы — блестящие чёрные лужи с пузырями прямо в лесу; сломанная вышка с котлом; Stillpond — маленькое чёрное озерцо; стоянка лесорубов с навесом и штабелями брёвен; копотильня Hollis в глуши.
- **Жизнь:** волки, лесные твари, первые Seepspawn из карманов.
- **Избегать:** зелёного летнего леса; здесь всегда сыро и синё.
- **База в style.json:** `storm_forest`, LUT `storm_night`.

```
A dense stormy spruce forest at night in heavy rain. Blue-teal tinted spruces of all sizes, some dead grey trunks, ferns, mossy boulders, fallen logs. Between the trees glossy black tar pockets bubbling on the forest floor with a faint violet sheen. A broken timber derrick with a rusty boiler, a loggers' camp with a canvas shelter and one warm lantern. Puddles, small streams over pebbles, a steep cliff edge in the distance, lightning far away. Cold blue light, rain streaks, ground fog.
```

### Lantern Hill — кладбище фонарей (F12)

*На каждой третьей могиле горит фонарь, потому что за него заплатили.*

- **Ощущение:** тихое, грустное и чуть жуткое кладбище рабочих Компании. Холм в огоньках.
- **Свет и небо:** холодные сумерки, лёгкий туман в низинах. Фонари на могилах — тёплые, но бледные; блуждающие огни — `spirit_cyan`.
- **Палитра:** серый камень, бледная сухая трава, мёртвые ели. Акцент — ряды тёплых фонарей и сиреневая дымка над склепом.
- **Земля и высоты:** пологий холм с террасами рядов; на вершине руины часовни; на склоне вход в Ossuary.
- **Растительность:** сухая трава, пара мёртвых елей, мох на плитах.
- **Постройки:** надгробия ровными рядами, на каждой третьей могиле фонарь на столбике; руины часовни с колоннами; каменный вход в склеп; хижина смотрителя Old Wenn.
- **Жизнь:** вдовы с маслом для фонарей, смотритель, ночью — тени и призраки.
- **Избегать:** готического кладбища с крестами и воронами; здесь бедные одинаковые камни с номерами смен.
- **База в style.json:** `crypt_approach`, LUT `crypt`.

```
A hillside cemetery of mine workers at cold dusk. Rows of identical simple grey headstones on terraces, every third grave has a small oil lantern on a post, giving pale warm light. Dry pale grass, a few dead spruces, mossy stone. Ruins of a small chapel with broken columns on the hilltop, a stone crypt entrance in the slope with faint violet mist. Low fog in the hollows, a few cyan will-o'-wisps. Quiet, sad, slightly eerie.
```

### The Shelves — карьер-ступени (G12–H13)

*«Каждая ступень — чья-то смена».*

- **Ощущение:** старый открытый карьер у моря, вырезанный уступами. Работа ещё идёт, но половина вышек брошена.
- **Свет и небо:** серый день, сильный морской ветер, пыль. Факелы бригад — `fire_orange`.
- **Палитра:** охра и серо-бежевый камень, ржавое железо, чёрные потёки смолы по стенам уступов.
- **Земля и высоты:** четыре-пять уступов вниз, между ними пандусы и лестницы; на дне лужи смолы. Край обрывается к Drowned Coast.
- **Растительность:** почти нет: сухая трава на кромке.
- **Постройки:** ряды вышек на уступах, кран-журавль, вагонетки, сараи, забор из досок с дырой у Derrick Four; трубы спускаются к трубопроводу.
- **Жизнь:** бригады, надсмотрщики, обвалы, твари из затопленных выработок.
- **Избегать:** фэнтезийной шахты в горе; это открытый карьер со ступенями.
- **База в style.json:** новый `quarry` (свет от `village`, туман пыльный, листва `dead`).

```
An old open-pit tar quarry cut into terraced shelves near the sea on a grey windy day. Four or five ochre stone steps going down, ramps and wooden stairs between them, rows of timber derricks on the ledges, some abandoned and leaning. A wooden crane, mine carts on rails, sheds, a plank fence with a hole. Black tar streaks run down the walls, black puddles on the bottom. Dust blown by the wind, torches of work crews, the sea visible beyond the edge.
```

## Столица Blackwick и Underways (E8–H10)

*«В столице есть всё, кроме чистого воздуха».*

Город стоит на южном берегу смоляного озера. Он не единый биом, а набор кварталов, и у каждого свой свет. Общее для всех: дым над крышами, марево над озером, сажа на стенах, мокрая брусчатка. Чем ближе к Chancery и Heights, тем чище и светлее; чем ближе к Stillyards, тем темнее и грязнее.

- **Свет и небо:** низкое жёлто-серое небо от дыма, солнце пробивается мутным диском. Вечером город горит тысячами окон (`fire_orange`), над Chancery — свечи и тёплый свет витражей.
- **Палитра:** закопчённый кирпич и серый камень, чёрные крыши, ржавые трубы; Chancery — белый камень с серо-сиреневой кровлей; Heights — светлая штукатурка, зелёные сады; Stillyards — чёрное и оранжевое.
- **Высоты:** Chancery на белой скале над озером — самая высокая точка; Heights на холме к западу; кварталы спускаются террасами к пристани; под городом — Underways.
- **Жизнь:** толпа, обозы с бочками, трамвай Компании, Censers в серых рясах, рабочие смены по гудку, Lanternborn с фонарями.
- **Избегать:** открыточного средневекового города и стимпанка с дирижаблями. Это грязный промышленный город на смоле, где рядом соседствуют собор и цеха.
- **База в style.json:** новый `city` (свет от `village`, туман гуще и жёлто-серый), LUT новый `city_smog`.

**Кварталы:**

- **The Chancery** — «Ватикан» на белой скале. Стена с Candle Gate, двор паломников, базилика Реестра с колокольней, клуатр. Свечи, витражи, очереди паломников, белый камень, который каждый день отмывают от сажи.
- **The Heights** — холм знати: четыре особняка с садами за оградами (Vey, Mortmain, Ashgrove, Sorrell), Assembly Rooms с бальным залом. Здесь тихо и пахнет цветами, но сажа долетает и сюда.
- **Ledger Row** — контора Компании: кирпичные дома с конторами, банк Sorrell, трамвайная остановка, бумага и печати.
- **Pitch Wharf** — пристань на смоле: деревянные пирсы на сваях в чёрной жиже, краны, баржи с бочками, начало Causeway.
- **Stillyards и Lantern Quarter** — перегонные цеха: трубы, котлы, пар, рыжий свет топок, жильё Lanternborn с фонарями на каждом доме, ручей Tar Run и Slag Creek в каменных канавах.
- **Hornside и Западные ворота** — пригород за рекой: скотные дворы сатиров, каменный мост, Tally Hall с доской контрактов.

```
A grim oilpunk capital city on the south shore of a black tar lake, late afternoon in smoky haze. On a white rock above the lake stands a cathedral complex with a bell tower, candlelit stained glass and a gate with candles. To the west a hill with four walled mansions and gardens. Below, terraces of soot-stained brick and timber houses with black roofs, narrow wet cobbled streets, a timber wharf on piles in the black tar with cranes and barrels. To the east a factory district of distilleries with tall chimneys, boilers, steam and orange furnace light. A city wall around everything, a stone bridge over a clear river on the west. Yellow-grey sky, smoke over the roofs, thousands of warm windows.
```

```
The Chancery: a white stone cathedral complex on a rock above a black tar lake, seen from the pilgrims' courtyard. A candle gate covered in hundreds of melting candles, a queue of grey-robed pilgrims, a basilica with tall stained-glass windows glowing warm, a slender bell tower with a grey-violet roof. Workers scrubbing soot off the white walls. Smoky sky, soft warm candlelight, clean stone against the dirty city below.
```

```
The Heights: a quiet aristocratic hill district. Four walled mansions with gardens, light plaster facades, tall windows, wrought-iron gates, trimmed hedges and linden trees, a ballroom building with lit windows. Soot slowly settling even here, a faint smoky haze, the factory chimneys of the city visible in the distance below. Evening, warm windows, cool shadows.
```

```
Stillyards: a dense tar distillery district. Brick workshops, huge riveted boilers and stills, tangled soot-black pipes, tall chimneys, steam and smoke, orange furnace light from open doors. Narrow alleys of worker houses with small lanterns on every door, a black stream in a stone channel. Wet cobbles reflecting fire. Dirty, loud, alive.
```

### The Underways — подземелье под столицей (ярус III)

*«Наверху город. Внизу — тот, кто его держит».*

- **Ощущение:** старые штольни и стоки под столицей. Здесь живут Sumps, ходят контрабандисты и воры. Тесно, сыро, но обжито.
- **Свет:** темно; свет дают лампы Sumps (`spirit_cyan`) и фонари торговцев (`fire_orange`); в стоках — фиолетовый отлив смолы (`ooze_violet`).
- **Палитра:** чёрный мокрый кирпич, бурая вода, ржавые решётки, бирюзовые лампы.
- **Высоты:** несколько уровней: стоки, старые штольни, подвалы особняков. Лестницы, колодцы, провалы.
- **Знаковые места:** подземный рынок Sumps из ящиков и бочек, «ночная дверь» дома Vey, вход у Underways (F9), тайные проходы в Stillyards.
- **Жизнь:** Sumps, крысы, контрабандисты, твари из стоков.
- **Избегать:** классического фэнтезийного подземелья с факелами и скелетами; это канализация промышленного города.
- **База в style.json:** новый `undercity` (основа `crypt_approach`), LUT `crypt`.

```
An underground sewer and old mine tunnels beneath an industrial city. Wet black brick vaults, a channel of brown water with a violet tar sheen, rusty iron grates, riveted pipes along the walls. A small hidden market of crates and barrels lit by teal lamps, hammocks and stalls of tunnel dwellers. Ladders and shafts going up to cellars. Damp, cramped, lived-in. Isometric view into the tunnels with the ceiling cut away.
```

## Ярус II (10–20): запад, северо-восток и пепелище

Четыре очень разных пейзажа, чтобы выбор был виден с первого взгляда: зелёный лес, золотые поля, белое плато, чёрная гарь.

### Hornwood — дубравы сатиров (A7–D10)

*«У сатира два рога и одно слово. Рогов больше».*

- **Ощущение:** старый, живой, тёплый лес — самое зелёное место провинции. Воду сюда несёт чистая Tallow, поэтому лес сочный. Но в нём охотятся Tallymen, и на деревьях висят объявления о награде за рога.
- **Свет и небо:** мягкий дневной свет сквозь туман, косые лучи между стволами. Водяная пыль от каскада на севере.
- **Палитра:** тёмно-зелёная листва, мшистые серо-зелёные стволы, коричневая лесная подстилка. Акценты: бирюзовые светлячки (`spirit_cyan`), костры лагерей (`fire_orange`).
- **Земля и высоты:** холмы с мшистыми скальными выходами, овраги с чистыми ручьями, корни поверх земли. Обрыв плато на севере виден как стена с серпантином Nine Turns.
- **Растительность:** огромные дубы с корнями, около 30% елей, папоротник, цветы, клевер, грибы, упавшие стволы.
- **Постройки и знаковые места:** Hornstead — деревня сатиров в корнях и дуплах, землянки с круглыми дверями, козьи загоны; Дуб Старого Барана; кольцо из семи грабов с чашей; лагерь Tallymen с палатками и стойкой трофеев (рога); лунный камень на краю обрыва.
- **Жизнь:** сатиры с козами, лоси и кабаны, охотники Tallymen, браконьеры.
- **Избегать:** волшебного леса со свечением — это обычный старый лес, магия в нём едва заметна.
- **База в style.json:** `deep_forest`, LUT `forest_green`.

```
An old oak forest of satyrs on a soft misty day. Huge mossy oaks with thick roots over the ground, some spruces, ferns, wildflowers, clover, mushrooms, fallen logs, clear streams in small ravines. God rays through the mist. A satyr village built into roots and hollow trunks with round doors, goat pens and smoke from earth houses. At a clearing a bounty hunters' camp with canvas tents and a rack of horn trophies. Deep green foliage, grey-green trunks, brown forest floor, a few teal fireflies.
```

### Highcroft Vale — поля и замок (H4–I6)

*«В Highcroft даже хлеб платит ренту».*

- **Ощущение:** единственное солнечное и сытое место. Золотые поля, сады, замок дома Vey на холме. Красиво — и слишком тихо: у замка свои тайны.
- **Свет и небо:** яркий полдень, высокое небо, сухой ветер. Ночью окна замка светятся розовым (`arcane_pink`) — единственная тёмная магия в этом пейзаже.
- **Палитра:** золотая пшеница и сухая трава, светлый камень замка, красные флаги и крыши (приглушённые), зелёные сады.
- **Земля и высоты:** холмистые поля террасами, замок на самом высоком холме, дорога вьётся к Croftmere и к карьеру.
- **Растительность:** поля высокой травы как рожь, дубы и фруктовые сады, живые изгороди.
- **Постройки:** замок Highcroft (стены, башни, донжон, ворота с решёткой), деревня Croftmere с мельницей и псарней, межевые камни, семейная часовня и склеп.
- **Жизнь:** жнецы, стража дома, гончие, вороны над полями.
- **Избегать:** открыточной деревенской идиллии без тени; в кадре должна быть одна тревожная деталь (закрытые ставни, пустая дорога, вороны).
- **База в style.json:** `village` (днём), новый LUT `highcroft_noon`.

```
Sunny rolling farmland with golden wheat fields on terraced hills, orchards, hedgerows and oak trees. A pale stone castle with round and square towers, a keep and a gate with a portcullis stands on the highest hill, muted red banners. A small village with a windmill and kennels below. A winding dirt road. Bright noon, high sky, dry wind over the fields. Beautiful but too quiet: closed shutters, an empty road, crows above the wheat.
```

### Rimewater — замёрзшее плато (A3–D6)

*«Лёд на Rimewater помнит каждого, кто под него ушёл».*

- **Ощущение:** холодное ясное плато над чашей. Тишина, звенящий воздух, паломники идут к Hermitage. Белое, рыжее и голубое.
- **Свет и небо:** холодный пасмурный свет или ясное бледное небо; светлый лёд отражает небо. Руны святилищ — `frost_blue`.
- **Палитра:** снег, светлый голубой лёд, рыжие (ржавые) ели, серый камень.
- **Земля и высоты:** плато над обрывом; серпантин Nine Turns поднимается снизу; озеро Rimewater со льдом и трещинами; каменистые гряды.
- **Растительность:** ели с ржавым тинтом, сухая трава, заиндевевший кустарник.
- **Знаковые места:** колокольня, вмёрзшая посреди озера; часовня Penitents’ Hermitage; Shellyard — кладбище огромных пустых панцирей Husks; рунные камни; застава Censers на верху серпантина.
- **Жизнь:** паломники, монахи, Husks на зимовке, ледяные духи.
- **Избегать:** новогодней зимы; здесь поздняя осень и лёд, а не снегопад и ёлки.
- **База в style.json:** `autumn_frost`, LUT `autumn_frost`.

```
A cold high plateau above a cliff, late autumn turning to winter. A large frozen lake with pale blue cracked ice and a stone bell tower frozen in the middle of it. Rust-coloured spruces, dry grass with hoarfrost, grey rocks, patches of snow. A small stone chapel-hermitage with a single smoke trail, pilgrims walking up a serpentine road from the valley. A field of giant empty insect-like shells half buried in snow. Rune stones with faint ice-blue glow. Cold overcast light, ringing silence.
```

### The Scorch — пепелище (I7–I8)

*«Здесь всё сгорело. Кроме долгов».*

- **Ощущение:** десять лет назад здесь сгорела перегонка на земле дома Ashgrove, и пожар до сих пор тлеет под землёй. Мёртвое, горячее, но в пепле уже пробивается трава.
- **Свет и небо:** тусклое солнце сквозь дым, багрово-серое небо. Под пеплом тлеют угли (`fire_orange`).
- **Палитра:** серый и чёрный пепел, угольные стволы, ржаво-рыжая земля, первые ярко-зелёные ростки.
- **Земля и высоты:** изрытая гарь с провалами, где горит пласт смолы; сухие холмы к востоку; трещины с дымом.
- **Растительность:** обугленные стволы, мёртвые ели, редкие пучки новой травы.
- **Постройки:** сгоревшая перегонка (остов котла, трубы), руины ферм Ashgrove, вышка без ворота, межевые столбы дома.
- **Жизнь:** пепельные твари, мародёры, люди Ashgrove, ищущие, кто поджёг.
- **Избегать:** вулкана и лавы; это горящая смола под землёй, а не магма.
- **База в style.json:** новый `ash_heath` (свет `autumn_frost` теплее, туман дымный, листва `dead`), новый LUT `scorch`.

```
A burnt heathland ten years after a fire at a tar distillery. Grey and black ash ground, charred tree trunks and dead spruces, cracks in the ground with thin smoke and glowing orange embers underneath where a tar seam still smoulders. The ruined skeleton of a burnt distillery with a collapsed boiler and twisted pipes, ruins of farmhouses, a derrick without its winch. A few bright green sprouts in the ash. Dim sun through smoke, reddish-grey sky. Not volcanic, no lava.
```

## Ярус III (20–30): чистота, гниль и море

Уровень, где контраст максимальный: самое чистое место провинции и самые отравленные. Underways этого яруса описан вместе со столицей.

### Glimmerfall — каскад и террасы эльфов (D3–E5)

*«Вы не грязные. Вы просто ещё не знаете, насколько»* — страж у Врат Чистоты

- **Ощущение:** чистая вода, светящаяся флора, древние каменные террасы эльфов. Красиво до неловкости; здесь на чужака смотрят как на пятно.
- **Свет и небо:** лунный бирюзовый свет, туман от водопада, мягкое свечение растений (`spirit_cyan`), редкие розовые цветы (`arcane_pink`). Днём — прозрачный холодный свет.
- **Палитра:** бирюза, мятный, серо-голубой камень, белая пена водопада.
- **Земля и высоты:** каскад террас по склону от плато к чаше, ступени и мостики из камня, огромный водопад, пещера Root Vault в верхней террасе, лунные купели.
- **Растительность:** волшебные деревья со свисающими лианами и светящимися каплями, светящиеся грибы, кувшинки в купелях, мох со светящимися точками.
- **Постройки:** Врата Чистоты — каменная арка с водяной завесой; колонны и руины эльфийских святилищ; ни одной трубы и ни одной бочки.
- **Жизнь:** Elder-kin в белом, стражи врат, духи воды, Withered (изгнанники с чёрными прожилками) на краях.
- **Избегать:** «диснеевской» сказки с бабочками. Здесь холодная, строгая, почти стерильная красота.
- **База в style.json:** `enchanted_glade`, LUT `enchanted`.

```
Terraced cliffs of an ancient elven sanctuary beside a huge waterfall. Clean turquoise water falling in cascades into round pools, stone terraces, steps and small stone bridges, ruined columns. Enchanted trees with hanging vines and glowing teal droplets, glowing mushrooms, lilypads, moss with tiny lights. A stone arch gate with a curtain of falling water. Moonlit teal light, mist from the waterfall, a few pink flowers. Cold, strict, almost sterile beauty. No pipes, no barrels, no industry at all.
```

### Sumpmire — смоляные болота (H10–J12)

*«Всё, что Компания выливает, Sumpmire помнит»* — староста Lowwater

- **Ощущение:** сюда стекает всё, что выбрасывает столица. Болото живое, но больное: вода радужная, камыш чёрный у корней. Mirefolk живут на сваях и не уходят.
- **Свет и небо:** низкое серое небо, густой туман слоями, мутное солнце. Фиолетовое свечение в лужах смолы (`ooze_violet`), фонари на сваях (`fire_orange`).
- **Палитра:** оливковая и бурая вода, серо-зелёный камыш, чёрные прожилки, фиолетовые отливы.
- **Земля и высоты:** почти плоско: протоки, кочки, гати из досок, островки; выше только насыпь трубопровода.
- **Растительность:** камыш, кувшинки, сухие ели, светящиеся грибы на кочках, ряска.
- **Постройки и знаковые места:** Lowwater — деревня на сваях с мостками; The Gush — прорванная труба, из которой хлещет смола; утонувшая вышка; Smugglers’ Sluice — шлюз контрабандистов; перевёрнутые лодки.
- **Жизнь:** Mirefolk с шестами и лодками, болотные твари, Seepspawn, пиявки размером с собаку.
- **Избегать:** зелёного тропического болота; здесь холодно, ядовито и промышленно.
- **База в style.json:** новый `seep_marsh` (основа `storm_forest` без ливня, туман гуще), LUT новый `marsh`.

```
A polluted marsh downstream of an industrial city. Shallow channels of olive-brown water with oily rainbow film and violet-glowing tar puddles, black reeds, lilypads, dead spruces, mushrooms on hummocks. A village of stilt houses connected by plank walkways, lanterns on poles. A broken riveted pipeline on an embankment gushing black tar into the water, a half-sunken derrick, upturned boats. Low grey sky, thick layered mist, cold and toxic, not tropical.
```

### Drowned Coast — чёрный берег (I13–J14)

*«Море не берёт смолу. Оно её возвращает»*

- **Ощущение:** край мира. Чёрный песок, туман, прибой выносит то, что смола унесла в море. На мели — танкер «Святая Девятая».
- **Свет и небо:** серое штормовое небо, морская дымка, свет маяка или фонаря у пристани (`fire_orange`), фиолетовые пятна на воде (`ooze_violet`).
- **Палитра:** чёрный песок, серо-зелёное море, белая пена, ржавый корпус танкера.
- **Земля и высоты:** утёсы со стороны The Shelves (верёвочный спуск), полоса пляжа, бухты, отмели с камнями.
- **Растительность:** камыш и сухая трава у дюн, водоросли на камнях.
- **Постройки:** Saltjetty — причал контрабандистов с сараями, лебёдками и лодками; разбитые трубы на отмели; танкер The Hulk, лежащий на боку.
- **Жизнь:** контрабандисты, утопленники, крабы-падальщики, твари из трюма.
- **Избегать:** курортного пляжа и пиратской романтики.
- **База в style.json:** новый `salt_coast` (свет `autumn_frost` без инея, туман морской), LUT `storm_night` светлее.

```
A black sand coast under a grey stormy sky. Sea mist, white surf, grey-green water with violet oily patches. Cliffs on one side with a rope ladder going down. A smugglers' wooden jetty with sheds, winches and small boats, one warm lantern. Broken riveted pipes sticking out of the shallows. A huge rusty tanker ship run aground and lying on its side near the shore. Reeds and dry grass on the dunes, seaweed on rocks. Bleak, cold, the edge of the world.
```

## Ярус IV (30–40): сердце, вершина и дно

Самые узнаваемые картинки мира. Если на рекламный баннер пойдёт один кадр, это будет Pitch Lake с Chancery на берегу.

### Pitch Lake и Mothercut — смоляное озеро и главный карьер (F5–G7)

*«Озеро ничего не ест. Оно собирает»* — надпись у начала гати

- **Ощущение:** чёрное зеркало в центре мира. Корка морщинистая, как слоновья кожа, в трещинах стоит дождевая вода, лениво лопаются пузыри. Над озером дрожит марево. На северном берегу — гигантская воронка карьера, где работа не останавливается ни днём, ни ночью.
- **Свет и небо:** тяжёлое тёплое марево днём; ночью озеро отражает огни карьера и столицы. Радужная плёнка на корке, фиолетовые отливы в глубине (`ooze_violet`), огни лагерей (`fire_orange`).
- **Палитра:** глянцево-чёрный, графит, радужные разводы; охра и ржавчина карьера; серый деревянный настил гати.
- **Земля и высоты:** озеро — самая низкая и самая плоская точка мира, корка с мягкими пятнами. Карьер — самый глубокий провал: семь уступов вниз, на дне шахта Deepbore. Скалы Chancery и обрыв Glimmerfall стоят над озером стенами.
- **Растительность:** нет. Вместо неё — кости древних зверей, вплавленные в корку, и гигантские панцири.
- **Постройки:** The Causeway — гать из досок и свай через всё озеро с вагонетками; шагающие экскаваторы и вышки на уступах; четыре лагеря фракций на кромке (палатки, частоколы, флаги); эстакады труб к пристани.
- **Жизнь:** Mired — древние звери, поднявшиеся из смолы, Seepspawn, взрослые Husks, бригады Компании, патрули фракций.
- **Избегать:** лавы и вулкана; озеро чёрное и холодное, тёплое только марево.
- **База в style.json:** новый `tar_lake` (свет `village` теплее, туман-марево), LUT новый `tar_lake`.

```
A huge lake of black tar with a walkable wrinkled crust like elephant skin, rainwater in the cracks, slow bubbles, an iridescent rainbow film and deep violet sheen. Bones of ancient giant beasts and enormous insect shells half sunk in the crust. A long timber causeway on piles crosses the lake with mine carts. On the far shore a gigantic open-pit mine with seven ochre terraces going down, walking excavators and timber derricks on the ledges, a deep shaft at the bottom. Four faction camps with tents, palisades and banners on the rim. Heat haze above the tar, warm hazy light. No lava.
```

### The Greyteeth Pass — ледниковый перевал (A1–E2, сезон Исхода)

*«За Зубами нет ничего. Поэтому туда и уходят Husks».*

- **Ощущение:** единственное место без смолы. Синий лёд, тишина, в которой слышно, как трещит ледник. Чисто, но смертельно холодно.
- **Свет и небо:** яркое холодное солнце или метель; синие тени, белые блики. Свечение — `frost_blue` в трещинах.
- **Палитра:** белый снег, синий и бирюзовый лёд, серо-фиолетовые скалы, рыжие панцири Husks.
- **Земля и высоты:** ледяные террасы и трещины, снежные мосты, седловина с хижиной, ледопады; верховья Tallow — чистые голубые ручьи по льду.
- **Растительность:** почти нет, редкие кривые сосны у подножия.
- **Знаковые места:** хижина на седловине (E1); вмёрзшие в лёд древние панцири и звери; караван Husks, пробивающий путь.
- **Жизнь:** Rime Husks, ледяные огоньки, Frostbound Mired.
- **Избегать:** рождественской открытки; это суровая горная пустыня.
- **База в style.json:** новый `glacier` (основа `autumn_frost`, свет ярче и холоднее), LUT `autumn_frost` холоднее.

```
A high glacier pass between jagged grey mountains. Blue and turquoise glacier ice with deep crevasses, ice terraces, snow bridges, icefalls, clear blue meltwater streams running over the ice. Ancient giant shells and beasts frozen inside the ice. A small stone hut on the saddle with a thin smoke trail. A caravan of huge armoured creatures breaking a path through the snow. Bright cold sun, blue shadows, a little wind-blown snow. Harsh, silent, clean.
```

### The Deep Archive — катакомбы под Chancery (под F8)

*«Всё, что Церковь знает, она записала. Всё, что записала, она спрятала».*

- **Ощущение:** библиотека, превратившаяся в тюрьму. Под белой скалой стены чёрные и тёплые: снаружи к ним прижимается смола озера. Тишина, пыль, клетки с «святыми» штаммами.
- **Свет:** свечи и лампадки (`fire_orange`), холодный свет рунных замков на клетках (`frost_blue`), мятное свечение того, что сидит в клетках (`void_green`).
- **Палитра:** чёрный тёплый камень, пергамент, тёмное дерево стеллажей, воск свечей.
- **Высоты:** архивные галереи в несколько ярусов с лестницами-стремянками, колодцы между ярусами, нижние залы прямо под озером — со смолой, просачивающейся через свод.
- **Знаковые места:** стеллажи реестров до потолка, клетки со штаммами, зал Ордена Лампы с погасшими лампами рыцарей, келья архивариуса.
- **Жизнь:** сбежавшие штаммы, Archive Censers (стража), призраки рыцарей Ордена.
- **Избегать:** обычного склепа со скелетами; это архив и лаборатория.
- **База в style.json:** новый `catacomb` (основа `crypt_approach`), LUT `crypt`.

```
Catacombs and a secret archive deep under a cathedral. Black warm stone walls with tar slowly seeping through the vaulted ceiling, multi-level galleries with tall dark-wood shelves of ledgers and scrolls, ladders between levels, candles and small oil lamps. Iron cages with rune locks glowing ice blue, something inside glowing faint mint green. A hall of extinguished knightly lamps. Dust, silence, forbidden knowledge. Isometric view with the ceiling cut away.
```

## Ассеты окружения: что есть и что нужно

Сверено с `twilka-assets/raw/` на 19.12.2026. Итерации 1 и 2 закрыли P0 и P1 из `ASSETS.md`. Этого хватает на половину биомов почти целиком: Pitchwood, Lantern Hill, Hornwood, Rimewater, Highcroft. Главная дыра — **мотив смолы и нефтедобычи**: труб, вышек и смоляных луж почти нет, а без них мир выглядит как обычное фэнтези.

### Что уже есть

| Группа | Есть в `raw/` | Чем закрывает |
| --- | --- | --- |
| Земля (17 наборов) | грязь, галька, лесная подстилка, мох, трава, тропа, брусчатка, плиты склепа, сухая трава, листва, снег, утоптанный снег, лёд, иней, мокрый песок, две скалы | почти все природные биомы |
| Растительность (44) | ели S–XL, сухие ели, кусты, папоротник, трава, клевер, цветы, кувшинки, камыш, грибы, дубы, корни, брёвна, пни, ветки | Pitchwood, Hornwood, Rimewater, Sumpmire, Highcroft |
| Камни и рельеф | валуны, галька, прибрежные камни, блоки террас, 8 модулей обрыва, льдины, сугробы | все биомы, террасы Glimmerfall |
| Постройки | частокол, ворота, башни, вышка, дома S–L, таверна, сараи, лавки, мосты, причалы, заборы, замок (стены, башни, донжон, ворота) | Tarwell, Highcroft, Hornside, Saltjetty |
| Пропы (19) | бочки, ящики, мешки, телега, колодец, указатель, скамья, костёр, лодка, сундуки, фонарь, факелы, `prop_oil_rig` ×3 (вышка, качалка, хранилище) | все поселения |
| Руины и склеп | колонны, стены, рунные камни, трон-святилище, надгробия ×4, вход в склеп | Lantern Hill, Glimmerfall, Rimewater |
| Текстуры построек | доски, штукатурка, сланец, камыш, кладка, кора | все постройки |
| Свет, вода, VFX, декали | 3 HDRI, 6 LUT, вода и водопады, дождь, снег, туман, дым, огонь, жижа, следы, лужи, трещины, корни, ожог | все биомы |

**Не сделаны из старого списка (P2):** `veg_enchanted_tree`, `veg_mushroom_glow`, `veg_vines_hanging`, `ground_glow_moss`. Они нужны только для Glimmerfall.

### Новые биомы — без новых ассетов

Новый биом — это запись в `style.json` и LUT, а не модели. Добавить: `quarry`, `city`, `undercity`, `ash_heath`, `seep_marsh`, `salt_coast`, `tar_lake`, `glacier`, `catacomb`. Новые LUT: `city_smog`, `highcroft_noon`, `scorch`, `marsh`, `tar_lake`. Остальные биомы берут готовые LUT (см. «База в style.json» у каждого биома).

### Минимум 1 — мотив смолы и ярус I

Без этого набора мир не читается как Blackwick. Всё это нужно уже сейчас для Tarwell, Pitchwood, Lantern Hill и The Shelves.

| ID | Что | Где | Основа |
| --- | --- | --- | --- |
| `prop_pipe` ×6 | модули трубы: прямая, колено, тройник, вентиль, опора, прорыв | везде | новый; материал iron + сажа |
| `prop_derrick` ×3 | деревянная вышка с воротом и бадьёй; сломанная; утонувшая по пояс | Tarwell, Pitchwood, Shelves, Sumpmire | из `prop_oil_rig_01` |
| `prop_seep_pocket` ×2 | смоляной карман: чёрная лужа с пузырями и кромкой, малый и большой | Pitchwood и дальше везде | новый; пресет `ooze` + `decal_blood_ooze` |
| `decal_tar_stain` ×3 | потёки и пятна смолы на земле и стенах | везде | новые декали |
| `prop_grave_lantern` | фонарь на столбике у могилы | Lantern Hill | из `prop_lantern_01` |
| `prop_barrel_stack` | штабель бочек смолы | Tarwell, Wharf, Shelves | из `prop_barrel_01/02` |
| `ground_gravel` | щебень карьера | Shelves, Mothercut | CC0 (ambientCG Gravel) |
| `prop_crane` | деревянный кран-журавль | Shelves, Wharf, Mothercut | новый |
| `prop_minecart` + `prop_rail` ×2 | вагонетка и рельсы (прямые, поворот) | Shelves, Causeway, Mothercut | новые |

### Минимум 2 — ярус II

| ID | Что | Где | Основа |
| --- | --- | --- | --- |
| `bld_satyr_hollow` ×2 | жилище сатиров в корнях и дупле, землянка с круглой дверью | Hornwood, Satyr Row | новый, корни из `veg_roots` |
| `bld_tent` ×2 | палатка охотников, навес | Hornwood, лагеря Mothercut | новый, ткань — tint |
| `prop_trophy_rack` | стойка с рогами | Hornwood | новый |
| `prop_chalice` | каменная чаша | Hornwood (тайник) | новый, мелкий |
| `prop_husk_shell` ×2 | огромный пустой панцирь: целый и полузарытый | Rimewater, Pitch Lake, Greyteeth | новый, крупный |
| `prop_bell_spire` | колокольня, вмёрзшая в лёд | Rimewater | из `bld_tower_01` |
| `bld_chapel_S` | маленькая каменная часовня | Hermitage, Lantern Hill, Highcroft | из `ruin_*` + кладка |
| `ground_ash` | пепел с углями (emissive) | Scorch | CC0 + маска углей |
| `veg_tree_charred` ×2 | обугленный ствол | Scorch | из `veg_spruce_dead`, материал «уголь» |
| `bld_still_ruin` | сгоревшая перегонка: остов котла, трубы | Scorch | из `prop_oil_rig_03` |

### Позже — по ярусам III–IV и город

- **Glimmerfall:** четыре P2 из старого списка.
- **Sumpmire и побережье:** `bld_stilt_house` ×2 и `bld_walkway` (мостки), `ground_sand_black`, тушка танкера The Hulk (крупный уникальный меш).
- **Pitch Lake и Mothercut:** `ground_tar_crust` (корка с трещинами и мягкими пятнами), `prop_tar_bones`, `prop_excavator`, модули гати `bld_causeway`.
- **Greyteeth:** `ground_glacier` (из `ground_ice_cracked`), ледяные модули обрыва.
- **Подземелья:** `dun_sewer_*` (своды, канал, решётки) для Underways, `dun_archive_*` (стеллажи, клетки, лестницы) для Deep Archive.
- **Столица (следующие итерации):** `tex_brick` (закопчённый кирпич), городские дома `bld_house_city_*`, `bld_chancery_*` (базилика, колокольня, стена, Candle Gate), `bld_mansion_*` (4 фасада), `bld_assembly_rooms`, `bld_factory_still` и `prop_chimney`, `prop_tram` с рельсами, `prop_streetlamp`, интерьеры.

### Порядок

1. Записи биомов в `style.json` и 5 новых LUT — дёшево и сразу видно.
2. Минимум 1: трубы, вышки, смоляные карманы, потёки. После этого снять превью Pitchwood и Tarwell рядом с рефами из Nano Banana.
3. Минимум 2 — вместе с первым регионом яруса II.
4. Остальное — по мере того, как регионы входят в игру.

Рефы из Nano Banana кладите в `twilka-assets/docs/refs/biomes/<biome>_game.jpg` и `<biome>_mood.jpg`. Тогда `style_check.py frame` сможет снять с них целевую яркость кадра для новых биомов.
