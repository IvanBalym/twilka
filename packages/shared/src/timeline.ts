import { HAND_SIZE } from "./constants";
import type { RotationMode } from "./types";

/**
 * Очередь боевого тика — «Боевой Ритуал».
 *
 * SEQUENCE (Страж, Адепт): игрок сам ставит скиллы в цепочку, она крутится по кругу.
 * DECK (Отрекшийся): колода тасуется в drawPile, в руку (= текущий Сиквенс) берутся 4 карты,
 * они отыгрываются слева направо и уходят в discardPile. Когда рука отыграна — добор следующих 4.
 * Если drawPile кончился посреди добора — discardPile тасуется в drawPile (событие перетасовки)
 * и рука добирается до 4.
 *
 * Модуль чистый (без времени и сети): решения «ждать / пропустить / применить» принимает сервер.
 */

export interface TimelineAdvance {
  /** закончился полный цикл (круг Сиквенса или рука Колоды) */
  cycleEnded: boolean;
  /** колода перетасовалась при доборе */
  shuffled: boolean;
}

export class CombatTimeline {
  readonly mode: RotationMode;
  /** SEQUENCE: слоты по порядку; DECK: текущая рука */
  hand: string[] = [];
  idx = 0;
  drawPile: string[] = [];
  discard: string[] = [];
  shuffles = 0;
  /** сколько скиллов применено с начала боя (для «Ритма боя») */
  casts = 0;
  private list: string[];

  constructor(mode: RotationMode, list: string[], private rand: () => number = Math.random) {
    this.mode = mode;
    this.list = [...list];
    this.reset();
  }

  /** Начало боя: Сиквенс — с первого слота; Колода — полная перетасовка и первая рука */
  reset() {
    this.idx = 0;
    this.casts = 0;
    if (this.mode === "SEQUENCE") {
      this.hand = [...this.list];
      return;
    }
    this.drawPile = this.shuffle([...this.list]);
    this.discard = [];
    this.hand = [];
    this.draw();
  }

  /** Сменить состав (игрок поправил Сиквенс или колоду) */
  setList(list: string[]) {
    this.list = [...list];
    this.reset();
  }

  current(): string | null {
    return this.hand[this.idx] ?? null;
  }

  /** Ближайшие n скиллов, начиная с текущего (для HUD) */
  upcoming(n: number): string[] {
    if (this.mode === "SEQUENCE") {
      if (!this.hand.length) return [];
      return Array.from({ length: Math.min(n, this.hand.length) }, (_, i) => this.hand[(this.idx + i) % this.hand.length]);
    }
    return this.hand.slice(this.idx, this.idx + n);
  }

  /** Текущий слот отыгран (или пропущен) — сдвинуть очередь */
  advance(): TimelineAdvance {
    const res: TimelineAdvance = { cycleEnded: false, shuffled: false };
    if (!this.hand.length) return res;
    if (this.mode === "SEQUENCE") {
      this.idx = (this.idx + 1) % this.hand.length;
      res.cycleEnded = this.idx === 0;
      return res;
    }
    this.discard.push(this.hand[this.idx]);
    this.idx++;
    if (this.idx >= this.hand.length) {
      res.cycleEnded = true;
      this.hand = [];
      this.idx = 0;
      res.shuffled = this.draw();
    }
    return res;
  }

  /** Сжечь следующую негативную карту руки без эффекта (возвращает её id) */
  burnNext(isNegative: (id: string) => boolean): string | null {
    const i = this.idx + 1;
    if (this.mode !== "DECK" || i >= this.hand.length || !isNegative(this.hand[i])) return null;
    const [card] = this.hand.splice(i, 1);
    this.discard.push(card);
    return card;
  }

  /** Добор руки до HAND_SIZE; true — была перетасовка */
  private draw(): boolean {
    let shuffled = false;
    while (this.hand.length < HAND_SIZE) {
      if (!this.drawPile.length) {
        if (!this.discard.length) break;
        this.drawPile = this.shuffle(this.discard);
        this.discard = [];
        this.shuffles++;
        shuffled = true;
      }
      this.hand.push(this.drawPile.pop()!);
    }
    return shuffled;
  }

  private shuffle(a: string[]) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.rand() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
}
