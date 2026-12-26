# Rivera en movimiento · Del semáforo al siguiente cruce

[F0-97 · #470](https://github.com/joaquin-p-olivera/montevideo-drive/issues/470) · [Abrir la pasada completa en MP4](gt.mp4) · [Registro por cuadro](drive.csv)

**Corregiría primero los reflejos de la vereda derecha.** En el giro, la esquina de ladrillo, los troncos y el toldo rojo permiten seguir el café a pesar de las oclusiones. Después, el vidrio de la carnicería devuelve su propio cartel de cabeza. El error entra y sale en una fracción de segundo. Las fotos de 305 y 460 lo salteaban.

![Vista previa de la pasada real del GT desde Rivera hasta el siguiente cruce de Solano](preview.gif)

Vista previa reducida. Usar el MP4 a velocidad normal para juzgar la conducción y después revisar los recortes de los cuadros originales. La cámara sigue al auto sin cortes. Todo el material proviene del juego.

## 1 · P0 para PE · Reflejo invertido en Huracán

**3,750 / 3,833 / 3,917 s · ticks 315, 320 y 325.** Mirá la raya amarilla debajo de HURACÁN y buscá su duplicado en la parte baja del vidrio. Se leen letras invertidas verticalmente y una línea discontinua por encima. El efecto se parece al de un reflejo en el piso aplicado sobre una pared. En 320 el texto ya compite con el del friso.

![Tres recortes de 400 × 400 desde el mismo punto de pantalla, con el rótulo duplicado en el vidrio](huracan.png)

**Prueba de cierre.** Repetir 300–340 a un cuadro por tick, manteniendo carga e historial. PE puede aislar el reflejo plano del vidrio y la contribución del suelo por separado, registrar el paño seleccionado y verificar qué imagen recibe el material. La foto no identifica el origen del error. Aceptar si desaparece el doble invertido durante toda la pasada, la calle reflejada respeta el plano vertical y se sigue viendo el fondo. Oscurecer todos los vidrios ocultaría también la mercadería.

## 2 · P1 para PE · Cambio de brillo junto al 24

**2,417 / 2,500 / 2,583 s · ticks 235, 240 y 245.** En el cuadro central una banda clara atraviesa la puerta y la exhibición bajo el cartel express. También aparece en los cuadros 29–31 de los videos [anterior](../../../../rivera-block/drive/before.mp4) y [posterior](../../../../rivera-block/drive/after.mp4) de #466.

![Misma región de la derecha en tres instantes, con banda diagonal en el centro](glass.png)

En un cuadrado de 10 × 10 px debajo del 24, la luma media pasa de **90,2 a 132,5 y vuelve a 88,3**. Medí sobre los JPEG de 1280 × 720, con origen superior izquierdo, centros aproximados (1075, 358), (1116, 370) y (1164, 384), desde −5 hasta +4 px por eje y pesos RGB 0,2126 / 0,7152 / 0,0722. Las zonas de medición siguen el cartel a mano. La medida describe el contraste que llega a pantalla.

**Control de historial.** Repetí la toma en una sesión limpia guardando los 13 ticks consecutivos de 234 a 246. [Detalle a un décimo de velocidad](detail.mp4). Abajo están las mismas tres poses del GT. Verifiqué igualdad de posición de cámara, punto de mira y campo de visión en cada par. Ahora el brillo sigue la secuencia **101,6 → 132,6 → 129,9**. En 245 la diferencia entre tomas llega a 41,6 niveles en el mismo cuadrado.

![Mismos tres ticks empezando a renderizar en 234, con reflejo visible en los tres](short.png)

En la toma larga el café conserva el reflejo plano hasta 235 inclusive. En la corta ya no lo tiene en 235. En 240 ambas tomas registran 290 envíos al reflejo y en 245 registran 303 y 288. El historial y la frecuencia de muestreo cambiaron juntos. No alcanza para atribuir el efecto a una sola causa ni para afirmar que dura exactamente un cuadro a 60 Hz.

**Prueba de cierre.** PE puede registrar el identificador del paño activo y repetir desde 90 y desde 234 a la misma cadencia de 60 Hz. Inspeccionar 230–250 en la pasada larga. Aceptar si el borde del reflejo recorre el vidrio sin encender y apagar el paño completo al cambiar de panel, tanto a velocidad normal como al avanzar de a un tick. Conservar la lectura del 24 y los estantes.

## 3 · P1 para TA con PE · Dos veredas, la misma exhibición

**3,417–3,750 s · ticks 295–315.** El frente amarillo de la izquierda y el de toldo negro a la derecha se ven juntos durante la pasada. Se repiten dos filas de envases pequeños. A casi 68 km/h se percibe la franja de color antes que cada producto. Priorizar una masa alta asimétrica en un local y un mostrador bajo con espacio libre en el otro.

![Las dos exhibiciones a la vez, tick 305](gt305.jpg)

**5,833–5,917 s · ticks 440–445.** En la fiambrería de la derecha el reflejo pasa a azul liso mientras la vidriera todavía ocupa el borde del cuadro. El contador global del reflejo sigue activo y la distribución de niveles del conjunto se mantiene en 7/2/9. PE debería incluir este segundo caso al comprobar la transición entre paños y conservar el fondo cuando el reflejo pierde intensidad.

![Fiambrería en 435, 440 y 445. Se pierde la diagonal en el cuadro derecho](exit.png)

**6,167 s · tick 460.** En sombra vuelve a costar localizar la puerta de la óptica. TA puede probar el acceso retranqueado de [#471](https://github.com/joaquin-p-olivera/montevideo-drive/issues/471) con jamba iluminada y fondo en sombra. Preservar al simplificar la profundidad de la puerta, la silueta de la exhibición y el contraste del umbral antes que las etiquetas de productos.

![Siguiente cruce, óptica y café a la derecha](gt460.jpg)

**Prueba de cierre.** Con los rótulos tapados, dos observadores deben recordar de qué lado estaba la masa alta y dónde el mostrador después de una pasada a velocidad original. En el siguiente cruce, ambos deben marcar la misma entrada a 15 m. Confirmar a pie a 3 m que se separan tirador, jamba y fondo. La pasada actual no sustituye esas pruebas.

## Límites del dictamen

- **Conservar** el toldo, la horqueta de los fresnos y el borde del cordón. El paso del café de nivel 2 a 1 en 120 no muestra una ruptura clara desde esta cámara. El giro no resuelve el contacto del poste a 3 m ni la lectura de la puerta bajo oclusión.
- **A07 sigue abierto.** La luneta conserva un centro oscuro al abandonar el cruce y entrar en sombra en 460. PE debe repetir los tres giros de [#372](../audit/) con las mismas ópticas y cámara antes de aprobar su respuesta al cielo y las copas.
- Se comprobaron 78 imágenes fuente distintas, ticks consecutivos a intervalos de cinco, reloj de simulación, resolución, población y cero solicitudes pendientes o con error al capturar. El MP4 dura 6,50 s. Una pasada a 12 Hz puede omitir cambios breves y no permite juzgar fluidez a 30 FPS. Queda pendiente la medición física de 15 minutos en M2.

## Cómo repetir la toma

Revisión [9fe1b91](https://github.com/joaquin-p-olivera/montevideo-drive/commit/9fe1b9138257d4bf940405f5d3e010e19c9efb66), Chromium 156 con WebGPU sobre SwiftShader, Ultra, 1280 × 720, Showcase con la cuadra activa, El Ceibo, 16 h despejado, exposición fija y temporal activo. Se conservan los 100 autos y 200 peatones del escenario. El contador de población no indica cuántos se ven.

Desde `web/`, con las dependencias de [la prueba de PE](../../../../rivera-block/) y Chromium instalado, ejecutar en un directorio de salida nuevo.

```bash
npm run build
PYTHONPATH=tools/babylon:tools CHROMIUM=/usr/bin/chromium python - <<'PY'
from pathlib import Path
from solano_capture import capture

def continuous(page, resize, snap, set_hour):
    resize(1280)
    for i in range(78):
        snap(f'drive{i:03}', 90 + 5 * i, 1280)

capture(Path('gt-pass'), 'coffee', 'block', continuous, '&block=1', weather='clear')
PY
ffmpeg -framerate 12 -i gt-pass/drive%03d.jpg -frames:v 78 \
  -vf 'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p' \
  -c:v libx264 -preset medium -crf 16 -colorspace bt709 -color_primaries bt709 \
  -color_trc bt709 -movflags +faststart gt.mp4
```

La ruta usa la cámara de seguimiento y las entradas del [ensayo de conducción](../../../../../web/src/babylon/stress.js). La simulación avanza a 60 ticks/s y se guarda una imagen cada cinco ticks. El tiempo del video es `(tick − 90) / 60`. Se mantiene la duración simulada, sin interpolar cuadros. El inicio coincide con [la pasada publicada por PE](../../../../rivera-block/drive/after.mp4), que termina en 285. Las revisiones y el historial temporal de las [fotos de #462](../integrated/) difieren. Esta toma sirve para evaluar continuidad dentro de una versión.

### Cómo leer el registro

[CSV por cuadro](drive.csv) · Numeración desde cero. Posición local y velocidad del GT, distribución de instancias activas entre los tres niveles de detalle del conjunto de 19 ubicaciones y nivel del café por separado. El nivel 0 es el más detallado. `shop_reflection` indica selección de alguna superficie para reflejo plano y `coffee_reflection` identifica la del café. Ninguno mide el tamaño visible del vidrio. `people_visible` viene del contador del motor. `rgb_delta` es la media de las diferencias absolutas por canal entre JPEG sucesivos en escala 0–255. Incluye desplazamiento de cámara y tránsito. Un máximo por sí solo no prueba un salto visual.

Para el detalle corto usar una sesión nueva y otra carpeta de salida. Reemplazar el bucle por `for i in range(13):` con `snap(f'drive{i:03}', 234 + i, 1280)`. El MP4 de detalle muestra el recorte de 444 × 220 px en (836, 172) a 6 imágenes por segundo.
