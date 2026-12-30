import { useState, type FormEvent } from 'react';
import type { GameSocketState } from '../../hooks/useGameSocket';
import type { AdminCommand } from '../../../../shared/types';
import { adminLogin, adminLogout } from '../../lib/api';
import { clearAdminToken, setAdminToken } from '../../lib/storage';
import {
  BrandMark,
  GalaCard,
  GoldButton,
  InlineAlert,
  PhaseBadge,
  SecondaryButton,
} from '../ui/GalaUI';
import {
  FlaskIcon,
  ListIcon,
  LockIcon,
  LogoutIcon,
  PlayIcon,
  QrIcon,
  UsersIcon,
} from '../ui/Icons';
import { AdminCategoriesSection } from './AdminCategoriesSection';
import { AdminChantPlayer } from './AdminChantPlayer';
import { AdminControlSection, type AdminCommandDraft } from './AdminControlSection';
import { AdminDangerZone } from './AdminDangerZone';
import { AdminParticipantsSection } from './AdminParticipantsSection';
import { AdminQrSection } from './AdminQrSection';

type AdminTab = 'control' | 'participants' | 'categories' | 'qr';

export function AdminApp({ game }: { game: GameSocketState }) {
  const { snapshot, connected } = game;
  const [pin, setPin] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const [tab, setTab] = useState<AdminTab>('control');
  const [cmdBusy, setCmdBusy] = useState(false);
  const [cmdError, setCmdError] = useState<string | null>(null);
  const [cmdSuccess, setCmdSuccess] = useState<string | null>(null);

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
    { id: 'qr', label: 'QR y red', icon: QrIcon },
  ];

  return (
    <div className="relative z-10 flex min-h-dvh flex-col">
      {/* Header */}
      <header className="no-print sticky top-0 z-20 border-b border-gold/22 bg-obsidian/90 px-3 sm:px-5 pb-2.5 backdrop-blur-md safe-top">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-3 min-w-0">
            <BrandMark compact />
            <PhaseBadge phase={snapshot.phase} />
            {admin.testMode && (
              <span className="inline-flex items-center gap-1 rounded-full border border-gold/45 bg-gold/18 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-[0.08em] text-gold-bright">
                <FlaskIcon className="h-3 w-3" />
                Modo prueba
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-velvet/80 px-2.5 py-1 text-xs font-semibold text-sand tabular-nums">
              <span
                className={`h-2 w-2 rounded-full ${
                  connected ? 'bg-emerald-soft' : 'bg-ruby-soft'
                }`}
              />
              {connected ? 'En línea' : 'Desconectado'}
            </span>
            <SecondaryButton size="sm" onClick={() => void handleLogout()}>
              <LogoutIcon className="h-4 w-4" />
              <span className="hidden sm:inline">Salir</span>
            </SecondaryButton>
          </div>
        </div>

        <div className="mx-auto mt-2 w-full max-w-5xl empty:hidden">
          <AdminChantPlayer snapshot={snapshot} />
        </div>

        {/* Navigation tabs */}
        <nav
          aria-label="Secciones del panel"
          className="mx-auto mt-2.5 grid w-full max-w-5xl grid-cols-4 gap-1.5"
        >
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`relative flex min-h-[48px] flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 rounded-2xl border px-2 py-1.5 text-[11px] sm:text-sm font-bold transition-colors ${
                  active
                    ? 'border-gold-bright bg-gold/18 text-gold-bright'
                    : 'border-white/10 bg-velvet/60 text-sand hover:border-gold/35 hover:text-ivory'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
                {item.badge !== undefined && (
                  <span className="absolute -top-1.5 -right-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-wine-bright px-1 text-[10px] font-black text-ivory shadow">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main content */}
      <main className="mx-auto w-full max-w-5xl flex-1 px-3 sm:px-5 py-4 sm:py-6 safe-bottom space-y-5">
        <div className="no-print space-y-3">
          {cmdError && (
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
          )}
          {cmdSuccess && <InlineAlert tone="success">{cmdSuccess}</InlineAlert>}
        </div>

        {tab === 'control' && (
          <div className="no-print space-y-5">
            <AdminControlSection
              snapshot={snapshot}
              admin={admin}
              tiebreakProgress={game.tiebreakProgress}
              clockOffsetMs={game.clockOffsetMs}
              busy={cmdBusy}
              onCommand={handleCommand}
            />
            {/* Fuera de esas fases no se muestra, para no borrar el evento por error. */}
            {(snapshot.phase === 'LOBBY' || snapshot.phase === 'FIN') && (
              <AdminDangerZone
                busy={cmdBusy}
                onWipeAll={() => handleCommand({ type: 'admin:wipe_all' })}
              />
            )}
          </div>
        )}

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
    </div>
  );
}
