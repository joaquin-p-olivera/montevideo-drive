# Tránsito y peatones en Buceo

**Conviene mantener la opción actual de Rust y probar primero un índice espacial para peatones y vehículos.** Con 12 autos y 160 peatones ambos caminos rondaron 0,23 ms por actualización en el percentil 95. Aumentar la flota de 12 a 90 con 1.200 peatones elevó el p95 del paso peatonal de 1,01 a 3,23 ms en la variante JS. La función `vehicleAhead` recorre la flota hasta encontrar un conflicto. La búsqueda por proximidad podría reducir ese costo, siempre que incluya las trayectorias de vehículos que llegan desde sectores vecinos. Hay que validar las mismas decisiones de cruce y frenado con y sin índice.

## Ejecución de referencia

Node 24.22.3 sobre Linux x64, revisión `817f02b`. Tiempos de reloj en milisegundos por actualización. Las cifras son de una ejecución y pueden variar con el entorno. Cada par de columnas compara JS con Rust compilado a WASM. Solo cambia la búsqueda del próximo vehículo en el mismo tramo y sentido. El resto del tránsito, los semáforos y los peatones siguen en JS.

| Autos | Peatones | Tránsito p95 JS / WASM | Peatones p95 JS / WASM | Total p50 JS / WASM | Total p95 JS / WASM |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 12 | 160 | 0,059 / 0,063 | 0,175 / 0,178 | 0,137 / 0,136 | 0,228 / 0,234 |
| 48 | 640 | 0,219 / 0,197 | 1,166 / 1,164 | 1,062 / 1,039 | 1,328 / 1,303 |
| 12 | 1.200 | 0,052 / 0,051 | 1,010 / 1,016 | 0,841 / 0,844 | 1,048 / 1,058 |
| 90 | 1.200 | 0,427 / 0,366 | 3,232 / 3,197 | 3,104 / 3,023 | 3,628 / 3,492 |

Se mide el total de cada paso antes de calcular percentiles. A 30 FPS hay 33,33 ms entre cuadros. La prueba de mayor densidad consume en p95 alrededor del 11 % de ese intervalo en esta máquina. No permite inferir FPS, temperatura ni rendimiento de la GPU del M2.

## Reproducción

En el entorno de desarrollo con Node 22.12+ y dependencias de `web` instaladas, Rust y el destino `wasm32-unknown-unknown` disponibles, ejecutar desde la raíz. La prueba es local y no requiere una instalación en la Mac del jugador.

```sh
cd web
npm run build:traffic
node --test tools/traffic-kernel.test.mjs
node tools/viability-sim.mjs
```

El ensayo usa la red, el suelo y las veredas de Buceo, los módulos reales de semáforos, tránsito y peatones, y las poses de instancias de Three.js. Alterna el orden de las dos variantes por paso. Mueve una cámara en Solano López, con 180 pasos de calentamiento y 1.380 medidos a un paso fijo de 1/30 s. Los 46 segundos simulados cubren un ciclo de semáforos. La carga usa sedanes, sin ómnibus ni jugador activo. Los actores están concentrados en el mismo barrio.

Los cuatro escenarios coincidieron en los 6.240 pasos comparados, incluido el calentamiento. Se verifican índices de líderes, tramo, sentido, avance y velocidad de los autos, además de avance, dirección y pausas peatonales. El cronómetro excluye esas comprobaciones, la carga de recursos y el dibujo. El [ensayo aislado del módulo de tránsito](../../simulation/README.md) permite separar el efecto de agrupar por carril del lenguaje usado.
