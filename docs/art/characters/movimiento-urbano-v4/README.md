# Movimiento humano v4 en Play · F0-104

Entrá por `play.html`, elegí **Jugar** y mirá a la peatona de la derecha al llegar al final de la vereda de Rivera. También podés bajarte con **F** y usar **J** cerca de un peatón. El cambio se activa con el reparto normal. La pareja fija del estudio `rivera=volume` mantiene su configuración.

## Evidencia

| Video | Qué mirar | Origen |
| --- | --- | --- |
| [Giro en Rivera](giro.mp4) | Frenada, dos cambios de apoyo y salida en sentido contrario | Play, misma peatona y cámara relativa en las dos versiones |
| [Pausa y salida](pausa.mp4) | Arranque y frenada por distancia antes del descanso | Vereda controlada |
| [Caminata y carrera](carrera.mp4) | Continuidad de la pierna adelantada al correr y volver a caminar | Vereda controlada con una solicitud de evasión programada |
| [Grupo, 30 segundos](grupo.mp4) | 16 caminantes en ambos sentidos y dos personas en reposo | Vereda controlada, 18 variantes distintas, el encuadre muestra parte del grupo |
| [Recorrido a pie y en auto](recorrido.mp4) | Salida del auto, regreso y conducción | Play, controles F, W y S |

El punto de comparación es `e00d95e`, que incluye el PR #481. Las tomas de Play usan `test=1&hour=15&renderer=webgl` para avanzar el reloj a paso fijo sin seleccionar una pareja. El simulador y el reparto son los de la entrada normal. El modo de prueba omite el ajuste de densidad por horario. El giro se grabó antes de ajustar la orientación de los peatones secundarios y la mezcla de carrera. Ana está en primer plano y no corre en esa toma.

La vereda controlada usa el simulador de peatones, el cargador y el controlador de Play con comercios del visor. Para mantener el flujo, los caminantes vuelven a entrar desde el otro lado fuera de cámara. Se capturaron 450 cuadros a 15 fps. La velocidad de reproducción de los videos es independiente del rendimiento de la máquina.

## Auditoría

- Play ya cargaba 32 apariencias, tres niveles de detalle, marcha por distancia, perfiles de cadencia, apoyo sobre terreno, reacciones al tránsito, evasión e impactos. El controlador social sigue atendiendo una pareja cercana a la vez.
- Los peatones ahora desaceleran antes de las pausas previstas y del final de las veredas. En una media vuelta mantienen la posición durante 0,78 s, alternan los apoyos y arrancan progresivamente. El giro conserva la orientación entre actualizaciones de las poses lejanas.
- La fase de marcha se individualiza con una semilla estable. Se suaviza la mirada, se desfasa el movimiento de hombros y se libera gradualmente el apoyo al alcanzar el límite de extensión. Al correr se integra el cambio de longitud de zancada y se compensa el medio ciclo de diferencia del rig masculino.
- El cruce señalizado conserva su cálculo de tiempo. Un bloqueo puede frenar al peatón de inmediato y una evasión interrumpe el giro. Las escenas especiales de los visores siguen siendo independientes.

## Coste de CPU

[Datos de la prueba pareada](cpu.json). Se alternaron bloques de 15 actualizaciones de cada versión a 30 Hz, con 18 peatones, ocho plazas de detalle y 900 muestras por versión. Babylon NullEngine ejecutó la simulación y las poses sin dibujar la ciudad. La medición usa tiempo de CPU del proceso de Node. Se incluyen recolección de basura y actividad de otros hilos del proceso.

| Medida | Antes | v4 |
| --- | ---: | ---: |
| Mediana por actualización | 1,573 ms | 1,650 ms |
| Percentil 95 | 3,925 ms | 2,873 ms |
| Máxima rotación de la raíz por actualización en la media vuelta | 19,10° | 11,53° |
| Máxima variación entre dos incrementos de rotación consecutivos | 19,10° | 1,80° |

La mediana aumentó 0,077 ms. El percentil 95 varía entre ejecuciones. Los ángulos corresponden a un peatón en una ruta recta de prueba durante los primeros cinco segundos, antes de medir los tiempos.

## Arranque real de Play

Se abrió `play.html` sin parámetros, se pulsó Jugar y se comprobó que el menú desapareció y que la API de pruebas estaba ausente. Chromium seleccionó automáticamente WebGL 2 con SwiftShader. Con el auto detenido en el punto inicial se contaron 12 GLB en ambas versiones. Se descartaron diez intervalos de calentamiento y se midieron los 30 siguientes con `requestAnimationFrame` a 640 × 360.

| Medida | [Antes](play-old.json) | [v4](play-new.json) |
| --- | ---: | ---: |
| Frecuencia media de callbacks | 0,60 FPS | 0,60 FPS |
| Mediana entre cuadros | 1.683,3 ms | 1.641,6 ms |
| Percentil 95 | 1.983,2 ms | 1.849,8 ms |

Esta muestra corta describe el navegador con renderizado por software, limitado por CPU. No permite concluir que haya una mejora de FPS ni anticipar el rendimiento con WebGPU o en M2. Falta medir en hardware físico durante una ruta.

## Reproducción

Se requieren Node, Python con Pillow y Playwright, Chromium, Git, tar y FFmpeg con drawtext. Desde la raíz, generá primero la compilación base en una carpeta independiente.

```sh
work=$(mktemp -d)
git worktree add --detach "$work/base" e00d95e
(cd "$work/base/web" && npm ci && npm run build:babylon)
before="$work/base/web/public/babylon/civilian-game.js"
(cd web && npm ci && npm run build:babylon && npm run lint)
node web/tools/babylon/motion-benchmark.mjs "$work/cpu.json"
scripts=art/characters/diversity
python3 "$scripts/play_motion.py" "$work/frames" old "$before"
python3 "$scripts/play_motion.py" "$work/frames" new
python3 "$scripts/review_play.py" "$work/frames"
python3 "$scripts/review_play.py" "$work/frames" --encode
python3 "$scripts/play_motion.py" "$work/frames" old "$before" --measure
python3 "$scripts/play_motion.py" "$work/frames" new --measure
```
