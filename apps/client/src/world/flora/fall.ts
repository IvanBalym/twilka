import * as THREE from "three";

interface FallDef { count: number; size: number; speed: number; drift: number; colors: string[]; leaf: boolean }
export const FALLS: Record<string, FallDef> = {
  falling_leaves: { count: 90, size: 0.34, speed: 1.1, drift: 1.6, colors: ["#f0932c", "#d9541e", "#ffcb5a"], leaf: true },
  snowfall: { count: 320, size: 0.16, speed: 1.9, drift: 0.7, colors: ["#ffffff", "#e8f2ff"], leaf: false },
};

/** weather as one draw call: positions are a function of time in the vertex shader, wrapped in a box around the hero */
export class Fall {
  readonly points: THREE.Points;
  private u = { uTime: { value: 0 }, uHero: { value: new THREE.Vector3() }, uWeight: { value: 0 }, uScale: { value: 1 } };
  constructor(readonly type: string) {
    const d = FALLS[type], g = new THREE.BufferGeometry(), seed = new Float32Array(d.count * 3), col = new Float32Array(d.count * 3), c = new THREE.Color();
    for (let i = 0; i < d.count; i++) {
      seed.set([(i * 0.754877) % 1, (i * 0.569841) % 1, (i * 0.438579) % 1], i * 3);
      c.set(d.colors[i % d.colors.length]).toArray(col, i * 3);
    }
    g.setAttribute("position", new THREE.BufferAttribute(seed, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, vertexColors: true, uniforms: this.u,
      vertexShader: `uniform float uTime, uWeight, uScale; uniform vec3 uHero; varying vec3 vC; varying float vA, vR;
void main() {
  vec3 box = vec3(34.0, 15.0, 44.0), p = position * box;
  p.y -= uTime * ${d.speed.toFixed(2)} * (0.7 + 0.6 * position.x);
  p.xz += ${d.drift.toFixed(2)} * vec2(sin(uTime * 0.7 + position.z * 40.0) + uTime * 0.35, cos(uTime * 0.5 + position.x * 40.0));
  p = mod(p - uHero, box) - box * vec3(0.5, 0.03, 0.62);
  vC = color; vR = uTime * 2.0 * (position.y - 0.3) + position.x * 6.0;
  vA = uWeight * smoothstep(-0.4, 0.4, p.y) * smoothstep(14.4, 11.0, p.y);
  vec4 v = viewMatrix * vec4(p + uHero, 1.0);
  gl_Position = projectionMatrix * v;
  gl_PointSize = ${d.size.toFixed(2)} * (0.7 + 0.6 * position.z) * uScale / -v.z;
}`,
      fragmentShader: `varying vec3 vC; varying float vA, vR;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  ${d.leaf ? "q = mat2(cos(vR), -sin(vR), sin(vR), cos(vR)) * q; q.y /= 0.25 + 0.6 * abs(sin(vR * 1.3)); float a = step(length(q * vec2(1.0, 1.8)) + abs(q.x) * 0.3, 0.45);" : "float a = smoothstep(0.5, 0.15, length(q));"}
  if (a * vA < 0.02) discard;
  gl_FragColor = vec4(vC * ${d.leaf ? "(0.75 + 0.35 * sin(vR))" : "1.0"}, a * vA);
  #include <colorspace_fragment>
}`,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    const size = new THREE.Vector2();
    this.points.onBeforeRender = (gl, _s, cam) => { gl.getDrawingBufferSize(size); this.u.uScale.value = (size.y * cam.projectionMatrix.elements[5]) / 2; };
  }
  /** density 0 fades the weather out */
  update(time: number, dt: number, x: number, y: number, z: number, density: number) {
    this.u.uTime.value = time;
    this.u.uHero.value.set(x, y, z);
    this.u.uWeight.value += (density - this.u.uWeight.value) * (1 - Math.exp(-1.2 * dt));
    this.points.visible = this.u.uWeight.value > 0.01;
  }
  dispose() {
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}
