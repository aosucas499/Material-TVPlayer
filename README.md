# TeloTV

**TeloTV** es una aplicación moderna para ver televisión en directo, consultar la guía de programación (EPG) y gestionar tus grabaciones desde tu servidor **TVHeadend** o listas **M3U**, diseñada para funcionar con comodidad en móviles, tablets, ordenadores y televisores con **Android TV**.

---

## ¿Qué puedes hacer con TeloTV?

- **TV en directo sin complicaciones:** Explora tus canales con logotipos, programa actual y siguiente, favoritos y cambio rápido de canal.
- **Guía de programación (EPG):** Consulta qué se emite ahora y después, revisa detalles de cada programa y programa grabaciones con un toque.
- **Grabaciones (DVR):** Reproduce grabaciones terminadas o en curso, gestiona grabaciones programadas y crea nuevas grabaciones manuales o automáticas.
- **Estado del servidor:** Revisa de un vistazo sintonizadores activos, señal y conexiones abiertas en tu TVHeadend.
- **Varios perfiles y servidores:** Guarda distintos servidores (por ejemplo, red local en casa o acceso remoto) o listas M3U externas y alterna entre ellos fácilmente.
- **Apariencia Material You:** Elige entre tema oscuro o claro y personaliza el color de acento.

---

## Diseñada para móvil y Android TV

### En Android (móvil y tablet)
- **Dos motores internos integrados:** Elige en Ajustes o dentro del propio reproductor entre **ExoPlayer (Media3)** y **VLC Interno (LibVLC)** según lo que mejor funcione con tus canales.
- **Perfiles de emisión flexibles:** Cambia rápidamente entre `matroska`, `webtv`, `pass` o `htsp` para adaptarte a tu red o formato de canal.
- **Control al salir de la app:** Decide qué ocurre al pulsar Inicio o cambiar de aplicación mientras reproduces:
  - **2º plano:** sigue escuchando el audio con controles en la notificación.
  - **PiP:** minimiza el vídeo en una ventana flotante.
  - **Detener:** cierra la reproducción automáticamente.
- **Reproductor externo opcional:** Si lo prefieres, puedes abrir cualquier canal o grabación directamente en VLC externo.

### En Android TV (mando a distancia)
- **Interfaz adaptada al televisor:** Menú lateral fijo, foco visible de alto contraste y márgenes seguros para pantallas grandes.
- **Control directo con el mando:**
  - **Arriba / Abajo:** cambia al canal siguiente o anterior durante la reproducción.
  - **Izquierda / Derecha:** abre la lista rápida de canales encima del vídeo para elegir otro canal al instante.
  - **OK / Enter:** muestra los controles de reproducción (o avanza en grabaciones).
  - **Números (0-9):** sintoniza un canal escribiendo su número.
  - **Volver:** oculta menús o cierra el canal limpiamente.

---

## Cómo instalar la app en Android / Android TV

1. Ve a la pestaña **Releases** de este repositorio en GitHub.
2. Descarga el archivo correspondiente a tu dispositivo:
   - **`TeloTV-arm64-v8a.apk`** *(recomendado)*: para casi todos los móviles actuales y Android TV modernos (64 bits).
   - **`TeloTV-armeabi-v7a.apk`**: para televisores o Android TV Box antiguos de 32 bits.
3. Ábrelo en tu móvil o televisor Android TV (permitiendo la instalación desde orígenes desconocidos si el sistema lo solicita).

*(Cada cambio publicado en el repositorio genera automáticamente una nueva versión lista para descargar desde GitHub Releases y Actions).*

---

## Primeros pasos

1. Abre **TeloTV** y entra en **Conectar** (o en la pestaña **Ajustes**).
2. Elige el tipo de conexión:
   - **Directo Wi-Fi local:** ideal en la app de Android para conectar directamente a la IP de tu servidor en casa (por ejemplo, `http://192.168.1.50:9981`).
   - **Proxy del servidor:** pensado para usar la versión web cuando accedes mediante HTTPS o dominio propio.
   - **Lista M3U / IPTV:** para cargar canales desde una URL o archivo `.m3u`.
3. Introduce tu usuario y contraseña si tu servidor los requiere y pulsa **Probar conexión** o **Guardar y conectar**.
4. En **Ajustes** también puedes configurar:
   - **Reproductor Interno:** `ExoPlayer (Media3)` o `VLC Interno (LibVLC)`.
   - **Buffer de Red:** `Automático`, `1500 ms`, `3000 ms` o `5000 ms`.
   - **Aceleración por Hardware:** `Automático`, `Activado` o `Desactivado`.
   - **Al salir de la app:** `2º plano`, `PiP` o `Detener`.

---

## Uso en navegador (PC / PWA)

Si prefieres ejecutar la versión web en tu ordenador o red local:

```bash
npm install
npm run dev
```

Después abre `http://localhost:3000` en tu navegador (puedes instalarla como aplicación web desde Chrome o Edge).
