# F0-77 · Vida urbana v2

[**Escena grupal de 45 segundos**](group.mp4) · [Visor y fuentes](../../../../art/characters/reactions/) · [Vida urbana v1](../life/README.md)

![El sedán frena junto a la cebra](group-5.jpg)

En Rivera, un sedán se acerca al cruce y toca bocina a los 3,30 s. Un peatón retrocede y otro gira para salir corriendo. El auto se detiene antes de la cebra. El primero comprueba ambos sentidos y cruza. El auto retoma la marcha a los 18 s. La cámara sigue a dos personas que se hacen lugar en la vereda y vuelve a la parada cuando llega el ómnibus.

## Tomas de detalle

Cada toma usa el reloj y las trayectorias de la escena grupal, con otro encuadre y solo los participantes de la acción.

| Toma | Intervalo en la escena | Qué observar |
| --- | --- | --- |
| [Aproximación](approach.mp4) | 0–4 s | El peatón orienta la cabeza hacia el auto y se detiene antes de bajar del cordón. |
| [Bocina](horn.mp4) | 2,4–5,4 s | El sonido se oye a los 0,9 s de la toma. Tres personas reaccionan con distinta demora e intensidad. |
| [Frenada](brake.mp4) | 3,8–7,8 s | Retroceso de 88 cm mirando hacia el tránsito. |
| [Esquiva](dodge.mp4) | 4,8–9,8 s | Giro de salida y aceleración hasta 3,06 m/s. |
| [Recuperación](recovery.mp4) | 8,1–13,1 s | Baja la velocidad a 1,20 m/s y mira hacia atrás. |
| [Cruce](crossing.mp4) | 10–18 s | Mira en ambos sentidos, arranca y acelera a 1,75 m/s. |
| [Encuentro](pass.mp4) | 19–25 s | Dos trayectorias se separan y los torsos giran al pasar. |
| [Ómnibus](bus.mp4) | 33–45 s | El vehículo se detiene, abre la puerta y tres pasajeros se acercan por turnos. |

![Cruce con el sedán detenido](group-14.jpg)

![Carrera de salida](dodge-2.25.jpg)

![Llegada a la puerta del ómnibus](bus-9.jpg)

## Movimiento y contrato de integración

El visor reutiliza los [ocho adultos, atlas y LOD](../crowd/README.md), el rig de 80 huesos, el apoyo de [marcha v3](../v3/README.md) y la parada de madera de Rivera. La calle, las luces y la cámara del visor se inicializan en [street.mjs](../../../../art/characters/life/street.mjs) para que ambos ensayos compartan la misma escala.

- [timeline.mjs](../../../../art/characters/reactions/timeline.mjs) define los eventos de prueba, las posiciones en metros, la orientación en radianes, la distancia de fase y las mezclas de marcha y carrera. El retroceso invierte la fase de marcha. El sobresalto se puede disparar en otro instante y desde otro lado. La demora individual va de 110 a 570 ms.
- [acting.mjs](../../../../art/characters/reactions/acting.mjs) recibe el estado de pose y la distancia recorrida a escala del rig. Reparte el giro entre torso, cuello y cabeza, combina la carrera con la marcha e inclina el cuerpo al frenar. El visor calcula el apoyo después de aplicar las rotaciones.
- [vehicles.mjs](../../../../art/characters/reactions/vehicles.mjs) usa el sedán de calle y el enlace de ruedas civil del proyecto. El ómnibus, sus puertas y el cartel son geometría de referencia propia. La línea del cartel es ilustrativa. El ensayo termina en la puerta y no incluye subir al vehículo.

Los recorridos y los cortes de cámara están programados. GE conserva la decisión de cuándo hay riesgo y cuándo se puede cruzar. La prueba usa la función existente vehicleAhead en dos instantes para contrastar el guion. El visor no controla el tránsito real. Para integrar estas poses, GE y PE deberán suministrar los eventos, la dirección del estímulo y la marcha autorizada. Quedan por validar el giro y el apoyo horizontal con trayectorias reales.

## Mediciones

[Barrido de cuerpos](clearance.json) con mallas deformadas en LOD 0, incluidas manos y ropa, cada 100 ms. Se calcula la distancia horizontal entre cajas alineadas con los ejes del mundo, tanto entre participantes como respecto de una caja conservadora del vehículo correspondiente. Las cotas mínima y máxima del vértice más bajo de cada cuerpo redondearon a 0,0000 m en las muestras.

| Situación | Intervalo | Muestras | Separación mínima |
| --- | --- | ---: | ---: |
| Sedán y dos peatones | 5–18 s | 131 | 48,26 cm |
| Encuentro y dos personas de la parada | 19–25 s | 61 | 31,66 cm |
| Ómnibus y tres pasajeros | 36,5–45 s | 86 | 21,34 cm |

El barrido cubre esos participantes e intervalos. No comprueba colisiones continuas ni el contacto con todo el mobiliario.

[Llamadas de dibujo por toma](draws.json), muestreadas una vez por segundo con sombras, vehículos y decorado. En el grupo se registraron entre 35 y 116 llamadas según el encuadre. El render usa Chromium, WebGL 2 y SwiftShader. Los 20 fotogramas por segundo son del reloj de grabación. Falta medir rendimiento físico en M2 y WebGPU.

## Reproducción

Con las dependencias de web instaladas, ejecutar desde la raíz

```sh
cd art/characters
NODE_PATH=../../web/node_modules ../../web/node_modules/.bin/esbuild reactions/viewer.mjs --bundle --format=esm --outfile=target/reactions.js
python reactions/serve.py
```

Abrir [el visor local](http://127.0.0.1:8791/characters/reactions/). Se puede pausar, elegir una toma, mover el reloj y pulsar **Activar sobresalto** para probar el gesto en otro momento. El visor es silencioso. La bocina de los MP4 se sintetiza en la captura y se sincroniza con el evento. El servidor local expone art y el sedán de web/public/models/buceo.

Para reproducir las pruebas y regenerar las evidencias con Python 3.12, Playwright, Chromium, FFmpeg y ffprobe, ejecutar en otra terminal

```sh
cd art/characters/reactions
node timeline.test.mjs
python measure.py
python capture.py
python check.py
```

Los videos H.264 tienen un lienzo de 800 × 450 más una banda de 36 píxeles. El verificador decodifica los fotogramas, controla su cantidad y duración, y comprueba el comienzo y el final de la bocina en la pista AAC.

## Procedencia

El ciclo de carrera deriva de [m_run_neutral.max.fbx](https://github.com/microsoft/Microsoft-Rocketbox/blob/0943055db6ec570bcef9f2c8b41c9e5467c808f9/Assets/Animations/all_animations_max_motextr_xy/m_run_neutral.max.fbx) de Microsoft Rocketbox, © 2020 Microsoft, [licencia MIT](../../../../art/characters/life/ROCKETBOX-LICENSE.md). El extractor comprueba el identificador Git guardado en [clips.json](../../../../art/characters/reactions/clips.json) y retira la traslación global. Conserva 24 muestras a 30 Hz y una zancada de 2,3573 m. Para regenerar run.json.gz (14.640 bytes), guardar el FBX enlazado y ejecutar desde art/characters/reactions con Blender 4.3.2

```sh
blender -b -t 3 --python-exit-code 1 --python extract.py -- /ruta/a/la/carpeta/del/fbx
```
