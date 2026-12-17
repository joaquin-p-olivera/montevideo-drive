# Babylon v3 · Recorrido de Buceo

En un navegador de escritorio con WebGPU, abrir [la prueba de conducción](http://localhost:8765/babylon.html?renderer=v3). Para compilar y servir en local, seguir los pasos del [comparador](README.md). En Pages se usa la misma ruta bajo `/montevideo-drive/`. La entrada habitual del juego y los controles de imagen de v2 conservan su funcionamiento.

![Salida por Rivera](v3-rivera.jpg)

## Cómo conducir

- W acelera, S desacelera y permite retroceder. A y D giran. También funcionan las flechas. Espacio frena.
- R vuelve a la esquina. P pausa o continúa. H oculta o muestra los controles.
- Las vistas fijas reinician el auto y dejan animados el tráfico, los peatones y la vegetación. Una tecla de conducción recupera la cámara de seguimiento.
- El piloto tiene un límite de 168 m de radio alrededor de la intersección. El HUD avisa al acercarse al borde. Se puede salir en reversa o reiniciar.

## Qué incluye

La entrada v3 importa el controlador Car y la cámara de conducción de GE. El sedán conserva su escala, los contactos sobre la calzada y la orientación de los ejes. Los cuerpos de los vehículos en circulación participan en los contactos. La trayectoria de control usa 520 pasos a 60 Hz y llega a Verdi tras recorrer unos 119 m. La prueba no incluye taxi, modo a pie, misiones, audio ni streaming.

El adaptador usa los datos del barrio en metros, con origen de renderizado local en (-116, 15, -188). Agrupa las superficies en celdas de 84 m por material. Conserva triángulos de borde completos y usa las cajas de las mallas al descartar celdas. La geometría de calles llega hasta unos 240 m y los edificios de fondo hasta 280 m. Al cargar, se prepara todo el recorte. Reducir la distancia visible ahorra trabajo de dibujo, sin liberar la memoria de los sectores ocultos.

Las fachadas relevadas conservan sus intervenciones específicas. Para muros de frente compatibles sin relevamiento, el adaptador construye vanos estimados con jambas y vidrio, respetando los pisos existentes. Los marcos de More se alinean con sus losas. La cantidad de divisiones del vidrio es una aproximación. La vista Vereda conserva la posición horizontal y orientación de la [referencia de marzo de 2026](https://www.mapillary.com/app/?pKey=1632134304603562). No se incluyen imágenes de Mapillary.

![Vista de More Buceo y Farmashop](v3-more.jpg)

Las luces del cruce y los vehículos utilizan la red local de GE. Solo participan tramos con sentido registrado. Los peatones recorren los caminos peatonales. El reparto inicial se eligió para que la ruta de prueba se pueda completar con colisiones activas. Los árboles cambian de geometría a 85 m y las copas oscilan suavemente. Se reutilizan mallas mediante instancias para vehículos, personas, pisos de More y árboles.

El mapa de sombras de 2048 px acompaña al auto en un área de 63 m. Un reflejo planar local sigue la pendiente bajo el vehículo y complementa SSR. Los charcos provienen de una máscara generada. Puede haber discontinuidades en pendientes fuertes, bordes de pantalla y objetos que entran o salen del alcance de las pasadas.

## Cómo medir en una GPU física

**Medir 8 s** reinicia la escena con carga normal a la resolución de la ventana. **Estrés 1080p** ejecuta tres corridas sucesivas a 1920 × 1080 internos. Cada una calienta el motor y repite los primeros ocho segundos de conducción. No hace falta manejar. Mantener la pestaña visible y el tamaño constante. Escape cancela. Al terminar, el laboratorio restaura la resolución de la ventana y vuelve a la salida.

| Carga | Vehículos de tráfico | Peatones | Distancia de celdas | Distancia de árboles | Distancia de reflejos estáticos |
|---|---:|---:|---:|---:|---:|
| Ligera | 4 | 8 | 105 m | 100 m | 39 m |
| Normal | 8 | 20 | 157 m | 148 m | 63 m |
| Intensa | 14 | 40 | 218 m | 204 m | 95 m |

Las cantidades indican población del recorte. Las entidades visibles dependen de la cámara y la distancia.

- FPS y P95 proceden de los intervalos de animación del navegador. Incluyen presentación y espera. El objetivo provisional en PC es 60 FPS y P95 de 25 ms o menos. Los resultados por software de CI solo validan funcionamiento.
- CPU mide tiempo transcurrido en el hilo principal desde el avance de simulación hasta el envío de la escena. Puede incluir esperas del controlador. GPU usa consultas de tiempo de WebGPU y cuenta únicamente las respuestas nuevas. Si no hay muestras, se muestra un guion y el JSON devuelve null. CPU y GPU pueden solaparse.
- El historial de v3 es independiente del de v2. **Descargar JSON** exporta hasta 12 corridas locales con resolución, carga, navegador, tiempos y número de muestras. El campo triangles cuenta los triángulos de entrada de las mallas agrupadas y el sedán base. Excluye las copias instanciadas y las pasadas adicionales.
- La prueba de v2 movía la cámara 2,4 m con el coche detenido. La prueba de v3 recorre la calle. Los tiempos entre ambas escenas no aíslan el coste de un motor.

## Reproducir las comparaciones

Desde web con Chromium de Playwright, Pillow, FFmpeg y DejaVu Sans instalados.

```sh
npm run build:babylon
node --test tools/babylon.test.mjs tools/babylon/*.test.mjs
python tools/babylon/review.py ../comparison --backend v2
python tools/babylon/drive.py ../normal --steps 37
python tools/babylon/drive.py ../intense --level 2 --steps 19
python tools/babylon/films.py ../comparison ../normal ../intense ../films
```

El primer video compara encuadres idénticos en v2 y v3. El segundo muestra el recorrido normal e intenso y comprueba la coincidencia de posición y rumbo en los puntos comparados. Ambos se codifican en 720p. Los tiempos de reproducción son de presentación y las capturas espaciadas no representan la fluidez real.

Datos abiertos © Intendencia de Montevideo. Vías © [OpenStreetMap y colaboradores](https://www.openstreetmap.org/copyright), ODbL. [Créditos de texturas](../../../web/public/textures/CREDITS.md).
