# Solano López en Ultra para PC

Desde `web/`, con el visor compilado, se reutilizan Playwright, Chromium y Pillow de las pruebas visuales. Si usás el Chromium del sistema, indicá su ruta en `CHROMIUM`.

```sh
python tools/bench-solano.py base.json --public ../../otra-revision/web/public
python tools/bench-solano.py actual.json --public public
```

Por defecto, cada pasada coloca un sedán en tres tramos próximos a Verdi, Rivera y Asamblea. Repite el trayecto en sentido contrario por el carril derecho. En cada posición, acelera un segundo con Rapier, descarta el cuadro inicial y mide diez cuadros de 16 ms de simulación mientras el auto avanza por inercia. El ensayo usa semilla 42, mediodía despejado, 12 autos, 160 peatones, 1280 × 720 y escala fija. Los saltos entre tramos quedan fuera de la medición.

- Compará las mismas posiciones iniciales y finales, resolución, versión de Chromium y renderizador del JSON. Alterná el orden de las revisiones en varias corridas.
- `calls` y `triangles` cuentan el trabajo enviado al renderizador. `cpu` toma el último cuadro de F3, si la versión lo expone. Los tiempos incluyen posibles esperas del controlador.
- `submitMs` mide la llamada a `app.render()`. `syncedMs` incluye además la lectura de un píxel para esperar el dibujo. Esto serializa los cuadros e impide deducir los FPS de juego o el tiempo exclusivo de GPU.
- En CI, `--software --width 640 --frames 1` sirve para comparar geometría en seis vistas con SwiftShader. Para evaluar fluidez, repetí con una GPU real y contrastá con F3 durante una partida. Una muestra por vista es insuficiente para evaluar picos.

En la base `1113d25` con SwiftShader a 640 × 360 y un cuadro por vista se midieron 755,5 llamadas y 3.541.071 triángulos de media. La vista desde Asamblea hacia el sur alcanzó 965 llamadas y 5.447.883 triángulos. Repetir en ambos sentidos evita que la vista más liviana oculte ese caso.

### Repetir la prueba con la SUV

Usá la misma versión del script para las dos compilaciones. El parámetro `--vehicle suv` selecciona la SUV de la prueba de conducción. Para aislar la geometría, mantené fijos los demás parámetros.

```sh
python tools/bench-solano.py base-suv.json --public ../../otra-revision/web/public --software --width 640 --frames 1 --vehicle suv
python tools/bench-solano.py actual-suv.json --public public --software --width 640 --frames 1 --vehicle suv
```

En el juego abrí F3 y repetí el cruce de Solano y Rivera con el auto detenido, al arrancar y al girar la cámara. Hacé una vuelta libre y otra con el taxi. Registrá resolución, FPS y p95 de cuadro tras el calentamiento. Para sostener 30 FPS, el presupuesto es de 33,3 ms por cuadro. F3 muestra la media y el pico de cada etapa de CPU en ventanas de aproximadamente medio segundo. Los máximos pueden venir de cuadros distintos. El envío de escena puede incluir esperas del controlador y las muestras de GPU llegan diferidas.

Para verificar los cambios de visibilidad, sombras, peatones, diagnóstico y vehículos desde `web/`, ejecutá también las siguientes pruebas.

```sh
node tools/check-instance-cull.mjs --bench
node tools/check-ultra-shadow-reuse.mjs
node tools/check-cpu-diagnostics.mjs
node tools/check-people.mjs
node --test tools/pedestrian-batching.test.mjs tools/vehicle-lod.test.mjs
```

## Cuándo activar el piloto de Rust

```sh
npm run build:traffic
node tools/bench-traffic.mjs
python tools/bench-solano.py js.json --sim js --traffic 200
python tools/bench-solano.py wasm.json --sim wasm --traffic 200
```

El piloto agrupa por carril para buscar el auto de adelante. La herramienta rechaza una caída al motor JS en la pasada WASM. Rapier sigue activo en ambas. Repetí también con la carga normal de 12 autos.

Una pasada de `bench-traffic.mjs` en Linux con Node 24.22.3 y semilla 99 validó la igualdad de los índices de líderes. Son medianas en microsegundos por lote. Para las variantes agrupadas se cuentan el empaquetado y la copia del resultado.

| Vehículos | JS exhaustivo | JS agrupado | Rust/WASM agrupado |
|---:|---:|---:|---:|
| 50 | 3,23 | 1,31 | 1,42 |
| 200 | 47,40 | 4,19 | 3,57 |
| 500 | 419,74 | 14,22 | 19,80 |

La mayor mejora procede de agrupar por carril. A 200 autos la diferencia entre versiones agrupadas fue de 0,00062 ms. A 500 autos el orden se invirtió respecto de [la medición anterior](../simulation/README.md). La prueba sintética excluye colisiones, peatones y renderizado.

Mantener WASM opcional hasta verificar la igualdad de resultados y una reducción reproducible del p95 de simulación que supere la variación entre pasadas en el navegador objetivo. Comprobar también el p95 de cuadro completo y la carga inicial. Si domina el renderizado, priorizar geometría y pases de dibujo.
