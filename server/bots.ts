import type { Snapshot } from '../shared/types';
import type { AppConfig } from './config';
import type { GameEngine } from './engine';

interface BattleContext {
  key: string;
  categoryId: string;
  round: number;
  attempt: number;
  startAt: number;
  endAt: number;
  members: Array<{ botId: string; teamId: string }>;
}

export class BotManager {
  private readonly engine: GameEngine;
  private readonly config: AppConfig;
  private readonly pending = new Map<string, NodeJS.Timeout>();
  private kickTimer: NodeJS.Timeout | null = null;
  private tapTimer: NodeJS.Timeout | null = null;
  private battle: BattleContext | null = null;
  private readonly tapSeq = new Map<string, number>();
  private disposed = false;

  constructor(engine: GameEngine, config: AppConfig) {
    this.engine = engine;
    this.config = config;
    this.engine.on('change', this.onChange);
  }

  start(): void {
    this.scheduleKick(this.config.botDelayMinMs);
  }

  dispose(): void {
    this.disposed = true;
    this.engine.off('change', this.onChange);
    if (this.kickTimer) clearTimeout(this.kickTimer);
    this.kickTimer = null;
    for (const timer of this.pending.values()) clearTimeout(timer);
    this.pending.clear();
    this.stopTapLoop();
  }

  private readonly onChange = (): void => {
    this.scheduleKick();
  };

  private randomDelay(): number {
    const min = Math.max(0, this.config.botDelayMinMs);
    const max = Math.max(min, this.config.botDelayMaxMs);
    return min + Math.floor(Math.random() * (max - min + 1));
  }

  private scheduleKick(delay = this.randomDelay()): void {
    if (this.disposed || this.kickTimer) return;
    this.kickTimer = setTimeout(() => {
      this.kickTimer = null;
      this.tick();
    }, delay);
  }

  private scheduleAction(key: string, fn: () => void): void {
    if (this.disposed || this.pending.has(key)) return;
    const timer = setTimeout(() => {
      this.pending.delete(key);
      if (this.disposed) return;
      try {
        fn();
      } catch {
        /* Un bot puede chocar con un cambio de fase; el próximo snapshot lo reevalúa. */
      }
    }, this.randomDelay());
    this.pending.set(key, timer);
  }

  private tick(): void {
    if (this.disposed) return;
    const botIds = this.engine.getAllBotIds();
    if (botIds.length === 0) {
      this.stopTapLoop();
      return;
    }

    let battle: BattleContext | null = null;

    for (const botId of botIds) {
      let snap: Snapshot;
      try {
        snap = this.engine.buildSnapshot({ participantId: botId, isAdmin: false });
      } catch {
        continue;
      }

      if (snap.phase === 'ENCUESTA' && snap.me && snap.survey) {
        const submitted = new Set(snap.survey.submittedCategoryIds);
        const nextCategory = snap.categories.find((c) => !submitted.has(c.id));
        if (nextCategory) {
          const key = `survey:${botId}:${nextCategory.id}`;
          const picks = this.engine.pickBotSurveyPicks(botId, nextCategory.id);
          if (picks) {
            this.scheduleAction(key, () => {
              this.engine.submitSurvey(botId, { categoryId: nextCategory.id, picks });
            });
          }
        }
        continue;
      }

      if (
        snap.phase === 'FINAL.VOTANDO' &&
        snap.me &&
        snap.current &&
        snap.me.canVoteCurrent === true &&
        !snap.me.hasVotedCurrent &&
        snap.current.finalists.length > 0
      ) {
        const current = snap.current;
        const round = snap.round;
        const key = `vote:${botId}:${current.id}:${round}`;
        this.scheduleAction(key, () => {
          const choice = current.finalists[Math.floor(Math.random() * current.finalists.length)];
          this.engine.castVote(botId, {
            categoryId: current.id,
            round,
            choiceId: choice.id,
          });
        });
        continue;
      }

      if (snap.phase === 'FINAL.DESEMPATE' && snap.tiebreak && snap.categoryId) {
        const tb = snap.tiebreak;
        if (
          (tb.status === 'countdown' || tb.status === 'active') &&
          typeof tb.startAt === 'number' &&
          typeof tb.endAt === 'number' &&
          tb.myTeamId
        ) {
          if (!battle) {
            battle = {
              key: `${snap.categoryId}:${snap.round}:${tb.attempt}`,
              categoryId: snap.categoryId,
              round: snap.round,
              attempt: tb.attempt,
              startAt: tb.startAt,
              endAt: tb.endAt,
              members: [],
            };
          }
          if (battle.key === `${snap.categoryId}:${snap.round}:${tb.attempt}`) {
            battle.members.push({ botId, teamId: tb.myTeamId });
          }
        }
      }
    }

    if (battle) this.updateBattle(battle);
    else this.stopTapLoop();
  }

  private updateBattle(next: BattleContext): void {
    if (!this.battle || this.battle.key !== next.key) {
      this.tapSeq.clear();
    }
    this.battle = next;
    if (!this.tapTimer) {
      this.tapTimer = setInterval(() => this.sendBotTaps(), 200);
    }
  }

  private stopTapLoop(): void {
    if (this.tapTimer) clearInterval(this.tapTimer);
    this.tapTimer = null;
    this.battle = null;
    this.tapSeq.clear();
  }

  private sendBotTaps(): void {
    if (this.disposed || !this.battle) return;
    const battle = this.battle;
    const now = this.engine.nowMs();
    if (now < battle.startAt || now >= battle.endAt) return;
    for (const member of battle.members) {
      const key = `${battle.key}:${member.botId}`;
      const seq = (this.tapSeq.get(key) ?? 0) + 1;
      this.tapSeq.set(key, seq);
      const count = 1 + Math.floor(Math.random() * 3);
      try {
        this.engine.recordTaps(member.botId, {
          categoryId: battle.categoryId,
          round: battle.round,
          attempt: battle.attempt,
          count,
        });
      } catch {
        /* Si la ventana se cerró, el intervalo se detendrá con el próximo snapshot. */
      }
    }
  }
}
