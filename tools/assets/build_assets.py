#!/usr/bin/env python3
"""
Сборка игровых ассетов из паков KayKit (CC0) в компактные GLB для клиента.

  python3 tools/assets/build_assets.py <папка_с_распакованными_паками> [выход]

Выход по умолчанию: apps/client/public/assets/models
  characters/*.glb  — персонажи как есть (одна текстура внутри)
  anims/rig_medium.glb — только нужные анимации из разных файлов, без мешей манекена
  props/props.glb   — оружие/щиты одним файлом, корневые узлы названы prop_<id>

Что брать — в списках ниже. Никаких зависимостей кроме стандартной библиотеки.
"""
import glob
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
    for pid, pattern in PROPS.items():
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


def main():
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    root = sys.argv[1]
    here = os.path.dirname(os.path.abspath(__file__))
    out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(here, "../../apps/client/public/assets/models")
    for d in ("characters", "anims", "props"):
        os.makedirs(os.path.join(out, d), exist_ok=True)
    for mid, pattern in CHARACTERS.items():
        src = find(root, pattern)
        shutil.copyfile(src, os.path.join(out, "characters", f"{mid}.glb"))
    print(f"  characters: {len(CHARACTERS)}")
    build_anims(root, os.path.join(out, "anims", "rig_medium.glb"))
    build_props(root, os.path.join(out, "props", "props.glb"))


if __name__ == "__main__":
    main()
