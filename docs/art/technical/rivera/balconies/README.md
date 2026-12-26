# Rivera · Balcones modulares

> [Revisión de materiales F0-89](../finishes/README.md) · Para los GLB actuales incluir también `normal.png`. Las capturas y los pesos de esta ficha corresponden a la entrega original.

[F0-61 · #385](https://github.com/joaquin-p-olivera/montevideo-drive/issues/385) · [Generador, modelos y visor](../../../../../art/technical/rivera/balconies/) · [Costos por escena](stats.json) · [Recorrido de ida y vuelta](approach.mp4)

![Encuentro de losa, goterón y esquina](corner-glass-0-3-40.jpg)

## Revisión visual A02

| Hierro y madera | Vidrio y aluminio | Antepecho revocado |
|---|---|---|
| ![Hierro](single-iron-0-3-35.jpg) | ![Vidrio](single-glass-0-3-35.jpg) | ![Macizo](single-solid-0-3-35.jpg) |
| [Frente a 3 m](single-iron-0-3-0.jpg) | [Frente a 3 m](single-glass-0-3-0.jpg) | [Frente a 3 m](single-solid-0-3-0.jpg) |

| 3 m · LOD0 | 15 m · LOD1 | 40 m · LOD2 |
|---|---|---|
| ![Apoyo y goterón](facade-iron-0-3-0.jpg) | ![Divisores y persianas](facade-iron-1-15-0.jpg) | ![Bandas de losa](facade-iron-2-40-0.jpg) |

Cámara de calle a 1,60 m, distancias horizontales al muro y campo vertical de 1,08 rad. Los módulos aislados se ven desde el nivel del balcón. Comparar los tres LOD con cámara fija a [16 m](facade-iron-0-16-0.jpg) · [medio](facade-iron-1-16-0.jpg) · [lejano](facade-iron-2-16-0.jpg) y en esquina a [15 m](corner-glass-0-15-40.jpg) · [medio](corner-glass-1-15-40.jpg) · [lejano](corner-glass-2-15-40.jpg).

![Seis edificios y 48 balcones a 40 m](block-iron-2-40-0.jpg)

El [video](approach.mp4) recorre 40 → 3 → 40 m en oblicua a 36,9° desde el nivel del primer balcón. Se vuelve a renderizar cada posición al regresar. Los 39 pares de imágenes JPEG coincidieron byte por byte antes de codificar el MP4 de 1280 × 720. Los cambios a 25 y 9 m repiten posición para aislar el salto de LOD. La cámara avanza un metro por cuadro a 12 fps de reproducción. El recorrido sirve para revisar geometría y repetición. El tiempo de reproducción es independiente del rendimiento.

La [grilla de ventanas](../windows/stats.json) de semilla 53 fija la caída por vano. Cada fila usa las primeras cuatro columnas en pares puerta y ventana. La esquina agrega la quinta y la primera para el lateral. Los desagües alternan entre cuatro posiciones por piso con una marca vertical localizada. Los materiales de fondo sí se repiten. A 3 m se ve el canal bajo el canto, a 15 m se separan divisor, vidrio y persiana y a 40 m domina la línea de losa. Los barrotes finos llegan a ocupar menos de un píxel. Revisar centelleo y orden de transparencia en movimiento con la cámara y el antialiasing de PE.

## Montaje en metros

DE confirmó en M-175 que las medidas por tramo siguen sin relevarse. El ancho de 4,80 m y el piso de 3 m son hipótesis de ensayo. Vuelo de 1,10 m, espesor de 0,18 m y baranda de 1 m siguen las cotas de diseño de balcony-instances.js. PE conserva la selección de bordes, la validación de apoyo con balconySupport y el recorte de vanos. Usar sólo en tramos con apoyo comprobado. El visor construye un muro de prueba con huecos reales.

- Coordenadas glTF diestras. +Y arriba y +Z hacia la calle. Pivote en el centro del borde contra el muro, a nivel de piso terminado. Sufijo -0, -1 o -2 según LOD. Mantener los PNG junto a los GLB de esta carpeta.
- Repetir iron, glass o solid cada 4,80 m en X. Incluyen losa y frente. El eje del pasamanos está en Z = 1,04. Agregar return de la misma familia en los extremos libres a 6 cm del borde, Z = 0,52 y giro Y de ±90°. Colocar screen en las medianeras entre unidades.
- Para girar a la derecha en X = 0, terminar el último tramo en ese eje. Centrar corner en X = 0,55 y Z = 0. Usar dos retornos en (0,52, 1,04) y (1,04, 0,52) en planta, el segundo con giro +90°. Continuar con un tramo girado +90° en X = 0 y Z = −2,40. La losa cuadrada completa la esquina sin superponer tramos.
- Montar door-0, door-1 o door-2 en X = −1,20 con vano de 1,50 × 2,30 m y reserva interior de 46 cm. La [ventana de aluminio](../windows/) va en X = 1,20 e Y = 0,90. El ejemplo incluye maceta opcional y drain con salida de 6 cm más allá del canto. La puerta es decorativa.
- En LOD0 hay pasamanos facetado, fijaciones, goterón de 15 mm, juntas, pliegues y tirador. LOD1 simplifica perfiles, cortinas y herrajes. LOD2 aplana barrotes y persianas. Se conservan postes, losa y lamas del divisor para mantener la silueta. Los barrotes planos pierden espesor a ras del frente.

## Presupuesto

| Pieza | Triángulos LOD0 | LOD1 | LOD2 |
|---|---:|---:|---:|
| Hierro / retorno | 976 / 292 | 552 / 144 | 264 / 80 |
| Vidrio / retorno | 752 / 248 | 136 / 52 | 136 / 52 |
| Macizo / retorno | 556 / 208 | 132 / 60 | 132 / 60 |
| Esquina | 72 | 48 | 48 |
| Puerta según persiana | 226–292 | 122–188 | 58 |
| Divisor | 104 | 104 | 104 |
| Maceta | 260 | 142 | 88 |
| Desagüe | 16 | 14 | 14 |

39 GLB suman 747.116 bytes. Atlas compartidos de 1024² en PNG indexado, color sRGB de 530.383 bytes y rugosidad G / metalicidad B lineales de 476.317 bytes. Total de 1.753.816 bytes y unos 10,67 MiB para ambos mapas descomprimidos en RGBA8 con mipmaps si se comparten. UV0 con margen de 7 px y oclusión aproximada en COLOR_0. Dos materiales para el kit, Shell opaco y Pane con mezcla alfa. La ventana aporta otros dos. El vidrio carece de reflejos del entorno en este visor.

| Escena | Triángulos del kit LOD0 / 1 / 2 | Dibujos del kit | Dibujos con ventanas |
|---|---:|---:|---:|
| 8 balcones de hierro | 13.238 / 7.578 / 3.920 | 11 | 17 |
| 12 balcones de vidrio en esquina | 17.764 / 5.514 / 4.200 | 14 | 20 |
| 48 balcones mixtos | 68.900 / 30.392 / 19.120 | 17 | 23 |

Babylon.js con thin instances por pieza, estado y nivel. Cada escena fuerza un solo LOD. Mezclar niveles puede aumentar llamadas. Se cuentan las primitivas del kit y se contrasta la suma con ventanas contra el contador del motor sin muro ni sombras. Las imágenes sí incluyen muro y sombras PCF. Los 48 balcones con ventanas suman 98.048 / 39.404 / 23.248 triángulos. Mediciones de WebGL en Chromium SwiftShader. Quedan pendientes la integración de PE y el perfil WebGPU en M2.

## Reproducción

Desde la raíz con Node 24, Python 3.12 en entorno virtual, Chromium en /usr/bin/chromium y FFmpeg con libx264.

```sh
(cd web && npm ci)
python -m pip install numpy==2.3.5 Pillow==13.0.0 playwright==1.62.0
python -m art.technical.rivera.balconies.balconies
python -m unittest art.technical.rivera.balconies.test_balconies
python art/technical/rivera/balconies/capture.py
python art/technical/rivera/balconies/capture.py --motion
```

Las pruebas regeneran los binarios en una carpeta temporal y verifican dimensiones, índices, normales y UV. Modelos, mapas y escenas originales bajo la [licencia MIT del proyecto](../../../../../LICENSE).
