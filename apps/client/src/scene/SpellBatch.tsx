import { useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as T from "three";
import { world, type Vfx } from "../state/world";
import { groundY } from "./ground";
import { visibility } from "../world/sight";

const TAU = Math.PI * 2;
const reactionColors = { flashfire: "#ff7526", blast: "#baff42", shatter: "#dafdff", quench: "#aad6ee", freeze: "#4abaff" };
const LIMIT = 768;
const vertexShader = `
attribute vec4 iPose, iShape, iTint;
varying vec2 p;
varying vec4 tint;
varying float style;
void main(){
  p = position.xy * 2.;
  tint = iTint;
  style = iShape.z;
  float c = cos(iPose.w), s = sin(iPose.w);
  vec2 q = mat2(c,s,-s,c) * (p * iShape.xy);
  vec4 v = viewMatrix * vec4(iPose.xyz,1.);
  if(iShape.w > .5) v += viewMatrix * vec4(q.x,0.,q.y,0.);
  else v.xy += q;
  gl_Position = projectionMatrix * v;
}`;
const fragmentShader = `
varying vec2 p;
varying vec4 tint;
varying float style;
void main(){
  float r = length(p);
  if(r>1.) discard;
  float glow = pow(max(0.,1.-r),2.);
  float core = 0.;
  if(style < .5){
    core = 1.-smoothstep(.03,.32,r);
  } else if(style < 1.5){
    float d = abs(r-.77);
    core = 1.-smoothstep(.012,.06,d);
    glow = (1.-smoothstep(.0,.22,d))*.45;
  } else if(style < 2.5){
    float a = atan(p.y,p.x);
    float d = abs(r-.76);
    core = (1.-smoothstep(.01,.05,d))*(1.-smoothstep(.3,1.56,abs(a)));
    glow = (1.-smoothstep(.0,.19,d))*(1.-smoothstep(.2,1.7,abs(a)));
  } else if(style < 3.5){
    core = 1.-smoothstep(.02,.29,min(abs(p.x),abs(p.y)));
    core *= 1.-smoothstep(.25,.87,r);
  } else {
    float a = atan(p.y,p.x);
    float d = min(abs(r-.86), abs(r-.65));
    float ticks = abs(cos(12.*a));
    core = 1.-smoothstep(.005,.035,d);
    core += smoothstep(.91,1.,ticks)*smoothstep(.52,.7,r)*(1.-smoothstep(.82,.94,r));
    glow = .25*(1.-r);
  }
  gl_FragColor = vec4(tint.rgb*(glow+core)+vec3(.6*core*core),tint.a);
  #include <colorspace_fragment>
}`;

// All short-lived combat effects share one fixed-size instanced draw. No per-spark objects.
class Batch {
  geo = new T.InstancedBufferGeometry();
  pose = new T.InstancedBufferAttribute(new Float32Array(LIMIT*4),4).setUsage(T.DynamicDrawUsage);
  shape = new T.InstancedBufferAttribute(new Float32Array(LIMIT*4),4).setUsage(T.DynamicDrawUsage);
  tint = new T.InstancedBufferAttribute(new Float32Array(LIMIT*4),4).setUsage(T.DynamicDrawUsage);
  color = new T.Color();
  n = 0;
  constructor() {
    const quad = new T.PlaneGeometry();
    this.geo.setIndex(quad.index);
    this.geo.setAttribute("position",quad.getAttribute("position"));
    this.geo.setAttribute("iPose",this.pose);
    this.geo.setAttribute("iShape",this.shape);
    this.geo.setAttribute("iTint",this.tint);
    this.geo.instanceCount = 0;
  }
  sprite(x:number,y:number,z:number,w:number,h:number,alpha:number,style=0,angle=0,flat=0) {
    if (this.n >= LIMIT || alpha <= 0) return;
    const i = this.n++;
    this.pose.setXYZW(i,x,y,z,angle);
    this.shape.setXYZW(i,w,h,style,flat);
    this.tint.setXYZW(i,this.color.r,this.color.g,this.color.b,alpha);
  }
  burst(x:number,y:number,z:number,t:number,r:number,count:number,ice=false) {
    if (t<0 || t>1) return;
    const fade = (1-t)**2;
    this.sprite(x,y,z,r,r,fade*.7);
    for(let i=0;i<count;i++){
      const a = i * 2.39996;
      const d = r * (1-(1-t)**3) * (.5 + (i%4)*.16);
      const size = (.06 + .12*(1-t)) * (ice ? 1.35 : 1);
      this.sprite(x+Math.cos(a)*d,y+t*(1-t)*(1+i%5),z+Math.sin(a)*d,
        size,ice ? size*2 : size*.55,fade,0,a+t*2);
    }
  }
  projectile(x:number,z:number,tx:number,tz:number,t:number,arc:number,lane=0) {
    const a = Math.atan2(tz-z,tx-x);
    const y = groundY(x,z), end = groundY(tx,tz);
    for(let i=0;i<8;i++){
      const u=t-i*.036;
      if(u<0 || u>1) continue;
      const lift = Math.sin(Math.PI*u);
      const size = (1-i/9)*(lane ? .21 : .32);
      this.sprite(x+(tx-x)*u-Math.sin(a)*lift*lane,1.12+y+(end-y)*u+lift*arc,
        z+(tz-z)*u+Math.cos(a)*lift*lane,size*(lane?1.8:1),size*.77,1-i/8,0,-a);
    }
  }
  skill(v:Vfx,t:number){
    const src = world.players.get(v.src) ?? world.mobs.get(v.src);
    const dst = v.dst ? world.mobs.get(v.dst) ?? world.players.get(v.dst) : undefined;
    const x=src?.x??v.x,z=src?.z??v.z,y=groundY(x,z);
    const tx=dst?.x??v.tx,tz=dst?.z??v.tz;
    if(visibility(x,z)<.15 || visibility(tx,tz)<.15) return;
    const fade = 1-t, a = Math.atan2(tz-z,tx-x);
    this.color.set(v.color);
    switch(v.kind){
      case "swing": case "bash": {
        const size = v.kind==="bash" ? .45+t*1.3 : 1.55;
        this.sprite(x,y+.88,z,size,size,Math.sin(Math.PI*t),2,a+(t-.5)*1.5,1);
        if(v.kind==="bash") this.sprite(tx,groundY(tx,tz)+.25,tz,size,size,fade,1,0,1);
        this.burst(tx,groundY(tx,tz)+.85,tz,(t-.3)/.7,.77,7);
        break;
      }
      case "bolt": case "needles": {
        const arc = v.skill==="rough_seep_jar" || v.skill==="rough_lantern_toss" || v.skill==="mage_caustic_flask";
        const travel = t/.68;
        if(v.kind==="needles") {
          for(let i=-1;i<=1;i++) this.projectile(v.x,v.z,tx,tz,travel,.35,i*.58+.001);
        } else this.projectile(v.x,v.z,tx,tz,travel,arc?1.7:.32);
        if(v.skill==="war_throwing_axe" && travel<1)
          this.sprite(v.x+(tx-v.x)*travel,y+1.22,v.z+(tz-v.z)*travel,.46,.46,1,2,travel*14);
        this.burst(tx,groundY(tx,tz)+1,tz,(t-.68)/.32,.87,9,v.element==="Ice");
        break;
      }
      case "dash":
        for(let i=0;i<8;i++){
          const u=i/8;
          this.sprite(v.x+(x-v.x)*u,y+.85,v.z+(z-v.z)*u,.23,.82,fade*(.3+u*.6),0,.4);
        }
        break;
      case "smoke":
        for(let i=0;i<7;i++) this.sprite(x+.38*Math.cos(i+t*3),y+.7+t*1.7+i*.08,
          z+.38*Math.sin(i+t*3),.47,.61,fade*.44);
        break;
      case "nova": {
        const r = .15 + (v.radius ?? 3) * (1-fade**3);
        this.sprite(tx,groundY(tx,tz)+.19,tz,r,r,fade,4,t,1);
        this.burst(tx,groundY(tx,tz)+.4,tz,t,r,18,v.element==="Ice");
        break;
      }
      case "buff": case "heal": case "ward": {
        this.sprite(x,y+.13,z,1,1,Math.sin(Math.PI*t),4,t,1);
        for(let i=0;i<6;i++){
          const b = TAU*i/6+t*3;
          this.sprite(x+.61*Math.cos(b),y+.23+t*1.9,z+.61*Math.sin(b),.17,.24,Math.sin(t*Math.PI),v.kind==="heal"?3:0);
        }
        if(v.kind==="ward") this.sprite(x,y+1,z,1.05,1.26,fade,1);
        break;
      }
      case "impact": this.burst(tx,groundY(tx,tz)+1,tz,t,.61,6); break;
    }
  }
  update(){
    const now=performance.now();
    this.n=0;
    for(let i=world.vfx.length-1;i>=0;i--){
      const v=world.vfx[i],t=(now-v.born)/v.dur;
      if(t>=1) world.vfx.splice(i,1);
      else this.skill(v,t);
    }
    for(let i=world.reacts.length-1;i>=0;i--){
      const r=world.reacts[i],t=(now-r.born)/720;
      if(t>=1){world.reacts.splice(i,1);continue;}
      if(visibility(r.x,r.z)<.15)continue;
      this.color.set(reactionColors[r.k]);
      const y=groundY(r.x,r.z)+.18,d=r.r*(1-(1-t)**3);
      this.sprite(r.x,y,r.z,d,d,1-t,r.k==="freeze"?4:1,t,1);
      this.burst(r.x,y,r.z,t,r.r,16,r.k==="shatter"||r.k==="freeze");
    }
    for(let i=world.bolts.length-1;i>=0;i--){
      const b=world.bolts[i],t=(now-b.born)/380;
      if(t>=1){world.bolts.splice(i,1);continue;}
      if(visibility(b.fx,b.fz)<.15 || visibility(b.tx,b.tz)<.15)continue;
      this.color.set(b.color);
      this.projectile(b.fx,b.fz,b.tx,b.tz,t/.7,.5);
      this.burst(b.tx,groundY(b.tx,b.tz)+1,b.tz,(t-.7)/.3,.64,6);
    }
    this.geo.instanceCount=this.n;
    if(this.n) this.pose.needsUpdate=this.shape.needsUpdate=this.tint.needsUpdate=true;
  }
}

export function SpellBatch(){
  const batch=useMemo(()=>new Batch(),[]);
  useFrame(()=>batch.update());
  return <mesh geometry={batch.geo} frustumCulled={false} renderOrder={4}>
    <shaderMaterial transparent depthWrite={false} side={T.DoubleSide} forceSinglePass
      blending={T.AdditiveBlending} vertexShader={vertexShader} fragmentShader={fragmentShader}/>
  </mesh>;
}
