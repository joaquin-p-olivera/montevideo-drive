# Faros del vehículo del jugador

En Rivera y Solano López, al bajar de la SUV se seguía proyectando un haz blanco sobre el comercio y los vehículos cercanos. El mismo foco estaba presente en todo el mapa. En la versión de referencia, la fuente a 2 m del centro del vehículo quedaba dentro del frente de la SUV y la parte superior del cono alcanzaba las marquesinas.

La luz ahora parte por delante del modelo, con la altura de las ópticas delanteras y un cono más bajo. La intensidad nominal del foco pasó de 400 a 18 y se ajustaron el ángulo, la penumbra y la atenuación. En terreno horizontal el borde superior queda por debajo de los 2 m de altura a 16 m. Es una aproximación visual con un único foco. No simula las ópticas de dos faros ni proyecta sombras del tránsito.

Con F, si la salida fue exitosa, se apagan tanto el haz como las ópticas de ese vehículo. Vuelven al subir según la hora actual. El estado persiste mientras se camina o se usa el dron con el auto estacionado. Frenar con el conductor adentro conserva el alumbrado. Los materiales del resto del tránsito se mantienen independientes.

## Rivera a las 21:30

Cámaras del simulador en Chromium, 840 × 440, Ultra, despejado, SUV y `riveraLab=all`. A la izquierda, el build de 817f02b. A la derecha, la corrección. Para ver el auto estacionado desde varias posiciones se usó la cámara del dron después de salir con F. Las posiciones aproximan las capturas del reporte.

| Escena | Antes | Después |
|---|---|---|
| TaTa y Grido, conductor adentro | ![Antes](baseline-drive.jpg) | ![Después](fixed-drive.jpg) |
| Vidriera al bajar | ![Antes](baseline-tata.jpg) | ![Después](fixed-tata.jpg) |
| Vista hacia el auto estacionado | ![Antes](baseline-reverse.jpg) | ![Después](fixed-reverse.jpg) |
| Otra fachada en Solano López | ![Antes](baseline-corner.jpg) | ![Después](fixed-corner.jpg) |

Se midió el porcentaje de píxeles del cuadro cuya luminancia codificada en escala de grises alcanza 220 de 255, antes de la compresión JPEG. Es un indicador de la extensión del brillo en esta escena. No mide iluminancia física.

| Toma | Antes | Después | Llamadas de dibujo |
|---|---:|---:|---:|
| Conductor adentro | 4,51 % | 0,17 % | 687 en ambos |
| Vidriera tras bajar | 26,53 % | 0,29 % | 723 en ambos |

Como control, se puso a cero sólo la intensidad del foco en la versión anterior. [La misma vidriera](baseline-off.jpg) pasó de 98.059 a 1.054 píxeles muy claros, exactamente la cantidad observada con el auto estacionado tras la corrección. Se mantuvieron las luces comerciales, la exposición y el bloom.

## Reproducción

En `web`, con las dependencias del proyecto, Playwright, Pillow y Chromium. La opción `--baseline` permite medir el defecto en la carpeta pública ya compilada de la revisión previa. Se puede quitar `--lab` en ambas invocaciones para comparar Ultra estándar.

```bash
npm run build
node tools/player-lights.test.mjs
python tools/check-headlights.py /tmp/antes --lab --baseline --public "$BASE_PUBLIC"
python tools/check-headlights.py /tmp/despues --lab
```
