<img src="assets/icon.svg" width="64" height="64" alt="">

# Premiación en la Finca

App web local y **sin internet** para una premiación en vivo: los invitados se registran con foto desde su celular, nominan en una encuesta (top 3 por categoría), votan en la final categoría por categoría y, si hay empate, se define con una batalla de toques por equipos.

Todo corre en un solo proceso Node en un portátil Windows conectado a un router sin internet. El servidor es la única fuente de verdad; los celulares solo muestran el estado y envían acciones.

- **Servidor:** Node 24 · TypeScript · Fastify · Socket.IO · SQLite (`better-sqlite3`, modo WAL) · Zod
- **Cliente:** React · Vite · Tailwind · Motion · canvas-confetti · `qrcode` · fuentes locales (`@fontsource`)
- **Sin dependencias de internet en ejecución:** sin CDN, sin Google Fonts, sin APIs externas.

## Requisitos

- Windows 10/11 (probado con Node 24 LTS).
- Node.js 24 y npm. Solo se necesita internet **una vez**, para instalar dependencias y compilar (incluye descargar `ffmpeg`, que convierte los cánticos).
- Un router WiFi (puede no tener internet) y celulares con navegador moderno.

## Paquete listo (release de GitHub)

En **[Releases](https://github.com/fabianmanuel7/votaciones/releases)** descarga `premiacion-finca-v1.0.0.zip`. Ya trae `dist/` compilado, `node_modules/` (incluido `ffmpeg` para los cánticos) y `cloudflared.exe`; **no necesita internet para instalar**.

1. Instala **Node.js 24 LTS** en el portátil (único requisito).
2. Descomprime el ZIP, por ejemplo en `C:\Premiacion`.
3. Ejecuta **`cambiar-pin.bat`** y define el PIN del panel (sin internet).
4. Ya puedes usar **`iniciar.bat`** (evento real, router local) o **`iniciar-pruebas.bat`** (ensayo).

## Instalación desde el código (opcional, una sola vez, con internet)

1. Instala Node.js 24 LTS si no lo tienes.
2. Ejecuta **`instalar.bat`** (doble clic). Hace todo esto:
   - `npm install`
   - `npm run build` (compila el cliente en `dist/`)
   - te pide definir el **PIN del panel** (4 a 8 dígitos, dos veces) y lo guarda cifrado (SHA-256) en `data/config.json` y `data/pruebas/config.json`.
3. Al terminar, ya puedes desconectar el internet.

También se puede hacer a mano:

```bat
npm install
npm run build
npm run setup -- --pin 1234
```

Si nunca ejecutas `setup`, el PIN por defecto del panel es **`2468`**. Cámbialo antes del evento (también puedes usar `cambiar-pin.bat`, que no necesita internet).

Si ya la tenías instalada y actualizas el código, repite `npm install` y `npm run build` **con internet**. Si al arrancar aparece el aviso de que falta `ffmpeg`, los cánticos no se podrán guardar: vuelve a ejecutar `npm install`.

## Uso durante el evento (sin internet)

- **`iniciar.bat`** (evento real, **modo offline con el router**): abre el servidor en una ventana y el panel `/admin` en el navegador. No cierres la ventana del servidor mientras dure el evento; si se cierra, vuelve a abrirlo y todo continúa donde estaba. Funciona sin internet; los celulares entran por el WiFi del router con el QR local.
- **`iniciar-pruebas.bat`** (ensayo / modo prueba): igual pero con base de datos separada en `data/pruebas/` y puerto `3100`, para no mezclar el ensayo con el evento.
- **`iniciar-con-internet.bat`** (opcional, si llega a haber internet en la finca): arranca el servidor normal y abre un **túnel de Cloudflare** (`cloudflared.exe` ya viene en el ZIP). Muestra una URL pública `https://…trycloudflare.com`, su QR en la terminal y la agrega como opción en el panel (*QR y red*). El modo local con el router sigue funcionando al mismo tiempo. Si no hay internet, el script avisa y el servidor local queda disponible para usar `iniciar.bat`.
  - Túnel rápido (por defecto): no requiere cuenta; la URL cambia cada vez que se reinicia el túnel.
  - Túnel nombrado (opcional, URL fija): pon el token en `data/cloudflare-tunnel.txt` (o variable `CLOUDFLARE_TUNNEL_TOKEN`) y la URL pública en `data/cloudflare-url.txt` (o `CLOUDFLARE_PUBLIC_URL`), con el túnel apuntando a `http://localhost:3000` en el panel de Cloudflare.
  - **Importante:** antes de exponerlo a internet, cambia el PIN con `cambiar-pin.bat` (no dejes el `2468` por defecto). El túnel solo reenvía tráfico a este servidor; las fotos y datos siguen en el portátil.

Direcciones locales (por defecto, puerto configurable en `data/config.json`):

- Participantes: `http://localhost:3000/`
- Panel admin: `http://localhost:3000/admin`

Los celulares entran escaneando el **QR** que muestra el panel (pestaña *QR y red*). Después de conectar al WiFi, se muestra primero el QR del WiFi y luego el de la app; ambos se generan localmente en el navegador (la clave WiFi no se envía al servidor) y se pueden imprimir.

## Red local y Windows (importante para el día del evento)

El celular debe poder llegar al portátil por la red local. Antes del evento:

- **Red marcada como privada** en Windows (Configuración → Red e internet → WiFi → Perfil de red: *Privada*).
- **Permiso en el Firewall de Windows** para Node.js en redes privadas. La primera vez Windows pregunta; acepta. Si no aparece, crea una regla de entrada TCP para el puerto `3000` (o el configurado) limitada a redes privadas.
- **Suspensión desactivada** en el portátil mientras esté conectado a corriente (Configuración → Sistema → Energía: *Nunca* en “Al suspender”).
- **Aislamiento de clientes apagado** en el router (AP isolation / guest network isolation), para que los celulares se vean entre sí y con el portátil.
- **IP fija** para el portátil en el router (reserva DHCP). Si cambia la IP, los QR viejos dejan de servir y algunos celulares pierden la sesión guardada.
- El panel muestra las IP de red del equipo y permite elegir cuál va en el QR si hay varios adaptadores.
- El servidor escucha en `0.0.0.0`; el puerto se puede cambiar editando `data/config.json` o con la variable `PORT`.

Recomendaciones con los invitados: pedirles aceptar “seguir conectado sin internet” si el navegador lo pregunta; si la página no carga, que apaguen los datos móviles (algunos celulares prefieren los datos cuando el WiFi no tiene internet).

## Panel del administrador (`/admin`)

Protegido con PIN (sesión de 24 h; cookie `vot_admin`). Tras **5 intentos fallidos** desde la misma IP se bloquea 1 minuto, y el bloqueo crece hasta 15 minutos.

- **Control:** tres columnas (etapas de la noche y premios entregados; lo que ven los celulares, quién falta y el botón del siguiente paso; fila de categorías que se puede reordenar arrastrando, o adelantar con *Poner de siguiente* / *Presentar ahora*). Botones para avanzar (empezar encuesta, cerrar encuesta, iniciar premiación, abrir/cerrar votación, revelar, siguiente categoría) y para echar hacia atrás con confirmación (volver al lobby, reabrir encuesta, cancelar/reabrir votación, repetir categoría, ir a otra categoría pendiente). También permite forzar empate y operar el desempate (lanzar, repetir, sortear, ganadores compartidos).
- **Personas:** renombrar, corregir edad, quitar y restaurar participantes, aprobar o rechazar recuperaciones de sesión, ver quién falta en la encuesta/votación. En modo prueba: crear/borrar bots y forzar empate.
- **Categorías:** agregar, editar, mover y borrar (solo en `LOBBY`), definir grupo que vota (`todos`, `jóvenes` ≤25, `mayores` ≥26), regla de nominados (`todos` o solo el grupo) y número de finalistas (1 a 8).
- **QR y red:** QR de la app (con selector de IP local), QR del WiFi y direcciones.
- **Zona de peligro** (columna izquierda de *Control*, en el lobby y al final): *Borrar todo* con doble confirmación (reinicia participantes, fotos, respaldos y juego; restaura las 41 categorías semilla con sus descripciones).
- **Exportar:** en la fase final, descarga los resultados en JSON o CSV (`/api/admin/export?format=json|csv`).

El panel no muestra puntos de la encuesta ni votos antes de revelar, porque el admin también puede participar como jugador.

## Modo prueba

- Activo con `iniciar-pruebas.bat`, `npm run modo-prueba` o `--test`; usa `data/pruebas/` y puerto `3100`.
- El panel puede crear y borrar **bots** (participantes falsos con foto local que se registran, responden la encuesta, votan y tocan solos).
- **Forzar empate** en `FINAL.CERRADA`: reparte los votos de bots en partes iguales entre los dos primeros finalistas para ensayar el desempate.
- Los bots solo existen en modo prueba; en el evento real no aparecen.

## Datos, respaldos y privacidad

- Base SQLite: `data/evento.sqlite` (WAL). Fotos: `data/fotos/`. Respaldos: `data/backups/`.
- **Respaldo automático** de la base en `data/backups/respaldo-AAAAMMDD-HHMMSS…-FASE.sqlite` en cada cambio de fase o de categoría.
- **Restaurar un respaldo:** cierra el servidor, copia el archivo de respaldo sobre `data/evento.sqlite` y borra `data/evento.sqlite-wal` y `data/evento.sqlite-shm` si existen; vuelve a iniciar. También puedes exportar JSON/CSV desde el panel.
- Cada acción se guarda en SQLite antes de confirmarse; reiniciar el servidor en cualquier fase retoma el estado guardado.
- Las fotos y edades quedan **solo en el portátil**. El celular nunca recibe edades, grupos, respuestas ajenas ni conteos sin revelar. Las fotos se comprimen en el celular (JPEG máx. 1080 px, calidad 0.85, con miniatura de 256 px y orientación corregida).
- La carpeta `data/` está fuera de git.
- Al final del evento, usa *Borrar todo* o elimina `data/` si quieres dejar el portátil limpio.

## Estructura del proyecto

```
shared/     Tipos, constantes, reglas de puntos y protocolo Socket.IO (cliente y servidor)
server/     Fastify + Socket.IO + SQLite: config, db, logic, engine, realtime, bots, app, index, seed
web/        Cliente React/Vite/Tailwind (participantes y panel admin)
scripts/    setup.mjs (PIN/puertos), open-admin.mjs, cloudflare-tunnel.mjs, empaquetar.mjs
tools/      cloudflared.exe descargado (no va en git; sí en el ZIP del release)
tests/      Vitest (logic, engine, server, load) y E2E Playwright en tests/e2e/
docs/       PLAN.md, UI_BRIEF.md, UI_UX.md
*.bat       instalar.bat, iniciar.bat, iniciar-pruebas.bat, iniciar-con-internet.bat, cambiar-pin.bat
```

## Configuración por variables de entorno (opcional)

| Variable | Uso |
| --- | --- |
| `PORT` | Puerto HTTP (por defecto `3000`, o el de `data/config.json`) |
| `HOST` | Interfaz de escucha (por defecto `0.0.0.0`) |
| `DATA_DIR` | Carpeta de datos (por defecto `data/` o `data/pruebas/`) |
| `ADMIN_PIN` | Fuerza el PIN del panel (tiene prioridad sobre `config.json`) |
| `TEST_MODE=1` | Modo prueba (equivale a `--test`) |
| `PLAYWRIGHT_EXECUTABLE_PATH` | Chromium alternativo para E2E |
| `E2E_PORT` / `E2E_ADMIN_PIN` | Puerto y PIN del servidor de pruebas E2E (por defecto `3199` / `2468`) |
| `CLOUDFLARE_TUNNEL_TOKEN` | Token de un túnel nombrado de Cloudflare (opcional; si falta usa túnel rápido) |
| `CLOUDFLARE_PUBLIC_URL` | URL pública del túnel nombrado para mostrarla en el panel (opcional) |
| `CLOUDFLARED_PATH` | Ruta alternativa a `cloudflared.exe` (opcional) |

## Pruebas

- **Tipado y build:** `npx tsc --noEmit` y `npm run build`
- **Unitarias, integración y carga (Vitest):** `npm test`
  - `tests/logic.test.ts` — reglas de puntos, cortes y desempate
  - `tests/engine.test.ts` — flujo de estados, permisos y bots
  - `tests/server.test.ts` — HTTP, Socket.IO, recuperación y expulsión
  - `tests/load.test.ts` — 50 clientes simulados
- **End-to-End (Playwright):** `npm run test:e2e`
  - Configurado en `playwright.config.ts` con un servidor dedicado (`tests/e2e/serve.ts`) en el puerto `3199`, datos temporales y seed reducido de 3 categorías (`todos`, `jovenes`, `mayores`).
  - Requiere `npm run build` previo para servir el frontend compilado (`dist/`).
  - Si la revisión exacta de Chromium de Playwright no está descargada, la configuración reutiliza automáticamente el Chromium más reciente en `%LOCALAPPDATA%\ms-playwright` (o la ruta en `PLAYWRIGHT_EXECUTABLE_PATH`).
- **Desarrollo con recarga:** `npm run dev` (servidor en `3000` y Vite en `5173`).

## Documentación

- [`docs/PLAN.md`](docs/PLAN.md) — plan original y reglas del juego.
- [`DECISIONES.md`](DECISIONES.md) — decisiones tomadas donde el plan dejaba margen.
- [`MANUAL.md`](MANUAL.md) — guía paso a paso para el día del evento.
- [`docs/UI_UX.md`](docs/UI_UX.md) — sistema visual y pantallas.
