# F0-108 · KTX2 en Play y Rivera Showcase

> Mediciones históricas de #517. [F0-110](../../stops/play/README.md) añade nueve GLB y tres KTX2 de paradas.

Abrir `play.html` y pulsar Jugar. Play carga directamente los recursos de Solano con KTX2 y el café El Ceibo. El formato se selecciona automáticamente. El respaldo PNG se mantiene para errores y equipos sin WebAssembly.

En el [registro de Play](play/network.json) se comprueba el arranque sin parámetros. Se cargan 33 GLB, 11 mapas KTX2 y 7 PNG. El conjunto de Solano suma 8.810.592 bytes únicos con el decodificador. Play conserva sus árboles porque la sustitución de los dos fresnos utiliza el inventario de Showcase. La iluminación y los perfiles de calidad de Play siguen siendo los habituales. Esta incorporación aumenta el peso del arranque de Play respecto de la versión procedural anterior.

## Comparación de Showcase

| Cámara | Control | KTX2 y PNG |
| --- | --- | --- |
| Frente 980 | [Calle](png/street.jpg) | [Calle](mixed/street.jpg) |
| Vidriera | [Café](png/cafe.jpg) | [Café](mixed/cafe.jpg) |

Las dos vistas conservan los mismos LOD, 19 ubicaciones y 9 materiales de la cuadra. En las capturas JPEG, la diferencia absoluta media por canal va de 0,88 a 1,32 sobre 255. La medición incluye la variación temporal de la escena y la propia compresión JPEG.

## Peso en la escena

Chromium con WebGPU por SwiftShader, calidad ultra, 16 h, cielo despejado, exposición fija, capturas de 1600 × 900. Contexto nuevo por prueba. La cámara carga 39 GLB de Solano entre comercio, interior y cuadra. Se cuentan los cuerpos sin compresión HTTP del servidor local. Quedan fuera el resto de la ciudad, el código general del juego, las cabeceras y el coste en GPU.

| Bytes por URL única | [PNG](png/network.json) | [Mixto](mixed/network.json) |
| --- | ---: | ---: |
| 39 GLB | 3.946.116 | 3.952.628 |
| 20 mapas | 9.870.279 | 5.521.999 |
| Decodificador local JS y WASM | 0 | 603.265 |
| Total | 13.816.395 | 10.077.892 |

Los mapas pesan un 44,1 % menos. Incluyendo GLB y decodificador, el ahorro por recurso único es **27,1 %**. Se solicitaron 12 KTX2 y 8 PNG. Ningún KTX2 pidió también su equivalente PNG. El dispositivo determina qué transcodificadores se necesitan.

Los LOD vuelven a pedir atlas compartidos. Sumando el tamaño declarado de cada respuesta, incluidas repeticiones, se obtienen 55.431.372 bytes en 135 respuestas frente a 32.100.789 en 140. Estas sumas pueden incluir lecturas de caché. Para medir transferencia real y tiempos en producción hace falta repetir en Pages con caché fría y caliente.

## Implementación y límites

El build genera `public/babylon/solano-ktx2/` a partir de los [54 GLB publicados](../showcase.json), comprueba los SHA-256 de los PNG seleccionados y añade `KHR_texture_basisu` opcional. Conserva los 20 PNG de respaldo y el BIN completo de cada modelo. Los GLB suman 6.074.720 bytes por la serialización JSON de Node. El paquete adicional completo ocupa 20.387.669 bytes en disco, incluidos modelos alternativos, respaldos, licencias y códecs.

Babylon 9.40.0 registra la extensión al activar la prueba. Un worker local utiliza los archivos de @babylonjs/ktx2decoder. Se conservan las asignaciones glTF de color sRGB y datos lineales de superficie y normales. Sin WebAssembly se utiliza el control. Ante error o espera superior a 30 s por modelo se reintenta ese GLB en PNG y se desactiva la opción para las cargas siguientes. Los contenedores tardíos se liberan. En una prueba aislada con Chromium y Babylon WebGL2 se forzó un 404 en `bins/paint.ktx2` y se verificó la recuperación de `bins/clean-0.glb` y la carga posterior de `apartments/front-brick-1.glb` en PNG.

PE revisará color y compatibilidad en las cámaras de #515. Queda pendiente con GE la validación en M2 a 1080p de arranque frío y caliente, p95, memoria y recuperación. La comparación PNG corresponde a la compilación anterior de Showcase.

## Reproducción desde la raíz

Con Node, el entorno de TA, Playwright para Python y Chromium instalado (variable `CHROMIUM` para otra ruta), ejecutar lo siguiente.

```sh
(cd web && npm ci && npm run build && node --test tools/babylon/solano-ktx2.test.mjs)
python -m unittest art.technical.rivera.integration.test_integration
for mode in play mixed; do
  python -m art.technical.rivera.integration.showcase "/tmp/rivera/$mode" "$mode"
done
```

Para reproducir el control PNG, ejecutar el modo `png` con el build de 53c528c en web/public. El modo de captura verifica el formato esperado sin cambiarlo.
