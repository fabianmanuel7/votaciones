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

export function getParticipantToken(): string | null {
  try {
    const fromStorage = localStorage.getItem(TOKEN_KEY);
    if (fromStorage) return fromStorage;
  } catch {
    // Fallback to cookie
  }
  return readCookie(TOKEN_KEY);
}

export function setParticipantToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Still write cookie
  }
  writeCookie(TOKEN_KEY, token, Math.floor(PARTICIPANT_COOKIE_MS / 1000));
}

export function clearParticipantToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Ignore
  }
  deleteCookie(TOKEN_KEY);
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

export function getRecoveryName(): string | null {
  try {
    return localStorage.getItem(RECOVERY_NAME_KEY);
  } catch {
    return null;
  }
}

export function setRecoveryName(name: string): void {
  try {
    localStorage.setItem(RECOVERY_NAME_KEY, name);
  } catch {
    // Ignore
  }
}

export function clearRecoveryName(): void {
  try {
    localStorage.removeItem(RECOVERY_NAME_KEY);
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
