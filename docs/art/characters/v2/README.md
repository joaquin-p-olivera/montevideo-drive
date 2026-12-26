# Personajes humanos v2 · F0-65

El civil de Buceo vuelve a usar las 80 articulaciones de Rocketbox con los dos atuendos de [F0-58](../README.md). El prototipo corre en Babylon sobre `f68206f` (#395). La comparación mantiene vestuario, reloj, recorrido, encuadre relativo y luz. A la izquierda está el GLB de 13 huesos y a la derecha el de 80.

| Video | Qué mirar |
| --- | --- |
| [Espera y salida a 1,20 m/s](curb.mp4) | Tras 2,5 s de espera, mirar la transferencia de peso hacia el primer apoyo y el balanceo del torso. |
| [Perfil a 1,65 m/s](walk.mp4) | Comparar el talón al despegar, el giro de la muñeca y la separación entre la mano y el saco. |
| [Mirada y parpadeo](face.mp4) | En el primer cuarto de segundo se cierran los párpados. Luego los ojos y el cuello acompañan el giro. |

![Comparación facial desde la misma cámara](face.png)

[Fotograma de salida](curb.png) · [Fotograma de marcha](walk.png) · [Modelos y código](../../../../art/characters/v2)

## Qué cambia

El exportador reutiliza cuerpo, cara, pesos, matrices de enlace y las curvas de [civilian.glb](../../../../web/public/models/buceo/rocketbox/civilian.glb). Los atlas, índices y UV corresponden a los LOD0 de #393. La bufanda ahora reparte su peso entre la parte superior de la columna y el cuello. Se conserva el pelo pintado. El modelo recupera la pose de las manos y el movimiento de muñecas. Algunos dedos tienen claves constantes en marcha. La anatomía de referencia y la pose de enlace también cambian, por lo que la comparación incluye más que el número de huesos.

El archivo conserva el frente +Z y la altura de enlace de 1,80959 m de Rocketbox. El visor gira +90° sobre Y y ajusta la escala a 1,76 m. Se usa [walkPhase de GE](../../../../web/src/walk-cycle.mjs) con 1,21404 m × 1,76 / 1,80959 = 1,18077 m por ciclo. La versión de 13 huesos usa pedestrianClip de GE y su avance de 1,20 m. El ensayo acumula 0,30 m durante la aceleración y mezcla espera y marcha con una curva suave. La ruta conserva el rumbo. La mirada en marcha toma solo los canales oculares de los giros left y right. Los párpados siguen wait en un reloj de 139 cuadros a 30 Hz, independiente de la velocidad.

## Apoyo sobre plano

El clip nativo conserva aceleraciones internas al retirar la traslación lineal. El visor calcula una tabla para la salida y otra periódica para el paso, con 48 y 144 intervalos. Ajusta la posición visual según el movimiento de la suela sin modificar el recorrido. Cada cuadro eleva o baja el cuerpo para apoyar el vértice más bajo del calzado.

Prueba en navegador de 360 muestras a 60 Hz por velocidad, con 2,5 s iniciales de espera. En cada par de muestras se toma la mediana del desplazamiento longitudinal de los vértices que están a menos de 4 mm del plano en ambas. La tabla informa el máximo absoluto durante la marcha estable, en mm por intervalo. Es una medida local de deslizamiento. No mide el error acumulado, lateral ni el de cada pie por separado.

| Velocidad | Sin ajuste longitudinal | Con ajuste |
| --- | ---: | ---: |
| 1,00 m/s | 3,627 | 0,185 |
| 1,20 m/s | 4,316 | 0,359 |
| 1,65 m/s | 5,916 | 0,464 |

El desplazamiento del modelo respecto del recorrido llega a 68 mm longitudinales y 4,18 mm verticales. Antes de integrar, PE y GE deben evaluar esa diferencia junto al cordón, el cambio de rumbo y la reanudación tras una pausa arbitraria. La tabla se calcula para una salida conocida. El visor repite la toma al final y no modela frenado ni pendientes.

## Coste y alcance

| GLB | Triángulos | Bytes | Materiales | Mapas |
| --- | ---: | ---: | ---: | ---: |
| jacket | 7352 | 1306472 | 1 | 3 |
| scarf | 7588 | 1360280 | 1 | 3 |

Cada archivo incluye color, normales y rugosidad y los cuatro clips. La pareja suma 2666752 bytes. Chromium 156 sobre Linux, Babylon 9.40.0, WebGL 2 SwiftShader. Seis llamadas por cuadro en la comparación con dos cámaras, piso y sombras. Los videos se exportaron a 1120 × 630 y 24 cuadros/s. Falta medir coste de animación y sombras en hardware M2, probar WebGPU y evaluar el cambio a LOD1/2. El prototipo está destinado a primeros planos. No activa una población de 80 huesos en el juego.

## Reproducción

Desde la raíz, con Node 24, Python 3.12 y NumPy. Los GLB se incluyen. Para reconstruirlos y comprobar que las curvas y los pesos originales se mantienen, ejecutar los dos scripts Python.

```sh
(cd web && npm ci)
cd art/characters/v2
python3 export.py
python3 check.py
mkdir -p ../target
NODE_PATH=../../../web/node_modules ../../../web/node_modules/.bin/esbuild viewer.mjs --bundle --format=esm --outfile=../target/humans.js
python3 -m http.server 8790 --bind 127.0.0.1 --directory ..
```

Abrir [el comparador](http://127.0.0.1:8790/v2/). En otra terminal desde la raíz, con Playwright para Python, Chromium y FFmpeg instalados, ejecutar `python3 art/characters/v2/capture.py` para regenerar las tres tomas y comprobar el apoyo. Se puede elegir una sola toma con `face`, `walk` o `curb`. La última ejecuta el control de contacto.

## Procedencia

Microsoft Rocketbox, Male_Adult_07 y animaciones, copyright © 2020 Microsoft, [licencia MIT incluida](../../../../art/characters/v2/ROCKETBOX-LICENSE.md). Conservar el aviso con los GLB. [Fuentes y conversión de Buceo](../../../../web/public/models/buceo/PEOPLE.md). Vestuario adaptado, comparador y capturas de P3D bajo la [licencia del proyecto](../../../../LICENSE). GTA IV se usó como referencia de naturalidad.
