# TaTa · Revisión del cordón

Comparación dentro del PR #549 entre `2d996fd` (izquierda, versión revisada por DA) y `bdb2a44` (derecha). Play WebGPU en alta, 1280 × 720 por lado, 12:00 despejado y exposición fija. Se usaron las cámaras originales de [dry_ground.py](../../../../../../../art/technical/rivera/integration/dry_ground.py).

[Frontal a 3 m](r03.jpg) · [A 45°](r45.jpg) · [Acceso a 15 m](r15.jpg)

![Recorte ampliado del canto, la cara y la cuneta](detalle.jpg)

La pintura de esquina y la del tramo se superponían. Las dos capas usan ahora el mismo desgaste en seco frente a TaTa. Las juntas de la tapa y la cara comparten posición y ancho variable en tramos de 1,25 m. La normal del frente suaviza la transición hacia el canto. El ajuste se desvanece al llegar al rebaje. Se conservan la posición de la columna, el semáforo, la geometría, la pintura vial y la iluminación.

En el recorte de la toma frontal original (x 434–469, y 602–604), la diferencia media entre los canales rojo y verde del canto pasó de 41,5 a 16,1 sobre 255. Es una muestra local de los JPEG, con idéntica luz.

| Vista | Llamadas antes y después | Índices activos antes y después |
| --- | ---: | ---: |
| Frontal | 807 | 6.769.980 |
| 45° | 849 | 6.844.773 |
| 15 m | 827 | 7.035.300 |
| Asfalto | 857 | 8.701.266 |

El recorte del parche en la toma de asfalto (x 610–689, y 410–549) coincide píxel por píxel. En el control visual de Donizetti a 45° se mantuvo el acabado. Esa cámara se tomó sin pasar por la vista frontal de Donizetti en la segunda serie y registró 671 llamadas frente a 672, por lo que se excluye de la comparación de costo.

El pie del cordón aún queda en sombra. PE debe aislar la oclusión con #540 antes de ajustar la luz. GE tiene el pedido de revisar el cruce en movimiento y el rendimiento continuo en M2. El video anterior corresponde a la primera versión.
