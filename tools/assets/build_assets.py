#!/usr/bin/env python3
"""
Сборка игровых ассетов в компактные GLB для клиента.

  python3 tools/assets/build_assets.py <папка_с_распакованными_паками> [выход]     # KayKit (CC0)
  python3 tools/assets/build_assets.py --env <twilka-assets> [выход]               # наше окружение

Выход по умолчанию: apps/client/public/assets/models
  characters/*.glb  — Nightfall meshes on Rig_Medium
  anims/rig_medium.glb — только нужные анимации из разных файлов, без мешей манекена
  props/props.glb   — оружие/щиты одним файлом, корневые узлы названы prop_<id>
  env/<группа>.glb  — (--env) модели окружения из twilka-assets/raw по каталогу export/world/catalog.jsonc:
                      узел prop_<id> — LOD0, prop_<id>__lod1 — LOD1 (если есть); картинки и материалы
                      без повторов; группы — ENV_GROUPS
  ground/<id>.png   — (--env) albedo материалов земли 256² из twilka-assets/export/world/ground
  decal/<id>.png    — (--env) декали на земле 256² RGBA из twilka-assets/export/world/decal
  fx/biome_*.json   — (--env) частицы биомов из twilka-assets/raw/fx/effects с их текстурами fx/*.png;
                      цвета палитры заранее переведены в linear rgb (поля rgb, colors_rgb, smoke_rgb),
                      "biome:fog" остаётся — клиент берёт туман биома игры

Что брать — в списках ниже. Никаких зависимостей кроме стандартной библиотеки.
"""
import glob
import hashlib
import json
import os
import shutil
import struct
import sys

CHARACTERS = {
    # id модели в игре : шаблон пути внутри паков
    "Ranger": "KayKit_Adventurers*/**/Characters/gltf/Ranger.glb",
    "Rogue": "KayKit_Adventurers*/**/Characters/gltf/Rogue.glb",
    "Knight": "KayKit_Adventurers*/**/Characters/gltf/Knight.glb",
    "Mage": "KayKit_Adventurers*/**/Characters/gltf/Mage.glb",
    "Skeleton_Minion": "KayKit_Skeletons*/**/characters/gltf/Skeleton_Minion.glb",
    "Skeleton_Warrior": "KayKit_Skeletons*/**/characters/gltf/Skeleton_Warrior.glb",
    "Skeleton_Rogue": "KayKit_Skeletons*/**/characters/gltf/Skeleton_Rogue.glb",
    "Skeleton_Mage": "KayKit_Skeletons*/**/characters/gltf/Skeleton_Mage.glb",
}

ANIM_SOURCES = "KayKit_Character_Animations*/**/Animations/gltf/Rig_Medium/Rig_Medium_*.glb"
ANIMS = [
    "Idle_A", "Running_A", "Walking_A", "Death_A", "Hit_A", "Spawn_Ground", "Use_Item",
    "Melee_1H_Attack_Chop", "Melee_1H_Attack_Slice_Diagonal", "Melee_2H_Attack_Chop", "Melee_Unarmed_Attack_Punch_A",
    "Ranged_Magic_Shoot", "Ranged_Magic_Spellcasting",
    "Skeletons_Idle", "Skeletons_Walking", "Skeletons_Death", "Skeletons_Awaken_Standing", "Skeletons_Taunt",
]

PROPS = {
    "sword_1handed": "KayKit_Adventurers*/**/Assets/gltf/sword_1handed.gltf",
    "axe_2handed": "KayKit_Adventurers*/**/Assets/gltf/axe_2handed.gltf",
    "staff": "KayKit_Adventurers*/**/Assets/gltf/staff.gltf",
    "dagger": "KayKit_Adventurers*/**/Assets/gltf/dagger.gltf",
    "shield_round": "KayKit_Adventurers*/**/Assets/gltf/shield_round.gltf",
    "Skeleton_Blade": "KayKit_Skeletons*/**/assets/gltf/Skeleton_Blade.gltf",
    "Skeleton_Axe": "KayKit_Skeletons*/**/assets/gltf/Skeleton_Axe.gltf",
    "Skeleton_Staff": "KayKit_Skeletons*/**/assets/gltf/Skeleton_Staff.gltf",
    "Skeleton_Shield_Small_A": "KayKit_Skeletons*/**/assets/gltf/Skeleton_Shield_Small_A.gltf",
    "Skeleton_Shield_Large_A": "KayKit_Skeletons*/**/assets/gltf/Skeleton_Shield_Large_A.gltf",
    # окружение: лес
    "Bush_1_A": "KayKit_Forest_Nature*/**/Assets/gltf/Bush_1_A_Color1.gltf",
    "Bush_2_A": "KayKit_Forest_Nature*/**/Assets/gltf/Bush_2_A_Color1.gltf",
    "Bush_2_C": "KayKit_Forest_Nature*/**/Assets/gltf/Bush_2_C_Color1.gltf",
    "Bush_4_A": "KayKit_Forest_Nature*/**/Assets/gltf/Bush_4_A_Color1.gltf",
    "Grass_1_A": "KayKit_Forest_Nature*/**/Assets/gltf/Grass_1_A_Color1.gltf",
    "Grass_2_A": "KayKit_Forest_Nature*/**/Assets/gltf/Grass_2_A_Color1.gltf",
    "Rock_1_A": "KayKit_Forest_Nature*/**/Assets/gltf/Rock_1_A_Color1.gltf",
    "Rock_2_B": "KayKit_Forest_Nature*/**/Assets/gltf/Rock_2_B_Color1.gltf",
    "Rock_3_C": "KayKit_Forest_Nature*/**/Assets/gltf/Rock_3_C_Color1.gltf",
    "Tree_1_A": "KayKit_Forest_Nature*/**/Assets/gltf/Tree_1_A_Color1.gltf",
    "Tree_2_A": "KayKit_Forest_Nature*/**/Assets/gltf/Tree_2_A_Color1.gltf",
    "Tree_4_A": "KayKit_Forest_Nature*/**/Assets/gltf/Tree_4_A_Color1.gltf",
    "Tree_Bare_1_A": "KayKit_Forest_Nature*/**/Assets/gltf/Tree_Bare_1_A_Color1.gltf",
    "Tree_Bare_2_A": "KayKit_Forest_Nature*/**/Assets/gltf/Tree_Bare_2_A_Color1.gltf",
    # окружение: склеп, лут
    "wall": "KayKit_Dungeon_Pack*/**/Assets/gltf/wall.gltf",
    "pillar": "KayKit_Dungeon_Pack*/**/Assets/gltf/pillar.gltf",
    "torch_mounted": "KayKit_Dungeon_Pack*/**/Assets/gltf/torch_mounted.gltf",
    "floor_tile_large": "KayKit_Dungeon_Pack*/**/Assets/gltf/floor_tile_large.gltf",
    "floor_dirt_large": "KayKit_Dungeon_Pack*/**/Assets/gltf/floor_dirt_large.gltf",
    "rubble_large": "KayKit_Dungeon_Pack*/**/Assets/gltf/rubble_large.gltf",
    "barrel_large": "KayKit_Dungeon_Pack*/**/Assets/gltf/barrel_large.gltf",
    "barrel_small": "KayKit_Dungeon_Pack*/**/Assets/gltf/barrel_small.gltf",
    "chest": "KayKit_Dungeon_Pack*/**/Assets/gltf/chest.gltf",
    "chest_gold": "KayKit_Dungeon_Pack*/**/Assets/gltf/chest_gold.gltf",
    "crates_stacked": "KayKit_Dungeon_Pack*/**/Assets/gltf/crates_stacked.gltf",
    "coin_stack_small": "KayKit_Dungeon_Pack*/**/Assets/gltf/coin_stack_small.gltf",
    "bottle_A_brown": "KayKit_Dungeon_Pack*/**/Assets/gltf/bottle_A_brown.gltf",
    "bottle_A_green": "KayKit_Dungeon_Pack*/**/Assets/gltf/bottle_A_green.gltf",
    "banner_red": "KayKit_Dungeon_Pack*/**/Assets/gltf/banner_red.gltf",
    "candle_lit": "KayKit_Dungeon_Pack*/**/Assets/gltf/candle_lit.gltf",
    "box_small": "KayKit_Dungeon_Pack*/**/Assets/gltf/box_small.gltf",
    # лут: ресурсы
    "Stone_Chunks_Small": "KayKit_ResourceBits*/**/Assets/gltf/Stone_Chunks_Small.gltf",
    "Iron_Nuggets": "KayKit_ResourceBits*/**/Assets/gltf/Iron_Nuggets.gltf",
    "Silver_Nugget_Large": "KayKit_ResourceBits*/**/Assets/gltf/Silver_Nugget_Large.gltf",
    "Gold_Nuggets": "KayKit_ResourceBits*/**/Assets/gltf/Gold_Nuggets.gltf",
}


def find(root, pattern):
    hits = sorted(glob.glob(os.path.join(root, pattern), recursive=True))
    if not hits:
        raise SystemExit(f"не найдено: {pattern}")
    return hits[0]


def read_glb(path):
    b = open(path, "rb").read()
    jlen = struct.unpack("<I", b[12:16])[0]
    j = json.loads(b[20:20 + jlen])
    off = 20 + jlen
    binc = b""
    if off < len(b):
        blen = struct.unpack("<I", b[off:off + 4])[0]
        binc = b[off + 8:off + 8 + blen]
    return j, binc


def read_gltf(path):
    j = json.load(open(path))
    base = os.path.dirname(path)
    bufs = [open(os.path.join(base, bf["uri"]), "rb").read() for bf in j.get("buffers", [])]
    return j, bufs, base


def write_glb(path, j, binc):
    while len(binc) % 4:
        binc += b"\0"
    j["buffers"] = [{"byteLength": len(binc)}]
    js = json.dumps(j, separators=(",", ":")).encode()
    while len(js) % 4:
        js += b" "
    total = 12 + 8 + len(js) + 8 + len(binc)
    with open(path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total))
        f.write(struct.pack("<II", len(js), 0x4E4F534A) + js)
        f.write(struct.pack("<II", len(binc), 0x004E4942) + binc)


class Builder:
    """Накопитель бинарного буфера и bufferView/accessor"""

    def __init__(self):
        self.bin = bytearray()
        self.views = []
        self.accessors = []

    def add_view(self, data, target=None):
        while len(self.bin) % 4:
            self.bin += b"\0"
        v = {"buffer": 0, "byteOffset": len(self.bin), "byteLength": len(data)}
        if target:
            v["target"] = target
        self.bin += data
        self.views.append(v)
        return len(self.views) - 1

    def copy_accessor(self, j, bufs, ai, cache):
        key = ai
        if key in cache:
            return cache[key]
        a = dict(j["accessors"][ai])
        bv = j["bufferViews"][a["bufferView"]]
        src = bufs[bv.get("buffer", 0)]
        start = bv.get("byteOffset", 0)
        data = src[start:start + bv["byteLength"]]
        nv = dict(bv)
        nv_idx = self.add_view(data, bv.get("target"))
        if "byteStride" in bv:
            self.views[nv_idx]["byteStride"] = bv["byteStride"]
        a["bufferView"] = nv_idx
        self.accessors.append(a)
        cache[key] = len(self.accessors) - 1
        return cache[key]


def build_anims(root, out):
    files = sorted(glob.glob(os.path.join(root, ANIM_SOURCES), recursive=True))
    if not files:
        raise SystemExit("не найдены анимации Rig_Medium")
    base_j, _ = read_glb(files[0])
    nodes = []
    for n in base_j["nodes"]:
        m = {k: v for k, v in n.items() if k in ("name", "children", "translation", "rotation", "scale", "matrix")}
        nodes.append(m)
    name_to_idx = {n.get("name"): i for i, n in enumerate(nodes)}
    b = Builder()
    anims = []
    found = set()
    for f in files:
        j, binc = read_glb(f)
        cache = {}
        for an in j.get("animations", []):
            if an["name"] not in ANIMS or an["name"] in found:
                continue
            found.add(an["name"])
            samplers = []
            for s in an["samplers"]:
                samplers.append({
                    "input": b.copy_accessor(j, [binc], s["input"], cache),
                    "output": b.copy_accessor(j, [binc], s["output"], cache),
                    "interpolation": s.get("interpolation", "LINEAR"),
                })
            channels = []
            for c in an["channels"]:
                nname = j["nodes"][c["target"]["node"]]["name"]
                if nname not in name_to_idx:
                    continue
                channels.append({"sampler": c["sampler"], "target": {"node": name_to_idx[nname], "path": c["target"]["path"]}})
            anims.append({"name": an["name"], "samplers": samplers, "channels": channels})
    missing = [a for a in ANIMS if a not in found]
    if missing:
        print("  ! нет анимаций:", missing)
    out_j = {
        "asset": {"version": "2.0", "generator": "twilka build_assets"},
        "scene": 0,
        "scenes": base_j["scenes"],
        "nodes": nodes,
        "animations": anims,
        "accessors": b.accessors,
        "bufferViews": b.views,
    }
    write_glb(out, out_j, bytes(b.bin))
    print(f"  anims: {len(anims)} клипов, {os.path.getsize(out) // 1024}K")


def build_props(root, out):
    b = Builder()
    out_j = {"asset": {"version": "2.0", "generator": "twilka build_assets"}, "scene": 0,
             "scenes": [{"nodes": []}], "nodes": [], "meshes": [], "materials": [],
             "textures": [], "images": [], "samplers": [{"magFilter": 9728, "minFilter": 9728}]}
    image_by_file = {}
    material_by_key = {}
    from nightfall import add_armament
    for pid, pattern in PROPS.items():
        if pid.startswith("Skeleton_") or pid in ("sword_1handed", "axe_2handed", "staff", "dagger", "shield_round"):
            add_armament(pid, out_j, b)
            continue
        path = find(root, pattern)
        j, bufs, base = read_gltf(path)
        cache = {}
        mat_map = {}
        for mi, m in enumerate(j.get("materials", [])):
            m = json.loads(json.dumps(m))
            tex = m.get("pbrMetallicRoughness", {}).get("baseColorTexture")
            img_file = None
            if tex is not None:
                img_file = j["images"][j["textures"][tex["index"]]["source"]]["uri"]
            key = (m.get("name"), img_file)
            if key not in material_by_key:
                if img_file:
                    if img_file not in image_by_file:
                        data = open(os.path.join(base, img_file), "rb").read()
                        vi = b.add_view(data)
                        out_j["images"].append({"bufferView": vi, "mimeType": "image/png", "name": img_file})
                        out_j["textures"].append({"source": len(out_j["images"]) - 1, "sampler": 0})
                        image_by_file[img_file] = len(out_j["textures"]) - 1
                    m["pbrMetallicRoughness"]["baseColorTexture"] = {"index": image_by_file[img_file]}
                out_j["materials"].append(m)
                material_by_key[key] = len(out_j["materials"]) - 1
            mat_map[mi] = material_by_key[key]
        # один корневой узел на проп; меши копируем
        roots = j["scenes"][j.get("scene", 0)]["nodes"]
        node_map = {}

        def copy_node(ni):
            n = j["nodes"][ni]
            nn = {k: v for k, v in n.items() if k in ("name", "translation", "rotation", "scale", "matrix")}
            if "mesh" in n:
                mesh = json.loads(json.dumps(j["meshes"][n["mesh"]]))
                for pr in mesh["primitives"]:
                    pr["attributes"] = {k: b.copy_accessor(j, bufs, v, cache) for k, v in pr["attributes"].items()}
                    if "indices" in pr:
                        pr["indices"] = b.copy_accessor(j, bufs, pr["indices"], cache)
                    if "material" in pr:
                        pr["material"] = mat_map[pr["material"]]
                out_j["meshes"].append(mesh)
                nn["mesh"] = len(out_j["meshes"]) - 1
            out_j["nodes"].append(nn)
            idx = len(out_j["nodes"]) - 1
            node_map[ni] = idx
            kids = [copy_node(c) for c in n.get("children", [])]
            if kids:
                out_j["nodes"][idx]["children"] = kids
            return idx

        kids = [copy_node(r) for r in roots]
        out_j["nodes"].append({"name": "prop_" + pid, "children": kids})
        out_j["scenes"][0]["nodes"].append(len(out_j["nodes"]) - 1)
    out_j["accessors"] = b.accessors
    out_j["bufferViews"] = b.views
    write_glb(out, out_j, bytes(b.bin))
    print(f"  props: {len(PROPS)} моделей, {os.path.getsize(out) // 1024}K")


# категория raw/<кат>/ → группа env/<группа>.glb (грузятся вместе, делёж — чтобы правка одной группы
# не меняла остальные файлы в кеше браузера)
ENV_GROUPS = {"veg": "veg", "rock": "rock", "ice": "rock", "snow": "rock", "cliff": "cliff", "cave": "cave",
              "bld": "bld", "water": "bld", "prop": "prop", "ruin": "prop", "crypt": "prop", "grave": "prop"}


def read_jsonc(path):
    return json.loads("\n".join(l for l in open(path, encoding="utf-8") if not l.lstrip().startswith("//")))


def copy_mesh_node(j, binc, ni, b, cache, mat_map):
    """Узел со всеми потомками, меши копируются в общий буфер."""
    out = []

    def rec(i):
        n = j["nodes"][i]
        nn = {k: v for k, v in n.items() if k in ("translation", "rotation", "scale", "matrix")}
        if "mesh" in n:
            mesh = json.loads(json.dumps(j["meshes"][n["mesh"]]))
            for pr in mesh["primitives"]:
                mat = j["materials"][pr["material"]] if "material" in pr else {}
                # UV stay for an embedded texture and for extras.tiling (game-side tiling texture, UV in tiles)
                textured = "baseColorTexture" in mat.get("pbrMetallicRoughness", {}) or "tiling" in mat.get("extras", {})
                attrs = {}
                for k, v in pr["attributes"].items():
                    if k == "TEXCOORD_0" and not textured:
                        continue                 # UV без текстуры клиенту не нужны (Lambert без map)
                    attrs[k] = b.copy_accessor(j, [binc], v, cache)
                pr["attributes"] = attrs
                if "indices" in pr:
                    pr["indices"] = b.copy_accessor(j, [binc], pr["indices"], cache)
                if "material" in pr:
                    pr["material"] = mat_map[pr["material"]]
            nn["mesh"] = mesh
        kids = [rec(c) for c in n.get("children", [])]
        if kids:
            nn["children"] = kids
        out.append(nn)
        return nn

    return rec(ni)


def build_env(assets, out):
    catalog = read_jsonc(os.path.join(assets, "export", "world", "catalog.jsonc"))
    mt_path = os.path.join(assets, "export", "world", "modeltex.jsonc")
    modeltex = {r["id"]: r for r in read_jsonc(mt_path)} if os.path.exists(mt_path) else {}
    groups = {}
    for e in catalog:
        if e["model"] != e["id"]:
            continue                             # вариант чужой модели (<id>_far → prop_<id>__lod1)
        cat = e["file"].split("/")[0]
        g = ENV_GROUPS.get(cat)
        if g is None:
            raise SystemExit(f"нет группы для категории {cat} ({e['id']}) — добавь в ENV_GROUPS")
        groups.setdefault(g, []).append(e)
    os.makedirs(os.path.join(out, "env"), exist_ok=True)
    total = 0
    for g, entries in sorted(groups.items()):
        b = Builder()
        out_j = {"asset": {"version": "2.0", "generator": "twilka build_assets --env"}, "scene": 0,
                 "scenes": [{"nodes": []}], "nodes": [], "meshes": [], "materials": [],
                 "textures": [], "images": [], "samplers": [{"magFilter": 9729, "minFilter": 9987}]}
        image_by_hash, material_by_key = {}, {}
        for e in sorted(entries, key=lambda e: e["id"]):
            j, binc = read_glb(os.path.join(assets, "raw", e["file"]))
            cache = {}
            tex_map = {}
            for ti, t in enumerate(j.get("textures", [])):
                im = j["images"][t["source"]]
                bv = j["bufferViews"][im["bufferView"]]
                data = binc[bv.get("byteOffset", 0):bv.get("byteOffset", 0) + bv["byteLength"]]
                h = hashlib.md5(data).hexdigest()
                if h not in image_by_hash:
                    vi = b.add_view(data)
                    out_j["images"].append({"bufferView": vi, "mimeType": im.get("mimeType", "image/png"),
                                            "name": im.get("name", "")})
                    out_j["textures"].append({"source": len(out_j["images"]) - 1, "sampler": 0})
                    image_by_hash[h] = len(out_j["textures"]) - 1
                tex_map[ti] = image_by_hash[h]
            mat_map = {}
            for mi, m in enumerate(j.get("materials", [])):
                m = json.loads(json.dumps(m))
                ex = m.get("extras", {})
                tid = ex.get("triplanar") or os.path.basename(ex.get("tiling", ""))
                if tid:                              # tile size for the game shader (export/world/modeltex.jsonc)
                    if tid not in modeltex:
                        raise SystemExit(f"{e['id']}: нет текстуры {tid} в modeltex.jsonc — world_export.py -- modeltex")
                    ex["tile_m"] = modeltex[tid]["tile_m"]
                bct = m.get("pbrMetallicRoughness", {}).get("baseColorTexture")
                if bct is not None:
                    bct["index"] = tex_map[bct["index"]]
                for k in ("normalTexture", "occlusionTexture", "emissiveTexture"):
                    m.pop(k, None)                   # клиент на Lambert: карты не используются
                m.get("pbrMetallicRoughness", {}).pop("metallicRoughnessTexture", None)
                key = json.dumps(m, sort_keys=True)
                if key not in material_by_key:
                    out_j["materials"].append(m)
                    material_by_key[key] = len(out_j["materials"]) - 1
                mat_map[mi] = material_by_key[key]
            roots = j["scenes"][j.get("scene", 0)]["nodes"]
            named = {j["nodes"][r].get("name", ""): r for r in roots}
            lod0 = named.get(e["id"] + "_LOD0", named.get(e["id"], roots[0]))
            parts = [("prop_" + e["id"], lod0)]
            if e["id"] + "_LOD1" in named:
                parts.append(("prop_" + e["id"] + "__lod1", named[e["id"] + "_LOD1"]))
            for name, ri in parts:
                tree = copy_mesh_node(j, binc, ri, b, cache, mat_map)

                def flat(nn):                    # вложенное дерево → плоский список узлов glTF
                    kids = [flat(c) for c in nn.pop("children", [])]
                    if "mesh" in nn:
                        out_j["meshes"].append(nn["mesh"])
                        nn["mesh"] = len(out_j["meshes"]) - 1
                    out_j["nodes"].append(nn)
                    idx = len(out_j["nodes"]) - 1
                    if kids:
                        out_j["nodes"][idx]["children"] = kids
                    return idx
                child = flat(tree)
                out_j["nodes"].append({"name": name, "children": [child]})
                out_j["scenes"][0]["nodes"].append(len(out_j["nodes"]) - 1)
        out_j["accessors"] = b.accessors
        out_j["bufferViews"] = b.views
        if not out_j["images"]:
            for k in ("textures", "images", "samplers"):
                del out_j[k]
        path = os.path.join(out, "env", g + ".glb")
        write_glb(path, out_j, bytes(b.bin))
        total += os.path.getsize(path)
        print(f"  env/{g}.glb: {len(entries)} моделей, {len(out_j['materials'])} материалов, "
              f"{len(out_j.get('images', []))} картинок, {os.path.getsize(path) // 1024}K")
    gsrc = os.path.join(assets, "export", "world", "ground")
    gdst = os.path.join(out, "ground")
    os.makedirs(gdst, exist_ok=True)
    n = 0
    for f in sorted(os.listdir(gsrc)):
        if f.endswith(".png"):
            shutil.copyfile(os.path.join(gsrc, f), os.path.join(gdst, f))
            n += 1
    # ground decals (world_export.py -- decals): RGBA 256², manifest world/decals.jsonc
    dsrc = os.path.join(assets, "export", "world", "decal")
    ddst = os.path.join(out, "decal")
    nd = 0
    if os.path.isdir(dsrc):
        os.makedirs(ddst, exist_ok=True)
        for f in sorted(os.listdir(dsrc)):
            if f.endswith(".png"):
                shutil.copyfile(os.path.join(dsrc, f), os.path.join(ddst, f))
                nd += 1
    # model textures (world_export.py -- modeltex): detail maps for extras.tiling / extras.triplanar
    msrc = os.path.join(assets, "export", "world", "modeltex")
    mdst = os.path.join(out, "modeltex")
    nm = 0
    if os.path.isdir(msrc):
        os.makedirs(mdst, exist_ok=True)
        for f in sorted(os.listdir(msrc)):
            if f.endswith(".png"):
                shutil.copyfile(os.path.join(msrc, f), os.path.join(mdst, f))
                nm += 1
    # HUD portraits of the forms (tools/blender/portraits.py): raw/ui/portraits → ui/portraits
    psrc = os.path.join(assets, "raw", "ui", "portraits")
    pdst = os.path.join(out, "ui", "portraits")
    npo = 0
    if os.path.isdir(psrc):
        os.makedirs(pdst, exist_ok=True)
        for f in sorted(os.listdir(psrc)):
            if f.endswith(".png"):
                shutil.copyfile(os.path.join(psrc, f), os.path.join(pdst, f))
                npo += 1
    print(f"  env: {total // 1024}K всего; ground: {n} текстур; decal: {nd}; modeltex: {nm}; portraits: {npo}")


def _lin(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [round(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4, 5) for v in c]


def build_fx(assets, out):
    """Эффекты biome_*: JSON с заранее разрешёнными цветами + текстуры, на которые они ссылаются."""
    style = json.load(open(os.path.join(assets, "style", "style.json"), encoding="utf-8"))
    pal = style["emissive"]["palette"]

    def color(spec):
        if spec.startswith("#"):
            return _lin(spec)
        if spec.startswith("albedo:"):
            return _lin(style["albedo_colors"][spec[7:]])
        if spec.startswith("tint:"):
            return _lin(style["vegetation_tints"][spec[5:]])
        if spec.startswith("biome:"):
            return None
        key, _, part = spec.partition(".")
        return _lin(pal[key][part or "core"])

    src = os.path.join(assets, "raw", "fx")
    dst = os.path.join(out, "fx")
    os.makedirs(dst, exist_ok=True)
    books = json.load(open(os.path.join(src, "fx_flipbooks.json"), encoding="utf-8"))
    textures = set()
    ids = []
    for f in sorted(glob.glob(os.path.join(src, "effects", "biome_*.json"))):
        e = json.load(open(f, encoding="utf-8"))
        for em in e["emitters"]:
            textures.add(em["texture"])
            if em["texture"] in books:
                em["grid"] = books[em["texture"]]["grid"]
                em["frames"] = books[em["texture"]]["frames"]
            if "color" in em:
                em["rgb"] = color(em["color"])
            if "colors" in em:
                em["colors_rgb"] = [color(c) for c in em["colors"]]
            if "smoke" in em:
                em["smoke_rgb"] = [_lin(h) for h in style["emissive"]["smoke"][em["smoke"]]]
        e.pop("preview", None)
        with open(os.path.join(dst, os.path.basename(f)), "w", encoding="utf-8") as fo:
            json.dump(e, fo, ensure_ascii=False, separators=(",", ":"))
        ids.append(e["id"])
    for t in sorted(textures):
        shutil.copyfile(os.path.join(src, t + ".png"), os.path.join(dst, t + ".png"))
    size = sum(os.path.getsize(os.path.join(dst, x)) for x in os.listdir(dst))
    print(f"  fx: {len(ids)} эффектов, {len(textures)} текстур, {size // 1024}K")


def main():
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    here = os.path.dirname(os.path.abspath(__file__))
    if sys.argv[1] == "--env":
        if len(sys.argv) < 3:
            raise SystemExit(__doc__)
        out = sys.argv[3] if len(sys.argv) > 3 else os.path.join(here, "../../apps/client/public/assets/models")
        overlay = os.path.join(sys.argv[2], "export", "nightfall")
        if not os.path.isdir(overlay):
            raise SystemExit("Run bash tools/nightfall.sh in twilka-assets first")
        build_env(sys.argv[2], out)
        build_fx(sys.argv[2], out)
        shutil.copytree(overlay, out, dirs_exist_ok=True)
        return
    root = sys.argv[1]
    out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(here, "../../apps/client/public/assets/models")
    for d in ("characters", "anims", "props"):
        os.makedirs(os.path.join(out, d), exist_ok=True)
    from nightfall import build
    for mid, pattern in CHARACTERS.items():
        src = find(root, pattern)
        build(src, os.path.join(out, "characters", f"{mid}.glb"))
    print(f"  characters: {len(CHARACTERS)}")
    build_anims(root, os.path.join(out, "anims", "rig_medium.glb"))
    build_props(root, os.path.join(out, "props", "props.glb"))


if __name__ == "__main__":
    main()
