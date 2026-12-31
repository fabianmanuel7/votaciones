import { useEffect, useState, type FormEvent } from 'react';
import type { GameSocketState } from '../../hooks/useGameSocket';
import { PHASE_LABELS } from '../../../../shared/constants';
import type { AdminCommand } from '../../../../shared/types';
import { useKeepScreenOn, useNarrowScreen } from '../../hooks/useAdminPhone';
import { adminLogin, adminLogout } from '../../lib/api';
import { assetUrl } from '../../lib/precarga';
import { TADA_SOUND_URL } from '../../lib/reactionSound';
import { clearAdminToken, setAdminToken } from '../../lib/storage';
import { ParticipantApp } from '../participant/ParticipantApp';
import {
  BrandMark,
  GalaCard,
  GoldButton,
  InlineAlert,
  SecondaryButton,
} from '../ui/GalaUI';
import {
  FlaskIcon,
  ListIcon,
  LockIcon,
  LogoutIcon,
  PlayIcon,
  QrIcon,
  SparklesIcon,
  UsersIcon,
  VolumeIcon,
} from '../ui/Icons';
import { AdminCategoriesSection } from './AdminCategoriesSection';
import { AdminChantPlayer } from './AdminChantPlayer';
import { AdminControlSection, type AdminCommandDraft } from './AdminControlSection';
import { AdminDangerZone } from './AdminDangerZone';
import { AdminParticipantsSection } from './AdminParticipantsSection';
import { AdminQrSection } from './AdminQrSection';

// 'queue', 'play' y 'more' solo existen en celular.
type AdminTab = 'control' | 'participants' | 'categories' | 'qr' | 'queue' | 'play' | 'more';

export function AdminApp({ game }: { game: GameSocketState }) {
  const { snapshot, connected } = game;
  const [pin, setPin] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const [tab, setTab] = useState<AdminTab>('control');
  const [cmdBusy, setCmdBusy] = useState(false);
  const [cmdError, setCmdError] = useState<string | null>(null);
  const [cmdSuccess, setCmdSuccess] = useState<string | null>(null);

  const narrow = useNarrowScreen();
  useKeepScreenOn(Boolean(snapshot?.isAdmin));

  // En un solo celular, el admin también juega: al empezar la batalla de toques
  // lo lleva a su pantalla sin que tenga que buscarla.
  const tiebreakStarting =
    snapshot?.phase === 'FINAL.DESEMPATE' &&
    snapshot.tiebreak?.status === 'countdown' &&
    Boolean(snapshot.me);
  useEffect(() => {
    if (narrow && tiebreakStarting) setTab('play');
  }, [narrow, tiebreakStarting]);
  useEffect(() => {
    if (!narrow) setTab((t) => (t === 'queue' || t === 'play' || t === 'more' ? 'control' : t));
  }, [narrow]);

  if (!snapshot) return null;

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    const clean = pin.trim();
    if (!clean) {
      setLoginError('Escribe el PIN de administración.');
      return;
    }
    setLoginError(null);
    setLoginBusy(true);
    try {
      const res = await adminLogin(clean);
      setAdminToken(res.token);
      const ack = await game.sendHello(res.token);
      if (!ack.ok) {
        setLoginError(ack.message || 'No se pudo sincronizar la sesión de administración.');
      }
      setPin('');
    } catch (err) {
      setLoginError(
        err instanceof Error ? err.message : 'No se pudo iniciar sesión en el panel.',
      );
    } finally {
      setLoginBusy(false);
    }
  };

  const handleLogout = async () => {
    await adminLogout();
    clearAdminToken();
    setCmdError(null);
    setCmdSuccess(null);
    await game.sendHello(null);
  };

  const handleCommand = async (draft: AdminCommandDraft): Promise<boolean> => {
    if (cmdBusy) return false;
    setCmdError(null);
    setCmdSuccess(null);
    setCmdBusy(true);

    const payload = {
      ...draft,
      expectedVersion: snapshot.version,
    } as AdminCommand;

    try {
      const ack = await game.sendAdminCommand(payload);
      if (!ack.ok) {
        if (ack.code === 'STALE_STATE') {
          setCmdError('El estado cambió, revisa e inténtalo de nuevo.');
        } else {
          setCmdError(ack.message || 'No se pudo ejecutar la acción.');
        }
        return false;
      }
      setCmdSuccess('Acción aplicada.');
      window.setTimeout(() => {
        setCmdSuccess((prev) => (prev === 'Acción aplicada.' ? null : prev));
      }, 2200);
      return true;
    } finally {
      setCmdBusy(false);
    }
  };

  if (!snapshot.isAdmin || !snapshot.admin) {
    return (
      <div className="relative z-10 flex min-h-dvh flex-col items-center justify-center px-4 py-8 safe-top safe-bottom">
        <div className="w-full max-w-sm space-y-5">
          <div className="flex justify-center">
            <BrandMark />
          </div>

          <GalaCard highlight className="space-y-5 p-6">
            <div className="text-center space-y-2">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-gold/45 bg-gold/14 text-gold-bright">
                <LockIcon className="h-7 w-7" />
              </div>
              <h1 className="font-display text-2xl font-bold text-gold-gradient">
                Panel de control
              </h1>
              <p className="text-sm text-sand">
                Ingresa el PIN de administrador para controlar la premiación.
              </p>
            </div>

            {loginError && <InlineAlert tone="error">{loginError}</InlineAlert>}

            <form onSubmit={(e) => void handleLogin(e)} className="space-y-4">
              <div>
                <label htmlFor="admin-pin" className="mb-1.5 block text-sm font-semibold text-ivory">
                  PIN de administración
                </label>
                <input
                  id="admin-pin"
                  type="password"
                  inputMode="numeric"
                  autoComplete="current-password"
                  autoFocus
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  placeholder="••••"
                  className="min-h-[54px] w-full rounded-2xl border border-gold/35 bg-obsidian/80 px-4 text-center text-2xl font-bold tracking-[0.35em] text-ivory placeholder:text-sand/40 focus:border-gold-bright focus:outline-none"
                />
              </div>

              <GoldButton type="submit" size="lg" fullWidth disabled={loginBusy}>
                {loginBusy ? 'Verificando…' : 'Entrar al panel'}
              </GoldButton>
            </form>

            <div className="text-center">
              <a
                href="/"
                className="text-xs font-semibold text-sand underline underline-offset-4 hover:text-gold-bright"
              >
                Ir a la app de participantes
              </a>
            </div>
          </GalaCard>
        </div>
      </div>
    );
  }

  const admin = snapshot.admin;
  const recoveryCount = admin.pendingRecovery.length;

  const tabs: { id: AdminTab; label: string; icon: typeof PlayIcon; badge?: number }[] = [
    { id: 'control', label: 'Control', icon: PlayIcon },
    {
      id: 'participants',
      label: 'Personas',
      icon: UsersIcon,
      badge: recoveryCount > 0 ? recoveryCount : undefined,
    },
    { id: 'categories', label: 'Categorías', icon: ListIcon },
    { id: 'qr', label: 'QR para entrar', icon: QrIcon },
  ];

  const me = snapshot.me;
  const myTurn =
    Boolean(me) &&
    ((snapshot.phase === 'FINAL.VOTANDO' &&
      Boolean(snapshot.current?.canVote) &&
      !snapshot.current?.hasVoted) ||
      (snapshot.phase === 'ENCUESTA' &&
        (snapshot.survey?.submittedCount ?? 0) < (snapshot.survey?.totalCategories ?? 0)));

  const phoneTabs: {
    id: AdminTab;
    label: string;
    icon: typeof PlayIcon;
    badge?: number | string;
    also?: AdminTab[];
  }[] = [
    { id: 'control', label: 'Control', icon: PlayIcon },
    { id: 'queue', label: 'Fila', icon: ListIcon },
    { id: 'play', label: 'Jugar', icon: SparklesIcon, badge: myTurn ? '!' : undefined },
    {
      id: 'participants',
      label: 'Personas',
      icon: UsersIcon,
      badge: recoveryCount > 0 ? recoveryCount : undefined,
    },
    { id: 'more', label: 'Más', icon: QrIcon, also: ['categories', 'qr'] },
  ];

  const controlView = tab === 'control' || tab === 'queue' || tab === 'more';

  const testSpeaker = () => {
    void new Audio(assetUrl(TADA_SOUND_URL))
      .play()
      .catch(() => setCmdError('El celular no dejó sonar. Revisa el volumen y toca de nuevo.'));
  };

  return (
    <div
      className={`relative z-10 flex flex-col ${
        narrow ? 'h-dvh overflow-hidden' : `min-h-dvh ${tab === 'control' ? 'h-dvh overflow-hidden' : ''}`
      }`}
    >
      <header
        className={`no-print sticky top-0 z-20 shrink-0 bg-black safe-top ${
          narrow ? 'px-3 pb-1' : 'border-b border-white/15 px-3 pb-2'
        }`}
      >
        <div className="flex flex-wrap items-center gap-2">
          {narrow ? (
            <span className="font-display text-lg text-gold-bright">{PHASE_LABELS[snapshot.phase]}</span>
          ) : (
            <BrandMark compact />
          )}
          {admin.testMode && (
            <span className="inline-flex items-center gap-1 border border-gold/45 px-2 py-0.5 text-[11px] font-bold text-gold-bright">
              <FlaskIcon className="h-3 w-3" />
              Modo prueba
            </span>
          )}
          <span
            className={`inline-flex items-center gap-1.5 text-xs font-semibold text-sand ${narrow ? 'ml-auto' : ''}`}
          >
            <span className={`h-2 w-2 rounded-full ${connected ? 'bg-emerald-soft' : 'bg-ruby-soft'}`} />
            {connected ? 'En línea' : 'Desconectado'}
          </span>

          {!narrow && (
            <nav aria-label="Secciones del panel" className="ml-auto flex flex-wrap gap-1.5">
              {tabs.map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`relative inline-flex min-h-[44px] items-center gap-2 border px-3 text-sm font-bold ${
                      active ? 'border-gold bg-gold text-black' : 'border-white/20 bg-velvet text-ivory'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                    {item.badge !== undefined && (
                      <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-pink px-1 text-[10px] font-black text-white">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => void handleLogout()}
                aria-label="Salir"
                className="inline-flex min-h-[44px] items-center border border-white/20 bg-velvet px-3"
              >
                <LogoutIcon className="h-4 w-4" />
              </button>
            </nav>
          )}
        </div>

        <div className="mt-2 empty:hidden">
          <AdminChantPlayer snapshot={snapshot} />
        </div>
      </header>

      {/* En celular el aviso de éxito taparía la pantalla; el cambio ya se ve solo. */}
      {(cmdError || (cmdSuccess && !narrow)) && (
        <div className="no-print pointer-events-none fixed left-3 z-30 flex max-lg:right-3 max-lg:top-14 lg:bottom-3">
          <div className="pointer-events-auto w-full max-w-md bg-black">
            {cmdError ? (
              <InlineAlert tone="error" className="flex items-start justify-between gap-3">
                <span>{cmdError}</span>
                <button
                  type="button"
                  onClick={() => setCmdError(null)}
                  className="shrink-0 text-xs font-bold underline underline-offset-2"
                >
                  Cerrar
                </button>
              </InlineAlert>
            ) : (
              <InlineAlert tone="success">{cmdSuccess}</InlineAlert>
            )}
          </div>
        </div>
      )}

      {/* --hueco-fijo: lo que ocupan las barras del panel, para la pantalla de toques. */}
      {tab === 'play' ? (
        <main className="no-print min-h-0 flex-1 overflow-y-auto [--hueco-fijo:230px]">
          <ParticipantApp game={game} embedded />
        </main>
      ) : controlView ? (
        <main className="no-print flex min-h-0 flex-1 flex-col">
          {tab === 'more' && (
            <div className="grid shrink-0 grid-cols-2 gap-2 border-b border-white/15 p-3">
              <SecondaryButton onClick={() => setTab('categories')}>
                <ListIcon className="h-4 w-4" />
                Categorías
              </SecondaryButton>
              <SecondaryButton onClick={() => setTab('qr')}>
                <QrIcon className="h-4 w-4" />
                QR para entrar
              </SecondaryButton>
              <SecondaryButton onClick={testSpeaker}>
                <VolumeIcon className="h-4 w-4" />
                Probar parlante
              </SecondaryButton>
              <SecondaryButton onClick={() => void handleLogout()}>
                <LogoutIcon className="h-4 w-4" />
                Salir del panel
              </SecondaryButton>
            </div>
          )}
          <AdminControlSection
            view={tab === 'queue' ? 'queue' : tab === 'more' ? 'night' : 'now'}
            snapshot={snapshot}
            admin={admin}
            tiebreakProgress={game.tiebreakProgress}
            clockOffsetMs={game.clockOffsetMs}
            busy={cmdBusy}
            onCommand={handleCommand}
            dangerZone={
              // Fuera de esas fases no se muestra, para no borrar el evento por error.
              (snapshot.phase === 'LOBBY' || snapshot.phase === 'FIN') && (
                <AdminDangerZone
                  busy={cmdBusy}
                  onWipeAll={() => handleCommand({ type: 'admin:wipe_all' })}
                />
              )
            }
          />
        </main>
      ) : (
        <main className="mx-auto min-h-0 w-full max-w-5xl flex-1 overflow-y-auto px-3 py-4 safe-bottom sm:px-5 sm:py-6">
          {tab === 'participants' && (
            <div className="no-print">
              <AdminParticipantsSection
                phase={snapshot.phase}
                admin={admin}
                busy={cmdBusy}
                onCommand={handleCommand}
              />
            </div>
          )}

          {tab === 'categories' && (
            <div className="no-print">
              <AdminCategoriesSection
                phase={snapshot.phase}
                categories={admin.categories}
                busy={cmdBusy}
                onCommand={handleCommand}
              />
            </div>
          )}

          {tab === 'qr' && (
            <AdminQrSection
              addresses={admin.network.addresses}
              port={admin.network.port}
              publicUrl={admin.network.publicUrl}
            />
          )}
        </main>
      )}

      {narrow && (
        <nav
          aria-label="Secciones del panel"
          className="no-print grid shrink-0 grid-cols-5 border-t border-white/15 bg-black pb-[env(safe-area-inset-bottom)]"
        >
          {phoneTabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id || Boolean(item.also?.includes(tab));
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-bold ${
                  active ? 'bg-gold text-black' : 'text-ivory'
                }`}
              >
                <Icon className="h-5 w-5" />
                {item.label}
                {item.badge !== undefined && (
                  <span className="absolute right-2 top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-pink px-1 text-[11px] font-black text-white">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      )}
    </div>
  );
}
