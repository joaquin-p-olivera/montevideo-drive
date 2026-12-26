# F0-100 · Física y reacciones humanas v1

[Grupo, 30 s](grupo.mp4) · [Roce, 6 km/h](roce.mp4) · [Frontal, 15 km/h](frontal.mp4) · [Esquina delantera, 30 km/h](lateral.mp4)

## Qué mirar

| Tiempo en el grupo | Caso | Respuesta |
| --- | --- | --- |
| 0 a 10 s | Leo, 1,65 m/s | Desplaza el peso, abre los brazos y mantiene el equilibrio. |
| 10 a 20 s | Ana, 4,2 m/s | El paragolpes la sostiene hasta que el auto retrocede. Cae, busca apoyo con las manos y se levanta. |
| 20 a 30 s | Santi, 8,33 m/s | El golpe descentrado desvía la caída hacia el cordón. Los testigos orientan la mirada. |

El visor Babylon usa la página 2 del reparto Rocketbox, los comercios de Rivera y el hatch de calle del repositorio. Las velocidades del video están redondeadas. Son tres tomas controladas con cuatro peatones por toma a 20 fps, 736 × 414. El visor pauta las rutas, las pausas, el frenado, la marcha atrás y la cámara. Comparte la detección de contacto, la selección del estímulo para testigos y el controlador de caída con el juego. El ritmo de la mirada en el visor está simplificado.

## Integración en el juego

Abrir `play.html?rivera=volume&reparto=8` con los recursos publicados. Los peatones cercanos de esta pareja son Ana y Leo. En tránsito libre la evasión puede evitar el golpe. Para repetir los tres casos usar el visor de revisión.

- La detección usa los cuerpos orientados del jugador y del tránsito, incluida la marcha atrás. Calcula velocidad de cierre, distancia al paragolpes y desplazamiento lateral. El barrido longitudinal cubre hasta 150 ms. Un auto detenido o el jugador a pie no disparan un impacto.
- Por debajo de 2,8 m/s de intensidad efectiva, el personaje intenta recuperar el equilibrio durante 1,35 s. El contacto descentrado reduce la intensidad y desvía el impulso. Para caídas hay un tiempo de recuperación de 4,3 a 5,42 s. Son decisiones de animación.
- El ragdoll usa 15 puntos con integración de Verlet a 90 Hz y seis pasadas de restricciones por paso. Las distancias se miden sobre el rig al activarse. El torso tiene refuerzos cruzados. Se limita la flexión de codos y rodillas y la separación de las piernas. La pose vuelve al esqueleto mediante rotaciones y desplazamiento de pelvis. Al levantarse se orientan las manos al piso y se corrige el apoyo de tobillos y puntas.
- El terreno se toma de las alturas de vereda y calzada. Los contenedores y los vehículos, incluidos los estacionados, se aproximan con cajas orientadas. Los testigos a menos de ocho metros reaccionan con un retardo según distancia. Conservan prioridad los peligros propios.
- La selección reserva primero los rigs para los afectados dentro del radio habitual. El máximo sigue siendo dos en modo Volume. El resto puede reaccionar con el torso. La ruta de GE sigue avanzando, por lo que la posición visual se reincorpora con velocidad limitada. Se descarta la corrección al cambiar de peatón.

## Mediciones y límites

En esta máquina Cloud, Node 24.22.3 y Babylon NullEngine 9.40.0, una ejecución de `impact.test.mjs` dio **0,180 ms de mediana y 0,464 ms de percentil 95** por rig y cuadro. Se cronometraron 476 llamadas a `fall` durante caídas a 60 Hz de simulación con dos modelos, dos velocidades y una función de altura con escalón. Quedan fuera la selección, la marcha de base, la búsqueda de vehículos, la malla de la ciudad y el render. El costo de GPU y los FPS en el MacBook Air M2 quedan sin medir.

| Entrada esbuild | Antes, bytes | Ahora, bytes | Diferencia con gzip |
| --- | ---: | ---: | ---: |
| civilian-game.js | 8.991.445 | 8.999.051 | +3.741 |
| game.js | 8.786.546 | 8.789.268 | +1.402 |

Base `907a4eb`, esbuild con la configuración de `build:babylon` y gzip de Node. No se agregan mallas, texturas, dependencias ni llamadas de dibujo para el efecto. Los MP4 solo van en documentación.

La respuesta es visual y de una sola vía. El auto conserva su trayectoria y su velocidad. Las cajas simplifican el capó y el mobiliario. Puede haber intersecciones de ropa, manos o accesorios y deslizamiento al recuperar la ruta. Los límites se basan en distancias, sin topes de torsión por articulación ni colisión completa entre partes del cuerpo. La recuperación es automática. Los modos de escenas guionadas que reservan ambos rigs mantienen su propio control.

## Reproducción

Con las dependencias de web instaladas, Chromium, Playwright de Python, Pillow y FFmpeg con drawtext disponibles, ejecutar desde la raíz

```sh
cd web
npm run lint
npm run build:babylon
node tools/babylon/impact.test.mjs
node --test --test-concurrency=3 tools/babylon.test.mjs tools/babylon/*.test.mjs tools/pedestrian-*.test.mjs tools/s20-*.test.mjs ../art/characters/crowd/levels.test.mjs
cd ..
python art/characters/diversity/impact.py
```

La prueba incluye contacto en reversa, un cruce entre cuadros, pausa y reinicio, prioridad de testigos, obstáculos, apoyo final, regreso a la ruta y selección de dos rigs entre tres candidatos a partir de las matrices del juego.
