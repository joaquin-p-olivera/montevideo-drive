# Ómnibus de CUTCSA en Buceo

Abrí `play.html` con el perfil Normal o Alta y tránsito habilitado. Desde el inicio avanzá por Rivera, cruzá Solano López y mirá el carril contrario. Al iniciar la simulación, el diésel está detenido unos 310 m al este del punto de partida y el eléctrico viene detrás. La posición al cruzarte con ellos depende de los semáforos y de las colas.

[Ver la salida de la parada](rivera.mp4) · [Frente del diésel](parada.jpg) · [Vista posterior](trasera.jpg)

## Diésel 838

![CUTCSA diésel en la parada de Rivera](diesel.jpg)

Parabrisas dividido, parrilla con lamas, rejillas de ventilación laterales y traseras, faldón azul y franja ámbar.

## Eléctrico 1208

![CUTCSA eléctrico circulando por Rivera](electrico.jpg)

[Vista de las puertas](puertas.jpg)

Parabrisas continuo, frente cerrado, carenados para baterías en el techo y franjas en tonos verdes.

## Alcance y procedencia

Son dos interpretaciones de flota urbana inspiradas en el Marcopolo Torino y el BYD K9. Parten del generador original [urban-bus.js](../../../../web/src/urban-bus.js) del proyecto. La rotulación de CUTCSA se compone con texto y formas en [cutcsa.js](../../../../web/src/babylon/cutcsa.js). No se incorporaron modelos, logos descargados ni texturas de terceros. Las marcas corresponden a sus titulares. Los números de coche y las matrículas son ilustrativos.

El letrero **141 Aduana** es una referencia visual. Ambos coches utilizan el tramo existente del simulador por Rivera hacia el oeste. La parada municipal está en (147,58 m, 353,43 m) en el sistema local. El vehículo se aproxima al cordón, espera seis segundos y sale al carril. Al terminar el tramo se recicla al comienzo del servicio. No se implementó el recorrido completo de una línea ni horarios de CUTCSA.

Son vehículos del tránsito. Las puertas son fijas, el conductor es estático y no hay ascenso de pasajeros, selección como vehículo del jugador ni audio específico para la propulsión eléctrica. Se conserva la física de ómnibus del proyecto. Se sustituyen dos vehículos del conjunto inicial antes de distribuir las instancias, respetando el total por perfil. Un límite manual de población muy bajo puede dejarlos fuera.

## Geometría y pruebas

Ejes locales en metros con +X hacia delante, +Y hacia arriba y +Z hacia las puertas. Ejes de ruedas en X ±3, centros a Z ±1,09 y radio de 0,48 m. La colisión reserva 11,96 × 2,60 m, sin contar retrovisores. La rotación de los neumáticos sigue la distancia recorrida. La inclinación longitudinal usa la altura del terreno en ambos ejes.

| Unidad | Cerca, con interior | Lejos |
| --- | ---: | ---: |
| Diésel | 7.602 triángulos | 1.326 triángulos |
| Eléctrico | 7.848 triángulos | 1.452 triángulos |

Se cuentan cuatro ruedas, 96 triángulos de sombra de contacto y 92 de rotulación solo en el modelo cercano. Se usan siete mallas visibles cerca y seis lejos por coche, con las cuatro ruedas en un lote. Las pasadas de sombra y de profundidad pueden agregar llamadas de dibujo. Cada coche genera un atlas de 1024 × 512 en memoria. El cambio de detalle se produce a 65 m al acercarse y a 72 m al alejarse. Se ocultan a 235 m.

En `web/`, ejecutá `node --test --test-isolation=none tools/urban-bus-model.test.mjs tools/babylon/actors.test.mjs`. Se comprueban dimensiones, geometría, presupuestos, parada, giro de ruedas, reinicio y densidades de tránsito.

Las imágenes de día proceden de Chromium con WebGL 2 a las 15 h del juego y cámara de inspección. El video sin audio muestra la salida del diésel a cinco cuadros por segundo, antes del último ajuste de 26 mm del frente. Las comprobaciones nocturnas se hicieron con WebGPU por software. No se midió rendimiento en hardware de destino.
