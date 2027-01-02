import * as THREE from "three";

/**
 * Footprints: a ring of MAX quads in one draw call. A step rewrites one instance; fading is done by the shader from
 * the birth time, so standing still costs nothing. The ground darkens by multiplication: one look for every biome.
 */
const MAX = 96;
const STRIDE = 0.62;

export class Tracks {
  readonly mesh: THREE.InstancedMesh;
  private born = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private next = 0;
  private walkers = new Map<string, { x: number; z: number; left: boolean; seen: number }>();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, "YXZ");
  private time = { value: 0 };

  constructor(private height: (x: number, z: number) => number, private life: (x: number, z: number) => number) {
    const g = new THREE.PlaneGeometry(0.34, 0.56).rotateX(-Math.PI / 2);
    (this.born.array as Float32Array).fill(-1e4);
    g.setAttribute("aBorn", this.born);
    const mat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor });
    mat.fog = false;
    mat.onBeforeCompile = (s) => {
      s.uniforms.uTime = this.time;
      s.vertexShader = s.vertexShader
        .replace("#include <common>", "#include <common>\nattribute vec3 aBorn;\nuniform float uTime;\nvarying float vK;\nvarying vec2 vP;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nfloat age = (uTime - aBorn.x) / aBorn.y; vK = aBorn.z * (1.0 - smoothstep(0.45, 1.0, age)); vP = vec2(position.x / 0.17, position.z / 0.28); if (age > 1.0) transformed *= 0.0;");
      // boot: sole + heel
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vK;\nvarying vec2 vP;")
        .replace("#include <opaque_fragment>", `float sole = length((vP - vec2(0.0, 0.34)) / vec2(0.72, 0.56)), heel = length((vP - vec2(0.0, -0.58)) / vec2(0.55, 0.34));
  float print = 1.0 - smoothstep(0.7, 1.0, min(sole, heel));
  gl_FragColor = vec4(mix(vec3(1.0), vec3(0.42, 0.46, 0.58), print * vK), 1.0);`)
        .replace("#include <tonemapping_fragment>", "").replace("#include <colorspace_fragment>", "");
    };
    mat.customProgramCacheKey = () => "tracks";
    this.mesh = new THREE.InstancedMesh(g, mat, MAX);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  /** call every frame for every walker; a print appears after each stride */
  walk(id: string, x: number, z: number) {
    const w = this.walkers.get(id), now = this.time.value;
    if (!w) { this.walkers.set(id, { x, z, left: false, seen: now }); return; }
    w.seen = now;
    const dx = x - w.x, dz = z - w.z, d = Math.hypot(dx, dz);
    if (d < STRIDE) return;
    w.x = x; w.z = z;
    if (d > 4) return; // teleport
    w.left = !w.left;
    const life = this.life(x, z);
    if (life <= 0) return;
    const side = w.left ? 0.13 : -0.13, px = x + (dz / d) * side, pz = z - (dx / d) * side, h = 0.25;
    const y = this.height(px, pz), sx = (this.height(px + h, pz) - this.height(px - h, pz)) / (2 * h), sz = (this.height(px, pz + h) - this.height(px, pz - h)) / (2 * h);
    const n = new THREE.Vector3(-sx, 1, -sz).normalize();
    this.q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n).multiply(new THREE.Quaternion().setFromEuler(this.e.set(0, Math.atan2(dx, dz), 0)));
    this.m.compose(new THREE.Vector3(px, y + 0.03, pz), this.q, new THREE.Vector3(1, 1, 1));
    this.mesh.setMatrixAt(this.next, this.m);
    this.born.setXYZ(this.next, now, life, life > 6 ? 1 : 0.75);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.born.needsUpdate = true;
    this.next = (this.next + 1) % MAX;
  }

  update(time: number) {
    this.time.value = time;
    for (const [id, w] of this.walkers) if (time - w.seen > 5) this.walkers.delete(id);
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
