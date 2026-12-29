# F0-109 · Movimiento del jugador v2

El avatar F08 se controla desde Play normal. Bajá con **F** frente a Rivera. Probá **A → W → S** para girar y cambiar de sentido. Después corré con **Shift + A**, saltá con **Espacio** y soltá las teclas para frenar.

[Ver giros y apoyos](giros.mp4) · [Ver carrera y aterrizaje](salto.mp4) · [Ver las dos cámaras de v2](angulos.mp4)

![Cambio de sentido con las mismas entradas y cámara](giros.jpg)

## Qué cambia

La pose sigue el rumbo del controlador con un límite de velocidad angular. Antes, al hacer media vuelta, la jugadora seguía de perfil cuando ya caminaba hacia la cámara. Ahora alterna el apoyo de las piernas mientras gira y orienta la cabeza hacia el nuevo rumbo. El cuerpo se inclina al acelerar y al frenar. Al parar, cambia despacio el peso entre ambas piernas.

La transición al trote mezcla la marcha y la carrera de Rocketbox. En el aire se suspende el avance del ciclo de pisadas y se recorre una parte del clip de carrera según la velocidad vertical. Al tocar el suelo, la velocidad de caída regula cuánto bajan las caderas. La flexión alcanza el máximo unos 85 ms después del contacto. Las puntas del pelo se mueven con inercia. La raíz del pelo conserva su posición en la malla.

## Mochila opcional

La jugadora sale del auto sin mochila ni correas, también cuando Play usa el modelo de respaldo. Las peatonas F08 conservan el vestuario del catálogo. Para equipar a la jugadora con la mochila y su animación de rebote se puede usar `cast.loadPlayer({ backpack: true })` al cargar el modelo. Por ahora la opción está disponible solo en el código.

En los dos comparativos, la izquierda muestra #513 con mochila y la derecha muestra v2 sin ella. El video de dos ángulos muestra v2 en ambas cámaras.

## Resultados

| Medición | Base con #513 | Jugador v2 |
| --- | ---: | ---: |
| Media vuelta hasta quedar a 10° del rumbo | 650 ms | 367 ms |
| CPU del avatar por paso, mediana | 0,119 ms | 0,113 ms |
| CPU del avatar por paso, p95 | 0,221 ms | 0,203 ms |
| Triángulos de la jugadora | 9.492 | 8.276 |
| Huesos | 80 | 80 |
| Llamadas de dibujo de Play, mediana / p95 | 434 / 449 | 432 / 447 |

La jugadora completó la media vuelta 283 ms antes. Al sacar la mochila se ahorraron 1.216 triángulos y dos llamadas de dibujo por cuadro. El estado de la jugadora coincidió en los 135 cuadros de las tres tomas. La variación entre ejecuciones impide concluir que haya una mejora de CPU. Estos datos no permiten estimar los FPS en una MacBook Air M2.

[Mediciones de CPU](cpu.json) · [Contadores de Play](play.json) · [Detalle del aterrizaje](salto.jpg)

## Compatibilidad con GE

En una copia local combiné v2 con main (`473c463`), #506 (`49c1e1c`) y #507 (`6b8c5a5`). Pasaron la compilación y las 97 pruebas. [Abrí Play sin parámetros](play.jpg), bajé del auto con **F** y volví a subir. La escena usó WebGPU por software. No cambié el controlador, la física, la cámara ni la cola de carga.

## Cómo se midió

El control es `53c528c`, que incluye #513. Los clips se grabaron en Chromium con WebGPU por software (SwiftShader), en la misma intersección de Play a mediodía. Se usó `play.html?test=1&hour=12&weather=clear` para fijar el reloj, sin elegir un reparto ni arrancar un laboratorio. Se ocultó la interfaz y se recortó el centro de cada captura de 720 × 540. Se guardó un cuadro cada cuatro pasos de 1/60 s. La repetición a media velocidad amplía los mismos cuadros. Los 15 fps de codificación no son una medición de rendimiento.

La vista doble reproduce los mismos controles de v2 con la cámara habitual y con una cámara de revisión situada detrás de la dirección del salto. En la segunda vista, el auto tapa parte del cuerpo al inicio. El primer ángulo permite revisar las piernas durante ese tramo. Las comparaciones entre versiones usan siempre la cámara habitual.

El ensayo de CPU usa Babylon NullEngine, una superficie plana y la secuencia de teclas de los videos. Alterna versiones en cada pasada, descarta cuatro pasadas de calentamiento y mide diez de 540 pasos a 60 Hz. La tabla usa la mediana de cada indicador en tres ejecuciones independientes de Node 24.22.3 sobre Linux. Incluye actualización y sincronización del avatar. Excluye física, render y tiempo de GPU. La media vuelta se mide desde la pulsación de S hasta que el rumbo visual queda a menos de 10° del sentido opuesto.

## Reproducción

Prepará dos checkouts con las dependencias de web instaladas y ejecutá `npm run build:babylon` en ambos. Desde el directorio web de v2, definí `BASE` con la ruta absoluta a la carpeta web de la versión de control. Para los videos se necesitan Python, Pillow, Playwright, Chromium, fuentes DejaVu y FFmpeg.

```sh
node tools/babylon/player-motion-bench.mjs "$BASE"
node --test tools/babylon/player-avatar.test.mjs tools/babylon/player-motion.test.mjs
WEB="$PWD"
SCRIPT="$WEB/../art/characters/diversity/player_review.py"
cd "$(mktemp -d)"
python3 "$SCRIPT" before "$BASE/public"
python3 "$SCRIPT" after "$WEB/public"
python3 "$SCRIPT" rear "$WEB/public"
python3 "$SCRIPT" compare resultados
```
