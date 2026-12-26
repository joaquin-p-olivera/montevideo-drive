# S19 · Costo de simulación y circulación en Rivera

En Ultra, con 100 autos y 200 peatones, el tiempo típico de simulación cambió menos de 0,01 ms por cuadro. El ensayo de tres minutos muestra más autos en movimiento, aunque 45 avanzaron menos de un metro en el último minuto. Queda por identificar cuáles están esperando legítimamente y cuáles quedaron trabados.

## Recorrido del Sprint 18

Milisegundos de reloj por cuadro de simulación en Node. Cada columna compara la base de [#370](https://github.com/joaquin-p-olivera/montevideo-drive/pull/370) con S19. Se informa la mediana de tres ejecuciones de cada versión, en orden base/candidata, candidata/base y base/candidata.

| Perfil | Autos / peatones | p50 | p95 | p99 |
| --- | ---: | ---: | ---: | ---: |
| Normal | 30 / 50 | 0,191 → 0,199 | 0,291 → 0,383 | 0,408 → 0,489 |
| Ultra | 100 / 200 | 0,909 → 0,918 | 1,251 → 1,099 | 1,688 → 1,593 |
| Extrema | 150 / 300 | 1,617 → 1,650 | 2,115 → 2,140 | 2,754 → 3,641 |

El p50 de tránsito en Ultra pasó de 0,591 a 0,601 ms y el de peatones de 0,291 a 0,289 ms. El p95 del conjunto varió entre 1,038 y 1,355 ms en la base y entre 1,092 y 1,500 ms en S19. Los rangos se superponen en esta máquina compartida. Conviene repetir el p99 de Extrema y el p95 de Normal antes de subir las poblaciones.

Se usó el [ensayo S18](s18-simulation.md) en Linux x64, AMD EPYC 9V74 y Node 24.22.3. Cada ejecución recorre dos vueltas de calentamiento y seis medidas por perfil, con 520 pasos a 60 Hz por vuelta y 1.560 cuadros medidos. El jugador recorrió 118,67 m en todas las variantes. La secuencia de estados fue idéntica entre repeticiones del mismo perfil y versión. El cambio de comportamiento altera la secuencia entre versiones.

## Jugador detenido en el punto de partida

Se avanzó la población de Ultra durante 180 segundos a 30 pasos por segundo con el jugador quieto y semilla 123 para las pausas. Se cuentan los autos a más de 1 m/s una vez por segundo. La distancia se obtiene del acumulador de cada vehículo.

| Observación | Base | S19 |
| --- | ---: | ---: |
| Autos en movimiento, media de los 180 s | 43,0 | 52,4 |
| Autos en movimiento, media de los últimos 60 s | 27,5 | 40,7 |
| Mínimo de autos en movimiento | 21 | 36 |
| Distancia media por auto en 180 s | 620,1 m | 773,9 m |
| Autos que avanzaron menos de 1 m en los últimos 60 s | 57 | 45 |

Se registraron 11 llegadas al borde opuesto de una senda en S19. El grupo 34 completó dos idas y dos vueltas, el 1000 también y el 1002 dos idas y una vuelta. La base carece de estos tres trayectos. Una sola posición y semilla no cubren todos los cruces ni permiten descartar bloqueos locales.

## Reproducción

Desde `web/`, con dependencias instaladas, ejecutar cada comando en un proceso nuevo.

```sh
node tools/s18-simulation.mjs
node tools/s19-budget.mjs
```

Para medir la base, usar otra copia de `f44a745` con las mismas dependencias y copiar allí los tres archivos de herramientas `s18-simulation.mjs`, `s19-budget-scene.mjs` y `s19-budget.mjs`. La escena común expone la fábrica de población solo dentro del proceso de medición. En la salida de movimiento, cada par en `completed` cuenta idas y vueltas. Los cupos permanecen fijos para evitar que un cambio de horario afecte la comparación.

Los tiempos excluyen la carga inicial, la GPU, el dibujo, el streaming y el navegador. Para comprobar los 30 FPS y el calor hace falta una prueba sostenida en la MacBook Air M2.
