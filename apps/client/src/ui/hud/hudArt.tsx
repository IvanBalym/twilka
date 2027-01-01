import { CrownIcon } from "../CrownIcon";
import { PaintedIcon } from "../PaintedIcon";
import { useId, useState, type ReactElement } from "react";
import type { FormType, InteractableType } from "@twilka/shared";
import { playerModelId, urls } from "../../scene/assets";

/**
 * Рисунки основного экрана (docs/HUD.md): иконки кнопок, портреты форм, рунический компас джойстика.
 * Стиль тот же, что у иконок Ритуала: тёмная обводка #140c06, металл — холодный градиент, золото — латунь.
 */

const O = "#140c06";
const sw = { stroke: O, strokeWidth: 2.2, strokeLinejoin: "round" as const, strokeLinecap: "round" as const };

function useUid() {
  return useId().replace(/:/g, "");
}

function Grads({ u }: { u: string }) {
  return (
    <defs>
      <linearGradient id={`st${u}`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#f2f4f6" />
        <stop offset="0.45" stopColor="#9aa3ad" />
        <stop offset="1" stopColor="#3b4048" />
      </linearGradient>
      <linearGradient id={`br${u}`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#ffe8a8" />
        <stop offset="0.5" stopColor="#c8902c" />
        <stop offset="1" stopColor="#5e3a0c" />
      </linearGradient>
      <linearGradient id={`lt${u}`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#c89a62" />
        <stop offset="1" stopColor="#5a3418" />
      </linearGradient>
      <radialGradient id={`fi${u}`} cx="50%" cy="72%" r="65%">
        <stop offset="0" stopColor="#fffbe0" />
        <stop offset="0.35" stopColor="#ffd04a" />
        <stop offset="0.75" stopColor="#ff7a1a" />
        <stop offset="1" stopColor="#b8300a" />
      </radialGradient>
      <radialGradient id={`rd${u}`} cx="40%" cy="35%" r="70%">
        <stop offset="0" stopColor="#ff8a7a" />
        <stop offset="0.5" stopColor="#d0201a" />
        <stop offset="1" stopColor="#5a0606" />
      </radialGradient>
      <linearGradient id={`wd${u}`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#9a5a2a" />
        <stop offset="1" stopColor="#4a2410" />
      </linearGradient>
    </defs>
  );
}

type Art = (u: string) => ReactElement;

const backpack: Art = (u) => (
  <>
    <path d="M22 14 a10 8 0 0 1 20 0" fill="none" stroke={O} strokeWidth="5" />
    <path d="M22 14 a10 8 0 0 1 20 0" fill="none" stroke={`url(#lt${u})`} strokeWidth="2.6" />
    <path d="M14 26 Q14 16 32 16 Q50 16 50 26 V50 a6 6 0 0 1 -6 6 H20 a6 6 0 0 1 -6 -6 Z" fill={`url(#lt${u})`} {...sw} />
    <path d="M14 28 Q32 20 50 28 V36 Q32 30 14 36 Z" fill="#7a4a22" {...sw} />
    <rect x="27" y="32" width="10" height="9" rx="1.5" fill={`url(#br${u})`} {...sw} strokeWidth="1.6" />
    <path d="M20 44 h24" stroke="#3a1e0a" strokeWidth="2" />
  </>
);

const altar: Art = (u) => (
  <>
    <path d="M32 6 C24 16 26 24 32 28 C38 24 40 16 32 6 Z" fill={`url(#fi${u})`} {...sw} />
    <path d="M22 16 C18 22 20 26 24 28 M42 16 C46 22 44 26 40 28" fill="none" stroke="#ffb24a" strokeWidth="2.4" strokeLinecap="round" />
    <path d="M18 28 h28 l-3 6 h-22 Z" fill={`url(#br${u})`} {...sw} />
    <path d="M22 34 h20 v14 h-20 Z" fill={`url(#br${u})`} {...sw} />
    <path d="M14 48 h36 l2 8 h-40 Z" fill={`url(#br${u})`} {...sw} />
    <path d="M27 38 h10 M27 43 h10" stroke="#5e3a0c" strokeWidth="2" />
  </>
);

const party: Art = (u) => (
  <>
    <circle cx="40" cy="20" r="8" fill={`url(#br${u})`} {...sw} />
    <path d="M26 52 Q26 32 40 32 Q54 32 54 52 Z" fill={`url(#br${u})`} {...sw} />
    <circle cx="24" cy="24" r="9" fill={`url(#br${u})`} {...sw} />
    <path d="M8 56 Q8 36 24 36 Q40 36 40 56 Z" fill={`url(#br${u})`} {...sw} />
  </>
);

const swords: Art = (u) => (
  <>
    {[1, -1].map((d) => (
      <g key={d} transform={d < 0 ? "translate(64 0) scale(-1 1)" : undefined}>
        <path d="M12 8 L44 40 L40 44 L8 12 Z" fill={`url(#st${u})`} {...sw} />
        <path d="M12 8 L42 38" stroke="#fff" strokeOpacity="0.6" strokeWidth="1.2" />
        <path d="M36 44 L46 34 L50 38 L40 48 Z" fill={`url(#br${u})`} {...sw} />
        <path d="M46 46 L54 54" stroke={O} strokeWidth="7" strokeLinecap="round" />
        <path d="M46 46 L54 54" stroke={`url(#wd${u})`} strokeWidth="4" strokeLinecap="round" />
        <circle cx="56" cy="56" r="3.4" fill={`url(#br${u})`} {...sw} strokeWidth="1.6" />
      </g>
    ))}
  </>
);

const pause: Art = (u) => (
  <>
    <rect x="18" y="14" width="10" height="36" rx="2" fill={`url(#st${u})`} {...sw} />
    <rect x="36" y="14" width="10" height="36" rx="2" fill={`url(#st${u})`} {...sw} />
  </>
);

const chest: Art = (u) => (
  <>
    <path d="M10 28 Q10 12 32 12 Q54 12 54 28 Z" fill={`url(#wd${u})`} {...sw} />
    <path d="M10 28 h44 v22 a4 4 0 0 1 -4 4 h-36 a4 4 0 0 1 -4 -4 Z" fill={`url(#wd${u})`} {...sw} />
    {[16, 46].map((x) => (
      <path key={x} d={`M${x} 14 V54`} stroke={`url(#st${u})`} strokeWidth="5" />
    ))}
    <path d="M10 28 h44" stroke={`url(#st${u})`} strokeWidth="4" />
    <rect x="27" y="26" width="10" height="12" rx="2" fill={`url(#br${u})`} {...sw} strokeWidth="1.6" />
    <circle cx="32" cy="32" r="1.8" fill={O} />
  </>
);

const campfire: Art = (u) => (
  <>
    <path d="M12 52 L52 40 M12 40 L52 52" stroke={O} strokeWidth="8" strokeLinecap="round" />
    <path d="M12 52 L52 40 M12 40 L52 52" stroke={`url(#wd${u})`} strokeWidth="5" strokeLinecap="round" />
    <path d="M32 8 C20 22 18 34 24 42 C28 46 36 46 40 42 C46 34 44 22 32 8 Z" fill={`url(#fi${u})`} {...sw} />
    <path d="M32 26 C28 32 28 38 32 40 C36 38 36 32 32 26 Z" fill="#fffbe0" />
  </>
);

const portal: Art = (u) => (
  <>
    <path d="M14 56 V28 a18 18 0 0 1 36 0 V56" fill="none" stroke={O} strokeWidth="9" />
    <path d="M14 56 V28 a18 18 0 0 1 36 0 V56" fill="none" stroke={`url(#st${u})`} strokeWidth="5.5" />
    <path d="M20 56 V30 a12 12 0 0 1 24 0 V56 Z" fill="#2a1a40" />
    <path d="M32 44 m-8 0 a8 8 0 1 1 8 8 a5 5 0 1 1 -3 -6" fill="none" stroke="#a88aff" strokeWidth="2.4" strokeLinecap="round" />
  </>
);

const talk: Art = (u) => (
  <>
    <path d="M10 14 h44 a4 4 0 0 1 4 4 v22 a4 4 0 0 1 -4 4 H28 l-10 10 v-10 h-8 a4 4 0 0 1 -4 -4 V18 a4 4 0 0 1 4 -4 Z" fill={`url(#br${u})`} {...sw} />
    {[20, 32, 44].map((x) => (
      <circle key={x} cx={x} cy="29" r="3.2" fill="#3a2608" />
    ))}
  </>
);

const coins: Art = (u) => (
  <>
    <path d="M18 26 Q18 18 32 18 Q46 18 46 26 L50 46 Q50 56 32 56 Q14 56 14 46 Z" fill={`url(#lt${u})`} {...sw} />
    <path d="M22 18 Q32 10 42 18" fill="none" stroke={O} strokeWidth="3" />
    <circle cx="32" cy="40" r="8" fill={`url(#br${u})`} {...sw} />
    <path d="M32 35 v10" stroke="#5e3a0c" strokeWidth="2" />
  </>
);

const gate: Art = (u) => (
  <>
    <path d="M10 56 V24 L32 8 L54 24 V56 Z" fill="#3a3530" {...sw} />
    <path d="M18 56 V32 a14 14 0 0 1 28 0 V56 Z" fill="#0c0a08" {...sw} />
    {[24, 32, 40].map((x) => (
      <path key={x} d={`M${x} 26 V56`} stroke={`url(#st${u})`} strokeWidth="2.6" />
    ))}
    <path d="M18 40 h28" stroke={`url(#st${u})`} strokeWidth="2.6" />
  </>
);

const loop: Art = (u) => (
  <>
    <path d="M14 30 a18 18 0 0 1 32 -10" fill="none" stroke={O} strokeWidth="8" strokeLinecap="round" />
    <path d="M14 30 a18 18 0 0 1 32 -10" fill="none" stroke={`url(#br${u})`} strokeWidth="4.6" strokeLinecap="round" />
    <path d="M50 34 a18 18 0 0 1 -32 10" fill="none" stroke={O} strokeWidth="8" strokeLinecap="round" />
    <path d="M50 34 a18 18 0 0 1 -32 10" fill="none" stroke={`url(#br${u})`} strokeWidth="4.6" strokeLinecap="round" />
    <path d="M40 10 L52 18 L40 26 Z" fill={`url(#br${u})`} {...sw} strokeWidth="1.6" />
    <path d="M24 54 L12 46 L24 38 Z" fill={`url(#br${u})`} {...sw} strokeWidth="1.6" />
  </>
);

const coin: Art = (u) => (
  <>
    <ellipse cx="32" cy="34" rx="22" ry="22" fill="#5e3a0c" />
    <ellipse cx="32" cy="31" rx="22" ry="22" fill={`url(#br${u})`} {...sw} />
    <ellipse cx="32" cy="31" rx="14" ry="14" fill="none" stroke="#7a5212" strokeWidth="2.4" />
    <path d="M24 22 a12 12 0 0 1 10 -4" stroke="#fff" strokeOpacity="0.7" strokeWidth="2.4" fill="none" strokeLinecap="round" />
  </>
);

const ART = { backpack, altar, party, swords, pause, chest, campfire, portal, talk, coins, gate, loop, coin } as const;
export type HudIconName = keyof typeof ART;

const painted: Record<HudIconName, number> = {
  backpack: 0, altar: 1, party: 2, swords: 3, pause: 4, chest: 5, campfire: 6,
  portal: 7, talk: 8, coins: 9, gate: 10, loop: 11, coin: 12,
};

export function HudIcon({ name, size = 28 }: { name: HudIconName; size?: number }) {
  const u = useUid();
  if (name === "swords") return <CrownIcon id="swords" size={size} />;
  return (
    <PaintedIcon slot={painted[name]} size={size}>
      <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden className="bh-icon">
        <Grads u={u} />
        {ART[name](u)}
      </svg>
    </PaintedIcon>
  );
}

/** Иконка интерактива по типу объекта (сундук, костёр, портал…) */
export function interactIcon(type: InteractableType | undefined): HudIconName {
  switch (type) {
    case "stash":
      return "chest";
    case "campfire":
      return "campfire";
    case "portal":
      return "portal";
    case "dungeon_entrance":
      return "gate";
    case "merchant":
      return "coins";
    case "altar":
      return "altar";
    default:
      return "talk";
  }
}

/** Флакон зелья: уровень жидкости 0..1 */
export function PotionArt({ level, size = 34 }: { level: number; size?: number }) {
  const u = useUid();
  if (level > 0) return <CrownIcon id="potion" size={size} />;
  const top = 56 - 30 * Math.max(0, Math.min(1, level));
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden className="bh-icon">
      <Grads u={u} />
      <defs>
        <clipPath id={`fl${u}`}>
          <circle cx="32" cy="40" r="17" />
        </clipPath>
      </defs>
      <path d="M26 8 h12 v14 a18 18 0 1 1 -12 0 Z" fill="#20262c" fillOpacity="0.85" {...sw} />
      <rect x="10" y={top} width="44" height="40" fill={level > 0 ? `url(#rd${u})` : "#2a2e33"} clipPath={`url(#fl${u})`} className="bh-potion__liquid" />
      <path d="M22 32 a12 12 0 0 1 8 -6" stroke="#fff" strokeOpacity="0.5" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      <rect x="25" y="4" width="14" height="8" rx="2" fill={`url(#wd${u})`} {...sw} strokeWidth="1.6" />
    </svg>
  );
}

/** Портрет формы: рендер модели формы (twilka-assets tools/blender/portraits.py → assets/models/ui/portraits)
 *  поверх градиента формы; пока не загрузился или нет файла — стилизованный SVG-бюст */
export function Portrait({ form, female }: { form: FormType; female?: boolean }) {
  const [failed, setFailed] = useState<string | null>(null);
  const bg = form === "SLOUGHED" ? ["#3a2a4a", "#0c0810"] : form === "DISTILLER" ? ["#2a4a5a", "#081016"] : form === "BREAKER" ? ["#6a2a1a", "#160806"] : ["#5a4022", "#140c06"];
  const model = playerModelId(form, female ? "FEMALE" : "MALE");
  if (failed !== model)
    return (
      <div className="bh-portrait__art bh-portrait__img" style={{ background: `radial-gradient(circle at 50% 30%, ${bg[0]}, ${bg[1]} 80%)` }}>
        <img src={urls.file(`ui/portraits/portrait_${model}.png`)} alt="" draggable={false} onError={() => setFailed(model)} />
      </div>
    );
  return <PortraitSvg form={form} female={female} bg={bg} />;
}

function PortraitSvg({ form, female, bg }: { form: FormType; female?: boolean; bg: string[] }) {
  const u = useUid();
  return (
    <svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden className="bh-portrait__art">
      <Grads u={u} />
      <defs>
        <radialGradient id={`bg${u}`} cx="50%" cy="30%" r="80%">
          <stop offset="0" stopColor={bg[0]} />
          <stop offset="1" stopColor={bg[1]} />
        </radialGradient>
        <linearGradient id={`sk${u}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={form === "SLOUGHED" ? "#e8e0d0" : "#e8b48a"} />
          <stop offset="1" stopColor={form === "SLOUGHED" ? "#8a8270" : "#9a5a3a"} />
        </linearGradient>
      </defs>
      <rect width="64" height="64" fill={`url(#bg${u})`} />
      {form === "SLOUGHED" ? (
        <>
          <path d="M18 18 Q10 6 6 2 Q16 6 22 14 Z M46 18 Q54 6 58 2 Q48 6 42 14 Z" fill="#c8b89a" {...sw} strokeWidth="1.6" />
          <path d="M8 64 Q10 46 32 44 Q54 46 56 64 Z" fill="#2a2030" {...sw} />
          <path d="M18 28 Q18 12 32 12 Q46 12 46 28 Q46 38 40 42 V48 H24 V42 Q18 38 18 28 Z" fill={`url(#sk${u})`} {...sw} />
          <path d="M22 28 a5 5 0 1 0 10 0 a5 5 0 1 0 -10 0 Z M34 28 a5 5 0 1 0 10 0 a5 5 0 1 0 -10 0 Z" fill="#120a14" />
          <circle cx="27" cy="28" r="1.8" fill="#7dff6a" />
          <circle cx="39" cy="28" r="1.8" fill="#7dff6a" />
          <path d="M26 42 v5 M30 42 v6 M34 42 v6 M38 42 v5" stroke={O} strokeWidth="1.6" />
        </>
      ) : (
        <>
          {/* плечи и одежда */}
          {form === "BREAKER" ? (
            <path d="M4 64 Q6 46 20 44 L32 50 L44 44 Q58 46 60 64 Z" fill={`url(#st${u})`} {...sw} />
          ) : form === "DISTILLER" ? (
            <path d="M4 64 Q8 44 32 42 Q56 44 60 64 Z" fill="#244a5a" {...sw} />
          ) : (
            <path d="M4 64 Q8 46 32 44 Q56 46 60 64 Z" fill="#6a4a2a" {...sw} />
          )}
          {form === "BREAKER" && <path d="M8 52 Q14 44 22 46 L20 56 Z M56 52 Q50 44 42 46 L44 56 Z" fill={`url(#st${u})`} {...sw} strokeWidth="1.6" />}
          <path d="M26 40 h12 v8 h-12 Z" fill={`url(#sk${u})`} {...sw} strokeWidth="1.6" />
          {/* голова */}
          <path d="M20 26 Q20 12 32 12 Q44 12 44 26 Q44 38 32 42 Q20 38 20 26 Z" fill={`url(#sk${u})`} {...sw} />
          {/* волосы / капюшон / кепка */}
          {form === "DISTILLER" ? (
            <path d="M14 34 Q12 8 32 6 Q52 8 50 34 Q46 22 44 18 Q32 14 20 18 Q18 22 14 34 Z" fill="#1c3a48" {...sw} />
          ) : form === "ROUGHNECK" ? (
            <path d="M18 20 Q20 8 32 8 Q44 8 46 20 Q40 16 32 16 Q24 16 18 20 Z M16 20 h32 l2 3 h-36 Z" fill="#7a5a2a" {...sw} strokeWidth="1.8" />
          ) : (
            <path d="M19 24 Q18 10 32 9 Q46 10 45 24 Q42 15 32 15 Q24 15 19 24 Z" fill={female ? "#5a2a14" : "#2a1a10"} {...sw} strokeWidth="1.8" />
          )}
          {/* глаза */}
          <path d="M25 27 h5 M34 27 h5" stroke={O} strokeWidth="2.2" strokeLinecap="round" />
          {form === "DISTILLER" && <path d="M23 25 a4 4 0 1 0 8 0 M33 25 a4 4 0 1 0 8 0" fill="#7fd8ff" fillOpacity="0.5" stroke="#c89a3c" strokeWidth="1.6" />}
          {/* борода */}
          {!female && form !== "DISTILLER" && <path d="M22 32 Q24 44 32 44 Q40 44 42 32 Q38 36 32 36 Q26 36 22 32 Z" fill={form === "BREAKER" ? "#2a1a10" : "#5a3a1a"} {...sw} strokeWidth="1.6" />}
          <path d="M29 35 h6" stroke="#5a2a14" strokeWidth="1.6" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

/** Рунический компас джойстика: кольцо рун, роза ветров, сектор направления */
export function RuneCompass({ size = 150, angle, active }: { size?: number; angle?: number | null; active?: boolean }) {
  const u = useUid();
  const runes = "ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗ";
  return (
    <svg viewBox="0 0 200 200" width={size} height={size} aria-hidden className={`bh-compass${active ? " bh-compass--on" : ""}`}>
      <defs>
        <radialGradient id={`cg${u}`} cx="50%" cy="50%" r="50%">
          <stop offset="0.55" stopColor="#c89b3c" stopOpacity="0" />
          <stop offset="1" stopColor="#c89b3c" stopOpacity="0.16" />
        </radialGradient>
      </defs>
      <circle cx="100" cy="100" r="92" fill={`url(#cg${u})`} stroke="#c89b3c" strokeOpacity="0.55" strokeWidth="2" />
      <circle cx="100" cy="100" r="76" fill="none" stroke="#c89b3c" strokeOpacity="0.45" strokeWidth="1.5" />
      {[...runes].map((r, i) => {
        const a = (i / runes.length) * Math.PI * 2;
        return (
          <text key={i} x={100 + 84 * Math.sin(a)} y={100 - 84 * Math.cos(a) + 4} fontSize="11" textAnchor="middle" fill="#c89b3c" fillOpacity="0.6" transform={`rotate(${(a * 180) / Math.PI} ${100 + 84 * Math.sin(a)} ${100 - 84 * Math.cos(a)})`}>
            {r}
          </text>
        );
      })}
      {angle != null && <path d={sector(angle)} fill="#ffcf5a" fillOpacity="0.22" className="bh-compass__sector" />}
      {[0, 90, 180, 270].map((a) => (
        <path key={a} d="M100 10 L107 100 L100 92 L93 100 Z" transform={`rotate(${a} 100 100)`} fill="#c89b3c" fillOpacity="0.5" stroke="#3a2608" strokeOpacity="0.6" />
      ))}
      {[45, 135, 225, 315].map((a) => (
        <path key={a} d="M100 36 L104 100 L100 94 L96 100 Z" transform={`rotate(${a} 100 100)`} fill="#c89b3c" fillOpacity="0.35" />
      ))}
      <circle cx="100" cy="100" r="34" fill="rgba(12,10,8,0.55)" stroke="#c89b3c" strokeOpacity="0.5" strokeWidth="1.5" />
      {["N", "E", "S", "W"].map((l, i) => (
        <text key={l} x={100 + 62 * Math.sin((i * Math.PI) / 2)} y={100 - 62 * Math.cos((i * Math.PI) / 2) + 5} fontSize="13" fontWeight="700" textAnchor="middle" fill="#e8c27a" fillOpacity="0.75">
          {l}
        </text>
      ))}
    </svg>
  );
}

function sector(angle: number): string {
  const r = 90;
  const a1 = angle - 0.42;
  const a2 = angle + 0.42;
  return `M100 100 L${100 + r * Math.sin(a1)} ${100 - r * Math.cos(a1)} A${r} ${r} 0 0 1 ${100 + r * Math.sin(a2)} ${100 - r * Math.cos(a2)} Z`;
}
