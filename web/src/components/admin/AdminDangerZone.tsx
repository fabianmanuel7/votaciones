import { useState } from 'react';
import {
  ConfirmModal,
  DangerButton,
  GalaCard,
  Modal,
  SecondaryButton,
} from '../ui/GalaUI';
import { AlertIcon, TrashIcon } from '../ui/Icons';

export function AdminDangerZone({
  busy,
  onWipeAll,
}: {
  busy: boolean;
  onWipeAll: () => Promise<boolean>;
}) {
  const [stepOneOpen, setStepOneOpen] = useState(false);
  const [stepTwoOpen, setStepTwoOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');

  const canConfirmWipe = confirmText.trim() === 'BORRAR';

  return (
    <>
      <GalaCard className="border-ruby-soft/40 space-y-3">
        <div className="flex items-center gap-2 text-ruby-soft">
          <AlertIcon className="h-5 w-5" />
          <h3 className="font-display text-base font-bold">Zona peligrosa</h3>
        </div>
        <p className="text-xs leading-relaxed text-sand">
          Borra todos los participantes, fotos, respuestas, votos y ganadores, y reinicia el juego
          desde cero. Usa esto antes del evento real o después para proteger la privacidad.
        </p>
        <DangerButton
          size="sm"
          disabled={busy}
          onClick={() => setStepOneOpen(true)}
        >
          <TrashIcon className="h-4 w-4" />
          Borrar todo
        </DangerButton>
      </GalaCard>

      {/* First confirmation modal */}
      <ConfirmModal
        open={stepOneOpen}
        title="¿Seguro que quieres borrar todo?"
        description="Esta acción eliminará permanentemente fotos, edades, nominaciones y votos del servidor actual."
        confirmLabel="Continuar"
        danger
        busy={busy}
        onClose={() => setStepOneOpen(false)}
        onConfirm={() => {
          setStepOneOpen(false);
          setConfirmText('');
          setStepTwoOpen(true);
        }}
      />

      {/* Second confirmation modal requiring typing BORRAR */}
      <Modal
        open={stepTwoOpen}
        title="Confirmación final"
        onClose={() => {
          setStepTwoOpen(false);
          setConfirmText('');
        }}
      >
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-sand">
            Para confirmar que deseas borrar todos los datos, escribe{' '}
            <strong className="text-ivory font-mono">BORRAR</strong> en el campo de abajo.
          </p>
          <div>
            <label htmlFor="wipe-confirm" className="mb-1.5 block text-xs font-semibold text-sand">
              Escribe BORRAR
            </label>
            <input
              id="wipe-confirm"
              type="text"
              autoFocus
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="BORRAR"
              className="min-h-[48px] w-full rounded-xl border border-ruby-soft/50 bg-obsidian/85 px-3.5 text-center font-mono text-base font-bold tracking-[0.12em] text-ivory focus:border-ruby-soft focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <SecondaryButton
              fullWidth
              onClick={() => {
                setStepTwoOpen(false);
                setConfirmText('');
              }}
            >
              Cancelar
            </SecondaryButton>
            <DangerButton
              fullWidth
              disabled={!canConfirmWipe || busy}
              onClick={() => {
                setStepTwoOpen(false);
                setConfirmText('');
                void onWipeAll();
              }}
            >
              {busy ? 'Borrando…' : 'Borrar definitivamente'}
            </DangerButton>
          </div>
        </div>
      </Modal>
    </>
  );
}
