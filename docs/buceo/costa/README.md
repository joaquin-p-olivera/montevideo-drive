# De Verdi a la costa por Solano López

El mapa de cobertura pasa de **39 a 53 mallas con algún frente trabajado** sobre 1363. Siete están sobre Solano y siete en la vereda de tierra de la Rambla República de Chile. Las mallas 1225 y 1226 forman una fachada continua. El conteo de mallas no equivale al de padrones ni certifica una cuadra completa.

Capturas del visor en Chromium, calidad media, a las 14 h y sin tráfico dinámico. En cada fila se usó la misma cámara en ambas versiones. Las pruebas de Actions repiten las vistas `solano_sur` y `chile` a partir del código de ambas ramas.

| Antes | Después |
|---|---|
| ![Patios al sur de Verdi](sbase-patios.jpg) | ![Frente de ladrillo y cocheras](rfinal-patios.jpg) |
| ![Tramo entre Mahoma y la playa](sbase-piedra.jpg) | ![Revestimiento vertical, logias y rejas](rfinal-piedra.jpg) |
| ![Jardines sobre la Rambla](rbase-costa.jpg) | ![Medianera y balcones vistos desde el este](r2-costa.jpg) |
| ![Mallas contiguas](rbase-torres.jpg) | ![Cinco líneas de balcones con barandas de vidrio](r2-torres.jpg) |
| ![Frentes bajos de la Rambla](rbase-palmas.jpg) | ![Vereda, retiros y viviendas](r2-palmas.jpg) |

## Evidencia y límites

Las fotos son de colaboradores de [Mapillary](https://www.mapillary.com/) bajo [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Los enlaces llevan a las tomas originales y su autoría. En el juego se usan geometrías y materiales propios. La ubicación se contrastó con la ortofoto, las veredas y los muros derivados de los datos municipales de Montevideo.

* **Solano entre Verdi y Mahoma**. Mallas 1058, 1054 y 1052. Las vistas de [la franja gris](https://www.mapillary.com/app/?pKey=1394911690907562), [el patio de ladrillo](https://www.mapillary.com/app/?pKey=319194949554791) y [las cocheras](https://www.mapillary.com/app/?pKey=222074052663977) son de noviembre de 2016. Los árboles ocultan partes de las aberturas.
* **Solano entre Mahoma y la Rambla**. Mallas 1217, 1215, 1213 y 1211. [Logias](https://www.mapillary.com/app/?pKey=773686743516258), [piezas rectangulares verticales](https://www.mapillary.com/app/?pKey=152436433518996) y [bandas y balcón](https://www.mapillary.com/app/?pKey=213235753700011). Las [vistas de abril de 2026](https://www.mapillary.com/app/?pKey=1317688096962145) miran hacia la playa. No muestran de frente toda la serie de 2016. Queda pendiente verificar los cambios posteriores de pintura y cerramientos. Se excluyó el solar [en obra en 2016](https://www.mapillary.com/app/?pKey=295051468965244).
* **Rambla**. Mallas 1224, 1225, 1226, 1227, 1229, 1230 y 1232. Se compararon [noviembre de 2026](https://www.mapillary.com/app/?pKey=1691680989272659), [balcones y lateral en mayo](https://www.mapillary.com/app/?pKey=1473017900636799), [jardines](https://www.mapillary.com/app/?pKey=26986754440979754) y [viviendas bajas](https://www.mapillary.com/app/?pKey=926413997113454). Las divisiones de vidrio, la profundidad de los balcones, las rejas y los límites del césped se estimaron a partir de vistas oblicuas y la ortofoto. La cubierta baja inclinada que sobresale de 1224 sigue en la geometría LiDAR. Se quitó una puerta que aparecía aislada encima.
* **Señales de la Rambla**. [Giro a la derecha prohibido](https://www.mapillary.com/app/?pKey=1005150861939990) y dos prohibiciones de estacionar [al oeste](https://www.mapillary.com/app/?pKey=2080048352915039) y [al este](https://www.mapillary.com/app/?pKey=27255078677463568). Los postes se ajustaron a la vereda y al intervalo entre palmeras. Sus coordenadas son aproximadas. La señalización es visual y queda pendiente codificar las restricciones en el grafo de tránsito.

## Controles

Desde `web`, ejecutar `npm run build`, `node tools/check-solano.mjs`, `node tools/check-signals.mjs` y `python tools/check-coverage.py`. Las pruebas comprueban anclajes de muros, continuidad vertical en las cinco barandas, sustitución de accesos, posición de los postes en la vereda y orientación de las placas. Las comparaciones con renderizado por software no miden los FPS de una PC con GPU.
