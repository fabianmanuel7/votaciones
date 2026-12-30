# Trabajo en curso: cargar rápido con mala señal

Rama `carga-rapida`. Este archivo se borra antes de pasar a main.

## Hecho
- Servidor: socket comprimido, no reenvía estados repetidos, caché y archivos .br/.gz.
- Build (`vite.carga.ts`): pantalla de carga con progreso y reintentos, precompresión, sw.js.
- `web/src/lib/precarga.ts`: precarga de fotos y audios (todavía sin conectar a la app).

## Falta
- Conectar `precarga.ts` (fotos en App, sonidos en reactionSound y AdminChantPlayer).
- Panel admin en carga diferida (`lazy`), registrar sw.js en main.tsx.
- Socket del celular más tolerante (tiempos de espera).
- Registro: subir solo el audio recortado, barra de progreso y reintento sin duplicar.
- Medir después (antes: 13,8 s primera carga a 60 KB/s; 8,3 MB por celular en una noche).
- Pruebas (dos pruebas de main ya estaban desactualizadas antes de esta rama).
