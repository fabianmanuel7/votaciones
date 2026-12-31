import { useMemo, useState, type FormEvent } from 'react';
import type { Phase } from '../../../../shared/constants';
import type { AdminParticipant, AdminSnapshot } from '../../../../shared/types';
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
  CheckIcon,
  EditIcon,
  FlaskIcon,
  RefreshIcon,
  SearchIcon,
  TrashIcon,
  UserPlusIcon,
} from '../ui/Icons';
import { AdminAddPerson } from './AdminAddPerson';
import type { AdminCommandDraft } from './AdminControlSection';

interface AdminParticipantsSectionProps {
  phase: Phase;
  admin: AdminSnapshot;
  busy: boolean;
  onCommand: (cmd: AdminCommandDraft) => Promise<boolean>;
}

type FilterMode = 'all' | 'active' | 'inactive' | 'missing_survey';

export function AdminParticipantsSection({
  phase,
  admin,
  busy,
  onCommand,
}: AdminParticipantsSectionProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [botCount, setBotCount] = useState('5');

  const [renaming, setRenaming] = useState<AdminParticipant | null>(null);
  const [renameVal, setRenameVal] = useState('');
  const [editingAge, setEditingAge] = useState<AdminParticipant | null>(null);
  const [ageVal, setAgeVal] = useState('');
  const [removing, setRemoving] = useState<AdminParticipant | null>(null);
  const [confirmDeleteBots, setConfirmDeleteBots] = useState(false);
  const [adding, setAdding] = useState(false);

  const activeBotsCount = useMemo(
    () => admin.participants.filter((p) => p.isBot && p.active).length,
    [admin.participants],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return admin.participants
      .filter((p) => {
        if (filter === 'active') return p.active;
        if (filter === 'inactive') return !p.active;
        if (filter === 'missing_survey') return p.active && !p.noPhone && !p.surveyComplete;
        return true;
      })
      .filter((p) => !q || p.name.toLowerCase().includes(q))
      .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'es'));
  }, [admin.participants, search, filter]);

  const handleRenameSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!renaming) return;
    const clean = renameVal.trim();
    if (clean.length < 2) return;
    const ok = await onCommand({
      type: 'participant:rename',
      participantId: renaming.id,
      name: clean,
    });
    if (ok) setRenaming(null);
  };

  const handleAgeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingAge) return;
    const num = Number.parseInt(ageVal.trim(), 10);
    if (!Number.isInteger(num) || num < 5 || num > 120) return;
    const ok = await onCommand({
      type: 'participant:update_age',
      participantId: editingAge.id,
      age: num,
    });
    if (ok) setEditingAge(null);
  };

  const handleCreateBots = async (e: FormEvent) => {
    e.preventDefault();
    const count = Math.max(1, Math.min(20, Number.parseInt(botCount, 10) || 1));
    await onCommand({ type: 'test:create_bots', count });
  };

  return (
    <div className="space-y-5">
      {/* Pending recovery requests */}
      {admin.pendingRecovery.length > 0 && (
        <GalaCard highlight className="space-y-3">
          <h3 className="font-display text-lg font-bold text-gold-bright">
            Solicitudes de recuperación ({admin.pendingRecovery.length})
          </h3>
          <div className="space-y-2.5">
            {admin.pendingRecovery.map((req) => (
              <div
                key={req.participantId}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-gold/40 bg-obsidian/70 p-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar src={req.photo} name={req.name} size="sm" ring />
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-ivory">{req.name}</p>
                    <p className="text-xs text-sand">Pidió recuperar su sesión</p>
                  </div>
                </div>
                <div className="flex gap-2 shrink-0">
                  <SecondaryButton
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      void onCommand({
                        type: 'recovery:dismiss',
                        participantId: req.participantId,
                      })
                    }
                  >
                    Rechazar
                  </SecondaryButton>
                  <GoldButton
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      void onCommand({
                        type: 'recovery:approve',
                        participantId: req.participantId,
                      })
                    }
                  >
                    <CheckIcon className="h-4 w-4" />
                    Aprobar
                  </GoldButton>
                </div>
              </div>
            ))}
          </div>
        </GalaCard>
      )}

      {/* Test mode bots controls */}
      {admin.testMode && (
        <GalaCard className="space-y-3">
          <div className="flex items-center gap-2 text-gold-bright">
            <FlaskIcon className="h-4 w-4" />
            <h3 className="font-display text-base font-bold">Bots de prueba</h3>
          </div>
          <form onSubmit={(e) => void handleCreateBots(e)} className="flex flex-wrap items-end gap-2.5">
            <div className="w-24">
              <label htmlFor="bot-count" className="mb-1 block text-xs font-semibold text-sand">
                Cantidad (1–20)
              </label>
              <input
                id="bot-count"
                type="number"
                min={1}
                max={20}
                value={botCount}
                onChange={(e) => setBotCount(e.target.value)}
                className="min-h-[48px] w-full rounded-xl border border-gold/30 bg-obsidian/80 px-3 text-center text-sm font-bold text-ivory tabular-nums"
              />
            </div>
            <GoldButton type="submit" size="sm" disabled={busy}>
              Crear bots
            </GoldButton>
            <DangerButton
              size="sm"
              disabled={busy || phase !== 'LOBBY' || activeBotsCount === 0}
              onClick={() => setConfirmDeleteBots(true)}
            >
              Borrar bots ({activeBotsCount})
            </DangerButton>
          </form>
          {phase !== 'LOBBY' && activeBotsCount > 0 && (
            <p className="text-xs text-sand/80">
              Para borrar los bots vuelve primero al lobby.
            </p>
          )}
        </GalaCard>
      )}

      {/* Participant list */}
      <GalaCard className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-lg font-bold text-gold-bright">
            Participantes ({admin.participants.length})
          </h3>
          <span className="text-xs text-sand tabular-nums">
            {admin.participants.filter((p) => p.active).length} activos
          </span>
        </div>

        <GoldButton fullWidth onClick={() => setAdding(true)}>
          <UserPlusIcon className="h-5 w-5" />
          Agregar persona sin celular
        </GoldButton>

        <div className="space-y-2.5">
          <div className="relative">
            <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-sand/65" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar participante…"
              className="min-h-[48px] w-full rounded-2xl border border-gold/30 bg-obsidian/80 pl-10 pr-4 text-sm text-ivory placeholder:text-sand/45 focus:border-gold-bright focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', 'Todos'],
                ['active', 'Activos'],
                ['inactive', 'Inactivos'],
                ['missing_survey', 'Falta encuesta'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`min-h-[38px] rounded-full border px-3 text-xs font-semibold transition-colors ${
                  filter === key
                    ? 'border-gold-bright bg-gold/20 text-gold-bright'
                    : 'border-white/15 bg-obsidian/55 text-sand hover:border-gold/40'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <InlineAlert tone="info">No hay participantes en esta vista.</InlineAlert>
        ) : (
          <div className="space-y-2.5">
            {filtered.map((p) => (
              <div
                key={p.id}
                className={`rounded-2xl border p-3 space-y-2.5 ${
                  p.active
                    ? 'border-gold/20 bg-obsidian/65'
                    : 'border-white/10 bg-obsidian/35 opacity-75'
                }`}
              >
                <div className="flex items-start gap-3">
                  <Avatar src={p.thumb || p.photo} name={p.name} size="sm" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate font-semibold text-ivory">{p.name}</span>
                      {p.isBot && (
                        <span className="rounded-full bg-gold/18 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-gold-bright">
                          BOT
                        </span>
                      )}
                      {p.noPhone && (
                        <span className="rounded-full bg-gold/18 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-gold-bright">
                          Sin celular
                        </span>
                      )}
                      {!p.active && (
                        <span className="rounded-full bg-wine/70 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] text-ivory">
                          Inactivo
                        </span>
                      )}
                      {p.recoveryPending && (
                        <span className="rounded-full bg-gold/25 px-2 py-0.5 text-[10px] font-bold uppercase text-gold-bright">
                          Pide recuperar
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-sand tabular-nums">
                      {!p.noPhone && (
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className={`h-2 w-2 rounded-full ${
                              p.connected ? 'bg-emerald-soft' : 'bg-ruby-soft'
                            }`}
                          />
                          {p.connected ? 'Conectado' : 'Desconectado'}
                        </span>
                      )}
                      <span>Edad: {p.age}</span>
                      {p.noPhone ? (
                        <span>No vota ni responde la encuesta</span>
                      ) : (
                        <span>
                          Encuesta: {p.surveySubmittedCount}/{admin.surveyStats.totalCategories}
                        </span>
                      )}
                      {phase === 'FINAL.VOTANDO' && !p.noPhone && p.canVoteCurrent !== null && (
                        <span
                          className={
                            !p.canVoteCurrent
                              ? 'text-sand/70'
                              : p.hasVotedCurrent
                                ? 'text-emerald-soft font-semibold'
                                : 'text-gold-bright font-semibold'
                          }
                        >
                          {!p.canVoteCurrent
                            ? 'No vota esta ronda'
                            : p.hasVotedCurrent
                              ? 'Ya votó'
                              : 'Falta votar'}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <SecondaryButton
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      setRenameVal(p.name);
                      setRenaming(p);
                    }}
                  >
                    <EditIcon className="h-3.5 w-3.5" />
                    Renombrar
                  </SecondaryButton>
                  <SecondaryButton
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      setAgeVal(String(p.age));
                      setEditingAge(p);
                    }}
                  >
                    Edad
                  </SecondaryButton>
                  {p.active ? (
                    <DangerButton
                      size="sm"
                      disabled={busy}
                      onClick={() => setRemoving(p)}
                    >
                      <TrashIcon className="h-3.5 w-3.5" />
                      Quitar
                    </DangerButton>
                  ) : (
                    <GoldButton
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        void onCommand({ type: 'participant:restore', participantId: p.id })
                      }
                    >
                      <RefreshIcon className="h-3.5 w-3.5" />
                      Recuperar
                    </GoldButton>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </GalaCard>

      <AdminAddPerson open={adding} phase={phase} onClose={() => setAdding(false)} />

      {/* Rename modal */}
      <Modal
        open={renaming !== null}
        title="Renombrar participante"
        onClose={() => setRenaming(null)}
      >
        <form onSubmit={(e) => void handleRenameSubmit(e)} className="space-y-4">
          <div>
            <label htmlFor="rename-input" className="mb-1.5 block text-sm font-semibold text-ivory">
              Nuevo nombre
            </label>
            <input
              id="rename-input"
              type="text"
              maxLength={40}
              autoFocus
              value={renameVal}
              onChange={(e) => setRenameVal(e.target.value)}
              className="min-h-[48px] w-full rounded-xl border border-gold/35 bg-obsidian/80 px-3.5 text-base text-ivory"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <SecondaryButton onClick={() => setRenaming(null)} fullWidth>
              Cancelar
            </SecondaryButton>
            <GoldButton type="submit" disabled={busy || renameVal.trim().length < 2} fullWidth>
              Guardar
            </GoldButton>
          </div>
        </form>
      </Modal>

      {/* Update age modal */}
      <Modal
        open={editingAge !== null}
        title={`Corregir edad: ${editingAge?.name ?? ''}`}
        onClose={() => setEditingAge(null)}
      >
        <form onSubmit={(e) => void handleAgeSubmit(e)} className="space-y-4">
          <div>
            <label htmlFor="age-input" className="mb-1.5 block text-sm font-semibold text-ivory">
              Edad exacta (5–120)
            </label>
            <input
              id="age-input"
              type="number"
              min={5}
              max={120}
              autoFocus
              value={ageVal}
              onChange={(e) => setAgeVal(e.target.value)}
              className="min-h-[48px] w-full rounded-xl border border-gold/35 bg-obsidian/80 px-3.5 text-center text-xl font-bold text-ivory tabular-nums"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <SecondaryButton onClick={() => setEditingAge(null)} fullWidth>
              Cancelar
            </SecondaryButton>
            <GoldButton type="submit" disabled={busy} fullWidth>
              Guardar
            </GoldButton>
          </div>
        </form>
      </Modal>

      {/* Confirm remove */}
      <ConfirmModal
        open={removing !== null}
        title={`¿Quitar a ${removing?.name ?? ''}?`}
        description="Se desactivará su participación y se cerrará su sesión. Podrás recuperarlo más adelante si hace falta."
        confirmLabel="Sí, quitar"
        danger
        busy={busy}
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          if (!removing) return;
          const id = removing.id;
          setRemoving(null);
          void onCommand({ type: 'participant:remove', participantId: id });
        }}
      />

      {/* Confirm delete bots */}
      <ConfirmModal
        open={confirmDeleteBots}
        title="¿Borrar todos los bots?"
        description="Se eliminarán los participantes de prueba creados en modo ensayo."
        confirmLabel="Sí, borrar bots"
        danger
        busy={busy}
        onClose={() => setConfirmDeleteBots(false)}
        onConfirm={() => {
          setConfirmDeleteBots(false);
          void onCommand({ type: 'test:delete_bots' });
        }}
      />
    </div>
  );
}
