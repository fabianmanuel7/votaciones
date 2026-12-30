import { useEffect, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import type { ReactionEmoji } from '../../../../shared/constants';
import type { Ack, PublicCurrent, PublicParticipant } from '../../../../shared/types';
import { CategoryName } from '../ui/CategoryName';
import {
  CartelHeader,
  GalaCard,
  InlineAlert,
  PhotoFill,
} from '../ui/GalaUI';
import { CheckIcon, ClockIcon } from '../ui/Icons';
import { useReactionPanel } from '../ui/Reactions';

interface FinalVotingScreenProps {
  current?: PublicCurrent;
  /** Juego para quien ya votó o no vota en esta categoría. */
  waiting?: ReactNode;
  round: number;
  meId?: string;
  onReact: (emoji: ReactionEmoji) => void;
  onCastVote: (
    categoryId: string,
    round: number,
    choiceId: string,
  ) => Promise<Ack<{ version: number; already?: boolean }>>;
}

export function FinalVotingScreen({
  current,
  round,
  meId,
  onReact,
  onCastVote,
  waiting,
}: FinalVotingScreenProps) {
  const { openPanel, panel } = useReactionPanel(onReact);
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
      <div className="mx-auto w-full max-w-md p-3.5 safe-top">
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
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className="mx-auto flex min-h-0 w-full max-w-lg flex-1 flex-col"
      >
        <CartelHeader
          title={<CategoryName name={current.name} />}
          description={{ name: current.name, description: current.description }}
          tone="yellow"
          left="Votación en curso"
        />
        <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center safe-bottom">
          <ClockIcon className="sway h-20 w-20 text-gold" />
          <h2 className="font-display text-5xl leading-[1.05]">Esta vez te toca esperar</h2>
          <p className="max-w-xs text-base leading-relaxed text-sand">
            En unos instantes se cerrará la votación y podrás ver el resultado junto a todos.
          </p>
          {waiting}
        </div>
      </motion.div>
    );
  }

  const hasVoted = current.hasVoted || confirmedLocally;
  const myChoiceId = hasVoted ? (confirmedChoiceId ?? current.myChoiceId ?? null) : null;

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

  const rows = current.finalists.map((finalist) => {
    const isMine = hasVoted ? myChoiceId === finalist.id : selected?.id === finalist.id;
    const isSelf = Boolean(meId && finalist.id === meId);
    const content = (
      <>
        {/* Con dos finalistas las filas son altas: la foto se ensancha para no cortar la cara. */}
        <span
          data-participant-avatar={finalist.id}
          className={`relative shrink-0 self-stretch ${current.finalists.length <= 2 ? 'w-1/2' : 'w-[32%] max-w-[128px]'}`}
        >
          <PhotoFill src={finalist.photo || finalist.thumb} name={finalist.name} />
          {isSelf && hasVoted && (
            <>
              <span className="font-display absolute left-0 top-0 bg-gold px-1.5 text-sm leading-5 text-black">
                Tú
              </span>
              <span
                aria-hidden="true"
                className="absolute right-0 top-0 flex h-7 w-7 items-center justify-center bg-black text-base leading-none"
              >
                😄
              </span>
            </>
          )}
        </span>
        <span className="min-w-0 flex-1 self-center py-2 pl-4">
          <span className="font-display block text-[clamp(24px,8.5vw,34px)] leading-[1.05] break-words">
            {finalist.name}
          </span>
          {hasVoted ? (
            <span className="block text-xs font-extrabold">
              {isMine ? 'Elegiste a esta persona' : isSelf ? 'Toca para reaccionar' : 'Voto cerrado'}
            </span>
          ) : (
            <span className="sr-only">Tocar para elegir</span>
          )}
        </span>
        {isMine && (
          <span className="flex shrink-0 flex-col items-center self-center pr-4">
            <CheckIcon className="h-9 w-9" />
            {hasVoted && <span className="text-[11px] font-extrabold">Tu voto</span>}
          </span>
        )}
      </>
    );
    const rowClass = `flex min-h-[92px] w-full flex-1 items-stretch text-left text-black ${
      isMine ? 'bg-gold' : 'bg-white'
    }`;

    if (hasVoted && isSelf) {
      return (
        <button
          key={finalist.id}
          type="button"
          onClick={openPanel}
          aria-label="Mandar una reacción con tu foto"
          aria-haspopup="dialog"
          aria-current={isMine ? 'true' : undefined}
          className={`${rowClass} ${isMine ? '' : 'opacity-90'} active:scale-[0.99]`}
        >
          {content}
        </button>
      );
    }

    return hasVoted ? (
      <div
        key={finalist.id}
        aria-current={isMine ? 'true' : undefined}
        className={`${rowClass} ${isMine ? '' : 'opacity-45'}`}
      >
        {content}
      </div>
    ) : (
      <button
        key={finalist.id}
        type="button"
        aria-pressed={isMine}
        onClick={() => {
          setError(null);
          setSelected(finalist);
        }}
        className={`${rowClass} active:scale-[0.99]`}
      >
        {content}
      </button>
    );
  });

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-lg flex-1 flex-col">
      <CartelHeader
        kicker={hasVoted ? <CategoryName name={current.name} /> : undefined}
        title={hasVoted ? 'Voto registrado' : <CategoryName name={current.name} />}
        description={{ name: current.name, description: current.description }}
        tone={hasVoted ? 'yellow' : 'cyan'}
        left={hasVoted ? 'Participantes de esta categoría' : 'Vota por una sola persona'}
        right={
          hasVoted ? (
            'En espera'
          ) : (
            <>
              <span className="live-dot" aria-hidden="true" />
              Votación en vivo
            </>
          )
        }
      />

      <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto py-1">{rows}</div>

      <div className="shrink-0 space-y-1.5 px-1 pt-1 safe-bottom">
        {error && <InlineAlert tone="error">{error}</InlineAlert>}
        {hasVoted ? (
          <>
            <p className="py-1 text-center text-sm font-bold text-sand">
              Esperando a que los demás terminen de votar.
            </p>
            {waiting}
          </>
        ) : (
          <>
            <p className="text-center text-xs font-bold text-sand">
              Tu voto no se podrá cambiar.
            </p>
            <button
              type="button"
              disabled={!selected || busy}
              onClick={() => {
                void handleConfirmVote();
              }}
              className="btn-pink shine min-h-[60px] w-full px-3 !text-2xl break-words disabled:bg-velvet disabled:text-sand"
            >
              {busy
                ? 'Enviando…'
                : selected
                  ? `Votar por ${selected.name}`
                  : 'Elige a una persona'}
            </button>
          </>
        )}
      </div>
      {panel}
    </div>
  );
}
