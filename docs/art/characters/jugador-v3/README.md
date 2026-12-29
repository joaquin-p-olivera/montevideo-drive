# F0-120 · Movimiento del jugador v3

En **Play**, empezá una partida, detené el auto y bajá con **F**. Caminá con **A**, cambiá a **W** y después a **S**. Probá la misma maniobra corriendo con **Shift**. Soltá el teclado para ver el paso de frenada. Usá **Espacio** para saltar y volvé a **F** al lado del auto. Funciona desde `play.html` sin activar opciones del reparto.

## Videos en 1080p

[Recorrido continuo por Rivera · 30 s](rivera-30s.mp4) · [Giros · 12 s](giros.mp4) · [Frenada y contacto · 9 s](frenada.mp4)

[![Antes y después durante la media vuelta](giros.jpg)](giros.mp4)
[![Flexión y reacción de los brazos al frenar contra el GT](frenada.jpg)](frenada.mp4)

| Tiempo de la toma continua | Qué mirar |
| --- | --- |
| 0–4 s | Salida del reposo, giro de 90° y media vuelta de frente a cámara. |
| 4–9 s | Frenada, carrera hacia el lateral del GT detenido, recuperación y subida a la vereda. |
| 9–16 s | Transición de caminata a carrera, salto a los 12,25 s y amortiguación al caer. |
| 16–24 s | Cambio de sentido, pendiente, frenada y regreso a la calzada. |
| 24–30 s | Dos giros en carrera, vuelta a la marcha y reposo. |

La comparativa usa las mismas teclas y la misma cámara del juego en `e92fa2d` (#537) y v3 (`458cb93`). Se grabó antes de integrar los cambios de flota, alumbrado y mobiliario hasta `1cc78be`. El código de la animación se mantuvo intacto. Cada panel recorta los 960 píxeles centrales de su fuente de 1920 × 1080. La primera pasada conserva la velocidad de la simulación y la segunda repite a 0,5×. La toma larga conserva el cuadro completo de v3 sin cortes, repeticiones ni interpolación.

Las capturas salen del canvas de Play en Chromium 156 con SwiftShader y WebGL 2. El script abre `play.html?test=1&renderer=webgl` para avanzar el reloj de manera reproducible, sin guardar la partida. Sale del GT con F, espera un segundo de simulación y toma un cuadro cada cinco pasos de 1/60 s. Los MP4 son H.264 a 12 cuadros por segundo, sin la interfaz HTML superpuesta. Esta frecuencia de muestreo limita el detalle temporal de los giros más rápidos.

[Prueba de Play con la interfaz normal](normal.png) · Se abrió `play.html` sin parámetros en otro perfil de Chromium. El primer intento pasó automáticamente a WebGL 2 compatible. Tras **Jugar**, **F** y **Shift + A**, la partida guardada registró 7,54 m de desplazamiento a pie sin errores de página ni API de pruebas.

[Segunda prueba con WebGPU](webgpu.png) · Con la rama integrada en `0f32d0c`, Play se mantuvo en WebGPU con la URL limpia. El guardado registró 5,38 m de desplazamiento a pie sin errores de página. En la captura de 560 × 315 por software se aprecia una estela en el brazo y el fondo. Hay que contrastarla en hardware a velocidad de juego. El contador de la interfaz redondea a 0 FPS en ambas pruebas de software.

## Animación

- La F08 de 80 huesos usa el impulso de la aceleración para inclinar el torso. En curva desplaza el peso hacia dentro según la velocidad. En la frenada recoge el pie retrasado y amortigua con rodillas y brazos. En el aire se suspende el avance del ciclo del paso.
- Los dos pies siguen el terreno también en carrera. El pie libre anticipa el cordón. El paso de recuperación y el pivote desplazan la pose sin avanzar la cápsula.
- El controlador informa cuánta velocidad le quitó el contacto en el subpaso más intenso. La jugadora pliega los antebrazos ante un bloqueo brusco. Mantener la tecla contra un muro deja que el gesto se disipe. Se conservan velocidades, resolución física, cámara y formato del guardado.
- Durante la marcha o el reposo puede mirar a peatones a menos de 5 m y vehículos en movimiento a menos de 8 m. Los ojos se adelantan al cuello. La mirada dura 0,46 s con al menos 2,8 s entre inicios. La consulta usa los datos de la escena y se espacia al menos 75 ms. Al pasar cerca de una persona o una columna de alumbrado recoge el hombro de ese lado.

El roce es visual. Los sólidos siguen dependiendo de la física del juego y las manos no se fijan a la carrocería. La mirada filtra por rumbo, distancia y desnivel, sin comprobar si una pared tapa el objetivo. Los ensayos de mirada, roce y pared tienen casos controlados aparte del recorrido filmado.

## Mediciones

[Contadores de Play](play.json) · [Prueba del controlador y el rig](cpu.json)

| Mediana / p95 | #537 · 84 cuadros | v3 · mismos 84 cuadros | v3 · 360 cuadros |
| --- | ---: | ---: | ---: |
| Llamadas de dibujo | 498 / 504 | 498 / 504 | 480 / 504 |
| Índices activos | 2.744.169 / 2.780.118 | 2.744.169 / 2.780.118 | 2.708.589 / 2.831.979 |
| Memoria residente de sectores, MiB | 56,59 / 56,59 | 56,59 / 56,59 | 58,11 / 58,11 |

La diferencia máxima fue cero en posición XYZ, rumbo, velocidad y orientación de cámara entre los 84 pares. Los contadores corresponden a toda la escena. La memoria de sectores excluye las demás asignaciones de GPU.

| Prueba sin render | #537 | v3 |
| --- | ---: | ---: |
| Actualización, mediana / p95 en µs | 107 / 191 | 122 / 201 |
| Tiempo hasta quedar a menos de 10° del rumbo opuesto | 367 ms | 367 ms |
| Huesos / triángulos de F08 | 80 / 8.276 | 80 / 8.276 |
| Penetración máxima en llano | 32,3 mm | 0 mm |
| Subida del 5,62 % | 36,9 mm | 0,4 mm |
| Bajada del 5,62 % | 28,2 mm | 0 mm |
| Cordón de 15 cm | 101,7 mm | 0 mm |

Babylon NullEngine y Node 24.22.3 ejecutan el controlador, la animación y la sincronización de F08. Se alternan 14 pasadas de 540 actualizaciones por versión, descartando las cuatro iniciales. Se informa la mediana de tres ejecuciones de 5.400 muestras por versión. La consulta de entorno de v3 recibe 100 peatones y 60 autos simulados y 457 columnas del mapa. La mediana aumentó 0,015 ms y el p95 aumentó 0,010 ms. Las muestras individuales varían entre ejecuciones. Estas medidas de software no permiten estimar los FPS en un MacBook Air M2.

El ensayo de apoyo mide la altura de las dos articulaciones `Toe0` en 100 pasos de simulación por superficie a 60 Hz y 5,4 m/s. La penetración se redondea a 0,1 mm. Es una medida de esos dos puntos en perfiles sintéticos. La malla completa del calzado y otras combinaciones de ángulo y fase pueden dar resultados distintos.

## Reproducción

Prepará dos copias con `npm ci` y `npm run build:babylon` en cada directorio `web`. Definí `BASE` con la ruta absoluta al directorio `web` de `e92fa2d`. Para replicar exactamente la escena filmada, usá `458cb93` como segunda copia. Desde `web` del PR, con Chromium, Python, Playwright, Pillow, DejaVu y FFmpeg instalados, ejecutá lo siguiente.

```sh
npm run lint
node --test tools/babylon/player-*.test.mjs
node tools/babylon/verify-sectors.mjs
for run in 1 2 3; do node tools/babylon/player-motion-bench.mjs "$BASE"; done
WEB="$PWD"
SCRIPT="$WEB/../art/characters/diversity/player_v3.py"
cd "$(mktemp -d)"
python3 "$SCRIPT" before "$BASE/public"
python3 "$SCRIPT" after "$WEB/public"
python3 "$SCRIPT" compare videos
```
