# Tránsito por lotes en Rust y WebAssembly

La opción `?trafficSim=wasm` activa la búsqueda de líderes en el navegador.
El resto de la simulación continúa en JavaScript. Antes de mover la flota,
cada vehículo busca al más próximo que esté por delante, en su mismo tramo
y sentido. Un empate entre candidatos se resuelve por orden de flota.
El resultado de cada consulta es un índice o −1 si el carril está libre.

En cada actualización, JavaScript escribe identificadores de carril y
distancias en dos arreglos de la memoria WASM. Rust agrupa por carril en
1024 listas y comprueba la identidad del carril aun cuando dos identificadores
caen en la misma lista. El peor caso sigue siendo cuadrático si todos los
autos comparten un carril. Se hace una llamada por lote y se copian los
índices a JavaScript. No hay hilos ni servicios externos.

Por defecto se usa `findLeaders` en JavaScript. Esa función sigue activa
durante la descarga del módulo y si falla la carga, hay un error de ejecución
o la flota supera los 4096 vehículos. Con la opción activada se puede consultar
`document.documentElement.dataset.trafficSim` en la consola del navegador
para distinguir `loading`, `wasm` y `fallback`.

## Compilación y verificación

Con Node 22 y Rust estable disponibles, desde la raíz del repositorio:

```sh
rustup target add wasm32-unknown-unknown
cd web
npm ci
npm run build
npm run build:traffic
node --test tools/traffic-kernel.test.mjs
node tools/bench-traffic.mjs
```

El paso explícito `build:traffic` sirve para exigir el binario cuando se
prueba el módulo por separado. El `prebuild` normal también lo genera si
el destino de Rust está disponible. En Linux con GitHub Actions agrega el
destino mediante rustup si falta. Pages incluye el resultado en
`web/public/traffic.wasm`, que se excluye de Git. Una instalación local
sin Rust o una copia de sólo `web/` puede compilar y usar la versión JS.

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
