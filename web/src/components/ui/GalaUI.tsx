import { useEffect, useId, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { PHASE_LABELS, type Phase } from '../../../../shared/constants';
import { CategoryName } from './CategoryName';
import { CloseIcon, WifiOffIcon } from './Icons';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
  fullWidth?: boolean;
  size?: 'md' | 'lg' | 'sm';
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'min-h-[48px] px-3.5 py-2 text-sm',
  md: 'min-h-[48px] px-5 py-3 text-[15px]',
  lg: 'min-h-[54px] px-6 py-3.5 text-base',
};

export function GoldButton({
  children,
  className = '',
  fullWidth = false,
  size = 'md',
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`btn-gold inline-flex items-center justify-center gap-2 rounded-2xl font-bold tracking-wide transition-transform disabled:opacity-50 disabled:cursor-not-allowed disabled:shadow-none ${SIZE_CLASSES[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function SecondaryButton({
  children,
  className = '',
  fullWidth = false,
  size = 'md',
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-2xl border border-gold/35 bg-velvet/80 text-ivory font-semibold transition-colors hover:border-gold/65 hover:bg-velvet active:scale-[0.985] disabled:opacity-45 disabled:cursor-not-allowed ${SIZE_CLASSES[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function DangerButton({
  children,
  className = '',
  fullWidth = false,
  size = 'md',
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-2xl border border-ruby-soft/50 bg-wine/75 text-ivory font-semibold transition-colors hover:bg-wine-bright/80 active:scale-[0.985] disabled:opacity-45 disabled:cursor-not-allowed ${SIZE_CLASSES[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function GalaCard({
  children,
  highlight = false,
  className = '',
}: {
  children: ReactNode;
  highlight?: boolean;
  className?: string;
}) {
  return (
    <div
      className={`${highlight ? 'surface-gold-highlight' : 'surface-card'} rounded-3xl p-4 sm:p-5 ${className}`}
    >
      {children}
    </div>
  );
}

export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <span
      className={`font-display block min-w-0 truncate text-white ${
        compact ? 'text-lg' : 'text-2xl'
      }`}
    >
      Premiación en la Finca
    </span>
  );
}

export function PhaseBadge({ phase, className = '' }: { phase: Phase; className?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border border-gold/35 bg-gold/12 px-3 py-1 text-xs font-bold uppercase tracking-[0.08em] text-gold-bright ${className}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-gold-bright" aria-hidden="true" />
      {PHASE_LABELS[phase]}
    </span>
  );
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function Avatar({
  src,
  name,
  size = 'md',
  shape = 'circle',
  ring = false,
  className = '',
  participantId,
}: {
  src?: string | null;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  shape?: 'circle' | 'rounded';
  ring?: boolean;
  className?: string;
  participantId?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const sizeClass: Record<'xs' | 'sm' | 'md' | 'lg' | 'xl', string> = {
    xs: 'h-8 w-8 text-[11px]',
    sm: 'h-10 w-10 text-xs',
    md: 'h-14 w-14 text-sm',
    lg: 'h-20 w-20 text-lg',
    xl: 'h-32 w-32 text-3xl',
  };

  const radiusClass = shape === 'circle' ? 'rounded-full' : 'rounded-2xl';
  const ringClass = ring
    ? 'ring-2 ring-gold-bright ring-offset-2 ring-offset-obsidian'
    : 'border border-gold/30';

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={name}
        loading="lazy"
        decoding="async"
        data-participant-avatar={participantId}
        onError={() => setFailed(true)}
        className={`shrink-0 object-cover bg-velvet ${sizeClass[size]} ${radiusClass} ${ringClass} ${className}`}
      />
    );
  }

  return (
    <div
      aria-label={name}
      data-participant-avatar={participantId}
      className={`flex shrink-0 items-center justify-center bg-wine/80 font-display font-bold text-gold-bright ${sizeClass[size]} ${radiusClass} ${ringClass} ${className}`}
    >
      {getInitials(name)}
    </div>
  );
}

/** Foto que llena su contenedor (el padre debe ser `relative`). */
export function PhotoFill({
  src,
  name,
  className = 'inset-0 h-full w-full',
}: {
  src?: string | null;
  name: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt=""
        decoding="async"
        onError={() => setFailed(true)}
        className={`absolute bg-velvet object-cover ${className}`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`font-display absolute flex items-center justify-center bg-wine text-4xl text-white ${className}`}
    >
      {getInitials(name)}
    </span>
  );
}

/**
 * Botón ligero «?» que abre la descripción de una categoría en un modal.
 * Hereda el color del contexto para funcionar sobre fondos oscuros, claros o de color.
 */
export function CategoryDescriptionButton({
  name,
  description,
  className = '',
  compact = false,
}: {
  name: string;
  description?: string | null;
  className?: string;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (!description) return null;

  return (
    <>
      <button
        type="button"
        aria-label={`Ver descripción de ${name}`}
        aria-haspopup="dialog"
        title="¿Qué es esta categoría?"
        onClick={(event) => {
          event.stopPropagation();
          setOpen(true);
        }}
        className={`cat-desc-btn ${compact ? 'cat-desc-btn--sm' : ''} ${className}`}
      >
        <span aria-hidden="true">?</span>
      </button>
      <Modal open={open} title="¿Qué es esta categoría?" onClose={() => setOpen(false)}>
        <div className="space-y-4">
          <p className="font-display text-2xl leading-[1.08] break-words text-ivory">
            <CategoryName name={name} animated={false} />
          </p>
          <p className="text-base leading-relaxed text-ivory/90">{description}</p>
          <GoldButton fullWidth onClick={() => setOpen(false)}>
            Entendido
          </GoldButton>
        </div>
      </Modal>
    </>
  );
}

/** Sticker «Más info →» que señala el botón «?» de al lado. */
export function CategoryInfoHint({ className = '' }: { className?: string }) {
  return (
    <span className={`cat-info-hint ${className}`} aria-hidden="true">
      <span className="cat-info-hint__label">Más info</span>
      <svg
        viewBox="0 0 36 26"
        className="cat-info-hint__arrow"
        fill="none"
        stroke="currentColor"
        strokeWidth="4.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M2 17 C 10 8, 20 7, 31 12" />
        <path d="M24 4 L 33.5 12.5 L 23 21" />
      </svg>
    </span>
  );
}

/** Encabezado de las pantallas a pantalla completa: título grande y franja de color. */
export function CartelHeader({
  title,
  kicker,
  left,
  right,
  tone = 'pink',
  description,
}: {
  title: ReactNode;
  kicker?: ReactNode;
  left: ReactNode;
  right?: ReactNode;
  tone?: 'pink' | 'cyan' | 'yellow' | 'green';
  description?: { name: string; description?: string | null };
}) {
  const toneClass = {
    pink: 'bg-pink text-white',
    cyan: 'bg-cyan text-black',
    yellow: 'bg-gold text-black',
    green: 'bg-emerald-soft text-black',
  }[tone];
  const hasDescription = Boolean(description?.description?.trim());

  return (
    <div className="shrink-0 safe-top">
      <div className="px-3 pb-2">
        {kicker && <p className="break-words text-sm font-bold text-sand">{kicker}</p>}
        <div className="flex items-start justify-between gap-2">
          <h1 className="min-w-0 flex-1 font-display text-[clamp(30px,10vw,44px)] leading-[1.05] break-words">
            {title}
          </h1>
          {hasDescription && description && (
            <div className="flex shrink-0 items-center gap-1.5">
              <CategoryInfoHint />
              <CategoryDescriptionButton
                name={description.name}
                description={description.description}
                className="mt-0.5"
              />
            </div>
          )}
        </div>
      </div>
      <div
        className={`flex min-h-[40px] items-center justify-between gap-3 px-3 text-sm font-extrabold ${toneClass}`}
      >
        <span className="min-w-0 truncate">{left}</span>
        {right && <span className="flex shrink-0 items-center gap-1">{right}</span>}
      </div>
    </div>
  );
}

export function ConnectionBanner({ visible }: { visible: boolean }) {
  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: -24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -24 }}
          transition={{ duration: 0.2 }}
          className="no-print pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center px-3 safe-top"
        >
          <div className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-gold-bright/65 bg-wine/95 px-4 py-2 text-sm font-bold text-ivory backdrop-blur-md">
            <WifiOffIcon className="h-4 w-4 shrink-0 text-gold-bright animate-pulse" />
            <span>Reconectando…</span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function InlineAlert({
  tone = 'error',
  children,
  className = '',
}: {
  tone?: 'error' | 'warning' | 'info' | 'success';
  children: ReactNode;
  className?: string;
}) {
  const toneClass = {
    error: 'border-ruby-soft/50 bg-wine/55 text-ivory',
    warning: 'border-gold/55 bg-gold/14 text-gold-bright',
    info: 'border-gold/30 bg-velvet/85 text-sand',
    success: 'border-emerald-soft/45 bg-emerald-soft/12 text-emerald-soft',
  }[tone];

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`rounded-2xl border px-4 py-3 text-sm font-medium leading-relaxed ${toneClass} ${className}`}
    >
      {children}
    </div>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
  maxWidth = 'max-w-md',
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  maxWidth?: string;
}) {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="no-print fixed inset-0 z-50 flex items-end sm:items-center justify-center p-3 sm:p-4 safe-bottom"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
        >
          <div
            className="absolute inset-0 bg-black/78 backdrop-blur-sm"
            onClick={onClose}
            aria-hidden="true"
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            initial={{ opacity: 0, y: 20, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className={`relative z-10 w-full ${maxWidth} max-h-[88dvh] overflow-y-auto surface-gold-highlight rounded-3xl p-5 sm:p-6`}
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <h2
                id={titleId}
                className="font-display text-lg sm:text-xl font-bold leading-snug text-gold-bright"
              >
                {title}
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar ventana"
                className="flex h-12 w-12 shrink-0 -mr-2 -mt-2 items-center justify-center rounded-full text-sand hover:bg-white/10 hover:text-ivory"
              >
                <CloseIcon className="h-5 w-5" />
              </button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  danger = false,
  busy = false,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Modal open={open} title={title} onClose={busy ? () => {} : onClose}>
      <div className="space-y-5">
        <div className="text-sm sm:text-[15px] leading-relaxed text-sand">{description}</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <SecondaryButton onClick={onClose} disabled={busy} fullWidth>
            {cancelLabel}
          </SecondaryButton>
          {danger ? (
            <DangerButton onClick={onConfirm} disabled={busy} fullWidth>
              {busy ? 'Procesando…' : confirmLabel}
            </DangerButton>
          ) : (
            <GoldButton onClick={onConfirm} disabled={busy} fullWidth>
              {busy ? 'Procesando…' : confirmLabel}
            </GoldButton>
          )}
        </div>
      </div>
    </Modal>
  );
}
