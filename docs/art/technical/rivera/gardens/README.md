# F0-76 · Vegetación residencial de Rivera

[Modelos y generador](../../../../../art/technical/rivera/gardens/) · [Aproximación desde la calzada](approach.mp4) · [Mediciones](stats.json)

| Acceso | Balcón |
|---|---|
| ![Acceso y muro](entry.jpg) | ![Jardineras sobre la losa](balcony.jpg) |

| Planta | Construcción |
|---|---|
| ![Helecho](fern.jpg) | **fern** · Maceta de terracota con pie y labio torneados. Las frondas se arquean en varias direcciones y llevan folíolos recortados. |
| ![Suculenta](rosette.jpg) | **rosette** · Maceta de plástico verde oscuro con una suculenta de hojas carnosas y puntas estrechas. |
| ![Geranios](geranium.jpg) | **geranium** · Jardinera de hormigón de 0,898 × 0,338 m en el nivel cercano. Tres matas con tallos, hojas lobuladas y flores rojas. |
| ![Enredadera](ivy.jpg) | **ivy** · Cinco guías trepadoras con ramificaciones hacia el muro. Reservar hasta 1,82 m de ancho y 2,32 m de altura entre niveles. |
| ![Cerco vivo](hedge.jpg) | **hedge** · Arbusto de tres troncos con núcleo de sombra y ramas exteriores. Combinar ejemplares con rotaciones de 180° y variaciones de escala para prolongar el cerco. |

Todas las formas y texturas son originales. El generador dibuja nervaduras, pétalos y ramas pequeñas en el atlas. La semilla de geometría modifica la distribución de hojas, tamaños y orientaciones. Los tonos se alternan entre celdas y se oscurecen hacia la base mediante COLOR_0. La paleta del atlas se genera con semilla fija para compartir texturas. Las plantas no tienen animación de viento.

## Lectura desde la calle

![Conjunto residencial](street.jpg)

| Distancia horizontal | Frente | Oblicua |
|---|---|---|
| 3 m · LOD 0 | ![Acceso](front-3.jpg) | ![Balcón](angle-3.jpg) |
| 15 m · LOD 1 | ![Frente a media distancia](front-15.jpg) | ![Diagonal a media distancia](angle-15.jpg) |
| 40 m · LOD 2 | ![Frente lejano](front-40.jpg) | ![Diagonal lejana](angle-40.jpg) |

A 3 m la oblicua se eleva hasta el balcón. Comparar con cámara fija a 4 m en [LOD 0](compare-0.jpg), [LOD 1](compare-1.jpg) y [LOD 2](compare-2.jpg). Los niveles reducen perfiles de macetas, segmentos de las frondas, tallos y densidad de hojas. En el lejano se ensanchan las ramas restantes. A 40 m se distinguen mejor las masas de la trepadora y el cerco que las flores individuales.

La [pasada](approach.mp4) recorre 33 m con cámara a 1,30 m y separación de 6,40 m respecto del muro. A 20 cuadros por segundo equivale a 39,6 km/h. Se fuerzan los cambios de nivel de toda la escena en los cuadros 15 y 39 contando desde cero. Es una revisión de transiciones renderizada fuera de tiempo real.

## Implantación

La escena combina cinco módulos de [balcón](../balconies/), [ventanas](../windows/), [accesos](../entrances/) y [vereda](../sidewalks/). Es un ensayo sintético de densidad y escala. No se asigna vegetación a padrones. Queda pendiente el contraste fotográfico con DE y DA. Verificar retiro, pendiente y disponibilidad del espacio en cada emplazamiento.

- Metros, +Y arriba y +Z hacia la calle. Pivote al pie de la planta. En la enredadera Z = 0 coincide con el muro. El cerco corre a lo largo de X.
- En la losa de 4,80 × 1,10 m usar los nuevos ejemplares en lugar de la maceta opcional de F0-61. La puerta ocupa X de −1,95 a −0,45 m. El ejemplo agrupa helecho, suculenta y jardinera en el lateral opuesto, con centros locales (X, Z) de (0,56, 0,50), (1,06, 0,61) y (1,69, 0,68). La baranda se centra en Z = 1,04 m.
- En planta baja se reserva el ancho de 2,40 m del acceso. El visor ensaya una banda verde al borde de una vereda plana de 3 m. Las pruebas sobre los GLB verifican apoyo en Y = 0, separación de los vanos y más de 1,50 m de paso hacia el cordón. Son comprobaciones geométricas de esta composición. No autorizan ocupar la vereda pública en el mapa.
- Antes de integrar, revisar sombras, silueta a distancia y costo del recorte de píxeles con PE. Evitar duplicar el arbolado o los cercos existentes y mantener libres rampas, puertas y desagües.

## Presupuesto

| Modelo | Triángulos 0 / 1 / 2 | Bytes GLB 0 / 1 / 2 |
|---|---|---|
| fern | 564 / 216 / 116 | 54500 / 21780 / 12420 |
| rosette | 504 / 204 / 124 | 48864 / 20656 / 13132 |
| geranium | 270 / 168 / 114 | 26856 / 17268 / 12192 |
| ivy | 652 / 326 / 230 | 62800 / 32144 / 23124 |
| hedge | 534 / 294 / 156 | 51708 / 29140 / 16164 |

Los 15 GLB suman 442 748 bytes. Mantener junto a ellos paint.png (color sRGB y máscara, 329 946 bytes) y surface.png (rugosidad en G y metalicidad en B, 610 896 bytes). Total de **1 383 590 bytes**. Dos atlas de 1024² compartidos requieren unos 10,67 MiB si se expanden a RGBA8 con mipmaps. Cada GLB usa un primitivo y el mismo material PBR de doble cara, con recorte MASK a 0,45. El descarte de píxeles y la superposición de hojas tienen costo incluso con pocas llamadas.

Veinte instancias mediante thin instances, cinco helechos, cinco suculentas, seis jardineras, dos enredaderas y dos cercos. Suman 9332 / 4348 / 2656 triángulos y cinco llamadas de dibujo por nivel. Babylon registra 15 llamadas incluyendo los módulos arquitectónicos, antes de sombras y con asfalto y rellenos ocultos. Mezclar niveles puede aumentar las llamadas. Capturas en Chromium con WebGL y SwiftShader. Falta medir los 30 FPS con WebGPU en M2.

## Reproducción desde la raíz

Usar las dependencias de web instaladas, Python 3.12, NumPy 2.3.5, Pillow 13.0.0, Playwright 1.62.0, Chromium en /usr/bin/chromium y FFmpeg con libx264.

```sh
python -m art.technical.rivera.gardens.gardens
python -m unittest art.technical.rivera.gardens.test_gardens
python -m art.technical.rivera.gardens.capture
python -m art.technical.rivera.gardens.capture --motion
python -m art.technical.rivera.gardens.gardens --seed 501 --output /tmp/rivera-501
```

La entrega usa la semilla 426. Repetir la validación de apoyos y holguras al cambiar de semilla o escala.
