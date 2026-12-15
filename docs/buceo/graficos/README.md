# Iluminación, materiales, vegetación y vehículos

Las comparaciones usan el mapa integrado en `0497d78`, con 160 de 1363 mallas intervenidas. Se conserva el trazado y el inventario de edificios. Se puede seleccionar **Ultra** en el menú o abrir el juego con `?quality=ultra&hour=14`.

## Qué se puede observar

- **Solano López y Rivera.** El mapa de sombras del barrio cubre 340 m. Un segundo mapa de 2048 píxeles cubre 84 m alrededor del observador. Cada mapa se ajusta a su propia cuadrícula en el plano del sol. La transición gradual evita sumar dos veces la luz solar. La copa y su sombra comparten la misma deformación por viento.
- **Veredas y asfalto.** Las texturas PBR existentes se modulan con polvo junto al cordón, bordes desgastados y una máscara de pulido en las rodadas. La máscara se calcula al cargar la escena con las trayectorias y anchos exportados. Las manchas y las marcas de desgaste son aproximaciones visuales. No se relevó la posición de cada una.
- **Verdi y locales.** Se varía la rugosidad del ladrillo y del revoque y se oscurecen los zócalos de manera irregular. La sonda de reflejos de la calle ahora incluye la bóveda celeste. Se conservan las reflexiones planares de las vidrieras.
- **Autos.** El modelo cercano incorpora discos, tornillos, relieve de neumáticos y escobillas. La pintura, el metal y la goma responden de forma diferente a la luz. Los cinco tipos conservan su geometría de distancia. Siguen siendo modelos genéricos.
- **Atmósfera.** Se ajustaron la dispersión, la exposición y la respuesta de color. En Ultra se usa la capa de nubes del cielo de Three.js durante el día. En Alta también cambian el cielo y la bruma. Las mejoras de mallas cercanas y varios acabados se comparten entre perfiles.

## Comparaciones

Chromium con SwiftShader en 800 × 450, calidad Ultra, misma semilla y cámaras. Las tomas diurnas corresponden a las 14 h y la nocturna a las 21 h. Se mantienen los autos estacionados. El tráfico móvil y los peatones están desactivados. La proyección de Ultra ahora se mantiene centrada también durante el juego. Ver [estabilidad del dron](../estabilidad/).

| Vista | Antes | Después |
|---|---|---|
| Arbolado | ![Antes](arboles-base.jpg) | ![Después](arboles.jpg) |
| Cruce de Rivera | ![Antes](rivera-base.jpg) | ![Después](rivera.jpg) |
| Vidrieras | ![Antes](locales-base.jpg) | ![Después](locales.jpg) |
| Ruedas y carrocería | ![Antes](autos-base.jpg) | ![Después](autos.jpg) |
| Asfalto | ![Antes](calzada-base.jpg) | ![Después](calzada.jpg) |
| Vereda y cordón | ![Antes](baldosas-base.jpg) | ![Después](baldosas.jpg) |
| Ladrillo en Verdi | ![Antes](verdi-base.jpg) | ![Después](verdi.jpg) |
| Rambla | ![Antes](rambla-base.jpg) | ![Después](rambla.jpg) |
| Locales de noche | ![Antes](noche-base.jpg) | ![Después](noche.jpg) |

## Pruebas y coste de renderizado

Las nueve parejas se capturaron antes de eliminar el segundo renderizado de sombras durante la pasada de normales de GTAO. Después de esa optimización se repitieron las dos vistas siguientes. Los contadores corresponden a la escena completa en el modo de pruebas de Ultra con cámara fija. Incluyen pasadas auxiliares.

| Vista | Llamadas en main | Con las dos escalas de sombra | Con la optimización | Triángulos en main | Triángulos finales |
|---|---:|---:|---:|---:|---:|
| Arbolado | 526 | 675 | 526 | 6 260 417 | 6 359 470 |
| Autos | 553 | 712 | 549 | 5 976 899 | 6 117 748 |

La segunda escala aumenta la resolución de las sombras cercanas. Eliminar el redibujado de sombras al obtener las normales compensa buena parte del trabajo geométrico extra. El coste de los cálculos por píxel, de la memoria y de la historia temporal queda fuera de esos contadores. Sigue pendiente medir los tiempos de cuadro en una GPU de escritorio.

## Cómo aislar los cambios

Se pueden combinar estos parámetros con `?quality=ultra`. Por ejemplo, `?quality=ultra&hour=14&taa=0&ssr=0`.

| Parámetro | Qué desactiva |
|---|---|
| `cascades=0` | Mapa solar cercano |
| `ssgi=0` | Rebote difuso experimental y oclusión de contacto solar en pantalla |
| `ssr=0` | Rayos de reflexión cortos a ángulos rasantes |
| `taa=0` | Acumulación temporal. Se mantiene SMAA |

El rebote y los reflejos usan la profundidad y las normales de GTAO. Se limitan a geometría visible y pueden perder información en bordes, transparencias o detrás de objetos. Las copas de hojas recortadas se excluyen de esas normales. Los reflejos conservan las sondas locales al perder el rayo. El suavizado temporal reproyecta la profundidad de cámara y limita el historial al vecindario de color del cuadro actual. Al carecer de vectores de movimiento por objeto, puede dejar rastros en vehículos rápidos.

Desde `web/`, con las dependencias de compilación y Playwright instaladas, ejecutar

```sh
npm run build
node tools/check-light.mjs
node tools/check-pavement.mjs
node tools/check-vehicles.mjs
python tools/visual.py /tmp/ultra --public public --quality ultra
python tools/visual.py /tmp/movimiento --public public --quality ultra --temporal
```

La segunda ejecución prueba con el historial activo, desplaza la cámara 10 cm y luego salta a Verdi. Los dos recorridos también se ejecutan en GitHub Actions. La prueba detecta fallos de carga, errores de consola y cuadros vacíos. La inspección visual sigue siendo necesaria para detectar rastros o parpadeos.
