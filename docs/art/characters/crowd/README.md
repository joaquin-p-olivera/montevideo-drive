# F0-73 · Ocho adultos con tres niveles de detalle

[Grupo y cambios de distancia](group.mp4) · [Ocho retratos](faces.mp4) · [Visor y generador](../../../../art/characters/crowd/)

![Comparación con las mismas trayectorias y cámara](group.png)

## Cómo leer las pruebas

En el grupo, arriba se ve la carga original de [#420](../population/README.md) y abajo la optimizada. Los tres números junto a LOD cuentan cuántos adultos usan cada nivel, de cercano a lejano. La cámara se aleja de 6,8 a 40 m y vuelve. Se ajusta el campo de visión para mantener el tamaño aparente y hacer visibles las pérdidas de detalle. A los 3 s se ve la máxima simplificación. Los retratos comparan el original a la izquierda y LOD 0 a la derecha, a 1,17 m. Se usa el mismo encuadre, vestuario, luz, simulación y fase de marcha en cada par.

[Fotograma de retrato](faces.png) · [Manifiesto de las 32 combinaciones](../../../../art/characters/crowd/pages.json)

## Grupo de referencia

| Medida | #420 | Optimizado | Reducción |
| --- | ---: | ---: | ---: |
| Bytes de modelos y mapas sin caché | 21 722 264 | 6 057 587 | 72,1 % |
| Texturas activas estimadas, MiB | 235,33 | 65,00 | 72,4 % |
| Mapas activos de personajes | 50 | 4 | 92 % |
| Materiales de personajes en Babylon | 20 | 2 | 90 % |
| Llamadas de dibujo con piso, baranda y sombras | 43 | 29 | 32,6 % |
| Triángulos con todos en LOD 0 | 66 582 | 66 582 | 0 % |
| Triángulos a 15 m | 66 582 | 27 779 | 58,3 % |
| Triángulos a 40 m | 66 582 | 7 733 | 88,4 % |

La geometría se cuenta una vez por actor, sin sumar el pase de sombra. A 6,8 m del centro hay actores a distintas distancias. En la muestra a 0,95 s y al iniciar el recorrido se registraron siete cercanos y uno intermedio (61 546 triángulos). Al regresar desde lejos, seis cercanos y dos intermedios (55 907). El margen de cambio explica la diferencia. Las llamadas se midieron con SceneInstrumentation, también en los niveles medio y lejano. Cada actor conserva su propio esqueleto y sus llamadas de dibujo.

| Persona | LOD 0 | LOD 1 | LOD 2 | GLB gzip, bytes |
| --- | ---: | ---: | ---: | ---: |
| Flor | 8732 | 3696 | 1074 | 504 636 |
| Martín | 8684 | 3680 | 1038 | 503 139 |
| Elena | 9832 | 4193 | 1195 | 526 801 |
| Diego | 7588 | 3072 | 796 | 467 092 |
| Lucía | 8276 | 3523 | 1041 | 498 403 |
| Raúl | 6842 | 2770 | 718 | 452 246 |
| Inés | 9544 | 3980 | 1129 | 511 476 |
| Andrés | 7084 | 2865 | 742 | 456 458 |

El total de la primera serie incluye 3 920 251 bytes de GLB y 2 137 336 de atlas. Se excluyen el código, los manifiestos y las cabeceras HTTP. Las otras tres series pesan 6 166 510, 5 914 185 y 5 918 162 bytes por separado. Las cuatro reutilizan mallas y el atlas de pelo. El conjunto de archivos únicos de assets ocupa 13 712 201 bytes. La referencia individual jacket-0 pesa 902 712 bytes con 7352 triángulos y unos 14 MiB de mapas. Los 65 MiB compartidos equivalen a 8,125 MiB por persona con las ocho visibles. El visor carga una serie entera incluso al aislar un retrato.

## Implementación

- **Geometría.** Se juntan cuerpo y cara en una primitiva. Se conserva por separado el pelo con recorte alfa donde existe. Meshoptimizer simplifica índices con atributos UV, normales y pesos, bloqueando vértices a menos de 6 mm del piso. Cada archivo contiene posiciones, normales, pesos, juntas y clips de origen. Los índices adicionales se referencian desde extras.lod de cada primitiva. Al cambiar de nivel se reemplaza el índice de la malla, conservando el rig de 80 huesos, la fase y el apoyo de [Movimiento v3](../v3/README.md).
- **Distancia.** Se mide desde la cámara a cada raíz. Se inicia en LOD 0 por debajo de 9 m, LOD 1 hasta 24 m y LOD 2 desde ahí. Al alejarse cambia a 10 y 25 m. Al volver cambia por debajo de 23 y 8 m. Se permiten saltos de dos niveles.
- **Materiales.** Un PBR opaco compartido y otro para el pelo. Los atlas WebP tienen 3072² píxeles de color, 1536² de normales, 768² de rugosidad y 768 × 512 de pelo. Las islas tienen margen de píxeles extendidos. Se mantienen cuatro series de ocho looks. Mezclar series simultáneamente requiere atlas adicionales. Los GLB comprimidos se usan con loader.mjs y pages.json para resolver materiales y niveles. El cargador admite gzip en archivo o decodificado por el servidor.
- **Límites.** WebP y gzip reducen los bytes de distribución. La reducción estimada en GPU proviene de las dimensiones y la reutilización de mapas. Se presupuestó RGBA8 con mipmaps completos, sin memoria de CPU, geometría, rig, entorno ni copias del controlador. El visor mantiene los vértices de LOD 0 y las listas de índices disponibles. Hay trabajo de carga de índices al cruzar los umbrales. Permanecen el coste de animación y la calibración de marcha de #413. La simplificación puede afectar dedos, pliegues y pelo a distancia. Falta medir tiempo de cuadro, picos en los cambios y memoria real en M2 con WebGPU. No se modificó la población activa de Rivera.

## Reproducción

Fuentes de Microsoft Rocketbox MIT aportadas por #420, #401 y #406. Conservar [el aviso de Microsoft](../../../../art/characters/crowd/ROCKETBOX-LICENSE.md) al distribuir las adaptaciones. Se usó Linux, Chromium 156, Babylon 9.40, WebGL2 por SwiftShader y captura con tiempos fijos a 24 fps. Esta frecuencia corresponde a los videos.

Con las dependencias de web instaladas, Python con NumPy, Pillow y Playwright, Chromium y FFmpeg, desde la raíz del repositorio se puede probar lo ya generado.

```sh
cd art/characters
python -m crowd.check
node crowd/levels.test.mjs
NODE_PATH=../../web/node_modules ../../web/node_modules/.bin/esbuild crowd/viewer.mjs --bundle --format=esm --outfile=target/crowd.js
python -m http.server 8790 --bind 127.0.0.1
```

Abrir http://127.0.0.1:8790/crowd/ o agregar `?base` para la referencia. Los enlaces Serie 2 a 4 cambian la ropa del grupo. Para los videos, desde otra terminal en art/characters ejecutar `python -m crowd.capture`. Para regenerar los archivos de distribución se requiere meshoptimizer 1.0.1 en NODE_PATH.

```sh
npm install --prefix ./target/crowd-tools meshoptimizer@1.0.1
NODE_PATH="$PWD/target/crowd-tools/node_modules" python -m crowd.build
python -m crowd.check
```

La verificación compara los datos de enlace, curvas de animación, pesos, normales y posiciones contra los originales y valida las 32 combinaciones y los índices de los tres niveles. Se regeneraron los archivos de distribución y el manifiesto en una carpeta independiente con resultados idénticos.

## Prueba de cambios simultáneos solicitada por TA

Con el servidor activo, ejecutar `python -m crowd.benchmark` desde art/characters. El ensayo fija la pose a 0,95 s y la cámara a 15 m (640 × 288). Fuerza a los ocho a cambiar de nivel a la vez y repite el cuadro de destino sin cambio. Tras 32 cuadros de calentamiento se registraron 80 pares. [Resultados](switches.json) en ms, con mediana, percentil 95 y máximo por fila.

| Destino | Pares | Envío sin cambio, mediana / pico | Envío con cambio, mediana / pico | Cuadro sincronizado con cambio, mediana / pico |
| --- | ---: | ---: | ---: | ---: |
| LOD 0 | 20 | 6,35 / 9,70 | 8,65 / 59,20 | 186,60 / 360,40 |
| LOD 1 | 40 | 5,25 / 32,20 | 8,70 / 21,80 | 120,45 / 225,00 |
| LOD 2 | 20 | 6,10 / 11,70 | 8,90 / 17,00 | 75,75 / 133,70 |

El tiempo de envío incluye poses y render de Babylon hasta el retorno de scene.render. El sincronizado añade la lectura de un píxel por WebGL para esperar al renderizador. Hay variación considerable en SwiftShader, incluso sin cambiar de nivel. El máximo de 59,2 ms corresponde a un cuadro entero de envío al volver a LOD 0, sin aislar el coste de setIndices. Medir en hardware y evaluar escalonar las actualizaciones de índices si varios actores cruzan juntos el umbral.
