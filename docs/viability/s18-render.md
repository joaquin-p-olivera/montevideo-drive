# C-68 · Carga gráfica de Rivera en Babylon.js

En la toma de conducción, Babylon registró 9.591.687 índices activos y 104,58 MiB de geometría residente de sectores. En las tomas de torre y terrazas, el contador de índices varió un 41 % respecto del menor aun con geometría residente casi idéntica. Conviene comparar el mismo instante y encuadre, además de mantener la resolución.

## Capturas locales

Base `cf5a7bf` con el generador de [vistas de PE](../../web/tools/babylon/architecture_review.py). Chromium con WebGPU sobre SwiftShader en Linux, Showcase temporal, Ultra, 1920 × 1080, 100 autos y 200 peatones. El fotograma de conducción usa el GT tras 108 pasos y las otras vistas fijan la cámara con la misma simulación. A las 16 h, despejado, sin pendientes ni errores de sectores en estas muestras.

| Cámara | Índices activos | Triángulos equivalentes | Triángulos residentes | Geometría residente (MiB) | Sectores cargados |
| --- | ---: | ---: | ---: | ---: | ---: |
| drive | 9.591.687 | 3.197.229 | 1.198.320 | 104,58 | 25 |
| tower | 10.671.834 | 3.557.278 | 1.206.696 | 105,55 | 26 |
| terraces | 7.566.858 | 2.522.286 | 1.207.082 | 105,58 | 26 |
| mural | 8.606.823 | 2.868.941 | 1.210.420 | 105,86 | 26 |
| shops | 10.517.976 | 3.505.992 | 1.210.420 | 105,86 | 26 |

- [engine.js](../../web/src/babylon/engine.js) informa `scene.getActiveIndices()`. Babylon contabiliza índices de submallas por instancia y puede contar la misma geometría en varias pasadas. Dividir por tres da equivalentes para listas triangulares. No mide triángulos únicos, píxeles visibles, llamadas de dibujo ni milisegundos. La primera cascada de drive descartó 197.925 índices según [cascade-culling.js](../../web/src/babylon/cascade-culling.js). Ya quedaron fuera de esa pasada.
- [pilot.js](../../web/src/babylon/pilot.js) cuenta 2.569.540 triángulos al construir grupos y celdas. [streaming.js](../../web/src/babylon/streaming.js) lleva aparte geometría subida y conservada, incluidos bordes precargados. Suma los bytes de posiciones, normales, índices, UV y colores. Ambos conteos se superponen. La residencia excluye texturas, destinos de render y buena parte de los actores.
- Las 163 texturas de escena son entradas del motor. Los mapas adicionales de [architecture.js](../../web/src/babylon/architecture.js) aportan 7.382.016 píxeles, unos 37,55 MiB al suponer RGBA8 y una cadena completa de mipmaps. Se reutilizan dos acabados del distrito. El número de píxeles excluye esos mapas ya compartidos.

## Experimento propuesto para PE

Los dos mapas de asfalto, color y normal, ofrecen una comparación acotada. El script suma el tamaño de los JPEG del repositorio y estima almacenamiento como píxeles × 4 bytes × 4/3 con mipmaps.

| Mapas | JPEG (bytes) | Estimación RGBA8 (MiB) |
| --- | ---: | ---: |
| 4096 × 4096, observado en drive | 16.505.583 | 170,67 |
| 2048 × 2048, alternativa | 7.173.540 | 42,67 |

El ahorro teórico es de 128 MiB. El formato físico, la alineación, las copias temporales y la compresión pueden cambiar el consumo real. [ground.js](../../web/src/babylon/ground.js) también compone el detalle de forma distinta a 2K. Repetir Showcase con y sin `&scans=2k`, todo lo demás fijo. Revisar el asfalto en movimiento y medir cada pasada en la M2. La auditoría de imágenes en software no determina FPS, consumo térmico ni el cuello de botella en hardware.

## Reproducción desde web/

Con Chromium, Playwright y Pillow disponibles, elegir un directorio vacío. Omitir los nombres de cámara del último comando para analizar las ocho tomas, incluida la noche y la lluvia.

```sh
npm ci
npm run build
CHROMIUM=/usr/bin/chromium python3 tools/babylon/architecture_review.py /tmp/rivera-s18 --mode stills
node tools/s18-render.mjs /tmp/rivera-s18 drive tower terraces mural shops
```
