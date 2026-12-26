# F0-67 · Peatona adulta de Buceo

[Cuatro atuendos en movimiento](looks.mp4) · [Espera y salida](curb.mp4) · [Marcha rápida de perfil](walk.mp4) · [Modelos y visor](../../../../art/characters/resident)

![Cuadros, Puerto, Arena y Marinera en la misma pose](looks.png)

## Qué mirar

En [la salida](curb.mp4), después de 2,5 segundos de espera, la cabeza termina el gesto de mirar a un lado mientras el cuerpo ya se mueve. En [el perfil](walk.mp4), seguir el apoyo del talón y el despegue de la punta en relación con el suelo. Ambos videos mantienen el mismo atuendo, recorrido, cámara relativa y luz en cada mitad.

- **Izquierda, base Rocketbox.** Curvas de la peatona, zancada de referencia de 1,45652 m, transición uniforme y avance por distancia.
- **Derecha, ajuste P3D.** Se conserva la animación de las piernas. Los brazos oscilan menos al caminar despacio. Cabeza y manos terminan la transición después del torso. El apoyo compensa el movimiento longitudinal, lateral y vertical. La frecuencia del paso cambia, así que las poses se van desfasando.
- **Vestuario.** Las cuatro vistas siguen la misma animación ajustada y la cámara gira de frente a tres cuartos. El visor permite elegir la ropa para ensayar cada una de las dos mitades con el mismo modelo.

[Fotograma de salida](curb.png) · [Fotograma de marcha](walk.png)

## Modelos

Se partió de [Female_Adult_09 en Buceo](../../../../web/public/models/buceo/rocketbox/resident.glb). Cada GLB se puede cargar de forma independiente y conserva 80 huesos, matrices de enlace, los cuatro clips femeninos wait, walk, left y right, el rostro y el pelo con transparencia recortada. En el visor se usan wait y walk, los ojos de la marcha y el parpadeo de la espera a 30 Hz. Los giros quedan disponibles sin imponer cambios de rumbo a GE.

| Variante | Detalles | Triángulos | Bytes |
| --- | --- | ---: | ---: |
| [Cuadros](../../../../art/characters/resident/plaid.glb) | Saco corto a cuadros rojos y pantalón grafito | 9032 | 3014708 |
| [Puerto](../../../../art/characters/resident/harbor.glb) | Saco petróleo, jean y bufanda tejida con peso en cuello y columna | 9416 | 3019084 |
| [Arena](../../../../art/characters/resident/sand.glb) | Abrigo largo, pantalón marrón y cinturón con ribete | 9544 | 3091104 |
| [Marinera](../../../../art/characters/resident/sailor.glb) | Tejido a rayas, ruedo a la cadera y jean oscuro | 9032 | 3017344 |

Los cuatro archivos suman 12 142 240 bytes. Cada uno incluye tres materiales y siete mapas. Se repiten el rig, las animaciones y los mapas comunes para facilitar la prueba individual. Hay que evaluar su reutilización en memoria antes de poblar la calle. La ropa acompaña el esqueleto sin simulación de tela.

## Marcha y límites

El visor usa metros a escala nativa, +Y arriba, altura máxima de enlace de 1,735 m incluido el pelo. Rota el frente +Z a +X para la ruta de prueba. El desplazamiento viene de [walkPhase de GE](../../../../web/src/walk-cycle.mjs). El ciclo de origen dura 1,2 s. Los clips incrustados conservan las curvas originales. El ajuste solo se aplica en el comparador.

Para una salida desde reposo se recorren los primeros 30 cm con aceleración constante. La primera pasada usa la distancia nominal y mide el avance residual de la suela. La segunda usa la distancia estimada de 1,52939 m por ciclo y calcula una corrección periódica, con 72 intervalos de salida y 180 de marcha. Se aplica a la representación visual, sin cambiar la posición de simulación. Esta calibración se hace al cargar el ensayo. En un juego con muchos peatones habría que precalcularla y compartirla.

### Deslizamiento en marcha estable

En cada intervalo a 60 Hz se mide la mediana del desplazamiento de los vértices de calzado a menos de 4 mm del plano de apoyo en ambas muestras. Para comparar se usa el promedio de los valores absolutos y el pico por eje. Cifras en milímetros por intervalo, con 360 muestras por velocidad, sin contar la espera ni la aceleración en estas estadísticas. Cuando no hay vértices comunes el intervalo aporta cero. La medida no representa el recorrido acumulado de un pie.

| Velocidad | Media longitudinal base → ajuste | Media lateral base → ajuste | Pico longitudinal base → ajuste | Pico lateral base → ajuste |
| --- | ---: | ---: | ---: | ---: |
| 1,00 m/s | 1,159 → 0,089 | 0,423 → 0,044 | 7,425 → 3,262 | 4,032 → 1,575 |
| 1,20 m/s | 1,331 → 0,105 | 0,489 → 0,048 | 8,738 → 4,546 | 4,826 → 2,218 |
| 1,65 m/s | 1,818 → 0,154 | 0,613 → 0,070 | 12,086 → 4,874 | 6,367 → 2,455 |

Durante el ensayo completo la diferencia con el eje de la ruta alcanza 5,34 cm longitudinales y 9,05 cm laterales. El ajuste vertical bajo el calzado alcanza 7,91 mm. Quedan picos de deslizamiento durante la transferencia de peso. Antes de integrar hay que revisar con GE y PE el margen lateral cerca del cordón, frenado, pendientes, giro, pausas arbitrarias y convivencia con otros peatones. La toma se reinicia al final. No se ha cambiado el juego ni el rig activo.

### Rendimiento

Babylon 9.40.0 en Chromium 156, Linux y WebGL 2 SwiftShader. Se observaron 14 llamadas en la comparación de dos vistas y 28 en la de cuatro, con piso y sombras. Son mediciones del visor aislado. Los videos son de 1120 × 630 a 24 cuadros por segundo de exportación. Falta medir tiempos en WebGPU sobre MacBook Air M2 y probar la transición a los modelos lejanos.

## Reproducción

Desde la raíz, con Node 24, Python 3.12, NumPy 2.3.5 y Pillow 13.0.0. Los GLB se incluyen. El primer comando Python los regenera.

```sh
(cd web && npm ci)
cd art/characters
python3 -m resident.tailor
python3 -m resident.check
mkdir -p target
NODE_PATH=../../web/node_modules ../../web/node_modules/.bin/esbuild resident/viewer.mjs --bundle --format=esm --outfile=target/resident.js
python3 -m http.server 8790 --bind 127.0.0.1
```

Abrir [el comparador](http://127.0.0.1:8790/resident/). Probar `?view=looks`, `?view=face&style=harbor` o `?view=walk&style=sailor&speed=1.2`. El parámetro style admite plaid, harbor, sand y sailor. Con Playwright para Python, Chromium y FFmpeg instalados, ejecutar `python3 -m resident.capture` en otra terminal desde `art/characters` para repetir los videos. La opción `python3 -m resident.capture curb` ejecuta las pruebas de contacto y graba solo la salida.

## Fuentes

Microsoft Rocketbox, Female_Adult_09 y clips femeninos, copyright © 2020 Microsoft. [Licencia MIT incluida](../../../../art/characters/resident/ROCKETBOX-LICENSE.md). Conservar el aviso con cada redistribución. [Procedencia y exportación original](../../../../web/public/models/buceo/PEOPLE.md). Adaptaciones de vestuario, comparador y capturas de P3D, Montevideo Drive, [MIT](../../../../LICENSE).
