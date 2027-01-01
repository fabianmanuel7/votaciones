import { AnimatePresence, motion } from 'motion/react';
import type { ReactionEmoji } from '../../../../shared/constants';
import type { GameSocketState } from '../../hooks/useGameSocket';
import type { Seat } from '../../lib/storage';
import { CategoryName } from '../ui/CategoryName';
import { Avatar, BrandMark, PhaseBadge } from '../ui/GalaUI';
import { useReactionPanel } from '../ui/Reactions';
import { FinalPresentationScreen } from './FinalPresentationScreen';
import { FinalRevealedScreen } from './FinalRevealedScreen';
import { FinalVotingScreen } from './FinalVotingScreen';
import { GalleryScreen } from './GalleryScreen';
import { LobbyScreen } from './LobbyScreen';
import { RegistrationFlow } from './RegistrationFlow';
import { SurveyScreen } from './SurveyScreen';
import { SuspenseScreen } from './SuspenseScreen';
import { TiebreakScreen } from './TiebreakScreen';
import { WaitingGame } from './WaitingGame';

export function ParticipantApp({
  game,
  embedded = false,
  seat = 0,
  onAddPlayer,
}: {
  game: GameSocketState;
  /** Dentro del panel del admin ocupa el hueco disponible, no toda la pantalla. */
  embedded?: boolean;
  /** Puesto cuando dos personas comparten el celular. */
  seat?: Seat;
  /** Si viene, se ofrece sumar a otra persona en este celular. */
  onAddPlayer?: () => void;
}) {
  const { snapshot } = game;
  if (!snapshot) return null;

  const { me, phase } = snapshot;

  const handleReaction = (emoji: ReactionEmoji) => {
    void game.sendReaction(emoji);
  };
  const { openPanel: openHeaderReaction, panel: headerReactionPanel } =
    useReactionPanel(handleReaction);

  const waitingExtras = me ? (
    <WaitingGame participants={snapshot.participants} meId={me.id} />
  ) : null;

  const renderPhaseContent = () => {
    // Allow registration/recovery in ANY phase (late arrivals)
    if (!me) {
      return (
        <RegistrationFlow
          seat={seat}
          participants={snapshot.participants}
          isLateJoin={phase !== 'LOBBY'}
          recoveryPendingName={game.recoveryPendingName}
          serverRecoveryPending={Boolean(snapshot.recoveryPending)}
          kickedMessage={game.kickedMessage}
          onClearKicked={game.clearKickedMessage}
          onSendHello={() => game.sendHello()}
          onRequestRecovery={game.requestRecovery}
          onCancelRecovery={game.cancelLocalRecovery}
        />
      );
    }

    switch (phase) {
      case 'LOBBY':
        return (
          <LobbyScreen
            participants={snapshot.participants}
            meId={me.id}
            onReact={handleReaction}
          />
        );

      case 'ENCUESTA':
        return (
          <SurveyScreen
            me={me}
            categories={snapshot.categories}
            participants={snapshot.participants}
            survey={snapshot.survey}
            onSubmitSurvey={game.submitSurvey}
          />
        );

      case 'REVISION':
        return (
          <SuspenseScreen
            eyebrow="Revisión"
            title="El jurado está revisando los votos…"
            message="En unos instantes comenzará la gran premiación en vivo."
            icon="sparkles"
          >
            {waitingExtras}
          </SuspenseScreen>
        );

      case 'FINAL.PRESENTACION':
        return (
          <FinalPresentationScreen
            current={snapshot.current}
            meId={me.id}
            onReact={handleReaction}
          />
        );

      case 'FINAL.VOTANDO':
        return (
          <FinalVotingScreen
            current={snapshot.current}
            round={snapshot.round}
            meId={me.id}
            onReact={handleReaction}
            onCastVote={game.castVote}
            waiting={waitingExtras}
          />
        );

      case 'FINAL.CERRADA':
        return (
          <SuspenseScreen
            eyebrow={
              snapshot.current ? <CategoryName name={snapshot.current.name} /> : 'Votación cerrada'
            }
            title="Los votos están sellados…"
            message="Prepárate. El ganador se revelará en cualquier momento."
            icon="lock"
          >
            {waitingExtras}
          </SuspenseScreen>
        );

      case 'FINAL.DESEMPATE':
        return (
          <TiebreakScreen
            current={snapshot.current}
            categoryId={snapshot.categoryId}
            round={snapshot.round}
            tiebreak={snapshot.tiebreak}
            progress={game.tiebreakProgress}
            clockOffsetMs={game.clockOffsetMs}
            connected={game.connected}
            meId={me.id}
            onReact={handleReaction}
            onSendTaps={game.sendTiebreakTaps}
            onJoinTeam={game.joinTiebreakTeam}
          />
        );

      case 'FINAL.REVELADO':
        return (
          <FinalRevealedScreen
            current={snapshot.current}
            revealed={snapshot.revealed}
            revealKey={`${snapshot.categoryId ?? 'none'}_${snapshot.round}`}
            meId={me.id}
            onReact={handleReaction}
          />
        );

      case 'FIN':
        return <GalleryScreen gallery={snapshot.gallery ?? []} />;
    }
  };

  // Las pantallas del juego ocupan todo el ancho y traen su propio título.
  // El desempate conserva la cabecera porque su diseño depende de ella.
  const locked = Boolean(me) && (phase === 'ENCUESTA' || phase === 'FINAL.VOTANDO');
  const bleed = Boolean(me) && phase !== 'FINAL.DESEMPATE';

  return (
    <div
      className={`relative z-10 flex flex-col ${
        embedded ? (locked ? 'h-full' : 'min-h-full') : locked ? 'h-dvh' : 'min-h-dvh'
      }`}
    >
      {me && !bleed && (
        <header className="sticky top-0 z-20 border-b-[3px] border-pink bg-obsidian px-3 pb-2.5 backdrop-blur-md safe-top">
          <div className="mx-auto flex w-full max-w-2xl items-center justify-between gap-2.5">
            <BrandMark compact />

            <div className="flex items-center gap-2 shrink-0">
              <PhaseBadge phase={phase} className="max-sm:!hidden" />
              <button
                type="button"
                onClick={openHeaderReaction}
                aria-label="Mandar una reacción"
                aria-haspopup="dialog"
                className="flex items-center gap-2 rounded-full border border-gold/28 bg-velvet/80 pl-1 pr-2.5 py-1 active:scale-95"
              >
                <Avatar src={me.thumb || me.photo} name={me.name} size="xs" participantId={me.id} />
                <span className="max-w-[96px] truncate text-xs font-semibold text-ivory">
                  {me.name}
                </span>
              </button>
            </div>
          </div>
        </header>
      )}

      <main
        className={
          bleed
            ? 'flex min-h-0 flex-1 flex-col'
            : `flex flex-1 flex-col px-3.5 sm:px-5 ${
                me ? 'py-4 sm:py-6' : 'justify-center py-6 safe-top'
              } safe-bottom`
        }
      >
        <AnimatePresence mode="wait">
          <motion.div
            key={me ? `phase-${phase}-${snapshot.categoryId ?? ''}` : 'auth'}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="flex min-h-0 flex-1 flex-col"
          >
            {renderPhaseContent()}
          </motion.div>
        </AnimatePresence>
      </main>
      {onAddPlayer && me && phase !== 'FIN' && (
        <button
          type="button"
          onClick={onAddPlayer}
          className="shrink-0 border-t-2 border-cyan bg-obsidian py-2 text-xs font-bold text-cyan safe-bottom"
        >
          + Otra persona juega en este celular
        </button>
      )}
      {headerReactionPanel}
    </div>
  );
}
