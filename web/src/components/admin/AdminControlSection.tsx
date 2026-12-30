import { useMemo, useState } from 'react';
import {
  PHASE_DESCRIPTIONS,
  PHASE_LABELS,
  TIEBREAK_RESOLUTION_LABELS,
  VOTER_GROUP_SHORT_LABELS,
  type Phase,
} from '../../../../shared/constants';
import type {
  AdminCategory,
  AdminCommand,
  AdminParticipant,
  AdminSnapshot,
  Snapshot,
  TiebreakProgress,
} from '../../../../shared/types';
import { getExportUrl } from '../../lib/api';
import { useServerClock } from '../../hooks/useServerClock';
import { CategoryName } from '../ui/CategoryName';
import {
  Avatar,
  ConfirmModal,
  DangerButton,
  GalaCard,
  GoldButton,
  InlineAlert,
  Modal,
  SecondaryButton,
} from '../ui/GalaUI';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  BoltIcon,
  CheckIcon,
  DownloadIcon,
  FlaskIcon,
  PlayIcon,
  PlusIcon,
  ShuffleIcon,
  SparklesIcon,
  TrashIcon,
  UndoIcon,
  UsersIcon,
} from '../ui/Icons';

const TIEBREAK_STATUS_LABELS = {
  ready: 'Lista para lanzar',
  countdown: 'Cuenta regresiva',
  active: 'En curso',
  finished: 'Terminada',
  roulette: 'Sorteando',
  resolved: 'Resuelta',
} as const;

export type AdminCommandDraft =
  | { type: 'phase:start_survey' }
  | { type: 'phase:close_survey' }
  | { type: 'phase:start_awards' }
  | { type: 'final:reveal_next_finalist' }
  | { type: 'final:open_voting' }
  | { type: 'final:close_voting' }
  | { type: 'final:reveal' }
  | { type: 'final:next_category' }
  | { type: 'final:go_category'; categoryId: string }
  | { type: 'final:start_tiebreak' }
  | { type: 'tiebreak:launch' }
  | { type: 'tiebreak:repeat' }
  | { type: 'tiebreak:roulette' }
  | { type: 'tiebreak:shared' }
  | { type: 'back:lobby' }
  | { type: 'back:reopen_survey' }
  | { type: 'back:reopen_voting' }
  | { type: 'back:cancel_voting' }
  | { type: 'back:repeat_category' }
  | { type: 'participant:rename'; participantId: string; name: string }
  | { type: 'participant:remove'; participantId: string }
  | { type: 'participant:restore'; participantId: string }
  | { type: 'participant:update_age'; participantId: string; age: number }
  | { type: 'recovery:approve'; participantId: string }
  | { type: 'recovery:dismiss'; participantId: string }
  | {
      type: 'category:add';
      name: string;
      description?: string;
      voters: AdminCategory['voters'];
      nominees: AdminCategory['nominees'];
      finalistsCount: number;
    }
  | {
      type: 'category:update';
      categoryId: string;
      name: string;
      description?: string;
      voters: AdminCategory['voters'];
      nominees: AdminCategory['nominees'];
      finalistsCount: number;
      enabled: boolean;
    }
  | { type: 'category:delete'; categoryId: string }
  | { type: 'category:move'; categoryId: string; direction: 'up' | 'down' }
  | { type: 'finalists:set'; categoryId: string; participantIds: string[] }
  | { type: 'test:create_bots'; count: number }
  | { type: 'test:delete_bots' }
  | { type: 'test:force_tie' }
  | { type: 'admin:wipe_all' };

interface ConfirmConfig {
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  command: AdminCommandDraft;
}

interface AdminControlSectionProps {
  snapshot: Snapshot;
  admin: AdminSnapshot;
  tiebreakProgress: TiebreakProgress | null;
  clockOffsetMs: number;
  busy: boolean;
  onCommand: (cmd: AdminCommandDraft) => Promise<boolean>;
}

export function AdminControlSection({
  snapshot,
  admin,
  tiebreakProgress,
  clockOffsetMs,
  busy,
  onCommand,
}: AdminControlSectionProps) {
  const { phase, categoryId } = snapshot;
  const [confirmCfg, setConfirmCfg] = useState<ConfirmConfig | null>(null);
  const [showJumpModal, setShowJumpModal] = useState(false);
  const [editingFinalistsCat, setEditingFinalistsCat] = useState<AdminCategory | null>(null);

  const activeParticipants = useMemo(
    () => admin.participants.filter((p) => p.active),
    [admin.participants],
  );
  const connectedCount = useMemo(
    () => activeParticipants.filter((p) => p.connected).length,
    [activeParticipants],
  );
  const participantMap = useMemo(
    () => new Map(admin.participants.map((p) => [p.id, p])),
    [admin.participants],
  );

  const currentCategory = useMemo(
    () => admin.categories.find((c) => c.id === categoryId) ?? null,
    [admin.categories, categoryId],
  );

  // La categoría actual sigue "pendiente" mientras está en presentación, pero no se
  // ofrece para saltar a ella misma.
  const jumpableCategories = useMemo(
    () =>
      admin.categories.filter(
        (c) => admin.pendingCategoryIds.includes(c.id) && c.id !== categoryId,
      ),
    [admin.categories, admin.pendingCategoryIds, categoryId],
  );

  const missingSurveyParticipants = useMemo(
    () => activeParticipants.filter((p) => !p.surveyComplete),
    [activeParticipants],
  );

  const missingVoters = useMemo(() => {
    if (!admin.voting) return [];
    return admin.voting.missingIds
      .map((id) => participantMap.get(id))
      .filter((p): p is AdminParticipant => Boolean(p));
  }, [admin.voting, participantMap]);

  const tb = admin.tiebreak;
  const isTbTimed =
    phase === 'FINAL.DESEMPATE' &&
    Boolean(tb && (tb.status === 'countdown' || tb.status === 'active' || tb.status === 'roulette'));
  const serverNow = useServerClock(clockOffsetMs, isTbTimed, 150);

  const relevantTbProgress = useMemo(() => {
    if (!tiebreakProgress || !tb) return null;
    if (
      tiebreakProgress.categoryId !== snapshot.categoryId ||
      tiebreakProgress.round !== snapshot.round ||
      tiebreakProgress.attempt !== tb.attempt
    ) {
      return null;
    }
    return tiebreakProgress;
  }, [tiebreakProgress, tb, snapshot.categoryId, snapshot.round]);

  const tbResult = relevantTbProgress?.result ?? tb?.result;

  const canJumpCategory =
    (phase === 'FINAL.PRESENTACION' || phase === 'FINAL.REVELADO' || phase === 'FIN') &&
    jumpableCategories.length > 0;

  const renderPrimaryActions = () => {
    switch (phase as Phase) {
      case 'LOBBY':
        return (
          <GoldButton
            size="lg"
            fullWidth
            disabled={busy}
            onClick={() => void onCommand({ type: 'phase:start_survey' })}
          >
            <PlayIcon className="h-5 w-5" />
            Empezar encuesta
          </GoldButton>
        );

      case 'ENCUESTA':
        return (
          <GoldButton
            size="lg"
            fullWidth
            disabled={busy}
            onClick={() => void onCommand({ type: 'phase:close_survey' })}
          >
            <CheckIcon className="h-5 w-5" />
            Cerrar encuesta
          </GoldButton>
        );

      case 'REVISION':
        return (
          <GoldButton
            size="lg"
            fullWidth
            disabled={busy}
            onClick={() => void onCommand({ type: 'phase:start_awards' })}
          >
            <PlayIcon className="h-5 w-5" />
            Empezar premiación
          </GoldButton>
        );

      case 'FINAL.PRESENTACION': {
        const totalFinalists = currentCategory?.finalists.length ?? 0;
        const revealedFinalists =
          snapshot.current?.finalists.length ?? 0;
        const pendingReveal = Math.max(0, totalFinalists - revealedFinalists);
        if (pendingReveal > 0) {
          return (
            <div className="space-y-2">
              <GoldButton
                size="lg"
                fullWidth
                disabled={busy}
                onClick={() => void onCommand({ type: 'final:reveal_next_finalist' })}
              >
                <SparklesIcon className="h-5 w-5" />
                Revelar finalista {revealedFinalists + 1} de {totalFinalists}
              </GoldButton>
              <p className="text-center text-xs text-sand">
                Los participantes ya ven {revealedFinalists} de {totalFinalists}. Pulsa para mostrar
                el siguiente; cuando estén todos podrás abrir la votación.
              </p>
            </div>
          );
        }
        const singleFinalist = totalFinalists === 1;
        return (
          <div className="space-y-2">
            <GoldButton
              size="lg"
              fullWidth
              disabled={busy}
              onClick={() => void onCommand({ type: 'final:open_voting' })}
            >
              <PlayIcon className="h-5 w-5" />
              {singleFinalist ? 'Declarar ganador directo' : 'Abrir votación'}
            </GoldButton>
            {singleFinalist ? (
              <p className="text-center text-xs text-sand">
                Esta categoría tiene un solo finalista; al continuar se revelará directamente.
              </p>
            ) : (
              <p className="text-center text-xs text-sand">
                Todos los finalistas ya son visibles en los celulares.
              </p>
            )}
          </div>
        );
      }

      case 'FINAL.VOTANDO':
        return (
          <GoldButton
            size="lg"
            fullWidth
            disabled={busy}
            onClick={() => void onCommand({ type: 'final:close_voting' })}
          >
            <CheckIcon className="h-5 w-5" />
            Cerrar votación
          </GoldButton>
        );

      case 'FINAL.CERRADA':
        if (admin.closedOutcome === 'tie') {
          return (
            <GoldButton
              size="lg"
              fullWidth
              disabled={busy}
              onClick={() => void onCommand({ type: 'final:start_tiebreak' })}
            >
              <BoltIcon className="h-5 w-5" />
              Iniciar desempate
            </GoldButton>
          );
        }
        if (admin.closedOutcome === 'empty') {
          return (
            <GoldButton
              size="lg"
              fullWidth
              disabled={busy}
              onClick={() => void onCommand({ type: 'final:next_category' })}
            >
              Siguiente categoría
            </GoldButton>
          );
        }
        return (
          <GoldButton
            size="lg"
            fullWidth
            disabled={busy}
            onClick={() => void onCommand({ type: 'final:reveal' })}
          >
            Revelar ganador
          </GoldButton>
        );

      case 'FINAL.DESEMPATE':
        if (!tb) return null;
        if (tb.status === 'ready') {
          return (
            <GoldButton
              size="lg"
              fullWidth
              disabled={busy}
              onClick={() => void onCommand({ type: 'tiebreak:launch' })}
            >
              <BoltIcon className="h-5 w-5" />
              Lanzar
            </GoldButton>
          );
        }
        if (tb.status === 'countdown' || tb.status === 'active' || tb.status === 'roulette') {
          const targetEnd =
            tb.status === 'countdown'
              ? tb.startAt
              : tb.status === 'active'
                ? tb.endAt
                : tb.rouletteEndsAt;
          const remainingSec =
            typeof targetEnd === 'number' ? Math.max(0, Math.ceil((targetEnd - serverNow) / 1000)) : null;
          return (
            <InlineAlert tone="warning" className="text-center">
              {tb.status === 'countdown' && 'Cuenta regresiva en curso'}
              {tb.status === 'active' && 'Batalla de toques en curso'}
              {tb.status === 'roulette' && 'Sorteando ganador con ruleta'}
              {remainingSec !== null ? ` · ${remainingSec}s` : '…'}
            </InlineAlert>
          );
        }
        if (tb.status === 'finished' && tbResult?.tied) {
          return (
            <div className="space-y-2.5">
              {tb.attempt < tb.maxAttempts && (
                <GoldButton
                  size="lg"
                  fullWidth
                  disabled={busy}
                  onClick={() => void onCommand({ type: 'tiebreak:repeat' })}
                >
                  <BoltIcon className="h-5 w-5" />
                  Repetir desempate
                </GoldButton>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <SecondaryButton
                  fullWidth
                  disabled={busy}
                  onClick={() => void onCommand({ type: 'tiebreak:roulette' })}
                >
                  <ShuffleIcon className="h-4 w-4" />
                  Sortear
                </SecondaryButton>
                <SecondaryButton
                  fullWidth
                  disabled={busy}
                  onClick={() => void onCommand({ type: 'tiebreak:shared' })}
                >
                  <UsersIcon className="h-4 w-4" />
                  Ganadores compartidos
                </SecondaryButton>
              </div>
            </div>
          );
        }
        if (tb.status === 'finished' || tb.status === 'resolved') {
          return (
            <div className="space-y-2">
              <InlineAlert tone="info" className="text-center text-xs sm:text-sm">
                Los puntajes están ocultos (<strong className="text-gold-bright">?</strong>) en los
                celulares hasta que pulses <strong className="text-ivory">Revelar ganador</strong>.
              </InlineAlert>
              <GoldButton
                size="lg"
                fullWidth
                disabled={busy}
                onClick={() => void onCommand({ type: 'final:reveal' })}
              >
                Revelar ganador
              </GoldButton>
            </div>
          );
        }
        return null;

      case 'FINAL.REVELADO':
        return (
          <GoldButton
            size="lg"
            fullWidth
            disabled={busy}
            onClick={() => void onCommand({ type: 'final:next_category' })}
          >
            Siguiente categoría
          </GoldButton>
        );

      case 'FIN':
        return (
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <a
                href={getExportUrl('json')}
                download
                className="btn-gold inline-flex min-h-[50px] items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-bold"
              >
                <DownloadIcon className="h-4 w-4" />
                Exportar JSON
              </a>
              <a
                href={getExportUrl('csv')}
                download
                className="inline-flex min-h-[50px] items-center justify-center gap-2 rounded-2xl border border-gold/40 bg-velvet/85 px-4 py-3 text-sm font-semibold text-ivory hover:border-gold/70"
              >
                <DownloadIcon className="h-4 w-4" />
                Exportar CSV
              </a>
            </div>
          </div>
        );
    }
  };

  return (
    <div className="space-y-5">
      {/* Phase overview & primary CTA */}
      <GalaCard highlight className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-gold-bright">
              Fase actual
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-gold-gradient leading-tight">
              {PHASE_LABELS[phase]}
            </h2>
            <p className="text-sm text-sand">{PHASE_DESCRIPTIONS[phase]}</p>
          </div>
          {currentCategory && (
            <div className="rounded-2xl border border-gold/30 bg-obsidian/65 px-3.5 py-2 text-right">
              <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-sand">
                Categoría activa
              </p>
              <p className="font-display text-sm font-bold text-ivory">
                <CategoryName name={currentCategory.name} />
              </p>
              <p className="text-[11px] text-gold-bright">
                Votan: {VOTER_GROUP_SHORT_LABELS[currentCategory.voters]}
              </p>
            </div>
          )}
        </div>

        {/* Key counters */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-2xl border border-gold/20 bg-obsidian/60 p-3">
            <p className="text-[11px] font-semibold text-sand">Activos</p>
            <p className="font-display text-2xl font-bold text-ivory tabular-nums">
              {activeParticipants.length}
            </p>
          </div>
          <div className="rounded-2xl border border-gold/20 bg-obsidian/60 p-3">
            <p className="text-[11px] font-semibold text-sand">Conectados</p>
            <p className="font-display text-2xl font-bold text-emerald-soft tabular-nums">
              {connectedCount}
            </p>
          </div>
          <div className="rounded-2xl border border-gold/20 bg-obsidian/60 p-3">
            <p className="text-[11px] font-semibold text-sand">Encuesta</p>
            <p className="font-display text-2xl font-bold text-gold-bright tabular-nums">
              {admin.surveyStats.completed}/{admin.surveyStats.totalActive}
            </p>
          </div>
          <div className="rounded-2xl border border-gold/20 bg-obsidian/60 p-3">
            <p className="text-[11px] font-semibold text-sand">Pendientes</p>
            <p className="font-display text-2xl font-bold text-ivory tabular-nums">
              {admin.pendingCategoryIds.length}
            </p>
          </div>
        </div>

        {phase === 'FINAL.CERRADA' && (
          <InlineAlert tone="info">
            Resultado cerrado:{' '}
            <strong className="text-gold-bright">
              {admin.closedOutcome === 'tie'
                ? 'Hay empate en el primer lugar'
                : admin.closedOutcome === 'empty'
                  ? 'No hubo votos registrados'
                  : 'Ganador único listo para revelar'}
            </strong>
            . (Sin conteos ni nombres antes de revelar.)
          </InlineAlert>
        )}

        <div className="pt-1">{renderPrimaryActions()}</div>

        {/* Jump to pending category */}
        {canJumpCategory && (
          <SecondaryButton
            fullWidth
            disabled={busy}
            onClick={() => setShowJumpModal(true)}
          >
            Ir a otra categoría pendiente ({jumpableCategories.length})
          </SecondaryButton>
        )}

        {/* Force tie in test mode */}
        {admin.testMode && phase === 'FINAL.CERRADA' && (
          <div className="rounded-2xl border border-gold/35 bg-obsidian/60 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm text-gold-bright font-semibold">
              <FlaskIcon className="h-4 w-4 shrink-0" />
              <span>Modo de prueba: forzar empate para ensayar desempate</span>
            </div>
            <SecondaryButton
              size="sm"
              disabled={busy}
              onClick={() => void onCommand({ type: 'test:force_tie' })}
            >
              Forzar empate
            </SecondaryButton>
          </div>
        )}
      </GalaCard>

      {/* Voting live stats (only while FINAL.VOTANDO — never leak during CERRADA) */}
      {phase === 'FINAL.VOTANDO' && admin.voting && (
        <GalaCard className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-lg font-bold text-gold-bright">
              Avance de la votación
            </h3>
            <span className="text-sm font-bold text-gold-bright tabular-nums">
              {admin.voting.votedCount} / {admin.voting.eligibleCount} votos
            </span>
          </div>

          <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full origin-left rounded-full bg-gold-deep transition-transform duration-300"
              style={{
                transform: `scaleX(${
                  admin.voting.eligibleCount > 0
                    ? Math.min(1, admin.voting.votedCount / admin.voting.eligibleCount)
                    : 0
                })`,
              }}
            />
          </div>

          {missingVoters.length === 0 ? (
            <InlineAlert tone="success">
              ¡Ya votaron todos los participantes elegibles!
            </InlineAlert>
          ) : (
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-[0.1em] text-sand">
                Faltan por votar ({missingVoters.length})
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {missingVoters.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center gap-2.5 rounded-2xl border border-white/10 bg-obsidian/55 px-3 py-2"
                  >
                    <Avatar src={p.thumb || p.photo} name={p.name} size="xs" />
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ivory">
                      {p.name}
                    </span>
                    <span
                      className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                        p.connected ? 'bg-emerald-soft' : 'bg-ruby-soft'
                      }`}
                      title={p.connected ? 'Conectado' : 'Desconectado'}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </GalaCard>
      )}

      {/* Survey progress (in ENCUESTA) */}
      {phase === 'ENCUESTA' && (
        <GalaCard className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-lg font-bold text-gold-bright">
              Avance de la encuesta
            </h3>
            <span className="text-sm font-bold text-gold-bright tabular-nums">
              {admin.surveyStats.completed} / {admin.surveyStats.totalActive} completados
            </span>
          </div>

          <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full origin-left rounded-full bg-gold-deep transition-transform duration-300"
              style={{
                transform: `scaleX(${
                  admin.surveyStats.totalActive > 0
                    ? Math.min(1, admin.surveyStats.completed / admin.surveyStats.totalActive)
                    : 0
                })`,
              }}
            />
          </div>

          {missingSurveyParticipants.length === 0 ? (
            <InlineAlert tone="success">
              Todos los participantes activos completaron la encuesta.
            </InlineAlert>
          ) : (
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-[0.1em] text-sand">
                Faltan por completar ({missingSurveyParticipants.length})
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto pr-0.5">
                {missingSurveyParticipants.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center gap-2.5 rounded-2xl border border-white/10 bg-obsidian/55 px-3 py-2"
                  >
                    <Avatar src={p.thumb || p.photo} name={p.name} size="xs" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ivory">{p.name}</p>
                      <p className="text-[11px] text-sand tabular-nums">
                        {p.surveySubmittedCount}/{admin.surveyStats.totalCategories}
                      </p>
                    </div>
                    <span
                      className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                        p.connected ? 'bg-emerald-soft' : 'bg-ruby-soft'
                      }`}
                      title={p.connected ? 'Conectado' : 'Desconectado'}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </GalaCard>
      )}

      {/* Tiebreak teams panel */}
      {phase === 'FINAL.DESEMPATE' && tb && (
        <GalaCard className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-lg font-bold text-gold-bright">
              Equipos en desempate
            </h3>
            <span className="rounded-full border border-gold/30 bg-obsidian/70 px-3 py-1 text-xs font-semibold text-sand">
              Intento {tb.attempt}/{tb.maxAttempts} · {TIEBREAK_STATUS_LABELS[tb.status]}
              {tb.resolvedBy ? ` · ${TIEBREAK_RESOLUTION_LABELS[tb.resolvedBy]}` : ''}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {tb.contenders.map((contender) => {
              const team = tb.teams.find((t) => t.finalistId === contender.id);
              const score = tbResult?.scores.find((s) => s.finalistId === contender.id);
              return (
                <div
                  key={contender.id}
                  className="rounded-2xl border border-gold/25 bg-obsidian/65 p-3.5 space-y-2.5"
                >
                  <div className="flex items-center gap-3">
                    <Avatar src={contender.thumb || contender.photo} name={contender.name} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-display text-base font-bold text-ivory">
                        {contender.name}
                      </p>
                      <p className="text-xs text-sand tabular-nums">
                        Conectados: <strong className="text-emerald-soft">{team?.connectedCount ?? 0}</strong> · Base:{' '}
                        <strong className="text-gold-bright">{team?.baseCount ?? 0}</strong>
                      </p>
                    </div>
                  </div>
                  {score && (
                    <div className="flex items-center justify-between rounded-xl border border-white/10 bg-velvet/70 px-3 py-2 text-xs">
                      <span className="text-sand tabular-nums">
                        {score.taps} toques / {score.base}
                      </span>
                      <span className="font-bold text-gold-bright tabular-nums">
                        {score.score.toFixed(2)} pts
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </GalaCard>
      )}

      {/* REVISION: finalists editor */}
      {phase === 'REVISION' && (
        <GalaCard className="space-y-4">
          <div>
            <h3 className="font-display text-lg font-bold text-gold-bright">
              Finalistas por categoría
            </h3>
            <p className="text-xs text-sand">
              Ajusta las listas antes de empezar la premiación. No se muestran puntos.
            </p>
          </div>

          <div className="space-y-2.5">
            {admin.categories
              .filter((c) => c.enabled)
              .map((cat) => (
                <div
                  key={cat.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-2xl border border-gold/22 bg-obsidian/60 p-3.5"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="font-display text-base font-bold text-ivory">
                      <CategoryName name={cat.name} />
                    </p>
                    <p className="text-xs text-sand">
                      {cat.finalists.length === 0
                        ? 'Sin finalistas (se saltará)'
                        : cat.finalists.map((f) => f.name).join(', ')}
                    </p>
                  </div>
                  <SecondaryButton
                    size="sm"
                    disabled={busy}
                    onClick={() => setEditingFinalistsCat(cat)}
                    className="shrink-0"
                  >
                    Editar ({cat.finalists.length})
                  </SecondaryButton>
                </div>
              ))}
          </div>
        </GalaCard>
      )}

      {/* Rollbacks — always confirmed */}
      {phase !== 'LOBBY' && (
        <GalaCard className="space-y-3">
          <div className="flex items-center gap-2 text-sand">
            <UndoIcon className="h-4 w-4 text-gold-bright" />
            <h3 className="font-display text-base font-bold text-ivory">
              Retrocesos seguros
            </h3>
          </div>
          <p className="text-xs text-sand/85">
            Cada retroceso pide confirmación y archiva las rondas anuladas sin borrar datos.
          </p>

          <div className="flex flex-wrap gap-2">
            {(phase === 'REVISION' || phase === 'FINAL.PRESENTACION') && (
              <SecondaryButton
                size="sm"
                disabled={busy}
                onClick={() =>
                  setConfirmCfg({
                    title: '¿Reabrir encuesta?',
                    description:
                      'Se volverá a abrir la encuesta. Los finalistas se recalcularán solo para categorías que aún no se han jugado.',
                    confirmLabel: 'Sí, reabrir encuesta',
                    command: { type: 'back:reopen_survey' },
                  })
                }
              >
                Reabrir encuesta
              </SecondaryButton>
            )}

            {phase === 'FINAL.VOTANDO' && (
              <DangerButton
                size="sm"
                disabled={busy}
                onClick={() =>
                  setConfirmCfg({
                    title: '¿Cancelar votación?',
                    description:
                      'Se volverá a la presentación y esta ronda quedará archivada sin ganador.',
                    confirmLabel: 'Sí, cancelar votación',
                    danger: true,
                    command: { type: 'back:cancel_voting' },
                  })
                }
              >
                Cancelar votación
              </DangerButton>
            )}

            {phase === 'FINAL.CERRADA' && (
              <SecondaryButton
                size="sm"
                disabled={busy}
                onClick={() =>
                  setConfirmCfg({
                    title: '¿Reabrir votación?',
                    description:
                      'Los votos ya registrados se conservan y quienes faltan podrán votar.',
                    confirmLabel: 'Sí, reabrir votación',
                    command: { type: 'back:reopen_voting' },
                  })
                }
              >
                Reabrir votación
              </SecondaryButton>
            )}

            {phase === 'FINAL.REVELADO' && (
              <DangerButton
                size="sm"
                disabled={busy}
                onClick={() =>
                  setConfirmCfg({
                    title: '¿Repetir categoría?',
                    description:
                      'Se archivarán los votos y el ganador actual, y comenzará una ronda nueva desde la presentación.',
                    confirmLabel: 'Sí, repetir categoría',
                    danger: true,
                    command: { type: 'back:repeat_category' },
                  })
                }
              >
                Repetir categoría
              </DangerButton>
            )}

            <SecondaryButton
              size="sm"
              disabled={busy}
              onClick={() =>
                setConfirmCfg({
                  title: '¿Volver al lobby?',
                  description:
                    'Todos regresarán al lobby. Las respuestas ya enviadas de la encuesta se conservan.',
                  confirmLabel: 'Sí, volver al lobby',
                  command: { type: 'back:lobby' },
                })
              }
            >
              Volver al lobby
            </SecondaryButton>
          </div>
        </GalaCard>
      )}

      {/* Confirmation modal for rollbacks & jumps */}
      <ConfirmModal
        open={confirmCfg !== null}
        title={confirmCfg?.title ?? ''}
        description={confirmCfg?.description ?? ''}
        confirmLabel={confirmCfg?.confirmLabel ?? 'Confirmar'}
        danger={confirmCfg?.danger}
        busy={busy}
        onClose={() => setConfirmCfg(null)}
        onConfirm={() => {
          if (!confirmCfg) return;
          const cmd = confirmCfg.command;
          setConfirmCfg(null);
          void onCommand(cmd);
        }}
      />

      {/* Jump category picker */}
      <Modal
        open={showJumpModal}
        title="Elegir categoría pendiente"
        onClose={() => setShowJumpModal(false)}
      >
        <div className="space-y-2.5">
          <p className="text-sm text-sand">
            La categoría actual quedará como pendiente si aún no se ha revelado.
          </p>
          {jumpableCategories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => {
                setShowJumpModal(false);
                setConfirmCfg({
                  title: `¿Ir a "${cat.name}"?`,
                  description: 'Cambiarás a esta categoría para presentarla ahora.',
                  confirmLabel: 'Ir a esta categoría',
                  command: { type: 'final:go_category', categoryId: cat.id },
                });
              }}
              className="flex min-h-[54px] w-full items-center justify-between gap-3 rounded-2xl border border-gold/25 bg-obsidian/70 px-4 py-2.5 text-left hover:border-gold/60"
            >
              <span className="font-display text-sm font-bold text-ivory">
                <CategoryName name={cat.name} />
              </span>
              <span className="shrink-0 text-xs font-semibold text-gold-bright">
                {VOTER_GROUP_SHORT_LABELS[cat.voters]}
              </span>
            </button>
          ))}
        </div>
      </Modal>

      {/* Finalists editor modal (REVISION) */}
      {editingFinalistsCat && (
        <FinalistsEditorModal
          category={editingFinalistsCat}
          activeParticipants={activeParticipants}
          busy={busy}
          onClose={() => setEditingFinalistsCat(null)}
          onSave={async (ids) => {
            const ok = await onCommand({
              type: 'finalists:set',
              categoryId: editingFinalistsCat.id,
              participantIds: ids,
            });
            if (ok) setEditingFinalistsCat(null);
          }}
        />
      )}
    </div>
  );
}

function FinalistsEditorModal({
  category,
  activeParticipants,
  busy,
  onClose,
  onSave,
}: {
  category: AdminCategory;
  activeParticipants: AdminParticipant[];
  busy: boolean;
  onClose: () => void;
  onSave: (participantIds: string[]) => Promise<void>;
}) {
  const [ids, setIds] = useState<string[]>(() => category.finalists.map((f) => f.id));
  const [addSearch, setAddSearch] = useState('');

  const pMap = useMemo(
    () => new Map(activeParticipants.map((p) => [p.id, p])),
    [activeParticipants],
  );

  const availableToAdd = useMemo(() => {
    const selected = new Set(ids);
    const q = addSearch.trim().toLowerCase();
    return activeParticipants
      .filter((p) => !selected.has(p.id))
      .filter((p) => !q || p.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [activeParticipants, ids, addSearch]);

  const move = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= ids.length) return;
    const next = [...ids];
    [next[idx], next[target]] = [next[target], next[idx]];
    setIds(next);
  };

  const remove = (idx: number) => {
    setIds((prev) => prev.filter((_, i) => i !== idx));
  };

  const maxFinalists = category.finalistsCount;

  const add = (id: string) => {
    if (ids.length >= maxFinalists || ids.includes(id)) return;
    setIds((prev) => [...prev, id]);
  };

  return (
    <Modal open title={`Finalistas: ${category.name}`} onClose={onClose} maxWidth="max-w-lg">
      <div className="space-y-4">
        <p className="text-xs text-sand">
          Máximo {maxFinalists} finalistas (según la categoría). Orden y selección manual sin
          mostrar puntajes.
        </p>

        <div className="space-y-2">
          {ids.length === 0 ? (
            <p className="rounded-2xl border border-white/10 bg-obsidian/55 p-4 text-center text-sm text-sand">
              Sin finalistas seleccionados.
            </p>
          ) : (
            ids.map((id, idx) => {
              const p = pMap.get(id) ?? category.finalists.find((f) => f.id === id);
              if (!p) return null;
              return (
                <div
                  key={id}
                  className="flex items-center gap-2 rounded-2xl border border-gold/25 bg-obsidian/70 px-3 py-2"
                >
                  <span className="w-6 text-center text-xs font-bold text-gold-bright tabular-nums">
                    {idx + 1}.
                  </span>
                  <Avatar src={p.thumb || p.photo} name={p.name} size="xs" />
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ivory">
                    {p.name}
                  </span>
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => move(idx, -1)}
                    aria-label="Subir"
                    className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/12 text-sand hover:border-gold/50 disabled:opacity-30"
                  >
                    <ArrowUpIcon className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === ids.length - 1}
                    onClick={() => move(idx, 1)}
                    aria-label="Bajar"
                    className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/12 text-sand hover:border-gold/50 disabled:opacity-30"
                  >
                    <ArrowDownIcon className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(idx)}
                    aria-label={`Quitar a ${p.name}`}
                    className="flex h-10 w-10 items-center justify-center rounded-xl border border-ruby-soft/35 text-ruby-soft hover:bg-wine/50"
                  >
                    <TrashIcon className="h-4 w-4" />
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="space-y-2 border-t border-gold/20 pt-3">
          <p className="text-xs font-bold uppercase tracking-[0.1em] text-sand">
            Agregar participante activo ({ids.length}/{maxFinalists})
          </p>
          <input
            type="search"
            value={addSearch}
            onChange={(e) => setAddSearch(e.target.value)}
            placeholder="Buscar para agregar…"
            className="min-h-[44px] w-full rounded-xl border border-gold/25 bg-obsidian/80 px-3 text-sm text-ivory placeholder:text-sand/45 focus:border-gold-bright focus:outline-none"
          />
          <div className="max-h-40 overflow-y-auto space-y-1.5 pr-0.5">
            {availableToAdd.map((p) => (
              <button
                key={p.id}
                type="button"
                disabled={ids.length >= maxFinalists}
                onClick={() => add(p.id)}
                className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl border border-white/10 bg-obsidian/55 px-3 py-1.5 text-left hover:border-gold/45 disabled:opacity-40"
              >
                <Avatar src={p.thumb || p.photo} name={p.name} size="xs" />
                <span className="min-w-0 flex-1 truncate text-sm text-ivory">{p.name}</span>
                <PlusIcon className="h-4 w-4 text-gold-bright shrink-0" />
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <SecondaryButton onClick={onClose} disabled={busy} fullWidth>
            Cancelar
          </SecondaryButton>
          <GoldButton onClick={() => void onSave(ids)} disabled={busy} fullWidth>
            {busy ? 'Guardando…' : 'Guardar lista'}
          </GoldButton>
        </div>
      </div>
    </Modal>
  );
}

// Re-export AdminCommand type check helper so imports stay tight
export type _AdminCommandType = AdminCommand['type'];
