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

## Etapa 7 y Gráficos 4A · Carga por rueda

[Ver GT](etapa7-gt.mp4) · [Ver taxi](etapa7-taxi.mp4) · [Tiempos por cuadro en milisegundos](tiempos-etapa7.json)

En Rivera, soltá el acelerador a 50 km/h y cambiá de dirección dos veces. El GT se asienta antes. El taxi tarda más en descargar la rueda delantera exterior y necesita más espacio para completar la curva. Probá también frenar con Espacio y volver a acelerar. La cámara se acerca durante la frenada y se aleja al recuperar velocidad. Conserva el barrido contra obstáculos.

El reparto entre las cuatro ruedas se calcula con la aceleración, la altura del centro de masa, la trocha y el reparto de rigidez al balanceo. La carga modifica la respuesta de los neumáticos y el tamaño de su sombra. Las cuatro sombras usan una sola malla adicional. El material del neumático, la óptica y la suciedad junto al guardabarros se calculan en los materiales existentes.

### Revisión de carrocería

[Comparar los acabados del GT y el taxi](revision-acabados.mp4). A la izquierda se ve la primera entrega de la etapa 7 (`16308ec`). A la derecha se ven los acabados revisados con los vehículos intactos en la rama de daños. Se repiten el encuadre y las condiciones de luz en Play a las 13 h, con WebGL 2 a 896 × 504 por vista.

- GT desde el inicio. Las dos aletas de cada entrada inferior comparten la malla de las molduras. Cada faro tiene un borde y un núcleo de distinta intensidad.
- Taxi desde 3,2 s. El material modula la emisión de cada reflector antes del mapeo de tonos. Desde 6,4 s se ven la junta del baúl y el relieve del paragolpes trasero. Se mantiene la gráfica del coche.
- Los tiempos de rendimiento publicados abajo corresponden a la entrega original.

### Cómo leer los videos

Cada toma repite la posición, velocidad inicial, hora, clima y controles de `652696a`. La escena diurna usa la cámara jugable. La toma nocturna sigue de costado la frenada y la de lluvia sigue el derrape desde atrás. La lluvia se probó a las 13 h en el GT y a las 22 h en el taxi. Los ángulos indican balanceo y cabeceo respecto de la calzada o deslizamiento entre rumbo y trayectoria. El sonido se reconstruyó con el sintetizador del juego y la telemetría de la rama. La repetición a media velocidad es silenciosa. En cada vista se capturaron diez imágenes por segundo de simulación a 60 Hz.

### Costo en el entorno de prueba

Chromium con SwiftShader por CPU, WebGL 2 a 512 × 288, sin tránsito ni peatones. Se usó [vehicle_frame_cost.py](../../../../web/tools/babylon/vehicle_frame_cost.py) con esa resolución y cinco cuadros por pasada. Se excluyeron tres cuadros de calentamiento por versión y caso. Se alternó el orden A/B y B/A con la misma cámara y control, incluyendo la espera de WebGL con `readPixels`. El total divide 60 cuadros por la suma de sus tiempos. La muestra corta incluye variabilidad del servidor y no permite inferir los FPS en GPU física. Para medir en una PC con GPU, usá `--hardware` con los dos bundles sin minificar.

| Escena | FPS antes | FPS después | Variación |
| --- | ---: | ---: | ---: |
| GT · día | 0,934 | 0,909 | -2,7 % |
| GT · noche | 0,850 | 0,875 | +3,0 % |
| GT · lluvia | 0,387 | 0,381 | -1,6 % |
| Taxi · día | 1,027 | 0,995 | -3,1 % |
| Taxi · noche | 0,898 | 0,897 | -0,1 % |
| Taxi · lluvia | 0,341 | 0,350 | +2,5 % |
| **Total** | 0,609 | 0,610 | +0,0 % |

## Etapa 6 y Gráficos 3 · GT y taxi

[Ver choques y cordones con sonido](impactos.mp4) · [Ver conducción de día, de noche y con lluvia](graficos-3.mp4) · [Descargar tiempos de cuadro en ms](tiempos-etapa6.json)

### Qué probar al manejar

- Cruzá un cordón en diagonal a 18 km/h. El primer neumático comprime su suspensión antes que el segundo eje. El GT recupera la altura más rápido que el taxi. Un escalón fuerte puede restar velocidad. Al bajar un desnivel las ruedas pueden perder apoyo. Con las cuatro en el aire se conserva la trayectoria hasta el aterrizaje.
- Compará un toque de frente contra el centro del paragolpes con un golpe en una esquina. La masa, la velocidad relativa y el punto de contacto determinan el impulso y el giro. El tránsito puede desplazarse lateralmente y recuperar su carril. Los vehículos estacionados y los ómnibus conservan su trayectoria o posición. La cámara y el audio reaccionan al golpe y al roce. No hay deformación de chapa.
- Probá una corrección rápida con A y D en mojado. La dirección tarda más en invertir la carga. El giro que deja un choque y la velocidad lateral tardan más en disiparse con lluvia. La adherencia disponible depende de cuántas ruedas siguen en contacto.
- En el menú de Play elegí **Detalle del auto**. En **Bajo** se desactiva el panorama local. **Medio**, el valor inicial, actualiza el reflejo de la calle aproximadamente seis veces por segundo. **Alto** también representa el entorno detrás del auto en los retrovisores y actualiza el panorama unas doce veces por segundo. La opción se guarda separada de la calidad general.

Los reflejos usan una textura de 192 × 64 que representa alturas de edificios, árboles y siluetas del tránsito próximo. Los retrovisores muestran una aproximación del entorno y no sirven para medir distancias. El acabado de la pintura varía en puertas y pasarruedas. La cubierta se ensancha con la carga y se suaviza el dibujo al girar. Las sombras de contacto, los haces de luz y las marcas de derrape se calculan en el juego. La intensidad del agua levantada por las ruedas varía con la velocidad y la ubicación. Las gotas se deslizan sobre chapa y cristales.

### Cómo leer las comparaciones

A la izquierda se ve `f1dd05d` y a la derecha esta etapa con detalle medio. Cada secuencia en movimiento se repite. Se escucha primero la versión anterior y después la nueva. Se reprodujeron los datos de cada pasada en su sintetizador Web Audio a 60 Hz. Los cortes de detalle y los cuadros detenidos son silenciosos.

| Inicio | Choques y cordones | Inicio | Conducción y gráficos |
| --- | --- | --- | --- |
| 0 s | GT contra la esquina de un hatchback | 0 s | GT de día, reflejos y giro en S |
| 5,8 s | Taxi contra el lateral del hatchback | 5,4 s | Taxi de día, pintura y ruedas |
| 11,6 s | GT en el cordón | 9,4 s | GT de noche, ópticas y chapa |
| 17 s | Taxi en el cordón | 13,4 s | Taxi de noche, aceleración |
| | | 19 s | GT con lluvia de día, freno de mano |
| | | 23,8 s | Taxi con lluvia de noche, freno de mano |

Ambas cámaras acompañan al auto con idéntico desplazamiento en el mundo. Los choques se prepararon con un vehículo de tránsito detenido, a 45 km/h de velocidad inicial del jugador. El rumbo es la variación respecto de la orientación inicial. La suspensión indica la altura de la carrocería respecto del plano que forman las ruedas. Las otras pruebas se hicieron sin tráfico ni peatones, con igual posición inicial, velocidad, hora, clima y secuencia de teclas. Play se capturó en WebGL 2 a 480 × 270 por vista, un cuadro cada seis pasos de 60 Hz. El montaje a 30 fps repite cada captura tres veces.

### Rendimiento en este entorno

Chromium con ANGLE y SwiftShader por CPU, sin GPU física. Se usó el método de [vehicle_frame_cost.py](../../../../web/tools/babylon/vehicle_frame_cost.py) a 480 × 270, en dos pasadas consecutivas, primero la base y luego la rama. Se fijó la velocidad inicial de cada cuadro en 8 m/s con W, sin peatones ni tránsito. Tras tres cuadros de calentamiento se midieron diez por caso, sin captura ni codificación. Cada muestra incluye un paso de física, la actualización de la cámara, el dibujo y la espera de WebGL con `readPixels`. Los FPS equivalen a cuadros divididos por tiempo total. El resultado global pondera por tiempo y usa los 60 cuadros de cada versión.

| Escena | FPS antes | FPS después | Variación |
| --- | ---: | ---: | ---: |
| GT · 13 h | 0,886 | 0,904 | +2,0 % |
| GT · 22 h | 0,816 | 0,717 | -12,1 % |
| GT · 13 h con lluvia | 0,368 | 0,370 | +0,6 % |
| Taxi · 13 h | 1,004 | 0,821 | -18,2 % |
| Taxi · 22 h | 0,893 | 0,912 | +2,1 % |
| Taxi · 22 h con lluvia | 0,312 | 0,315 | +1,0 % |
| **Total** | **0,577** | **0,561** | **-2,8 %** |

Las muestras son breves y la carga de CPU del entorno puede variar. Estos valores sirven para revisar el costo en software. Para estimar los FPS en una PC hace falta repetir la prueba con GPU y resolución de juego.

La toma del cordón se repitió tras separar la respuesta de la suspensión a escalones pequeños del umbral para perder contacto. Las otras tomas del GT y sus tiempos se obtuvieron antes de ese ajuste y del cambio de rebote contra vehículos estacionados. En la prueba de choque se usó un vehículo de tránsito con libertad para moverse.

## Etapa 5 y Gráficos 2 · GT y taxi

[Comparar la conducción y el sonido](etapa5.mp4) · [Comparar materiales, luces y lluvia](graficos-2.mp4)

El GT usa una caja automática de seis marchas y tracción trasera. El C-Elysée usa cinco marchas y tracción delantera. La marcha y las revoluciones determinan el empuje, la retención al soltar W y el sonido del motor. Un cambio interrumpe parcialmente el empuje durante 190 ms en el GT y 290 ms en el taxi. Al volver a acelerar, la caja puede rebajar si hay margen de revoluciones. El agarre del eje motriz limita cuánto empuje llega al suelo. El giro extra de las ruedas, el sonido de patinamiento y el agarre lateral usan la misma estimación de deslizamiento.

La cámara de seguimiento abre gradualmente el campo visual con la velocidad. Siguen vigentes los controles de arriba. El volante, la caja y el frenado de los ómnibus no cambian.

### Cómo leer los videos

La izquierda muestra `39a553b` (etapa 4 y Gráficos 1). Cada maniobra se reproduce dos veces. Se oye primero la síntesis anterior y luego la nueva, ambas con el mezclador Web Audio del juego y los datos de cada pasada. A la izquierda se indican las rpm que generaba el audio. A la derecha también se ve la marcha que usa la física.

| Inicio | Prueba | Resultado al último cuadro, antes → después |
| --- | --- | --- |
| 0 s | GT a las 13 h. W durante 3,5 s | 59,7 → 59,2 km/h |
| 7,2 s | Taxi a las 22 h. Desde 43,2 km/h, soltar el acelerador 0,6 s y acelerar 2,3 s | 67,2 → 65,4 km/h |
| 13,2 s | GT a las 13 h con lluvia. W durante 2,5 s | 34,4 → 35,8 km/h |
| 18,4 s | Taxi a las 22 h con lluvia. W durante 2,5 s | 23,5 → 27,4 km/h |

Las dos versiones arrancan en Rivera con el mismo encuadre relativo, reloj, clima, velocidad y teclas, sin tránsito ni peatones. La cámara de prueba acompaña a cada vehículo, por lo que un poste puede cruzar el cuadro en distintos momentos. Se capturó Play en WebGL 2 a 576 × 324 por vista, un cuadro cada seis pasos de 60 Hz. El montaje a 30 fps repite cada captura tres veces.

El segundo video combina planos fijos, un barrido de los limpiaparabrisas y arranques en lluvia. En seco, mirá las pinzas detrás de las llantas del GT y la pintura sobre los guardabarros. De noche, compará las ópticas. Con lluvia, mirá las gotas sobre el capó y el vidrio, el área que despejan las escobillas y el agua detrás de las ruedas. Las escobillas son una proyección animada sobre el cristal. El agua, el polvo y el humo de las ruedas usan una sola malla reutilizable. La flota comparte el mojado y el secado gradual del acabado exterior.

Las imágenes y la medición mantienen la calle previa al ajuste de postes de `1cc78be`. Los primeros planos ya incluyen el último ajuste de grano de la pintura. Después de medir los FPS se ajustaron la posición de los faros del GT, el humo al detenerse y las escobillas. El primer plano del barrido incluye la corrección de las escobillas sobre la calle de `1cc78be`.

### Pruebas en recta virtual

| Vehículo | 0 a 100 km/h en seco, antes → después | 0 a 100 km/h con lluvia, antes → después | Máxima en seco |
| --- | ---: | ---: | ---: |
| GT | 7,50 → 7,48 s | 10,00 → 8,68 s | 150 km/h |
| Taxi | 11,48 → 11,62 s | 15,68 → 12,58 s | 130 km/h |

Medido con W desde reposo en llano a 60 Hz. Los tiempos en seco cambian poco. En lluvia, la pérdida de empuje depende de la carga sobre el eje motriz y se reduce al subir de marcha. Son valores de jugabilidad. Para repetir la prueba, ejecutá `node --test tools/babylon/automatic.test.mjs` desde `web`.

### Rendimiento

| Vehículo y clima | FPS antes | FPS después | Variación |
| --- | ---: | ---: | ---: |
| GT · 13 h | 1,262 | 1,242 | -1,6 % |
| GT · 22 h | 0,958 | 0,991 | +3,4 % |
| GT · 13 h con lluvia | 0,538 | 0,564 | +5,0 % |
| Taxi · 13 h | 1,247 | 1,203 | -3,5 % |
| Taxi · 22 h | 1,151 | 1,064 | -7,5 % |
| Taxi · 22 h con lluvia | 0,498 | 0,502 | +0,7 % |

[Duración en milisegundos de cada cuadro](tiempos-etapa5.json). Chromium 156 con ANGLE y SwiftShader por CPU, cuatro vCPU compartidas, WebGL 2 a 576 × 324. Sin GPU física. Estos valores miden el costo de dibujar el cuadro y esperar su terminación en este entorno. No estiman la fluidez de una PC con GPU. Una diferencia de pocos puntos porcentuales en una muestra corta puede deberse a variación entre pasadas.

Se fijó la velocidad en 8 m/s al inicio de cada paso y se mantuvo W. Se usaron la misma cámara externa y el mismo tramo sin tránsito. Se descartaron tres cuadros de calentamiento por escena y versión. Se midieron ocho por versión, en bloques de cuatro alternando el orden (ABBA o BAAB). El cronómetro cubrió un paso, la actualización de cámara, el dibujo y la lectura síncrona de un píxel. Se calcularon los FPS como 1000 dividido por la media de milisegundos por cuadro. No se guardaron imágenes durante las muestras.

Para repetir la medición, compilá una copia de cada revisión desde su propio directorio `web`, con las dependencias instaladas. Cambiá el nombre de salida a `/tmp/despues.js` para la segunda.

```sh
node_modules/.bin/esbuild src/babylon/civilian-game.js --bundle --format=esm --target=es2022 --define:import.meta.url=location.href --outfile=/tmp/antes.js
```

Con los recursos de Play compilados, Chromium y Playwright instalados, ejecutá desde el `web` de la versión nueva el comando siguiente. La prueba habilita el acceso local a los objetos de simulación solo en las dos pestañas de prueba.

```sh
python3 tools/babylon/vehicle_frame_cost.py /tmp/antes.js /tmp/despues.js --chromium /usr/bin/chromium
```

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
