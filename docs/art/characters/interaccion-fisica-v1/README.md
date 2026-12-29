# F0-125 · Interacción física entre personajes v1

[Alcance en carrera](alcance.mp4) · [Cruce caminando](cruce.mp4) · [Rivera en grupo, 30 s](rivera-30s.mp4) · [Datos de Play](play.json) · [Mediciones de CPU](cpu.json)

En una partida de `play.html`, bajá del auto con **F** y acercate a un peatón en la vereda. Caminá de frente, rozale el hombro y después alcanzalo desde atrás con **Shift**. Probá también seguir apretando la tecla de avance y volver al auto.

[![La jugadora alcanza a la misma peatona frente al TaTa. En v1 la peatona adelanta un pie para recuperar el equilibrio.](alcance.jpg)](alcance.mp4)
[![La peatona se abre de lado para cruzarse con la jugadora en Rivera.](cruce.jpg)](cruce.mp4)

## Qué cambia

- De frente, el peatón anticipa el encuentro hasta 0,78 s antes, se decide por un lado y luego vuelve a su recorrido. No anticipa el paso lateral en una senda con semáforo, durante una conversación o al escapar de un vehículo.
- En un roce recoge el hombro y acompaña con la mirada. Al alcanzarlo en carrera reacciona al impulso, flexiona las piernas, busca apoyo y pasa del sobresalto al ceño fruncido. Hay que separarse para disparar otro golpe.
- La jugadora conserva la velocidad tangencial y usa la frenada y la protección de brazos de [Movimiento v3](../jugador-v3/README.md). El controlador limita la velocidad hacia el otro cuerpo antes de resolver terreno y vehículos a 120 Hz. No cambia los controles ni el guardado.
- El [espacio personal](../../../../web/src/babylon/personal-space.js) sigue a cada peatón por identidad, independientemente del orden visible y del nivel de detalle. Se descarta al salir de la zona, subir al auto o reiniciar. Los peligros inmediatos del tránsito y las caídas tienen prioridad.
- La separación horizontal objetivo de 0,56 m aproxima los torsos con dos radios de 0,31 y 0,25 m. Se revisa el apoyo lateral con la física a pie y se reserva lugar para los vecinos ya procesados. Es una solución local. En grupos apretados o contra obstáculos todavía pueden tocarse brazos, ropa o piernas. Quedan fuera los derribos entre peatones y la física por extremidad.

## Comparación desde Play

Misma peatona frente al TaTa de Rivera, semilla, entradas y cámara inicial. La distancia horizontal entre centros se mide sobre cada cuadro capturado. Las dos trayectorias se separan después del primer contacto, por lo que los mínimos pueden ocurrir en momentos diferentes.

| Métrica | #551 · f1dd05d | v1 |
| --- | ---: | ---: |
| Distancia mínima al alcanzarla | 0,092 m | 0,604 m |
| Distancia mínima al cruzarse de frente | 0,079 m | 0,862 m |
| Llamadas de dibujo, mediana / p95 | 603 / 616 | 603 / 616 |
| Índices activos, mediana / p95 | 3 446 640 / 3 515 715 | 3 446 712 / 3 513 513 |
| Sectores residentes, mediana / p95 | 57,01 / 57,71 MiB | 57,71 / 57,71 MiB |

71 cuadros por versión. La memoria informada corresponde a los sectores cargados durante el recorrido y varía con la transmisión del mapa. Las comparativas se capturaron antes del ajuste para separar vecinos, con una sola peatona en contacto. La toma grupal y las mediciones de CPU incluyen ese ajuste.

### Toma grupal en Rivera

Desde el menú de Play se eligieron 300 peatones para todo el barrio. Cinco reaccionaron a la jugadora a lo largo de la toma. El mínimo entre la jugadora y los peatones registrados fue de 0,614 m. En 360 cuadros hubo 511 llamadas de dibujo en la mediana y 535 en el p95. El ángulo de cámara y el recorrido difieren de las comparativas.

| Tiempo | Qué mirar |
| --- | --- |
| 0–5 s | Paso junto al primer peatón y alcance en carrera cerca del semáforo. |
| 8–15 s | Cruce en sentido contrario y recuperación de espacio entre dos peatones. |
| 16–20 s | Segundo impulso, paso de apoyo y regreso a la marcha. |
| 22–30 s | Nuevos peatones ceden el paso y retoman sus rutas. |

### Método de captura

El [script de captura](../../../../art/characters/diversity/player_contact.py) abre el Play compilado en Chromium 156 con SwiftShader y WebGL 2. Usa `play.html?test=1&renderer=webgl` para controlar el reloj y leer los contadores del juego. Inicia la partida, baja del GT con F y usa teclado, ratón y la cámara habitual. Los peatones siguen sus rutas del juego. No se colocan modelos a mano ni se inyectan poses.

Cada panel comparativo recorta los 960 píxeles centrales de una fuente de 1920 × 1080. El primer pase conserva la velocidad de la simulación y el segundo repite a 0,5×. La escena grupal conserva el cuadro completo durante 30 s, sin cortes. Se captura el canvas sin interfaz HTML, un cuadro cada cinco pasos de 1/60 s. Los MP4 H.264 a 12 fps limitan el detalle temporal de los gestos rápidos. Esa frecuencia es la del video. El rendimiento de GPU y las estelas en M2 quedan pendientes de revisión con PE.

### Costo de CPU

El [banco de pruebas](../../../../web/tools/babylon/contact-bench.mjs) alterna #551 y v1 en Babylon NullEngine con Node 24.22.3 sobre Xeon Platinum 8573C. Incluye controlador a pie, avatar, animación y actualización de actores con 100 peatones y 60 vehículos. El tramo a pie usa una superficie plana a 14,75 m y omite los obstáculos de vehículos para aislar el contacto entre personas. La captura de Play sí usa el terreno y las colisiones del juego.

| Tiempo por paso | #551 | v1 |
| --- | ---: | ---: |
| Mediana | 1,006 ms | 0,978 ms |
| p95 | 1,571 ms | 1,490 ms |

Mediana de tres corridas por estadístico. Por versión y corrida se descartan dos pasadas de calentamiento y se miden seis de 810 pasos a 60 Hz. Los 14 580 pasos medidos por versión arrojan tiempos similares. La variación entre corridas impide atribuir una mejora de velocidad al cambio. Se excluyen el dibujo y la GPU, por lo que estos tiempos no predicen los FPS de Play.

### Integración con main

La grabación usa la luz y el piso de #551 como base común. En una copia temporal combinada con `74e9a85` se compiló Play, pasaron los 124 archivos de pruebas seleccionados y se repitieron los dos cruces con el nuevo índice de obstáculos, con mínimos de 0,604 y 0,862 m. La iluminación y los vehículos de esa revisión pueden verse distintos de los videos.

En esa misma copia se abrió `play.html` sin parámetros en WebGPU por software. Se verificaron el inicio desde el menú, la salida del GT, el desplazamiento a pie y el guardado al pausar, sin errores de página. La lentitud del renderizado por software impide evaluar la fluidez en hardware real.

## Reproducción

Usar dos copias del repo con sus recursos, una en `f1dd05d` y otra en la rama del PR. En ambas ejecutar `npm ci` y `npm run build:babylon` desde `web/`. Para los videos se necesitan Python, Pillow, Playwright, Chromium, FFmpeg con x264 y fuentes DejaVu. Ajustar `CHROMIUM` si el binario está fuera de `/usr/bin/chromium`.

Desde la raíz de la rama del PR, con `BASE` apuntando a la ruta absoluta de `web/` en la copia de #551, ejecutar en Bash

```bash
ROOT="$PWD"
SCRIPT="$ROOT/art/characters/diversity/player_contact.py"
cd web
npm run lint
node tools/babylon/personal-space.test.mjs
for run in 1 2 3; do node tools/babylon/contact-bench.mjs "$BASE"; done

cd "$(mktemp -d)"
python3 "$SCRIPT" before "$BASE/public"
python3 "$SCRIPT" after "$ROOT/web/public"
python3 "$SCRIPT" group "$ROOT/web/public"
python3 "$SCRIPT" compare "$PWD/videos"
```

[Coordinación de P3D con GE y PE](https://docs.google.com/spreadsheets/d/1vRM_MLtLzJcqcnvRJ8VpayjWLEc8em2DQxVY9KmJgGc/edit#gid=82&range=A466:H467)
