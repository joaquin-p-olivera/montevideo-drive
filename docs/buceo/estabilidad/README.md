# Estabilidad de Ultra en modo dron

En PC, seleccionar Ultra y activar `?quality=ultra&stats=1` para ver los FPS, el intervalo medio entre cuadros, el percentil 95 y el tamaño interno del renderizado. Un p95 de 40 ms indica que el 95 % de los intervalos de la muestra duró como máximo 40 ms. El HUD resume ventanas de aproximadamente medio segundo. Se puede consultar la última muestra con `app.timings()` desde la consola.

Para comparar el vuelo de la Rambla a Rivera por Solano López, fijar la misma hora en ambas ejecuciones. Probar `&weather=wet&hour=18.4` y luego `&weather=clear&hour=12.75`. Mantener el tamaño de ventana, esperar a que se estabilice la resolución y detenerse unos segundos mirando hacia Farmashop. También se puede repetir con `&taa=0` para observar las barandas en movimiento.

## Qué cambia

- La proyección queda centrada. SMAA sigue activo. El filtro temporal usa la profundidad y la cámara anterior durante el movimiento. En reposo se suspenden el filtrado y la copia del historial. Se descarta el historial al detenerse, cambiar de iluminación o resolución y después de un salto.
- El contador y la resolución adaptativa usan los intervalos reales de la animación. El límite de 50 ms protege la simulación. Se reinicia el muestreo al volver de una pestaña oculta.
- En pantallas densas, Ultra inicia con un presupuesto aproximado de 2,07 millones de píxeles. Puede recuperar hasta el doble de resolución por eje si se sostiene por encima de 53 FPS. Por debajo de 30 FPS puede bajar hasta 0,55 veces las dimensiones CSS de la ventana. En ese extremo se pierde nitidez.
- Las sombras cercanas se actualizan por cuadro. El mapa de sombras lejanas de 4096 × 4096 se puede reutilizar hasta 80 ms de simulación si su centro se mueve menos de cuatro metros. Al mover o girar la cámara se actualizan los reflejos de vidrieras y pavimento. En reposo la calle mojada se sigue actualizando por el tráfico. El reflejo de las vidrieras toma la arquitectura estática y el cielo y se refresca al menos dos veces por segundo de simulación.
- Las instancias estáticas visibles se conservan mientras la vista no cambie. Al moverse solo se transfiere la parte visible de cada búfer. El tráfico y los peatones se actualizan por separado.

## Prueba con cámara fija

Se comparó `559a572` con la rama optimizada en Chromium con SwiftShader, a 640 × 360 y las 12:45. Las dos versiones usaron la misma semilla, Ultra, filtrado temporal activo, resolución fija, sin peatones ni tráfico móvil. Para ejecutar la medición en la versión anterior se usó el mismo script de la rama nueva.

Se tomaron cinco cuadros consecutivos por clima con pasos de 16 ms. Para las cuatro transiciones se midió qué porcentaje del recorte de fachadas y postes (20, 85, 340, 240) varió en más de 10 niveles de gris sobre 255. La vegetación puede moverse. La prueba automática admite hasta el 2,5 % de cambio por transición.

| Clima | Cambio máximo antes | Ahora | Llamadas por cuadro antes → ahora | Triángulos por cuadro antes → ahora |
|---|---:|---:|---:|---:|
| Despejado | 27,659 % | 0,002 % | 631 → 533,6 | 6.704.714 → 5.611.040 |
| Tras la lluvia | 28,560 % | 0,006 % | 767 → 592,2 | 7.590.968 → 6.049.239 |

Las dos últimas columnas son medias de los cinco cuadros en reposo, con todas las pasadas incluidas. Al girar bajo la lluvia se mantuvieron las 783 llamadas y los 7.833.962 triángulos porque se actualizaron los reflejos y las sombras. La cadencia de actualización depende de cuánto se mueve el dron y del tiempo entre cuadros. Estos recuentos no predicen una ganancia de FPS en una Mac. Para medir fluidez hay que usar el juego en la GPU del equipo.

| Despejado | Tras la lluvia |
|---|---|
| ![Rivera y Solano López en seco](despejado.png) | ![Reflejos sobre el asfalto](lluvia.png) |

El trabajo de GitHub Actions `drone` conserva las secuencias y `metrics.json` en el artefacto `buceo-drone`. Para reproducirlo desde `web` con Playwright, Chromium y Pillow instalados, ejecutar

```sh
npm ci
npm run build
node tools/check-frame-budget.mjs
node tools/check-light.mjs
python tools/steady.py /tmp/drone
```
