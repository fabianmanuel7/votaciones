import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import type { Ack, PublicCurrent, PublicParticipant } from '../../../../shared/types';
import {
  Avatar,
  ConfirmModal,
  GalaCard,
  InlineAlert,
} from '../ui/GalaUI';
import { CheckIcon, ClockIcon, TrophyIcon } from '../ui/Icons';

interface FinalVotingScreenProps {
  current?: PublicCurrent;
  round: number;
  onCastVote: (
    categoryId: string,
    round: number,
    choiceId: string,
  ) => Promise<Ack<{ version: number; already?: boolean }>>;
}

export function FinalVotingScreen({ current, round, onCastVote }: FinalVotingScreenProps) {
  const [selected, setSelected] = useState<PublicParticipant | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmedLocally, setConfirmedLocally] = useState(false);
  const [confirmedChoiceId, setConfirmedChoiceId] = useState<string | null>(null);

  useEffect(() => {
    setSelected(null);
    setError(null);
    setConfirmedLocally(false);
    setConfirmedChoiceId(null);
  }, [current?.id, round]);

  if (!current) {
    return (
      <div className="mx-auto w-full max-w-md">
        <GalaCard highlight className="py-8 text-center">
          <p className="text-sand">Cargando la votación…</p>
        </GalaCard>
      </div>
    );
  }

  // Not eligible to vote — never mention ages or groups
  if (!current.canVote) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="mx-auto w-full max-w-md py-4"
      >
        <GalaCard highlight className="py-10 px-6 text-center space-y-4">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-gold/45 bg-gold/12 text-gold-bright">
            <ClockIcon className="h-8 w-8" />
          </div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-gold-bright">
            {current.name}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-gold-gradient leading-tight">
            Esta vez te toca esperar
          </h1>
          <p className="mx-auto max-w-xs text-[15px] leading-relaxed text-sand">
            En unos instantes se cerrará la votación y podrás ver el resultado junto a todos.
          </p>
        </GalaCard>
      </motion.div>
    );
  }

  // Vote already registered — keep finalists visible and highlight the chosen one
  if (current.hasVoted || confirmedLocally) {
    const myChoiceId = confirmedChoiceId ?? current.myChoiceId ?? null;
    const myChoice = myChoiceId
      ? current.finalists.find((f) => f.id === myChoiceId) ?? null
      : null;

    return (
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="mx-auto w-full max-w-lg space-y-4 pb-6"
      >
        <GalaCard highlight className="py-5 px-5 text-center space-y-3">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-emerald-soft/55 bg-emerald-soft/18 text-emerald-soft shadow-[0_0_28px_rgba(106,211,160,0.28)]">
            <CheckIcon className="h-8 w-8" />
          </div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-gold-bright">
            {current.name}
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-gold-gradient">
            Voto registrado
          </h1>
          <p className="mx-auto max-w-sm text-sm sm:text-[15px] leading-relaxed text-sand">
            {myChoice ? (
              <>
                Elegiste a <strong className="text-gold-bright">{myChoice.name}</strong>. Estamos en
                espera mientras los demás terminan de votar.
              </>
            ) : (
              'Tu voto está sellado en secreto. Estamos en espera mientras los demás terminan de votar.'
            )}
          </p>
        </GalaCard>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 px-1">
            <h2 className="font-display text-sm font-bold uppercase tracking-[0.1em] text-gold-bright">
              Participantes de esta categoría
            </h2>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sand">
              <ClockIcon className="h-3.5 w-3.5 text-gold-bright animate-pulse" />
              En espera
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {current.finalists.map((finalist) => {
              const isMyPick = myChoiceId === finalist.id;
              return (
                <div
                  key={finalist.id}
                  aria-current={isMyPick ? 'true' : undefined}
                  className={`relative flex min-h-[88px] w-full items-center gap-3.5 rounded-3xl border p-3.5 transition-all ${
                    isMyPick
                      ? 'border-gold-bright bg-gradient-to-br from-gold/22 via-velvet/90 to-obsidian/90 shadow-[0_0_28px_-8px_rgba(232,195,106,0.55)] ring-1 ring-gold-bright/40'
                      : 'surface-card border-white/10 opacity-60'
                  }`}
                >
                  {isMyPick && (
                    <span className="absolute -top-2.5 right-3 inline-flex items-center gap-1 rounded-full bg-gold-bright px-2.5 py-0.5 text-[10px] font-black uppercase tracking-[0.08em] text-obsidian shadow-md">
                      <CheckIcon className="h-3 w-3" />
                      Tu voto
                    </span>
                  )}
                  <Avatar
                    src={finalist.photo || finalist.thumb}
                    name={finalist.name}
                    size="lg"
                    shape="rounded"
                    ring={isMyPick}
                  />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p
                      className={`font-display text-lg font-bold leading-snug break-words ${
                        isMyPick ? 'text-gold-bright' : 'text-ivory/85'
                      }`}
                    >
                      {finalist.name}
                    </p>
                    <span
                      className={`inline-block text-xs font-semibold ${
                        isMyPick ? 'text-emerald-soft' : 'text-sand/70'
                      }`}
                    >
                      {isMyPick ? 'Elegiste a esta persona' : 'Voto cerrado'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </motion.div>
    );
  }

  const handleConfirmVote = async () => {
    if (!selected || busy) return;
    setError(null);
    setBusy(true);
    try {
      const ack = await onCastVote(current.id, round, selected.id);
      if (ack.ok) {
        setConfirmedChoiceId(selected.id);
        setConfirmedLocally(true);
        setSelected(null);
      } else {
        setError(ack.message || 'No se pudo registrar tu voto. Inténtalo de nuevo.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-lg space-y-4 pb-6">
      <GalaCard highlight className="text-center space-y-2 py-5">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-gold/40 bg-gold/12 px-3 py-1 text-xs font-bold uppercase tracking-[0.12em] text-gold-bright">
          <TrophyIcon className="h-3.5 w-3.5" />
          Votación en vivo
        </div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-gold-gradient leading-tight">
          {current.name}
        </h1>
        <p className="text-sm text-sand">
          Toca a tu favorito. Confirmarás antes de enviar y tu voto no se podrá cambiar.
        </p>
      </GalaCard>

      {error && <InlineAlert tone="error">{error}</InlineAlert>}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {current.finalists.map((finalist) => {
          const isChosen = selected?.id === finalist.id;
          return (
            <button
              key={finalist.id}
              type="button"
              onClick={() => {
                setError(null);
                setSelected(finalist);
              }}
              className={`group flex min-h-[96px] w-full items-center gap-4 rounded-3xl border p-3.5 text-left transition-all active:scale-[0.98] ${
                isChosen
                  ? 'border-gold-bright bg-gold/18 shadow-[0_0_28px_-10px_rgba(232,195,106,0.5)]'
                  : 'surface-card border-gold/25 hover:border-gold/60'
              }`}
            >
              <Avatar
                src={finalist.photo || finalist.thumb}
                name={finalist.name}
                size="lg"
                shape="rounded"
                ring={isChosen}
              />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="font-display text-lg font-bold leading-snug text-ivory break-words">
                  {finalist.name}
                </p>
                <span className="inline-block text-xs font-semibold text-gold-bright">
                  Tocar para elegir
                </span>
              </div>
            </button>
          );
        })}
      </div>

      <ConfirmModal
        open={selected !== null}
        title="Confirmar voto"
        description={
          selected ? (
            <div className="space-y-4 text-center">
              <div className="flex flex-col items-center gap-2.5">
                <Avatar
                  src={selected.photo || selected.thumb}
                  name={selected.name}
                  size="xl"
                  ring
                />
                <p className="font-display text-2xl font-bold text-ivory">
                  {selected.name}
                </p>
              </div>
              <p className="text-sm text-sand">
                Vas a votar en <strong className="text-ivory">{current.name}</strong>. Una vez
                confirmado, <strong className="text-gold-bright">tu voto no se puede cambiar</strong>.
              </p>
              {error && <InlineAlert tone="error">{error}</InlineAlert>}
            </div>
          ) : null
        }
        confirmLabel="Sí, confirmar voto"
        cancelLabel="Elegir otro"
        busy={busy}
        onConfirm={() => {
          void handleConfirmVote();
        }}
        onClose={() => {
          if (!busy) {
            setSelected(null);
            setError(null);
          }
        }}
      />
    </div>
  );
}
