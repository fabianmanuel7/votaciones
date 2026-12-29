# Diseño UI/UX — Premiación en la Finca

Resumen del sistema visual, flujos y decisiones de interfaz implementados en `web/src`.

## Estética y sistema de diseño

- **Tema "Cartel de feria"**, sin recursos remotos:
  - Fondo negro, texto blanco y tres tintas planas: amarillo `#ffe600`, cian `#00c2ff` y rosa `#ff2e88`. Sin degradados ni brillos.
  - Tipografía local con `@fontsource/anton` para títulos, nombres y botones principales, y `@fontsource/archivo` para el texto.
  - Las fotos son las protagonistas: encuesta en cuadrícula de 4 columnas, boleta en filas con foto a sangre y revelación con foto enmarcada sobre rayos.
  - Los puestos 1º, 2º y 3º de la encuesta se distinguen por color (amarillo, cian, rosa) y número.
  - Los nombres `gold`, `wine` y `velvet` de `index.css` se conservan como tokens aunque los colores cambiaron.
- **Móvil primero (360 px)**:
  - Sin scroll horizontal (`overflow-x: clip`), `viewport-fit=cover` y padding de áreas seguras (`safe-top` / `safe-bottom`).
  - Botones y controles interactivos de mínimo `48 px` de alto.
  - Anillo de foco visible de alto contraste (`#00c2ff`).
- **Animaciones y accesibilidad**:
  - Solo `transform` y `opacity` con `motion`, envuelto en `<MotionConfig reducedMotion="user">`.
  - `@media (prefers-reduced-motion: reduce)` en CSS y respeto en `canvas-confetti` y `FinalRevealedScreen`.
  - El único sonido es el cántico de victoria (en el equipo del admin; en el celular solo con botón). Sin depender de vibración.
  - Modales accesibles (`role="dialog"`, `aria-modal`, `aria-labelledby`, cierre con `Escape`).

## Compatibilidad con HTTP en red local

- No se usan `getUserMedia`, `crypto.randomUUID`, Wake Lock, service workers ni Clipboard API.
- Fotos con `<input type="file" accept="image/*" capture="user">`, decodificación con `createImageBitmap(..., { imageOrientation: 'from-image' })` y fallback a `HTMLImageElement`. Después se recorta en un cuadro con óvalo guía (arrastrar, pellizcar o control “Acercar”). Compresión en canvas a JPEG de lado máximo `1080 px` (calidad `0.85`) y miniatura de `256 px` (calidad `0.85`), con mensajes claros en español si el navegador no soporta HEIC.
- Cántico: `<input type="file" accept="video/*" capture="user">` abre la cámara; el servidor extrae el audio a MP3.
- IDs locales generados con timestamp + `Math.random()`.

## Privacidad y contrato en vivo

- **Participantes**: nunca ven edades, grupos de votación, respuestas ajenas, conteos antes de revelar ni identidades de miembros en equipos de desempate.
- **Desempate (`FINAL.DESEMPATE`)**: ajustado para no leer `team.memberIds`. Muestra únicamente tarjetas de los finalistas empatados y resalta `Tu equipo` cuando `snapshot.tiebreak.myTeamId` coincide.
- **Enrutamiento**: `/admin*` abre el panel de administración; cualquier otra ruta abre la app del participante.
- **Reconexión y reloj**:
  - `ConnectionBanner` fijo "Reconectando…" encima de cualquier pantalla sin bloquear acciones críticas.
  - Al conectar, reconectar, volver a la pestaña (`visibilitychange`) o recuperar red (`online`), emite `session:hello` con `vot_token` y `vot_admin_token`.
  - Sincronización de reloj con 5 muestras `time:ping`, usando la muestra de menor RTT para los conteos regresivos de desempate.

## Flujos clave

### Participante
1. **Bienvenida / Registro**: un dato por paso (nombre → edad → foto con recorte → cántico opcional). Manejo de `409 NAME_TAKEN`, `400` y `429`.
2. **Recuperación**: lista buscable de participantes activos ("Ya estaba jugando"), persiste `vot_recovery_name` para reenviar al reconectar.
3. **Lobby**: contador y grid de avatares con entrada elástica.
4. **Encuesta**: categorías una a una con contador, buscador desplegable, badge "Nuevo" (la propia persona no aparece), tres puestos de podio (`5 / 3 / 1` pts), borrador local en `localStorage`, edición de categorías ya enviadas y pantalla de espera grupal.
   - En lobby y esperas hay un juego opcional, “¿Quién es?”.
5. **Revisión y votación cerrada**: pantallas de suspenso.
6. **Presentación y votación final**: entrada escalonada de finalistas en orden del servidor, boleta en dos pasos (tocar a la persona y luego "Votar por …", irreversible), "Voto registrado" y "Esta vez te toca esperar" sin mencionar edades ni grupos.
7. **Desempate**: botón gigante con `pointerdown` (`isPrimary` únicamente), envío por lotes cada `200 ms` con `seq` incremental por intento y barras en vivo para espectadores; ruleta local sincronizada con `rouletteEndsAt`; estado `resolved` en suspenso sin revelar ganador.
8. **Revelación y galería final**: suspenso breve, ganador(es) ampliados, método, barras de votos, toques por jugador, confeti y galería final.

### Administración (`/admin`)
- Login con PIN (`POST /api/admin/login`), manejo de 401/429 y cierre de sesión.
- Pestañas limpias: **Control**, **Personas**, **Categorías**, **QR y red**.
- Botón primario dependiente de fase, `closedOutcome` y `tiebreak.status`. Todo comando envía `expectedVersion` y maneja `STALE_STATE` sin reintentos automáticos.
- Retrocesos y saltos de categoría siempre con modal de confirmación.
- Editor de finalistas en `REVISION` sin mostrar puntajes.
- Estadísticas de encuesta y votación en vivo sin filtrar votos en `FINAL.CERRADA`.
- QR local de URL de la app (con selector de IP) y QR local WiFi (`WIFI:T:...;S:...;P:...;;`) con estilos `@media print` limpios. La clave WiFi nunca se envía al servidor.
- Modo de prueba visible solo con `admin.testMode` (crear/borrar bots, forzar empate).
- "Borrar todo" con doble confirmación (escribir `BORRAR`).
