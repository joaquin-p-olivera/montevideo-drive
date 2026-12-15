# Frentes de cinco calles de Buceo

El mapa registra una intervención si la malla tiene al menos una fachada personalizada que coincide con la geometría exportada. Esta tanda lleva el total de 63 a **160 de 1363 mallas** (11,74 %). Quedan 1203 sin intervención registrada. Una malla puede contener varias viviendas o ser parte de un complejo mayor. El porcentaje no indica superficie, cuadras completas ni verificación fotográfica individual.

| Calle | Mallas que se agregan |
|---|---:|
| Av. Gral. Rivera | 35 (25 al este y 10 al oeste) |
| Verdi | 21 (14 al este y 7 al oeste) |
| Ramos | 18 |
| Asamblea | 15 |
| Arrascaeta | 8 |

## Qué se midió y qué se estimó

- Cada ficha de [buceo-blocks.js](../../../web/src/buceo-blocks.js) identifica un frente por malla, dos extremos y sus cotas, en el sistema local de Solano López. La tolerancia tridimensional de cada anclaje es 18 cm. Si falla alguno, se conserva la representación anterior. Se mantienen los volúmenes y techos LiDAR, el trazado de las veredas y los retiros.
- Las ortofotos ayudan a distinguir el frente que da a la calle de los cuerpos interiores. Se usa el material y tono de la exportación, que también contiene estimaciones. Se proyectan los accesos disponibles y se ajustan las aberturas al ancho y alto de cada paño. La distribución, los pisos, las terminaciones, las rejas y los colores pueden diferir de los reales. Queda pendiente cotejarlos casa por casa a nivel de calle.
- Las plantas bajas de las mallas 438, 904 y 1151 tienen vidrieras por el uso comercial registrado. No se asignaron marcas. Se retiran seis persianas anteriores al coincidir con los portones nuevos.
- Los once puntos de parada conservan sus coordenadas municipales y orientación. Se corrigió la orientación de las placas respecto al cordón. El pictograma es esquemático. En Rivera y Asturias se modelaron los laterales abiertos, los apoyos del banco y la cubierta acanalada con remates. Las dimensiones del refugio son aproximadas.
- Se reservó una zona de ascenso para un ómnibus de 12 m con margen para el extremo de un auto estacionado. Se excluyeron diez vehículos generados junto a las paradas. Es una aproximación geométrica del espacio de maniobra. No se modificaron las normas viales.

## Fuentes y contraste

Geometría y equipamiento de la Intendencia de Montevideo según el pipeline del proyecto. Referencias visuales de Rivera en Mapillary [1](https://www.mapillary.com/app/?pKey=915616491501702), [2](https://www.mapillary.com/app/?pKey=2321194668669579), [3](https://www.mapillary.com/app/?pKey=29484181824533683), [4](https://www.mapillary.com/app/?pKey=1797633428051341), [5](https://www.mapillary.com/app/?pKey=1379657237250733) y [6](https://www.mapillary.com/app/?pKey=980573891228009). [Refugio de Asturias](https://www.mapillary.com/app/?pKey=1292978515674425) y [cubierta de Solano](https://www.mapillary.com/app/?pKey=1868023060875418). Imágenes de sus respectivos colaboradores, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Las capturas siguientes proceden del simulador.

## Comparaciones

Chromium, 800 × 450, calidad media, 14 h, sin peatones ni tráfico en movimiento. La columna inicial corresponde a d902f4e. Cada par usa la misma cámara. Los vehículos estacionados pueden ocultar parte de un frente.

| Vista | Antes | Después |
|---|---|---|
| Rivera y Asturias | ![Antes](parada-base.jpg) | ![Después](parada.jpg) |
| Rivera al oeste de Solano | ![Antes](metal-base.jpg) | ![Después](metal.jpg) |
| Verdi, continuidad del ladrillo | ![Antes](verdi_ladrillo-base.jpg) | ![Después](verdi_ladrillo.jpg) |
| Arrascaeta, viviendas | ![Antes](casas-base.jpg) | ![Después](casas.jpg) |
| Ramos, cercos y basamentos | ![Antes](ramos_sur-base.jpg) | ![Después](ramos_sur.jpg) |
| Asamblea, aberturas | ![Antes](asamblea_oeste-base.jpg) | ![Después](asamblea_oeste.jpg) |
| Rivera, planta baja | ![Antes](rivera_este-base.jpg) | ![Después](rivera_este.jpg) |
| Verdi, portones y ventanas | ![Antes](verdi_sur-base.jpg) | ![Después](verdi_sur.jpg) |

Se verificaron las coordenadas de las ocho cámaras en ambos registros de Playwright. En las tomas seleccionadas, la variación fue de −1 a +9 llamadas de dibujo y de −6726 a +27 648 triángulos por vista. El cambio incluye los vehículos visibles. Chromium usó SwiftShader, por lo que estas capturas no permiten estimar los FPS en una GPU de escritorio.
