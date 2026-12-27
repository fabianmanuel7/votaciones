# Diseño UI/UX — Premiación en la Finca

Resumen del sistema visual, flujos y decisiones de interfaz implementados en `web/src`.

## Estética y sistema de diseño

- **Tema gala oscura y dorada** sin recursos remotos:
  - Fondo obsidiana `#0b0810` con gradientes radiales vino y brillos dorados sutiles en CSS puro (`.gala-backdrop`).
  - Acentos dorados `#e8c36a` / `#f6dc9a`, superficies translúcidas tipo terciopelo, texto blanco cálido `#f8f2e6` y arena `#c9bb9f` para alto contraste en exteriores.
  - Tipografía local con `@fontsource/cinzel` para títulos y `@fontsource/manrope` para cuerpo, importadas en `web/src/main.tsx`.
- **Móvil primero (360 px)**:
  - Sin scroll horizontal (`overflow-x: clip`), `viewport-fit=cover` y padding de áreas seguras (`safe-top` / `safe-bottom`).
  - Botones y controles interactivos de mínimo `48 px` de alto.
  - Anillo de foco visible de alto contraste (`#f6dc9a`).
- **Animaciones y accesibilidad**:
  - Solo `transform` y `opacity` con `motion`, envuelto en `<MotionConfig reducedMotion="user">`.
  - `@media (prefers-reduced-motion: reduce)` en CSS y respeto en `canvas-confetti` y `FinalRevealedScreen`.
  - Sin sonido y sin depender de vibración.
  - Modales accesibles (`role="dialog"`, `aria-modal`, `aria-labelledby`, cierre con `Escape`).

## Compatibilidad con HTTP en red local

- No se usan `getUserMedia`, `crypto.randomUUID`, Wake Lock, service workers ni Clipboard API.
- Fotos con `<input type="file" accept="image/*" capture="user">`, decodificación con `createImageBitmap(..., { imageOrientation: 'from-image' })` y fallback a `HTMLImageElement`. Compresión en canvas a JPEG de lado máximo `1080 px` (calidad `0.85`) y miniatura de `256 px` (calidad `0.85`), con mensajes claros en español si el navegador no soporta HEIC.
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
1. **Bienvenida / Registro**: un dato por paso (nombre → edad → foto con vista previa circular y opción de repetir). Manejo de `409 NAME_TAKEN`, `400` y `429`.
2. **Recuperación**: lista buscable de participantes activos ("Ya estaba jugando"), persiste `vot_recovery_name` para reenviar al reconectar.
3. **Lobby**: contador y grid de avatares con entrada elástica.
4. **Encuesta**: categorías una a una con barra de progreso, buscador, badge "Nuevo", tres puestos de podio (`5 / 3 / 1` pts), borrador local en `localStorage`, edición de categorías ya enviadas y pantalla de espera grupal.
5. **Revisión y votación cerrada**: pantallas de suspenso.
6. **Presentación y votación final**: entrada escalonada de finalistas en orden del servidor, boleta con modal de confirmación irreversible, "Voto registrado" y "Esta vez te toca esperar" sin mencionar edades ni grupos.
7. **Desempate**: botón gigante con `pointerdown` (`isPrimary` únicamente), envío por lotes cada `200 ms` con `seq` incremental por intento y barras en vivo para espectadores; ruleta local sincronizada con `rouletteEndsAt`; estado `resolved` en suspenso sin revelar ganador.
8. **Revelación y galería final**: suspenso breve, ganador(es) ampliados, método, barras de votos, resumen de desempate, confeti y galería final.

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
