import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { z } from 'zod';
import { ADMIN_COOKIE, PARTICIPANT_COOKIE, PARTICIPANT_COOKIE_MS } from '../shared/constants';
import { BotManager } from './bots';
import type { AppConfig } from './config';
import { toChantMp3, toIntroMp3 } from './audio';
import { EngineError, GameEngine } from './engine';
import { attachRealtime, type RealtimeHandle } from './realtime';

export interface BuildAppOptions {
  engine?: GameEngine;
  serveStatic?: boolean;
  enableBots?: boolean;
  autoStart?: boolean;
}

export interface BuiltApp {
  app: FastifyInstance;
  engine: GameEngine;
  realtime: RealtimeHandle;
  io: RealtimeHandle['io'];
  botManager: BotManager | null;
  close: () => Promise<void>;
}

const loginSchema = z.object({
  pin: z.string().min(1).max(32),
});

function adminTokenFromRequest(req: FastifyRequest): string | null {
  const cookies = (req.cookies ?? {}) as Record<string, string | undefined>;
  const cookieToken = cookies[ADMIN_COOKIE];
  if (cookieToken) return cookieToken;
  const header = req.headers.authorization;
  if (header && header.toLowerCase().startsWith('bearer ')) {
    return header.slice(7).trim();
  }
  return null;
}

function errorPayload(err: unknown): { status: number; body: { error: string; message: string } } {
  if (err instanceof EngineError) {
    return { status: err.statusCode, body: { error: err.code, message: err.message } };
  }
  if (err instanceof z.ZodError) {
    return { status: 400, body: { error: 'INVALID_INPUT', message: 'Datos inválidos.' } };
  }
  const anyErr = err as { code?: string; statusCode?: number; message?: string };
  if (
    anyErr?.code === 'FST_REQ_FILE_TOO_LARGE' ||
    anyErr?.code === 'FST_REQ_FILES_LIMIT' ||
    anyErr?.code === 'FST_REQ_PARTS_LIMIT' ||
    anyErr?.code === 'FST_REQ_FIELDS_LIMIT'
  ) {
    return { status: 413, body: { error: 'FILE_TOO_LARGE', message: 'El archivo es demasiado grande.' } };
  }
  if (anyErr?.code === 'FST_INVALID_MULTIPART_CONTENT_TYPE') {
    return {
      status: 400,
      body: { error: 'INVALID_MULTIPART', message: 'El formulario de registro no es válido.' },
    };
  }
  if (anyErr?.statusCode && anyErr.statusCode >= 400 && anyErr.statusCode < 500) {
    return {
      status: anyErr.statusCode,
      body: { error: 'BAD_REQUEST', message: anyErr.message || 'Solicitud inválida.' },
    };
  }
  return {
    status: 500,
    body: { error: 'INTERNAL_ERROR', message: 'Ocurrió un error inesperado.' },
  };
}

function cacheControlFor(file: string): string {
  // Llevan el hash en el nombre: nunca cambian.
  if (file.startsWith('assets/')) return 'public, max-age=31536000, immutable';
  if (file.startsWith('sounds/') || file.startsWith('icon.')) return 'public, max-age=604800';
  // index.html y sw.js se revalidan siempre para que las actualizaciones lleguen.
  return 'no-cache';
}

export async function buildApp(config: AppConfig, options: BuildAppOptions = {}): Promise<BuiltApp> {
  const engine = options.engine ?? new GameEngine(config);
  // Confía en X-Forwarded-For solo desde loopback (cloudflared local), para que
  // el bloqueo por intentos de PIN use la IP real del visitante y no una sola compartida.
  const app = Fastify({ logger: false, bodyLimit: 1_000_000, trustProxy: 'loopback' });

  await app.register(cookie);
  await app.register(multipart, {
    limits: {
      fieldNameSize: 100,
      fieldSize: 1024 * 1024,
      fields: 10,
      // Los videos del cántico pesan bastante; la foto se valida aparte.
      fileSize: 80 * 1024 * 1024,
      files: 4,
      parts: 16,
    },
  });

  app.setErrorHandler((err, _req, reply) => {
    const { status, body } = errorPayload(err);
    if (status >= 500) console.error('[http] Error inesperado:', err);
    return reply.code(status).send(body);
  });

  app.get('/api/health', async () => ({
    ok: true,
    version: engine.getVersion(),
    phase: engine.getPhase(),
    testMode: config.testMode,
    serverTime: engine.nowMs(),
  }));

  // Reintentos de /api/register con la misma clave no duplican al participante.
  const recentRegistrations = new Map<
    string,
    { result: { participantId: string; token: string }; at: number }
  >();
  const REGISTER_DEDUP_MS = 15 * 60 * 1000;

  function setParticipantCookie(reply: FastifyReply, token: string): void {
    reply.setCookie(PARTICIPANT_COOKIE, token, {
      path: '/',
      maxAge: Math.floor(PARTICIPANT_COOKIE_MS / 1000),
      sameSite: 'lax',
      httpOnly: false,
    });
  }

  /**
   * Alta de una persona: la usa el registro desde el celular y el panel para
   * quien no tiene celular (sin sesión ni cookie).
   */
  async function handleRegistration(req: FastifyRequest, reply: FastifyReply, noPhone: boolean) {
    const fields: Record<string, string> = {};
    let photo: Buffer | null = null;
    let thumb: Buffer | null = null;
    let audio: { buffer: Buffer; mimeType?: string; filename?: string } | null = null;
    let introAudio: { buffer: Buffer; mimeType?: string; filename?: string } | null = null;
    try {
      const parts = req.parts();
      for await (const part of parts) {
        if (part.type === 'file') {
          const buffer = await part.toBuffer();
          if (part.fieldname === 'photo') photo = buffer;
          else if (part.fieldname === 'thumb') thumb = buffer;
          else if (part.fieldname === 'audio' && buffer.length > 0) {
            audio = { buffer, mimeType: part.mimetype, filename: part.filename };
          } else if (part.fieldname === 'introAudio' && buffer.length > 0) {
            introAudio = { buffer, mimeType: part.mimetype, filename: part.filename };
          }
        } else if (typeof part.value === 'string') {
          fields[part.fieldname] = part.value;
        } else if (part.value !== undefined) {
          fields[part.fieldname] = String(part.value);
        }
      }
    } catch (err) {
      const { status, body } = errorPayload(err);
      return reply.code(status).send(body);
    }

    const clientRequestId =
      typeof fields.clientRequestId === 'string' &&
      /^[A-Za-z0-9_-]{8,80}$/.test(fields.clientRequestId)
        ? `${noPhone ? 'admin' : 'self'}:${fields.clientRequestId}`
        : null;
    const now = engine.nowMs();
    for (const [k, entry] of recentRegistrations) {
      if (now - entry.at > REGISTER_DEDUP_MS) recentRegistrations.delete(k);
    }
    if (clientRequestId) {
      const cached = recentRegistrations.get(clientRequestId);
      if (cached) {
        if (!noPhone) setParticipantCookie(reply, cached.result.token);
        return reply.code(200).send(cached.result);
      }
    }

    const name = fields.name ?? '';
    const age = Number(fields.age);
    try {
      if (audio) {
        audio = {
          buffer: await toChantMp3(audio.buffer),
          mimeType: 'audio/mpeg',
          filename: 'cantico.mp3',
        };
      }
      if (introAudio) {
        introAudio = {
          buffer: await toIntroMp3(introAudio.buffer),
          mimeType: 'audio/mpeg',
          filename: 'presentacion.mp3',
        };
      }
      const result = engine.registerParticipant({
        name,
        age,
        photo: photo ?? Buffer.alloc(0),
        thumb: thumb ?? Buffer.alloc(0),
        audio,
        introAudio,
        noPhone,
      });
      if (clientRequestId) {
        recentRegistrations.set(clientRequestId, { result, at: engine.nowMs() });
      }
      if (!noPhone) setParticipantCookie(reply, result.token);
      return reply.code(201).send(result);
    } catch (err) {
      const { status, body } = errorPayload(err);
      return reply.code(status).send(body);
    }
  }

  app.post('/api/register', (req, reply) => handleRegistration(req, reply, false));

  app.post('/api/admin/participants', (req, reply) => {
    if (!engine.isAdminToken(adminTokenFromRequest(req))) {
      return reply
        .code(401)
        .send({ error: 'UNAUTHORIZED', message: 'Sesión de administrador requerida.' });
    }
    return handleRegistration(req, reply, true);
  });

  app.get<{ Params: { id: string }; Querystring: { size?: string } }>(
    '/api/photos/:id',
    async (req, reply) => {
      const id = req.params.id;
      if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) {
        return reply.code(404).send({ error: 'NOT_FOUND', message: 'Foto no encontrada.' });
      }
      const size = req.query.size === 'thumb' ? 'thumb' : 'photo';
      const info = engine.getPhotoInfo(id, size);
      if (!info) {
        return reply.code(404).send({ error: 'NOT_FOUND', message: 'Foto no encontrada.' });
      }
      reply.header('Cache-Control', 'public, max-age=31536000, immutable');
      reply.type(info.contentType);
      return reply.send(createReadStream(info.absolutePath));
    },
  );

  app.get<{ Params: { id: string }; Querystring: { kind?: string } }>(
    '/api/audio/:id',
    async (req, reply) => {
      const id = req.params.id;
      if (!/^[A-Za-z0-9_-]{1,100}$/.test(id)) {
        return reply.code(404).send({ error: 'NOT_FOUND', message: 'Audio no encontrado.' });
      }
      const kind = req.query.kind === 'intro' ? 'intro' : 'chant';
      const info = engine.getAudioInfo(id, kind);
    if (!info) {
      return reply.code(404).send({ error: 'NOT_FOUND', message: 'Audio no encontrado.' });
    }
    const { size } = statSync(info.absolutePath);
    reply.header('Cache-Control', 'public, max-age=31536000, immutable');
    reply.header('Accept-Ranges', 'bytes');
    reply.type(info.contentType);

    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    if (range && (range[1] || range[2])) {
      // "bytes=-500" pide los últimos 500 bytes.
      const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (start > end || start >= size) {
        return reply.code(416).header('Content-Range', `bytes */${size}`).send();
      }
      reply.code(206);
      reply.header('Content-Range', `bytes ${start}-${end}/${size}`);
      reply.header('Content-Length', end - start + 1);
      return reply.send(createReadStream(info.absolutePath, { start, end }));
    }

    reply.header('Content-Length', size);
    return reply.send(createReadStream(info.absolutePath));
  });

  app.post('/api/admin/login', async (req, reply) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'INVALID_INPUT', message: 'Escribe el PIN.' });
    }
    try {
      const result = engine.loginAdmin(parsed.data.pin, req.ip);
      reply.setCookie(ADMIN_COOKIE, result.token, {
        path: '/',
        maxAge: Math.floor((result.expiresAt - engine.nowMs()) / 1000),
        sameSite: 'lax',
        httpOnly: true,
      });
      return reply.send(result);
    } catch (err) {
      const { status, body } = errorPayload(err);
      return reply.code(status).send(body);
    }
  });

  app.post('/api/admin/logout', async (req, reply) => {
    const token = adminTokenFromRequest(req);
    if (token) engine.logoutAdmin(token);
    reply.clearCookie(ADMIN_COOKIE, { path: '/' });
    return reply.send({ ok: true });
  });

  app.get('/api/admin/export', async (req, reply) => {
    const token = adminTokenFromRequest(req);
    if (!engine.isAdminToken(token)) {
      return reply.code(401).send({ error: 'UNAUTHORIZED', message: 'Sesión de administrador requerida.' });
    }
    const query = req.query as { format?: string };
    const format = query.format === 'csv' ? 'csv' : 'json';
    const stamp = new Date(engine.nowMs()).toISOString().slice(0, 10);
    const filename = `premiacion-${stamp}.${format}`;
    reply.header('Content-Disposition', `attachment; filename="${filename}"`);
    if (format === 'csv') {
      reply.type('text/csv; charset=utf-8');
      return reply.send(engine.buildExportCsv());
    }
    reply.type('application/json; charset=utf-8');
    return reply.send(JSON.stringify(engine.buildExportJson(), null, 2));
  });

  const realtime = attachRealtime(app, engine);

  let staticEnabled = false;
  if (options.serveStatic !== false && existsSync(path.join(config.distDir, 'index.html'))) {
    await app.register(fastifyStatic, {
      root: config.distDir,
      prefix: '/',
      index: ['index.html'],
      cacheControl: false,
      // `npm run build` deja copias .br y .gz junto a cada archivo de texto.
      preCompressed: true,
      setHeaders: (reply, filePath) => {
        const relative = path.relative(config.distDir, filePath).replace(/\\/g, '/');
        reply.header('Cache-Control', cacheControlFor(relative));
      },
    });
    staticEnabled = true;
  }

  app.setNotFoundHandler((req, reply: FastifyReply) => {
    if (
      staticEnabled &&
      req.method === 'GET' &&
      !req.url.startsWith('/api') &&
      !req.url.startsWith('/socket.io')
    ) {
      reply.header('Cache-Control', 'no-cache');
      return reply.type('text/html; charset=utf-8').sendFile('index.html');
    }
    return reply.code(404).send({ error: 'NOT_FOUND', message: 'Recurso no encontrado.' });
  });

  const botManager = options.enableBots ? new BotManager(engine, config) : null;
  if (options.autoStart !== false) {
    engine.start();
    botManager?.start();
  }

  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    botManager?.dispose();
    engine.dispose();
    await realtime.close();
    try {
      await app.close();
    } catch {
      /* el servidor HTTP ya pudo cerrarse con Socket.IO */
    }
  };

  return { app, engine, realtime, io: realtime.io, botManager, close };
}
