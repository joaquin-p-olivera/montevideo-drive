# Rivera · Instalaciones de fachada

[F0-66 · #400](https://github.com/joaquin-p-olivera/montevideo-drive/issues/400) · [Modelos, generador y visor](../../../../../art/technical/rivera/utilities/) · [Pasada lateral](pass.mp4) · [Mediciones](stats.json)

![Equipos y tendidos junto a las aberturas](comparison-0.jpg)

## Inspección de las piezas

| Unidad exterior clara | Unidad exterior envejecida |
|---|---|
| ![Rejilla, palas y tubería](split.jpg) | ![Óxido, serpentín lateral y tapa](aged.jpg) |

Las dos carcasas comparten dimensiones y cambian el esmalte, las marcas de corrosión y la banda de color. El ventilador es estático. LOD0 separa palas, boca, cuatro anillos, ocho radios y cubo. LOD1 simplifica la protección. LOD2 usa una vista frontal del ventilador pintada proceduralmente en el atlas. [Vista inferior de los apoyos y las conexiones](brackets.jpg).

| Bajante sobre cornisa | Cruce de cable y derivación |
|---|---|
| ![Codos y abrazadera](bypass.jpg) | ![Caja y tendido](box.jpg) |
| [Retorno al zócalo](foot.jpg) | [Remate superior](head.jpg) |

## Montaje para PE

Coordenadas glTF diestras en metros. El plano de apoyo es Z = 0, +Z apunta a la calle y +Y hacia arriba. Las medidas proceden de modelos del proyecto. DE confirmó en M-215-TA que faltan mediciones de los anclajes en Rivera. El visor es una prueba de encaje independiente.

| Archivo sin sufijo de LOD | Pivote y montaje |
|---|---|
| split / aged | Centro de la base de la carcasa proyectado al muro. Cuerpo de 0,80 × 0,55 × 0,30 m a 8 cm del muro. Ménsulas en X = ±0,27. Reservar X entre −0,41 y +0,58 para las conexiones, Y entre −0,20 y +0,55 y vuelo de 0,42. |
| foot | Pie en el muro, tramo de planta baja de 3,60 m. Codo de entrada al zócalo y desvío frente a la cornisa del garaje. Vuelo máximo de 0,275 m. |
| pipe | Tramo recto de 3 m con el extremo inferior en Y = 0. Tubo de diámetro 0,11 m y eje a 0,102 m del muro. |
| head | Codo superior. Colocar a continuación del último pipe. La placa termina a 0,29 m sobre el empalme. |
| span | Punto medio entre apoyos proyectado al muro. Extremos en X = ±1,80. Eje del cable principal a 0,217 m del muro. Flecha parabólica de 12 cm. |
| box | Punto de derivación proyectado al muro. Colocar a un sexto del vano, X = −1,20 e Y = −0,12 × 5/9 respecto del pivote de span. |

Para cada bajante del visor se usa foot en Y = 0, tres pipe en 3,60 / 6,60 / 9,60 y head en 12,60. Cambiar de nivel la columna completa y los tramos de cable contiguos juntos para mantener el mismo número de vértices en cada unión. LOD2 conserva la línea principal y elimina la secundaria. La abrazadera de planta baja apoya fuera de la cornisa. Adaptar el desvío si cambia el perfil del frente.

- El equipo sigue la carcasa y separación de soportes de [bdetails.js](../../../../../web/src/bdetails.js). Al sustituir una instancia de d.acs hay que resolver el muro y ajustar el pivote. El condensador específico de [Solano](../../../../../web/src/solano.js) mide 0,81 × 0,54 × 0,39 m y el [regional](../../../../../pipeline/regional_pbr_utilities.py) mide 0,90 × 0,64 × 0,35 m. Evitar duplicar equipos existentes.
- Del modelo regional se toman el diámetro de la bajante y la flecha del cable. Los apoyos y codos se adaptaron al módulo residencial. El cableado de fachada queda separado de la [red de alumbrado](../../../../../web/src/furniture.js). El visor no coloca postes ni modifica física, mapa o cliente.
- Fachada de ensayo de 28,80 m con ocho [garajes](../garages/), ocho [rebajes](../sidewalks/) y 24 [ventanas](../windows/). Los equipos van a X = +0,96, 1,16 m sobre cada piso. La ventana se centra en X = −0,28. La bajante ocupa X = −1,59 en tramos alternos. El tendido a 3,48 m pasa por encima de la ventilación del garaje y por delante del tubo. La semilla 400 mantiene la distribución al cambiar de LOD. Comprobar en la fachada de destino la separación de balcones, carteles, accesos y circulación.

## Cámara

| Serie | LOD0 | LOD1 | LOD2 |
|---|---|---|---|
| Frontal desde la calle | [3 m](front-3.jpg) | [15 m](front-15.jpg) | [40 m](front-40.jpg) |
| Oblicua a 41° | [3 m](angle-3.jpg) | [15 m](angle-15.jpg) | [40 m](angle-40.jpg) |
| Cámara fija a 9 m | [Cerca](comparison-0.jpg) | [Medio](comparison-1.jpg) | [Lejos](comparison-2.jpg) |

Tomas de 1920 × 1080 con campo vertical de 0,87 rad. Series de calle a 1,60 m de altura y distancia horizontal al muro. Los detalles usan cámaras a la altura de cada pieza. El [video](pass.mp4) recorre 18,60 m con la cámara a 1,32 m de altura y 6,40 m de la fachada. Son 61 cuadros a 1280 × 720 en LOD0 fijo, reproducidos a 20 fps. Revisar movimiento de las líneas finas y cambios de silueta en el cliente. Las distancias de las capturas son de comparación.

## Costos

| Pieza | LOD0 tris | LOD1 tris | LOD2 tris |
|---|---:|---:|---:|
| split o aged | 1.006 | 430 | 74 |
| pipe | 332 | 182 | 32 |
| foot | 624 | 362 | 132 |
| head | 152 | 82 | 44 |
| span | 336 | 152 | 56 |
| box | 258 | 162 | 90 |
| Instalaciones del visor | 22.880 | 10.984 | 2.784 |
| Con garajes, ventanas y rebajes | 51.720 | 21.968 | 7.568 |

21 GLB de 594.856 bytes en total. Un material PBR opaco y dos atlas PNG indexados de 1024². Color sRGB de 458.335 bytes y mapa lineal con rugosidad G y metalicidad B de 449.253 bytes. Total de 1.502.444 bytes. UV0 con margen de 7 px y oclusión aproximada en COLOR_0. Residencia estimada de los mapas en RGBA8 con mipmaps de 10,67 MiB si se comparten. Conservar los PNG junto a los GLB y resolverlos por URL completa.

El visor agrupa 12 aires, 20 piezas de bajante, 8 tramos de cable y 4 cajas mediante thin instances. Siete llamadas base con un LOD por escena. El contador de Babylon registra 16 con las referencias, excluyendo el muro de prueba, la calzada y las sombras. Las imágenes sí incluyen esos elementos. Mezclar niveles puede aumentar el costo. Mediciones WebGL en Chromium SwiftShader. Pendiente medir WebGPU en M2.

## Reproducción

Desde la raíz con Node 24, Python 3.12 en entorno virtual, Chromium en /usr/bin/chromium y FFmpeg con libx264.

```sh
(cd web && npm ci)
python -m pip install numpy==2.3.5 Pillow==13.0.0 playwright==1.62.0
python -m art.technical.rivera.utilities.utilities
python -m unittest art.technical.rivera.utilities.test_utilities
python art/technical/rivera/utilities/capture.py
python art/technical/rivera/utilities/capture.py --motion
```

Las pruebas regeneran los archivos en una carpeta temporal, verifican igualdad binaria y revisan triángulos, apoyo al muro, empalmes y separación de la cornisa, el tendido y el alféizar. Recursos originales bajo la [licencia MIT del proyecto](../../../../../LICENSE).
