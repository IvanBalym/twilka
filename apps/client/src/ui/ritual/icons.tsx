import { CrownIcon, hasCrownIcon, slots } from "../CrownIcon";
import { PaintedIcon } from "../PaintedIcon";
import { useId, type ReactElement } from "react";
import { SKILLS } from "@twilka/shared";

/**
 * Иконки скиллов и талантов в одном стиле (docs/RITUAL_UI.md, «Иконки»):
 * силуэт с тёмной обводкой #140c06, металл — холодный градиент сверху вниз, огонь — от белого к оранжевому,
 * жижа Seep — чёрный глянец с фиолетовым бликом. Фон даёт рамка узла, иконка рисуется прозрачной.
 * Новые навыки без рисунка используют резервную иконку.
 */

type Draw = (g: Grad) => ReactElement;

interface Grad {
  steel: string;
  wood: string;
  fire: string;
  glow: string;
  seep: string;
  brass: string;
  flesh: string;
}

const O = "#140c06";

function Defs({ u }: { u: string }) {
  return (
    <defs>
      <linearGradient id={`steel${u}`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#f2f4f6" />
        <stop offset="0.45" stopColor="#9aa3ad" />
        <stop offset="1" stopColor="#3b4048" />
      </linearGradient>
      <linearGradient id={`wood${u}`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#c58a4a" />
        <stop offset="1" stopColor="#5a3214" />
      </linearGradient>
      <radialGradient id={`fire${u}`} cx="50%" cy="70%" r="65%">
        <stop offset="0" stopColor="#fffbe0" />
        <stop offset="0.35" stopColor="#ffd04a" />
        <stop offset="0.75" stopColor="#ff7a1a" />
        <stop offset="1" stopColor="#b8300a" />
      </radialGradient>
      <radialGradient id={`glow${u}`} cx="50%" cy="50%" r="50%">
        <stop offset="0" stopColor="#ffe9a8" stopOpacity="0.95" />
        <stop offset="1" stopColor="#ff8a2a" stopOpacity="0" />
      </radialGradient>
      <linearGradient id={`seep${u}`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#5a4e8a" />
        <stop offset="0.35" stopColor="#1c1826" />
        <stop offset="1" stopColor="#050407" />
      </linearGradient>
      <linearGradient id={`brass${u}`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#ffe8a8" />
        <stop offset="0.5" stopColor="#c8902c" />
        <stop offset="1" stopColor="#5e3a0c" />
      </linearGradient>
      <linearGradient id={`flesh${u}`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#ff9a7a" />
        <stop offset="0.6" stopColor="#c8302a" />
        <stop offset="1" stopColor="#5a0c0c" />
      </linearGradient>
    </defs>
  );
}

const sw = { stroke: O, strokeWidth: 2.2, strokeLinejoin: "round" as const, strokeLinecap: "round" as const };

/** Pick Swing — кирка в замахе со следом удара */
const pick: Draw = (g) => (
  <>
    <path d="M10 46 A30 30 0 0 1 30 12" fill="none" stroke="#ffd27a" strokeOpacity="0.55" strokeWidth="3" strokeDasharray="2 4" />
    <path d="M17 54 L42 22" stroke={O} strokeWidth="8" strokeLinecap="round" />
    <path d="M17 54 L42 22" stroke={g.wood} strokeWidth="5" strokeLinecap="round" />
    <path d="M24 18 Q42 6 58 18 Q48 15 42 22 Q36 16 24 18 Z" fill={g.steel} {...sw} />
    <path d="M30 16 Q42 10 52 15" fill="none" stroke="#fff" strokeOpacity="0.6" strokeWidth="1.4" />
  </>
);

/** Heavy Hands — латная перчатка, сжатая в кулак, с ударными чертами */
const fist: Draw = (g) => (
  <>
    {[0, 1, 2].map((i) => (
      <path key={i} d={`M${8 + i * 2} ${20 + i * 10} l-5 -2`} stroke="#ffd27a" strokeWidth="2.4" strokeLinecap="round" />
    ))}
    <path d="M18 26 h28 a6 6 0 0 1 6 6 v10 a10 10 0 0 1 -10 10 h-16 a8 8 0 0 1 -8 -8 Z" fill={g.steel} {...sw} />
    {[24, 32, 40].map((x) => (
      <path key={x} d={`M${x} 26 v8`} stroke={O} strokeWidth="1.6" />
    ))}
    <path d="M16 34 h12 a4 4 0 0 1 0 8 h-10" fill={g.steel} {...sw} />
    <path d="M22 50 v8 h18 v-6" fill={g.wood} {...sw} />
    <path d="M22 30 h22" stroke="#fff" strokeOpacity="0.55" strokeWidth="1.5" />
  </>
);

/** Backswing — кирка и золотая дуга возвратного удара */
const backswing: Draw = (g) => (
  <>
    <path d="M52 44 A22 22 0 1 1 46 14" fill="none" stroke={O} strokeWidth="7" strokeLinecap="round" />
    <path d="M52 44 A22 22 0 1 1 46 14" fill="none" stroke="#ffcf5a" strokeWidth="4" strokeLinecap="round" />
    <path d="M40 9 L50 12 L45 21 Z" fill="#ffcf5a" {...sw} />
    <path d="M24 50 L38 30" stroke={O} strokeWidth="7" strokeLinecap="round" />
    <path d="M24 50 L38 30" stroke={g.wood} strokeWidth="4" strokeLinecap="round" />
    <path d="M28 28 Q38 20 48 28 Q42 27 38 30 Q34 27 28 28 Z" fill={g.steel} {...sw} />
  </>
);

/** Shoulder In — наплечник и ударная волна */
const shoulder: Draw = (g) => (
  <>
    {[26, 20, 14].map((r, i) => (
      <path key={r} d={`M${46 + i * 3} ${32 - r} A${r} ${r} 0 0 1 ${46 + i * 3} ${32 + r}`} fill="none" stroke="#ffd27a" strokeOpacity={0.25 + i * 0.25} strokeWidth="2.4" />
    ))}
    <path d="M8 40 Q10 18 30 14 Q44 14 46 30 Q40 26 30 28 Q20 30 18 42 Z" fill={g.steel} {...sw} />
    <path d="M14 46 Q16 32 30 32 Q40 32 42 42 Q34 38 28 40 Q20 42 20 50 Z" fill={g.steel} {...sw} />
    {[18, 30, 40].map((x, i) => (
      <circle key={x} cx={x} cy={i === 1 ? 20 : 24} r="1.8" fill="#ffe39a" stroke={O} strokeWidth="0.8" />
    ))}
  </>
);

/** Lantern Toss — фонарь с огнём, летящий по дуге */
const lantern: Draw = (g) => (
  <>
    <circle cx="34" cy="36" r="22" fill={g.glow} />
    <path d="M6 52 Q10 40 20 36" fill="none" stroke="#ffd27a" strokeOpacity="0.6" strokeWidth="2.4" strokeDasharray="3 3" />
    <path d="M28 10 a6 6 0 0 1 12 0" fill="none" {...sw} stroke={O} strokeWidth="4" />
    <path d="M28 10 a6 6 0 0 1 12 0" fill="none" stroke={g.brass} strokeWidth="2" />
    <path d="M24 16 h20 l-2 6 h-16 Z" fill={g.brass} {...sw} />
    <path d="M26 22 h16 v20 h-16 Z" fill="#3a1a08" {...sw} />
    <path d="M34 26 C28 32 30 38 34 40 C38 38 40 32 34 26 Z" fill={g.fire} />
    <path d="M26 22 v20 M42 22 v20 M34 22 v4" stroke={O} strokeWidth="2.2" />
    <path d="M22 42 h24 l-3 6 h-18 Z" fill={g.brass} {...sw} />
  </>
);

/** Hot Glass — осколки стекла и горящая земля */
const hotGlass: Draw = (g) => (
  <>
    <ellipse cx="32" cy="50" rx="24" ry="7" fill={g.glow} />
    <path d="M14 50 C16 38 22 40 22 30 C28 36 26 42 30 40 C30 30 36 26 38 20 C42 30 40 38 44 40 C46 36 48 34 50 32 C52 40 50 46 50 50 Z" fill={g.fire} {...sw} />
    {[
      "M10 24 l8 -6 l2 9 Z",
      "M44 12 l10 2 l-6 8 Z",
      "M50 26 l8 4 l-7 4 Z",
      "M18 10 l7 2 l-4 6 Z",
    ].map((d) => (
      <path key={d} d={d} fill="#bfe6ff" fillOpacity="0.85" {...sw} strokeWidth="1.6" />
    ))}
  </>
);

/** Seep Jar — глиняный кувшин, из которого льётся чёрная жижа */
const seepJar: Draw = (g) => (
  <>
    <path d="M24 10 h14 v6 a14 14 0 0 1 8 13 v11 a10 10 0 0 1 -10 10 h-10 a10 10 0 0 1 -10 -10 v-11 a14 14 0 0 1 8 -13 Z" fill="#8a5a32" {...sw} />
    <path d="M20 30 h22" stroke="#5a3418" strokeWidth="3" />
    <path d="M24 10 h14 v4 h-14 Z" fill="#5a3418" {...sw} />
    <path d="M38 14 C50 12 56 20 54 30 C53 36 52 44 54 52 C52 58 46 58 46 52 C46 44 50 38 46 30 C44 24 42 20 38 18 Z" fill={g.seep} {...sw} />
    <ellipse cx="50" cy="56" rx="8" ry="3" fill={g.seep} {...sw} strokeWidth="1.6" />
    <path d="M48 22 C51 26 50 30 49 34" stroke="#a89aff" strokeOpacity="0.8" strokeWidth="1.6" fill="none" />
    <path d="M22 22 q4 -4 10 -4" stroke="#fff" strokeOpacity="0.35" strokeWidth="1.6" fill="none" />
  </>
);

/** Volatile Mix — колба взрывается огнём и каплями жижи */
const volatile: Draw = (g) => (
  <>
    <path d="M32 4 L37 18 L52 12 L44 26 L60 32 L44 38 L52 52 L37 46 L32 60 L27 46 L12 52 L20 38 L4 32 L20 26 L12 12 L27 18 Z" fill={g.fire} {...sw} />
    <path d="M28 22 h8 v6 l8 14 a4 4 0 0 1 -3 6 h-18 a4 4 0 0 1 -3 -6 l8 -14 Z" fill="#2a2633" {...sw} />
    <path d="M24 40 h16" stroke="#a89aff" strokeOpacity="0.7" strokeWidth="1.6" />
    {[
      [12, 22],
      [52, 44],
      [48, 18],
    ].map(([x, y]) => (
      <circle key={`${x}${y}`} cx={x} cy={y} r="3" fill={g.seep} stroke={O} strokeWidth="1.2" />
    ))}
  </>
);

/** Thick Skin — дублёная шкура со швами */
const thickSkin: Draw = (g) => (
  <>
    <path d="M14 12 Q32 6 50 12 Q54 22 50 30 Q56 40 48 52 Q32 60 16 52 Q8 40 14 30 Q10 22 14 12 Z" fill="#9a6a3a" {...sw} />
    <path d="M18 16 Q32 12 46 16 Q49 24 46 30 Q50 40 44 48 Q32 54 20 48 Q14 40 18 30 Q15 24 18 16 Z" fill="none" stroke="#e8c690" strokeWidth="1.6" strokeDasharray="3 3" />
    <path d="M24 26 q8 -6 16 0" stroke="#5a3418" strokeWidth="2" fill="none" />
    <path d="M22 22 q6 -4 12 -4" stroke="#fff" strokeOpacity="0.35" strokeWidth="1.6" fill="none" />
  </>
);

/** Stubborn — грудь, что не сдаётся: лёгкие с зелёным током регенерации */
const stubborn: Draw = (g) => (
  <>
    <path d="M30 8 v18 M34 8 v18" stroke={O} strokeWidth="3" />
    <path d="M30 22 C22 14 10 20 10 34 C10 48 18 56 26 50 C30 46 30 36 30 26 Z" fill={g.flesh} {...sw} />
    <path d="M34 22 C42 14 54 20 54 34 C54 48 46 56 38 50 C34 46 34 36 34 26 Z" fill={g.flesh} {...sw} />
    <path d="M44 32 h10 M49 27 v10" stroke="#7dff8a" strokeWidth="4" strokeLinecap="round" />
    <path d="M44 32 h10 M49 27 v10" stroke={O} strokeWidth="1" strokeLinecap="round" strokeOpacity="0.4" />
  </>
);

/** Work Rhythm — рабочий барабан и палочки */
const drum: Draw = (g) => (
  <>
    <path d="M12 28 v16 a20 8 0 0 0 40 0 v-16" fill="#7a3a1a" {...sw} />
    <path d="M14 32 L22 50 M30 34 L30 52 M46 32 L38 50 M50 30 L46 46" stroke={g.brass} strokeWidth="2" />
    <ellipse cx="32" cy="28" rx="20" ry="8" fill="#e8d4a8" {...sw} />
    <path d="M14 8 L30 24 M50 8 L34 24" stroke={O} strokeWidth="6" strokeLinecap="round" />
    <path d="M14 8 L30 24 M50 8 L34 24" stroke={g.wood} strokeWidth="3.4" strokeLinecap="round" />
    <path d="M24 24 q8 -3 16 0" stroke="#fff" strokeOpacity="0.4" strokeWidth="1.4" fill="none" />
  </>
);

/** Flash Point — пламя в прицеле: удар по ослабленной цели */
const flashPoint: Draw = (g) => (
  <>
    <circle cx="32" cy="34" r="22" fill="none" stroke={O} strokeWidth="5" />
    <circle cx="32" cy="34" r="22" fill="none" stroke={g.brass} strokeWidth="2.6" />
    {[0, 90, 180, 270].map((a) => (
      <path key={a} d="M32 8 v8" transform={`rotate(${a} 32 34)`} stroke={g.brass} strokeWidth="3" {...{ strokeLinecap: "round" as const }} />
    ))}
    <path d="M32 18 C22 30 24 42 32 46 C40 42 42 30 32 18 Z" fill={g.fire} {...sw} />
    <path d="M32 30 C28 36 30 42 32 43 C34 42 36 36 32 30 Z" fill="#fffbe0" />
  </>
);

/** Last Breath — треснувшее сердце, ещё бьётся */
const lastBreath: Draw = (g) => (
  <>
    <path d="M32 54 C14 42 6 32 8 22 C10 12 22 8 32 18 C42 8 54 12 56 22 C58 32 50 42 32 54 Z" fill={g.flesh} {...sw} />
    <path d="M32 18 L28 28 L36 32 L30 42 L34 48" fill="none" stroke={O} strokeWidth="2.6" strokeLinejoin="round" />
    <path d="M16 22 q4 -8 12 -6" stroke="#fff" strokeOpacity="0.45" strokeWidth="2" fill="none" />
    <path d="M4 36 h10 l3 -6 l4 12 l3 -6 h6" fill="none" stroke="#7dff8a" strokeWidth="2.2" strokeLinejoin="round" />
  </>
);

const DRAW: Record<string, Draw> = {
  human_strike: pick,
  rn_heavy_hands: fist,
  rough_backswing: backswing,
  rn_shoulder_in: shoulder,
  rough_lantern_toss: lantern,
  rn_hot_glass: hotGlass,
  rough_seep_jar: seepJar,
  rn_volatile: volatile,
  rn_thick_skin: thickSkin,
  rn_stubborn: stubborn,
  rn_work_rhythm: drum,
  rn_flash_point: flashPoint,
  rn_last_breath: lastBreath,
};

/** есть ли нарисованная иконка (для легенды и отладки) */
export const DRAWN_ICONS = Object.keys(slots).filter(id => slots[id] < 61 || slots[id] > 63);

/** Иконка скилла или таланта: нарисованная SVG или эмодзи-заглушка того же размера */
export function SkillIcon({ id, fallback }: { id: string; fallback?: string }) {
  const u = useId().replace(/:/g, "");
  const draw = DRAW[id];
  if (hasCrownIcon(id)) return <CrownIcon id={id} />;
  if (!draw)
    return (
      <span className="rg-emoji" aria-hidden>
        {fallback ?? SKILLS[id]?.icon ?? "✦"}
      </span>
    );
  const g: Grad = {
    steel: `url(#steel${u})`,
    wood: `url(#wood${u})`,
    fire: `url(#fire${u})`,
    glow: `url(#glow${u})`,
    seep: `url(#seep${u})`,
    brass: `url(#brass${u})`,
    flesh: `url(#flesh${u})`,
  };
  const icon = (
    <svg viewBox="0 0 64 64" className="rg-icon" aria-hidden>
      <Defs u={u} />
      {draw(g)}
    </svg>
  );
  if (id === "human_strike") return <PaintedIcon slot={14}>{icon}</PaintedIcon>;
  if (id === "rough_lantern_toss") return <PaintedIcon slot={13}>{icon}</PaintedIcon>;
  return icon;
}
