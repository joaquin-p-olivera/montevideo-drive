# F0-68 · Contenedores y papeleras de Rivera

[Fuentes y modelos](../../../../../art/technical/rivera/bins/) · [Pasada de cámara](pass.mp4) · [Mediciones](stats.json) · [Inventario](inventory.json)

## Contenedor limpio

La variante `clean` retoma la caja recta de 1,78 × 1,13 m, las cuatro nervaduras por cara y el borde continuo de la tapa del [modelo en uso](../../../../../web/src/street-container.js). Usa zonas del atlas sin óxido ni grafitis. Mantiene los reflectantes, la señal, el pedal y las ruedas del kit. Comparar con la versión marcada en la misma posición y con la misma luz.

| Distancia | Frente | Tres cuartos |
|---|---|---|
| 3 m | ![Limpio de frente](clean-front-3.jpg) | ![Limpio en calle](clean-angle-3.jpg) |
| 15 m | [Frente](clean-front-15.jpg) | [Calle](clean-angle-15.jpg) |
| 40 m | [Frente](clean-front-40.jpg) | [Calle](clean-angle-40.jpg) |

## Variantes anteriores

| Acero galvanizado | Con uso | Papelera | Pintura gastada |
|---|---|---|---|
| ![Acero](steel.jpg) | ![Marcas](angle-3.jpg) | ![Verde](basket.jpg) | ![Desgaste](worn.jpg) |

En steel y marked la cuba tiene sección octogonal, tapa curva, bisagras, tiradores, ruedas, pedal bilateral y bandas de alta visibilidad. La variante marcada suma abolladuras laterales, trazos a mano y desgaste en las aristas. La papelera tiene boca abierta, interior oscuro, listones separados, aros y dos fijaciones al poste. Geometría, señales y texturas originales de TA. La tapa y el pedal son estáticos.

## Lectura en calle

| Distancia horizontal | Frente | Desde la calzada |
|---|---|---|
| 3 m · LOD 0 | ![Frente cercano](front-3.jpg) | ![Tres cuartos](angle-3.jpg) |
| 15 m · LOD 1 | ![Frente medio](front-15.jpg) | ![Tres cuartos medio](angle-15.jpg) |
| 40 m · LOD 2 | ![Frente lejano](front-40.jpg) | ![Tres cuartos lejano](angle-40.jpg) |

Comparación fija a 6 m con [LOD 0](comparison-0.jpg), [LOD 1](comparison-1.jpg) y [LOD 2](comparison-2.jpg). El nivel medio quita tiradores, remaches y huecos entre listones. El lejano simplifica ruedas y tapa, pierde el pedal y mantiene las bandas. Las distancias son muestras para revisión con PE. La pasada usa LOD 0 fijo, cámara a 6 m/s y 61 cuadros a 20 fps.

## Implantación y márgenes

El [inventario local](inventory.json) conserva índices y registros de web/public/assets/props.json dentro de 300 × 300 m. Centro local (−97,92, 201,60) obtenido de la referencia de Rivera y el centro del BBOX de Buceo. Hay 15 contenedores y ninguna papelera registrada en el recorte. DE confirmó que los puntos son históricos y los rumbos se infieren de la calle. Falta verificar cada ubicación. Las cuatro parejas del ensayo son sintéticas.

Metros, Y hacia arriba, origen sobre el piso bajo el centro del recipiente. Contenedor con X paralelo al cordón y frentes ±Z según street-container.js. Envolvente máxima de 1,88 × 1,28 m y altura de 1,482 m. Papelera de Ø 0,44 m y 0,925 m de alto con poste en Z = −0,25 según furniture.js. Reservar hasta −0,322 m con la base. En el visor gira 180° para orientar el poste hacia la calle.

- [Cordón](curb.jpg) y [pedal](pedal.jpg). Vereda a Y = 0, calzada a −0,15. Cordón hasta Z = 3,15. El pedal queda a 0,16 m del borde y las ruedas apoyan en calzada.
- [Estacionamiento](parking.jpg). El extremo del sedán queda a 0,999 m del contenedor. En la sección hipotética de 5,50 m desde el cordón hasta Z = 8,65 quedan 3,197 m junto al sedán y 4,06 m junto al contenedor. Con 4,85 m de sección quedarían apenas 2,55 m junto al auto, por debajo del mínimo de ensayo de GE de 3,10 m.
- [Paso](path.jpg). La papelera comienza a 2,18 m del plano de fachada. La franja útil de GE de 1,50 m centrada en Z = 1,28 termina en 2,03. En 16 poses de marcha, el máximo lateral de la malla animada fue 0,314 m. Al sumar 0,10 m por lado según P3D, el barrido simétrico ocupa 0,829 m dentro de 1 m. El rebaje de X = 1,80 a 5,40 queda libre, con 0,31 m hasta la papelera más cercana.
- Antes de integrar, excluir sendas, paradas, accesos, rebajes y barridos de puertas en cada sitio. La prueba usa el sedán cerrado y terreno plano. No simula puertas, circulación ni colisiones.

## Presupuesto por modelo

| Variante | Triángulos 0 / 1 / 2 | Bytes GLB 0 / 1 / 2 |
|---|---|---|
| clean | 1552 / 1000 / 200 | 147272 / 95380 / 20212 |
| steel | 1580 / 884 / 204 | 149904 / 84476 / 20588 |
| marked | 1596 / 884 / 204 | 151408 / 84480 / 20592 |
| basket | 1032 / 480 / 252 | 98440 / 46544 / 25104 |
| worn | 1032 / 480 / 252 | 98436 / 46540 / 25104 |

Los 15 GLB suman 1 114 480 bytes. Mantener al lado paint.png (686 153 bytes, sRGB) y surface.png (559 193 bytes, rugosidad G y metalicidad B lineales). Dos atlas de 1024² con 7 píxeles de margen y oclusión en COLOR_0. Estimación de 10,67 MiB en RGBA8 con mipmaps si se comparten. Un material PBR opaco común. Evitar duplicar texturas al cargar distintos GLB.

En el [ensayo con clean](clean-stats.json) se sustituye solo el contenedor marcado central. Al coexistir las cinco variantes se registran cinco llamadas del kit y 16 en total, con 10 436 / 5572 / 1820 triángulos del kit. Los tres nuevos modelos agregan 262 864 bytes y reutilizan los dos mapas.

En la prueba original, ocho objetos mediante thin instances, dos por variante, suman 10 480 / 5456 / 1824 triángulos y cuatro llamadas por nivel. El contador de Babylon registra 15 llamadas con los demás módulos instanciados, sin relleno de fachada, asfalto, auto, peatón ni sombras. Mezclar niveles puede aumentar las llamadas. Capturas WebGL con Chromium y SwiftShader. Falta medir WebGPU y los 30 FPS en M2.

## Reproducción desde la raíz

Usar dependencias de web instaladas, Python 3.12, NumPy 2.3.5, Pillow 13.0.0, Playwright 1.62.0, Chromium en /usr/bin/chromium y FFmpeg con libx264.

```sh
python -m art.technical.rivera.bins.bins
python -m unittest art.technical.rivera.bins.test_bins
python -m art.technical.rivera.bins.inventory
python -m art.technical.rivera.bins.capture
python -m art.technical.rivera.bins.capture --clean
python -m art.technical.rivera.bins.capture --motion
```

El ensayo reutiliza módulos de Rivera, el [sedán del proyecto](../../../../../web/public/models/CREDITS.md) y el [peatón de P3D](../../../characters/README.md) derivado de Microsoft Rocketbox Male_Adult_07 ([licencia](../../../../../art/characters/ROCKETBOX-LICENSE.md)). El kit se entrega por separado del motor.
