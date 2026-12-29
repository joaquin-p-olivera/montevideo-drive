# F0-128 · Veredas de Rivera y Donizetti en Play

Primer piloto de [#558](https://github.com/joaquin-p-olivera/montevideo-drive/issues/558). Las **roturas son ejemplos sintéticos**. Las cotas proceden de la malla del juego. Ninguno de estos daños se atribuye a un padrón real.

## Recorrido

| Lugar | Estación, lateral (m) | Recurso | Qué mirar |
| --- | --- | --- | --- |
| Rivera frente a TaTa y Grido | −14,50 · 6,54 | wear/slab L1 | Fisura discreta y paño sano hasta la siguiente intervención |
| Rivera | −4,30 · 6,54 | wear/broken L0 | Dos baldosas ausentes, cantos, fragmentos y lecho a 49 mm |
| Rivera | XY −108,63 · 187,68 | Control intacto | Contacto de la columna, paso libre y continuidad hacia el rebaje |
| Donizetti entre Rivera y Verdi | 46,30 · 3,96 | wear/patch L1 | Reparación de mortero sobre otra pendiente |

Estación y lateral siguen los dos marcos de [dry-ground.js](../../../../../../web/src/rivera-lab/dry-ground.js). Cada paño ocupa 3,60 × 1,80 m. La corona de baldosas de 30 cm viene de **sidewalks/plain L0**. Se descartan su cordón y el centro de 2,40 × 1,20 m antes de insertar el desgaste. Se conserva el cordón continuo con su rebaje de #549. No se repiten postes ni se cambia la física. El peatón y la rueda siguen la superficie transitable anterior, incluso sobre el hueco.

## Integración

- En Play detallado de WebGPU se solicitan cuatro GLB gzip y un atlas común. Verificado en una sesión limpia de `play.html` sin parámetros, con cinco respuestas HTTP 200. Si falla la carga, se conserva la vereda. Si cambia el área cubierta, se omite ese corte.
- [walk-kit.js](../../../../../../web/src/rivera-lab/walk-kit.js) recorta las caras existentes y mantiene las porciones exteriores con el material municipal. Interpola la altura de cada cara bajo el relieve local y baja la base visual con `bedPaving`. Los quiebres largos de los fragmentos comparten puntos intermedios desplazados para suavizar las diagonales.
- El detalle de cada pieza es fijo. Se evita un salto de nivel en los cantos del hueco. Para el parche y la fisura se conserva el relieve reducido y el dibujo del atlas. Se reutiliza la oclusión local y la respuesta seca y mojada del piso. La corona y los tres interiores comparten un material con color y oclusión por vértice, sin mapas adicionales de normales o rugosidad.
- La prueba de malla verifica 648 puntos por paño, continuidad del perímetro a menos de 0,1 mm, fondo, cobertura, ausencia de una segunda vereda y apoyo del poste. Incluye falta de cobertura, error HTTP y vuelta a seco. El piloto queda sujeto a revisión de DA, cotas de DE y validación de tránsito y rendimiento de GE y PE.

## Costo del piloto

| Descarga | Bytes |
| --- | ---: |
| plain | 17.935 |
| broken | 10.139 |
| slab | 1.844 |
| patch | 1.959 |
| Atlas WebP de 1024 × 1024 | 388.258 |
| Total de recursos | **420.135** |

Tamaño de archivos sin cabeceras. El paquete `babylon/game.js` aumenta 3.813 bytes, o 760 bytes al comparar ambos con gzip nivel 6. El atlas RGBA8 con mipmaps completos requiere unos **5,33 MiB** de GPU, sin contar copias de CPU ni alineación del controlador. La malla de prueba sustituye 38 triángulos por 5.088 de los módulos adaptados y 150 de remates, un incremento neto de **5.200 triángulos** en los tres paños. Los contadores de la escena incluyen visibilidad y carga de sectores.

## Comparación visual

A la izquierda, `main` en 74e9a85. A la derecha, 509ac36. Son capturas de Play WebGPU con la misma cámara, exposición fija y luz de las 12:00, salvo la toma de las 00:22. Las vistas peatonales se hicieron con cámara libre sin HUD. En el GT se conserva la interfaz completa.

![Rivera al nivel del peatón](angle.jpg)

| Prueba | Pares de capturas a 1280 × 720 por lado |
| --- | --- |
| Rivera | [Frente a 3 m](front.jpg) · [45° a 3 m](angle.jpg) · [15 m](street.jpg) · [Aproximación en GT a unos 40 m](gt40.jpg) |
| Detalle | [Baldosas partidas](close.jpg) · [Fisura](crack.jpg) · [Tramo intermedio sano](slab.jpg) · [Control de la columna](control.jpg) |
| Donizetti | [Frente a 3 m](don.jpg) · [45° a 3 m](don45.jpg) · [15 m](don15.jpg) |
| GT en Rivera | [Seco](dry.jpg) · [Mojado](wet.jpg) · [Seco recuperado](return.jpg) · [Noche](night.jpg) |

![Rivera desde el GT con el minimapa](dry.jpg)

La rotura se distingue por encima del minimapa en la aproximación. A unos 40 m se lee el conjunto de la vereda. Los fragmentos individuales se distinguen al acercarse. Se ve el cambio de patrón y orientación de las baldosas en el borde de la reparación. En Donizetti un automóvil tapa parcialmente el parche a 15 m. Se conservó para la comparación.

[Contadores por vista](views.csv) · propuesta 0 para la base y 1 para el piloto. La geometría fuente del distrito aumenta 787.112 bytes. En las capturas desde el GT a mediodía se midieron estos totales, con todas las pasadas de dibujo incluidas.

| Estado | Llamadas antes → después | Triángulos activos antes → después | Texturas antes → después |
| --- | ---: | ---: | ---: |
| Seco | 916 → 919 | 2.673.447 → 2.685.985 | 216 → 217 |
| Mojado | 1.139 → 1.143 | 3.515.685 → 3.532.395 | 222 → 223 |
| Seco recuperado | 916 → 919 | 2.673.447 → 2.685.985 | 222 → 223 |

## Paso continuo del GT

[Video en paralelo y repetición a un cuarto de velocidad](gt.mp4) · [40 muestras de cada versión](gt.csv). El GT arranca en la estación −26 m con lateral 1,45 m. Tras 129 pasos de aceleración se registran 40 imágenes consecutivas, con tres pasos de 1/60 s por imagen. El auto recorre 30,31 m durante la toma y pasa junto al rebaje. Las coordenadas XY coinciden en los 40 pares. En la ventana de 640 × 360 el minimapa tapa parte de la vereda a la derecha. Revisar también el par fijo del GT a 1280 × 720. El recorrido comprueba la aproximación por la calzada. Queda pendiente con GE pasar una rueda por la rampa y validar a pie el contacto en la cavidad.

| Métrica del recorrido | 74e9a85 | 509ac36 |
| --- | ---: | ---: |
| Mediana en ms | 4.343,1 | 5.054,2 |
| p95 en ms | 5.486,8 | 7.677,9 |
| p95 de llamadas | 935 | 938 |
| p95 de triángulos activos | 2.975.644 | 2.988.182 |
| Máximo de geometría residente en bytes | 71.518.434 | 72.027.188 |

**Riesgo de rendimiento pendiente de revisión en M2**. El p95 subió 39,9 % en una pasada por versión en Chromium con WebGPU por software (SwiftShader, Linux, 4 CPU). Se tomó el valor 38 de 40 tiempos ordenados. La medición incluye la simulación y la espera de la cola GPU, y excluye la captura JPEG. El video reproduce tiempo simulado. Estos resultados no permiten afirmar que se sostengan 30 FPS en el hardware objetivo. Se solicita a GE y PE repetir en la Air M2 de 16 GB, con resolución de juego, antes de extender el piloto.

## Reproducción

Con dos copias del repositorio, compilar en ambas desde `web` con `npm ci && npm run build`. Desde la raíz de la propuesta, con Pillow, Playwright y Chromium disponibles, ejecutar lo siguiente para cada copia, cambiando WEB y OUT. El atlas ya está incluido. El primer comando permite regenerarlo con los originales de TA.

```sh
python -m art.technical.rivera.integration.walk_atlas
WEB=web
OUT=/tmp/propuesta
python -m art.technical.rivera.integration.walk_review "$WEB" "$OUT/fijas"
DRIVE=1 python -m art.technical.rivera.integration.walk_review "$WEB" "$OUT/gt"
(cd web && node tools/babylon/walk-kit.test.mjs)
```

La instrumentación de prueba permite fijar la cámara y avanzar la simulación en Play. El recurso se activa por defecto. El identificador `slab` del capturador marca el paño sano entre intervenciones y `crack` muestra la fisura.
