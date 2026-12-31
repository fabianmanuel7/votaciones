import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Phase } from '../../../../shared/constants';
import { registerParticipant } from '../../lib/api';
import {
  cropParticipantPhoto,
  preparePhotoSource,
  type CropRect,
  type ProcessedPhoto,
} from '../../lib/image';
import { GoldButton, InlineAlert, Modal, SecondaryButton } from '../ui/GalaUI';
import { PhotoCropper } from '../participant/PhotoCropper';

const newRequestId = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

const inputClass =
  'min-h-[48px] w-full rounded-xl border border-gold/35 bg-obsidian/80 px-3.5 text-base text-ivory';

/** Alta de alguien sin celular: se le puede nominar y votar, pero no vota. */
export function AdminAddPerson({
  open,
  phase,
  onClose,
}: {
  open: boolean;
  phase: Phase;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [age, setAge] = useState('');
  const [photo, setPhoto] = useState<ProcessedPhoto | null>(null);
  const [cropSource, setCropSource] = useState<{ blob: Blob; url: string } | null>(null);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const requestId = useRef(newRequestId());

  const previewUrl = photo?.previewUrl;
  useEffect(() => () => void (previewUrl && URL.revokeObjectURL(previewUrl)), [previewUrl]);
  const cropUrl = cropSource?.url;
  useEffect(() => () => void (cropUrl && URL.revokeObjectURL(cropUrl)), [cropUrl]);

  const sending = progress !== null;
  const ageNumber = Number(age);
  const ready =
    name.trim().length >= 1 &&
    Number.isInteger(ageNumber) &&
    ageNumber >= 1 &&
    ageNumber <= 120 &&
    photo !== null;

  const pickPhoto = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    setError(null);
    setAdded(null);
    setProcessing(true);
    try {
      const blob = await preparePhotoSource(file);
      setCropSource({ blob, url: URL.createObjectURL(blob) });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No pudimos abrir esa foto.');
    } finally {
      setProcessing(false);
    }
  };

  const crop = async (rect: CropRect) => {
    if (!cropSource) return;
    setProcessing(true);
    try {
      setPhoto(await cropParticipantPhoto(cropSource.blob, rect));
      setCropSource(null);
    } catch {
      setError('No pudimos recortar la foto. Intenta con otra.');
    } finally {
      setProcessing(false);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || !photo || sending) return;
    setError(null);
    setProgress(0);
    try {
      await registerParticipant({
        name,
        age: ageNumber,
        photoBlob: photo.photoBlob,
        thumbBlob: photo.thumbBlob,
        clientRequestId: requestId.current,
        onProgress: setProgress,
        asAdmin: true,
      });
      setAdded(name.trim());
      setName('');
      setAge('');
      setPhoto(null);
      requestId.current = newRequestId();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo agregar. Inténtalo de nuevo.');
    } finally {
      setProgress(null);
    }
  };

  const photoButton = (label: string, capture?: 'environment') => (
    <label className="flex min-h-[48px] cursor-pointer items-center justify-center rounded-xl border border-gold/35 px-3 text-center text-sm font-bold text-ivory">
      {label}
      <input
        type="file"
        accept="image/*"
        capture={capture}
        disabled={processing || sending}
        onChange={(e) => void pickPhoto(e.currentTarget)}
        className="sr-only"
      />
    </label>
  );

  return (
    <Modal open={open} title="Persona sin celular" onClose={onClose}>
      {cropSource ? (
        <PhotoCropper
          src={cropSource.url}
          busy={processing}
          onCancel={() => setCropSource(null)}
          onConfirm={(rect) => void crop(rect)}
        />
      ) : (
        <form onSubmit={(e) => void submit(e)} className="space-y-4">
          <p className="text-sm text-sand">
            Saldrá en las nominaciones y en las votaciones. No vota ni se le espera.
          </p>
          {phase !== 'LOBBY' && phase !== 'ENCUESTA' && (
            <InlineAlert tone="warning">
              La encuesta ya cerró: para que concurse tienes que ponerla como finalista a mano.
            </InlineAlert>
          )}
          {added && <InlineAlert tone="success">{added} ya está en la lista.</InlineAlert>}
          {error && <InlineAlert tone="error">{error}</InlineAlert>}

          <label className="block text-sm font-semibold text-ivory">
            Nombre o apodo
            <input
              type="text"
              maxLength={32}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setAdded(null);
              }}
              className={`mt-1.5 ${inputClass}`}
            />
          </label>
          <label className="block text-sm font-semibold text-ivory">
            Edad
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={120}
              value={age}
              onChange={(e) => setAge(e.target.value)}
              className={`mt-1.5 tabular-nums ${inputClass}`}
            />
          </label>

          {photo && (
            <img src={photo.previewUrl} alt="Foto elegida" className="mx-auto h-40 w-40 object-cover" />
          )}
          <div className="grid grid-cols-2 gap-2.5">
            {photoButton(photo ? 'Tomar otra' : 'Tomar foto', 'environment')}
            {photoButton('De la galería')}
          </div>
          {processing && <p className="text-center text-sm text-sand">Preparando la foto…</p>}

          <GoldButton type="submit" size="lg" fullWidth disabled={!ready || sending}>
            {sending ? `Subiendo… ${progress}%` : 'Agregar'}
          </GoldButton>
          <SecondaryButton fullWidth onClick={onClose}>
            {added ? 'Listo' : 'Cancelar'}
          </SecondaryButton>
        </form>
      )}
    </Modal>
  );
}
