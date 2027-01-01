import { flourishes } from "./flourishes";
import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { clone as skeletonClone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { prepareCharacter, urls } from "./assets";

export interface ClipChoice {
  clip: string;
  /** смена ключа = перезапуск/переключение анимации */
  key: string;
  once?: boolean;
  speed?: number;
  flourish?: keyof typeof flourishes;
}

function findBone(root: THREE.Object3D, names: string[]) {
  for (const n of names) {
    const o = root.getObjectByName(n);
    if (o) return o;
  }
  return null;
}

/**
 * Nightfall character: клон модели + общий набор анимаций Rig_Medium + пропы в руках.
 * select() вызывается каждый кадр и возвращает нужный клип.
 */
export function CharacterModel({
  model,
  weapon,
  offhand,
  tint,
  reveal,
  scale = 1,
  select,
}: {
  model: string;
  weapon?: string;
  offhand?: string;
  tint?: string;
  reveal?: { value: number };
  scale?: number;
  select: () => ClipChoice;
}) {
  const gltf = useGLTF(urls.character(model));
  const anims = useGLTF(urls.anims);
  const props = useGLTF(urls.props);

  const root = useMemo(() => {
    const c = skeletonClone(prepareCharacter(gltf.scene));
    if (tint || reveal) {
      const color = new THREE.Color(tint ?? 0xffffff);
      c.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const base = m.material as THREE.MeshLambertMaterial;
        const mat = base.clone();
        mat.onBeforeCompile = base.onBeforeCompile;
        mat.color.multiply(color);
        m.material = mat;
      });
    }
    return c;
  }, [gltf, tint, reveal]);

  const mixer = useMemo(() => new THREE.AnimationMixer(root), [root]);
  const clips = useMemo(() => new Map(anims.animations.map((a) => [a.name, a])), [anims]);

  // Пропы в руках: кости handslot.r / handslot.l (GLTFLoader убирает точки из имён)
  useEffect(() => {
    const attached: THREE.Object3D[] = [];
    const attach = (propId: string | undefined, bones: string[]) => {
      if (!propId) return;
      const src = props.scene.getObjectByName(`prop_${propId}`);
      const bone = findBone(root, bones);
      if (!src || !bone) return;
      const p = src.clone(true);
      p.position.set(0, 0, 0);
      p.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          const s = m.material as THREE.MeshStandardMaterial;
          m.material = new THREE.MeshLambertMaterial({ map: s.map ?? null, color: s.color?.clone(), vertexColors: s.vertexColors });
        }
      });
      bone.add(p);
      attached.push(p);
    };
    attach(weapon, ["handslotr", "handslot.r", "handslot_r"]);
    attach(offhand, ["handslotl", "handslot.l", "handslot_l"]);
    const owned: THREE.Material[] = [];
    root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      if (reveal || tint || attached.some(p => p.getObjectById(o.id))) owned.push(o.material);
    });
    if (reveal) for (const m of owned) m.alphaHash = true;
    return () => {
      attached.forEach((p) => p.removeFromParent());
      owned.forEach(m => m.dispose());
    };
  }, [root, props, weapon, offhand, reveal, tint]);

  const lastOpacity = useRef(-1);
  const lastRoot = useRef<THREE.Object3D | null>(null);
  const layer = useRef<THREE.AnimationAction | null>(null);
  const cur = useRef<{ key: string; action: THREE.AnimationAction | null }>({ key: "", action: null });

  useFrame((_, dt) => {
    if (reveal && (lastOpacity.current !== reveal.value || lastRoot.current !== root)) {
      root.traverse(o => {
        if (o instanceof THREE.Mesh) o.material.opacity = reveal.value;
      });
      lastOpacity.current = reveal.value;
      lastRoot.current = root;
    }
    const s = select();
    if (s.key !== cur.current.key) {
      if (s.flourish || s.key === "dead") {
        layer.current?.stop();
        layer.current = s.flourish ? mixer.clipAction(flourishes[s.flourish]) : null;
        layer.current?.reset().setLoop(THREE.LoopOnce, 1).play();
      }
      const clip = clips.get(s.clip);
      if (clip) {
        const a = mixer.clipAction(clip);
        const prev = cur.current.action;
        a.reset();
        a.setLoop(s.once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
        a.clampWhenFinished = !!s.once;
        a.timeScale = s.speed ?? 1;
        a.enabled = true;
        a.setEffectiveWeight(1);
        if (prev && prev !== a) {
          a.play();
          prev.crossFadeTo(a, s.once ? 0.065 : 0.155, false);
        } else {
          if (!prev) a.fadeIn(.12);
          a.play();
        }
        cur.current = { key: s.key, action: a };
      } else {
        cur.current.key = s.key;
      }
    }
    mixer.update(Math.min(dt, 0.1));
  });

  useEffect(
    () => () => {
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
    },
    [mixer, root],
  );

  return <primitive object={root} scale={scale} />;
}
