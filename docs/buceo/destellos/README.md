# Solano López al atardecer y de noche

Capturas del simulador en Chromium con SwiftShader, Ultra, 864 × 422 y sin tránsito ni peatones. La referencia es `9051b77`. Cada par usa la misma cámara y la misma hora.

## Baranda al sur de Verdi, 19:00, tras la lluvia

![Detalle ampliado de la misma baranda, antes a la izquierda y después a la derecha](baranda.png)

| Antes | Después |
| --- | --- |
| ![Destellos en la planta alta](antes-puntos.jpg) | ![Metal filtrado y vereda mojada](ahora-puntos.jpg) |

Los biseles de los perfiles metálicos desviaban la luz incluso cuando su ancho proyectado era menor que un píxel. El material ahora atenúa ese relieve y aumenta progresivamente la rugosidad a medida que se pierde resolución. Se conservan el cielo y los reflejos del piso. En el recorte superior de 155 × 63, los píxeles con gris mayor que 140 bajaron de 77 a 0.

En planta baja, la cara superior del marco de aluminio se ve casi de canto. Ahora su reflejo se pondera según la fracción de píxel que cubre. En un segundo recorte de 161 × 45 los píxeles por encima de 140 pasaron de 20 a 2.

![Planta baja ampliada, antes a la izquierda y después a la derecha](marco.png)

## Rivera y Solano López, 23:45, despejado

| Antes | Después |
| --- | --- |
| ![Cruce de Rivera](antes-cruce.jpg) | ![Cruce con luz difusa](ahora-cruce.jpg) |
| ![Solano desde el norte](antes-norte.jpg) | ![Solano y la vereda de Diamantis](ahora-norte.jpg) |

Las luminarias existentes conservan el foco directo de 17 m. Al preparar el mapa de luz se agrega una contribución tenue hasta 38 m, limitada en las zonas de superposición. Es una aproximación al rebote de luz. Los máximos debajo de los focos, las vidrieras y la exposición global mantienen su configuración.

En la vista desde el norte, la medianera de la derecha también tenía puntos luminosos. Un error de precisión al leer el código de fachada activaba el material de comercio en píxeles aislados. Se recupera el valor entero antes de separar el tipo de frente del permiso comercial.

| Muestra sobre los PNG originales | Antes | Después |
| --- | ---: | ---: |
| Gris medio de la calzada en el cruce | 14,1 | 32,6 |
| Gris medio del sector bajo la galería de Diamantis | 4,2 | 10,4 |
| Píxeles de la medianera por encima de 120 | 47 | 0 |

El gris se mide de 0 a 255 sobre la imagen final con Pillow. Sirve para comparar las mismas zonas en estas vistas, sin medir lux ni rendimiento en hardware real. Las imágenes completas de esta página se comprimieron para la revisión.

## Reproducir

Desde `web/`, con npm, Pillow, Playwright y Chromium instalados, ejecutar `npm run build`, `node tools/check-street-light.mjs` y `python tools/steady.py ../drone`. El último genera las vistas al atardecer con ambos climas, las nocturnas y `metrics.json`. También se publican como artefacto `buceo-drone` del workflow visual.
