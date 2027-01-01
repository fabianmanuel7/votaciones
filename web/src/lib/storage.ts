import { PARTICIPANT_COOKIE, PARTICIPANT_COOKIE_MS } from '../../../shared/constants';
import type { SurveyPicks } from '../../../shared/types';

export const TOKEN_KEY = PARTICIPANT_COOKIE; // 'vot_token'
export const ADMIN_TOKEN_KEY = 'vot_admin_token';
export const RECOVERY_NAME_KEY = 'vot_recovery_name';
const SURVEY_DRAFT_PREFIX = 'vot_draft_';

function readCookie(name: string): string | null {
  try {
    const parts = document.cookie.split(';');
    for (const part of parts) {
      const trimmed = part.trim();
      if (trimmed.startsWith(`${name}=`)) {
        const raw = trimmed.slice(name.length + 1);
        return raw ? decodeURIComponent(raw) : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function writeCookie(name: string, value: string, maxAgeSeconds: number): void {
  try {
    document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${maxAgeSeconds}; SameSite=Lax`;
  } catch {
    // Ignore cookie errors in restricted contexts
  }
}

function deleteCookie(name: string): void {
  try {
    document.cookie = `${name}=; path=/; max-age=0; SameSite=Lax`;
  } catch {
    // Ignore cookie errors
  }
}

/**
 * Dos personas pueden compartir un celular: cada una es un puesto (0 o 1) con
 * su propia sesión. Solo el puesto 0 usa además la cookie.
 */
export type Seat = 0 | 1;
const DUO_KEY = 'vot_duo';
const seatKey = (key: string, seat: Seat) => (seat === 0 ? key : `${key}_2`);

export function isDuo(): boolean {
  try {
    return localStorage.getItem(DUO_KEY) === '1';
  } catch {
    return false;
  }
}

export function setDuo(on: boolean): void {
  try {
    if (on) localStorage.setItem(DUO_KEY, '1');
    else localStorage.removeItem(DUO_KEY);
  } catch {
    // Ignore
  }
}

export function getParticipantToken(seat: Seat = 0): string | null {
  try {
    const fromStorage = localStorage.getItem(seatKey(TOKEN_KEY, seat));
    if (fromStorage) return fromStorage;
  } catch {
    // Fallback to cookie
  }
  return seat === 0 ? readCookie(TOKEN_KEY) : null;
}

export function setParticipantToken(token: string, seat: Seat = 0): void {
  try {
    localStorage.setItem(seatKey(TOKEN_KEY, seat), token);
  } catch {
    // Still write cookie
  }
  // El alta del puesto 1 hace que el servidor ponga su cookie: se devuelve la del 0.
  const cookieToken = seat === 0 ? token : getParticipantToken(0);
  if (cookieToken) writeCookie(TOKEN_KEY, cookieToken, Math.floor(PARTICIPANT_COOKIE_MS / 1000));
}

export function clearParticipantToken(seat: Seat = 0): void {
  try {
    localStorage.removeItem(seatKey(TOKEN_KEY, seat));
  } catch {
    // Ignore
  }
  if (seat === 0) deleteCookie(TOKEN_KEY);
}

export function getAdminToken(): string | null {
  try {
    return localStorage.getItem(ADMIN_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAdminToken(token: string): void {
  try {
    localStorage.setItem(ADMIN_TOKEN_KEY, token);
  } catch {
    // Ignore
  }
}

export function clearAdminToken(): void {
  try {
    localStorage.removeItem(ADMIN_TOKEN_KEY);
  } catch {
    // Ignore
  }
}

export function getRecoveryName(seat: Seat = 0): string | null {
  try {
    return localStorage.getItem(seatKey(RECOVERY_NAME_KEY, seat));
  } catch {
    return null;
  }
}

export function setRecoveryName(name: string, seat: Seat = 0): void {
  try {
    localStorage.setItem(seatKey(RECOVERY_NAME_KEY, seat), name);
  } catch {
    // Ignore
  }
}

export function clearRecoveryName(seat: Seat = 0): void {
  try {
    localStorage.removeItem(seatKey(RECOVERY_NAME_KEY, seat));
  } catch {
    // Ignore
  }
}

export type PartialSurveyDraft = [string | null, string | null, string | null];

function draftKey(participantId: string, categoryId: string): string {
  return `${SURVEY_DRAFT_PREFIX}${participantId}_${categoryId}`;
}

export function getSurveyDraft(
  participantId: string,
  categoryId: string,
): PartialSurveyDraft | null {
  try {
    const raw = localStorage.getItem(draftKey(participantId, categoryId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      Array.isArray(parsed) &&
      parsed.length === 3 &&
      parsed.every((item) => item === null || typeof item === 'string')
    ) {
      return [parsed[0], parsed[1], parsed[2]];
    }
  } catch {
    return null;
  }
  return null;
}

export function setSurveyDraft(
  participantId: string,
  categoryId: string,
  picks: PartialSurveyDraft | SurveyPicks,
): void {
  try {
    localStorage.setItem(draftKey(participantId, categoryId), JSON.stringify(picks));
  } catch {
    // Ignore quota errors
  }
}

export function clearSurveyDraft(participantId: string, categoryId: string): void {
  try {
    localStorage.removeItem(draftKey(participantId, categoryId));
  } catch {
    // Ignore
  }
}

export function clearAllParticipantDrafts(participantId: string): void {
  try {
    const prefix = `${SURVEY_DRAFT_PREFIX}${participantId}_`;
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(prefix)) {
        toRemove.push(key);
      }
    }
    for (const key of toRemove) {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore
  }
}

/** Generador de ID local compatible con HTTP sin crypto.randomUUID. */
export function createLocalId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}
