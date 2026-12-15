# Luz y reflejos en Ultra

Comparación dentro del PR 41. Ambas versiones incluyen los [cambios de pavimento](../pavimentos/). Chromium con SwiftShader, 800 × 450, sin tráfico ni peatones, a las 14 h y las 21 h del simulador.

| Vista | Antes · `0c92f5d` | Después · `e2d02cc` |
|---|---|---|
| Vehículo estacionado en Solano | ![Vidrio y pintura originales](autos-base.png) | ![Reflejo de los edificios de enfrente](autos-final.png) |
| Balcones y ventanas | ![Fachada original](vidrio-base.png) | ![Sombreado y vidrio con entorno local](vidrio-final.png) |
| Solano hacia Rivera | ![Cruce original](rivera-base.png) | ![Luz entre edificios](rivera-final.png) |
| Comercios de noche | ![Frente nocturno anterior](noche-base.png) | ![Frente nocturno con el vehículo estacionado](noche-final.png) |

## Luz indirecta y sombras

Se estima la porción del cielo tapada por los edificios en ocho direcciones de la grilla municipal de 2 m. Se calcula al cargar a tres alturas relativas al terreno, a nivel de calle, a 8 m y a 24 m. El shader interpola estas muestras para atenuar la luz ambiental y aproxima un rebote cálido desde el pavimento durante el día. La emisión de ventanas, luminarias y cartelería se calcula por separado. También se redujo el desplazamiento de las sombras direccionales de Ultra.

## Reflejos

Los vidrios y la pintura consultan una captura cúbica de 128 × 128 píxeles por cara. Incluye superficies de edificios en un entorno de 90 m por eje, detalles relevados de Solano, carteles y árboles hasta 42 m. Se conservan los reflejos planos de las vidrieras comerciales. Los otros perfiles mantienen la aproximación de siluetas para los vehículos.

La captura se comparte entre los objetos y se aproxima el paralaje con una esfera. La distancia real a cada fachada puede diferir de la estimada. El piso y el cielo reflejados se simplifican. Los vehículos en movimiento y los peatones quedan fuera de la captura.

Durante la conducción se inicia una actualización al desplazarse 8 m. Se renderiza una cara por fotograma en una segunda textura y se intercambian al completar las seis caras. La primera captura, los saltos de más de 28 m y los cambios de iluminación regeneran el cubo completo. Las cámaras fijas de prueba también lo regeneran al cambiar de posición para que el resultado sea independiente del orden. La actualización tiene un coste adicional y puede producir un salto visible en el reflejo. Los contadores del fotograma siguiente no incluyen ese coste.

Desde `web`, `node tools/check-light.mjs` verifica el horizonte, la selección de árboles y triángulos, el intercambio de texturas y los cambios de posición y hora con un renderizador de prueba. Las capturas del navegador permiten comprobar los shaders. El rendimiento en una GPU física queda por medir.
