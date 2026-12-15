# Autos y arbolado en Buceo

Las dos columnas usan las mismas cámaras, semilla y hora local (14 h), en Chromium a 800 × 450 y calidad Media. La referencia es el commit 67e10e5.

| Antes | Después |
|---|---|
| ![SUV anterior](antes-frente.png) | ![SUV con cristales y ruedas nuevos](frente.png) |
| ![Árboles anteriores](antes-arboles.png) | ![Fresnos en Solano y Rivera](arboles.png) |

## Prueba de conducción hacia Rivera

Con 16 vehículos de tráfico, se inició la marcha desde `app.drive(-65,158,2.2,1.2)`. Para la segunda toma se cambió a las 21 h y se avanzó la simulación dos segundos. Las luces de los vehículos estacionados quedan apagadas.

![Jugador de día](coche-dia.png)
![Jugador de noche](coche-noche.png)

## Alcance

- Cinco carrocerías originales a escala de calle. Son representaciones de categorías de vehículos. Las matrículas son ficticias y se reutilizan. El paquete Kenney CC0 sigue disponible con `?kenney`.
- Los cristales aproximan la silueta de la ciudad consultando la grilla de alturas de techos en la dirección de reflexión. El efecto omite los detalles de fachada y el tráfico. Los neumáticos son estáticos y la sombra de contacto es aproximada.
- Se conservan las posiciones y la clasificación del arbolado del juego. La forma de las ramas, hojas y corteza es una aproximación visual compartida.
- Los autos estacionados pasan a una versión simplificada a 48 m. Los árboles lo hacen a 85 m. El jugador y el tráfico usan los modelos detallados. Los cambios de nivel son discretos.
- Desde web, `node tools/check-vehicles.mjs` comprueba geometrías, luces, cambios de distancia y la asociación de colores y matrículas. El flujo visual de Actions incluye las dos vistas comparativas. El rendimiento en GPU física queda pendiente.

En las capturas locales de Media, los contadores de la escena dieron los siguientes resultados. La cantidad de llamadas subió al separar los materiales y los niveles de detalle. La geometría simplificada a distancia redujo los triángulos en estas dos tomas.

| Cámara | Llamadas antes → después | Triángulos antes → después |
|---|---|---|
| SUV sobre Solano | 143 → 178 | 2.323.060 → 2.277.516 |
| Arbolado en Rivera | 136 → 181 | 2.190.322 → 2.179.350 |

En el modo de prueba, cada cambio de cámara recalcula qué objetos quedan a la vista. En la secuencia local SUV → arbolado → arbolado → SUV del commit 03a02d0, las llamadas y los triángulos se mantuvieron iguales al repetir cada toma. De los 360.000 píxeles, 3 en el SUV y 0 en el arbolado variaron en más de 12 niveles por canal. La versión base anterior a la corrección puede dar otros contadores al cambiar de cámara sin desplazarse al menos 15 m.
