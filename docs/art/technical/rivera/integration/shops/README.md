# TA-1 · TaTa Express y Grido en Play

Segunda entrega de [F0-128](https://github.com/joaquin-p-olivera/montevideo-drive/issues/558). La referencia para la lectura desde el auto es el [concepto de DA](https://github.com/joaquin-p-olivera/montevideo-drive/pull/560). La identidad, trama de aberturas y marquesinas siguen el [relevamiento de la esquina](../../../../../solano/rivera/README.md) y las cotas de `expressSide` y `express` en `web/src/solano.js`. Se conservan el frente de Rivera de 18 m, la vuelta de 10 m por Solano López, las franjas esmeriladas, la banderola y los rótulos. La disposición interior, la mercadería, los precios ilustrativos y el desgaste son interpretaciones. No se atribuyen productos, promociones o un plano de planta al comercio real.

| Lugar | Intervención | Profundidad disponible |
| --- | --- | --- |
| Grido | Caja de atención, vasos, panel y cubetas con relieve. Labio de chapa y dos focos en la marquesina azul. | 3,45 m |
| Acceso TaTa | Alfombra, perfiles, góndolas laterales, lectores en los dos laterales y paso central libre. | 3,45 m |
| Vidrieras de TaTa | Heladeras con botellas modeladas, estantes laterales y cajones de fruta escalonados con tarjetas. El paño central de Rivera mantiene su imagen y el equipamiento previo. | 1,47 m |
| Dos vidrieras contiguas a la esquina | Exhibidores bajos de fondo reducido, sin heladeras. | 0,49 m |

La esquina conserva las marquesinas fijas y los accesos registrados. Quedan fuera de esta intervención los toldos de lona, las persianas sin confirmar y los frentes ficticios completos. No se agregan colisionadores, NPC, luces dinámicas ni cambios de geodatos. Los interiores son vitrinas visuales sin acceso jugable.

## Reutilización y costo

- `displays/market` aporta los cajones y perfiles de fruta de `Bay.display`. `interiors/market` aporta la heladera, botellas y mostrador de `Room.fridge` y `Room.counter`. Se extraen las piezas en LOD0 al generar la receta. El kit de caja lleva el acabado azul en Grido.
- La receta en milímetros agrupa los perfiles de revolución. El ensamblado reutiliza las tandas de geometría del barrio. No se descargan GLB, texturas ni carteles nuevos. La selección espacial y distancia de dibujo siguen las del frente anfitrión. Las piezas no tienen un cambio de LOD independiente.
- Las luces y el color de los interiores usan los materiales existentes de [#563](https://github.com/joaquin-p-olivera/montevideo-drive/pull/563). El vidrio de los cinco paños intervenidos tiene un tinte menos azulado y conserva la transparencia y las reflexiones de PE. El paño fotográfico, los accesos y otros comercios conservan su vidrio anterior.
- Los ensayos de geometría verifican las ocho aberturas, la posición de las piezas, los límites de cada recinto y el paño protegido. El respaldo sin salas profundas conserva el mobiliario procedural anterior.

## Comparación visual

Izquierda en `c5419ad` y derecha en TA-1. Abrir cada par al tamaño original para distinguir la mercadería. En marcha el cambio se concentra en los segundos de aproximación. Se mantienen los reflejos, los marcos y los carteles que tapan parcialmente el interior según el ángulo de observación.

| Cámara | Día | Lluvia | Noche |
| --- | --- | --- | --- |
| GT alineado con Rivera | [12 h](day.jpg) | [12 h](rain.jpg) | [22 h](night.jpg) |
| GT orientado hacia la esquina | [12 h](day-angle.jpg) | [12 h](rain-angle.jpg) | [22 h](night-angle.jpg) |
| Frente de Rivera | [12 h](day-front.jpg) | [12 h](rain-front.jpg) | [22 h](night-front.jpg) |
| TaTa | [Vidrieras](day-market.jpg) | | [Vidrieras](night-market.jpg) |
| Grido | [Mostrador](day-grido.jpg) | | [Mostrador](night-grido.jpg) |

- [Acceso TaTa](day-door.jpg) y [retorno sobre Solano](day-return.jpg).
- [Frontal a 3 m](case.jpg), [45° a 3 m](angle.jpg), [15 m](street.jpg) y [aproximación a 40 m](gt40.jpg).
- [Pasada continua del GT y repetición a un cuarto de velocidad](gt.mp4). Los 40 cuadros cubren 2 s de simulación a 20 muestras por segundo. Se avanza a pasos de 1/60 s con acelerador sostenido. La velocidad de reproducción no representa los FPS de la máquina de prueba.

## Reproducción

Desde la raíz, con las dependencias de web instaladas, Python con Pillow, NumPy y Playwright, y Chromium local. El primer comando solo es necesario al editar las piezas. Repetir la captura con el mismo script apuntando al directorio web compilado de `c5419ad` para la columna izquierda.

```sh
python -m art.technical.rivera.integration.shop_parts
(cd web && npm run build && node --test tools/babylon/shop-furniture.test.mjs)
python -m art.technical.rivera.integration.shop_review web /tmp/shops
DRIVE=1 python -m art.technical.rivera.integration.shop_review web /tmp/gt
```

Play normal incluye el cambio directamente. El banco de captura usa el modo de prueba de Play para fijar la posición del GT, exposición, hora y clima. No activa Showcase ni un interruptor de contenido. Se avanza 110 pasos de 1/60 s para la transición de PE. Las vistas de inspección usan cámara libre. En movimiento se oculta la interfaz para que el minimapa no tape las vidrieras.

## Mediciones

[CSV de cuadros consecutivos](gt.csv) y [CSV de vistas fijas](views.csv). En ambos, proposal 0 indica la base y 1 la propuesta. Misma máquina Linux de 4 CPU, Chromium WebGPU por SwiftShader. GT a 960 × 540, imágenes fijas a 1280 × 720. La mayor diferencia de posición en la ruta fue 0 m.

| Recorrido, 40 cuadros | Antes | Después |
| --- | ---: | ---: |
| Llamadas p95 | 943 | 943 |
| Triángulos activos p95 | 3.036.808 | 3.042.058 |
| Geometría residente máxima, bytes | 74.549.326 | 74.731.282 |
| Mediana por muestra, ms | 6.972,9 | 6.640,6 |
| p95 por muestra, ms | 7.913,4 | 7.561,6 |

Los 40 pares dieron +5.250 triángulos activos y cero llamadas adicionales. El contador de triángulos incluye las pasadas activas. En tomas con reflejos llega a +7.000. El lote fuente crece 181.956 bytes. La residencia y los recuentos globales de texturas fluctúan por la carga progresiva. No hay una textura propia nueva. El JS compilado de Play pasa de 9.137.240 a 9.145.269 bytes, de 2.281.126 a 2.284.218 con gzip nivel 6.

El tiempo cubre tres pasos, una presentación y la espera de la cola WebGPU, excluyendo la captura. p95 por rango más próximo, muestra 38 de 40 ordenadas. Es una pasada por versión en GPU por software. La diferencia de tiempo no demuestra una aceleración. Falta medir en M2 de 16 GB con GE y PE. Para DA y PE quedan la intensidad nocturna de Grido y la zona sobreexpuesta a la izquierda de la vista oblicua con lluvia, presente también en la base.

### Arranque sin parámetros

[Play con la interfaz y el GT](start.jpg), desde `play.html` sin parámetros. El arranque simultáneo con otra captura en SwiftShader entró en WebGL 2 compatible. Repetido sin otra instancia, el indicador del menú confirmó WebGPU antes de pulsar Jugar.

```sh
START=1 python -m art.technical.rivera.integration.shop_review web /tmp/start
```
