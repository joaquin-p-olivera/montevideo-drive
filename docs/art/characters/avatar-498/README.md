# Avatar jugable en Play · #498

Al bajar del auto con **F**, Play usa la variante femenina F08 de Rocketbox. Comparte las texturas con el reparto urbano y tiene su propio esqueleto de 80 huesos. La mochila se mueve con el torso. Si falla la carga del modelo, sigue disponible el avatar anterior.

[Reposo y órbita completa](reposo.mp4) · [Caminata, carrera y frenada](recorrido.mp4)

![Play al bajar del auto en Av. Rivera](play.jpg)

## Cómo verificarlo

1. Abrí `play.html` sin parámetros, elegí **Jugar** y bajá con **F** cuando el auto esté quieto.
2. Girá la cámara con la flecha derecha. Mirá la forma de los hombros, la posición de las manos y la luz en la cara al pasar por el frente.
3. Caminá con **W**, mantené **Shift** para correr, soltá primero **Shift** y después **W**. Al parar, la jugadora debe recuperar la postura de reposo.
4. Probá saltar con **Espacio** y volver a una puerta delantera para subir con **F**. La jugadora debe desaparecer al subir.

## Captura

La imagen con interfaz corresponde al arranque normal en Chromium con cambio automático a WebGL 2. Los videos comparan la base `36664eb` a la izquierda y el cambio a la derecha en Av. Rivera. Ambos usan el reparto normal de `play.html?test=1&renderer=webgl&hour=12&weather=clear`. El parámetro de prueba permite avanzar el reloj de Play en pasos fijos. Se ocultó la interfaz para ver el cuerpo entero.

Tras bajar del auto, se dejó pasar un segundo. A partir de ahí se capturó un cuadro cada cinco pasos de 1/60 s. Se mantuvo la flecha derecha en los cuadros 4–44, **W** en 54–111 y **Shift** en 85–104. Los clips muestran 12 cuadros por segundo de simulación y no miden el rendimiento del equipo. El tránsito y los peatones de fondo pueden variar. La toma se hizo en la intersección de inicio de Play, con luz de mediodía.
