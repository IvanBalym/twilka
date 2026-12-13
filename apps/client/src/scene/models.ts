import * as THREE from "three";
import spruceObj from "../assets/models/spruce.obj?raw";
import spruceMtl from "../assets/models/spruce.mtl?raw";

/**
 * Мини-парсер OBJ+MTL → одна BufferGeometry с вертекс-цветами из Kd.
 * Один материал на модель = один draw call на чанк инстансов.
 * Поддержка: v, f (n-угольники, индексы v/vt/vn, отрицательные), usemtl, newmtl/Kd.
 */
export function parseObj(obj: string, mtl: string, zUp = true): THREE.BufferGeometry {
  const kd: Record<string, [number, number, number]> = {};
  let cur = "";
  for (const raw of mtl.split("\n")) {
    const p = raw.trim().split(/\s+/);
    if (p[0] === "newmtl") cur = p[1];
    else if (p[0] === "Kd" && cur) kd[cur] = [Number(p[1]), Number(p[2]), Number(p[3])];
  }
  const verts: number[][] = [];
  const pos: number[] = [];
  const col: number[] = [];
  let color: [number, number, number] = [0.6, 0.6, 0.6];
  for (const raw of obj.split("\n")) {
    const p = raw.trim().split(/\s+/);
    if (p[0] === "v") {
      const x = Number(p[1]), y = Number(p[2]), z = Number(p[3]);
      verts.push(zUp ? [x, z, -y] : [x, y, z]);
    } else if (p[0] === "usemtl") {
      color = kd[p[1]] || color;
    } else if (p[0] === "f") {
      const ids = p.slice(1).map((s) => {
        const i = parseInt(s.split("/")[0], 10);
        return i < 0 ? verts.length + i : i - 1;
      });
      for (let k = 1; k < ids.length - 1; k++) {
        for (const i of [ids[0], ids[k], ids[k + 1]]) {
          const v = verts[i];
          pos.push(v[0], v[1], v[2]);
          col.push(color[0], color[1], color[2]);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals(); // не индексированная → гранёное (low-poly) освещение
  g.computeBoundingSphere();
  return g;
}

let spruce: THREE.BufferGeometry | null = null;
export function getSpruceGeometry() {
  return (spruce ??= parseObj(spruceObj, spruceMtl, true));
}
