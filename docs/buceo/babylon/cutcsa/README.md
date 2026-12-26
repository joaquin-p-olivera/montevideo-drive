# Ómnibus de CUTCSA en Buceo

Abrí `play.html` con el perfil Normal o Alta y tránsito habilitado. Desde el inicio avanzá por Rivera, cruzá Solano López y mirá el carril contrario. Al iniciar la simulación, el diésel está detenido unos 310 m al este del punto de partida y el eléctrico viene detrás. La posición al cruzarte con ellos depende de los semáforos y de las colas.

## Marcopolo Torino 2007 · 027

![Diésel en Rivera](diesel.jpg)

[Frente](parada.jpg) · [Lateral de puertas](torino-puertas.jpg) · [Cola](trasera.jpg) · [Puesto de conducción](cabina-torino.jpg)

El frente toma como referencia el coche 027 de las fotos. El parabrisas se divide en dos paños, con brazos suspendidos, faros en diagonal y una V roja. El coche 946 de la lámina sirve de guía para la ventanilla detrás de la segunda puerta, las rejillas y la disposición de los pilotos.

## BYD eléctrico · 711

![Eléctrico en Rivera](electrico.jpg)

[Frente](byd-frente.jpg) · [Lado conductor](byd-lateral.jpg) · [Lateral de puertas](puertas.jpg) · [Puesto de conducción](cabina-byd.jpg)

Parabrisas continuo, seis ópticas circulares, carrocería celeste, arco rojo frontal, franja baja y zócalo azul. Tres puertas dobles, leyendas en la parte superior y carenado de techo para las baterías.

## Referencias y alcance

Las proporciones son estimaciones visuales que combinan varias unidades. Las fotos compartidas incluyen material de BYD, ACLO (Federico Ruiz Díaz, Italo Sorrenti y Sergio Gómez), Javier Ferrada y UrbanoMicros. Las láminas del Torino 2007 acreditan el diseño de Mailson Amancio Pereira con modificaciones de Facundo García y el diseño y pintura de Nikolai Arellano (Sin Frontera Bus). Se usaron como referencias visuales. Las superficies y la rotulación se generan en [cutcsa-shell.js](../../../../web/src/cutcsa-shell.js) y [bus-atlas.js](../../../../web/src/babylon/bus-atlas.js). No se distribuyen las imágenes originales. Las marcas corresponden a sus titulares.

Los letreros **105 GEANT** y **141 ADUANA** y las matrículas son ilustrativos. Ambos coches utilizan el tramo existente del simulador por Rivera hacia el oeste. La parada municipal está en (147,58 m, 353,43 m) en el sistema local. El vehículo se aproxima al cordón, espera seis segundos y sale al carril. Al terminar el tramo se recicla al comienzo del servicio. No se implementó el recorrido completo de una línea ni horarios de CUTCSA.

Son vehículos del tránsito. Las puertas son fijas, el conductor es estático y no hay ascenso de pasajeros, selección como vehículo del jugador ni audio específico para la propulsión eléctrica. Se conserva la física de ómnibus del proyecto. Se sustituyen dos vehículos del conjunto inicial antes de distribuir las instancias, respetando el total por perfil. Un límite manual de población muy bajo puede dejarlos fuera.

## Geometría y pruebas

Ejes locales en metros con +X hacia delante, +Y hacia arriba y +Z hacia las puertas. Ejes de ruedas en X ±3, centros a Z ±1,09 y radio de 0,48 m. La colisión reserva 11,96 × 2,60 m, sin contar retrovisores. La rotación de los neumáticos sigue la distancia recorrida. La inclinación longitudinal usa la altura del terreno en ambos ejes.

El volante tiene pivote propio. A menos de 22 m aparecen el tablero y el volante. Al ubicar la cámara de inspección en el puesto del conductor se oculta el chofer y se aclara el vidrio. Los indicadores son estáticos. No hay cámara de conducción seleccionable.

Cada coche genera una textura de 2048 × 1024 en memoria. El modelo cercano cambia al lejano a 72 m y vuelve a aparecer a 65 m. Se ocultan a 235 m. Presupuesto por unidad de 8000 triángulos cerca y 1600 lejos.

En `web/`, ejecutá `node --test --test-isolation=none tools/urban-bus-model.test.mjs tools/babylon/actors.test.mjs`. Se comprueban dimensiones, geometría, parada, giro de ruedas, visibilidad de cabina, reinicio y densidades de tránsito.

Capturas de Chromium con WebGL 2 a las 15 h del juego, con cámara de inspección. No se midió rendimiento en hardware de destino.
