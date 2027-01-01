import { Suspense, lazy, useEffect, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { useGameSocket } from './hooks/useGameSocket';
import { usePhotoPreload } from './lib/precarga';
import { ParticipantRoot } from './components/participant/ParticipantRoot';
import {
  ConnectionBanner,
  GalaCard,
  SecondaryButton,
} from './components/ui/GalaUI';
import { ReactionOverlay } from './components/ui/ReactionOverlay';
import { TrophyIcon } from './components/ui/Icons';

const AdminApp = lazy(() =>
  import('./components/admin/AdminApp').then((m) => ({ default: m.AdminApp })),
);

function GalaLoadingCard({
  message,
  progress,
  showSlowHelp,
  onRetry,
}: {
  message: string;
  progress?: { done: number; total: number };
  showSlowHelp?: boolean;
  onRetry?: () => void;
}) {
  const pct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.done * 100) / progress.total))
      : null;

  return (
    <div className="relative z-10 flex min-h-dvh items-center justify-center px-4 py-8">
      <GalaCard highlight className="w-full max-w-sm py-9 text-center space-y-4">
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-gold/45 bg-gold/14 text-gold-bright animate-pulse">
          <TrophyIcon className="h-8 w-8" />
        </div>
        <div className="space-y-1.5">
          <h1 className="font-display text-2xl font-bold text-gold-gradient">
            Premiación en la Finca
          </h1>
          <p className="text-sm text-sand">{message}</p>
        </div>
        {pct !== null && (
          <div className="mx-auto w-full max-w-[240px] space-y-1.5">
            <div className="h-2.5 w-full overflow-hidden bg-white/12">
              <div
                className="h-full bg-gold transition-all duration-200"
                style={{ width: `${pct}%` }}
              />
            </div>
            <p className="text-xs font-semibold text-sand tabular-nums">
              {progress!.done} / {progress!.total} fotos ({pct}%)
            </p>
          </div>
        )}
        {showSlowHelp && onRetry && (
          <div className="pt-2 space-y-3">
            <p className="text-xs text-sand/85">
              Si tarda mucho, asegúrate de estar conectado al WiFi de la finca y apaga los datos
              móviles.
            </p>
            <SecondaryButton fullWidth onClick={onRetry}>
              Reintentar conexión
            </SecondaryButton>
          </div>
        )}
      </GalaCard>
    </div>
  );
}

export function App() {
  const game = useGameSocket();
  const [isAdminRoute] = useState<boolean>(() =>
    window.location.pathname.startsWith('/admin'),
  );
  const [slowLoading, setSlowLoading] = useState(false);
  const [initialPhotosPassed, setInitialPhotosPassed] = useState(false);

  const photos = usePhotoPreload(
    game.snapshot?.participants,
    Boolean(game.snapshot && game.snapshot.phase !== 'LOBBY'),
  );

  // Espera las miniaturas iniciales antes de mostrar la app, con tope de seguridad
  // de 6 s para no bloquear a nadie si una foto tarda demasiado con señal mala.
  useEffect(() => {
    if (!game.snapshot || initialPhotosPassed) return;
    if (photos.ready || photos.total === 0) {
      setInitialPhotosPassed(true);
      return;
    }
    const timer = window.setTimeout(() => setInitialPhotosPassed(true), 6000);
    return () => window.clearTimeout(timer);
  }, [game.snapshot, initialPhotosPassed, photos.ready, photos.total]);

  useEffect(() => {
    if (game.snapshot) {
      setSlowLoading(false);
      return;
    }
    const timer = window.setTimeout(() => setSlowLoading(true), 4500);
    return () => window.clearTimeout(timer);
  }, [game.snapshot]);

  const waitingForInitialPhotos =
    Boolean(game.snapshot) && !initialPhotosPassed && !photos.ready && photos.total > 0;

  return (
    <MotionConfig reducedMotion="user">
      <ConnectionBanner visible={game.hasConnectedOnce && !game.connected} />
      <ReactionOverlay reactions={game.reactions} />

      {!game.snapshot ? (
        <GalaLoadingCard
          message={game.connected ? 'Cargando el estado del evento…' : 'Conectando con la gala…'}
          showSlowHelp={slowLoading}
          onRetry={game.forceReconnect}
        />
      ) : waitingForInitialPhotos ? (
        <GalaLoadingCard
          message="Preparando las fotos…"
          progress={{ done: photos.done, total: photos.total }}
        />
      ) : isAdminRoute ? (
        <Suspense fallback={<GalaLoadingCard message="Abriendo el panel…" />}>
          <AdminApp game={game} />
        </Suspense>
      ) : (
        <ParticipantRoot game={game} />
      )}
    </MotionConfig>
  );
}
