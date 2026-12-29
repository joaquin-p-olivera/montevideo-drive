# F0-116 · Conducción humana en el C-Elysée

En **Play**, elegí **Taxi · Citroën C-Elysée**. Tocá **Q** o **E** para indicar la maniobra, acelerá con **W**, doblá con **A** y **D** y frená con **Espacio**. Con el auto detenido podés salir con **F** o usar el dron con **C** para mirar por el parabrisas. La animación funciona con el reparto normal de Play.

[Video del señalero, giro y contragiro](volante.mp4) · [Video de aceleración y frenada](frenada.mp4)

[![Giro visto desde el parabrisas](volante.jpg)](volante.mp4)
[![Frenada vista desde el acompañante](frenada.jpg)](frenada.mp4)

## Qué cambia

- La conductora usa la misma F08 de 80 huesos a pie y al volante. El asiento baja 5,8 cm para dejar espacio entre el cabello y el techo. Las piernas mantienen su apoyo mientras se inclina el torso.
- El aro y el travesaño salen del material Cabin del [C-Elysée de Nieve5677, CC BY 4.0](../../../../web/public/models/elysee-taxi.md). Las 156 caras conservan su material y giran alrededor del eje inclinado. Ambas muñecas siguen ese giro y los dedos se cierran sobre el aro. Al bajar, el agarre se libera gradualmente.
- Al activar un señalero, los ojos se adelantan a la cabeza para mirar un instante hacia el espejo. Las balizas y el parpadeo de las lámparas no repiten el gesto. La mirada acompaña la curva según la velocidad y el ángulo de las ruedas.
- La conductora se apoya en el respaldo al acelerar y se inclina al frenar. El cambio de trayectoria produce una carga lateral y una colisión con pérdida de velocidad puede provocar una sacudida amortiguada. La animación lee el estado calculado por GE. Conserva la física, los controles y el guardado.
- El tránsito cercano con cabina detallada usa un ocupante rígido de 632 triángulos instanciado con el auto. En Play se reutiliza el modelo de detalle disponible para la familia elegida. Con el taxi corresponden los sedanes, con entrada a 10 m y salida a 13 m. Los estacionados quedan vacíos.

## Mediciones

| Medición | #531 | Conducción v1 |
| --- | ---: | ---: |
| CPU al acelerar, mediana / p95 (µs) | 3,0 / 28,6 | 45,7 / 104,5 |
| CPU al girar a la izquierda (µs) | 3,1 / 28,9 | 45,9 / 109,1 |
| CPU al contragirar (µs) | 2,9 / 28,6 | 46,1 / 145,3 |
| CPU al frenar (µs) | 3,2 / 28,5 | 46,3 / 144,8 |
| CPU al recuperar (µs) | 3,1 / 23,8 | 46,1 / 145,1 |
| Llamadas de dibujo en Play, mediana / p95 | 404 / 435 | 406 / 437 |
| Triángulos del C-Elysée | 24.669 | 24.669 |
| Tamaño de civilian-game.js con gzip -9, bytes | 2.265.838 | 2.267.709 |

La animación agrega unos 43 µs de CPU por paso en la mediana. El ensayo con Node 24.22.3 y Babylon NullEngine incluye la física local, la cámara, la jugadora y la colocación del chasis. Excluye tránsito, render y GPU. Cada una de las tres ejecuciones alternó las versiones, descartó cuatro rondas y midió doce de 60 pasos a 1/60 s por acción, sobre piso plano. La tabla muestra la mediana de los tres resultados por estadístico.

Las llamadas de dibujo corresponden a los 96 cuadros de Play con la escena completa. La carga varía con el número de autos de detalle cercano. Se midió en Linux con render por software. Queda pendiente medir los FPS en hardware M2.

[Desglose de CPU](cpu.json) · [Contadores de Play](play.json)

## Cómo se registró

El panel izquierdo corresponde a `e9fbd11` (#531). Las dos tomas de la derecha usan la misma física que la referencia. Se comparan posición, rumbo, velocidad, ruedas, freno y colisiones en los 96 instantes antes de codificar. Los datos del pie de pantalla muestran velocidad y ángulo de las ruedas delanteras. Cada maniobra dura 3,2 segundos y se repite a media velocidad.

Las cámaras de revisión siguen al taxi desde el parabrisas y el asiento del acompañante para poder comparar cara y manos. La cámara habitual detrás del auto tapa casi toda la conductora. El recorrido usa `play.html?test=1&vehicle=taxi` con las teclas de Play, reloj controlado, semilla fija e interfaz oculta. Chromium 156 y WebGPU por software (SwiftShader) capturaron dos paneles de 960 × 1080 por cuadro. Los MP4 H.264 de 1920 × 1080 los muestran lado a lado sin ampliación. Cada cuadro representa cuatro pasos de simulación de 1/60 s. Los 15 FPS de video son la frecuencia de muestreo.

En una [prueba adicional de Play sin parámetros](normal.png), con el taxi seleccionado en la sesión y sin la API de prueba, la interfaz registró 8 km/h y 0 km/h después de frenar. La captura funcional usa una ventana de 560 × 315.

Durante la grabación entraron #530 y #515 en main. La referencia y las métricas mantienen la base de #531 para aislar el cambio de personaje. La toma se hizo antes de agregar la lectura opcional del deslizamiento de #530, inexistente en la base filmada. Con deslizamiento, el torso usa el rumbo de avance que emplea la suspensión. La iluminación y las distancias de detalle de #515 pueden diferir de las filmadas.

## Límites

El giro del volante está limitado a unos 58° por lado para conservar el agarre con ambas manos. No hay cruce de manos ni animación de los pedales. La mirada al espejo es direccional. La flexión de los dedos es aproximada. Los choques se verifican en la prueba de integración con un obstáculo, fuera de las dos maniobras filmadas. Los demás vehículos jugables mantienen su comportamiento anterior. Si se reexporta el GLB, revisar los índices de las piezas en `elysee-doors.js`.

## Reproducción

Usá dos copias del repositorio, con `npm ci` y `npm run build:babylon` en cada directorio web. Definí `BASE` con la ruta absoluta a web en `e9fbd11`. Ejecutá desde web de la rama del PR. Las capturas requieren Chromium, Python con Playwright y Pillow, DejaVu y FFmpeg.

```sh
npm run lint
node --test tools/babylon/{driver-motion,vehicle-access,actors}.test.mjs
node tools/babylon/access-bench.mjs "$BASE" --drive
WEB="$PWD"
SCRIPT="$WEB/../art/characters/diversity/driver_review.py"
cd "$(mktemp -d)"
python3 "$SCRIPT" base "$BASE/public"
python3 "$SCRIPT" pr "$WEB/public"
python3 "$SCRIPT" compare videos
```
