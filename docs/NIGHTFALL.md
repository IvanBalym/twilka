# Blackwick Nightfall

<img src="nightfall/title.png" width="30%" alt="Start screen"> <img src="nightfall/village.png" width="30%" alt="Tarwell"> <img src="nightfall/crypt_approach.png" width="30%" alt="Lantern Hill">

The village frame includes the final painted HUD. The forest and crypt captures and counters predate the last HUD sprite swap.

![Playable model set rendered with the idle clips](nightfall/roster.png)

The eight live character IDs keep the existing Rig_Medium skeleton and animation names. The figures and ten hand props are generated from faceted cross sections with painted vertex colours. The static miner sculpt is separate. The extra miner portrait does not change the player's class or model.

The title, inventory and HUD use painted sheets from the matching twilka-assets branch. The live UI kit is packages/ui. The standalone design showcase is independent.

## Art rebuild

From sibling checkouts of both art/blackwick-nightfall branches, run the following in twilka. The sheets require Bash and ImageMagick 6 with WebP support. Normal client builds use the committed assets.

```sh
bash ../twilka-assets/tools/nightfall.sh
python3 tools/assets/build_assets.py ../twilka-assets/packs
python3 tools/assets/build_assets.py --env ../twilka-assets
npm run world -- build --all
npm run dev:client
```

The --env step also repacks legacy environment groups. Review unrelated binary changes before staging. When using VITE_ASSETS_URL, deploy the updated model tree to the CDN. CSS art remains on the client origin.

## World

The path painter samples road distance separately from clearing distance. This preserves paving through Tarwell plaza while keeping the clearing free of scattered obstacles. The company walk leads from the main road to the fire, then to the merchant. Lanterns and banners are non-solid. The shared ground shader warps painted tiles in world coordinates. All 18 terrain materials have matching height layers. The eleven building and landscape detail maps retain the existing material names.

## Review

The six 390×844 headless WebGL samples in [stats.json](nightfall/stats.json) measure visible geometry, not device frame time. See tools/shots for capture instructions. The static validator still flags a dense 2×2 window and isolated plateau areas. Test touch controls, occlusion and readability on actual phones. Existing animation timing, encounter logic, FX sheets, decals and legacy fallback props remain in place.
