# Playa Buceo, Rambla y frentes residenciales

En [F0-08](https://github.com/joaquin-p-olivera/montevideo-drive/issues/99) se veía el dibujo de las baldosas debajo del pasto. La comparación usa Chromium y la misma cámara en ambos lados. La base del circuito es `1a07b98`. La versión revisada incluye el ajuste del pretil de `0ae7de0`. El audio de #107 se desactiva en modo de prueba.

## Costa a las 12, despejado, Ultra

Había dos causas. El color seco de la ortofoto activaba el material de pavimento y la máscara de vereda de 2 m sobrepasaba el muro. Se trazaron zonas verdes y una transición hacia la arena en coordenadas locales de Buceo. La cubierta del terreno llega hasta el borde municipal del paseo. La malla de baldosas, el muro, la escalera y la calzada conservan sus alturas y materiales propios.

| Antes | Con los cambios |
|---|---|
| ![Franja entre el muro y la arena, antes](antes-duna.jpg) | ![Franja entre el muro y la arena, ahora](ahora-duna.jpg) |
| ![Talud mirando al mar, antes](antes-ladera.jpg) | ![Talud mirando al mar, ahora](ahora-ladera.jpg) |
| ![Límite del paseo junto al pretil, antes](antes-borde.jpg) | ![Límite del paseo junto al pretil, ahora](ahora-borde.jpg) |
| ![Pradera, antes](antes-parque.jpg) | ![Pradera, ahora](ahora-parque.jpg) |
| ![Senderos, antes](antes-plaza.jpg) | ![Senderos, ahora](ahora-plaza.jpg) |
| ![Acceso a la playa, antes](antes-escalera.jpg) | ![Acceso a la playa, ahora](ahora-escalera.jpg) |
| ![Vista aérea de la playa, antes](antes-playa.jpg) | ![Vista aérea de la playa, ahora](ahora-playa.jpg) |
| ![Rambla en furgoneta, antes](antes-auto.jpg) | ![Rambla en furgoneta, ahora](ahora-auto.jpg) |

## Frentes de viviendas

Se agregaron 47 frentes a los 32 del [PR 97](../fachadas-pbr/). Los 160 edificios con trabajo manual conservan sus modelos. El [mapa de cobertura](https://joaquin-p-olivera.github.io/montevideo-drive/cobertura/) distingue las intervenciones manuales, los frentes inferidos y las muestras de color. En este corte hay 239 de 1.363 mallas con alguna de estas dos intervenciones geométricas (17,5 %). La cifra expresa trabajo parcial y excluye las muestras que solo aportan color.

Cada frente nuevo requiere un acceso municipal único, un mismo techo LiDAR en tres puntos del lado interior y una línea despejada hacia la calle. Se excluyeron comercios, garajes superpuestos, toldos y equipos de aire acondicionado en el plano. Se conserva la abertura del acceso y se infieren las ventanas y terminaciones. **Las medidas de los vanos, las rejas y los acabados son estimaciones.** No se añadieron balcones a partir del acceso ni se sumaron validaciones fotográficas por IA.

Tras integrar #100 y #107, regenerar el archivo produjo exactamente los mismos bytes. El verificador comprobó que los 79 recortes quedan cubiertos en ambos niveles de detalle. La mayor diferencia entre las posiciones de las 380 aberturas de ambos niveles fue 0,042 mm. El desvío máximo de los 57 accesos frente a sus puntos exportados fue 4,95 cm. Es una medida interna del ajuste al modelo.

| Antes | Con los cambios |
|---|---|
| ![Frente 183, antes](antes-183.jpg) | ![Frente 183, ahora](ahora-183.jpg) |
| ![Frente 764, antes](antes-764.jpg) | ![Frente 764, ahora](ahora-764.jpg) |
| ![Frente 479, antes](antes-479.jpg) | ![Frente 479, ahora](ahora-479.jpg) |
| ![Frente 685, antes](antes-685.jpg) | ![Frente 685, ahora](ahora-685.jpg) |
| ![Frente 1073, antes](antes-1073.jpg) | ![Frente 1073, ahora](ahora-1073.jpg) |
| ![Frente 1307, antes](antes-1307.jpg) | ![Frente 1307, ahora](ahora-1307.jpg) |

Las cámaras de detalle coinciden en posición y orientación. El orden de visita varió entre sesiones y puede cambiar elementos animados o reflejos. Se excluyeron estas imágenes del cálculo de coste.

## Calle, sombra y clima

El rebote de luz en Ultra toma una segunda muestra de la iluminación de calle frente al muro. El relieve de los frentes usa oclusión precalculada, desgaste al pie de los muros y bajo las cornisas. Los laterales y los frentes de ladrillo usan la misma textura a la misma escala. La humedad y los depósitos siguen el contacto de los cordones. Las ramas y copas comparten cinco direcciones principales y se conserva el inventario de árboles.

| Antes | Con los cambios |
|---|---|
| ![Fachada con rejas, antes](antes-hierro.jpg) | ![Fachada con rejas, ahora](ahora-hierro.jpg) |
| ![Arbolado de Solano, antes](antes-arbol.jpg) | ![Arbolado de Solano, ahora](ahora-arbol.jpg) |
| ![Pavimento y sombra en Rivera, antes](antes-asfalto.jpg) | ![Pavimento y sombra en Rivera, ahora](ahora-asfalto.jpg) |
| ![Tras la lluvia a las 19, antes](antes-lluvia.jpg) | ![Tras la lluvia a las 19, ahora](ahora-lluvia.jpg) |
| ![Noche tras la lluvia, antes](antes-noche.jpg) | ![Noche tras la lluvia, ahora](ahora-noche.jpg) |

**Control de noche despejada en Ultra**

![Rivera de noche](ultra-noche_seca.jpg)

**Controles de Alta**

| Duna | Talud |
|---|---|
| ![Duna](alta-duna.jpg) | ![Talud](alta-ladera.jpg) |
| ![Frente 183](alta-183.jpg) | ![Noche](alta-noche_seca.jpg) |

## Coste en el navegador

Se compararon las sumas de los contadores de renderizado con posiciones idénticas y en el mismo orden. Las vistas incluyen pasadas de sombras y reflejos. El segundo grupo usa la [medición publicada de 12 cámaras](../fachadas-pbr/mediciones.json) como referencia. Los [datos por cámara](mediciones.json) incluyen los comandos para repetir cada vista.

| Recorrido | Métrica | Antes | Ahora | Cambio |
|---|---|---:|---:|---:|
| 18 vistas de Buceo | Llamadas de dibujo | 10.780 | 10.497 | -2,63 % |
| 18 vistas de Buceo | Triángulos | 109.109.912 | 109.950.600 | +0,77 % |
| 12 vistas del PR 97 | Llamadas de dibujo | 7.379 | 7.111 | -3,63 % |
| 12 vistas del PR 97 | Triángulos | 73.654.874 | 74.068.252 | +0,56 % |

Se combinaron seis materiales mediante capas de textura en una malla con índices por nivel de detalle. Se conservan normales, rugosidad, metal, oclusión, reflejos del vidrio y luz nocturna. Los grupos de instancias estáticas reutilizan posiciones del búfer cuando el cambio de cámara conserva los mismos elementos visibles. El paquete comprimido aumenta de 1.528.638 a 2.028.710 bytes. Los dos niveles contienen 63.454 y 2.876 triángulos, de los que se muestra un nivel por frente. El mayor aumento de triángulos se dio a ras de la duna (+3,07 %). En las 12 vistas históricas se recuperaron 268 de las 450 llamadas agregadas por #97. Quedan 182 por encima de las 6.929 de la versión previa a ese PR.

Las pruebas usan Chromium con SwiftShader a 864 × 422. El recuento de comandos permite comparar trabajo enviado al renderizador. La fluidez, la memoria gráfica y el tiempo por cuadro en una Mac requieren medición en el equipo.

## Referencias y reproducción

Las vistas de calle usan la posición y orientación aproximadas de cada toma. Se estimaron altura de cámara e inclinación. En las tomas 1576331924183466 y 1691680989272659 la cámara del juego cae sobre la ladera y la vereda, aunque las fotos se tomaron desde la calzada. En 1101765722652883 cambia la posición respecto del cruce. Antes de asignar detalles a partir de esas fotos habrá que ajustar la cámara con puntos de referencia comunes. Se usaron como contexto visual y se excluyeron de las métricas antes y después. Las imágenes de la tabla son capturas del juego.

| Fotos de colaboradores de Mapillary | Simulador |
|---|---|
| [Mapillary 1576331924183466](https://www.mapillary.com/app/?pKey=1576331924183466) | ![Cámara del simulador](ref-1576331924183466.jpg) |
| [Mapillary 1660948282149690](https://www.mapillary.com/app/?pKey=1660948282149690) | ![Cámara del simulador](ref-1660948282149690.jpg) |
| [Mapillary 1691680989272659](https://www.mapillary.com/app/?pKey=1691680989272659) | ![Cámara del simulador](ref-1691680989272659.jpg) |
| [Mapillary 1101765722652883](https://www.mapillary.com/app/?pKey=1101765722652883) | ![Cámara del simulador](ref-1101765722652883.jpg) |

Geometría, aceras, accesos, arbolado y ortofoto de la Intendencia de Montevideo. [Mapillary](https://www.mapillary.com/) y sus colaboradores, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Datos viales de [© OpenStreetMap y colaboradores](https://www.openstreetmap.org/copyright). Texturas de [Poly Haven](https://polyhaven.com/license).

Con las dependencias de Node, Python y Playwright instaladas, desde `web/` se pueden repetir las pruebas. La generación del paquete es opcional para jugar.

```sh
PYTHONPATH=../pipeline python tools/bake-panels.py
python tools/verify_panels.py
npm run build
node tools/check-panels.mjs
node tools/check-shore.mjs
node tools/check-pavement.mjs
python tools/check-coverage.py
python tools/coast.py /tmp/buceo --district
python tools/coast.py /tmp/base --district --public /ruta/a/la/base/web/public
PE_VIEWS="noche_seca" python tools/coast.py /tmp/noche --district
python tools/coast.py /tmp/frentes --fronts
PE_QUALITY=high PE_VIEWS="duna ladera escalera auto arbol 183 479 764 1307 noche_seca" python tools/coast.py /tmp/alta --district
PE_VIEWS="1576331924183466 1660948282149690 1691680989272659 1101765722652883 183 764 479 685 1073 1307" python tools/coast.py /tmp/referencias --district
```
