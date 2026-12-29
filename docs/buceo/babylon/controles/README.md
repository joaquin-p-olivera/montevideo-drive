# Conducción en Buceo

Para probar los controles en el juego de escritorio, abrí [Rivera a las 22 h](http://localhost:8765/play.html?renderer=webgl&hour=22) con el servidor local en marcha. Elegí **Jugar**.

| Tecla | Función |
| --- | --- |
| W / S | Acelerar / frenar y luego retroceder. Shift ya no da potencia extra. |
| A / D | Girar a izquierda / derecha. También sirven las flechas. |
| Espacio | Frenar incluso con el acelerador apretado. |
| Q / E | Señalero izquierdo / derecho. Repetí la tecla para apagarlo. |
| B | Encender o apagar las balizas. Reemplazan al señalero activo. |
| L | Pasar de automático a baja, alta, apagado y volver a automático. |
| N | Alternar día y noche para comprobar el modo automático. |

Al completar un giro hacia el lado indicado y enderezar el volante, se cancela el señalero. Las balizas siguen funcionando al bajar del auto. En el dron, Q y E siguen controlando la altura.

Probá dar un toque corto a A o D por encima de 43 km/h. La dirección entra más gradualmente y se centra antes al soltar. El efecto aumenta hasta unos 79 km/h. A baja velocidad se conserva la respuesta para maniobrar.

[Escuchar la muestra del motor](motor.mp3). Son diez segundos sintetizados con el mezclador Web Audio del juego y una secuencia de velocidad programada. Incluye el relé de los señaleros, ralentí, aceleración hasta 26 m/s, cambios de marcha, desaceleración y frenado.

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
