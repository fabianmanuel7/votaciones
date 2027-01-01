import { useState } from 'react';
import type { Snapshot } from '../../../../shared/types';
import { useGameSocket, type GameSocketState } from '../../hooks/useGameSocket';
import {
  clearParticipantToken,
  clearRecoveryName,
  getParticipantToken,
  isDuo,
  setDuo,
  type Seat,
} from '../../lib/storage';
import { Avatar, DangerButton, Modal, SecondaryButton } from '../ui/GalaUI';
import { ParticipantApp } from './ParticipantApp';
import { TiebreakScreen } from './TiebreakScreen';

/** Un color por puesto: se repite en la barra, el marco y los avisos. */
export const SEAT_COLORS = ['#ffe600', '#00c2ff'] as const;

export function ParticipantRoot({ game }: { game: GameSocketState }) {
  const [duo, setDuoState] = useState(isDuo);

  if (!duo) {
    return (
      <ParticipantApp
        game={game}
        onAddPlayer={() => {
          setDuo(true);
          setDuoState(true);
        }}
      />
    );
  }

  return (
    <SharedPhone
      first={game}
      onLeave={() => {
        clearParticipantToken(1);
        clearRecoveryName(1);
        setDuo(false);
        setDuoState(false);
      }}
    />
  );
}

type Turn = { pending: boolean; label: string } | null;

function turnOf(snapshot: Snapshot | null): Turn {
  const me = snapshot?.me;
  if (!snapshot || !me) return null;
  if (snapshot.phase === 'ENCUESTA') {
    const total = snapshot.survey?.totalCategories ?? 0;
    const sent =
      snapshot.survey?.submittedCategoryIds?.length ?? me.surveySubmittedCategoryIds?.length ?? 0;
    const left = Math.max(0, total - sent);
    return left > 0
      ? { pending: true, label: `Faltan ${left} preguntas` }
      : { pending: false, label: 'Encuesta lista' };
  }
  if (snapshot.phase === 'FINAL.VOTANDO') {
    if (me.canVoteCurrent === false) return { pending: false, label: 'Esta vez no vota' };
    return snapshot.current?.hasVoted || me.hasVotedCurrent
      ? { pending: false, label: 'Ya votó' }
      : { pending: true, label: 'Falta su voto' };
  }
  return null;
}

function SharedPhone({ first, onLeave }: { first: GameSocketState; onLeave: () => void }) {
  const second = useGameSocket(1);
  const games = [first, second] as const;
  const [active, setActive] = useState<Seat>(() => (getParticipantToken(1) ? 0 : 1));
  const [splash, setSplash] = useState<Seat | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);

  const nameOf = (seat: Seat) => games[seat].snapshot?.me?.name ?? `Jugador ${seat + 1}`;
  const other: Seat = active === 0 ? 1 : 0;
  const activeTurn = turnOf(games[active].snapshot);
  const otherTurn = turnOf(games[other].snapshot);
  const passPhone = Boolean(activeTurn && !activeTurn.pending && otherTurn?.pending);
  const color = SEAT_COLORS[active];
  const splashMe = splash === null ? null : games[splash].snapshot?.me;

  const switchTo = (seat: Seat) => {
    if (seat === active) return;
    setActive(seat);
    setSplash(seat);
  };

  // En el desempate los dos tocan a la vez: la pantalla se parte en dos.
  const bothTapping = games.every(
    (g) => g.snapshot?.me && g.snapshot.phase === 'FINAL.DESEMPATE',
  );
  if (bothTapping) {
    return (
      <div className="relative z-10 flex h-dvh touch-none flex-col gap-1 bg-obsidian safe-top safe-bottom">
        {([0, 1] as const).map((seat) => {
          const game = games[seat];
          const snapshot = game.snapshot!;
          return (
            <TiebreakScreen
              key={seat}
              compact={{ name: nameOf(seat), color: SEAT_COLORS[seat] }}
              current={snapshot.current}
              categoryId={snapshot.categoryId}
              round={snapshot.round}
              tiebreak={snapshot.tiebreak}
              progress={game.tiebreakProgress}
              clockOffsetMs={game.clockOffsetMs}
              connected={game.connected}
              meId={snapshot.me!.id}
              onReact={(emoji) => void game.sendReaction(emoji)}
              onSendTaps={game.sendTiebreakTaps}
              onJoinTeam={game.joinTiebreakTeam}
            />
          );
        })}
      </div>
    );
  }

  return (
    <div className="relative z-10 flex h-dvh flex-col bg-obsidian [--hueco-fijo:150px]">
      <div className="flex shrink-0 items-stretch gap-1 px-1 pt-1 safe-top">
        {([0, 1] as const).map((seat) => {
          const me = games[seat].snapshot?.me;
          const turn = turnOf(games[seat].snapshot);
          const selected = seat === active;
          return (
            <button
              key={seat}
              type="button"
              onClick={() => switchTo(seat)}
              aria-pressed={selected}
              className="flex min-h-[56px] min-w-0 flex-1 items-center gap-2 rounded-t-xl border-2 px-2 py-1 text-left"
              style={{
                borderColor: SEAT_COLORS[seat],
                background: selected ? SEAT_COLORS[seat] : 'transparent',
                color: selected ? '#000' : SEAT_COLORS[seat],
              }}
            >
              {me && (
                <Avatar src={me.thumb || me.photo} name={me.name} size="sm" participantId={me.id} />
              )}
              <span className="min-w-0">
                <span className="block truncate text-base font-black leading-tight">
                  {nameOf(seat)}
                </span>
                <span className="block truncate text-[11px] font-bold">
                  {[selected ? 'Jugando' : 'Toca para cambiar', turn?.label]
                    .filter(Boolean)
                    .join(', ')}
                </span>
              </span>
            </button>
          );
        })}
        <button
          type="button"
          aria-label="Dejar de compartir el celular"
          onClick={() => (second.snapshot?.me ? setConfirmLeave(true) : onLeave())}
          className="w-8 shrink-0 text-lg font-bold text-sand"
        >
          ✕
        </button>
      </div>

      <div className="min-h-0 flex-1 border-4" style={{ borderColor: color }}>
        {([0, 1] as const).map((seat) => (
          <div key={seat} className={seat === active ? 'h-full overflow-y-auto' : 'hidden'}>
            {games[seat].snapshot ? (
              <ParticipantApp game={games[seat]} seat={seat} embedded />
            ) : (
              <p className="p-6 text-center text-sm text-sand">Conectando…</p>
            )}
          </div>
        ))}
      </div>

      {passPhone && (
        <button
          type="button"
          onClick={() => switchTo(other)}
          className="min-h-[60px] shrink-0 px-3 text-lg font-black text-obsidian safe-bottom"
          style={{ background: SEAT_COLORS[other] }}
        >
          Pásale el celular a {nameOf(other)}
        </button>
      )}

      {splash !== null && (
        <button
          type="button"
          onClick={() => setSplash(null)}
          className="fixed inset-0 z-[60] flex w-full flex-col items-center justify-center gap-5 p-6 text-center text-obsidian"
          style={{ background: SEAT_COLORS[splash] }}
        >
          {splashMe && (
            <img
              src={splashMe.photo || splashMe.thumb}
              alt=""
              className="h-48 w-48 rounded-full border-[6px] border-obsidian object-cover"
            />
          )}
          <span className="text-xl font-bold">Ahora juega</span>
          <span className="max-w-full break-words font-display text-5xl font-black">
            {nameOf(splash)}
          </span>
          <span className="rounded-full bg-obsidian px-6 py-3 text-base font-bold text-ivory">
            Soy yo, seguir
          </span>
        </button>
      )}

      <Modal
        open={confirmLeave}
        title={`¿Sacar a ${nameOf(1)}?`}
        onClose={() => setConfirmLeave(false)}
      >
        <div className="space-y-3">
          <p className="text-sm text-sand">
            Para volver tendrá que usar «Ya estaba jugando» y el anfitrión lo aprueba.
          </p>
          <DangerButton fullWidth onClick={onLeave}>
            Sacar de este celular
          </DangerButton>
          <SecondaryButton fullWidth onClick={() => setConfirmLeave(false)}>
            Seguir compartiendo
          </SecondaryButton>
        </div>
      </Modal>
    </div>
  );
}
