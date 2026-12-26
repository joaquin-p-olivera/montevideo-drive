# Conducción en Buceo

Para probar los controles en el juego de escritorio, abrí [Rivera a las 22 h](http://localhost:8765/play.html?renderer=webgl&hour=22) con el servidor local en marcha. Elegí **Jugar**.

| Tecla | Función |
| --- | --- |
| Q / E | Señalero izquierdo / derecho. Repetí la tecla para apagarlo. |
| B | Encender o apagar las balizas. Reemplazan al señalero activo. |
| L | Pasar de automático a baja, alta, apagado y volver a automático. |
| N | Alternar día y noche para comprobar el modo automático. |

Al completar un giro hacia el lado indicado y enderezar el volante, se cancela el señalero. Las balizas siguen funcionando al bajar del auto. En el dron, Q y E siguen controlando la altura.

Probá dar un toque corto a A o D por encima de 43 km/h. La dirección entra más gradualmente y se centra antes al soltar. El efecto aumenta hasta unos 79 km/h. A baja velocidad se conserva la respuesta para maniobrar.

[Escuchar la muestra del motor](motor.mp3). Son diez segundos sintetizados con el mezclador Web Audio del juego y una secuencia de velocidad programada. Incluye el relé de los señaleros, ralentí, aceleración hasta 26 m/s, cambios de marcha, desaceleración y frenado.

## Capturas de juego

Sedán GT en Chromium con WebGL 2. Se avanzó cuadro a cuadro para registrar el destello. El contador de FPS de estas capturas no sirve para medir rendimiento.

| Izquierda | Derecha |
| --- | --- |
| ![Señalero izquierdo](izquierda.jpg) | ![Señalero derecho](derecha.jpg) |
| Balizas con faros apagados | Luz alta entre destellos |
| ![Balizas](balizas.jpg) | ![Luz alta](alta.jpg) |
