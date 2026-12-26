# S18 · Simulación en movimiento sobre Rivera

El [índice de proximidad](s18-distance.md) reduce la búsqueda de conflictos de cada peatón con la flota. Con 100 autos y 200 peatones, la mediana del paso peatonal acumulado por cuadro bajó de 1,236 a 0,314 ms (−74,6 %). El tránsito pasó a ocupar más tiempo que los peatones. Conviene medir primero el costo de actualizar las poses y las reservas entre vehículos antes de considerar otro hilo o cambiar la frecuencia de simulación.

## Referencia de desarrollo

Linux x64, AMD EPYC 9V74, Node 24.22.3. Mediana de tres ejecuciones por variante. La base usa los dos módulos peatonales de `cf5a7bf`. La candidata incorpora el índice S18. La tabla muestra milisegundos de reloj por cuadro simulado, con dos pasos de 1/60 s. Cada celda indica **base → candidata**.

| Perfil | Autos / peatones | Peatones p50 | Peatones p95 | Conjunto p50 | Conjunto p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Normal | 30 / 50 | 0,101 → 0,058 | 0,184 → 0,120 | 0,242 → 0,208 | 0,446 → 0,416 |
| Ultra | 100 / 200 | 1,236 → 0,314 | 2,095 → 0,527 | 2,042 → 0,927 | 3,301 → 1,475 |
| Extrema | 150 / 300 | 2,802 → 0,564 | 4,505 → 0,961 | 4,524 → 1,672 | 7,732 → 2,506 |

En Ultra, la candidata registró p50 de 0,020 ms en conducción, 0,589 ms en tránsito y 0,003 ms en semáforos. El cronómetro del conjunto incluye las llamadas y la actualización del observador. Los percentiles de los componentes no se suman. La máquina es compartida y también varían subsistemas intactos. En Ultra el p50 del tránsito osciló entre 0,684 y 0,997 ms en la base y entre 0,572 y 0,643 ms en la candidata. No atribuir toda la diferencia del conjunto al índice.

## Reproducción

Desde `web/` con las dependencias instaladas, usar Node 24 o la rama 22 a partir de 22.15 con `registerHooks`. Un hook local expone la función privada `population` de Babylon durante la importación del banco. No cambia el paquete del juego.

```sh
node tools/s18-simulation.mjs > /tmp/rivera-s18.json
```

Para comparar la base, ejecutar el mismo script sobre una copia de la revisión `cf5a7bf` con idénticas dependencias. Alternar el orden de ambas revisiones y comparar los campos `digest` de cada perfil en el mismo entorno. El JSON incluye p50, p95 y p99. El script falla si cambia la población prevista, si el auto no avanza o si la secuencia difiere entre vueltas de un perfil.

La prueba usa el terreno original, seis tipos de vehículo GLB, los cuerpos estacionados, la huella de sedán del GT, el controlador JS, los semáforos, las veredas densificadas y la selección de poses de `actors.js`. Reproduce los 520 pasos de `route` en `stress.js`, con dos vueltas de calentamiento y seis medidas por perfil (1.560 cuadros). Cada vuelta recorre 118,67 m. Se fija la semilla de las pausas al llegar al extremo de una vereda. Los seis procesos coincidieron en los tres perfiles al registrar por cuadro el estado del jugador, posiciones, orientación y velocidad de los autos, avance, sentido y pausa de los peatones.

Quedan fuera del cronómetro las comprobaciones, la carga, el reinicio, el dibujo, el envío de instancias, los personajes con esqueleto y el streaming. Tampoco se reproducen los retoques del terreno ni las colisiones de costa. La ruta corta cubre un giro y no agota el ciclo semafórico. Para evaluar la fluidez del juego y el calentamiento hay que ejecutar la prueba sostenida de Rivera en la M2.
