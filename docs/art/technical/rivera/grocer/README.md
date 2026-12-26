# La Esquina · Variante de detalle para el almacén

[F0-99 · PR #473](https://github.com/joaquin-p-olivera/montevideo-drive/pull/473) · [Modelos y generadores](../../../../../art/technical/rivera/grocer/) · [Mediciones originales](before/stats.json) · [Mediciones nuevas](after/stats.json)

Cada fila compara dos cargas independientes del almacén en Babylon 9.40, a 1600 × 900 en Chromium 156 con WebGL SwiftShader. Se mantienen cámara, luz, sombras, vereda y orientación. Ambas versiones usan KTX2. La primera usa el [kit de cinco rubros](../displays/README.md), la segunda usa los modelos de grocer. Pulsá una imagen para abrirla en tamaño completo.

| Antes | Después |
|---|---|
| [![Frente anterior](before/front.jpg)](before/front.jpg) | [![Frente nuevo](after/front.jpg)](after/front.jpg) |
| [![Mercadería anterior](before/produce.jpg)](before/produce.jpg) | [![Mercadería nueva](after/produce.jpg)](after/produce.jpg) |
| [![Entrada anterior](before/door.jpg)](before/door.jpg) | [![Entrada nueva](after/door.jpg)](after/door.jpg) |
| [![Aproximación anterior](before/drive.jpg)](before/drive.jpg) | [![Aproximación nueva](after/drive.jpg)](after/drive.jpg) |
| [![Vista lejana anterior](before/far.jpg)](before/far.jpg) | [![Vista lejana nueva](after/far.jpg)](after/far.jpg) |

Los tres primeros pares usan L0. Los dos últimos fuerzan L1 a 15 m y L2 a 40 m con campo visual más estrecho para inspección. El visor aísla un solo frente. Las tomas no reproducen el recorrido GT ni incluyen reflejos dinámicos del juego. El nombre, las ofertas, los precios y los envases son ilustrativos.

## Qué cambia

- Cartel esmaltado con bordes gastados, pintura saltada, manchas bajo la cornisa, zócalo cerámico y lona decolorada. El mapa de normales se aplica al material opaco. El vidrio conserva la transparencia y recibe variación de polvo y rugosidad.
- Tres alturas de cajones, precios, una pizarra lateral, gráfica de yerba y variedad de envases. Se abrió la vista hacia la caja y se separaron los parantes de los precios. La puerta conserva el retranqueo y los paños del original. Se reforzó el contraste del tirador.
- Mayor sombra precalculada en el fondo y bajo estantes. No se agregaron luces a la escena. La distribución de estantes y el relieve de la mercadería también cambiaron, por lo que la comparación muestra el conjunto de la revisión.
- Texturas generadas con patrones originales, fuentes DejaVu y detalle de luminancia de [Concrete Pavement de Charlotte Baglioni, Poly Haven, CC0](../../../../../web/public/textures/CREDITS.md), ya incluido en el proyecto.

## Costo y uso

| Medida | Original | Variante de detalle |
|---|---:|---:|
| Texturas KTX2 | 209.047 B compartidos entre cinco rubros | 1.479.957 B propios del almacén |
| Color / normal / superficie | 1024² / — / 1024² | 2048² / 1024² / 512² |
| Contenido ETC2 y ASTC con mipmaps | 2 MiB | 4,33 MiB |
| Triángulos L0 / L1 / L2 | 4782 / 2552 / 964 | 7464 / 3526 / 1242 |
| GLB L0 / L1 / L2 | 452 / 242 / 93 kB | 704 / 334 / 119 kB |
| Llamadas del local en el pase principal | 2 | 2 |

Conservar el kit compartido para las repeticiones. La variante está pensada para frentes con inspección cercana. Si otros locales ya usan los atlas comunes, el costo adicional completo es el de los tres mapas de grocer. Los tres niveles de geometría usan las mismas texturas. Elegir una sola variante por vano y mantener separadas sus claves de caché de materiales. No superponer ambas.

Los GLB de origen referencian PNG. La selección opcional del [exportador](../ktx2/README.md) usa ETC1S sRGB para color y UASTC lineal para normal y superficie. Los tres KTX2 suman un 74,3 % menos que los PNG propios. Las cifras de memoria corresponden a bloques de textura, sin contar copias, alineación, transporte ni decodificador.

Pendientes con PE y DA la prueba en escena, el reflejo en el vidrio, el reconocimiento sin rótulos en movimiento y la medición en WebGPU M2. No se modificaron el motor ni el mapa.

## Reproducción

Usar la configuración del [kit de compresión](../ktx2/README.md) con BASISU y work definidos. Ejecutar desde la raíz. Si se cambia el generador, actualizar mapas con encode y select_maps antes de capturar.

```sh
python -m art.technical.rivera.grocer.grocer
python -m unittest art.technical.rivera.grocer.test_grocer
python -m art.technical.rivera.grocer.capture "$work/node_modules"
```
