# Sprint 16 · Manejo entre sectores

Abrí [el corredor de escritorio](https://joaquin-p-olivera.github.io/montevideo-drive/corredor.html) en Chrome. La página se publica desde main con GitHub Pages. Es una escena WebGL 2 independiente. Buceo sigue en la portada con su configuración y sus efectos Ultra.

## Prueba en la Mac

1. En una ventana nueva, elegí **Recorrido guiado**. Dejá que el SUV llegue al final de los 2,15 km. El límite es de 30 FPS. El modo guiado avanza por distancia sobre la vía, afloja en las curvas y respeta el suelo. Sirve para repetir la misma trayectoria.
2. Abrí **Datos** o pulsá F3. Al llegar, descargá el CSV antes de reiniciar. Repetí la prueba en la misma ventana con R para comparar el efecto de la caché. Guardá los dos archivos y anotá si hubo pausas, aparición tardía de objetos o calor perceptible. El navegador no mide la temperatura.
3. Para probar Rapier, elegí **Manejar** o tomá el control con WASD o las flechas. Espacio frena. G alterna entre control manual y guía, que recoloca el auto sobre la vía. R lo devuelve a la ruta y reinicia la medición. Si falla la carga del módulo WASM, el panel indica física JS. La flecha del minimapa sigue el rumbo del auto.
4. Los bordes del recorte y los sectores pendientes frenan el avance. Si aparece un error de red, usá **Reintentar**. Fuera de la ruta, R permite volver. El recorrido termina en el extremo oeste. El regreso automatizado solo está en la prueba de desarrollo.

## Cómo leer los datos

- Los intervalos corresponden a los cuadros del juego, excluyen la pestaña oculta y conservan los tirones. A 30 FPS un cuadro dura 33,3 ms. Mirar p95, máximos, intervalos de al menos 70 ms y pausas junto al promedio. El CSV guarda acumulados en los cambios de sector, cada 10 segundos y al exportar.
- Un cruce se cuenta cuando el auto entra en otro sector. **Conducción lista** exige terreno, calles, edificios y sus dependencias. **Cruces completos** exige además mobiliario. El auto puede esperar antes de entrar, así que hace falta mirar también los bloqueos. La trayectoria roza una celda por unos 60 cm. Según los cuadros y la posición lateral puede variar el número de cruces.
- Los bytes GLB cuentan los archivos recibidos tras la descompresión, incluso si venían de caché. El planificador limita a 32 MiB los GLB residentes y reservados, con hasta nueve sectores activos y dos solicitudes simultáneas. El pico de geometría y texturas de capas incluye copias agrupadas y mipmaps. Excluye el vehículo, las estructuras de colisión, los mapas del HUD, el resto del navegador y buffers del controlador. La memoria total puede ser mayor.
- El objetivo es evaluar carga, descarte, continuidad del suelo y manejo. La escena usa materiales ilustrativos, sombras locales, arbolado y fachadas genéricas. La flota ambiental sigue la ruta opuesta sin IA de cruces ni colisión con el jugador. La vía se ajustó sobre calzadas reales y no acredita sentidos legales. Esta prueba todavía no valida el costo de todos los efectos Ultra, misiones ni del mapa completo.

## Datos y reproducción

Recorte 8 × 2 del bloque 06 de [la ejecución regional](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/49711799667), revisión de origen adbebff2. Se conservan los hashes originales de las 64 capas. Coordenadas EPSG:5382, celdas de 256 m, alturas LiDAR municipales con datum vertical sin verificar. Los 2.174 identificadores de edificios pertenecen al recorte. 101 referencias faltantes quedan declaradas en el catálogo, incluidas las que dependen de sectores exteriores. La prueba no garantiza colisiones de esos edificios en los márgenes.

Datos abiertos © Intendencia de Montevideo, LiDAR 2024 y capas GIS. © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. [Créditos de las texturas](../../web/public/textures/CREDITS.md).

Desde web/, con el entorno de compilación habitual del proyecto, Python y Playwright con Chromium instalado, se puede probar el paquete ya incluido.

```sh
npm ci
npm run build
node --test tools/corridor-*.test.mjs
python3 tools/corridor-drive.py --play --render-every 12 --width 960
python3 tools/corridor-drive.py --slow-network --step 36 --render-every 25
```

La herramienta usa localhost y SwiftShader. Recorre las dos direcciones en pasos de distancia e incluye una muestra dentro de cada sector. Espera si falta una capa necesaria. Comprueba los cruces, el CSV y la liberación de recursos. La opción de red limitada desactiva la caché y simula 4 MB/s con 100 ms de latencia. Estos tiempos incluyen la automatización y no predicen los FPS de una partida.

Para regenerar desde una copia de world.json y sus assets originales del bloque, usá un directorio de salida vacío. El ajuste de ruta requiere NumPy, SciPy y Pillow.

```sh
python3 tools/corridor-pack.py /ruta/al/mundo /tmp/corredor
python3 tools/corridor-route.py --world /tmp/corredor --output /tmp/corredor/route.json
python3 tools/corridor-route.py --check
```
