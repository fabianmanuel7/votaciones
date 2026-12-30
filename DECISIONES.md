# Decisiones del proyecto

Registro de las decisiones tomadas donde [`docs/PLAN.md`](docs/PLAN.md) dejaba margen o no definía el detalle, para que el dueño del proyecto las revise y cambie lo que quiera antes del evento.

## 1. Supuestos del plan

| Tema | Decisión |
| --- | --- |
| Nominados en categorías de grupo | Se dejó **“cualquiera puede ser nominado”** (`nominees: 'todos'`) para las 41 categorías semilla. El panel permite cambiar cada categoría a “solo los del grupo” mientras esté en `LOBBY`. |
| Edad válida | Entero de **1 a 120** años. El grupo se calcula en el servidor: `jóvenes` = 25 o menos, `mayores` = 26 o más; nunca se envía a los celulares. |
| Nombre | 1 a 32 caracteres (recortado); único sin distinguir mayúsculas ni espacios repetidos. Si está ocupado, el servidor lo rechaza y sugiere usar apodo. |
| Ritmo de la encuesta | Todos empiezan juntos y avanzan a su ritmo. Pueden editar una categoría ya enviada mientras la encuesta siga abierta. El borrador de cada categoría queda en el celular por si recarga o pierde la conexión. |
| Quién llega tarde | Se puede registrar en cualquier fase. En la encuesta abierta aparece marcado como **“nuevo”** (se unió después de `surveyStartedAt`). Quien llega con la encuesta cerrada queda con 0 puntos, no es nominable y no se le incluye en el cálculo de finalistas, pero **sí puede votar** en la final si su grupo aplica. |
| Finalistas por defecto | 6 por categoría, configurable entre **1 y 8** por categoría. El máximo absoluto de la regla de desempate también es 8. |
| Voto final | Un voto por persona, se confirma en dos pasos (tocar a la persona y luego el botón "Votar por …") y **no se puede cambiar**. Se puede votar por sí mismo. Si el envío se reintenta por red, el servidor responde con éxito sin duplicar (`already: true`). |
| Categorías | 41 semilla en `server/seed/categories.json` (todas con voto y nominación de “Todos”, 6 finalistas por defecto), con nombre y descripción editables solo en `LOBBY`; borrar una categoría también solo en `LOBBY`. |
| Nombres con doble género y descripciones | Los nombres «El / La …», «La / El …» o «El … / La …» muestran ambas formas siempre visibles y alternan el acento cada ~2,8 s (se desactiva con `prefers-reduced-motion`). El botón «?» abre la descripción de la categoría (máx. 300 caracteres) en las pantallas de participante y en la galería. Al migrar una base anterior, la columna `description` se añade vacía; para cargar las 41 categorías nuevas en una base existente hay que usar *Borrar todo* en el panel. |
| Idiomas y formato | Todo en español; fechas y horas se muestran con reloj local del celular, sincronizado con el servidor. |

## 2. Reglas de juego y bordes

- **Puntos de la encuesta:** top 1 = 5, top 2 = 3, top 3 = 1. Son 3 personas distintas (sin repetir en la misma categoría), obligatorio completar las tres para enviar. En la encuesta **nadie puede nominarse a sí mismo** (en el voto final sí). Por eso se necesitan al menos **4** participantes activos, y 4 nominables en cada categoría activa, para empezar.
- **Cálculo de finalistas:** orden por puntos → cantidad de top 1 → cantidad de top 2. Se toman los primeros `finalistsCount` con al menos 1 punto. Si hay empate en el corte, se sortea entre los empatados para llenar los cupos restantes sin superar nunca `finalistsCount` (tope absoluto 8; el editor manual del admin también respeta el cupo de la categoría). Los finalistas se recalculan al cerrar la encuesta solo en categorías sin jugar. En `FINAL.PRESENTACION` el admin los revela de uno en uno en los celulares con «Revelar finalista»; al agotarlos actúa «Abrir votación».
- **Categoría con un solo finalista:** al pulsar “Abrir votación” se declara ganador directo (`method: 'unico'`), se pasa a `FINAL.REVELADO` sin ronda de votación y sin conteos de votos. El conteo de la encuesta no se expone.
- **Categoría sin finalistas:** no se ofrece para jugar (se salta); si ninguna categoría tiene finalistas, “Empezar premiación” pasa directo a `FIN`. Si se abrió una votación y nadie votó (`closedOutcome: 'empty'`), el admin puede saltarla con “Siguiente categoría” desde `FINAL.CERRADA`.
- **Desempate:** se activa solo si hay **empate en el primer lugar** (2 o más finalistas con el máximo de votos). Los equipos son quienes votaron por cada finalista empatado; quien no votó por un empatado pero sí puede votar en la categoría puede unirse a un equipo; quien no puede votar en ella solo mira. El resto de finalistas no compite.
- **Puntaje del desempate:** `toques totales / miembros del equipo conectados al lanzar`. La base son quienes votaron por ese finalista; quien se unió después solo cuenta (en toques y en base) si **sube** el promedio del equipo, para que nadie pueda entrar al equipo rival a hundirlo. Los bots cuentan como conectados. Un equipo con **0 miembros conectados** obtiene puntaje 0 y no puede ganar por toques. Los miembros que se desconectan durante la batalla siguen en el denominador (no castigan al equipo). En el segundo intento la base se recalcula con los conectados en ese momento.
- **Límite de toques:** el servidor acepta toques solo dentro de la ventana (`startAt` a `endAt`), con un cubo de fichas de **15 toques por segundo por dispositivo** (capacidad 15, recarga continua). El cliente envía lotes cada 200 ms (máx. 5 toques por lote); el motor acepta hasta 50 por lote como tope defensivo. Antes de `startAt` el servidor acepta el lote con 0 toques contados. Solo se cuenta `pointerdown` con `isPrimary`.
- **Intentos de desempate:** máximo **2**. Si tras el primero sigue el empate, el admin puede “Repetir” (una vez). Tras el segundo empate el botón de repetir se deshabilita y quedan “Sortear” (ruleta de 3 s) o “Ganadores compartidos”. “Ganadores compartidos” está disponible en cuanto termina la batalla (también si no hubo empate, como salida manual). La ruleta elige un ganador uniforme entre los empatados con el RNG del servidor y lo guarda como `method: 'sorteo'`; no se revela hasta pulsar “Revelar”.
- **Métodos de victoria:** `unico` (único nominado), `votos` (ganador por votación), `desempate` (toques), `sorteo` (ruleta), `compartido` (varios ganadores).
- **Revelación:** `FINAL.CERRADA` con ganador único permite revelar directo. `FINAL.DESEMPATE` permite revelar cuando el desempate está `resolved` o `finished` sin empate. Los conteos de votos y los puntajes de desempate solo viajan al cliente en el snapshot de `FINAL.REVELADO`/`FIN`.
- **Retrocesos:** ninguno borra datos.
  - *Volver al lobby* está permitido desde cualquier fase distinta de `LOBBY` y conserva la encuesta, las respuestas y las categorías ya jugadas.
  - *Reabrir encuesta* (desde `REVISION` o `FINAL.PRESENTACION`) vuelve a `ENCUESTA` y recalcula finalistas solo en las categorías sin jugar.
  - *Cancelar votación* (desde `FINAL.VOTANDO`) vuelve a `FINAL.PRESENTACION` y archiva la ronda de votos.
  - *Reabrir votación* (desde `FINAL.CERRADA`) vuelve a `FINAL.VOTANDO` sin archivar los votos de la ronda.
  - *Repetir categoría* (desde `FINAL.REVELADO`) archiva votos y ganador e inicia una ronda nueva de la misma categoría.
  - *Ir a otra categoría* (desde `FINAL.PRESENTACION`, `FINAL.REVELADO` o `FIN`) deja la actual pendiente; nunca ofrece la categoría actual.

## 3. Tiempo real y contrato

- **Snapshots completos:** cada cambio de estado incrementa `version` y el servidor envía `state:snapshot` a cada conexión, con la vista pública o la vista de admin según la sesión. El cliente reemplaza el estado entero. No hay parches incrementales.
- **`admin:command`:** incluye `expectedVersion`; si no coincide con la versión actual el servidor responde `STALE_STATE` para evitar que un doble toque salte dos fases. Los botones del panel se bloquean mientras haya un comando en vuelo.
- **Ack y reintentos:** todos los mensajes cliente→servidor tienen confirmación (`ack`). `survey:submit` y `vote:cast` son idempotentes por diseño (clave única por votante/categoría y por categoría/ronda/votante).
- **Toques:** cada lote lleva un `seq` por conexión; el servidor ignora lotes repetidos o fuera de orden. Códigos de error: `TAPS_CLOSED`, `STALE_TIEBREAK`, `INVALID_PHASE`, `NOT_TEAM_MEMBER`, `NOT_REGISTERED`.
- **Presencia:** se marca conectado al participante con al menos un socket identificado. El servidor mantiene la sala de recuperación para avisar al admin cuando alguien pide recuperar su sesión.
- **Reloj:** el cliente estima el desfase con varios pings y el servidor envía `serverTime`, `startAt`, `endAt`, `launchAt` y `rouletteEndsAt` en el snapshot para que la cuenta regresiva y las barras sean iguales en todos.
- **Privacidad del desempate (pendiente de decidir):** el snapshot público incluye `rosters` (nombre y foto de los miembros de cada equipo) y la pantalla los muestra; al revelar se ven además los toques de cada persona. Como los equipos se arman con los votos, **esto deja ver quién votó por quién**. Si se quiere voto secreto, hay que quitar `rosters` del snapshot y de la pantalla.
- **Privacidad general:** los participantes nunca reciben edades, grupos, respuestas ajenas, conteos de votos sin revelar ni el `admin` snapshot (salvo sesión admin).

## 4. Persistencia, seguridad y sesiones

- **Base de datos:** un archivo SQLite (`data/evento.sqlite`) en modo WAL. Las tablas usan `archived` en votos, ganadores y puntajes de desempate para conservar el historial de rondas canceladas o repetidas. `game_state.data` guarda un JSON con `surveyStartedAt`, el orden aleatorio de la boleta (`currentBallot`) y el estado del desempate.
- **Respaldos:** copia de la base con la API de backup de SQLite en `data/backups/` en cada cambio de fase o de categoría; no bloquea la respuesta (cola de respaldos en segundo plano). “Borrar todo” elimina también fotos y respaldos anteriores.
- **Tokens:** `crypto.randomBytes(32)`; en la base solo se guarda el hash SHA-256. Participante: cookie `vot_token` (HttpOnly, 60 días) y `localStorage` para reenviar en `session:hello`. Admin: cookie `vot_admin` y/o `Authorization: Bearer` (24 h).
- **Recuperación de sesión:** si alguien perdió el token, elige “Ya estaba jugando”, selecciona su nombre y el admin aprueba o rechaza. Al aprobar, el token anterior queda inválido y se expulsa su conexión (`session:kicked`).
- **PIN del admin:** hash SHA-256 en `data/config.json` (`adminPinHash`), por defecto `2468` si nunca se configuró. Se puede forzar con `ADMIN_PIN`. Tras 5 fallos desde la misma IP se bloquea 1 minuto; cada fallo adicional duplica el bloqueo hasta un máximo de 15 minutos.
- **Fotos:** el cliente corrige orientación con `createImageBitmap`/canvas (sin `getUserMedia`) y sube JPEG ≤ 1080 px (calidad 0.85) y miniatura ≤ 256 px; el servidor acepta JPEG/PNG/WebP hasta 8 MB por archivo, sirve las fotos por `GET /api/photos/:id` con nombre aleatorio y sin exponer rutas del disco. Las fotos de bots son SVG locales en `data/fotos/`.
- **Cántico de victoria:** opcional, máximo 3,5 s. Como la app corre en `http://IP`, el celular no deja grabar con el micrófono desde la página: el botón abre la cámara y se graba un video (también se puede elegir un archivo guardado, hasta 80 MB). El servidor extrae el sonido y lo convierte a MP3 mono nivelado con `ffmpeg-static`, para que suene en cualquier equipo. Al revelar suena solo en el **equipo del admin** (conectarlo a un parlante); los celulares tienen un botón.
- **Recorte de foto:** después de tomarla se arrastra y se acerca dentro de un cuadro con un óvalo guía.
- **Esperas:** “¿Quién es?” (adivinar de quién es una foto muy ampliada) en el lobby, al terminar la encuesta, en las pantallas de suspenso y al haber votado. No suma puntos; el récord queda en el celular.
- **Imagen de recuerdo:** la galería final genera en el celular un cartel con todos los ganadores.
- **Borrado total:** botón “Borrar todo” con doble confirmación; expulsa a todos, elimina fotos y respaldos, reinicia el juego y deja solo las 41 categorías semilla con sus descripciones.

## 5. Operación en Windows y scripts

- **Node 24 LTS** (`.nvmrc` = 24, `engines` ≥ 24). Dependencias fijadas con versiones estables verificadas al instalar; `package-lock.json` versionado.
- **`instalar.bat`** hace `npm install`, `npm run build` y pide el PIN dos veces; requiere internet. **`iniciar.bat`** y **`iniciar-pruebas.bat`** no requieren internet: abren el servidor en una ventana nueva con `tsx server/index.ts [--test]` y otro proceso espera a `/api/health`, imprime las URLs y abre `/admin` en el navegador predeterminado.
- **Puertos:** evento real `3000` (`data/config.json`), modo prueba `3100` (`data/pruebas/config.json`). `PORT` tiene prioridad. `iniciar-pruebas.bat` usa una base y configuración propias para no mezclar el ensayo con el evento.
- **Red:** el servidor escucha en `0.0.0.0`. La IP que va en el QR se elige en el panel entre las interfaces IPv4 no internas detectadas en el servidor; el QR se genera en el navegador con la librería `qrcode`, igual que el QR de WiFi (`WIFI:T:...`), que nunca se envía al servidor.
- **Internet opcional (Cloudflare Tunnel):** el modo normal es offline con el router. Si hay internet, `iniciar-con-internet.bat` levanta el servidor local y un túnel de Cloudflare (`cloudflared` incluido en el ZIP del release) hacia `localhost`; por defecto usa túnel rápido (URL `trycloudflare.com` aleatoria) y admite túnel nombrado con token. El túnel solo publica el mismo servidor local; `trustProxy: 'loopback'` permite que el bloqueo de PIN use la IP real del visitante y el panel lee `data/tunel.json` para ofrecer el QR público. El release de GitHub es un ZIP con `dist/`, `node_modules/` y `cloudflared.exe` para instalar sin internet.
- **Fuentes:** `@fontsource/anton` y `@fontsource/archivo` empaquetadas por Vite; sin peticiones externas.
- **Sin APIs de contexto seguro:** no se usan `getUserMedia`, `crypto.randomUUID`, Wake Lock, service workers ni portapapeles, porque la app corre en `http://IP` y no en HTTPS.
- **Arranque y apagado:** `SIGINT`/`SIGTERM` cierran ordenadamente; el estado se guarda antes de confirmar cada acción, así que un reinicio en cualquier fase retoma el juego.

## 6. Decisiones de pruebas

- **Vitest** corre los archivos de prueba en serie (`fileParallelism: false`) porque comparten timers reales y puertos; `tests/helpers.ts` usa timings cortos (cuenta regresiva 40 ms, ventana de toques 140 ms, ruleta 50 ms) y bots rápidos.
- **Prueba de carga:** `tests/load.test.ts` simula **50 clientes** (registro HTTP con foto, conexión Socket.IO, encuesta en 3 categorías, 3 finales con votación, revelación y galería) contra una app real en puerto efímero; tarda ~17 s.
- **E2E (Playwright):** servidor dedicado en `tests/e2e/serve.ts` (puerto `3199`, directorio temporal, seed de 3 categorías para cubrir los tres grupos, `testMode`, bots activos, build real de `dist/`). La configuración reutiliza automáticamente el Chromium más reciente de `%LOCALAPPDATA%\ms-playwright` si falta la revisión exacta que espera Playwright, o usa `PLAYWRIGHT_EXECUTABLE_PATH`; no descarga nada en tiempo de ejecución.
- **E2E cubre:** registro móvil con foto recortada y persistencia tras recargar; PIN incorrecto/correcto y creación de bots; encuesta completa de 3 categorías; votación con confirmación, empate forzado, desempate con cuenta regresiva/toques/barras y revelación; segunda categoría con voto; tercera categoría no elegible con mensaje de espera sin filtrar edades/grupos; galería final, exportación y cero errores de consola. El camino “espectador” vs. “equipo” en el desempate depende del voto aleatorio de los bots y la prueba acepta ambos.
- **No cubierto en E2E (sí en Vitest):** recuperación de sesión desde el navegador, “Borrar todo” desde el panel, reinicio del servidor a mitad de categoría y carga de fotos HEIC reales de iPhone.

## 7. Avisos para el dueño del proyecto

- El PIN por defecto es **`2468`**; si no ejecutaste `instalar.bat` o `npm run setup`, cámbialo antes del evento con `npm run setup -- --pin <PIN>` o la variable `ADMIN_PIN`.
- En `instalar.bat`, `npm run build` ejecuta `vite build && tsc --noEmit`; si el antivirus bloquea `better-sqlite3` (módulo nativo), permite la carpeta del proyecto o reinstala con `npm rebuild better-sqlite3`.
- La prueba E2E necesita el `dist/` compilado (`npm run build`); si se cambia el frontend hay que recompilar antes de `npm run test:e2e`.
- Las fotos HEIC de iPhone dependen de que el navegador sepa decodificarlas al elegirlas en `<input type="file" accept="image/*" capture="user">`; el cliente convierte a JPEG en canvas. Conviene probar con un iPhone real en el ensayo (ver `MANUAL.md`).
