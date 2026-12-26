# Rivera · Accesos residenciales

> [Revisión de materiales F0-89](../finishes/README.md) · Para los GLB actuales incluir también `normal.png`. Las capturas y los pesos de esta ficha corresponden a la entrega original.

[F0-62 · #389](https://github.com/joaquin-p-olivera/montevideo-drive/issues/389) · [Fuentes y GLB](../../../../../art/technical/rivera/entrances/) · [Mediciones del visor](stats.json)

![Acceso con reja entre dos comercios](street-mixed-0-3--35.jpg)

## Variantes a 3 m

| Bronce y vidrio | Reja y cerámica verde | Madera y cerámica roja |
|---|---|---|
| ![A nivel](single-bronze-0-3-0.jpg) | ![Dos escalones](single-grille-0-3-0.jpg) | ![Un escalón](single-timber-0-3-0.jpg) |
| [Oblicua 38°](single-bronze-0-3-38.jpg) | [Oblicua 38°](single-grille-0-3-38.jpg) | [Oblicua 38°](single-timber-0-3-38.jpg) |

La entrada de bronce deja ver el vestíbulo detrás del vidrio. La reja forma dos bandas de rombos sobre barrotes verticales. La puerta de madera lleva cuatro tableros en relieve y un paño lateral fijo. Cada variante incluye banderola, tirador, zócalo, seis buzones y portero con seis botones. El desgaste del revestimiento se concentra en el borde inferior. El terrazo usa grano mineral procedural.

## Montaje para PE

Medidas de ensayo en metros, pendientes de contraste con DE. El visor repite un frente residencial de 2,40 m y un [comercio](../README.md) de 5,40 m, ambos de 3,60 m de alto. Sobre cada par hay tres [ventanas](../windows/) en un piso de 3 m. El conjunto de 70,20 m es una prueba de repetición independiente del mapa.

- Pivote centrado al pie del muro. glTF diestro con +Y arriba y +Z hacia la calle. Reservar todo el hueco de 2,40 × 3,60 hasta Z = −1,64. El vano entre jambas mide 1,52 y el plano del vidrio está en Z = −0,865. La moldura superior llega a +0,088.
- bronze tiene un umbral de 12 mm sin escalón. timber eleva el piso 0,15 m y grille 0,30 m más el acabado de 12 mm. Cada peldaño ocupa 0,315 m dentro del predio. El primer borde coincide con la línea de fachada. No inferir desniveles ni accesibilidad del edificio real.
- Seleccionar un GLB por portal y nivel. Conservar ambos PNG junto a los modelos y compartir materiales por familia de atlas. Los comercios y las ventanas usan mapas homónimos en carpetas propias.
- Las puertas son fijas y el vestíbulo termina en un fondo simulado. La luminaria es decorativa. PE conserva la integración, el recorte del muro, las pendientes y la política de LOD. El kit no agrega colisiones ni luces al juego.

## Comparación de cámara

| 3 m · LOD0 | 15 m · LOD1 | 40 m · LOD2 |
|---|---|---|
| ![Detalle](street-mixed-0-3-0.jpg) | ![Conjunto](street-mixed-1-15-0.jpg) | ![Cuadra](street-mixed-2-40-0.jpg) |
| [−35°](street-mixed-0-3--35.jpg) | [−35°](street-mixed-1-15--35.jpg) | [−35°](street-mixed-2-40--35.jpg) |

Cámara horizontal a 1,60 m, campo vertical de 1,22 rad, distancia al centro del frente y capturas de 1920 × 1080. Para comparar la simplificación desde la misma posición a 10 m y 18° abrir [LOD0](street-mixed-0-10-18.jpg), [LOD1](street-mixed-1-10-18.jpg) y [LOD2](street-mixed-2-10-18.jpg).

A 3 m se leen el retiro, la cerradura y las ranuras. A 15 m se conserva el dibujo de la reja y se simplifican herrajes. A 40 m los buzones forman una mancha de bronce y se eliminan los rombos. Los barrotes planos pueden centellear en movimiento. Validar esa transición y la transparencia con PE. Las distancias sirven para inspección visual.

## Costos

| Modelo | LOD0 tris / bytes | LOD1 tris / bytes | LOD2 tris / bytes |
|---|---:|---:|---:|
| bronze | 1.030 / 99.012 | 594 / 58.024 | 168 / 17.972 |
| grille | 1.354 / 129.472 | 918 / 88.484 | 222 / 23.048 |
| timber | 1.150 / 110.296 | 714 / 69.308 | 188 / 19.852 |

Nueve GLB de 615.468 bytes en total. Dos PNG indexados de 1024² compartidos, color sRGB de 549.576 bytes y rugosidad G / metalicidad B lineales de 626.005 bytes. Total de 1.791.049 bytes. Estimación de 10,67 MiB para los dos mapas en RGBA8 con mipmaps. UV0 con 7 px de margen y oclusión aproximada en COLOR_0. Dos materiales PBR, Shell opaco y Pane con mezcla alfa. El vidrio carece de reflejos de entorno en la prueba.

| Escena | LOD0 tris | LOD1 tris | LOD2 tris | Llamadas por nivel |
|---|---:|---:|---:|---:|
| 9 portales | 10.602 | 6.678 | 1.734 | 6 |
| 9 portales + 9 locales + 27 ventanas | 51.298 | 19.224 | 7.578 | 16 |

El visor agrupa thin instances por archivo y fuerza un nivel por escena. Contrasta el recuento de primitivas instanciadas con las llamadas del motor sin muro de prueba, suelo ni sombras. Las imágenes sí incluyen esos elementos. Mezclar niveles puede aumentar las llamadas. Babylon.js WebGL en Chromium SwiftShader. Falta medir WebGPU en M2.

## Reproducción

Desde la raíz con Node 24, Python 3.12 en entorno virtual y Chromium en /usr/bin/chromium.

```sh
(cd web && npm ci)
python -m pip install numpy==2.3.5 Pillow==13.0.0 playwright==1.62.0
python -m art.technical.rivera.entrances.entrances
python -m unittest art.technical.rivera.entrances.test_entrances
python art/technical/rivera/entrances/capture.py
```

Las pruebas regeneran en una carpeta temporal, comparan los archivos byte por byte y comprueban envolvente, retiro, peldaños, materiales y reducción de triángulos. Modelos y texturas originales bajo la [licencia MIT del proyecto](../../../../../LICENSE). Las capturas reutilizan las [rotulaciones del kit comercial](../README.md).
