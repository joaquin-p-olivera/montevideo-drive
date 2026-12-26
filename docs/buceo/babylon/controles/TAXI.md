# Taxi 1057 · Citroën C-Elysée

En la versión de escritorio, abrí **Menú → Vehículo → Taxi · Citroën C-Elysée**. También podés abrir [el taxi directamente](http://localhost:8765/play.html?vehicle=taxi) al servir el juego en el puerto 8765. La elección queda guardada en ese navegador.

[Video de la prueba con audio](taxi-1057.mp4) · [Teclas y modos de iluminación](README.md)

[Comparar el motor anterior y el actual](motor-comparacion.mp3). Cada tramo dura diez segundos. La versión anterior suena primero y la nueva empieza a los 10,6 s. Ambas usan la misma aceleración con el pedal a fondo hasta el límite de 68,4 km/h. En la nueva versión, al cesar la aceleración bajan la carga y las revoluciones.

![Freno e intermitentes con las ópticas separadas](taxi-freno.jpg)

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
