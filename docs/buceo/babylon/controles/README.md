# Conducción en Buceo

Para probar los controles en el juego de escritorio, abrí [Rivera a las 22 h](http://localhost:8765/play.html?renderer=webgl&hour=22) con el servidor local en marcha. Elegí **Jugar**.

| Tecla | Función |
| --- | --- |
| W / S | Acelerar / frenar y luego retroceder. Shift ya no da potencia extra. |
| A / D | Girar a izquierda / derecha. También sirven las flechas. |
| Espacio | Frenar incluso con el acelerador apretado. |
| X | Mantener para aplicar el freno de mano del GT o del taxi. Soltar para recuperar agarre. |
| Q / E | Señalero izquierdo / derecho. Repetí la tecla para apagarlo. |
| B | Encender o apagar las balizas. Reemplazan al señalero activo. |
| L | Pasar de automático a baja, alta, apagado y volver a automático. |
| N | Alternar día y noche para comprobar el modo automático. |

Al completar un giro hacia el lado indicado y enderezar el volante, se cancela el señalero. Las balizas siguen funcionando al bajar del auto. En el dron, Q y E siguen controlando la altura.

Probá dar un toque corto a A o D por encima de 43 km/h. La dirección entra más gradualmente y se centra antes al soltar. El efecto aumenta hasta unos 79 km/h. A baja velocidad se conserva la respuesta para maniobrar.

[Escuchar la muestra del motor](motor.mp3). Son diez segundos sintetizados con el mezclador Web Audio del juego y una secuencia de velocidad programada. Incluye el relé de los señaleros, ralentí, aceleración hasta 26 m/s, cambios de marcha, desaceleración y frenado.

## Etapa 4 · GT y taxi

[Comparar la conducción con sonido](manejo.mp4) · [Comparar los acabados de día y de noche](acabados.mp4)

Al frenar en curva, el eje trasero pierde carga. Al invertir el giro, el peso tarda en pasar al otro lado. Al pisar un cordón con una rueda, el auto se inclina y pierde algo de agarre hasta asentarse. El GT tiene una suspensión más firme y el taxi tarda más en estabilizarse. La cámara de seguimiento acompaña parte del movimiento.

Los cuatro puntos de contacto determinan la altura y la inclinación. El recorrido diagonal se limita a 38 mm por rueda. La transferencia de carga y el agarre se aproximan con un modelo de dos ejes. No hay simulación de cuatro resortes independientes.

| Inicio | Prueba en Play | Entrada a 60 Hz |
| --- | --- | --- |
| 0 s | GT a 48 km/h de día | A durante 20 pasos, D durante 40, A durante 20 y W durante 40 |
| 4 s | Taxi a 60 km/h de día | Espacio hasta detenerse |
| 8,4 s | Taxi a 18 km/h junto al cordón | Avanzar por inercia desde (-110,6530, 189,8232), rumbo 0,25 rad |
| 12,3 s | Taxi a 48 km/h de noche | Mismo zigzag del GT |
| 16,3 s | GT a 60 km/h de noche y con lluvia | Espacio hasta detenerse |

Se comparó el commit `cf97e76` con la etapa 4 antes de actualizar la rama a `e92fa2d`, en Play WebGL 2 sin tránsito, a las 13 y a las 22 h. Se fijaron la velocidad inicial y el encuadre externo para aislar la respuesta de los vehículos. Se capturó un cuadro cada seis pasos (10 fps). La pausa repite el cuadro de mayor inclinación de la etapa 4 y muestra los máximos de cada pasada calculados a 60 Hz. El audio se sintetizó con el mezclador del juego y los datos de la nueva pasada.

El cambio más visible al subir al cordón es la inclinación del taxi, que pasa de 1,30° a 2,15°. En el zigzag el balanceo máximo pasa de 1,88° a 2,22° en el GT y de 2,30° a 2,24° en el taxi. La frenada en línea recta cambia menos de tres centímetros en ambas pruebas.

El segundo video reúne vistas fijas con la misma cámara en ambas versiones. Mirá la transparencia del parabrisas y la luneta, las líneas del desempañador y los reflejos en la pintura. También cambian las ópticas, los neumáticos y el sombreado junto a los guardabarros.

## Adherencia y derrapes

[Ver la prueba del GT y el taxi en seco y con lluvia](derrapes.mp4)

Para probarlo en Play, elegí el GT o el taxi y buscá un tramo despejado. A 50 km/h, soltá W, empezá a girar con A y mantené X durante medio segundo. Soltá A y X, corregí suavemente con D y volvé a acelerar cuando se enderece el auto. Para repetir hacia la derecha, invertí A y D. Espacio sigue siendo el freno de servicio y tiene prioridad sobre X.

En el menú de clima, **Despejado** y **Nublado** usan asfalto seco. **Tras la lluvia** mantiene humedad residual. **Lluvia** reduce más la tracción, el agarre en curva y la eficacia del frenado. El cambio se aplica al volver a manejar. En el GT se simuló tracción trasera y en el taxi, delantera. El GT puede perder la cola al acelerar en plena curva y el taxi tiende a abrir la trayectoria.

La cámara acompaña parte de la trayectoria durante el derrape. Con X se frenan las ruedas traseras y dejan dos huellas temporales en la calzada. En mojado se atenúan las huellas y el chirrido de los neumáticos y aumenta el ruido de rodadura.

### Mediciones en Rivera y Solano López

| Inicio | Maniobra | Seco | Lluvia |
| --- | --- | ---: | ---: |
| 0 s | GT desde 50 km/h con X | 23,5° | 40,8° |
| 5,2 s | Taxi desde 50 km/h con X | 11,7° | 23,7° |
| 10,4 s | GT desde 60 km/h acelerando en curva sin X | 1,1° | 18,7° |
| 15,6 s | Taxi desde 60 km/h con Espacio | 17,9 m | 27,5 m |

El ángulo máximo mide la separación entre el eje longitudinal y la dirección de avance simulada. La distancia de frenado empieza al pulsar Espacio. Son datos del juego sobre la pendiente del cruce. Las dos tomas usan las mismas teclas, posición y velocidad inicial, sin tránsito.

La simulación corre a 60 Hz. Chromium WebGL 2 capturó una imagen cada seis pasos con la cámara exterior alineada con la avenida. La pausa después de cada maniobra deja leer el resultado. El sonido se generó con el sintetizador de Play y la telemetría de la toma en seco para el primer giro y de las tomas con lluvia para el resto.

Para repetir las pruebas automáticas desde `web`, ejecutá `node --test tools/babylon/traction.test.mjs`.

## Manejo y suspensión

[Ver la comparación en Rivera y Solano López con sonido](conduccion-gt-taxi.mp4). Las dos versiones parten del mismo punto y reciben las mismas teclas, con el tránsito desactivado. A la izquierda se ve la versión de `d4f04a3` y a la derecha la nueva. El audio se generó con el sintetizador del juego y la velocidad de la versión nueva. La simulación avanza a 60 Hz y se capturaron 10 imágenes por segundo en Chromium WebGL 2. La última imagen de cada maniobra queda fija para leer los datos.

- 0 s · El GT acelera con W durante 7,9 segundos.
- 9,6 s · El taxi entra a 60 km/h y frena con Espacio. La pendiente del tramo lleva la distancia de frenado a 17,9 m.
- 14 s · El taxi entra a 40 km/h, gira 16 pasos a la izquierda y 16 a la derecha. Después queda sin acelerador ni dirección.

El GT responde más rápido al volante y tiene una suspensión más firme. En el taxi, la carrocería tarda más en volver a su posición. Los cambios de altura, inclinación y peralte de la calzada actúan sobre la carrocería mientras las ruedas siguen el plano de contacto. El recorrido máximo combinado en los pasarruedas es de 40 mm.

| Vehículo | Máxima | 0 a 100 km/h en llano | Frenado de 60 a 0 en llano |
| --- | ---: | ---: | ---: |
| GT | 150 km/h | 7,5 s | 15,1 m |
| Taxi | 130 km/h | 11,5 s | 17,1 m |
| Otros autos | 125 km/h | 10,1 s | 17,1 m |

Son valores de juego medidos en una recta virtual. Para repetir las pruebas desde `web`, ejecutá `node --test tools/car-speed.test.mjs tools/torino-drive.test.mjs`. Las pruebas de ómnibus también comprueban que el Torino alcanza y sostiene 100 km/h y el BYD 120 km/h.

## Capturas de juego

Sedán GT en Chromium con WebGL 2. Se avanzó cuadro a cuadro para registrar el destello. El contador de FPS de estas capturas no sirve para medir rendimiento.

| Izquierda | Derecha |
| --- | --- |
| ![Señalero izquierdo](izquierda.jpg) | ![Señalero derecho](derecha.jpg) |
| Balizas con faros apagados | Luz alta entre destellos |
| ![Balizas](balizas.jpg) | ![Luz alta](alta.jpg) |
