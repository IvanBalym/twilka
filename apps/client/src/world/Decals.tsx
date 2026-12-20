import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { WorldIndex } from "@twilka/shared";
import { urls } from "../scene/assets";
import { worldClient } from "./worldClient";
import { addSight } from "./sight";

/**
 * Ground decals (tar stains, cracks, roots, leaves…): textures from twilka-assets (world_export.py -- decals →
 * build_assets.py --env → assets/models/decal), placements from index.json (`decal` / `decals` recipe steps).
 * Per loaded chunk, all decals of one texture are merged into one mesh: a small grid that follows the terrain,
 * lifted a few cm, drawn after the ground without depth writes. Leaves take the biome's vegetation tint; scorch and
 * ooze glow through an emissive mask. Placements come from recipes and from biome rules (biomes.jsonc → decals).
 */

const GRID = 6; // segments per side: enough to follow slopes on a 2–3 m decal
const LIFT = 0.04;

const loader = new THREE.TextureLoader();
const textures = new Map<string, THREE.Texture>();
function decalTexture(file: string, srgb = true) {
  let t = textures.get(file);
  if (!t) {
    t = loader.load(urls.file(file));
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    textures.set(file, t);
  }
  return t;
}

const materials = new Map<string, THREE.MeshStandardMaterial>();
function decalMaterial(id: string, def: NonNullable<WorldIndex["decalDefs"]>[string]) {
  let m = materials.get(id);
  if (!m) {
    const cutout = def.mode === "cutout";
    m = new THREE.MeshStandardMaterial({
      map: decalTexture(def.file),
      transparent: !cutout,
      alphaTest: cutout ? 0.5 : 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      roughness: 0.85,
      metalness: 0,
      vertexColors: true,
    });
    // scorch, ooze: grey mask × palette colour × strength (twilka-assets world_export.py DECAL_EMISSIVE)
    if (def.emissive) {
      m.emissiveMap = decalTexture(def.emissive.file, false);
      m.emissive = new THREE.Color(def.emissive.color);
      m.emissiveIntensity = def.emissive.strength;
    }
    addSight(m, false); // decals sit on the ground: same sight shadow
    materials.set(id, m);
  }
  return m;
}

function chunkKey(index: WorldIndex, x: number, z: number) {
  return `${Math.floor((x - index.bounds[0]) / index.chunkSize)}_${Math.floor((z - index.bounds[1]) / index.chunkSize)}`;
}

/** Decals of one chunk, merged per texture (built once the chunk's heights are in) */
function DecalChunk({ index, list }: { index: WorldIndex; list: NonNullable<WorldIndex["decals"]> }) {
  const meshes = useMemo(() => {
    const field = worldClient.field!;
    const byId = new Map<string, typeof list>();
    for (const d of list) (byId.get(d.id) ?? byId.set(d.id, []).get(d.id)!).push(d);
    const out: { id: string; geo: THREE.BufferGeometry; mat: THREE.Material }[] = [];
    const tint = new THREE.Color();
    for (const [id, items] of byId) {
      const def = index.decalDefs?.[id];
      if (!def) continue;
      const nv = (GRID + 1) * (GRID + 1);
      const pos = new Float32Array(items.length * nv * 3);
      const uv = new Float32Array(items.length * nv * 2);
      const col = new Float32Array(items.length * nv * 3);
      const idx: number[] = [];
      items.forEach((d, k) => {
        const [w, h] = def.size;
        const c = Math.cos(d.r), s = Math.sin(d.r);
        const h0 = field.heightAt(d.x, d.z);
        if (def.tint === "vegetation") {
          const bi = field.biomeAt(d.x, d.z);
          tint.set(index.biomes[bi]?.vegetationTint ?? "#ffffff");
        } else tint.setRGB(1, 1, 1);
        const base = k * nv;
        for (let j = 0; j <= GRID; j++)
          for (let i = 0; i <= GRID; i++) {
            const lx = (i / GRID - 0.5) * w * d.s, lz = (j / GRID - 0.5) * h * d.s;
            const x = d.x + lx * c + lz * s, z = d.z - lx * s + lz * c;
            // vertices over a chunk that isn't loaded fall back to the centre height
            const y = (field.chunkAt(x, z) ? field.heightAt(x, z) : h0) + LIFT;
            const v = base + j * (GRID + 1) + i;
            pos.set([x, y, z], v * 3);
            uv.set([i / GRID, 1 - j / GRID], v * 2);
            col.set([tint.r, tint.g, tint.b], v * 3);
          }
        for (let j = 0; j < GRID; j++)
          for (let i = 0; i < GRID; i++) {
            const a = base + j * (GRID + 1) + i, b = a + 1, cc = a + GRID + 1, dd = cc + 1;
            idx.push(a, cc, b, b, cc, dd);
          }
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      out.push({ id, geo, mat: decalMaterial(id, def) });
    }
    return out;
  }, [index, list]);
  useEffect(() => () => meshes.forEach((m) => m.geo.dispose()), [meshes]);
  return (
    <>
      {meshes.map((m) => (
        <mesh key={m.id} geometry={m.geo} material={m.mat} renderOrder={1} receiveShadow />
      ))}
    </>
  );
}

export function Decals({ index, chunks }: { index: WorldIndex; chunks: { id: string }[] }) {
  const byChunk = useMemo(() => {
    const map = new Map<string, NonNullable<WorldIndex["decals"]>>();
    for (const d of index.decals ?? []) {
      const key = chunkKey(index, d.x, d.z);
      (map.get(key) ?? map.set(key, []).get(key)!).push(d);
    }
    return map;
  }, [index]);
  return (
    <>
      {chunks.map((c) => {
        const list = byChunk.get(c.id);
        return list && worldClient.field?.chunks.has(c.id) ? <DecalChunk key={c.id} index={index} list={list} /> : null;
      })}
    </>
  );
}
