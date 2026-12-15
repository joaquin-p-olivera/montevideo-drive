# Rivera y Solano López en Ultra

Elegí **Ultra** y usá el selector de clima. También se puede iniciar con `?quality=ultra&hour=13&weather=wet`. Los valores disponibles son `clear`, `cloudy` y `wet`. El último recrea el suelo después de una lluvia. El desenfoque por movimiento de cámara es opcional con `&blur=0.4`, admite de 0 a 1 y requiere el antialiasing temporal. No tiene en cuenta el movimiento independiente de otros vehículos.

## Comparaciones

Chromium 156 con SwiftShader, 800 × 450, semilla 42, sin tráfico ni peatones dinámicos, con cámara fija a 1,55 m. La referencia de la izquierda es el commit 77d4f13. Los tres primeros pares muestran la misma hora en ambos lados. Los climas nuevos se muestran por separado porque no tenían equivalente en esa versión.

| Hora | Antes | Ahora |
|---|---|---|
| 13:00 | ![Sol anterior](antes-clear.jpg) | ![Sol actual](clear.jpg) |
| 19:30 | ![Tarde anterior](antes-sunset.jpg) | ![Tarde actual](sunset.jpg) |
| 21:00 | ![Noche anterior](antes-night.jpg) | ![Noche actual](night.jpg) |

| Nublado a las 13:00 | Tras la lluvia a las 13:00 |
|---|---|
| ![Nublado](cloudy.jpg) | ![Mojado](wet.jpg) |

En la primera prueba el reflejo ocultaba parte de la demarcación. La revisión reduce la superficie cubierta de agua, limita la radiancia del cielo y atenúa la reflexión sobre la pintura.

![Primera prueba de lluvia](iteracion.jpg)

## Alcance y coste

- Los escaneos CC0 de 1K se combinan con dos mapas sintéticos KTX2 de altura y retención de agua. Suman 3,59 MB de descarga en Ultra y se generan con `pipeline/surface_detail.py`. Si falla la decodificación se conserva el material base. Los charcos son ilustrativos.
- Una cámara de 768 × 432 refleja el entorno sobre un plano ajustado a la pendiente cercana. Agrega una pasada en mojado y se apaga a 15 m de altura. Puede haber desajustes en cambios de rasante. Se suavizan los bordes y las zonas alejadas del plano.
- La exposición se adapta al sol estimado con la grilla de alturas. El rebote en pantalla, la oclusión a dos escalas y el refinamiento del cruce de profundidad en SSR dependen de lo visible. Se conservan las sondas locales para el entorno fuera de pantalla. La bruma sigue siendo analítica y la gradación usa una LUT 3D de 17³. No se horneó iluminación fija para conservar el ciclo horario.
- Se pulieron los modelos propios de autos, árboles y bancos. Queda pendiente evaluar reemplazos fotográficos con licencia y escala documentadas. No cambia la cobertura geográfica.

## Laboratorio WebGPU

Desde `web`, ejecutar `npm ci`, `npm run build`, `python tools/lab.py /tmp/lab` y `python tools/visual.py /tmp/ultra --public public --quality ultra` con Playwright y Pillow. El flujo Buceo visual conserva los PNG y las métricas de CI.

La prueba reducida usa las mismas calles, muros, techos, árboles y vehículos estacionados en ambos motores. Se seleccionaron 21 árboles y 23 posiciones de estacionamiento en 70 m. Hay 424 864 triángulos en las geometrías de la prueba. Se omiten las fachadas programables, el viento, las matrículas, el contacto de neumáticos y el posprocesamiento del juego.

![Escena reducida WebGPU](lab.jpg)

En SwiftShader la diferencia absoluta media por canal sobre 255 fue 0,022 con materiales estándar. Con el tinte GLSL aplicado mediante onBeforeCompile fue 4,186 porque WebGPU omitió ese código. Al expresar ese tinte en TSL bajó a 0,023. La prueba evalúa compatibilidad visual de ese ajuste. El juego sigue en WebGL. Falta medir tiempos de cuadro y memoria en una GPU física.
