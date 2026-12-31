import { useMemo, useState, type ReactNode } from 'react';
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
import { AdminPhonePreview } from './AdminPhonePreview';
import { AdminQueue } from './AdminQueue';
import { AdminRunSheet } from './AdminRunSheet';
import { upcomingCategories } from './queue';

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
  | { type: 'category:place'; categoryId: string; beforeCategoryId: string | null }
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
  dangerZone?: ReactNode;
  /** En celular solo cabe una columna a la vez; sin valor se ven las tres. */
  view?: 'now' | 'queue' | 'night';
}

export function AdminControlSection({
  snapshot,
  admin,
  tiebreakProgress,
  clockOffsetMs,
  busy,
  onCommand,
  dangerZone,
  view,
}: AdminControlSectionProps) {
  const { phase, categoryId } = snapshot;
  const [confirmCfg, setConfirmCfg] = useState<ConfirmConfig | null>(null);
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

  const missingSurveyParticipants = useMemo(
    () => activeParticipants.filter((p) => !p.noPhone && !p.surveyComplete),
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

  const totalFinalists = currentCategory?.finalists.length ?? 0;
  const revealedFinalists = snapshot.current?.finalists.length ?? 0;
  const upcoming = upcomingCategories(admin.categories, categoryId);
  const nextCategory = upcoming.find((c) => c.status !== 'no_finalists');
  const categoryNumber =
    admin.categories.filter((c) => c.status === 'completed' && c.id !== categoryId).length + 1;
  const totalCategories = admin.categories.filter((c) => c.enabled).length;

  /** Qué pasa al pulsar el botón grande, dicho antes de pulsarlo. */
  const explain = (): string => {
    switch (phase as Phase) {
      case 'LOBBY':
        return 'Se abre la encuesta en todos los celulares. Las categorías dejan de poder editarse.';
      case 'ENCUESTA':
        return 'Nadie más podrá responder. De quien no terminó cuenta solo lo que envió.';
      case 'REVISION':
        return 'Empieza la premiación con la primera categoría de la lista.';
      case 'FINAL.PRESENTACION':
        if (revealedFinalists < totalFinalists) {
          return `Aparece en todos los celulares. Van ${revealedFinalists} de ${totalFinalists}.`;
        }
        return totalFinalists === 1
          ? 'Hay un solo finalista: gana sin votación y suena su cántico aquí.'
          : 'Ya se ven todos. Los celulares mostrarán la boleta para votar.';
      case 'FINAL.VOTANDO':
        return 'Nadie más podrá votar. El ganador todavía no se muestra.';
      case 'FINAL.CERRADA':
        if (admin.closedOutcome === 'tie') return 'Hay empate: los empatados se enfrentan a toques.';
        if (admin.closedOutcome === 'empty') return 'Nadie votó: se salta esta categoría.';
        return 'Todos ven al ganador y su cántico suena en este equipo.';
      case 'FINAL.DESEMPATE':
        return tb?.status === 'ready' ? 'Cuenta regresiva de 3 segundos y 10 de toques.' : '';
      case 'FINAL.REVELADO':
        return nextCategory ? `Sigue: ${nextCategory.name}.` : 'Era la última: se muestra la galería.';
      case 'FIN':
        return 'La noche terminó. Descarga los resultados si quieres guardarlos.';
    }
  };

  const undo = (label: string, config: Omit<ConfirmConfig, 'confirmLabel'>) => (
    <button
      type="button"
      disabled={busy}
      onClick={() => setConfirmCfg({ ...config, confirmLabel: `Sí, ${label.toLowerCase()}` })}
      className="inline-flex min-h-[30px] items-center gap-1.5 border border-white/20 px-2.5 text-xs font-bold text-sand hover:text-ivory disabled:opacity-40"
    >
      <UndoIcon className="h-3.5 w-3.5" />
      {label}
    </button>
  );

  const person = (p: AdminParticipant, detail?: string) => (
    <li key={p.id} className="flex items-center gap-1.5 rounded-full bg-[#181818] py-0.5 pl-0.5 pr-2.5">
      <Avatar src={p.thumb || p.photo} name={p.name} size="xs" className="!h-6 !w-6 !text-[9px]" />
      <span className="text-[13px] font-bold">{p.name}</span>
      {detail && <span className="text-xs tabular-nums text-sand">{detail}</span>}
      {!p.connected && <span className="text-xs font-extrabold text-ruby-soft">sin señal</span>}
    </li>
  );

  const progress = (done: number, total: number, label: string) => (
    <div className="space-y-1">
      <p className="text-center text-sm font-extrabold tabular-nums">
        {done} / {total} {label}
        {done < total && <span className="text-sand">. Faltan {total - done}:</span>}
      </p>
      <div className="h-1.5 w-full overflow-hidden bg-white/15">
        <div
          className="h-full origin-left bg-gold transition-transform duration-300"
          style={{ transform: `scaleX(${total > 0 ? Math.min(1, done / total) : 0})` }}
        />
      </div>
    </div>
  );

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
        if (revealedFinalists < totalFinalists) {
          return (
            <GoldButton
              size="lg"
              fullWidth
              disabled={busy}
              onClick={() => void onCommand({ type: 'final:reveal_next_finalist' })}
            >
              <SparklesIcon className="h-5 w-5" />
              Revelar finalista {revealedFinalists + 1} de {totalFinalists}
            </GoldButton>
          );
        }
        return (
          <GoldButton
            size="lg"
            fullWidth
            disabled={busy}
            onClick={() => void onCommand({ type: 'final:open_voting' })}
          >
            <PlayIcon className="h-5 w-5" />
            {totalFinalists === 1 ? 'Declarar ganador directo' : 'Abrir votación'}
          </GoldButton>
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

  const column = (name: 'now' | 'queue' | 'night') => (view && view !== name ? 'max-lg:hidden' : '');

  return (
    <div className="flex min-h-0 flex-1 flex-col lg:grid lg:grid-cols-[minmax(230px,300px)_minmax(0,1fr)_minmax(260px,340px)]">
      <aside className={`order-3 min-h-0 space-y-4 border-white/15 bg-[#0b0b0b] p-4 max-lg:flex-1 max-lg:overflow-y-auto lg:order-1 lg:overflow-y-auto lg:border-r ${column('night')}`}>
        <AdminRunSheet phase={phase} admin={admin} />
        {dangerZone}
      </aside>

      <section aria-label="Ahora" className={`order-1 flex min-h-0 flex-col max-lg:flex-1 lg:order-2 ${column('now')}`}>
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-4 py-2">
          <div className="text-center">
            <h2 className="font-display text-2xl leading-tight">{PHASE_LABELS[phase]}</h2>
            <p className="text-sm text-sand">
              {currentCategory && phase !== 'FIN' ? (
                <>
                  <CategoryName name={currentCategory.name} animated={false} />. Premio {categoryNumber} de {totalCategories}
                </>
              ) : (
                PHASE_DESCRIPTIONS[phase]
              )}
            </p>
          </div>

          <p className="text-center text-xs font-bold text-sand">Lo que ven los celulares</p>
          <AdminPhonePreview
            snapshot={snapshot}
            compact={phase === 'ENCUESTA' || phase === 'FINAL.VOTANDO'}
          />

          {phase === 'FINAL.VOTANDO' && admin.voting && (
            <div className="space-y-2">
              {progress(admin.voting.votedCount, admin.voting.eligibleCount, 'votos')}
              {missingVoters.length === 0 ? (
                <p className="text-center text-sm font-bold text-emerald-soft">¡Ya votaron todos!</p>
              ) : (
                <ul className="flex flex-wrap justify-center gap-1">
                  {missingVoters.map((p) => person(p))}
                </ul>
              )}
            </div>
          )}

          {phase === 'ENCUESTA' && (
            <div className="space-y-2">
              {progress(admin.surveyStats.completed, admin.surveyStats.totalActive, 'completados')}
              {missingSurveyParticipants.length === 0 ? (
                <p className="text-center text-sm font-bold text-emerald-soft">
                  Todos terminaron la encuesta.
                </p>
              ) : (
                <ul className="flex flex-wrap justify-center gap-1">
                  {missingSurveyParticipants.map((p) =>
                    person(p, `${p.surveySubmittedCount}/${admin.surveyStats.totalCategories}`),
                  )}
                </ul>
              )}
            </div>
          )}

      {/* Tiebreak teams panel */}
      {phase === 'FINAL.DESEMPATE' && tb && (
        <GalaCard className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-lg font-bold text-gold-bright">
              Equipos en desempate
            </h3>
            <span className="rounded-full border border-gold/30 bg-obsidian/70 px-3 py-1 text-xs font-semibold text-sand">
              Intento {tb.attempt}/{tb.maxAttempts} · {TIEBREAK_STATUS_LABELS[tb.status]}
              {tb.resolvedBy ? ` · ${TIEBREAK_RESOLUTION_LABELS[tb.resolvedBy]}` : ''}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2">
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


          {admin.testMode && phase === 'FINAL.CERRADA' && (
            <div className="flex flex-wrap items-center justify-center gap-3 border border-gold/35 p-3">
              <span className="flex items-center gap-2 text-sm font-semibold text-gold-bright">
                <FlaskIcon className="h-4 w-4 shrink-0" />
                Para ensayar el desempate
              </span>
              <SecondaryButton
                size="sm"
                disabled={busy}
                onClick={() => void onCommand({ type: 'test:force_tie' })}
              >
                Forzar empate
              </SecondaryButton>
            </div>
          )}
        </div>

        <footer className="shrink-0 space-y-1.5 border-t border-white/15 bg-black px-4 py-2">
          {renderPrimaryActions()}
          <p className="text-center text-sm text-sand">{explain()}</p>
          {phase !== 'LOBBY' && (
            <div className="flex flex-wrap justify-center gap-2">
              {(phase === 'REVISION' || phase === 'FINAL.PRESENTACION') &&
                undo('Reabrir encuesta', {
                  title: '¿Reabrir encuesta?',
                  description:
                    'Se volverá a abrir la encuesta. Los finalistas se recalcularán solo para categorías que aún no se han jugado.',
                  command: { type: 'back:reopen_survey' },
                })}
              {phase === 'FINAL.VOTANDO' &&
                undo('Cancelar votación', {
                  title: '¿Cancelar votación?',
                  description: 'Se volverá a la presentación y esta ronda quedará archivada sin ganador.',
                  danger: true,
                  command: { type: 'back:cancel_voting' },
                })}
              {phase === 'FINAL.CERRADA' &&
                undo('Reabrir votación', {
                  title: '¿Reabrir votación?',
                  description: 'Los votos ya registrados se conservan y quienes faltan podrán votar.',
                  command: { type: 'back:reopen_voting' },
                })}
              {phase === 'FINAL.REVELADO' &&
                undo('Repetir categoría', {
                  title: '¿Repetir categoría?',
                  description:
                    'Se archivarán los votos y el ganador actual, y comenzará una ronda nueva desde la presentación.',
                  danger: true,
                  command: { type: 'back:repeat_category' },
                })}
              {undo('Volver al lobby', {
                title: '¿Volver al lobby?',
                description:
                  'Todos regresarán al lobby. Las respuestas ya enviadas de la encuesta se conservan.',
                command: { type: 'back:lobby' },
              })}
            </div>
          )}
        </footer>
      </section>

      <aside className={`order-2 min-h-0 border-white/15 p-4 max-lg:flex-1 max-lg:overflow-y-auto lg:order-3 lg:overflow-y-auto lg:border-l ${column('queue')}`}>
        <AdminQueue
          phase={phase}
          categories={admin.categories}
          currentId={phase === 'FIN' ? null : categoryId}
          busy={busy}
          onPlace={(id, beforeCategoryId) =>
            void onCommand({ type: 'category:place', categoryId: id, beforeCategoryId })
          }
          onEditFinalists={setEditingFinalistsCat}
          onPresent={(cat) =>
            setConfirmCfg({
              title: `¿Ir a "${cat.name}"?`,
              description:
                'Cambiarás a esta categoría para presentarla ahora. La actual queda pendiente si no se ha revelado.',
              confirmLabel: 'Ir a esta categoría',
              command: { type: 'final:go_category', categoryId: cat.id },
            })
          }
        />
      </aside>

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
