import assert from "node:assert/strict";
import { Veil, rayFading } from "../apps/client/src/world/veil";
import { ITEMS, shapeCells, shapeSize } from "@twilka/shared";
import { getGeometry, OpenWorld } from "../apps/server/src/geometry";
const mask = new Veil([-40, -40, 40, 40]);
const wall = (x: number, z: number) => (x >= 3 && x <= 4 && Math.abs(z) < 3 ? 8 : 0);
const k = mask.offset(7, 0);
mask.cast(0, 0, wall, true);
assert.equal(mask.data[k+1], 0);
assert.equal(mask.data[k+3], 0);
assert.equal(mask.data[mask.offset(1,0)+1], 255);
mask.cast(9, 0, wall);
assert.equal(mask.data[k+1], 255);
mask.cast(0, 0, wall);
assert.deepEqual([...mask.data.slice(k,k+4)], [255,0,255,255]);
mask.cast(-30,0,wall,true);
assert.equal(mask.data[k+1],0);
assert.equal(mask.data[k+3],255);
assert.equal(mask.data[mask.offset(34,34)+3],0);
// light fades inside a wood: its edge is lit, its depth is not; an object is lit as a whole from the hero's side
const wood = new Veil([-40, -40, 40, 40]);
const list = Float32Array.from([6, 0, 0.8, 16, 0, 0.8]);
wood.cast(0, 0, (x: number) => (x > 5 ? 0.95 : 0), true, [list]);
assert(wood.data[wood.offset(5.6, 0) + 1] > 120);
assert(wood.data[wood.offset(12, 0) + 1] < 5);
assert(wood.objects[wood.offset(6.003, 0.003) + 1] > 200);
assert(wood.objects[wood.offset(16.003, 0.003) + 1] < 5);
for (const item of Object.values(ITEMS)) {
  for (let r=0;r<4;r++) {
    const {w,h}=shapeSize(item.id,r);
    const cells=shapeCells(item.id,r);
    assert.deepEqual(shapeCells(item.id,r+1),cells.map(([x,y])=>[h-1-y,x]));
    assert(cells.every(([x,y])=>x>=0 && x<w && y>=0 && y<h));
  }
}
const map = getGeometry("world");
assert(map instanceof OpenWorld);
const v = new Veil(map.index.bounds);
const times:number[]=[];
for (let i=0;i<120;i++){
  const x = Math.sin(i*.07)*2, z = 32 + Math.cos(i*.07)*5;
  const y = map.field.heightAt(x,z);
  const start=performance.now();
  v.cast(x,z,rayFading(map.field, y));
  times.push(performance.now()-start);
}
times.sort((a,b)=>a-b);
console.log("Visibility, exploration and inventory rotations passed. Cast time ms p50, p95:", times[60],times[114]);

// An edge that left the stencil must not flash on the next interpolation.
const edge = new Veil([-40,-40,40,40]);
const left = edge.offset(-25,0);
edge.cast(0,0,()=>0,true);
edge.cast(2,0,()=>0);
assert(edge.data[left] > 0);
edge.cast(3,0,()=>0);
assert.equal(edge.data[left],0);
assert.equal(edge.data[left+1],0);
assert(edge.data[left+3] > 0);
