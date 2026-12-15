# Flota, arbolado y jardines de Buceo

## Cómo verlo

Con tráfico activo, la partida comienza con un ómnibus en Rivera y Asturias. Para observar la parada sin tener que llegar a tiempo, abrir el simulador con `?test=1&quality=ultra&hour=14&traffic=0&bus=1` y ejecutar en la consola

```js
app.eye(143, 350.5, 1.6, 152, 353, 1.35)
app.sim(9)
app.eye(133, 341, 2.2, 143, 347, 1.55)
```

El modo de pruebas avanza al ejecutar cada comando. Con `traffic=0` el ómnibus se desactiva salvo que se solicite expresamente. Se puede usar `bus=0` para conservar solo el tráfico liviano.

## Alcance y límites

- El modelo urbano original tiene dos ejes, unos 12 m de largo, tres puertas a la derecha, cartel de corredor, retrovisores y sombra de contacto. Sus dos niveles de carrocería y vidrios tienen 4108 y 1024 triángulos. La pintura y la configuración son aproximaciones de diseño. No se atribuyen a un operador.
- El piloto sigue hacia el oeste cuatro tramos conectados de Av. Gral. Rivera con circulación doble confirmada. La puerta delantera se alinea con la parada municipal de Asturias. La espera de seis segundos es de simulación. Al final de la sección confirmada, en Solano López, el vehículo se reposiciona al inicio. Ese salto puede verse desde el cruce. Quedan pendientes trazados y horarios STM, interacción con pasajeros y una simulación de tránsito sin solapamientos.
- Se incorporó una rural y se incluyeron compactos en el estacionamiento. Se revisaron laterales, ópticas, espejos y juntas. El tráfico liviano cambia de detalle a 55 m al alejarse y a 48 m al acercarse. Conserva las matrículas sintéticas y colores al reordenar las instancias.
- El inventario municipal orienta las formas de copa. Tipas, paraísos, jacarandás y parasoles comparten una copa extendida. Plátanos y arces tienen un perfil más vertical, los cipreses uno cónico y los ejemplares secos conservan solo las ramas. Se mantiene una copa genérica donde falta identificación. Las palmeras tienen hojas plegadas y el arranque de la copa acompaña la inclinación del tronco.
- El pasto tridimensional se activa en Alta y Ultra. En la Rambla usa las franjas de jardín de la escena y respeta los accesos vehiculares. En otras zonas, el color de la ortofoto es un indicio de vegetación y puede incluir copas vistas desde arriba. Se excluyen techos y pavimento y se interpola el terreno. Solo se genera un parche de hasta 18 000 matas alrededor del observador.

## Modelos y procedencia

Se mantuvo la alternativa GLB de [Kenney](../../../web/public/models/CREDITS.md) con `?kenney`. Para la flota habitual se eligió geometría propia y reutilizable con dos niveles de detalle. Se revisaron las fichas de [Toy Car](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/ToyCar) y [Cesium Milk Truck](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CesiumMilkTruck) y el [Ferrari de la muestra de Three.js](https://threejs.org/examples/webgl_materials_car.html). Se descartaron por tipología y representatividad para este barrio. No se importaron esos modelos ni se midió su rendimiento. Se reutilizan la red vial, paradas, vegetación, ortofotos y alturas del proyecto derivadas de datos de la Intendencia de Montevideo.

## Comparaciones

Capturas propias en Chromium, 800 × 450, hora 14, calidad media, sin peatones ni tráfico liviano en movimiento. En las nuevas se habilitaron explícitamente el ómnibus y el pasto. El estado anterior corresponde a `094fc3f`. Las posiciones de cámara se contrastaron con los registros de Playwright. Los vehículos estacionados pueden cambiar de categoría con la selección de modelos ampliada.

| Vista | Antes | Después |
|---|---|---|
| Ascenso en Rivera y Asturias | ![Antes](acceso-base.jpg) | ![Después](acceso.jpg) |
| Vista desde la avenida | ![Antes](frente-base.jpg) | ![Después](frente.jpg) |
| Jardines de la Rambla | ![Antes](pasto-base.jpg) | ![Después](pasto.jpg) |
| Tipas | ![Antes](tipas-base.jpg) | ![Después](tipas.jpg) |
| Palmeras | ![Antes](palmas-base.jpg) | ![Después](palmas.jpg) |
| Carrocería y espejos | ![Antes](autos-base.jpg) | ![Después](autos.jpg) |
| Flota estacionada | ![Antes](locales-base.jpg) | ![Después](locales.jpg) |
| Rivera y Solano López | ![Antes](arboles-base.jpg) | ![Después](arboles.jpg) |

Las capturas de vegetación preceden a la consolidación de los troncos en un lote por nivel de detalle. El trabajo adicional de representación depende de la vista. No se midieron FPS en una GPU de escritorio.
