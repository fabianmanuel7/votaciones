# Manual del evento: Premiación en la Finca

Guía práctica para el día de la premiación. Léela completa antes, haz al menos un ensayo completo en casa (con el router desconectado de internet y varios celulares) y ten este archivo a mano.

---

## 1. Una semana antes (en casa, con internet)

1. Instala **Node.js 24 LTS** en el portátil del evento.
2. Descarga el paquete listo desde **GitHub → Releases** (`premiacion-finca-v1.0.0.zip`) y descomprímelo en el portátil (por ejemplo `C:\Premiacion`). Ya incluye `dist\`, `node_modules\` (con `ffmpeg`) y `cloudflared.exe`, así que **no necesitas internet para instalar**.
   - Alternativa si trabajas desde el código con internet: copia el proyecto y ejecuta **`instalar.bat`**.
3. Ejecuta **`cambiar-pin.bat`** y define un **PIN del panel** de 4 a 8 dígitos. Anótalo en un papel; no se puede recuperar (si se olvida, se define otro con `cambiar-pin.bat` o `npm run setup -- --pin NUEVO`).
4. Comprueba que `dist\` y `node_modules\` existen.
5. Opcional (si tienes el código y internet): ejecuta `npm test` y `npm run test:e2e` para confirmar que todo está sano (requiere haber compilado antes).
6. Haz un ensayo con **`iniciar-pruebas.bat`**: registra 2 o 3 celulares, crea bots en el panel, completa encuesta y premiación, fuerza un empate y juega el desempate. El modo prueba usa `data\pruebas\` y no toca el evento real.
7. Al terminar el ensayo, borra los datos de prueba (el propio ensayo o *Borrar todo*, en la columna izquierda de **Control**, visible en el lobby y al final, en modo prueba).

## 2. Equipo que hay que llevar

- [ ] Portátil con cargador.
- [ ] Router con su fuente de alimentación y cable de red si hace falta.
- [ ] Extensión eléctrica y regletas.
- [ ] Uno o dos cargadores de celular (por si el admin o algún invitado se queda sin batería).
- [ ] Este manual y el PIN anotado en papel.
- [ ] Opcional: el QR de la app y el del WiFi impresos (se pueden imprimir desde el panel).

## 3. Preparar la red local (sin internet)

1. Conecta el portátil al router (WiFi o cable). **No hace falta internet**; el router solo debe repartir IP y WiFi.
2. En Windows, marca la red como **Privada**: Configuración → Red e internet → WiFi → Propiedades → Perfil de red: *Privada*. Si es por cable, en Configuración → Red e internet → Ethernet.
3. **Firewall:** la primera vez que arranques el servidor, Windows preguntará si Node.js puede comunicarse en redes privadas. Marca *Redes privadas* y acepta. Si no aparece o bloqueaste el aviso: Configuración → Seguridad de Windows → Firewall y protección de red → Permitir una aplicación a través del firewall → cambia/permite **Node.js** en *Privada*. Alternativa: regla de entrada TCP para el puerto `3000` (o el configurado) solo en redes privadas.
4. **Aislamiento de clientes:** en el panel del router, desactiva *AP Isolation* / *Client Isolation* / *Aislamiento de clientes* (y si hay red de invitados, úsala solo si permite que los clientes se vean entre sí). Si está activado, los celulares no podrán abrir la app aunque estén conectados al WiFi.
5. **IP fija del portátil:** en el router, asigna una reserva DHCP a la MAC del portátil (por ejemplo `192.168.0.50`). Si la IP cambia, los QR ya escaneados dejan de funcionar.
6. **Suspensión:** Configuración → Sistema → Energía → *Al suspender*: **Nunca** (conectado a corriente). También desactiva “apagar pantalla” o pon un tiempo largo.
7. **Hora y zona horaria** correctas en el portátil (la cuenta regresiva usa el reloj del servidor, no el del celular).
8. Prueba la señal WiFi en el lugar donde estará la gente. Coloca el router en un punto central y alto.

## 4. Arrancar la app

1. Haz doble clic en **`iniciar.bat`**.
   - Se abre una ventana negra con el servidor (**no la cierres**).
   - Se abre el navegador en `http://localhost:3000/admin` (o el puerto configurado).
2. Si el navegador no se abre solo, entra manualmente a `http://localhost:3000/admin`.
3. Introduce el **PIN**. La sesión dura 24 horas; si cierras el navegador, vuelve a entrar con el PIN.
4. Ve a la pestaña **QR y red**:
   - Elige la IP correcta si el portátil tiene varias interfaces (WiFi, Ethernet, VPN, virtuales).
   - Muestra o imprime el **QR del WiFi** (opcional): escribe el nombre de la red, tipo de seguridad y clave; el QR se genera en el navegador y la clave no se guarda en el servidor.
   - Muestra o imprime el **QR de la app**: apunta a `http://IP:PUERTO/`.
5. Comprueba en tu propio celular que el QR de la app abre la pantalla de bienvenida.

> **Consejo para los invitados:** que conecten primero al WiFi, acepten “seguir conectado sin internet” si el celular lo pregunta y, si la página no carga, que **apaguen los datos móviles** (muchos celulares prefieren los datos cuando el WiFi no tiene internet).

### Si llega a haber internet en la finca (opcional: túnel Cloudflare)

El modo normal sigue siendo el del router, **sin internet**. Si en el lugar aparece señal (WiFi con internet o datos móviles compartidos al portátil), puedes abrir además una URL pública para invitados que no estén en el WiFi local:

1. Asegúrate de haber cambiado el PIN con `cambiar-pin.bat` (no uses el `2468` por defecto en internet).
2. Haz doble clic en **`iniciar-con-internet.bat`**. Arranca el mismo servidor y abre un túnel de Cloudflare (el `cloudflared.exe` ya viene dentro del ZIP; no hay que instalar nada).
3. En la ventana del túnel aparece la **URL pública** `https://algo.trycloudflare.com` y su **QR**. También puedes verla en el panel, pestaña **QR y red**, en el selector de la app como *Túnel Cloudflare (internet)* para imprimir su QR.
4. Los invitados en el WiFi local pueden seguir usando el QR local; los que estén en datos móviles u otra red usan la URL pública. Ambos ven la misma partida en vivo.
5. Deja la ventana del túnel abierta; si la cierras, solo se corta la URL pública y el servidor local sigue funcionando. Si se cae el internet, el juego local con el router continúa.

Notas:

- El túnel rápido no necesita cuenta y cambia de URL cada vez que se reinicia. Si quieres URL fija, crea un túnel nombrado en Cloudflare, apunta su servicio a `http://localhost:3000`, guarda el token en `data\cloudflare-tunnel.txt` y la URL en `data\cloudflare-url.txt` (o usa las variables `CLOUDFLARE_TUNNEL_TOKEN` y `CLOUDFLARE_PUBLIC_URL`).
- Para descargar `cloudflared.exe` por primera vez hace falta internet; por eso ya viene incluido en el ZIP del release.
- Las fotos, edades y datos siguen guardándose solo en el portátil; el túnel únicamente reenvía el tráfico de la app.

## 5. Antes de abrir el registro

- [ ] En el panel, revisa **Categorías**: nombres, grupo que vota (`Todos`, `Jóvenes ≤25`, `Mayores ≥26`), quién puede ser nominado y número de finalistas (1 a 8, por defecto 6). Solo se pueden editar en el lobby.
- [ ] Decide si usarás bots de prueba: **no** en el evento real (solo existen en modo prueba).
- [ ] Verifica que la base esté limpia: en **Control**, columna izquierda, en *Zona de peligro* (se ve en el lobby y al final), pulsa *Borrar todo* (doble confirmación) si quedaron datos de ensayos anteriores en la base real.
- [ ] Comprueba que el contador de participantes es 0 y la fase es `LOBBY`.

## 6. Guion de la premiación (panel → Control)

La pestaña **Control** tiene tres columnas: a la izquierda **La noche** (en qué etapa vas y los premios ya entregados); en el centro lo que ven los celulares, **quién falta** (con su estado de conexión) y **un solo botón grande** con el siguiente paso y una línea que dice qué va a pasar; a la derecha **Lo que sigue**, la fila de categorías. En esa fila puedes arrastrar para cambiar el orden, buscar, usar **Poner de siguiente** o **Presentar ahora** (el orden no se puede mover con la encuesta abierta). Los botones se bloquean mientras se envía una acción; si algo falla, el panel avisa y no se salta pasos.

### Dos personas con un solo celular

La primera se registra normal y toca **+ Otra persona juega en este celular** (abajo). La segunda se registra ahí mismo. Arriba quedan los dos nombres, uno amarillo y otro azul: el color lleno y el marco dicen quién está jugando, y se cambia tocando el otro nombre. Cuando una termina, aparece **Pásale el celular a…**. En el desempate la pantalla se parte en dos y tocan al mismo tiempo. Quien ya se había registrado en otro celular entra con **Ya estaba jugando**.

### Personas sin celular

En el panel, **Personas → Agregar persona sin celular**: nombre, edad y foto. Saldrá en las nominaciones y puede ganar, pero no vota ni bloquea la encuesta o las votaciones. Conviene agregarla antes de cerrar la encuesta (después hay que ponerla como finalista a mano). Si luego consigue un celular, entra con **Ya estaba jugando**, toca su nombre y apruébalo desde el panel: desde ahí vota como los demás.

### Manejar la noche solo con el celular

Entra a `/admin` desde el celular: el panel cambia a pestañas abajo.

- **Control:** el botón grande con el siguiente paso, lo que ven los demás y quién falta.
- **Fila:** las categorías que siguen (*Poner de siguiente* o *Presentar ahora*).
- **Jugar:** tu propio registro, encuesta, voto y toques, sin salir del panel. El **!** avisa que te falta algo por hacer; al lanzar un desempate te lleva solo.
- **Personas:** aprobar recuperaciones y corregir datos.
- **Más:** categorías, QR para entrar, **Probar parlante**, etapas de la noche y salir.

Los cánticos y el redoble suenan **en ese celular**: conéctalo al parlante, sube el volumen, pruébalo en *Más* y déjalo cargando. No cambies de aplicación ni bloquees la pantalla (con HTTPS la pantalla se mantiene encendida sola).

| Fase | Qué hacer en el panel | Qué ven los invitados |
| --- | --- | --- |
| **Lobby** | Invitar a registrarse (nombre, edad, foto). Esperar a que lleguen. | Bienvenida, registro y lobby con fotos y contador de llegados. |
| **Encuesta** | Pulsa **Empezar encuesta** cuando la mayoría esté registrada (mínimo 4 personas; nadie puede nominarse a sí mismo). Los rezagados pueden entrar mientras esté abierta. | Categorías una a una: eligen top 1, top 2 y top 3 (5, 3 y 1 puntos). Pueden corregir hasta que cierres. |
| **Revisión** | Espera a que todos terminen (o cierra con los que falten). Pulsa **Cerrar encuesta**. En la pestaña **Personas** ves quién falta. Revisa finalistas por categoría si quieres ajustarlos antes de empezar. | Pantalla de suspenso. |
| **Presentación** | Pulsa **Empezar premiación**. Se muestra la primera categoría con finalistas. Cuando estén listos, pulsa **Abrir votación**. | Nombre de la categoría y nominados. |
| **Votación final** | Los del grupo permitido votan. Mira el contador de “han votado / faltan”. Cuando terminen, pulsa **Cerrar votación**. | Boleta con finalistas en orden aleatorio (igual para todos) o “Esta vez te toca esperar” si su grupo no vota. |
| **Cerrada** | Si hay **ganador único**, pulsa **Revelar ganador**. Si hay **empate en el primer puesto**, pulsa **Iniciar desempate**. Si nadie votó, puedes **Siguiente categoría** para saltarla. | Suspenso. |
| **Desempate** | Revisa cuántos conectados tiene cada equipo y pulsa **Lanzar** (cuenta regresiva de 3 s + 10 s de toques). Al terminar, si hay ganador, **Revelar ganador**. Si sigue el empate: **Repetir** (una sola vez), o **Sortear** / **Ganadores compartidos**. | Equipos enfrentados, cuenta regresiva, botón gigante de toques y barras en vivo. Quien puede votar en la categoría y no quedó en un equipo puede unirse a uno; los demás miran. |
| **Revelado** | El cántico del ganador suena en el equipo del panel (hay botón para repetirlo o detenerlo). Pulsa **Siguiente categoría** hasta terminar todas. | Ganador, conteo de votos y confeti. |
| **Final** | Descarga **JSON** o **CSV** si quieres guardar resultados. | Galería de ganadores con foto y opción de crear una imagen de recuerdo. |

### Recomendaciones durante las fases

- **Sonido:** conecta a un parlante el equipo desde el que manejas el panel, con el volumen arriba. Si la barra amarilla dice “Toca para que suene”, pulsa **Reproducir**. Pruébalo en el ensayo.
- **Cántico:** al registrarse, “Grabar mi cántico” abre la cámara; se graban celebrando y la app se queda solo con el sonido (máximo 3,5 s).

- **Registro:** si alguien repite nombre, el sistema le pide un apodo. Si la foto sale girada o falla, que repita la foto antes de continuar.
- **Encuesta:** se puede cerrar aunque falte gente; cuentan las categorías ya enviadas. Quien no terminó no suma puntos.
- **Votación:** un voto por persona y no se puede cambiar; el invitado toca a la persona y confirma con “Votar por …”. Si alguien se bloquea o pierde señal, al volver a abrir la app retoma la sesión; si perdió el token, usa “Ya estaba jugando” y tú apruebas la recuperación en **Personas**.
- **Conexiones:** si un invitado aparece desconectado, pídele que reactive el WiFi y vuelva a abrir la página; al reconectar recibe el estado actual. No hace falta reiniciar nada.
- **Desempate:** la puntuación es toques totales del equipo divididos entre sus miembros conectados justo al lanzar. Si un equipo tiene 0 conectados, no puede ganar por toques. Un miembro que se desconecte durante la batalla no baja el denominador. Los toques solo cuentan dentro de la ventana y hasta 15 por segundo por celular; se cuenta un solo dedo.
- **Empates en la votación:** solo hay desempate si empatan en el **primer lugar**. Un empate en el segundo puesto no importa.

## 7. Botones de retroceso (con confirmación)

Ninguno borra datos: lo anulado queda archivado. Están en la pestaña **Control**.

- **Volver al lobby:** desde cualquier fase; conserva la encuesta y lo jugado. Úsalo solo si de verdad hay que reiniciar la dinámica.
- **Reabrir encuesta:** desde `REVISION` o `FINAL.PRESENTACION`; recalcula finalistas solo en categorías sin jugar.
- **Cancelar votación:** desde `FINAL.VOTANDO`; vuelve a la presentación y archiva los votos de esa ronda.
- **Reabrir votación:** desde `FINAL.CERRADA`; conserva los votos ya emitidos.
- **Repetir categoría:** desde `FINAL.REVELADO`; archiva votos y ganador y empieza una ronda nueva.
- **Ir a otra categoría pendiente:** desde presentación, revelado o final; la categoría actual queda pendiente.

Si dudas, no retrocedas: casi todo se puede resolver avanzando.

## 8. Si algo sale mal

| Síntoma | Qué hacer |
| --- | --- |
| Un celular no abre la página | Verifica que esté en el mismo WiFi (no en datos móviles ni en WiFi de invitados aislada). Prueba la IP exacta del QR en otro celular. Revisa el firewall de Windows. |
| El celular dice “sin conexión” y no reconecta | Apaga y enciende el WiFi del celular; cierra y abre el navegador; si sigue, vuelve a escanear el QR. La sesión se conserva. |
| La página no carga en ningún celular | Comprueba que la ventana del servidor sigue abierta, que el portátil no se suspendió y que la IP del portátil no cambió. En el portátil, abre `http://localhost:3000/api/health`. |
| Se cerró la ventana del servidor | Vuelve a ejecutar `iniciar.bat`. Todo continúa en la fase y datos donde estaba. |
| Se reinició el portátil a mitad del evento | Ejecuta `iniciar.bat`; entra al panel con el PIN; el juego retoma la fase guardada. Los celulares reconectan al abrir la página. |
| Olvidé el PIN | En el portátil: `npm run setup -- --pin NUEVO_PIN` (con la ventana del servidor cerrada) y vuelve a iniciar. |
| Alguien perdió su sesión | En **Personas**, aprueba su solicitud de recuperación (“Ya estaba jugando”). Su token anterior queda invalidado. |
| Un participante se registró con nombre o edad mal | En **Personas**, renómbralo o corrige la edad. Si es un duplicado, quítalo (se conserva su historial y puedes restaurarlo). |
| Se necesita deshacer una fase | Usa los botones de retroceso de la sección 7. |
| Los datos se ven mal tras un reinicio raro | Cierra el servidor y restaura el último respaldo de `data\backups\` (ver sección 9). |
| Se llenó el cupo | El servidor admite hasta 200 participantes activos, muy por encima de los ~20 esperados. |

## 9. Respaldos y recuperación

- La base está en `data\evento.sqlite`; las fotos en `data\fotos\`; los respaldos en `data\backups\`.
- Se crea un respaldo automático en cada cambio de fase o de categoría (`respaldo-AAAAMMDD-HHMMSS-NNN-FASE.sqlite`).
- Para restaurar: cierra el servidor, copia el respaldo elegido sobre `data\evento.sqlite`, borra `data\evento.sqlite-wal` y `data\evento.sqlite-shm` si existen, y arranca de nuevo.
- Para guardar los resultados: en la fase `FIN`, usa los botones de exportación **JSON** o **CSV** (o `http://localhost:3000/api/admin/export?format=csv` con la sesión de admin abierta).

## 10. Al terminar el evento

1. Exporta los resultados (JSON y CSV).
2. Copia `data\backups\` a un USB si quieres conservar respaldos.
3. Si el portátil es prestado o quieres dejar todo limpio: en el panel, **Control → Zona de peligro → Borrar todo** (doble confirmación). Elimina participantes, fotos, respaldos y reinicia el juego; restaura las 41 categorías semilla.
4. Cierra la ventana del servidor.
5. Recuerda que hay fotos y edades, posiblemente de menores: todo queda solo en el portátil y no debe compartirse.

## 11. Lista de verificación del día

- [ ] Instalar todo en casa y correr `iniciar.bat` una vez sin internet.
- [ ] Llevar portátil, cargador, router, extensión eléctrica y uno o dos cargadores de celular.
- [ ] Llevar el ZIP del release descomprimido y probado (y una copia en USB por si acaso).
- [ ] Poner el router en un punto central y alto, y probar la señal donde estará la gente.
- [ ] Red de Windows marcada como privada y Node.js permitido en el firewall.
- [ ] Aislamiento de clientes desactivado en el router; IP del portátil reservada.
- [ ] Desactivar la suspensión del portátil.
- [ ] Borrar los datos de prueba antes de empezar (base real limpia, fase `LOBBY`).
- [ ] Revisar categorías, grupos y finalistas por categoría en el panel.
- [ ] Mostrar el QR del WiFi y después el de la app. Se pueden imprimir.
- [ ] Pedir que acepten “seguir conectado sin internet”. Si la página no carga, apagar los datos móviles.
- [ ] Ensayo completo hecho en casa con el router sin internet y varios celulares (incluido un iPhone si es posible).
- [ ] Opcional: probar `iniciar-con-internet.bat` con internet y confirmar que aparece la URL pública y su QR en **QR y red** (si no hay internet en la finca, no hace falta).
