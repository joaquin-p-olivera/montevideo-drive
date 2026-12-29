# F0-110 · Paradas en Play

Las once paradas mantienen sus posiciones, cotas y orientaciones de Buceo. Al abrir Play se usan diez instancias de la biblioteca y la variante especial de Asturias. La simulación sigue usando el inventario original. El filtrado solo afecta a la geometría dibujada.

## Rivera y Solano López

Joaquín confirmó estas tres tipologías. La correspondencia usa una tolerancia de 25 cm en coordenadas locales, independiente del orden de exportación. Los índices sirven para localizar cada punto en la versión de [props.json](../../../../../../web/public/assets/props.json) de la prueba.

| Punto | Antes · 473c463 | Después · #520 |
| --- | --- | --- |
| 6 · madera | ![Antes](before/timber.jpg) | ![Después](after/timber.jpg) |
| 4 · metal | ![Antes](before/metal.jpg) | ![Después](after/metal.jpg) |
| 3 · poste | ![Antes](before/pole.jpg) | ![Después](after/pole.jpg) |

## Otras ocho paradas

| Índices | Presentación | Fundamento |
| --- | --- | --- |
| 0, 1, 2 | Refugio metálico | Tipo 2 del exportador. Incluye el valor por defecto si no hubo coincidencia municipal. |
| 5, 7, 8 | Poste | Tipo 0. Puede representar falta de información o ausencia de cubierta. |
| 9 | Madera abierta | Se conserva la geometría específica de [Rivera y Asturias](https://www.mapillary.com/app/?pKey=1292978515674425). |
| 10 | Madera | Tipo 1, reservado por el exportador para madera declarada. Se usa la forma del kit. El color del techo queda por verificar. |

La [selección visual](../../../../../../web/src/rivera-lab/stop-sites.js) usa poste si falta el tipo o es desconocido. Conserva la variante publicitaria donde el exportador la indique. Los valores predeterminados son aproximaciones visuales. No se comprobó fotográficamente cada punto ni se modificó el pipeline municipal.

## Costo y reproducción

Los tres modelos comparten materiales e instancias por modelo y nivel. Cambian a 24, 62 y 195 m con 5 m de histéresis. Los nueve GLB con extensión Basis pesan 474.292 bytes y los tres mapas KTX2 suman 722.569 bytes. Se conserva el respaldo PNG. [Triángulos por modelo y nivel](../../integration/models.csv). Pendiente medir p95 y memoria en M2.

En la prueba de arranque sin parámetros se cargaron los mismos archivos de Solano que en las tomas nuevas. Pasaron de 8.810.592 a 10.007.453 bytes únicos. El incremento fue de 1.196.861 bytes. Sumando todas las respuestas de las tomas, incluidas las repeticiones entre niveles, se pasó de 29.934.509 a 37.455.834 bytes declarados. La transferencia de red en producción depende de la caché.

Comparación de Play en Chromium WebGPU con SwiftShader, 1600 × 900, calidad ultra, 16 h, despejado y exposición fija. Los parámetros del capturador habilitan las cámaras de prueba. Para jugar basta con abrir Play. Comparar [registro anterior](before/network.json) y [registro nuevo](after/network.json) por URL única, dado que las respuestas repetidas pueden salir de caché.

Desde la raíz, usar el capturador de esta rama con el build de 473c463 para la pasada before y con el build de la rama para after.

```sh
(cd web && npm run build:babylon)
python -m art.technical.rivera.integration.showcase /tmp/paradas after
python -m unittest art.technical.rivera.stops.test_stops art.technical.rivera.integration.test_integration
(cd web && node --test tools/babylon/rivera-block.test.mjs tools/babylon/solano-ktx2.test.mjs)
```
