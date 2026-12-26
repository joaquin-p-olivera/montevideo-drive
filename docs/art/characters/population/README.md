# F0-71 · Diversidad humana v1

[Ocho peatones en movimiento](group.mp4) · [Retratos y 32 combinaciones](cast.mp4) · [Visor y fuentes](../../../../art/characters/population/)

![El grupo camina junto a una baranda](group.png)

## Qué se entrega

Seis modelos adicionales de Microsoft Rocketbox y los dos adultos de #401 y #406. Los nombres son identificadores ficticios del visor. Las edades percibidas, el pelo y la complexión provienen de las mallas y los mapas de origen. Se asignaron alturas de enlace de 1,58 a 1,88 m incluyendo el pelo. La diferencia de estatura se aplica de manera uniforme a cada cuerpo. No se asignaron edades numéricas ni se simularon cambios de edad.

El video de presentación dedica 3,5 s a cada persona. Primero se ve el rostro y después las cuatro variantes en la misma fase de marcha. Abrir cada nombre para ver una captura. Los tonos de los abrigos, las camisas, el tejido deportivo y el jean se eligieron para una calle de Buceo en media estación.

| Inicio | Persona | Rocketbox | Estatura (m) | Ciclo (m) | Vestuario de izquierda a derecha |
| --- | --- | --- | ---: | ---: | --- |
| 0 s | [Flor](f01.png) | Female_Adult_01 | 1,64 | 1,443 | Rosa, Petróleo, Lino, Bordó |
| 3,5 s | [Martín](m04.png) | Male_Adult_04 | 1,84 | 1,196 | Carbón, Roble, Puerto, Musgo |
| 7 s | [Elena](f15.png) | Female_Adult_15 | 1,58 | 1,390 | Índigo, Oliva, Vino, Tiza |
| 10,5 s | [Diego](m07.png) | Male_Adult_07 | 1,76 | 1,181 | Bahía, Bufanda, Tabaco, Grafito |
| 14 s | [Lucía](f08.png) | Female_Adult_08 | 1,71 | 1,508 | Ceniza, Cobre, Celeste, Ciruela |
| 17,5 s | [Raúl](m14.png) | Male_Adult_14 | 1,69 | 1,143 | Piedra, Marino, Teja, Pino |
| 21 s | [Inés](f09.png) | Female_Adult_09 | 1,735 | 1,529 | Cuadros, Puerto, Arena, Marinera |
| 24,5 s | [Andrés](m17.png) | Male_Adult_17 | 1,88 | 1,260 | Azul, Rojo, Verde, Ocre |

Son **32 combinaciones de cuerpo y vestuario**. Los seis nuevos adultos mantienen cada uno su silueta base con tres tratamientos textiles adicionales. Diego conserva las dos mallas anteriores y suma dos tejidos. Inés conserva las cuatro variantes anteriores. En total se agregan seis GLB (15 194 004 bytes) y veinte mapas de color (10 840 002 bytes). Los archivos JPG requieren la asignación descrita en [people.json](../../../../art/characters/population/people.json). Se conservan los mapas de normales, rugosidad y el recorte del pelo donde existe. El visor importa instancias independientes para comparar las variantes.

## Movimiento y alcance

Los ocho rigs tienen 80 huesos y clips wait, walk, left y right. El visor usa [Movimiento humano v3](../v3/README.md) para la marcha, con Y arriba, frente nativo +Z girado a +X, suelo en Y=0 y velocidad dividida por la escala antes de evaluar el ciclo. En el grupo se desfasan la mirada y la marcha. La velocidad varía entre 1,15 y 1,41 m/s. Son dos filas con trayectorias prefijadas en una escena de ensayo. No se toca la simulación de Rivera.

En Lucía, el extremo del zapato roza el piso durante el balanceo. Para decidir el apoyo se excluyen los vértices que avanzan más de la mitad de la velocidad de la persona en coordenadas del mundo. Se mantiene el ajuste vertical a la suela más baja. Este filtro modifica el conjunto de muestras de contacto y no elimina el roce geométrico. En el grupo, la corrección horizontal radial máxima quedó por debajo de 3,5 cm a 60 Hz. Conservar los 10 cm extra por lado acordados en #413 y revisar el barrido de estos cuerpos al integrarlos.

## Coste por persona

Valores de la combinación usada en el grupo. Los bytes incluyen el GLB y el mapa adicional si corresponde, sin caché. La columna de llamadas individuales incluye el piso y las sombras, con un actor visible. La referencia jacket-0 de F0-58 tiene una primitiva y un atlas de tres mapas, con 7352 triángulos, 902 712 bytes y 14 MiB estimados.

| Persona | Triángulos | Materiales | Mapas activos | Bytes | Texturas activas (MiB) | Llamadas individuales |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Flor | 8732 | 3 | 7 | 3 220 984 | 32 | 7 |
| Martín | 8684 | 3 | 7 | 2 647 112 | 32 | 7 |
| Elena | 9832 | 3 | 7 | 3 023 347 | 32 | 7 |
| Diego | 7588 | 1 | 3 | 1 360 280 | 14 | 3 |
| Lucía | 8276 | 3 | 7 | 2 712 096 | 32 | 7 |
| Raúl | 6842 | 2 | 6 | 2 611 995 | 30,67 | 5 |
| Inés | 9544 | 3 | 7 | 3 091 104 | 32 | 7 |
| Andrés | 7084 | 2 | 6 | 3 055 346 | 30,67 | 5 |
| **Grupo** | **66 582** | **20** | **50** | **21 722 264** | **235,33** | **43 en conjunto** |

El contador de Babylon dio 43 llamadas con ocho peatones, sombras, piso y baranda. Los retratos usan el primer atuendo de cada persona, con el mismo número de materiales que el elegido en el grupo. El modelo de memoria supone RGBA8 con todos los niveles de mipmap. La carga de los cuatro mapas originales reemplazados llevaría la estimación a 283,33 MiB si se retuvieran. El visor libera esas texturas al reemplazarlas. En la caché de Babylon se verificaron siete mapas de 1536², veintiuno de 1024², diecinueve de 512² y los tres atlas de Diego. La estimación excluye geometría, esqueletos, sombras, buffers, entorno y copias de CPU. Falta medir memoria residente y FPS en M2 con WebGPU. Evaluar atlas compartidos, compresión y LOD antes de multiplicar instancias en el juego.

## Reproducir

Desde la raíz, con las dependencias de web instaladas, Python con NumPy, Pillow y Playwright, Chromium y FFmpeg.

```sh
cd art/characters
python -m population.check
python -m population.budget
NODE_PATH=../../web/node_modules ../../web/node_modules/.bin/esbuild population/viewer.mjs --bundle --format=esm --outfile=target/population.js
python -m http.server 8790 --bind 127.0.0.1
```

Abrir http://127.0.0.1:8790/population/ y elegir una persona o Grupo. Para grabar, ejecutar desde otra terminal en la raíz `python art/characters/population/capture.py`. Capturas en Linux con Chromium 156, WebGL2 por software (SwiftShader) y Babylon 9.40, tiempos fijos a 24 fps, 1120 × 630. En modo `?fixed`, la consola permite consultar `metrics`, `textureSizes()` y `sample(1.5)`.

### Regeneración desde Microsoft Rocketbox

[Revisión de origen](https://github.com/microsoft/Microsoft-Rocketbox/tree/0943055db6ec570bcef9f2c8b41c9e5467c808f9/Assets/Avatars/Adults) · [Licencia MIT de Microsoft](../../../../art/characters/population/ROCKETBOX-LICENSE.md) · [Entradas y hashes Git](../../../../art/characters/population/sources.json)

Se revisaron las 40 fichas de la carpeta Adults. Para los seis nuevos modelos, copiar en una carpeta plana los FBX sin sufijo facial de Export y los TGA de Textures enumerados en sources.json. Agregar las ocho animaciones de [PEOPLE.md](../../../../web/public/models/buceo/PEOPLE.md). Con Blender 4.3.2 e ImageMagick, desde art/characters, ejecutar lo siguiente.

```sh
blender -b --python-exit-code 1 --python population/convert.py -- /ruta/a/insumos
python -m population.wardrobe
python -m population.check
```

El conversor reutiliza el de Buceo y verifica los hashes de modelos, texturas y clips. Raúl y Andrés llevan el pelo en la cabeza, sin primitiva de transparencia. La regeneración independiente produjo los mismos seis GLB, veinte JPG y manifiesto byte por byte. Conservar el aviso MIT al redistribuir las adaptaciones.
