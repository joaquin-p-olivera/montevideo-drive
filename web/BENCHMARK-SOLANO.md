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

## Sprint 9 en PC

Con F3 activo, debajo de **Envío de escena** se muestra la media y el pico de CPU para cada etapa. Color y sombras incluye la pasada principal. Oclusión (GTAO) incluye el dibujo de normales y la oclusión ambiental. Otros efectos incluye el trabajo restante del compositor. Con `?direct=1&stats=1` se muestra Directo. Los tiempos pueden incluir esperas del controlador. Los máximos de las etapas pueden ocurrir en cuadros distintos.

Pasá el puntero sobre cada etapa para ver las llamadas de dibujo y los triángulos del último cuadro del intervalo. En el JSON de la prueba, cada muestra con diagnóstico de esta versión incluye `passes.cpuMs`, `passes.calls` y `passes.triangles`. Los reflejos previos a la escena se cuentan aparte. Para comparar cambios individuales, usá `shadowCull=0` para desactivar el filtrado de las sombras estáticas en Ultra o `compactSmaa=0` para recuperar el formato de la máscara anterior.

### Prueba con SUV

Se tomó una muestra por vista en las seis posiciones anteriores a 640 × 360 con Chromium y SwiftShader, a escala fija. Las coordenadas iniciales y finales coincidieron en las tres ejecuciones. La referencia para atribuir el efecto del Sprint 9 es el segundo renglón.

| Revisión | Llamadas por cuadro, media | Triángulos por cuadro, media |
|---|---:|---:|
| Versión del video, 74eb7a8 (#145) | 747,2 | 3.235.346 |
| Base del sprint, 15b15a4 (#151) | 747,2 | 3.175.091 |
| Sprint 9 | 634,3 | 2.966.955 |

Frente a #151, la media bajó un 15,1 % en llamadas y un 6,56 % en triángulos. Las seis vistas mejoraron en ambas métricas. El filtrado añade matrices de instancia para las dos cámaras de sombra y comparte geometrías y materiales. La máscara de bordes de SMAA pasa de ocho a dos bytes por píxel. El ahorro se limita a ese buffer.

Para comprobar fluidez en hardware, mantené el mismo tamaño de ventana y repetí el arranque desde la Rambla por Solano con la SUV en Ultra, despejado y mediodía. Anotá el p95, la resolución interna y las etapas con picos. Probá detenerte varios segundos y volver a avanzar. La recuperación de resolución requiere margen sostenido y queda desactivada en el recorrido de prueba de escala fija.

### Controles

Desde `web/`, después de compilar, ejecutá las pruebas de regresión. El último comando requiere Chromium con WebGL2 y Playwright.

```sh
node --test tools/{normal-pass,render-diagnostics,resolution-recovery,shadow-casters,traffic-frustum}.test.mjs
node tools/check-cpu-diagnostics.mjs
node tools/check-frame-budget.mjs
python tools/check-compact-smaa.py
```

## Primer paso por las vidrieras y giro hacia Rivera

En una pestaña nueva, usá `?quality=ultra&stats=1&vehicle=suv&weather=clear&hour=12`. Medí por separado la espera hasta que se habilite Play y el primer recorrido por Solano, desde la Rambla hacia Verdi. Seguí hasta Rivera y doblá a la derecha. Repetí sin recargar. Anotá la mayor pausa, FPS, p95 y resolución antes de Verdi, junto a los comercios y al terminar el giro. Para comparar una opción, volvé a empezar en una pestaña nueva, agregando solo un parámetro por vez.

- `&shopWarmup=0` deja la compilación de las variantes de vidrieras para el primer uso. La precarga normal prepara esos programas durante el inicio, con las luces y el formato del reflejo.
- `&parkedLOD=0` recupera los lotes y vértices originales de vehículos estacionados lejanos.
- `&pressure=0` mantiene el muestreo completo de oclusión y la cadencia original de sombras lejanas. Solo con `test=1`, `&pressure=1` fuerza el estado de carga alta para comparar imágenes.
- `&surfaceCull=0` desactiva el descarte por celdas de varias superficies, incluido el terreno exterior. Para aislar solo ese terreno, usá la prueba de giro que figura abajo.

En F3, **Pico reflejos · 6 s** muestra el componente dominante del peor cuadro reciente de reflejos. Pasá el puntero para ver el total y los cuatro tiempos de ese mismo cuadro. Entorno corresponde a la cámara cúbica, Vidrieras al espejo plano, Lluvia al suelo mojado y Otros a la preparación. Un bloqueo puede aparecer en la llamada siguiente al trabajo que lo causó. Los tiempos de CPU incluyen esperas y los de GPU llegan diferidos.

En Ultra, una pausa aislada sigue apareciendo en F3. Para decidir si hay que bajar la resolución, el controlador descarta el peor intervalo de cada ventana. Al caer por debajo de 30 FPS sostenidos, reduce gradualmente las muestras de oclusión a distancia y permite reutilizar la sombra lejana en movimiento hasta 120 ms de simulación si hay sombra cercana. Se conservan los límites espaciales. La calidad vuelve con una ventana estable de al menos 36 FPS.

Después de compilar, ejecutá desde `web/`

```sh
python tools/check-shop-warmup.py
node --test tools/{reflection-diagnostics,shop-warmup,parked-detail,surroundings,ultra-pressure,resolution-recovery}.test.mjs
```

El control de Chromium compara programas nuevos y llamadas de dibujo de la primera vidriera en dos procesos. La prueba de terreno gira la cámara en el cruce real de Solano y Rivera, en las coordenadas locales (−97,92, 201,60). La estación Rivera del ensayo de seis vistas queda unos 50 m antes del cruce. Estas pruebas no miden FPS de juego.

## Sprint 14 · Ultra a 30 FPS en PC

La partida de escritorio siempre usa Ultra con un máximo de 30 FPS. Ya no hay selectores de calidad ni de FPS. Se ignoran los parámetros antiguos de calidad y límite, además de las preferencias gráficas guardadas. El resto de la partida se conserva. La resolución interna puede bajar bajo carga y la pestaña oculta suspende el dibujo. El límite no garantiza que cada cuadro llegue en 33,3 ms.

Para las capturas automatizadas, `?test=1&quality=medium` permite escoger un perfil explícito entre low, medium, high y ultra. Ese modo usa cuadros manuales, sin partida guardada. El laboratorio independiente de viabilidad conserva su propio reloj para poder medir el margen por encima de 30 FPS.

El panel F3 desglosa la GPU en reflejos previos, color y sombras (incluido el espejo del agua), oclusión y otros efectos. El total de escena incluye las tres últimas filas. Son muestras diferidas de un mismo cuadro cuando el navegador admite consultas de tiempo. La falta de una lectura no equivale a cero.

Para aislar un cambio en el juego, repetir el mismo tramo con una opción por vez.

| Parámetro | Efecto |
| --- | --- |
| `seaReuse=0` | Desactiva la nueva reutilización de reflejos al avanzar lejos de la costa. Las olas siguen animadas. |
| `aoHalf=1` | Ensaya oclusión y filtrado a media resolución por eje, con reconstrucción guiada por profundidad y normales. |
| `terrainLod=1` | Ensaya una malla más liviana en celdas de terreno a partir de 160 m, sin tocar las colisiones. |

La oclusión reducida y la simplificación del terreno quedan desactivadas por defecto hasta evaluar nitidez y estabilidad en movimiento. Ver [comparación visual](../docs/viability/ultra-comparison.md) y [prueba regional](../docs/viability/regional-browser.md).

### Comparación en la misma computadora

1. Usá la misma ventana, alimentación y brillo. Dejá que la Mac vuelva a una temperatura similar entre sesiones y apoyala sobre una mesa. Mantené el mismo estado de la grabación de pantalla en ambas pruebas.
2. Abrí `?session=15&vehicle=suv&weather=clear&hour=12`. Anotá el tiempo hasta Play. Al empezar, recorré Rivera hasta Solano López y girá hacia Verdi. Repetí el cruce, frená junto a los comercios y volvé en sentido contrario. Repetí el circuito durante 15 minutos. Para comparar la precarga usá otra pestaña nueva con `&shopWarmup=0`. Para comparar solo la reutilización, usá `&shopReuse=0`.
3. En F3, **Descargar CSV** aparece tras el primer minuto activo. Descargá el informe antes de salir. El informe se arma en memoria y no se envía a ningún servicio. El mapa y la pestaña oculta no suman tiempo activo.
4. Compará los primeros y últimos tres minutos. Registrá también el impacto energético del navegador en Monitor de Actividad con las demás pestañas en las mismas condiciones. Es un indicador relativo y no permite inferir la temperatura del chip.

Cada fila contiene el minuto, límite de 30 FPS, FPS medios, p95 y máximo de los intervalos entre cuadros en ms, anchos internos mínimo y máximo en píxeles y el mayor tiempo de CPU de vidrieras en ms. Esa última celda queda vacía si F3 estuvo apagado al medir algún cuadro del minuto. El tiempo en vidrieras puede incluir esperas del controlador. Un máximo de CPU y uno de intervalo en la misma fila pueden pertenecer a cuadros distintos.

### Regresión automática

Desde `web/` con el visor compilado y las dependencias de las pruebas visuales, ejecutá los siguientes controles.

```sh
node --test tools/{frame-pacer,resolution-cap,session-report,shop-cadence,shop-warmup,parked-frustum,normal-pass}.test.mjs
python tools/check-shop-warmup.py
python tools/check-eco.py
```

Las pruebas de Node adelantan un reloj sintético. El control de Ultra a 30 FPS usa el bucle normal de Chromium, simula la visibilidad de la pestaña y espera un minuto activo para verificar el primer informe. Los ensayos con SwiftShader sirven para contar operaciones y detectar regresiones funcionales. Los FPS y el consumo sostenidos en una Mac requieren una prueba en ese equipo.

## Sprint 15 · Estabilidad en movimiento

En PC se conserva Ultra a 30 FPS. Para la [prueba de 15 minutos](https://joaquin-p-olivera.github.io/montevideo-drive/?session=15&vehicle=suv&weather=clear&hour=12.25&stats=1) usá la misma ventana del navegador y compará el mismo recorrido. Revisá los cables de Av. Solano López y las líneas horizontales de los balcones del cruce con Rivera. Al girar, buscá rastros detrás de los vehículos y el semáforo. En la ladera de Av. Juana Pereyra, frená y volvé a avanzar. El pasto debería verse delante del vehículo y perder densidad gradualmente.

Para aislar un cambio, agregá una opción a la URL por vez y repetí la toma.

| Parámetro | Qué cambia |
|---|---|
| `&stableTaa=0` | Vuelve a la mezcla temporal y los reinicios de exposición e historial por distancia acumulada. |
| `&stableLines=0` | Retira el tratamiento de líneas finas diurnas. `detail=0` sigue controlando la nitidez por separado. |
| `&grassAhead=0` | Centra el pasto en la cámara con el alcance anterior. |
| `&recoverScale=0` | Desactiva la recuperación de resolución a 30 FPS. Se mantiene el ajuste a la baja. |
| `&aoBudget=1` | Ensaya 16 muestras de filtrado y menos pares de horizonte a distancia con oclusión de resolución completa. `aoHalf=1` tiene prioridad. |

La [referencia](https://joaquin-p-olivera.github.io/montevideo-drive/?session=15&vehicle=suv&weather=clear&hour=12.25&stats=1&stableTaa=0&stableLines=0&grassAhead=0&recoverScale=0) desactiva los cuatro cambios en la compilación actual. Los materiales y la iluminación que se integren en otros PR se mantienen en ambas versiones.

La resolución puede subir 0,025 por paso tras seis ventanas estables de alrededor de un segundo. Se exigen mediciones de GPU recientes, una media proyectada de hasta 20 ms y ningún pico medido superior a 26 ms en esas ventanas. Si la GPU no admite consultas, se conserva la política anterior. El techo de 0,70 solo se aplica a la recuperación y respeta la escala inicial. A 1600 píxeles de ancho, cada aumento recupera 40 píxeles desde el mínimo de 880 hasta un máximo de 1120. Dos ventanas con media de al menos 26 ms hacen retroceder un paso. Las caídas sostenidas de FPS siguen bajando la escala de inmediato.

En F3 se aprovechan las mismas mediciones por pasada. Con el panel cerrado y a escala reducida, se consulta un cuadro completo cada cinco como máximo. Los tiempos de GPU no indican la temperatura del equipo. Compará el p95 de los intervalos, los anchos internos mínimos y máximos y la percepción de calor tras la misma duración de juego. El [ensayo de paneo](../docs/viability/stability-ride.md) permite comparar las imágenes antes de medir en la Mac.
