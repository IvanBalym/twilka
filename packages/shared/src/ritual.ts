import { MOD_BUFFER_MAX } from "./constants";
import { modApplies, skillKind, skillTags } from "./elements";
import type { SkillDef, SkillTag } from "./types";

/**
 * Разбор Сиквенса для редактора (docs/COMBAT.md §2, §18): какие пары сработают как комбо,
 * к какому скиллу прицепится модификатор и какой мод сгорит. Сиквенс крутится по кругу,
 * поэтому считаем два круга и берём связи второго — так видны и связи «через конец» (слот 8 → слот 1).
 * Повторяет правила сервера (ZoneRoom.castSkill), но без времени и маны.
 */
export type SeqLinkKind = "combo" | "mod" | "fizzle" | "prime" | "comboMiss";

export interface SeqLink {
  from: number;
  to: number;
  kind: SeqLinkKind;
}

export interface SeqAnalysis {
  links: SeqLink[];
  /** слоты комбо-скиллов, у которых комбо в этом порядке не срабатывает */
  comboMisses: number[];
  /** слоты модификаторов, которые сгорают */
  fizzles: number[];
}

export function analyzeSequence(ids: string[], skills: Record<string, SkillDef>): SeqAnalysis {
  const n = ids.length;
  const links: SeqLink[] = [];
  if (!n) return { links, comboMisses: [], fizzles: [] };
  let buf: { slot: number; appliesTo?: SkillTag[]; prime: boolean }[] = [];
  let last: { slot: number; tags: SkillTag[] } | null = null;
  const comboHit = new Set<number>();
  for (let step = 0; step < n * 2; step++) {
    const i = step % n;
    const record = step >= n;
    const sk = skills[ids[i]];
    if (!sk) continue;
    if (skillKind(sk) === "modifier") {
      buf.push({ slot: i, appliesTo: sk.modifier?.appliesTo, prime: false });
      while (buf.length > MOD_BUFFER_MAX) {
        const old = buf.shift()!;
        if (record) links.push({ from: old.slot, to: i, kind: "fizzle" });
      }
      continue;
    }
    const tags = skillTags(sk);
    for (const m of buf) if (record) links.push({ from: m.slot, to: i, kind: modApplies(m.appliesTo, tags) ? (m.prime ? "prime" : "mod") : "fizzle" });
    buf = [];
    if (sk.combo && last && sk.combo.after.some((t) => last!.tags.includes(t))) {
      if (record) {
        links.push({ from: last.slot, to: i, kind: "combo" });
        comboHit.add(i);
      }
    }
    last = { slot: i, tags };
    if (skillKind(sk) === "primer" && sk.primes) buf.push({ slot: i, appliesTo: sk.primes.appliesTo, prime: true });
  }
  const comboMisses = ids.map((id, i) => (skills[id]?.combo && !comboHit.has(i) ? i : -1)).filter((i) => i >= 0);
  const fizzles = [...new Set(links.filter((l) => l.kind === "fizzle").map((l) => l.from))];
  return { links, comboMisses, fizzles };
}
