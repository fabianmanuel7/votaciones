import type { AdminLoginResponse, RegisterResponse } from '../../../shared/types';
import { getAdminToken } from './storage';

export interface ApiErrorResult {
  status: number;
  code: string;
  message: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor({ status, code, message }: ApiErrorResult) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function parseErrorBody(res: Response): Promise<{ code: string; message: string }> {
  try {
    const data = (await res.json()) as { error?: string; code?: string; message?: string };
    return {
      code: data.error || data.code || `HTTP_${res.status}`,
      message: data.message || '',
    };
  } catch {
    return { code: `HTTP_${res.status}`, message: '' };
  }
}

export async function registerParticipant(params: {
  name: string;
  age: number;
  photoBlob: Blob;
  thumbBlob: Blob;
  audio?: { blob: Blob; filename: string } | null;
  introAudio?: { blob: Blob; filename: string } | null;
  clientRequestId?: string;
  onProgress?: (percent: number) => void;
  /** Alta hecha desde el panel para alguien sin celular. */
  asAdmin?: boolean;
}): Promise<RegisterResponse> {
  const form = new FormData();
  form.append('name', params.name.trim());
  form.append('age', String(params.age));
  form.append('photo', params.photoBlob, 'photo.jpg');
  form.append('thumb', params.thumbBlob, 'thumb.jpg');
  if (params.audio) {
    form.append('audio', params.audio.blob, params.audio.filename);
  }
  if (params.introAudio) {
    form.append('introAudio', params.introAudio.blob, params.introAudio.filename);
  }
  if (params.clientRequestId) {
    form.append('clientRequestId', params.clientRequestId);
  }

  const raw = await new Promise<{ status: number; text: string }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', params.asAdmin ? '/api/admin/participants' : '/api/register');
    const adminToken = params.asAdmin ? getAdminToken() : null;
    if (adminToken) xhr.setRequestHeader('Authorization', `Bearer ${adminToken}`);
    // Con poca subida y varios registrándose a la vez, dos minutos no alcanzan.
    xhr.timeout = 300_000;
    if (params.onProgress && xhr.upload) {
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          params.onProgress?.(Math.min(99, Math.round((ev.loaded * 100) / ev.total)));
        }
      };
    }
    xhr.onload = () => resolve({ status: xhr.status, text: xhr.responseText ?? '' });
    xhr.onerror = () =>
      reject(
        new ApiError({
          status: 0,
          code: 'NETWORK_ERROR',
          message: 'No hay conexión con el servidor. Revisa tu señal e inténtalo de nuevo.',
        }),
      );
    xhr.ontimeout = () =>
      reject(
        new ApiError({
          status: 0,
          code: 'TIMEOUT',
          message: 'La subida tardó demasiado. Inténtalo de nuevo (no se duplicará tu registro).',
        }),
      );
    xhr.send(form);
  });

  if (raw.status < 200 || raw.status >= 300) {
    let code = `HTTP_${raw.status}`;
    let message = '';
    try {
      const data = JSON.parse(raw.text) as { error?: string; code?: string; message?: string };
      code = data.error || data.code || code;
      message = data.message || '';
    } catch {
      // respuesta sin JSON
    }
    if (raw.status === 401) {
      throw new ApiError({
        status: raw.status,
        code: 'UNAUTHORIZED',
        message: 'Tu sesión del panel venció. Entra otra vez con el PIN.',
      });
    }
    if (raw.status === 409 || code === 'NAME_TAKEN') {
      throw new ApiError({
        status: raw.status,
        code: 'NAME_TAKEN',
        message: 'Ese nombre ya está en uso. Agrega tu apellido o un apodo para diferenciarte.',
      });
    }
    if (raw.status === 429) {
      throw new ApiError({
        status: raw.status,
        code: 'RATE_LIMITED',
        message: 'Se enviaron muchos intentos seguidos. Espera unos segundos e inténtalo otra vez.',
      });
    }
    if (raw.status === 400) {
      throw new ApiError({
        status: raw.status,
        code: code || 'BAD_REQUEST',
        message: message || 'Revisa tu nombre, edad y foto antes de continuar.',
      });
    }
    throw new ApiError({
      status: raw.status,
      code,
      message: message || 'No se pudo completar el registro. Inténtalo de nuevo.',
    });
  }

  params.onProgress?.(100);
  return JSON.parse(raw.text) as RegisterResponse;
}

export async function adminLogin(pin: string): Promise<AdminLoginResponse> {
  let res: Response;
  try {
    res = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin }),
    });
  } catch {
    throw new ApiError({
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'No hay conexión con el servidor. Verifica la red local.',
    });
  }

  if (!res.ok) {
    const body = await parseErrorBody(res);
    if (res.status === 401) {
      throw new ApiError({
        status: res.status,
        code: 'INVALID_PIN',
        message: 'PIN incorrecto. Verifica el código e inténtalo de nuevo.',
      });
    }
    if (res.status === 429) {
      throw new ApiError({
        status: res.status,
        code: 'RATE_LIMITED',
        message: 'Demasiados intentos fallidos. Espera un momento antes de volver a probar.',
      });
    }
    throw new ApiError({
      status: res.status,
      code: body.code,
      message: body.message || 'No se pudo iniciar sesión en el panel.',
    });
  }

  return (await res.json()) as AdminLoginResponse;
}

export async function adminLogout(): Promise<void> {
  const token = getAdminToken();
  try {
    await fetch('/api/admin/logout', {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
  } catch {
    // Clearing local token still logs out on client side
  }
}

export function getExportUrl(format: 'json' | 'csv'): string {
  return `/api/admin/export?format=${format}`;
}
