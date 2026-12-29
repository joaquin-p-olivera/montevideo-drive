# F0-109 · Movimiento del jugador v2

El avatar F08 se controla desde Play normal. Bajá con **F** frente a Rivera. Probá **A → W → S** para girar y cambiar de sentido. Después corré con **Shift + A**, saltá con **Espacio** y soltá las teclas para frenar.

[Ver giros y apoyos](giros.mp4) · [Ver carrera y aterrizaje](salto.mp4) · [Ver las dos cámaras de v2](angulos.mp4)

![Cambio de sentido con las mismas entradas y cámara](giros.jpg)

## Qué cambia

La pose sigue el rumbo del controlador con un límite de velocidad angular. Antes, al hacer media vuelta, la jugadora seguía de perfil cuando ya caminaba hacia la cámara. Ahora alterna el apoyo de las piernas mientras gira y orienta la cabeza hacia el nuevo rumbo. El cuerpo se inclina al acelerar y al frenar. Al parar, cambia despacio el peso entre ambas piernas.

La transición al trote mezcla la marcha y la carrera de Rocketbox. En el aire se suspende el avance del ciclo de pisadas y se recorre una parte del clip de carrera según la velocidad vertical. Al tocar el suelo, la velocidad de caída regula cuánto bajan las caderas. La flexión alcanza el máximo unos 85 ms después del contacto. La mochila sigue el torso con un pequeño rebote y las puntas del pelo se mueven con inercia. La raíz del pelo conserva su posición en la malla.

## Resultados

| Medición | Base con #513 | Jugador v2 |
| --- | ---: | ---: |
| Media vuelta hasta quedar a 10° del rumbo | 650 ms | 367 ms |
| CPU del avatar por paso, mediana | 0,115 ms | 0,121 ms |
| CPU del avatar por paso, p95 | 0,223 ms | 0,221 ms |
| Triángulos con mochila | 9.492 | 9.492 |
| Huesos | 80 | 80 |
| Llamadas de dibujo de Play, mediana / p95 | 434 / 449 | 434 / 449 |

Se redujo en 283 ms el tiempo para orientar el cuerpo, con 0,006 ms más de CPU en la mediana de esta prueba. La variación entre ejecuciones impide concluir que haya una mejora de CPU. Las llamadas de dibujo y el estado del jugador coincidieron en los 135 pares de cuadros. Estos datos no permiten estimar los FPS en una MacBook Air M2.

[Mediciones de CPU](cpu.json) · [Contadores de Play](play.json) · [Detalle del aterrizaje](salto.jpg)

## Compatibilidad con GE

En una copia local combiné v2 con #506 (`49c1e1c`) y #507 (`6b8c5a5`). [Abrí Play sin parámetros](play.jpg), bajé del auto con **F** y volví a subir. La escena usó WebGPU por software. Tras incorporarse el Torino a main repetí la compilación y las 96 pruebas con `f20611b` y ambos PR de GE. No cambié el controlador, la física, la cámara ni la cola de carga.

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
