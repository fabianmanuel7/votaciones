import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import type { Ack, PublicParticipant } from '../../../../shared/types';
import { ApiError, registerParticipant } from '../../lib/api';
import { compactAudio } from '../../lib/audioCompacto';
import {
  cropParticipantPhoto,
  preparePhotoSource,
  type CropRect,
  type ProcessedPhoto,
} from '../../lib/image';
import { setParticipantToken, type Seat } from '../../lib/storage';
import {
  Avatar,
  GalaCard,
  GoldButton,
  InlineAlert,
  SecondaryButton,
} from '../ui/GalaUI';
import { Twinkles } from '../ui/Vanity';
import {
  CameraIcon,
  ChevronLeftIcon,
  ClockIcon,
  MicIcon,
  RefreshIcon,
  SearchIcon,
  SparklesIcon,
  StopIcon,
  TrashIcon,
  UserPlusIcon,
} from '../ui/Icons';
import { PhotoCropper } from './PhotoCropper';

type FlowMode = 'welcome' | 'register' | 'recover' | 'pending';
type RegisterStep = 'name' | 'age' | 'photo' | 'intro' | 'chant';
type AudioSlot = 'intro' | 'chant';

interface SelectedAudio {
  blob: Blob;
  isVideo: boolean;
  filename: string;
  previewUrl: string;
}

const MAX_INTRO_SECONDS = 1.5;
const MAX_CHANT_SECONDS = 3.5;
const MAX_SECONDS_BY_SLOT: Record<AudioSlot, number> = {
  intro: MAX_INTRO_SECONDS,
  chant: MAX_CHANT_SECONDS,
};
const formatSecondsLabel = (sec: number) => sec.toFixed(1).replace('.', ',');
const MAX_INTRO_LABEL = formatSecondsLabel(MAX_INTRO_SECONDS);
const MAX_CHANT_LABEL = formatSecondsLabel(MAX_CHANT_SECONDS);
// Los videos de la cámara pesan bastante; el servidor solo guarda el recorte corto.
const MAX_AUDIO_BYTES = 80 * 1024 * 1024;

function canRecordInBrowser(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.isSecureContext) &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined'
  );
}

function pickAudioMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

function extensionForMime(mime: string): string {
  const lower = mime.toLowerCase();
  if (lower.includes('mp4') || lower.includes('m4a')) return 'm4a';
  if (lower.includes('ogg')) return 'ogg';
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3';
  if (lower.includes('wav')) return 'wav';
  if (lower.includes('aac')) return 'aac';
  return 'webm';
}

function makeClientRequestId(): string {
  return `reg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

interface RegistrationFlowProps {
  /** Puesto que se está registrando cuando dos personas comparten el celular. */
  seat?: Seat;
  participants: PublicParticipant[];
  isLateJoin: boolean;
  recoveryPendingName: string | null;
  serverRecoveryPending: boolean;
  kickedMessage: string | null;
  onClearKicked: () => void;
  onSendHello: () => Promise<Ack<{ version: number }>>;
  onRequestRecovery: (name: string) => Promise<Ack<{ participantId: string }>>;
  onCancelRecovery: () => void;
}

export function RegistrationFlow({
  seat = 0,
  participants,
  isLateJoin,
  recoveryPendingName,
  serverRecoveryPending,
  kickedMessage,
  onClearKicked,
  onSendHello,
  onRequestRecovery,
  onCancelRecovery,
}: RegistrationFlowProps) {
  const [mode, setMode] = useState<FlowMode>(() =>
    recoveryPendingName || serverRecoveryPending ? 'pending' : 'welcome',
  );
  const [step, setStep] = useState<RegisterStep>('name');

  const [name, setName] = useState('');
  const [ageInput, setAgeInput] = useState('');
  const [photo, setPhoto] = useState<ProcessedPhoto | null>(null);
  const [processingPhoto, setProcessingPhoto] = useState(false);
  const [cropSource, setCropSource] = useState<{ blob: Blob; url: string } | null>(null);
  const [cropping, setCropping] = useState(false);

  const [introAudio, setIntroAudio] = useState<SelectedAudio | null>(null);
  const [audio, setAudio] = useState<SelectedAudio | null>(null);
  const [recordingSlot, setRecordingSlot] = useState<AudioSlot | null>(null);
  const recording = recordingSlot !== null;
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [supportsMic] = useState<boolean>(() => canRecordInBrowser());

  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const clientRequestIdRef = useRef<string>(makeClientRequestId());

  const [search, setSearch] = useState('');
  const [recoverBusyId, setRecoverBusyId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const cropUrlRef = useRef<string | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const introPreviewUrlRef = useRef<string | null>(null);
  const audioPreviewUrlRef = useRef<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recordTimerRef = useRef<number | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    if (recoveryPendingName || serverRecoveryPending) {
      setMode('pending');
    }
  }, [recoveryPendingName, serverRecoveryPending]);

  const stopActiveRecording = () => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // Ignore
      }
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setRecordingSlot(null);
  };

  useEffect(() => {
    return () => {
      stopActiveRecording();
      if (cropUrlRef.current) {
        URL.revokeObjectURL(cropUrlRef.current);
      }
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
      if (introPreviewUrlRef.current) {
        URL.revokeObjectURL(introPreviewUrlRef.current);
      }
      if (audioPreviewUrlRef.current) {
        URL.revokeObjectURL(audioPreviewUrlRef.current);
      }
    };
  }, []);

  const filteredParticipants = useMemo(() => {
    const q = search.trim().toLowerCase();
    const sorted = [...participants].sort((a, b) => a.name.localeCompare(b.name, 'es'));
    if (!q) return sorted;
    return sorted.filter((p) => p.name.toLowerCase().includes(q));
  }, [participants, search]);

  const parsedAge = Number.parseInt(ageInput.trim(), 10);
  const isAgeValid =
    /^\d+$/.test(ageInput.trim()) && Number.isInteger(parsedAge) && parsedAge >= 1 && parsedAge <= 120;

  const replacePhoto = (next: ProcessedPhoto | null) => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
    }
    previewUrlRef.current = next ? next.previewUrl : null;
    setPhoto(next);
  };

  const replaceAudio = (slot: AudioSlot, next: SelectedAudio | null) => {
    const ref = slot === 'intro' ? introPreviewUrlRef : audioPreviewUrlRef;
    if (ref.current) {
      URL.revokeObjectURL(ref.current);
    }
    ref.current = next ? next.previewUrl : null;
    if (slot === 'intro') setIntroAudio(next);
    else setAudio(next);
  };

  const handleStartRegister = () => {
    onClearKicked();
    setError(null);
    setMode('register');
    setStep('name');
  };

  const handleStartRecover = () => {
    onClearKicked();
    setError(null);
    setSearch('');
    setMode('recover');
  };

  const handleNameNext = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 1) {
      setError('Escribe tu nombre o apodo.');
      return;
    }
    if (trimmed.length > 32) {
      setError('El nombre no puede superar los 32 caracteres.');
      return;
    }
    setError(null);
    setStep('age');
  };

  const handleAgeNext = (e: FormEvent) => {
    e.preventDefault();
    if (!isAgeValid) {
      setError('Escribe tu edad exacta en años (entre 1 y 120).');
      return;
    }
    setError(null);
    setStep('photo');
  };

  const handlePhotoChange = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setProcessingPhoto(true);
    try {
      const blob = await preparePhotoSource(file);
      if (cropUrlRef.current) URL.revokeObjectURL(cropUrlRef.current);
      cropUrlRef.current = URL.createObjectURL(blob);
      setCropSource({ blob, url: cropUrlRef.current });
      setCropping(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No pudimos procesar esa foto. Intenta con otra imagen JPG o PNG.',
      );
    } finally {
      setProcessingPhoto(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleCrop = async (crop: CropRect) => {
    if (!cropSource) return;
    setProcessingPhoto(true);
    try {
      replacePhoto(await cropParticipantPhoto(cropSource.blob, crop));
      setCropping(false);
    } catch {
      setError('No pudimos recortar la foto. Intenta con otra.');
    } finally {
      setProcessingPhoto(false);
    }
  };

  const handlePhotoNext = () => {
    if (!photo) {
      setError('Tómate o elige una foto para continuar.');
      return;
    }
    setError(null);
    setStep('intro');
  };

  const handleStartMicRecord = async (slot: AudioSlot) => {
    if (recording) return;
    const maxSec = MAX_SECONDS_BY_SLOT[slot];
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = pickAudioMimeType();
      let recorder: MediaRecorder;
      try {
        recorder = mimeType
          ? new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 64_000 })
          : new MediaRecorder(stream, { audioBitsPerSecond: 64_000 });
      } catch {
        recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      }
      recorderRef.current = recorder;
      recordChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        if (recordTimerRef.current !== null) {
          window.clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
        if (streamRef.current) {
          for (const track of streamRef.current.getTracks()) {
            track.stop();
          }
          streamRef.current = null;
        }
        setRecordingSlot(null);
        const type = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(recordChunksRef.current, { type });
        if (blob.size > 0 && blob.size <= MAX_AUDIO_BYTES) {
          const previewUrl = URL.createObjectURL(blob);
          replaceAudio(slot, {
            blob,
            isVideo: false,
            filename: `${slot === 'intro' ? 'presentacion' : 'cantico'}.${extensionForMime(type)}`,
            previewUrl,
          });
        } else if (blob.size > MAX_AUDIO_BYTES) {
          setError('La grabación pesa demasiado. Graba una más corta.');
        }
      };

      setRecordSeconds(0);
      setRecordingSlot(slot);
      recorder.start();

      const started = Date.now();
      recordTimerRef.current = window.setInterval(() => {
        const elapsedMs = Date.now() - started;
        setRecordSeconds(Math.min(maxSec, Math.floor(elapsedMs / 100) / 10));
        if (elapsedMs >= maxSec * 1000) {
          if (recorder.state !== 'inactive') {
            recorder.stop();
          }
        }
      }, 100);
    } catch {
      stopActiveRecording();
      setError('No pudimos acceder al micrófono. Puedes subir una nota de voz o continuar sin audio.');
    }
  };

  const handleStopMicRecord = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    } else {
      stopActiveRecording();
    }
  };

  const handleAudioFileChange = (slot: AudioSlot, file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (audioInputRef.current) audioInputRef.current.value = '';
    if (videoInputRef.current) videoInputRef.current.value = '';
    if (file.size > MAX_AUDIO_BYTES) {
      setError(`Ese archivo pesa demasiado. Graba uno de unos ${formatSecondsLabel(MAX_SECONDS_BY_SLOT[slot])} segundos.`);
      return;
    }
    const ext = file.name.includes('.')
      ? file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase()
      : extensionForMime(file.type);
    replaceAudio(slot, {
      blob: file,
      isVideo: file.type.startsWith('video/'),
      filename: `${slot === 'intro' ? 'presentacion' : 'cantico'}.${ext || 'm4a'}`,
      previewUrl: URL.createObjectURL(file),
    });
  };

  const handleSubmitRegister = async (skipAudio = false) => {
    if (recording) {
      stopActiveRecording();
    }
    if (!photo) {
      setStep('photo');
      setError('Tómate o elige una foto para continuar.');
      return;
    }
    if (!isAgeValid) {
      setStep('age');
      setError('Escribe tu edad exacta en años.');
      return;
    }
    const cleanName = name.trim();
    if (cleanName.length < 1) {
      setStep('name');
      setError('Escribe tu nombre o apodo.');
      return;
    }
    if (cleanName.length > 32) {
      setStep('name');
      setError('El nombre no puede superar los 32 caracteres.');
      return;
    }

    setError(null);
    setSubmitting(true);
    setUploadProgress(0);
    try {
      const chantUpload =
        skipAudio || !audio ? null : await compactAudio(audio, MAX_CHANT_SECONDS);
      const introUpload = introAudio
        ? await compactAudio(introAudio, MAX_INTRO_SECONDS)
        : null;
      const chantTooBig = !skipAudio && Boolean(audio) && !chantUpload;
      const introTooBig = Boolean(introAudio) && !introUpload;
      if (chantTooBig || introTooBig) {
        if (chantTooBig) replaceAudio('chant', null);
        if (introTooBig) replaceAudio('intro', null);
        setStep(introTooBig ? 'intro' : 'chant');
        setError(
          'Ese archivo pesa demasiado para este internet y tu celular no lo pudo recortar. Graba con el micrófono o sigue sin ese audio.',
        );
        return;
      }
      const res = await registerParticipant({
        name: cleanName,
        age: parsedAge,
        photoBlob: photo.photoBlob,
        thumbBlob: photo.thumbBlob,
        audio: chantUpload,
        introAudio: introUpload,
        clientRequestId: clientRequestIdRef.current,
        onProgress: setUploadProgress,
      });
      setParticipantToken(res.token, seat);
      const ack = await onSendHello();
      if (!ack.ok) {
        setError(
          'Tu registro quedó guardado. Si no entras en un segundo, recarga la página.',
        );
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'NAME_TAKEN') {
        clientRequestIdRef.current = makeClientRequestId();
        setStep('name');
        setError(err.message);
      } else if (err instanceof Error) {
        // Si falló un audio, se quitan para poder entrar sin él.
        if (err instanceof ApiError && err.code === 'INVALID_AUDIO') {
          clientRequestIdRef.current = makeClientRequestId();
          replaceAudio('intro', null);
          replaceAudio('chant', null);
        }
        setError(err.message);
      } else {
        setError('No se pudo completar el registro. Inténtalo de nuevo.');
      }
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
    }
  };

  const handleRequestRecover = async (participant: PublicParticipant) => {
    setError(null);
    setRecoverBusyId(participant.id);
    try {
      const ack = await onRequestRecovery(participant.name);
      if (ack.ok) {
        setMode('pending');
      } else {
        setError(ack.message || 'No se pudo enviar la solicitud de recuperación.');
      }
    } finally {
      setRecoverBusyId(null);
    }
  };

  const handleCancelPending = () => {
    onCancelRecovery();
    setError(null);
    setMode('welcome');
  };

  const stepIndex =
    step === 'name' ? 1 : step === 'age' ? 2 : step === 'photo' ? 3 : step === 'intro' ? 4 : 5;

  return (
    <div className="mx-auto w-full max-w-md space-y-5">
      {kickedMessage && (
        <InlineAlert tone="warning" className="flex items-start justify-between gap-3">
          <span>{kickedMessage}</span>
          <button
            type="button"
            onClick={onClearKicked}
            className="shrink-0 text-xs font-bold underline underline-offset-2"
          >
            Entendido
          </button>
        </InlineAlert>
      )}

      {mode === 'welcome' && (
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          className="space-y-5"
        >
          <div className="text-center">
            <div className="burst -mx-3.5 -mt-6 flex items-center justify-center px-6 py-10 sm:mx-0">
              <Twinkles />
              <div className="sway w-full">
                <h1 className="font-display w-full -rotate-2 bg-gold px-4 py-4 text-[clamp(44px,15vw,64px)] leading-[1.02] text-black shadow-[12px_12px_0_#000]">
                  Premiación en la Finca
                </h1>
              </div>
            </div>

            <p className="mx-auto mt-5 max-w-xs text-[15px] leading-relaxed text-sand">
              {isLateJoin
                ? 'La premiación ya comenzó. Regístrate en un minuto para entrar a jugar.'
                : 'Regístrate con tu foto para nominar en la encuesta y votar por los ganadores de la noche.'}
            </p>

            <div className="h-6" />

            <div className="space-y-3">
              <GoldButton size="lg" fullWidth onClick={handleStartRegister}>
                <UserPlusIcon className="h-5 w-5" />
                {isLateJoin ? 'Entrar ahora' : 'Registrarme'}
              </GoldButton>

              <SecondaryButton size="md" fullWidth onClick={handleStartRecover}>
                <RefreshIcon className="h-4 w-4" />
                Ya estaba jugando
              </SecondaryButton>
            </div>
          </div>

          {participants.length > 0 && (
            <div className="text-center text-sm text-sand/85">
              <span className="font-bold text-gold-bright tabular-nums">
                {participants.length}
              </span>{' '}
              {participants.length === 1
                ? 'persona ya está en la sala'
                : 'personas ya están en la sala'}
            </div>
          )}
        </motion.div>
      )}

      {mode === 'register' && (
        <motion.div
          key={`register-${step}`}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
        >
          <GalaCard highlight className="space-y-5">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  stopActiveRecording();
                  setError(null);
                  if (step === 'name') setMode('welcome');
                  else if (step === 'age') setStep('name');
                  else if (step === 'photo') setStep('age');
                  else if (step === 'intro') setStep('photo');
                  else setStep('intro');
                }}
                className="inline-flex min-h-[48px] items-center gap-1 -ml-2 px-2 text-sm font-semibold text-sand hover:text-ivory"
              >
                <ChevronLeftIcon className="h-4 w-4" />
                Atrás
              </button>
              <span className="text-xs font-bold uppercase tracking-[0.12em] text-gold-bright tabular-nums">
                Paso {stepIndex} de 5
              </span>
            </div>

            <div className="flex gap-2" aria-hidden="true">
              {[1, 2, 3, 4, 5].map((idx) => (
                <div
                  key={idx}
                  className={`h-1.5 flex-1 rounded-full transition-colors ${
                    idx <= stepIndex ? 'bg-gold-bright' : 'bg-white/12'
                  }`}
                />
              ))}
            </div>

            {error && <InlineAlert tone="error">{error}</InlineAlert>}

            {step === 'name' && (
              <form onSubmit={handleNameNext} className="space-y-5">
                <div className="space-y-1.5">
                  <h2 className="font-display text-2xl font-bold text-gold-bright">
                    ¿Cómo te llamas?
                  </h2>
                  <p className="text-sm leading-relaxed text-sand">
                    Usa tu nombre o apodo para que todos te reconozcan en las nominaciones.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="reg-name"
                    className="mb-2 block text-sm font-semibold text-ivory"
                  >
                    Nombre o apodo
                  </label>
                  <input
                    id="reg-name"
                    type="text"
                    autoComplete="given-name"
                    autoFocus
                    maxLength={32}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ej. Camilo M."
                    className="min-h-[54px] w-full rounded-2xl border border-gold/35 bg-obsidian/80 px-4 text-lg font-medium text-ivory placeholder:text-sand/45 focus:border-gold-bright focus:outline-none"
                  />
                </div>

                <GoldButton type="submit" size="lg" fullWidth>
                  Siguiente
                </GoldButton>
              </form>
            )}

            {step === 'age' && (
              <form onSubmit={handleAgeNext} className="space-y-5">
                <div className="space-y-1.5">
                  <h2 className="font-display text-2xl font-bold text-gold-bright">
                    ¿Cuántos años tienes?
                  </h2>
                  <p className="text-sm leading-relaxed text-sand">
                    Tu edad es privada. Nadie más la verá durante la premiación.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="reg-age"
                    className="mb-2 block text-sm font-semibold text-ivory"
                  >
                    Edad exacta
                  </label>
                  <input
                    id="reg-age"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={120}
                    autoFocus
                    value={ageInput}
                    onChange={(e) => setAgeInput(e.target.value)}
                    placeholder="Ej. 24"
                    className="min-h-[54px] w-full rounded-2xl border border-gold/35 bg-obsidian/80 px-4 text-center text-2xl font-bold tabular-nums text-ivory placeholder:text-sand/45 focus:border-gold-bright focus:outline-none"
                  />
                </div>

                <GoldButton type="submit" size="lg" fullWidth>
                  Siguiente
                </GoldButton>
              </form>
            )}

            {step === 'photo' && (
              <div className="space-y-5">
                <div className="space-y-1.5 text-center">
                  <h2 className="font-display text-2xl font-bold text-gold-bright">
                    ¡Tu foto de gala!
                  </h2>
                  <p className="text-sm leading-relaxed text-sand">
                    Se verá en grande cuando te nominen o cuando ganes un premio.
                  </p>
                </div>

                <input
                  ref={fileInputRef}
                  id="reg-photo"
                  type="file"
                  accept="image/*"
                  capture="user"
                  className="sr-only"
                  onChange={(e) => {
                    void handlePhotoChange(e.target.files?.[0]);
                  }}
                />

                {cropping && cropSource ? (
                  <PhotoCropper
                    src={cropSource.url}
                    busy={processingPhoto}
                    onConfirm={(crop) => void handleCrop(crop)}
                    onCancel={() => {
                      setCropping(false);
                      fileInputRef.current?.click();
                    }}
                  />
                ) : (
                  <>
                <div className="flex flex-col items-center gap-4">
                  <div className="relative flex h-60 w-60 items-center justify-center overflow-hidden border-[9px] border-white bg-velvet">
                    {photo ? (
                      <img
                        src={photo.previewUrl}
                        alt="Vista previa de tu foto"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-2 text-sand/75 px-4 text-center">
                        <CameraIcon className="h-12 w-12 text-gold/75" />
                        <span className="text-xs font-medium">
                          {processingPhoto ? 'Procesando foto…' : 'Sin foto aún'}
                        </span>
                      </div>
                    )}
                  </div>

                  {photo && cropSource && (
                    <SecondaryButton fullWidth onClick={() => setCropping(true)}>
                      Ajustar recorte
                    </SecondaryButton>
                  )}

                  <SecondaryButton
                    fullWidth
                    disabled={processingPhoto || submitting}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <CameraIcon className="h-5 w-5" />
                    {processingPhoto
                      ? 'Optimizando imagen…'
                      : photo
                        ? 'Repetir foto'
                        : 'Tomar o elegir foto'}
                  </SecondaryButton>
                </div>

                <GoldButton
                  size="lg"
                  fullWidth
                  disabled={!photo || processingPhoto || submitting}
                  onClick={handlePhotoNext}
                >
                  Siguiente
                </GoldButton>
                  </>
                )}
              </div>
            )}

            {step === 'intro' && (
              <div className="space-y-5">
                <div className="space-y-1.5 text-center">
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-gold-bright">
                    Opcional
                  </p>
                  <h2 className="font-display text-2xl font-bold text-gold-bright">
                    Tu frase que te identifica
                  </h2>
                  <p className="text-sm leading-relaxed text-sand">
                    Di tu nombre o una frase cortita, máximo {MAX_INTRO_LABEL} segundos.
                  </p>
                </div>

                <input
                  ref={videoInputRef}
                  id="reg-intro-video"
                  type="file"
                  accept="video/*"
                  capture="user"
                  className="sr-only"
                  onChange={(e) => handleAudioFileChange('intro', e.target.files?.[0])}
                />
                <input
                  ref={audioInputRef}
                  id="reg-intro-audio"
                  type="file"
                  accept="audio/*,video/*"
                  className="sr-only"
                  onChange={(e) => handleAudioFileChange('intro', e.target.files?.[0])}
                />

                <div className="flex flex-col items-center gap-3">
                  {recordingSlot === 'intro' && (
                    <p className="font-display text-2xl text-ivory tabular-nums">
                      Grabando… {recordSeconds.toFixed(1).replace('.', ',')} s / {MAX_INTRO_LABEL} s
                    </p>
                  )}

                  {introAudio && recordingSlot !== 'intro' && (
                    <div className="w-full space-y-2.5">
                      {introAudio.isVideo ? (
                        <video
                          controls
                          playsInline
                          src={introAudio.previewUrl}
                          aria-label="Tu frase grabada"
                          className="max-h-56 w-full bg-velvet"
                        />
                      ) : (
                        <audio controls src={introAudio.previewUrl} className="w-full" />
                      )}
                      <div className="flex justify-center">
                        <button
                          type="button"
                          onClick={() => replaceAudio('intro', null)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-semibold text-ruby-soft underline"
                        >
                          <TrashIcon className="h-4 w-4" />
                          Quitar frase
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="w-full space-y-2">
                    {recordingSlot === 'intro' ? (
                      <SecondaryButton fullWidth onClick={handleStopMicRecord}>
                        <StopIcon className="h-4 w-4 text-ruby-soft" />
                        Detener grabación
                      </SecondaryButton>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() =>
                            supportsMic
                              ? void handleStartMicRecord('intro')
                              : videoInputRef.current?.click()
                          }
                          className="btn-pink flex min-h-[56px] w-full items-center justify-center gap-2 px-3"
                        >
                          <MicIcon className="h-6 w-6" />
                          {introAudio ? 'Volver a grabar' : 'Grabar mi frase'}
                        </button>
                        {!supportsMic && !introAudio && (
                          <p className="text-center text-xs font-bold text-sand">
                            Se abre la cámara para grabar. Solo usamos el sonido.
                          </p>
                        )}
                        <SecondaryButton
                          fullWidth
                          disabled={submitting}
                          onClick={() => audioInputRef.current?.click()}
                        >
                          Elegir un audio o video guardado
                        </SecondaryButton>
                      </>
                    )}
                  </div>
                </div>

                <div className="space-y-2.5">
                  <GoldButton
                    size="lg"
                    fullWidth
                    disabled={submitting || recording}
                    onClick={() => {
                      setError(null);
                      setStep('chant');
                    }}
                  >
                    Siguiente
                  </GoldButton>

                  {!introAudio && !recording && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => {
                        setError(null);
                        setStep('chant');
                      }}
                      className="w-full min-h-[44px] text-sm font-semibold text-sand hover:text-gold-bright underline underline-offset-4 disabled:opacity-50"
                    >
                      Omitir este paso
                    </button>
                  )}
                </div>
              </div>
            )}

            {step === 'chant' && (
              <div className="space-y-5">
                <div className="space-y-1.5 text-center">
                  <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-gold-bright">
                    Opcional
                  </p>
                  <h2 className="font-display text-2xl font-bold text-gold-bright">
                    Tu cántico de victoria
                  </h2>
                  <p className="text-sm leading-relaxed text-sand">
                    Grábate celebrando, máximo {MAX_CHANT_LABEL} segundos. Si ganas una categoría,
                    suena en el parlante cuando te revelen.
                  </p>
                </div>

                {/* La cámara sí funciona en la red local; el micrófono del navegador no. */}
                <input
                  ref={videoInputRef}
                  id="reg-video"
                  type="file"
                  accept="video/*"
                  capture="user"
                  className="sr-only"
                  onChange={(e) => handleAudioFileChange('chant', e.target.files?.[0])}
                />
                <input
                  ref={audioInputRef}
                  id="reg-audio"
                  type="file"
                  accept="audio/*,video/*"
                  className="sr-only"
                  onChange={(e) => handleAudioFileChange('chant', e.target.files?.[0])}
                />

                <div className="flex flex-col items-center gap-3">
                  {recordingSlot === 'chant' && (
                    <p className="font-display text-2xl text-ivory tabular-nums">
                      Grabando… {recordSeconds.toFixed(1).replace('.', ',')} s / {MAX_CHANT_LABEL} s
                    </p>
                  )}

                  {audio && recordingSlot !== 'chant' && (
                    <div className="w-full space-y-2.5">
                      {audio.isVideo ? (
                        <video
                          controls
                          playsInline
                          src={audio.previewUrl}
                          aria-label="Tu cántico grabado"
                          className="max-h-56 w-full bg-velvet"
                        />
                      ) : (
                        <audio controls src={audio.previewUrl} className="w-full" />
                      )}
                      <div className="flex justify-center">
                        <button
                          type="button"
                          onClick={() => replaceAudio('chant', null)}
                          className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-semibold text-ruby-soft underline"
                        >
                          <TrashIcon className="h-4 w-4" />
                          Quitar cántico
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="w-full space-y-2">
                    {recordingSlot === 'chant' ? (
                      <SecondaryButton fullWidth onClick={handleStopMicRecord}>
                        <StopIcon className="h-4 w-4 text-ruby-soft" />
                        Detener grabación
                      </SecondaryButton>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() =>
                            supportsMic
                              ? void handleStartMicRecord('chant')
                              : videoInputRef.current?.click()
                          }
                          className="btn-pink flex min-h-[56px] w-full items-center justify-center gap-2 px-3"
                        >
                          <MicIcon className="h-6 w-6" />
                          {audio ? 'Volver a grabar' : 'Grabar mi cántico'}
                        </button>
                        {!supportsMic && !audio && (
                          <p className="text-center text-xs font-bold text-sand">
                            Se abre la cámara para grabar. Solo usamos el sonido.
                          </p>
                        )}
                        <SecondaryButton
                          fullWidth
                          disabled={submitting}
                          onClick={() => audioInputRef.current?.click()}
                        >
                          Elegir un audio o video guardado
                        </SecondaryButton>
                      </>
                    )}
                  </div>
                </div>

                <div className="space-y-2.5">
                  {submitting && uploadProgress !== null && (
                    <div className="space-y-1">
                      <div className="h-2 w-full overflow-hidden bg-white/12">
                        <div
                          className="h-full bg-gold transition-all duration-150"
                          style={{ width: `${uploadProgress}%` }}
                        />
                      </div>
                      <p className="text-center text-xs font-semibold text-sand tabular-nums">
                        {uploadProgress < 100
                          ? `Subiendo registro… ${uploadProgress}%`
                          : 'Procesando en el servidor…'}
                      </p>
                    </div>
                  )}

                  <GoldButton
                    size="lg"
                    fullWidth
                    disabled={submitting || recording}
                    onClick={() => void handleSubmitRegister(false)}
                  >
                    {submitting
                      ? uploadProgress !== null && uploadProgress < 100
                        ? `Subiendo… ${uploadProgress}%`
                        : 'Guardando registro…'
                      : audio
                        ? 'Entrar con mi cántico'
                        : 'Entrar a la premiación'}
                  </GoldButton>

                  {!audio && !recording && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleSubmitRegister(true)}
                      className="w-full min-h-[44px] text-sm font-semibold text-sand hover:text-gold-bright underline underline-offset-4 disabled:opacity-50"
                    >
                      Omitir este paso y entrar
                    </button>
                  )}
                </div>
              </div>
            )}
          </GalaCard>
        </motion.div>
      )}

      {mode === 'recover' && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          className="space-y-4"
        >
          <GalaCard highlight className="space-y-4">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setMode('welcome');
                }}
                className="inline-flex min-h-[48px] items-center gap-1 -ml-2 px-2 text-sm font-semibold text-sand hover:text-ivory"
              >
                <ChevronLeftIcon className="h-4 w-4" />
                Volver
              </button>
              <span className="text-xs font-bold uppercase tracking-[0.12em] text-gold-bright">
                Recuperar sesión
              </span>
            </div>

            <div>
              <h2 className="font-display text-2xl font-bold text-gold-bright">
                Elige tu nombre
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-sand">
                El administrador aprobará tu solicitud para devolver tu sesión a este celular.
              </p>
            </div>

            {error && <InlineAlert tone="error">{error}</InlineAlert>}

            <div className="relative">
              <SearchIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-sand/65" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar tu nombre…"
                aria-label="Buscar participante"
                className="min-h-[48px] w-full rounded-2xl border border-gold/30 bg-obsidian/80 pl-10 pr-4 text-sm text-ivory placeholder:text-sand/45 focus:border-gold-bright focus:outline-none"
              />
            </div>

            {filteredParticipants.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-obsidian/45 p-5 text-center text-sm text-sand">
                {participants.length === 0
                  ? 'Todavía no hay participantes registrados.'
                  : 'No encontramos ese nombre.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2 max-h-[52dvh] overflow-y-auto pr-0.5">
                {filteredParticipants.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    disabled={recoverBusyId !== null}
                    onClick={() => {
                      void handleRequestRecover(p);
                    }}
                    className="flex min-h-[60px] w-full items-center gap-3 rounded-2xl border border-gold/22 bg-obsidian/65 px-3 py-2 text-left transition-colors hover:border-gold/55 hover:bg-velvet/90 disabled:opacity-55"
                  >
                    <Avatar src={p.thumb || p.photo} name={p.name} size="sm" />
                    <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ivory">
                      {p.name}
                    </span>
                    <span className="shrink-0 text-xs font-bold text-gold-bright">
                      {recoverBusyId === p.id ? 'Enviando…' : 'Soy yo'}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </GalaCard>
        </motion.div>
      )}

      {mode === 'pending' && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
        >
          <GalaCard highlight className="space-y-5 py-7 text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-gold/50 bg-gold/15 text-gold-bright">
              <ClockIcon className="h-8 w-8 animate-pulse" />
            </div>

            <div className="space-y-2">
              <h2 className="font-display text-2xl font-bold text-gold-bright">
                Esperando aprobación
              </h2>
              <p className="mx-auto max-w-xs text-[15px] leading-relaxed text-sand">
                El admin debe aprobar tu recuperación
                {recoveryPendingName ? (
                  <>
                    {' '}
                    para <strong className="text-ivory">{recoveryPendingName}</strong>
                  </>
                ) : null}
                . Mantén esta pantalla abierta.
              </p>
            </div>

            <div className="gala-divider" />

            <SecondaryButton fullWidth onClick={handleCancelPending}>
              Cancelar y volver al inicio
            </SecondaryButton>
          </GalaCard>
        </motion.div>
      )}
    </div>
  );
}
