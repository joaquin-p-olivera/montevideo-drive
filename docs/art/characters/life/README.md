# F0-75 · Vida urbana v1

[**Escena grupal de 30 segundos**](group.mp4) · [Mate y termo](mate.mp4) · [Fuentes del visor](../../../../art/characters/life/)

![La parada de Rivera y los peatones](group.jpg)

En el primer tramo, dos personas conversan junto a la parada mientras otra pasa mirando el celular. En el centro, un hombre toma mate con el termo bajo el brazo. A partir de los 8 s, a la derecha, un peatón mira a ambos lados y empieza a cruzar. La cámara vuelve hacia la pareja cuando termina la conversación y los acompaña en la caminata.

## Ocho tomas por comportamiento

| Video | Duración | Qué mirar |
| --- | ---: | --- |
| [Mate y termo](mate.mp4) | 7 s | La mano derecha sube la calabaza, la bombilla llega a la boca y el antebrazo izquierdo sostiene el termo. |
| [Mensaje en camino](phone.mp4) | 4 s | El brazo libre sigue la marcha mientras el otro sostiene el celular. |
| [Espera del ómnibus](stop.mp4) | 5 s | Postura y dirección de la mirada junto al refugio. |
| [Conversación](talk.mp4) | 7 s | Cambio de interlocutor a mitad del plano. |
| [Consulta del reloj](watch.mp4) | 5 s | Elevación de la muñeca y mirada hacia la esfera. |
| [Caminata en pareja](pair.mp4) | 5 s | Dos zancadas distintas a la misma velocidad de avance. |
| [Antes de cruzar](crossing.mp4) | 6 s | Mirada lateral y transición al primer paso. |
| [Vuelta de las compras](bags.mp4) | 4 s | Agarre de las asas y balanceo de la bolsa. |

![Contacto de la bombilla durante el sorbo](mate.jpg)

El visor usa la primera combinación de los [ocho modelos optimizados](../crowd/README.md), el rig de 80 huesos y la [marcha v3](../v3/README.md). El origen del accesorio se calcula en el espacio local de cada adulto, con Y arriba y Z hacia delante. La ubicación de la calabaza depende de tres articulaciones de la mano. Al tomar, la bombilla pivota y se desliza dentro de la yerba según la distancia al punto medio de los dos huesos del labio. La captura verifica una separación inferior a 1 mm en el modelo cercano durante el contacto pleno. Es una referencia del rig y no una prueba de colisión contra la piel. El apoyo vertical se calcula después de aplicar los gestos.

## Accesorios y espacio

| Accesorio | Triángulos cerca | A media distancia | Lejos |
| --- | ---: | ---: | ---: |
| Mate, bombilla y termo | 499 | 150 | 0 |
| Celular | 60 | 60 | 0 |
| Reloj | 105 | 69 | 0 |
| Bolsa y pan | 223 | 87 | 0 |

Los accesorios usan un material compartido, color por vértice y cero texturas nuevas. Se generan en Babylon en dos resoluciones y se ocultan al entrar al tercer nivel del adulto. [3 m](mate-3m.jpg) · [15 m](mate-15m.jpg) · [40 m](mate-40m.jpg). Distancias desde la cámara al objetivo del plano. Los umbrales con histéresis son los de [#423](../../../../art/characters/crowd/levels.mjs).

[Medición del grupo](budget.json). Las filas de group contienen segundo, llamadas sin accesorios, llamadas con accesorios y triángulos de accesorios habilitados antes del descarte por cámara. Se repitió la misma pose una vez por segundo en el visor. El contador de Babylon para la escena completa, con sombras, pasó de 36–42 a 45–54 llamadas. El aumento por par fue de 9 a 12, con una media de 10,53. Hubo de 366 a 715 triángulos de accesorios habilitados. La prueba incluye las seis piezas móviles y no aísla el tiempo de GPU.

[Barrido de vértices](envelopes.json) a 5 Hz en las tomas individuales. Cada fila da ancho con 10 cm de margen a cada lado, profundidad, altura máxima y cota mínima en metros. Incluye las manos y los objetos. Se descuenta la traslación del personaje y se mide el ancho perpendicular al avance. La espera, el mate y la consulta del reloj entran en la reserva de 1 × 1 × 2 m sugerida por TA. La bolsa en movimiento requiere 1,063 m longitudinales, por lo que conviene mantenerla en el corredor de paso de 1,50 m. El mínimo vertical de las cuatro muestras redondea a 0 mm. El muestreo no garantiza separación continua entre personas, ropa, mobiliario y objetos.

## Reproducción

Desde la raíz con las dependencias de web instaladas y los archivos de arte disponibles, ejecutar

```sh
cd art/characters
NODE_PATH=../../web/node_modules ../../web/node_modules/.bin/esbuild life/viewer.mjs --bundle --format=esm --outfile=target/life.js
cd ..
python -m http.server 8790 --bind 127.0.0.1
```

Abrir [el visor local](http://127.0.0.1:8790/characters/life/) y elegir una toma. Se puede pausar y avanzar con la barra. El servidor debe exponer también la carpeta technical para el [refugio de madera de Rivera](../../../../art/technical/rivera/stops/timber-1.glb).

Para regenerar las evidencias con Python 3.12, Playwright, Chromium, FFmpeg y ffprobe en otra terminal desde la raíz, ejecutar

```sh
cd art/characters/life
python measure.py
python capture.py
python check.py
```

Los MP4 son H.264, sin audio, a 20 fotogramas por segundo de simulación. El lienzo mide 800 × 450 y la banda superior agrega 36 píxeles. La captura usa WebGL 2 con SwiftShader en Chromium y un reloj controlado. La tasa del video no mide rendimiento en tiempo real. Quedan pendientes las pruebas físicas en M2 y WebGPU.

## Procedencia y alcance

Los accesorios y el fondo de ensayo se generan en [objects.mjs](../../../../art/characters/life/objects.mjs) y [viewer.mjs](../../../../art/characters/life/viewer.mjs). Las rotaciones de torso, cabeza y brazos derivan de nueve animaciones de [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox/tree/0943055db6ec570bcef9f2c8b41c9e5467c808f9/Assets/Animations/all_animations_max_motextr_static), © 2020 Microsoft, [licencia MIT](../../../../art/characters/life/ROCKETBOX-LICENSE.md). Para reconstruir upper.json.gz (3.552.055 bytes), guardar los nueve FBX del directorio enlazado en una carpeta con los nombres de [clips.json](../../../../art/characters/life/clips.json). Desde art/characters/life ejecutar `blender -b -t 3 --python-exit-code 1 --python extract.py -- /ruta/a/los/fbx` con Blender 4.3.2. El extractor comprueba los identificadores de blob de Git antes de leer las rotaciones locales a 30 Hz. El visor usa el archivo comprimido incluido y no descarga FBX.

Prototipo aislado con recorridos programados. La parada es un recurso del proyecto y las fachadas son de prueba. No se modifican IA, rutas, cruces, cámara del juego ni rigs activos. El seguimiento de la pareja y los cambios de dirección son de demostración. Falta validar las transiciones con navegación real, posibles deslizamientos al girar y el presupuesto final con GE y PE.
