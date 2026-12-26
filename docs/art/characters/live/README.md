# F0-80 · Reacciones en el tránsito de Buceo

[**Bocina del jugador**](horn.mp4) · [**Tránsito autónomo**](traffic.mp4) · [**Aproximación y frenada**](drive.mp4)

Las tres secuencias salen de play.html en Rivera con 100 vehículos y 200 peatones simulados. Usan las entradas de teclado, la marcha, los modelos y el tránsito del juego. La cámara acompaña al peatón en la primera toma, recorre la esquina desde un lateral en la segunda y queda fija en la tercera. Los MP4 son silenciosos.

| Toma | Entrada | Evidencia |
| --- | --- | --- |
| Bocina | Una pulsación de H a los 0,75 s con el auto quieto | [Registro de gesto y giro](horn.json) |
| Tránsito autónomo | Sin entradas del jugador, del segundo 3 al 7 en la misma sesión | [Registro del peatón de la esquina](traffic.json) |
| Conducción | Reinicio, W durante 1,5 s y luego espacio | [Velocidad, freno y reacción](drive.json) |

En la primera toma el peatón mira hacia el auto y recupera la postura. En la segunda, con el jugador quieto, la peatona responde primero a la aproximación y después a una frenada de la IA. Sigue su recorrido tras el paso de la camioneta. En la última, el peatón reacciona a la aproximación del jugador. Después de la mirada inicial, la frenada del jugador provoca un sobresalto que alcanza su máximo alrededor de los 2,2 s. Los registros incluyen la hora de simulación, la causa y la fuente del gesto, el giro en radianes y la intensidad del sobresalto entre 0 y 1.

![Giro en respuesta a H](horn.jpg)

![Cruce con tránsito autónomo](traffic.jpg)

![El jugador se aproxima por Rivera](drive.jpg)

## Corrección de la caminata y la bocina

[Comparar el cruce](traffic-compare.mp4) · [Comparar el giro](horn-compare.mp4)

En el cruce, al alternar la vista del conductor con la de inspección, la peatona perdía su lugar entre los dos modelos cercanos. Al volver a aparecer retomaba el primer cuadro del ciclo aunque la simulación la había desplazado. La fase ahora se calcula a partir de la distancia acumulada de cada peatón, la escala y la longitud de zancada del modelo. La prueba de regresión reasigna el esqueleto en cada cuadro y comprueba que ambas piernas completen el ciclo.

Para la bocina se conserva el retardo individual. La mirada se orienta durante 0,52 s, se mantiene brevemente y vuelve al frente durante 0,73 s. Se redujo el movimiento de hombros y torso. En las dos tomas de bocina, el máximo de la señal de giro pasó de 66° a 48° y su velocidad máxima muestreada de 504°/s a 127°/s. Son valores de la rotación adicional repartida entre torso, cuello y cabeza, no del hueso de la cabeza por separado.

Las comparaciones reproducen el tiempo de simulación original. A la izquierda se ve la versión de d5de5d6 a 12 fps con cuadros repetidos para sincronizarla. A la derecha se ve la nueva captura a 20 fps. En el cruce también cambia el ángulo de cámara. Para regenerar las comparaciones se necesita el commit original del PR.

## Cómo funciona

Después de avanzar el tránsito y los peatones, [actors.js](../../../../web/src/babylon/actors.js) pasa las poses visibles al [módulo de reacciones](../../../../web/src/babylon/pedestrian-reactions.mjs). El cálculo usa el reloj de simulación y coordenadas este/norte en metros. Cada estado pertenece al objeto de la persona aunque cambie su índice de dibujo. Se descarta al reiniciar o tras una discontinuidad. Repetir una vista en el mismo instante conserva las velocidades y la fase.

- Se consideran peatones a 26 m o menos del observador. Para cada uno se proyecta hasta dos segundos de movimiento relativo contra la huella orientada del vehículo, con un descarte inicial a 22 m. La mirada sigue al vehículo que se acerca. Cuando hay poco margen el torso se inclina y aparece un sobresalto con recuperación gradual.
- La frenada usa el estado del jugador y para los demás vehículos una caída de velocidad superior a 2 m/s² entre muestras con tiempo positivo. El ómnibus se reconoce por la proximidad a su punto de parada cuando la simulación publica ese dato.
- H genera un impulso visual independiente del volumen, incluso sin Web Audio. El radio de bocina es de 16 m. Hay retardos individuales y se suprimen las repeticiones del teclado. Al pausar o perder foco se descartan impulsos pendientes.
- La detención se deduce del cambio de distancia recorrida. La exploración lateral del cruce solo se activa al esperar en el extremo de entrada. Dos peatones de frente que se aproximan pueden girar el torso al pasar.

La marcha y los pies siguen bajo control de GE. Se modifican las poses de torso y brazos por instancia, los vértices del torso del ciclo intermedio y los huesos de los dos modelos cercanos según la ruta gráfica. Se conserva la persona en el cuarto argumento de animate y se pasa la reacción en el quinto. No se agregan modelos ni llamadas de dibujo por gesto.

**Límite de la integración.** El retroceso con desplazamiento, la carrera evasiva y la fila de embarque del [ensayo anterior](../reactions/README.md) requieren rutas y destinos habilitados por GE. La capa visual no desplaza la raíz, interrumpe un cruce ni cambia la velocidad de marcha. No se midió rendimiento en hardware M2 o WebGPU.

## Reproducción

Desde web con las dependencias instaladas, ejecutar

```sh
npm run build
node --test tools/babylon/{actors,civilian,district-cast,pedestrian-reactions}.test.mjs
python -m http.server 8792 --bind 127.0.0.1 --directory public
```

En otra terminal desde la raíz, con Chromium, Playwright para Python, FFmpeg y ffprobe

```sh
cd art/characters/live
python smoke.py
python capture.py
python check.py
python compare.py
```

La prueba de entrada usa el juego base sin models=people y sin Web Audio. Las capturas usan WebGL 2 en Chromium con SwiftShader y rivera=volume&models=people. En la base de este PR, play.html selecciona Rocketbox mediante rivera=volume y civilian. La presencia de models=people no selecciona por sí sola un cargador diferente. Se desactivaron sombras, reflejo planar, oclusión y rebote solar en las opciones para grabar por software. Las pruebas usan test=1 para consultar el estado y avanzar el juego con las teclas reales a intervalos de 1/20 s. La frecuencia de grabación no mide FPS en tiempo real.
