# Vehículos en pendiente y vegetación de Buceo

Las dos columnas muestran la misma cámara en Solano López. La referencia es el commit `c5a4aa4` con el PR 58 integrado. Las capturas se hicieron en Chromium 156 con SwiftShader, Ultra, a las 13:00, 800 × 450, semilla 42 y sin peatones ni tráfico dinámico.

| Vista | Antes | Ahora |
|---|---|---|
| Camioneta junto a Actitud | ![Referencia](antes-frente.jpg) | ![Ópticas, frente y contacto](frente.jpg) |
| Desde la vereda | ![Referencia](antes-cola.jpg) | ![Inclinación del auto](cola.jpg) |
| Utilitario | ![Referencia](antes-azul.jpg) | ![Panel lateral y llantas](azul.jpg) |
| Fresnos | ![Referencia](antes-fresno.jpg) | ![Corteza y follaje](fresno.jpg) |
| Cruce con Rivera | ![Referencia](antes-cruce.jpg) | ![Copas](cruce.jpg) |

## Apoyo y movimiento

La prueba `node tools/check-wheel-contact.mjs` toma los cuatro puntos nominales de apoyo de cada auto estacionado y mide su distancia vertical a los triángulos de asfalto y hormigón, después de transformar el modelo. En la versión anterior se usaba la altura de cada registro más 2 cm. Ahora se ajusta un plano con la altura bajo cada rueda. El modelo sigue siendo rígido.

| Medición en 763 vehículos | Antes | Ahora |
|---|---:|---:|
| Error absoluto medio | 61,6 mm | 2,2 mm |
| Percentil 95 | 166,2 mm | 7,0 mm |

Se pudieron comparar 3.050 de los 3.052 apoyos. Los otros dos caen fuera de la malla de calle y toman la altura del terreno. La medida cuantifica la coincidencia con la calzada del simulador. La precisión absoluta de las alturas reales depende de los datos geográficos.

Las ruedas delanteras giran al doblar y las cuatro ruedan según la distancia recorrida y el radio. Se aplica al jugador y al tráfico liviano cercano con modelos propios. El ómnibus conserva su implementación. Los modelos lejanos y los GLB opcionales de Kenney mantienen ruedas fijas. La flota propia representa categorías de vehículos, sin identificar marcas ni replicar vehículos particulares.

| Parte trasera | Cámara de conducción |
|---|---|
| ![Camioneta](trasera.jpg) | ![Conducción](conduccion.jpg) |

![Luces de noche desde el auto del jugador](noche.jpg)

## Coste y reproducción

- En Alta y Ultra se cargan 1,21 MB de [texturas de vegetación](../../../web/public/textures/CREDITS.md). El color de cada especie se combina con tres tipos de follaje y un material de corteza. Los ejemplares sin especie conocida conservan su categoría. Los niveles inferiores usan la textura procedural.
- En la vista de la camioneta, el contador del cuadro completo pasó de 7.584.938 a 7.652.940 triángulos con 642 llamadas de dibujo en ambos casos. El contador incluye pasadas auxiliares. La escena de prueba tiene solo autos estacionados. Al conducir se agrega un grupo de ruedas para el jugador y uno por cada modelo de tráfico cercano activo. Falta medir el tiempo de cuadro en una GPU física.
- Desde `web`, ejecutar `npm ci`, `npm run build` y `python tools/visual.py /tmp/ultra --public public --quality ultra`. La variante `--temporal` también cubre la cámara de conducción. Las pruebas de navegador requieren Playwright, Chromium y Pillow.
- En el laboratorio reducido `python tools/lab.py /tmp/lab`, con 21 árboles y 23 posiciones de estacionamiento, el error medio absoluto de color respecto a WebGL fue 0,026 sobre 255 con materiales estándar y 0,027 con el ajuste de color portado a TSL. El simulador principal sigue en WebGL.
