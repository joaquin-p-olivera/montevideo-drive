# F0-128 · Veredas completas en Play

Piloto de [#558](https://github.com/joaquin-p-olivera/montevideo-drive/issues/558) corregido tras la [revisión de DA](https://github.com/joaquin-p-olivera/montevideo-drive/pull/561#pullrequestreview-6549139711). Las roturas son **pruebas sintéticas**. Las cotas proceden de la malla del juego. Ningún daño se atribuye a un padrón real.

## Segunda revisión de DA · Mortero de Donizetti

[Pedido de DA](https://github.com/joaquin-p-olivera/montevideo-drive/pull/561#pullrequestreview-6554173671) · Comparación de c686717 con e3f8771. Se mantuvieron la trama común, el hueco de Rivera y los anclajes. La máscara del mortero ahora sustituye el color, la normal, la oclusión y la rugosidad de la baldosa. El relleno conserva la textura mineral del kit y cambia de tono y brillo con el clima. Se reutiliza la lectura de la máscara sin sumar mapas ni pasadas.

![Mortero antes y después bajo lluvia](mortar-wet-don.jpg)

| A 3 m | Seco | Mojado | Vuelta a seco | Nueva versión |
| --- | --- | --- | --- | --- |
| Frontal | [A/B](mortar-dry-don.jpg) | [A/B](mortar-wet-don.jpg) | [A/B](mortar-return-don.jpg) | [Seco y lluvia](rain-don.jpg) |
| 45° | [A/B](mortar-dry-don45.jpg) | [A/B](mortar-wet-don45.jpg) | [A/B](mortar-return-don45.jpg) | [Seco y lluvia](rain-don45.jpg) |

[Mediciones](mortar.csv) en Play WebGPU, 1280 × 720, exposición fija al mediodía. Mediana Y′ de los JPEG originales, 0,2126 R + 0,7152 G + 0,0722 B. Ventanas de 72 × 30 px en x=540 y x=735, y=330 sin encabezado o 390 con él, desde la esquina de cada panel.

| Superficie | Seco | Mojado | Vuelta a seco |
| --- | ---: | ---: | ---: |
| Mortero anterior | 181,42 | 179,35 | 181,42 |
| Mortero corregido | 167,42 | 109,67 | 167,42 |
| Baldosa en las dos versiones | 137,36 | 98,82 | 137,36 |

La toma frontal vuelve a los mismos píxeles al secarse. A 45° hay pequeñas variaciones entre cuadros. Las llamadas de dibujo y los triángulos activos coincidieron entre versiones para cada estado frontal. La prueba no vuelve a medir p95 ni reemplaza la validación en M2.

[Control de cuadra oblicua](oblique.jpg) · Punto del cordón en XY (53,468, 253,841), rumbo −0,510 rad, unos 61° respecto de Rivera. La trama se corta en diagonal al llegar al cordón. No vi baldosas sobre la calzada en las dos vistas. Se mantiene la franja de otra superficie hacia los edificios.

Para repetir el ciclo usar `MORTAR=1 python -m art.technical.rivera.integration.walk_review "$WEB" "$OUT/mortero"` con la herramienta nueva y cada compilación. Los pares de esta sección actualizan las vistas cercanas de Donizetti de la primera entrega. El ajuste P2 de los fragmentos de Rivera queda para otra pasada.

## Primera revisión · Continuidad

![Anterior y corregida en Rivera](fix-angle.jpg)

## Qué cambió

La partida normal detallada de WebGPU usa el embaldosado de TA en **toda la superficie común de vereda**, incluso donde no hay ninguna intervención. Se mantienen los pavimentos especiales de comercios, parques con material propio, rambla, cordones y rebajes. La trama comparte orientación, escala y fase en ambas aceras. La prueba se centra en Rivera y Donizetti. El material común se comparte con el resto de Buceo y no se inspeccionó cada cuadra.

El recorte de 3,60 × 1,80 m solo sirve para adaptar la geometría de desgaste. El remate, los fragmentos y la vereda municipal tienen el mismo material y las mismas coordenadas métricas. Se eliminó el material independiente y la segunda lectura rotada de las juntas. Se mantiene la orientación de Rivera como eje de la cuadrícula de 30 cm, con Donizetti en el eje perpendicular. El centro de la reparación se ajustó 15 mm para coincidir con las juntas.

| Prueba | Resultado para revisar |
| --- | --- |
| PR anterior 63f5f98 → corrección 6ffdb58 | [Rotura](fix-angle.jpg) · [Fisura](fix-crack.jpg) · [Mortero](fix-don.jpg) |
| Misma geometría de corte con interior plano → rotura | [3 m frontal](plain-front.jpg) · [3 m a 45°](plain-angle.jpg) · [15 m](plain-street.jpg) |
| Inicio sin parámetros, según [#560](https://github.com/joaquin-p-olivera/montevideo-drive/pull/560) | [GT con HUD y diagnóstico sin interfaz](hud.jpg) |
| GT en movimiento | [Video comparado y repetición al 25 %](gt.mp4) · [Datos por cuadro](gt.csv) |

En el control sano se sustituyó en el navegador únicamente el GLB de rotura por una grilla plana de ocho por cuatro celdas. Se conservaron los cortes, la pendiente y el material. En las dos zonas de la toma frontal que señaló DA, la mediana de luminancia de los originales JPEG pasa de 175 y 134 a 154 y 147. El control sano da 154 y 147. Se midieron 38 × 20 y 38 × 19 píxeles en (650, 395) y (650, 430) sin el encabezado. El objetivo es que la junta siga de largo aun cuando el tono varíe con la sombra.

![Control sano y daño real en la malla de prueba](plain-front.jpg)

## Ubicaciones y materiales

| Lugar | Estación, lateral en metros | Recurso | Qué mirar |
| --- | --- | --- | --- |
| Rivera frente a TaTa y Grido | −14,50 · 6,54 | wear/slab L1 | Fisura y tramo sano hasta la siguiente intervención |
| Rivera | −4,30 · 6,54 | wear/broken L0 | Dos faltantes, cantos, fragmentos y lecho a 49 mm |
| Rivera | XY −108,63 · 187,68 | Control intacto | Apoyo de la columna y paso hacia el rebaje |
| Donizetti entre Rivera y Verdi | 46,303 · 3,975 | wear/patch L1 | Mortero sobre otra pendiente |

Estación y lateral siguen los marcos de [dry-ground.js](../../../../../../web/src/rivera-lab/dry-ground.js). [walk-kit.js](../../../../../../web/src/rivera-lab/walk-kit.js) retira las caras bajo cada pieza y conserva los remanentes exteriores. Interpola la altura de cada cara bajo el relieve y baja la base visual con `bedPaving`. Se conserva el cordón continuo de #549. Si falla una descarga se conserva la vereda previa. Si el área cubierta cambia se omite el corte correspondiente.

- La base utiliza las cuatro caras sanas de sidewalks y una repetición de 18 × 18 baldosas en 5,40 m. Las juntas, el desgaste y la rugosidad se calculan sobre esa superficie. El remate usa sidewalks/plain L1, sin duplicar su cordón.
- Para la fisura y el mortero se conservan las máscaras del kit wear, sin su fondo de baldosas. La geometría de la cavidad conserva detalle fijo, con subdivisión irregular de los cantos y un sombreado separado para el lecho. El tamaño de la rotura se mantuvo con independencia del HUD.
- La prueba geométrica recorre 648 puntos por paño. Verifica la continuidad del perímetro a menos de 0,1 mm, el fondo, la cobertura, la ausencia de una segunda vereda y el apoyo del poste. También se comprueba la fase de la grilla en 1.125 puntos interiores y exteriores, la falta de cobertura y el fallo HTTP.

## Comparaciones en Play

En las vistas de referencia, `main` 74e9a85 queda a la izquierda y 6ffdb58 a la derecha. Las tomas peatonales son cámaras libres a 1280 × 720. Se fijaron exposición y hora a las 12:00, salvo la toma nocturna a las 22:00. Las comparaciones de lluvia usan la versión corregida en ambos paneles.

| Toma | Base y corrección | Corrección en seco y mojado |
| --- | --- | --- |
| Rivera | [Frontal](front.jpg) · [45°](angle.jpg) · [15 m](street.jpg) | [Frontal](rain-front.jpg) · [45°](rain-angle.jpg) · [15 m](rain-street.jpg) |
| Detalle | [Cantos y fondo](close.jpg) · [Fisura](crack.jpg) · [Tramo sano](slab.jpg) · [Poste](control.jpg) | [Fisura](rain-crack.jpg) |
| Donizetti | [Frontal](don.jpg) · [45°](don45.jpg) · [15 m](don15.jpg) | [Frontal](rain-don.jpg) · [45°](rain-don45.jpg) · [15 m](rain-don15.jpg) |
| GT en Rivera | [Aproximación a unos 40 m](gt40.jpg) · [Seco](dry.jpg) · [Noche](night.jpg) | [Lluvia](wet.jpg) · [Vuelta a seco](return.jpg) |

![Vista del GT](dry.jpg)

## Costo

| Descarga | Bytes |
| --- | ---: |
| plain L1 | 3.873 |
| broken L0 | 10.139 |
| slab L1 | 1.844 |
| patch L1 | 1.959 |
| Atlas WebP de 1024 × 512 | 181.794 |
| Total bruto del kit | **199.609** |

Archivos sin cabeceras. El paquete `babylon/game.js` aumenta 6.415 bytes, o 1.523 bytes comparando con gzip nivel 6. Las caras sanas reutilizan los mapas del suelo de 2048 × 2048. La máscara de desgaste adicional de 512 × 256 RGBA8 ocupa unos 0,67 MiB con mipmaps, sin copias CPU ni alineación del controlador. El atlas fuente se decodifica en CPU. La malla de prueba sustituye 38 triángulos por 4.567 de los módulos adaptados y 150 de remates, un incremento neto de **4.679 triángulos**. La geometría fuente del distrito aumenta 818.570 bytes.

[Contadores por vista](views.csv) · 0 corresponde a la base y 1 a la propuesta. La toma nocturna base se capturó en una sesión independiente y la de propuesta después del ciclo de lluvia, por lo que las cachés de texturas y residencia de sectores no son directamente comparables en esa toma.

| Estado del GT | Llamadas antes → después | Triángulos activos antes → después | Texturas antes → después |
| --- | ---: | ---: | ---: |
| Seco | 916 → 916 | 2.673.447 → 2.686.736 | 216 → 217 |
| Mojado | 1.139 → 1.139 | 3.515.685 → 3.533.279 | 222 → 223 |
| Seco recuperado | 916 → 916 | 2.673.447 → 2.686.736 | 222 → 223 |

## Recorrido

El GT arranca en la estación −26 m con lateral 1,45 m. Tras 129 pasos de aceleración se registran 40 imágenes consecutivas con tres pasos de 1/60 s por imagen. El auto recorre 30,31 m durante la toma y pasa junto al rebaje. El video reproduce tiempo simulado. La ventana de 640 × 360 deja parte de la vereda bajo el minimapa. La captura de arranque a 1280 × 720 muestra la rotura a la izquierda del mapa.

La referencia de 74e9a85 es la misma de la entrega previa. Se repitió el recorrido en 6ffdb58. Una pasada por versión en Chromium con SwiftShader sobre Linux con 4 CPU, en momentos distintos. El p95 corresponde al valor 38 de 40 tiempos ordenados. La medición incluye la simulación y la espera de la cola GPU, y excluye la captura JPEG.

| Métrica | 74e9a85 | 6ffdb58 |
| --- | ---: | ---: |
| Mediana en ms | 4.343,1 | 4.407,7 |
| p95 en ms | 5.486,8 | 5.243,5 |
| p95 de llamadas | 935 | 935 |
| p95 de triángulos activos | 2.975.644 | 2.988.933 |
| Máximo de geometría residente en bytes | 71.518.434 | 72.322.738 |

Las coordenadas XY coinciden en los 40 pares. El p95 de 7.677,9 ms medido en 63f5f98 no se repitió en esta pasada. A corta distancia se siguen distinguiendo dos fragmentos angulosos. DA debe revisar los cantos en la captura de detalle.

**Pendiente en GPU física.** Estos tiempos por software no permiten atribuir la diferencia al piloto ni verificar el objetivo de 30 FPS. Se solicita a GE y PE repetir en la Air M2 de 16 GB y revisar el contacto de peatón y rueda en el rebaje. La trayectoria pasa por la calzada. La superficie física sigue continua incluso sobre el hueco visual. Quedan pendientes la aprobación de DA y la confirmación de cotas de DE.

## Reproducción

Compilar ambas copias del repositorio desde `web` con `npm ci && npm run build`. Desde la raíz de la propuesta, con Pillow, Playwright y Chromium disponibles, cambiar WEB y OUT para cada copia. El atlas ya está incluido. El primer comando permite regenerarlo con los originales de TA.

```sh
python -m art.technical.rivera.integration.walk_atlas
WEB=web
OUT=/tmp/propuesta
python -m art.technical.rivera.integration.walk_review "$WEB" "$OUT/fijas"
DRIVE=1 python -m art.technical.rivera.integration.walk_review "$WEB" "$OUT/gt"
START=1 python -m art.technical.rivera.integration.walk_review "$WEB" "$OUT/inicio"
HEALTHY=1 python -m art.technical.rivera.integration.walk_review "$WEB" "$OUT/sano"
(cd web && node tools/babylon/walk-kit.test.mjs)
```

El control sano usa el kit de la propuesta. Para repetir solamente la noche se puede usar `NIGHT_ONLY=1`. Las vistas fijas y el recorrido usan la instrumentación de Play para repetir las condiciones. El arranque usa `play.html` sin parámetros y perfil nuevo. Con dos sesiones de SwiftShader en paralelo, el primer intento a 1280 × 720 activó el respaldo WebGL 2. La toma publicada se hizo en una sesión aislada, iniciando la carga en 480 × 270, verificando WebGPU y ajustando a 1280 × 720 antes de pulsar Jugar. El segundo panel oculta la interfaz sin mover la cámara.
