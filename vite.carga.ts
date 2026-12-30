/**
 * Plugin de build pensado para señal floja:
 * - Un arranque diminuto descarga todo (con progreso y reintentos) antes de abrir la app.
 * - Deja copias .br y .gz de los archivos de texto para que el servidor no comprima al vuelo.
 * - Genera sw.js para que la app abra desde el celular aunque la señal se caiga (solo HTTPS).
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import type { Plugin, ResolvedConfig, Rollup } from 'vite';

/** Sonidos que solo usa el panel; el resto los usan los celulares. */
const ADMIN_SOUNDS = ['sounds/drumroll.mp3', 'sounds/tada.mp3'];
const COMPRESSIBLE = /\.(js|css|html|svg|json)$/;

type FileEntry = [url: string, bytes: number];

function walk(dir: string, base = dir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory()
      ? walk(full, base)
      : [path.relative(base, full).replace(/\\/g, '/')];
  });
}

/** Un fragmento, sus importaciones estáticas y sus hojas de estilo. */
function closure(bundle: Rollup.OutputBundle, start: string, seen = new Set<string>()): Set<string> {
  if (seen.has(start)) return seen;
  const item = bundle[start];
  if (!item) return seen;
  seen.add(start);
  if (item.type === 'chunk') {
    for (const next of item.imports) closure(bundle, next, seen);
    for (const css of item.viteMetadata?.importedCss ?? []) seen.add(css);
  }
  return seen;
}

/**
 * Se inyecta en index.html. Va en ES5 a propósito: es lo primero que corre y no
 * debe fallar en ningún celular.
 */
function bootScript(data: {
  entry: string;
  css: string[];
  common: FileEntry[];
  admin: FileEntry[];
}): string {
  return `(function () {
var D = ${JSON.stringify(data)};
var list = location.pathname.indexOf('/admin') === 0 ? D.common.concat(D.admin) : D.common;
var bar = document.getElementById('carga-barra');
var text = document.getElementById('carga-texto');
var help = document.getElementById('carga-ayuda');
var total = 0, loaded = {}, left = list.length;
list.forEach(function (f) { total += f[1]; });
var slow = setTimeout(function () { help.hidden = false; }, 9000);
function paint() {
  var sum = 0;
  for (var k in loaded) sum += loaded[k];
  var pct = Math.min(100, Math.round((sum * 100) / total));
  bar.style.width = pct + '%';
  text.textContent = 'Cargando la gala… ' + pct + '%';
}
function essential(url) { return /\\.(js|css)$/.test(url); }
function get(file, attempt) {
  var url = file[0], size = file[1];
  var ctrl = window.AbortController ? new AbortController() : null;
  var timer;
  function arm() {
    clearTimeout(timer);
    if (ctrl) timer = setTimeout(function () { ctrl.abort(); }, 30000);
  }
  arm();
  fetch(url, ctrl ? { signal: ctrl.signal } : {}).then(function (res) {
    if (!res.ok) throw new Error(res.status);
    if (!res.body || !res.body.getReader) return res.arrayBuffer();
    var reader = res.body.getReader(), got = 0;
    return (function pump() {
      return reader.read().then(function (part) {
        if (part.done) return;
        got += part.value.length;
        loaded[url] = Math.min(got, size);
        arm(); paint();
        return pump();
      });
    })();
  }).then(function () {
    clearTimeout(timer);
    loaded[url] = size; paint();
    if (--left === 0) start();
  }).catch(function () {
    clearTimeout(timer);
    loaded[url] = 0; paint();
    // Un sonido o una fuente no deben dejar a nadie por fuera; el código sí se insiste.
    if (!essential(url) && attempt >= 3) { if (--left === 0) start(); return; }
    help.hidden = false;
    setTimeout(function () { get(file, attempt + 1); }, Math.min(5000, 600 * attempt));
  });
}
function start() {
  clearTimeout(slow);
  var pending = D.css.length;
  function run() {
    var s = document.createElement('script');
    s.type = 'module'; s.crossOrigin = ''; s.src = D.entry;
    s.onerror = function () { help.hidden = false; };
    document.head.appendChild(s);
  }
  if (!pending) return run();
  D.css.forEach(function (href) {
    var l = document.createElement('link');
    l.rel = 'stylesheet'; l.crossOrigin = ''; l.href = href;
    l.onload = l.onerror = function () { if (--pending === 0) run(); };
    document.head.appendChild(l);
  });
}
document.getElementById('carga-reintentar').onclick = function () { location.reload(); };
list.forEach(function (f) { get(f, 1); });
})();`;
}

function serviceWorker(version: string, files: string[]): string {
  return `// Generado por vite.carga.ts
const CACHE = 'carga-${version}';
const FILES = ${JSON.stringify(files)};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k.startsWith('carga-') && k !== CACHE).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

/** La página: se pide a la red y, si tarda o falla, sale la guardada. */
async function page(request) {
  const cache = await caches.open(CACHE);
  const network = fetch(request).then((res) => {
    if (!res.ok) throw new Error(String(res.status));
    cache.put('/', res.clone());
    return res;
  });
  const timeout = new Promise((_, reject) => setTimeout(reject, 4000));
  try {
    return await Promise.race([network, timeout]);
  } catch {
    return (await cache.match('/')) || network;
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api') || url.pathname.startsWith('/socket.io')) return;
  if (request.headers.has('range')) return;
  if (request.mode === 'navigate') {
    event.respondWith(page(request));
    return;
  }
  event.respondWith(
    caches.match(request, { ignoreVary: true }).then((hit) => hit || fetch(request)),
  );
});
`;
}

export function cargaPrimero(): Plugin {
  let config: ResolvedConfig;
  let precache: string[] = [];

  return {
    name: 'carga-primero',
    apply: 'build',
    enforce: 'post',
    configResolved(resolved) {
      config = resolved;
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const bundle = ctx.bundle;
        if (!bundle) return html;
        const chunks = Object.values(bundle).filter((c): c is Rollup.OutputChunk => c.type === 'chunk');
        const entry = chunks.find((c) => c.isEntry);
        if (!entry) return html;

        const base = closure(bundle, entry.fileName);
        const adminChunk = chunks.find((c) => c.facadeModuleId?.endsWith('AdminApp.tsx'));
        const adminFiles = adminChunk
          ? [...closure(bundle, adminChunk.fileName)].filter((f) => !base.has(f))
          : [];

        const publicDir = config.publicDir;
        const size = (file: string): number => {
          const item = bundle[file];
          if (item) {
            return Buffer.byteLength(item.type === 'chunk' ? item.code : item.source);
          }
          return statSync(path.join(publicDir, file)).size;
        };
        const entries = (files: string[]): FileEntry[] => files.map((f) => [`/${f}`, size(f)]);

        // Las fuentes «latin-ext» solo bajan si algún nombre las necesita.
        const fonts = Object.keys(bundle).filter(
          (f) => f.endsWith('.woff2') && !f.includes('latin-ext'),
        );
        const sounds = walk(publicDir).filter((f) => f.startsWith('sounds/'));
        const common = [
          ...base,
          ...fonts,
          ...sounds.filter((f) => !ADMIN_SOUNDS.includes(f)),
          'icon.svg',
        ];
        const admin = [...adminFiles, ...sounds.filter((f) => ADMIN_SOUNDS.includes(f))];
        precache = ['/', ...common.map((f) => `/${f}`)];

        const script = bootScript({
          entry: `/${entry.fileName}`,
          css: [...base].filter((f) => f.endsWith('.css')).map((f) => `/${f}`),
          common: entries(common),
          admin: entries(admin),
        });

        return {
          // El arranque se encarga de cargarlos: aquí no deben bloquear la pantalla de carga.
          html: html
            .replace(/\s*<script type="module"[^>]*src="[^"]*"[^>]*><\/script>/g, '')
            .replace(/\s*<link rel="(stylesheet|modulepreload)"[^>]*>/g, ''),
          tags: [{ tag: 'script', children: script, injectTo: 'body' }],
        };
      },
    },
    closeBundle() {
      const outDir = path.resolve(config.root, config.build.outDir);
      if (precache.length === 0) return;
      const version = createHash('sha1')
        .update(precache.join('|'))
        .update(readFileSync(path.join(outDir, 'index.html')))
        .digest('hex')
        .slice(0, 10);
      writeFileSync(path.join(outDir, 'sw.js'), serviceWorker(version, precache));

      for (const file of walk(outDir)) {
        if (!COMPRESSIBLE.test(file)) continue;
        const full = path.join(outDir, file);
        const source = readFileSync(full);
        if (source.length < 600) continue;
        writeFileSync(
          `${full}.br`,
          brotliCompressSync(source, {
            params: { [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY },
          }),
        );
        writeFileSync(`${full}.gz`, gzipSync(source, { level: 9 }));
      }
    },
  };
}
