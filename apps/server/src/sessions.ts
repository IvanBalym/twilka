/**
 * Реестр активных сессий: один аккаунт — одна живая сущность в мире.
 * Если тот же аккаунт входит в другую (или ту же) комнату — например, при переходе между зонами
 * или со второго устройства, — прежняя сущность сразу убирается из симуляции.
 */
export interface SessionOwner {
  /** убрать игрока из симуляции этой комнаты, не трогая сохранённое состояние персонажа */
  detachSession(sessionId: string): void;
}

interface ActiveSession {
  room: SessionOwner;
  sessionId: string;
}

const active = new Map<string, ActiveSession>();

/** Зарегистрировать новую сессию; прежняя (если была) отключается */
export function claimSession(userId: string, room: SessionOwner, sessionId: string) {
  const prev = active.get(userId);
  active.set(userId, { room, sessionId });
  if (prev && (prev.room !== room || prev.sessionId !== sessionId)) prev.room.detachSession(prev.sessionId);
}

/** Текущая ли это сессия аккаунта */
export function isActiveSession(userId: string, sessionId: string): boolean {
  return active.get(userId)?.sessionId === sessionId;
}

export function releaseSession(userId: string, sessionId: string) {
  if (isActiveSession(userId, sessionId)) active.delete(userId);
}

export function isOnline(userId: string): boolean {
  return active.has(userId);
}
