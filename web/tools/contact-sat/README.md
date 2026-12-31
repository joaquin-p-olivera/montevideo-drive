# Contactos rectangulares por lote · experimento fuera de Play

Una pose (este, norte, rumbo, forma explícita) contra una lista densa y estable de cuerpos finitos. Devuelve los contactos con las mismas referencias y normales que `vehicleContact`, en orden de entrada. El modelo adecuado es la consulta de disponibilidad al cambiar de población en `actors.js`. En Play esa consulta ocurre al cambiar de nivel. En `BuceoFleet.setPose` cada reserva cambia los datos que consulta el siguiente conductor. Un lote de esas reservas sobre una instantánea única rompería la precedencia.

El módulo se activa solo al pasar un `WebAssembly.Module` a `contactBatch`. Sin módulo se usa JS. Una interfaz incompatible falla explícitamente. No se carga en el juego. No se migran el descarte inicial, el barrido, el primer impacto, la respuesta, las reservas ni la ordenación. En particular, este lote examina todos los candidatos incluso cuando hay un contacto temprano.

## Reproducción desde la raíz

Requiere dependencias web instaladas, Rust con wasm32-unknown-unknown y Node 24. Usar un directorio temporal para el experimento. El harness de la escena requiere el traffic.wasm normal ya construido.

```sh
out=$(mktemp -d)
rustc simulation/contact_sat.rs --edition=2021 --crate-type=cdylib --target wasm32-unknown-unknown -O -C panic=abort -C strip=symbols -o "$out/contact.wasm"
dir=web/tools/contact-sat
node "$dir/check.mjs" "$out/contact.wasm"
node "$dir/bench.mjs" "$out/contact.wasm" "$out/run1.json"
node "$dir/bench.mjs" "$out/contact.wasm" "$out/run2.json" --reverse
node "$dir/bench.mjs" "$out/contact.wasm" "$out/single.json" --single
node --test web/tools/vehicle-contact.test.mjs web/tools/traffic-kernel.test.mjs
```

JS calcula seno y coseno para conservar los valores exactos del motor. Se transfieren seis f64 por cuerpo (x, y, coseno, seno, semilargo y semiancho). Rust prueba los cuatro ejes en el orden original, descarta solapamientos de hasta 1e-9 y mantiene el primer eje en empates. Escribe índice y normal sobre filas ya leídas. Una instancia privada reutiliza 4096 filas y procesa listas mayores por bloques. La ABI de tráfico es independiente.

## Medición

32 instantáneas por población, semilla 71, mediodía, 30 Hz. Alternan la pose del sedán y una consulta centrada sobre un NPC para asegurar positivos. Las poblaciones de 1000 y 4000 repiten los 150 cuerpos desplazando cada copia 3 km, como control sintético de escala. Esa distribución produce pocos contactos y no representa una aglomeración.

Cada proceso mide compilación del binario en memoria, luego instancia nueva y primer par por tamaño. Solo el primer tamaño de cada proceso incluye el primer uso del módulo. Se alterna el orden por pose durante 512 pares de calentamiento y 4096 de medición. Cada par contiene JS y WASM en microsegundos. Se incluyen empaquetado, trigonometría, evaluación y construcción de resultados. Se excluyen la preparación de la escena y la lectura de archivos. Los vectores indican mediana, p95, p99 y máximo, sin recortar muestras. Delta es WASM menos JS en cada par. El control single llama al mismo puente con un cuerpo por vez e incluye sus arreglos de resultados.

En Linux Node 24.22.3, dos procesos, 8192 pares por tamaño, percentiles combinados en µs:

| Cuerpos |        JS p50 / p95 / p99 |    WASM p50 / p95 / p99 | p99 de delta |
| ------: | ------------------------: | ----------------------: | -----------: |
|      60 |       3,21 / 7,46 / 28,63 |      1,61 / 2,86 / 9,06 |        +4,33 |
|     100 |       4,45 / 7,52 / 30,14 |      2,15 / 3,59 / 9,30 |        +4,19 |
|     150 |       6,30 / 9,59 / 33,43 |      3,16 / 4,43 / 8,30 |        −0,91 |
|    1000 |  44,41 / 154,79 / 1281,52 |  22,70 / 51,63 / 428,61 |      +354,71 |
|    4000 | 183,58 / 632,36 / 1723,53 | 87,40 / 277,11 / 867,71 |      +541,86 |

Compilar tomó 251 y 356 µs. La primera instancia tomó 256 y 190 µs y su primer lote de 60 tomó 252 y 232 µs. En el control por cuerpo a 150, la mediana subió de 7,02 a 10,19 µs. Hubo picos de 22,61 ms con WASM por lotes y de 69,92 ms con JS. No se aisló su causa. La mejora en percentiles agregados convive con pares más lentos y costes de arranque. Mantener experimental hasta revisión independiente. Este ensayo CPU no mide FPS, M2 ni el rendimiento del juego completo.
