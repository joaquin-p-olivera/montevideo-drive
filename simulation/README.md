# Tránsito por lotes en Rust y WebAssembly

Play y los pilotos de Babylon requieren `traffic.wasm` desde el primer paso.
El parámetro histórico `trafficSim` se ignora. Si el módulo falta, es inválido
o tiene otra interfaz, Play informa el problema y ofrece reintentar. No cambia
de motor gráfico por ese error. El límite de la flota activa es 4096 vehículos.
Los estados de `document.documentElement.dataset.trafficSim` son `loading`,
`wasm` y `error`. El JSON de diagnóstico incluye `play.trafficSim` y
`play.trafficSteps`, la cantidad de pasos aceptados por la instancia.

Cada actualización captura la flota antes de moverla. Rust busca el líder por
carril y sentido, decide la prioridad en cada cruce, respeta los semáforos,
calcula la distancia de seguridad, el frenado y la aceleración, integra el
avance y controla las esperas de los ómnibus. Al terminar un tramo, elige
entre las salidas legales disponibles. Cada flota tiene memoria propia y
comparte el módulo compilado. La estructura `Driver` y el puente
`web/src/traffic-kernel.mjs` deben conservar el mismo orden de campos.

JavaScript aporta el grafo, la ubicación de las colas, las fases de los
semáforos y los contactos con el jugador. Aplica las posiciones al mapa,
comprueba los contactos finales y anima la carrocería, las ruedas y las
puertas. La física del jugador y los peatones es independiente del núcleo
de tránsito. Las funciones JS de referencia se usan en pruebas y mediciones.

## Compilación y verificación

Con Node 22 y Rust estable disponibles, desde la raíz del repositorio:

```sh
rustup target add wasm32-unknown-unknown
cd web
npm ci
npm run build
node --test tools/traffic-kernel.test.mjs
node tools/bench-traffic.mjs
node tools/viability-sim.mjs
```

Tanto `build:babylon` como `build:pages` compilan el módulo. Para compilarlo
por separado se usa `npm run build:traffic`. El checkout debe incluir
`simulation/`. En Linux con GitHub Actions se agrega el destino mediante
rustup si falta. Pages incluye el resultado en `web/public/traffic.wasm`,
que se excluye de Git. Los jugadores solo necesitan el navegador.

`viability-sim.mjs` mide la simulación en CPU sobre Buceo y verifica cada
lista de líderes contra la referencia fuera del intervalo cronometrado.
`bench-traffic.mjs` aísla únicamente la búsqueda de líderes.

## Medición de referencia

Una ejecución en Node 24.22.3 sobre Linux x86-64, Rust 1.100.1, con 32 tramos,
dos sentidos y semilla 99. Se compararon los índices con la búsqueda
exhaustiva de JavaScript y con una versión JS que agrupa por los mismos
1024 índices que Rust e incluye el mismo empaquetado y copia de salida. Cada fila usa la misma flota para las tres variantes,
200 iteraciones de calentamiento y 1000 mediciones en microsegundos.
El tiempo WASM incluye el empaquetado de entradas y la copia de resultados.

| Vehículos | JS exhaustivo p50 / p95 | JS agrupado p50 / p95 | WASM agrupado p50 / p95 |
| ---: | ---: | ---: | ---: |
| 50 | 3,24 / 5,00 | 1,36 / 1,82 | 1,39 / 1,56 |
| 200 | 47,44 / 59,62 | 4,18 / 4,31 | 3,57 / 3,79 |
| 500 | 413,38 / 450,30 | 14,17 / 14,38 | 11,82 / 11,99 |

Agrupar por carril explica la mayor parte de la diferencia. Con 50 vehículos
las medianas de las versiones agrupadas son similares. La comparación usa
una flota sintética fija por tamaño y depende del equipo y la distribución.
El ensayo cubre únicamente la búsqueda de líderes. Quedan fuera los pares
de colisión, el frenado, la descarga, la inicialización, la renderización y
los FPS del juego. La variante JS agrupada sólo se usa en la medición.
