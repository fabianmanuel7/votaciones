import { useEffect, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { useGameSocket } from './hooks/useGameSocket';
import { AdminApp } from './components/admin/AdminApp';
import { ParticipantApp } from './components/participant/ParticipantApp';
import {
  ConnectionBanner,
  GalaCard,
  SecondaryButton,
} from './components/ui/GalaUI';
import { ReactionOverlay } from './components/ui/ReactionOverlay';
import { TrophyIcon } from './components/ui/Icons';

export function App() {
  const game = useGameSocket();
  const [isAdminRoute] = useState<boolean>(() =>
    window.location.pathname.startsWith('/admin'),
  );
  const [slowLoading, setSlowLoading] = useState(false);

  useEffect(() => {
    if (game.snapshot) {
      setSlowLoading(false);
      return;
    }
    const timer = window.setTimeout(() => setSlowLoading(true), 4500);
    return () => window.clearTimeout(timer);
  }, [game.snapshot]);

  return (
    <MotionConfig reducedMotion="user">
      <ConnectionBanner visible={game.hasConnectedOnce && !game.connected} />
      <ReactionOverlay reactions={game.reactions} />

      {!game.snapshot ? (
        <div className="relative z-10 flex min-h-dvh items-center justify-center px-4 py-8">
          <GalaCard highlight className="w-full max-w-sm py-9 text-center space-y-4">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-gold/45 bg-gold/14 text-gold-bright animate-pulse">
              <TrophyIcon className="h-8 w-8" />
            </div>
            <div className="space-y-1.5">
              <h1 className="font-display text-2xl font-bold text-gold-gradient">
                Premiación en la Finca
              </h1>
              <p className="text-sm text-sand">
                {game.connected ? 'Cargando el estado del evento…' : 'Conectando con la gala…'}
              </p>
            </div>
            {slowLoading && (
              <div className="pt-2 space-y-3">
                <p className="text-xs text-sand/85">
                  Si tarda mucho, asegúrate de estar conectado al WiFi de la finca y apaga los datos
                  móviles.
                </p>
                <SecondaryButton fullWidth onClick={game.forceReconnect}>
                  Reintentar conexión
                </SecondaryButton>
              </div>
            )}
          </GalaCard>
        </div>
      ) : isAdminRoute ? (
        <AdminApp game={game} />
      ) : (
        <ParticipantApp game={game} />
      )}
    </MotionConfig>
  );
}
