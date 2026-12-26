# Rivera · Cuatro comercios de detalle

[PR #473](https://github.com/joaquin-p-olivera/montevideo-drive/pull/473) · [Modelos, generadores y visor](../../../../../art/technical/rivera/shops/) · [Almacén](../grocer/README.md) · [Kit liviano](../displays/README.md)

Cada par muestra la misma cámara, luz, vereda, orientación y nivel de detalle en Babylon 9.40. Las dos versiones cargan KTX2. Capturas de 1600 × 900 en Chromium 156 con WebGL SwiftShader. Pulsá una imagen para abrirla completa.

## Farmacia del Parque

El cartel verde, la cruz saliente y la escalera de productos marcan tres alturas. Las cajas del fondo alternan presentación y los envases cercanos tienen formas, tapas y etiquetas propias.

| Antes | Después |
|---|---|
| [![Farmacia original](before/pharmacy.jpg)](before/pharmacy.jpg) | [![Farmacia revisada](after/pharmacy.jpg)](after/pharmacy.jpg) |
| [![Exhibidor original](before/pharmacy-detail.jpg)](before/pharmacy-detail.jpg) | [![Exhibidor revisado](after/pharmacy-detail.jpg)](after/pharmacy-detail.jpg) |

## Panadería La Espiga

Bandejas a distinta altura, flautas y bizcochos con corteza, precios y un letrero colgante. El vano central conserva la vista desde la vereda.

| Antes | Después |
|---|---|
| [![Panadería original](before/bakery.jpg)](before/bakery.jpg) | [![Panadería revisada](after/bakery.jpg)](after/bakery.jpg) |
| [![Bandejas originales](before/bakery-detail.jpg)](before/bakery-detail.jpg) | [![Bandejas revisadas](after/bakery-detail.jpg)](after/bakery-detail.jpg) |

## Café El Ceibo

La lona y la madera tienen desgaste propio. La pizarra, las tazas con asas, el pie con alfajores y el menú del fondo conservan la separación entre la barra y las mesas.

| Antes | Después |
|---|---|
| [![Café original](before/cafe.jpg)](before/cafe.jpg) | [![Café revisado](after/cafe.jpg)](after/cafe.jpg) |
| [![Barra original](before/cafe-detail.jpg)](before/cafe-detail.jpg) | [![Barra revisada](after/cafe-detail.jpg)](after/cafe-detail.jpg) |

## Indumentaria Orilla

Prendas con trama textil, cuellos, etiquetas y hebillas. La pila de ropa doblada queda entre dos bustos de distinta altura. La promoción ocupa un paño lateral.

| Antes | Después |
|---|---|
| [![Tienda original](before/fashion.jpg)](before/fashion.jpg) | [![Tienda revisada](after/fashion.jpg)](after/fashion.jpg) |
| [![Prendas originales](before/fashion-detail.jpg)](before/fashion-detail.jpg) | [![Prendas revisadas](after/fashion-detail.jpg)](after/fashion-detail.jpg) |

## Lectura en conjunto

| Antes | Después |
|---|---|
| [![Aproximación original](before/approach.jpg)](before/approach.jpg) | [![Aproximación revisada](after/approach.jpg)](after/approach.jpg) |
| [![Original a 15 m](before/row-15.jpg)](before/row-15.jpg) | [![Revisión a 15 m](after/row-15.jpg)](after/row-15.jpg) |
| [![Original a 40 m](before/row-40.jpg)](before/row-40.jpg) | [![Revisión a 40 m](after/row-40.jpg)](after/row-40.jpg) |

El visor aísla los cuatro módulos. Primer plano y aproximación usan L0, la toma a 15 m fuerza L1 y la de 40 m fuerza L2 con un campo más estrecho. La fila, los nombres y las ofertas son ilustrativos. Falta validar la correspondencia de cada frente con DE, la lectura sin rótulos en movimiento con DA y los reflejos y tiempos de cuadro en WebGPU M2 con PE.

## Costos y encastre

| Módulo | Triángulos L0 / L1 / L2 | GLB en kB L0 / L1 / L2 |
|---|---:|---:|
| Farmacia | 3002 / 2062 / 1052 | 284 / 196 / 101 |
| Panadería | 6932 / 2654 / 956 | 654 / 252 / 92 |
| Café | 3896 / 2890 / 1292 | 368 / 274 / 124 |
| Indumentaria | 3578 / 2670 / 1320 | 338 / 253 / 126 |
| **Cuatro revisados** | **17.408 / 10.276 / 4620** | **1645 / 975 / 443** |

[Antes](before/stats.json) y [después](after/stats.json) se midieron ocho llamadas de dibujo en el pase principal de los cuatro locales, excluyendo vereda, fondo y sombras. Dos materiales por módulo. La geometría próxima anterior sumaba 14.718 triángulos.

- El conjunto anterior comparte 209.047 bytes KTX2 con el almacén básico. Los cuatro locales nuevos comparten **1.564.413 bytes** propios. Sus tres PNG de respaldo suman 6.025.874 bytes. El almacén de detalle conserva sus propios mapas. Con ambos juegos de detalle se necesitan 3.044.370 bytes de texturas únicas.
- Color ETC1S sRGB 2048², normales UASTC lineales 1024² y rugosidad y metalicidad UASTC lineales 512². Los formatos ETC2 y ASTC confirmados por Babylon suman 4,33 MiB con mipmaps para estos cuatro locales si se comparten. Se excluyen decodificador, asignaciones y cachés. Ver [mediciones por archivo](../ktx2/metrics.json).
- Mismo origen y vano de 5,40 × 3,60 m que el kit liviano, fondo de 3,38 m, frente hacia +Z. Elegir una sola familia por vano. Distinguir shops, grocer y displays en la caché de materiales. El visor usa realces de iluminación precalculados por vértice. No se agregaron luces dinámicas ni cambios al motor.

## Reproducción y créditos

Se reutilizan la geometría del kit de TA y el generador de desgaste del almacén. Gráficas originales con DejaVu y detalle de luminancia de [Concrete Pavement de Charlotte Baglioni, Poly Haven, CC0](../../../../../web/public/textures/CREDITS.md). Desde la raíz, con el entorno del [kit de compresión](../ktx2/README.md) y work definido, ejecutar los siguientes comandos. Si cambian los PNG, regenerar los KTX2 con encode y select_maps antes de capturar.

```sh
python -m art.technical.rivera.shops.shops
python -m unittest art.technical.rivera.shops.test_shops
python -m art.technical.rivera.shops.capture "$work/node_modules"
```
