# Taxi 1057 · Citroën C-Elysée

En la versión de escritorio, abrí **Menú → Vehículo → Taxi · Citroën C-Elysée**. También podés abrir [el taxi directamente](http://localhost:8765/play.html?vehicle=taxi) al servir el juego en el puerto 8765. La elección queda guardada en ese navegador.

[Video de la prueba con audio](taxi-1057.mp4) · [Teclas y modos de iluminación](README.md)

[Comparar el motor anterior y el actual](motor-comparacion.mp3). Cada tramo dura diez segundos. La versión anterior suena primero y la nueva empieza a los 10,6 s. Ambas usan la misma aceleración con el pedal a fondo hasta el límite anterior de 68,4 km/h. En la nueva versión, al cesar la aceleración bajan la carga y las revoluciones.

![Freno e intermitentes con las ópticas separadas](taxi-freno.jpg)

## Cortas, largas y señaleros

[Ver la prueba de 16 segundos](faros-1057.mp4). El taxi está detenido en el mismo lugar a las 15 h y a las 22 h. La cámara mira hacia adelante desde detrás del vehículo. El recuadro muestra una captura frontal del juego por cada modo de luz y horario.

| Prueba | Día | Noche |
| --- | --- | --- |
| Apagadas | 0 s | 8 s |
| Cortas | 1 s | 9 s |
| Largas | 2,6 s | 10,6 s |
| Vuelta a cortas | 4,2 s | 12,2 s |
| Señalero izquierdo | 5,2 s | 13,2 s |
| Señalero derecho | 6,6 s | 14,6 s |

Los señaleros se prueban con las cortas encendidas. Se usaron los controles L, Q y E del simulador, sin activar las balizas. La prueba se capturó en WebGL 2 a 5 cuadros por segundo para los faros y 10 para los señaleros. El motor al ralentí y el relé se reprodujeron con la síntesis del juego a partir de la telemetría.

## Luz sobre la calle

[Ver la prueba de balizas y freno con audio](luces-1057.mp4). Con el taxi detenido, la cámara muestra la parte trasera y el frente a las 15 h. A las 22 h se ve el freno junto con las balizas en seco y luego el destello sobre asfalto mojado.

La izquierda muestra la pausa entre destellos y la derecha, las balizas encendidas. Arriba son las 15 h y abajo las 22 h.

![Comparación de la luz de las balizas sobre el asfalto seco](luces-1057.jpg)

Cada óptica ilumina superficies cercanas como el asfalto, el cordón y la vereda. El brillo depende del ángulo de visión y la rugosidad del material. Es una aproximación local de hasta 3,5 m sin sombras propias. Un obstáculo intermedio puede dejar pasar luz.

Para esta prueba se fijó la cámara en el juego con WebGL 2 y se capturaron 10 cuadros por segundo a 960 × 540 con sombras de 1024 y sin antialiasing. El video se escaló a 720p y el audio del motor y del relé se reconstruyó a partir de la telemetría. La frecuencia de captura no mide el rendimiento del juego.

## Recorrido

- Salida sobre Rivera con balizas, señalero derecho y aceleración.
- Giro hacia Solano López. Al enderezar la dirección se cancela el señalero.
- Acelerador a fondo hasta alcanzar el límite normal. Se mantiene presionado para escuchar la transición a velocidad constante.
- Frenado y vista nocturna de las balizas. La iluminación ámbar sigue las estrías delanteras y la franja transparente trasera del modelo. La luz de freno funciona de manera independiente.

Para probar una misión, avanzá por Solano López y pulsá **T** en un tramo con ruta confirmada. Durante el viaje podés usar **Q**, **E**, **B**, **L** y la bocina con **H**. Para cancelar el viaje usá **K**.

## Captura

Se usó el juego en Chromium con WebGL 2 y entradas programadas a 60 pasos por segundo. Se capturaron 12 cuadros por segundo a 800 × 450, con sombras de 1024 px y sin oclusión ambiental ni reflejos planares. El MP4 se escaló a 720p para incorporar la lectura de velocidad y luces. Incluye tomas exteriores y una cámara de seguimiento con el campo de visión ajustado. La cadencia del video no mide el rendimiento del juego.

El audio se renderizó con el sintetizador Web Audio del juego a partir de la velocidad, acelerador, freno, deslizamiento, vehículos cercanos y destellos de cada paso. La grabación corresponde a conducción libre.

## Modelo

[Citroen C-elysee de Nieve5677](https://sketchfab.com/3d-models/citroen-c-elysee-365c36efd01f4ab094a61484de40b4a7), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). [Adaptaciones y atribución](../../../../web/public/models/elysee-taxi.md). El modelo jugable usa la malla de mayor detalle de la variante taxi de #394 y los cuatro pivotes del sedán.
