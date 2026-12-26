# Rivera · Desgaste urbano localizado

[F0-82 · #440](https://github.com/joaquin-p-olivera/montevideo-drive/issues/440) · [Generador, atlas y GLB](../../../../../art/technical/rivera/wear/) · [Cámara de conducción](approach.mp4) · [Mediciones](stats.json)

| Paños de referencia | Paños con desgaste |
|---|---|
| ![Referencia frontal](before-3.jpg) | ![Desprendimiento y reparación](after-3.jpg) |
| ![Calle de referencia](street-before.jpg) | ![Calle con desgaste](street-after.jpg) |
| ![Baldosas sanas](walk-before.jpg) | ![Baldosas reparadas](walk-after.jpg) |

Las parejas mantienen cámara, iluminación, entorno y nivel de detalle. Se alternan dos grupos de superficies opacas que ocupan los mismos huecos. El escenario de ensayo usa ventanas, accesos, veredas y portones de la biblioteca. Las averías son sintéticas, sin asignación a direcciones reales.

## Baldosas faltantes y partidas

| Vereda intacta | Huecos y fragmentos |
|---|---|
| ![Antes](broken-before.jpg) | ![Después](broken-walk.jpg) |

![Detalle de la base y los cantos](broken-close.jpg)

[Desde la calzada](broken-road.jpg) · [LOD0](broken-lod0.jpg) · [LOD1](broken-lod1.jpg) · [LOD2](broken-lod2.jpg)

En broken se retiran dos baldosas completas de 30 × 30 cm. Las piezas vecinas tienen cortes diagonales, juntas abiertas y pequeñas inclinaciones. La base queda 49 mm por debajo de la cota de vereda y el fragmento más alto sobresale menos de 6 mm. Conservar espacio bajo la superficie para que se vea el fondo. Los dos primeros niveles incluyen los cantos de los fragmentos y cascotes sueltos. El último mantiene la abertura, el fondo y las caras superiores. Se reutilizan regiones de paving y patch del mismo atlas, sin mapa adicional. Las colisiones quedan fuera de este visor.

## Selección de piezas

| Pieza | Uso sugerido | Cantidad en escena |
|---|---|---:|
| wall | Base de revoque con zócalo pintado | 2 |
| [damp](damp.jpg) | Humedad ascendente y depósitos claros al pie del muro | 1 |
| [rust](rust.jpg) | Chorreaduras bajo extremos de un alféizar | 1 |
| [spall](spall.jpg) | Pintura y revoque desprendidos con ladrillo expuesto | 1 |
| [fissure](fissure.jpg) | Fisura ramificada desde una abertura | 1 |
| paving | Baldosas de 30 cm | 4 |
| [broken](broken-walk.jpg) | Dos baldosas ausentes y piezas partidas | 1 |
| [slab](slab.jpg) | Fisura entre baldosas y bordes rotos | 2 |
| [patch](patch.jpg) | Reparación de mortero sobre un grupo de baldosas | 2 |

[Detalle del mortero](chips.jpg) · [Detalle de la fisura](detail.jpg)

Los siete daños están reunidos en tres frentes para poder compararlos. Para una calle real, elegir primero los puntos observados por DE y graduar la frecuencia con DA. La separación entre reparaciones importa especialmente al conducir. Evitar repetir dos manchas idénticas en paños contiguos.

## Montaje y mapas

- Metros, +Y vertical y +Z hacia la calle. El muro ocupa 2,40 × 1,03 m bajo la ventana, con pivote al centro del borde inferior. El pavimento ocupa 2,40 × 1,20 m y parte de la línea de fachada hacia +Z. En ambos casos X va de −1,20 a 1,20.
- Reemplazar la cara correspondiente. Dejar libre la profundidad del relieve y conservar la geometría de respaldo por detrás. Una segunda cara coplanar puede parpadear o tapar el daño. El desgaste llega a 20 mm dentro del muro y a unos 7,4 mm bajo el parche de mortero en el ejemplo. El perímetro permanece a cota cero. Los paños son visuales y de una sola cara.
- PE ya dispone de envejecimiento ambiental en [corner-finish.js](../../../../../web/src/babylon/corner-finish.js) y [exposure.js](../../../../../web/src/babylon/exposure.js). Revisar el contraste con esos efectos antes de combinar materiales. No se modificaron el renderer, los datos ni las colisiones.
- Los GLB usan paint.png en color y surface.png con rugosidad en verde y metalicidad nula en azul. El color incluye microcontraste en los bordes para conservar su lectura al simplificar la malla. El relieve real es más amplio que las grietas finas.
- [masks.png](../../../../../art/technical/rivera/wear/masks.png) es un recurso de edición independiente. Rojo controla manchas y humedad, verde fisuras, azul pérdida o reparación de material. Leer como datos lineales. No lo carga el visor. Los tres mapas tienen 1024², dos columnas y cuatro filas según el orden de la tabla excluyendo broken. Cada celda de 512 × 256 tiene siete píxeles de margen replicado. Para cambiar la apariencia horneada editar el generador y regenerar los mapas.
- Arte original generado con NumPy, SciPy y Pillow. La semilla modifica el grano, las manchas y los recorridos de grietas. Se mantienen los puntos principales y las dimensiones de los módulos.

## Costos

| Geometría | LOD0 | LOD1 | LOD2 |
|---|---:|---:|---:|
| broken | 428 | 188 | 36 |
| Paño con relieve continuo, por unidad | 576 | 64 | 2 |
| Cada paño plano (wall, paving, rust) | 2 | 2 | 2 |
| 15 paños con desgaste y referencias intercaladas | 4.474 | 650 | 64 |
| Conjunto de módulos importados visible | 25.456 | 8.932 | 3.160 |

Nueve llamadas medidas para el kit, una por variante visible con instancias y nivel uniforme, un material PBR opaco. Se midieron 26 llamadas con los módulos de contexto. El contador excluye la calzada, los rellenos de fachada y las sombras. La referencia limpia se oculta durante la medición. Los paños reciben sombra y no proyectan sombras adicionales en el visor.

Los 27 GLB suman 400.384 bytes. Los dos PNG de ejecución suman 823.167 bytes, para un total de 1.223.551 bytes. Con las máscaras de edición son 1.381.697 bytes. Si los dos mapas compartidos se expanden a RGBA8 con mipmaps completos, ocupan unos 10,67 MiB en GPU. El peso de los PNG representa almacenamiento y transferencia.

## Validación

| Distancia horizontal | Referencia | Desgaste |
|---|---|---|
| 3 m | [Antes](before-3.jpg) | [Después](after-3.jpg) |
| 15 m | [Antes](before-15.jpg) | [Después](after-15.jpg) |
| 40 m | [Antes](before-40.jpg) | [Después](after-40.jpg) |

Comparación con cámara fija a 2,35 m en [LOD0](compare-0.jpg), [LOD1](compare-1.jpg) y [LOD2](compare-2.jpg). Los demás módulos del visor también cambian de nivel. El video reproduce 36 m a 43,2 km/h en 61 cuadros de 1280 × 720 a 20 fps. Se cambia de nivel por escena para inspección. Visor Babylon WebGL en Chromium 156 con SwiftShader. Queda medir WebGPU en M2 con la iluminación del juego.

Desde la raíz, con Python, NumPy, SciPy, Pillow, Playwright y las dependencias de web instaladas. Las capturas requieren Chromium en /usr/bin/chromium y FFmpeg con libx264.

```sh
python -m art.technical.rivera.wear.wear
python -m unittest art.technical.rivera.wear.test_wear
python -m art.technical.rivera.wear.capture
python -m art.technical.rivera.wear.capture --motion
python -m art.technical.rivera.wear.wear --seed 441 --output /tmp/rivera-wear-441
```

Las pruebas verifican regeneración byte a byte, variación de semilla, máscaras, UV, orientación de triángulos, cotas de borde y profundidad.
