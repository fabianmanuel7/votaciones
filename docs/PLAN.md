# Plan de desarrollo: app de premiación en la finca

27 dic 2026 · @Fabian Martinez

App web local y sin internet para que unas 20 personas o más se registren con foto, nominen en una encuesta y elijan en vivo a los ganadores de cada categoría, todas sincronizadas desde su celular.

## Objetivo y reglas para el agente

Construye una app web móvil, en español, que corra en un portátil Windows conectado a un router sin internet. Los participantes entran escaneando un QR.

1. Desarrolla por fases, en orden. No avances sin cumplir los criterios de aceptación de la fase actual.
2. Nada puede depender de internet al ejecutar: sin CDN, sin Google Fonts, sin APIs externas.
3. El servidor es la única fuente de verdad. El celular solo muestra el estado y envía acciones.
4. Usa la versión LTS vigente de Node y versiones estables de las librerías. Verifícalas al instalar.
5. Si algo no está definido aquí, elige lo más simple, anótalo en `DECISIONES.md` y avisa al dueño del proyecto.

## Decisiones y suposiciones

Las filas marcadas como suposición las puede cambiar el dueño del proyecto antes de empezar.

| Tema | Regla | Origen |
| --- | --- | --- |
| Edad | Cada quien escribe su edad exacta. El grupo (25 o menos, 26 o más) se calcula en el servidor y no se muestra a los participantes | Confirmado |
| Encuesta por grupo | Todos nominan en todas las categorías. En las categorías de un grupo, solo ese grupo vota en la final | Confirmado |
| Quién puede ser nominado | Cualquiera, también en categorías de un grupo. Configurable por categoría | Suposición |
| Encuesta | 3 personas distintas, obligatorio, se permite elegirse. Puntos 5, 3 y 1 | Confirmado |
| Ritmo de la encuesta | Empiezan todos a la vez y cada uno avanza a su ritmo. Puede corregir hasta que el admin la cierre | Suposición |
| Final | Un voto por persona, sincronizada categoría por categoría. El conteo se revela al final | Confirmado |
| Voto final | Se confirma y no se puede cambiar. Se permite votar por sí mismo | Suposición |
| Finalistas | 6 por categoría, configurable | Suposición |
| Desempate | Batalla de toques entre los equipos de votantes | Confirmado |
| Llegadas tarde | Pueden entrar en cualquier momento | Confirmado |
| Pantallas | Todo se ve en el celular. La pantalla gigante queda fuera de la primera versión | Confirmado |
| Categorías | 14 iniciales, editables desde el panel antes de empezar la encuesta | Suposición |

## Flujo, estados y control del administrador

Solo el administrador cambia de fase. El servidor guarda el estado actual y lo envía a todos.

| Estado | Qué ve el participante | Botón principal del admin |
| --- | --- | --- |
| `LOBBY` | Registro y luego sala de espera con las fotos de quienes llegan | Empezar encuesta |
| `ENCUESTA` | Categorías una por una y al final espera | Cerrar encuesta |
| `REVISION` | Pantalla de suspenso | Empezar la premiación |
| `FINAL.PRESENTACION` | Nombre de la categoría y nominados | Abrir votación |
| `FINAL.VOTANDO` | Boleta, o espera si su grupo no vota | Cerrar votación |
| `FINAL.CERRADA` | Suspenso | Revelar ganador, o iniciar desempate |
| `FINAL.DESEMPATE` | Equipos, cuenta regresiva y botón de toques | Lanzar, repetir o sortear |
| `FINAL.REVELADO` | Ganador, conteo y confeti | Siguiente categoría |
| `FIN` | Galería de ganadores | Exportar |

### Panel del administrador

- Ruta `/admin`, protegida con un PIN que se define al instalar. Funciona en el portátil o en un celular.
- Muestra el estado actual, el siguiente paso, cuántos han terminado o votado y quién falta, con su conexión.
- El admin puede participar como jugador, así que el panel no muestra puntos ni votos antes de revelar.
- Permite renombrar, quitar o recuperar participantes, y corregir una edad mal escrita.
- Muestra el QR de la dirección de la app y, si se llenan la red y la clave, un QR para conectarse al WiFi. Ambos se generan localmente.

### Echar hacia atrás

Cada retroceso pide confirmación y nunca borra datos: los votos anulados quedan archivados.

| Acción | Efecto |
| --- | --- |
| Volver al lobby | Conserva las respuestas de la encuesta |
| Reabrir encuesta | Recalcula finalistas solo de las categorías sin jugar |
| Cancelar votación | Vuelve a la presentación y archiva la ronda |
| Reabrir votación | Antes de revelar, conserva los votos ya hechos |
| Repetir categoría | Archiva votos y ganador, y empieza una ronda nueva |
| Saltar o ir a otra categoría | Deja la saltada como pendiente |

## Reglas del juego

### Registro

- Nombre único (si se repite, pedir apodo), edad entera y foto obligatoria.
- La foto se toma con `<input type="file" accept="image/*" capture="user">`, con vista previa y opción de repetir.
- El celular corrige la orientación y comprime antes de subir: JPEG de 1080 px de lado máximo con calidad 0.85, y miniatura de 256 px.

### Encuesta y puntos

- La lista de candidatos son los participantes activos, con foto, nombre y buscador. Se actualiza en vivo.
- Cada categoría pide top 1, top 2 y top 3. Valen 5, 3 y 1 puntos.
- Quien llega tarde con la encuesta abierta aparece marcado como “nuevo”. Quien ya terminó puede volver a editar.
- Quien llega después de cerrarla no puede ser nominado, pero sí vota en la final.
- El admin puede cerrar aunque falte gente. Cuentan las categorías ya enviadas.

### Finalistas

1. Ordenar por puntos, luego por cantidad de top 1 y luego de top 2.
2. Tomar los primeros 6 con al menos 1 punto.
3. Si siguen empatados en el corte, incluir a los empatados hasta un máximo de 8. Si aún sobran, sortear entre ellos.
4. Si hay un solo nominado, gana directo. Si no hay ninguno, saltar la categoría.

En la revisión el admin ve los nombres sin puntos y puede ajustar la lista. La boleta muestra a los finalistas en orden aleatorio, igual para todos.

### Votación final

- Vota quien pertenezca al grupo de la categoría. Los demás ven “Esta vez te toca esperar”, sin mencionar edades.
- El admin ve cuántos han votado y decide cuándo cerrar.
- Al revelar, todos ven el ganador y el conteo, incluido el grupo que no votó.

### Desempate por toques

Se activa cuando dos o más finalistas comparten el primer lugar.

1. Cada empatado tiene un equipo: quienes votaron por él. Los demás miran las barras en vivo.
2. El admin ve cuántos de cada equipo están conectados y lanza la batalla.
3. Cuenta regresiva de 3 s y luego 10 s tocando un botón grande.
4. Puntaje del equipo: toques totales divididos entre sus miembros conectados al empezar. Así una desconexión no castiga.
5. El servidor solo acepta toques dentro de la ventana, máximo 15 por segundo por celular. Contar un solo dedo (`pointerdown` con `isPrimary`).
6. Si vuelven a empatar, se repite una vez. Luego se sortea con animación de ruleta. El admin también puede declarar ganadores compartidos.

## Pantallas y diseño visual

El estilo es de gala de premios: fondo oscuro, acentos dorados, fotos grandes y animaciones festivas. Se diseña primero para un celular vertical de 360 px.

| Pantalla | Contenido y animación |
| --- | --- |
| Bienvenida y registro | Un dato por paso: nombre, edad, foto |
| Lobby | Avatares que aparecen con rebote y contador de llegados |
| Encuesta | Barra de progreso, cuadrícula de fotos y tres puestos de podio |
| Espera | Avance del grupo sin mostrar respuestas |
| Presentación | Tarjeta de categoría y nominados que entran uno a uno |
| Boleta | Tarjetas grandes, selección y confirmación |
| Desempate | Equipos enfrentados, cuenta regresiva, botón gigante y barras en vivo |
| Revelación | Suspenso, ganador ampliado, conteo y confeti |
| Final | Galería de premios con foto de cada ganador |
| Reconectando | Aviso visible encima de cualquier pantalla |

- Botones de mínimo 48 px y buen contraste, porque habrá luz de exterior.
- Animaciones con `transform` y `opacity` para que corran en celulares modestos. Respetar “reducir movimiento”.
- Sin sonido por defecto. No depender de la vibración, que no funciona en iPhone.

## Arquitectura, datos y tiempo real

Un solo proceso Node sirve la página, las fotos y los WebSockets.

| Parte | Elección |
| --- | --- |
| Lenguaje | TypeScript en cliente y servidor, con tipos compartidos |
| Servidor | Fastify y Socket.IO, validando entradas con zod |
| Datos | SQLite con `better-sqlite3` en modo WAL, fotos en `data/fotos/` |
| Cliente | React, Vite y Tailwind compilado |
| Extras | Motion, canvas-confetti, `qrcode`, fuentes locales |
| Pruebas | Vitest y Playwright |

Carpetas: `server/`, `web/`, `shared/`, `scripts/`, `data/` (fuera de git).

### Modelo de datos

| Tabla | Campos principales |
| --- | --- |
| `participant` | id, token\_hash, name, age, photo, thumb, joined\_at, active, is\_bot |
| `category` | id, name, voters (todos, jovenes, mayores), nominees, position, finalists\_count, enabled |
| `survey_pick` | voter\_id, category\_id, rank, picked\_id. Único por puesto y por persona elegida |
| `finalist` | category\_id, participant\_id, position, source |
| `vote` | category\_id, round, voter\_id, choice\_id. Único por categoría, ronda y votante |
| `tiebreak_score` | category\_id, round, attempt, voter\_id, team\_id, taps |
| `winner` | category\_id, round, participant\_id, method |
| `game_state` | phase, category\_id, round, version |
| `event_log` | fecha, actor, acción, detalle |

### Comunicación

Ante cualquier cambio, el servidor envía a cada persona una foto completa del estado con número de versión. El cliente la reemplaza entera. Con este tamaño de grupo es más robusto que enviar cambios parciales.

| Canal | Mensajes |
| --- | --- |
| HTTP | `POST /api/register` (multipart), `GET /api/photos/:id`, `POST /api/admin/login`, `GET /api/admin/export` |
| Cliente a servidor | `session:hello`, `survey:submit`, `vote:cast`, `tiebreak:taps` (lotes cada 200 ms), `admin:command` |
| Servidor a cliente | `state:snapshot`, `tiebreak:progress` |

- Todo envío tiene confirmación y se puede reintentar sin duplicar.
- `admin:command` incluye la versión esperada, para que un doble toque no salte dos fases.
- El estado de un participante nunca incluye edades, grupos, respuestas ajenas ni conteos sin revelar.
- Para sincronizar la cuenta regresiva, el cliente estima el desfase de reloj con varios pings y el servidor envía la hora de inicio.

## Persistencia, reconexión y red local

Reiniciar el servidor o bloquear un celular no puede perder nada.

### Persistencia y reconexión

- Cada acción se guarda en SQLite antes de confirmarla. Al arrancar, el servidor retoma el estado guardado.
- Al registrarse, el celular recibe un token (con `crypto.randomBytes`) y lo guarda en `localStorage` y en una cookie.
- Al volver a la pestaña (`visibilitychange`) o recuperar la red, se reconecta y pide el estado completo.
- Las respuestas sin enviar quedan como borrador en el celular.
- Si se pierde el token, la persona elige “Ya estaba jugando”, selecciona su nombre y el admin lo aprueba.
- Copia automática de la base en `data/backups/` en cada cambio de fase.

### Límites de usar HTTP en red local

La app corre en `http://IP:3000`, que el navegador no considera un contexto seguro.

- No usar `getUserMedia`, `crypto.randomUUID`, Wake Lock, service workers ni la API del portapapeles en el cliente.
- La pantalla se apagará durante las esperas: la reconexión tiene que ser rápida e invisible.

### Red y Windows

- El servidor escucha en `0.0.0.0` y el puerto es configurable.
- Fijar la IP del portátil en el router. Si cambia, los celulares pierden la sesión guardada.
- Si hay varios adaptadores de red, el panel deja elegir la IP que va en el QR.
- `instalar.bat` se corre en casa con internet. `iniciar.bat` funciona sin internet, muestra la dirección y abre el panel.
- Documentar en el `README`: red marcada como privada, permiso en el firewall, suspensión desactivada y aislamiento de clientes apagado en el router.

### Privacidad

Hay fotos y edades, posiblemente de menores. Todo queda en el portátil, y el panel tiene un botón “Borrar todo” con doble confirmación. El PIN limita los intentos fallidos.

## Fases de desarrollo y pruebas

Cada fase termina con algo que el dueño puede probar en celulares reales.

| Fase | Entrega | Se acepta cuando |
| --- | --- | --- |
| 0. Base | Proyecto, servidor, scripts `.bat` y QR | Un celular abre la página por QR con el router sin internet |
| 1. Registro | Formulario, foto, lobby y sesión | iPhone y Android suben foto derecha, y al recargar siguen dentro |
| 2. Panel y estados | PIN, avanzar, retroceder, participantes y bots | Todos cambian de pantalla en menos de 1 s y el estado sobrevive a un reinicio |
| 3. Encuesta | Nominaciones, puntos, finalistas y editor de categorías | Las pruebas unitarias de puntos y cortes pasan |
| 4. Final | Presentación, boleta, cierre y revelación | Solo vota el grupo permitido y nadie ve conteos antes |
| 5. Desempate | Equipos, toques y sorteo | Funciona con 2 y 3 empatados, y con un jugador desconectado |
| 6. Pulido | Animaciones, galería y exportación | Fluido en un celular de gama baja |
| 7. Ensayo | Prueba de carga y manual en español | 50 clientes simulados completan el juego sin errores |

### Modo de prueba

- El panel crea y borra usuarios falsos que registran, nominan y votan solos.
- Permite forzar un empate para ensayar el desempate.
- Usa una base de datos aparte, para no mezclar el ensayo con el evento.

### Casos que hay que probar

- Bloquear el celular durante una votación y volver.
- Apagar y encender el servidor a mitad de una categoría.
- Doble toque en votar y en los botones del admin.
- Entrar tarde en cada fase.
- Foto HEIC de iPhone y foto muy pesada.

## Guía para el día del evento

Haz un ensayo completo en casa antes, con el router desconectado de internet y varios celulares.

- [ ] Instalar todo en casa y correr `iniciar.bat` una vez sin internet.
- [ ] Llevar portátil, cargador, router, extensión eléctrica y uno o dos cargadores de celular.
- [ ] Poner el router en un punto central y alto, y probar la señal donde estará la gente.
- [ ] Desactivar la suspensión del portátil.
- [ ] Borrar los datos de prueba antes de empezar.
- [ ] Mostrar el QR del WiFi y después el de la app. Se pueden imprimir.
- [ ] Pedir que acepten “seguir conectado sin internet”. Si la página no carga, apagar los datos móviles.

## Categorías iniciales

Son aptas para todas las edades. Se cargan desde un archivo semilla y se editan en el panel.

| Categoría | Vota en la final |
| --- | --- |
| Crack del basket | Todos |
| Alma de la fiesta | Todos |
| Rey o reina de la pista de baile | Todos |
| Comediante del año | Todos |
| Primero en quedarse dormido | Todos |
| Chef de la finca | Todos |
| Siempre llega tarde | Todos |
| Competitivo nivel final del mundo | Todos |
| Futura estrella viral | Jóvenes (25 o menos) |
| Pegado al celular | Jóvenes (25 o menos) |
| Drama del año | Jóvenes (25 o menos) |
| Las mejores historias | Mayores (26 o más) |
| Consejero oficial | Mayores (26 o más) |
| DJ de la vieja guardia | Mayores (26 o más) |
