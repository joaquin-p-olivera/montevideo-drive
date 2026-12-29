# Ómnibus en Buceo

Abrí `play.html` con el perfil Normal o Alta y tránsito habilitado. Desde el inicio avanzá por Rivera, cruzá Solano López y mirá el carril contrario. Al iniciar la simulación, el diésel está detenido unos 310 m al este del punto de partida y el eléctrico viene detrás. La posición al cruzarte con ellos depende de los semáforos y de las colas.

## Manejar el Torino 027 y el BYD 711

[Giro de las puertas, volante y ocho destinos](torino-giro.mp4) · [141 Ciudadela](torino-cartel.jpg) · [142 Pza Independencia](torino-142.jpg) · [Giro a medio recorrido](torino-giro-entrada.jpg) · [Vista de cabina](torino-volante.jpg) · [Conducción anterior](manejar.mp4)

Con tránsito habilitado y sin un viaje de navegación activo, pulsá **U** para tomar el volante del Torino. El auto queda donde estaba. Pulsá **U** otra vez para estacionar el Torino y tomar el volante del BYD a la velocidad que lleve en el tránsito. La tercera pulsación estaciona el BYD y te devuelve al auto. Ambos ómnibus conservan su ubicación y destino hasta que vuelvas a elegirlos o reinicies. Con R se reinicia la simulación.

- **WASD o flechas** para manejar. S frena y, si la mantenés al detenerte, activa la reversa tras 0,45 s. Espacio frena sin entrar en reversa.
- **C** alterna seguimiento, cabina, tres cuartos delantero y lateral. El indicador muestra velocidad y marcha. En el Torino se ven las rpm y en el BYD la potencia en kW.
- **Z** recorre las ocho combinaciones de línea y destino. **Y** invierte el sentido del cartel dentro de la misma línea. Podés cambiar ambos en marcha. El cartel frontal y el lateral se actualizan juntos.
- **G** con el coche detenido busca espacio en el acceso al cruce para el servicio seleccionado. Si está ocupado, conserva la posición. El giro lo hacés con el volante.

| Línea | Ida | Vuelta | Acceso hacia el centro |
| --- | --- | --- | --- |
| 60 | Portones | Pza Independencia | Rivera |
| 141 | 8 de Octubre | Ciudadela | Solano López, giro a Rivera |
| 142 | Pta Gorda | Pza Independencia | Rivera |
| 144 | Crio Norte | Ciudadela | Solano López, giro a Rivera |

Para los sentidos opuestos se usa el acceso oeste por Rivera. Las líneas 141 y 144 doblan hacia Solano López. El selector ubica el coche en el tramo de Buceo. Quedan fuera del alcance los recorridos completos, horarios y pasajeros.

El Torino usa 11.500 kg, 5,69 m entre ejes, dirección progresiva con la velocidad, balanceo y cabeceo, pendiente de la calzada y caja automática de seis marchas. La fuerza de frenado sube progresivamente. El límite simulado es de 100 km/h. El reglaje es una aproximación. El volante y los dos neumáticos delanteros del GLB giran con la dirección.

El motor se sintetiza en Web Audio con seis pulsos por dos vueltas de cigüeñal, ruido de inyección, turbo, rodadura y descarga de aire al soltar el freno. La vista interior atenúa los agudos. Para el video se reprodujo la telemetría a 30 Hz en el mismo sintetizador, aislado del ambiente. Las capturas de Chromium WebGL 2 usan entre 6 y 7,5 imágenes por segundo de simulación. La banda inferior se agregó al montar el video con las lecturas reales de cada toma.

### Carrocería del 027

El Torino conserva su número y los colores de la flota. Ambos laterales están libres de logotipos y nombres de empresa, también en el modelo de distancia media. Las capturas históricas conservan la rotulación anterior.

[Lateral derecho](torino-perfil.jpg) · [Lateral izquierdo](torino-izquierda.jpg) · [Vista desde la vereda](torino-derecha.jpg) · [142 PTA GORDA](torino-led-lateral.jpg)

| Antes | Después |
| --- | --- |
| ![Vidrio opaco y paño angosto](torino-panos-antes.jpg) | ![Cinco ventanillas de igual ancho](torino-panos.jpg) |

En el mismo ángulo de cámara se ve el interior a través del paño central. Los cinco marcos entre las puertas tienen el mismo ancho y siguen la inclinación de la carrocería. El cartel lateral comparte el servicio del frontal y ocupa la parte superior de la primera ventanilla detrás del acceso delantero. La franja roja pasa por debajo sin interrupciones.

### Puertas y cartel actualizados

El [video de 22 segundos](torino-giro.mp4) muestra el volante sin marca, el lateral derecho, las dos puertas desde el cordón a partir de 0:04 y los ocho destinos desde 0:10,8. Termina con las luces de gálibo de noche. Las puertas se capturaron en Chromium a diez muestras por segundo de simulación y se prolongó la pausa en posición abierta. El audio se sintetizó aparte con las funciones del juego.

La matriz de 164 × 26 puntos mantiene el paso de los LED entre servicios. La línea y el destino ocupan las mismas 14 filas, alineadas por la base como en las fotos de referencia del 105 GEANT y del 100 SARAVIA. El marco inclinado acompaña el parabrisas y las cinco luces ámbar de posición se activan con los faros.

### Prueba anterior de luces y puertas

En el [video anterior](torino-luces.mp4), la prueba diurna empieza en 0:00 y la nocturna en 0:23,4. Primero se ven los señaleros y las balizas desde el frente, la parte trasera y el tablero. Después se comparan los faros apagados, cortas y largas desde la cabina y el exterior. A partir de 0:46,8 se ve el mecanismo anterior, reemplazado por el giro con recogida interior.

| Cortas | Largas |
| --- | --- |
| ![Cortas desde la cabina](torino-cortas.jpg) | ![Largas desde la cabina](torino-largas.jpg) |

Capturas del juego en Chromium WebGL 2, con el coche detenido y cámaras exteriores de inspección. El montaje repite las fases de encendido y apagado al ritmo del relé y mantiene cada posición de los faros para comparar el alcance. Las puertas se muestrearon a 10 cuadros por segundo de simulación. El motor al ralentí, el relé y el aire de las puertas se sintetizaron por separado con el código de audio del juego.

Los testigos y los intermitentes individuales usan el modelo GLB cercano. El modelo procedural de respaldo conserva sus luces anteriores. La iluminación proyectada sobre la calle y las fachadas es una aproximación sin oclusión por vehículos intermedios.

## Torino 027 · modelo de FrankFkN

[Video anterior de las dos puertas y los faros](torino-027.mp4) · [Día](diesel.jpg) · [Noche](torino-noche.jpg) · [Licencia y conversión](../../../../web/public/models/buceo/torino.md)

El modelo cercano usa [Marcopolo Torino VW17-230](https://sketchfab.com/3d-models/marcopolo-torino-vw17-230-dbb5b344102a493185d748f1e9be9bf8) de FrankFkN, adaptado bajo [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). La base es la versión 2011 del Torino 2007 sobre chasis Volksbus, con su interior y sus ruedas. Se cerró el acceso central, se reconstruyó la chapa siguiendo el perfil del zócalo y se modelaron los marcos y vidrios del lateral derecho. Los cuatro mecanismos usan las hojas del archivo fuente.

El video anterior de las puertas muestra la secuencia con las teclas 1 y 2 por separado y los cambios de L de noche. Se capturó en Chromium WebGL 2, con cámaras de inspección. Se tomaron seis muestras por segundo de simulación durante el movimiento. Se prolongaron las vistas fijas para comparar los estados. No tiene audio.

## Silueta y cartel frontal

El panel LED es un rectángulo plano inclinado con la cabina. El parabrisas conserva su curvatura por debajo del panel. En ambos modelos los costados se cierran hacia el techo y la luneta tiene esquinas enmarcadas. En el BYD el carenado de las baterías sube gradualmente desde los dos extremos.

| Modelo | Versión anterior | Perfil actual |
| --- | --- | --- |
| Torino | [Frente anterior](https://github.com/joaquin-p-olivera/montevideo-drive/blob/64c10fec09ee0d06096344a1b2919955145e6701/docs/buceo/babylon/cutcsa/parada.jpg) | [Frente actual](parada.jpg) |
| BYD | [Frente anterior](https://github.com/joaquin-p-olivera/montevideo-drive/blob/64c10fec09ee0d06096344a1b2919955145e6701/docs/buceo/babylon/cutcsa/byd-frente.jpg) | [Frente actual](byd-frente.jpg) |

## Materiales y ópticas

Los cristales usan el mismo muestreo de la calle que el auto del jugador. El reflejo aproxima la silueta del entorno cercano. En las ópticas delanteras, el aro, la lente curva y el centro luminoso responden por separado. Los laterales llevan juntas, tapas y suciedad junto a los pasarruedas. Las rejillas traseras y las matrículas son ilustrativas, en especial en el BYD, para el que faltaba una foto posterior.

## Control de puertas y luces

[Mecanismos de la versión anterior](accesos.mp4) · [Secuencia anterior de los cinco accesos](puertas.mp4) · [BYD con las tres puertas abiertas](abiertas.jpg) · [Cartel y faros de noche](noche.jpg)

Podés abrir y cerrar cada puerta en marcha, incluso durante una animación. El auto queda detenido mientras manejás el ómnibus.

| Tecla | Torino | BYD |
| --- | --- | --- |
| 1 | Delantera | Delantera |
| 2 | Trasera | Central |
| 3 | Sin función | Trasera |
| C | Seguimiento, cabina, tres cuartos y lateral | Seguimiento, cabina, tres cuartos y lateral |
| Q / E | Señalero izquierdo / derecho | Señalero izquierdo / derecho |
| B | Balizas | Balizas |
| L | Automáticas, cortas, largas, apagadas | Automáticas, cortas, largas, apagadas |
| N | Día o noche | Día o noche |

Los dos accesos del Torino y los tres del BYD tienen dos hojas cada uno. La foto lateral de Italo Sorrenti para ACLO muestra la junta central de cada acceso del BYD, la chapa inferior alta en las salidas y los pasamanos en V en la entrada. Las hojas se separan del marco unos centímetros, giran en sentidos opuestos y frenan antes de invertir la marcha. A 30 Hz la apertura tarda aproximadamente 1,07 s en el Torino y 1,10 s en el BYD. El cierre tarda 1,13 s y 1,17 s respectivamente. Son ajustes del simulador, sin medición en un coche real.

Al abrir, los burletes se separan primero de la carrocería. En el Torino la junta central asoma unos centímetros mientras los extremos junto al marco giran hacia la escalera. Las hojas terminan dentro, a ambos lados del paso, con un giro de unos 88°. El ángulo y el desplazamiento son aproximados. El GLB original no incluye animaciones y las fotos disponibles muestran las puertas cerradas. En el BYD se conserva la apertura interior. Al cerrar, las hojas se alinean antes de comprimir los burletes. El piso del BYD continúa entre los pasos de rueda y los escalones del Torino quedan detrás del recorrido de las hojas. Las versiones procedurales usan texturas generadas en [bus-trim.js](../../../../web/src/babylon/bus-trim.js) para las llantas, los marcos y las juntas.

| Entrada | Cerrada | Abierta |
| --- | --- | --- |
| Torino · entrada | ![Puerta blanca con dos paños de vidrio](torino-cerrada.jpg) | ![Hojas recogidas en la entrada](torino-entrada.jpg) |
| Torino · salida | ![Salida cerrada](torino-salida-cerrada.jpg) | ![Hojas recogidas en la salida](torino-bajada.jpg) |
| BYD | ![Acceso con barras amarillas en V](byd-cerrada.jpg) | ![Acceso sin escalón interior](byd-abierta.jpg) |

En las dos cabinas, el testigo verde con haces inclinados indica luces bajas y el azul con haces horizontales indica luces altas. En automático se ilumina al encenderse los faros. Con los faros apagados queda oscuro.

En el Torino, los testigos aprovechan la superficie original sobre el velocímetro. El dibujo se ilumina sobre la textura de fábrica sin añadir geometría delante del parabrisas.

[Comparar los testigos del BYD y el Torino](testigos-omnibus.jpg) · [Torino con bajas y giro izquierdo](torino-volante.jpg) · [Torino con altas y giro derecho](torino-tablero-alta.jpg)

Los mandos de las puertas son independientes de la velocidad. Al dejar el ómnibus estacionado se cierran las puertas.

## Marcopolo Torino 2007 · 027

![Diésel en Rivera](diesel.jpg)

[Frente](parada.jpg) · [Lateral](torino-puertas.jpg) · [Parte trasera](trasera.jpg) · [Acceso trasero abierto](torino-salida.jpg)

Las capturas anteriores conservan el cartel 105 GEANT. El servicio inicial ahora es 60 PZA INDEPENDENCIA. El frente lleva la V roja del 027, matrícula ilustrativa y ópticas en diagonal. La versión de distancia media sigue la lámina del 946 para las rejillas y los pilotos.

## BYD eléctrico · 711

[Prueba de manejo con sonido](byd-711.mp4) · [Tablero en marcha](byd-tablero.jpg) · [Balizas de noche](byd-balizas.jpg) · [Destino](byd-destino.jpg)

El modelo usa los 6 m entre ejes y el radio de rueda de 0,48 m de la malla. Para el juego se estimaron 13.500 kg, una reducción fija de 9,7 a 1 y una fuerza máxima de tracción de 26 kN con 230 kW de potencia. La entrega de par es progresiva. La velocidad se limita a 120 km/h. Al soltar el acelerador, el motor retiene el coche y el indicador de potencia pasa a negativo. Al frenar se combinan recuperación de hasta 115 kW y frenos de servicio. A muy baja velocidad la recuperación disminuye. Estos ajustes son aproximaciones para el simulador.

El tablero muestra la velocidad, el sentido de marcha, la potencia y los testigos. Los señaleros delanteros, laterales y traseros comparten el relé de cada lado. Las ópticas interiores se suman a las bajas al activar las largas. La marcha atrás enciende las luces blancas traseras. El cartel inicial es 141 Ciudadela. El frente, el lateral y la consola muestran el destino seleccionado, y la parte trasera muestra la línea.

El audio se sintetiza en Web Audio a partir del régimen del rotor, la carga y la recuperación. Se suman ventilación, rodadura y descarga del freno. La cabina atenúa los agudos. El video usa capturas del juego en Chromium WebGL 2 a seis imágenes por segundo de simulación, con lecturas de telemetría superpuestas. Se reprodujo esa misma telemetría a 30 Hz en el sintetizador eléctrico, sin mezclar tránsito ni efectos de los controles. El cierre muestra tres imágenes fijas de los destinos.

### Referencias visuales anteriores

![Eléctrico en Rivera](electrico.jpg)

[Frente](byd-frente.jpg) · [Ópticas](byd-opticas.jpg) · [Cola](byd-trasera.jpg) · [Lado conductor](byd-lateral.jpg) · [Lateral de puertas](electrico.jpg) · [Puesto de conducción](cabina-byd.jpg)

El 711 circula sin el nombre ni el logotipo de la empresa en los laterales y la parte trasera. Conserva el emblema de BYD y la pintura original.

Las capturas anteriores muestran el cartel 141 ADUANA, parabrisas continuo, seis ópticas circulares, carrocería celeste, arco rojo frontal, franja baja y zócalo azul. Tres puertas dobles, leyendas en la parte superior y carenado de techo para las baterías.

## Referencias y alcance

Las proporciones son estimaciones visuales que combinan varias unidades. Las fotos compartidas incluyen material de BYD, ACLO (Federico Ruiz Díaz, Italo Sorrenti y Sergio Gómez), Javier Ferrada y UrbanoMicros. Las láminas del Torino 2007 acreditan el diseño de Mailson Amancio Pereira con modificaciones de Facundo García y el diseño y pintura de Nikolai Arellano (Sin Frontera Bus). Se usaron como referencias visuales. Las superficies y la rotulación se generan en [cutcsa-shell.js](../../../../web/src/cutcsa-shell.js) y [bus-atlas.js](../../../../web/src/babylon/bus-atlas.js). No se distribuyen las imágenes originales. Las marcas corresponden a sus titulares.

El letrero del BYD y las matrículas son ilustrativos. En modo automático ambos coches utilizan el tramo existente del simulador por Rivera hacia el oeste. La parada municipal está en (147,58 m, 353,43 m) en el sistema local. El vehículo se aproxima al cordón, espera seis segundos y sale al carril. Al terminar el tramo se recicla al comienzo del servicio. No se implementó el recorrido completo de una línea ni horarios de CUTCSA.

Se sustituyen dos vehículos del conjunto inicial antes de distribuir las instancias, respetando el total por perfil. Un límite manual de población muy bajo puede dejarlos fuera.

## Geometría y pruebas

Ejes locales en metros con +X hacia delante, +Y hacia arriba y +Z hacia las puertas. En los modelos procedurales, ejes de ruedas en X ±3, centros a Z ±1,09 y radio de 0,48 m. La colisión reserva 11,96 × 2,60 m, sin contar retrovisores. La rotación de los neumáticos sigue la distancia recorrida. La inclinación longitudinal usa la altura del terreno en ambos ejes.

En la cabina procedural, el volante tiene pivote propio. A menos de 22 m aparecen el tablero y el volante. Al ubicar la cámara de inspección en el puesto del conductor se oculta el chofer y se aclara el vidrio. En el BYD el volante gira con la dirección y el tablero se actualiza con la telemetría.

Cada modelo procedural genera una textura de 2048 × 1024, una máscara emisiva para la matriz LED y el tablero, una textura de suciedad de la carrocería y una atenuación radial para los faros. La luz en el asfalto se simula con planos aditivos, sin sombras dinámicas de los faros. El modelo cercano cambia al lejano a 72 m y vuelve a aparecer a 65 m. Se ocultan a 235 m. Los dos niveles procedurales mantienen presupuestos de 8000 y 1600 triángulos.

Para el Torino se añade un nivel de 61.209 triángulos de malla importada al acercarse a menos de 40 m. Al alejarse a 46 m vuelve el nivel intermedio. Si no se puede cargar el GLB se usan los niveles procedurales. El radio de rodadura del modelo importado es de 0,514 m.

En `web/`, ejecutá `node --test --test-isolation=none tools/torino-drive.test.mjs tools/driving-audio.test.mjs tools/bus-doors.test.mjs tools/urban-bus-model.test.mjs tools/babylon/actors.test.mjs tools/babylon/torino.test.mjs`. Se verifican el número de hojas por acceso, la separación de las hojas, la inversión de marcha de cada mecanismo, dimensiones, geometría, parada, giro de ruedas, visibilidad de cabina, reinicio y densidades de tránsito.

Los videos accesos.mp4, puertas.mp4 y torino-luces.mp4 corresponden a versiones anteriores. No se midió rendimiento en hardware de destino.
