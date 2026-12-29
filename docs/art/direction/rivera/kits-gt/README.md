# Rivera y Solano López desde el GT · Objetivo de integración

[![Izquierda, captura real de Play con HUD. Derecha, concepto artístico generado con IA sin HUD.](comparacion.jpg)](comparacion.jpg)

[Ampliar comparación](comparacion.jpg) · [Captura real original](play.jpg) · [Concepto IA original](concepto.png) · [Inventario DA](https://docs.google.com/spreadsheets/d/1vRM_MLtLzJcqcnvRJ8VpayjWLEc8em2DQxVY9KmJgGc/edit#gid=291227) · [Piloto de TA #558](https://github.com/joaquin-p-olivera/montevideo-drive/issues/558)

La lectura de la esquina empieza en el cordón, sigue por la vidriera de TaTa y termina en los balcones de la avenida. El objetivo es que se reconozcan esas tres distancias al conducir. El desgaste se concentra donde hubo intervenciones. Entre ellas dejamos paños sanos.

| Dónde mirar | Propuesta | Cómo comprobarla en Play |
|---|---|---|
| Vereda derecha | [sidewalks](../../../technical/rivera/sidewalks/) y [wear](../../../technical/rivera/wear/). Un único paño roto, juntas y una reparación en el apoyo del poste. | TA y GE · La abertura conserva profundidad al acercarse, sin piso superpuesto ni salto de la rueda. Repetir con el HUD activo, que cubre parte del primer plano. |
| TaTa y café de enfrente | Vidrieras con fondo, umbral en sombra, toldo y mobiliario agrupado junto al local. | TA · A 15 m se ubica la entrada. A pie y a 45° se distinguen puerta, vidrio y mercadería. Mantener libre la circulación. |
| Lado izquierdo y bajada | Balcones, ventanas, equipos de fachada, refugio, copas y manchas de sombra interrumpen la repetición. | TA, DE y PE · Verificar anclajes y sombras. A 40 m deben seguir leyéndose la señal, la parada y el carril sin vibración de rejas o cables. |

## Alcance de la comparación

La izquierda conserva el JPEG original de F0-127 en [74e9a85](https://github.com/joaquin-p-olivera/montevideo-drive/commit/74e9a851751522bfeeb13afbf3a0268ba428ac20). Play normal sin parámetros, partida nueva, cámara de seguimiento del GT detenido a las 12:00, despejado, Chromium WebGPU sobre SwiftShader, 1280 × 720. La lámina escala las imágenes para mostrarlas juntas.

La derecha es una ilustración IA de 1672 × 941 basada en esa captura. Reúne variantes compatibles de la biblioteca en una sola vista. La IA interpreta iluminación, sombras, vegetación, carteles, vehículo y fondo, y completa las zonas ocultas por la interfaz. La ubicación de las roturas es ilustrativa. Para posiciones y medidas mandan los datos de DE. La validación de #558 requiere un nuevo par de capturas reales a igual cámara, clima y luz.
