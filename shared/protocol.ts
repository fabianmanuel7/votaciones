import type { ReactionEmoji } from './constants';
import type {
  Ack,
  AdminCommand,
  HelloPayload,
  RegisterResponse,
  AdminLoginResponse,
  ReactionEvent,
  Snapshot,
  TiebreakProgress,
} from './types';

/** Nombres de eventos usados por cliente y servidor. */
export const CLIENT_EVENTS = {
  hello: 'session:hello',
  recover: 'session:recover',
  surveySubmit: 'survey:submit',
  voteCast: 'vote:cast',
  tiebreakTaps: 'tiebreak:taps',
  tiebreakJoinTeam: 'tiebreak:join_team',
  adminCommand: 'admin:command',
  timePing: 'time:ping',
  reactionSend: 'reaction:send',
} as const;

export const SERVER_EVENTS = {
  snapshot: 'state:snapshot',
  tiebreakProgress: 'tiebreak:progress',
  sessionRecovered: 'session:recovered',
  sessionKicked: 'session:kicked',
  reactionShow: 'reaction:show',
} as const;

export interface InterServerEvents {}

export interface ServerToClientEvents {
  'state:snapshot': (snapshot: Snapshot) => void;
  'tiebreak:progress': (progress: TiebreakProgress) => void;
  'session:recovered': (payload: { participantId: string; token: string }) => void;
  'session:kicked': (payload: { reason: string }) => void;
  'reaction:show': (reaction: ReactionEvent) => void;
}

export interface ClientToServerEvents {
  'session:hello': (payload: HelloPayload, ack: (res: Ack<{ version: number }>) => void) => void;
  'session:recover': (
    payload: { name: string },
    ack: (res: Ack<{ participantId: string }>) => void,
  ) => void;
  'survey:submit': (
    payload: { categoryId: string; picks: [string, string, string] },
    ack: (res: Ack<{ version: number }>) => void,
  ) => void;
  'vote:cast': (
    payload: { categoryId: string; round: number; choiceId: string },
    ack: (res: Ack<{ version: number; already?: boolean }>) => void,
  ) => void;
  'tiebreak:taps': (
    payload: { categoryId: string; round: number; attempt: number; seq: number; count: number },
    ack: (res: Ack<{ accepted: number; serverTime: number }>) => void,
  ) => void;
  'tiebreak:join_team': (
    payload: { categoryId: string; round: number; attempt: number; finalistId: string },
    ack: (res: Ack<{ version: number; teamId: string }>) => void,
  ) => void;
  'admin:command': (
    payload: AdminCommand,
    ack: (res: Ack<{ version: number }>) => void,
  ) => void;
  'time:ping': (
    payload: { client: number },
    ack: (res: { client: number; server: number }) => void,
  ) => void;
  'reaction:send': (
    payload: { emoji: ReactionEmoji },
    ack: (res: Ack<{ id: string }>) => void,
  ) => void;
}

export type {
  Ack,
  AdminCommand,
  HelloPayload,
  RegisterResponse,
  AdminLoginResponse,
  ReactionEvent,
  Snapshot,
  TiebreakProgress,
};
