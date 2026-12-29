# F0-113 · Entrar y salir del C-Elysée

En **Play**, elegí **Taxi · Citroën C-Elysée** en el menú de vehículos. Frená y pulsá **F**. Cuando la jugadora cierre la puerta, caminá hasta una puerta delantera y volvé a pulsar **F**. El cambio dura 2,38 segundos. Si ambas salidas están bloqueadas, buscá otro lugar para estacionar.

[Comparar la salida](salida.mp4) · [Comparar la entrada](entrada.mp4)

![Salida de F08 desde la cámara de Play](salida.jpg)

La prueba adicional en `play.html` sin parámetros usó una sesión con el taxi seleccionado. Comprobé el cambio del guardado y la interfaz [a pie](walk-play.png) y [al volante](car-play.png). Las capturas de esta prueba funcional tienen una ventana reducida a 560 × 315.

## Cómo funciona

- El C-Elysée conserva [el modelo y el crédito de Nieve5677, CC BY 4.0](../../../../web/public/models/elysee-taxi.md). Al cargarlo, el juego separa los paneles delanteros, sus espejos, manijas y molduras. Corta el vidrio y el revestimiento interior por el pilar central, agrega un canto y un tirador a cada puerta y mantiene los materiales del taxi.
- La jugadora F08 viaja en el sistema de coordenadas de la carrocería. El asiento, los pies y las manos se animan con el mismo esqueleto de 80 huesos. El movimiento entre el asiento y la calle se recorre en ambos sentidos. Las manos se orientan hacia el volante y los tiradores con alcance limitado por la longitud de los brazos.
- Las validaciones de GE eligen el lado de salida y verifican distancia, velocidad, obstáculos y suelo al pulsar F. El guardado conserva el destino desde el comienzo de la maniobra. Al reanudar se recupera ese estado sin repetir la acción.
- La cámara gira hacia el lado elegido. Durante ese giro mantiene las comprobaciones de edificios y terreno. Al recuperar el control a pie vuelve a considerar el taxi como obstáculo.

## Mediciones

| Medición | #518 | V1 |
| --- | ---: | ---: |
| CPU al bajar, mediana / p95 por paso | 98,1 / 192,9 µs | 78,6 / 144,2 µs |
| CPU al subir, mediana / p95 por paso | 1,8 / 3,6 µs | 78,1 / 108,8 µs |
| Llamadas de dibujo de Play, mediana / p95 | 491 / 503 | 512 / 529 |
| Triángulos del taxi | 24.337 | 24.669 |
| Paquete civilian-game.js con gzip | 2.261.246 B | 2.263.645 B |

La mediana subió 21 llamadas de dibujo en los 60 cuadros comparables. Incluye el cambio de encuadre y la escena visible. Al subir, #518 ocultaba al personaje de inmediato. Al bajar, #518 ya actualizaba el movimiento a pie. Las diferencias de CPU reflejan esas tareas distintas y no permiten predecir los FPS en una MacBook Air M2.

[Mediciones por ejecución](cpu.json) · [Contadores de Play](play.json)

## Qué se midió

Las comparaciones usan el mismo punto de partida en Rivera, la misma semilla y la cámara de juego. La referencia es `36e7cc4` (#518) y la versión evaluada es `8460b71`. El navegador abre `play.html?test=1&vehicle=taxi`. El selector fija el vehículo y el modo de prueba controla el reloj. Las pulsaciones pasan por el controlador normal de Play. Se oculta la interfaz para el video.

Cada cuadro de video representa cuatro pasos de 1/60 s de simulación. El navegador renderizó a 1920 × 1080 con Chromium y WebGPU por software (SwiftShader). Primero se muestra cada toma completa y después el centro de las dos tomas a media velocidad. La toma de referencia al subir termina una vez que vuelve la cámara de conducción. Se indica «Pausa» mientras queda fija. La captura de v1 se reanudó en el cuadro 18 tras repetir las entradas desde el arranque. Los 15 cuadros por segundo de codificación son independientes del rendimiento del juego.

El ensayo de CPU usa Babylon NullEngine en Linux, suelo plano y el controlador de Play. Mide la tecla F, la simulación local, la actualización del personaje, la cámara y la colocación del chasis. Excluye tráfico, dibujo y GPU. Cada proceso alterna las versiones, descarta cuatro rondas y mide otras doce. Cada maniobra ocupa una ventana de 180 pasos, seguida de 60 pasos de reposo. La tabla usa la mediana de tres ejecuciones. Para los contadores de cámara se comparan solo los cuadros equivalentes de ambas grabaciones.

## Alcance y revisión

El giro de la puerta es visual. No empuja a otros vehículos ni se detiene si otro auto invade el espacio después de pulsar F. El paso por el asiento del acompañante es una transferencia simplificada. La pose de conducción es fija respecto del volante. Los dedos y las suelas pueden perder contacto en los extremos de alcance o en desniveles. Los demás autos y el avatar de respaldo conservan la transición anterior. Si se reexporta el GLB hay que revisar las islas de triángulos de `elysee-doors.js`.

## Reproducción

Prepará dos copias del repositorio con `npm ci` y `npm run build:babylon` en cada carpeta web. Definí `BASE` con la ruta absoluta al directorio web de la referencia. Ejecutá desde el directorio web de v1. Se necesitan Chromium, Python con Playwright y Pillow, DejaVu y FFmpeg.

```sh
npm run lint
node --test tools/babylon/vehicle-access.test.mjs
node tools/babylon/access-bench.mjs "$BASE"
WEB="$PWD"
SCRIPT="$WEB/../art/characters/diversity/access_review.py"
cd "$(mktemp -d)"
python3 "$SCRIPT" base "$BASE/public"
python3 "$SCRIPT" pr "$WEB/public"
python3 "$SCRIPT" compare resultados
```
