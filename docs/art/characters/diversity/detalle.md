# F0-94 · Detalle de los peatones de Montevideo

[Video de caminata de 10 s](detalle.mp4) · [Indumentaria](detalle-1.jpg) · [Mochila, gorro y pañuelo](detalle-2.jpg) · [Rostros y ropa](detalle-3.jpg)

Los acercamientos comparan el reparto de #456 con esta revisión en la misma pose, con la misma cámara y luz. El video muestra a Kevin, Daniel, Ricardo y Sol en el estudio de Rivera. Para mirar estas combinaciones en el mapa de Buceo, abrir `play.html?rivera=volume&reparto=13` y probar también las parejas 12, 14 y 15.

![Indumentaria antes y después](detalle-1.jpg)

## Qué cambia

- Los 32 cuerpos incorporan oclusión ambiental de corto alcance. Se calcula sobre la pose de espera con los accesorios puestos, usando 48 rayos por vértice y un alcance de 12 cm. Se atenúa con la distancia. La compilación empaqueta el resultado como color RGB normalizado en el GLB publicado. Los tres niveles comparten los mismos vértices. Se conservan los archivos originales, texturas, materiales compartidos del cuerpo, rigs y animaciones.
- Las gorras tienen paneles, costuras y visera curva. El gorro de Ricardo tiene relieve acanalado. Los bolsos tienen fuelle, ribete y tirador de cierre. La manta tiene el borde enrollado. El chaleco sigue el escote y tiene bolsillos, ondulaciones y bandas. El pañuelo tiene pliegues y dos puntas en el nudo.
- A distancia media se omiten detalles finos y se reducen las filas y columnas de las superficies curvas. Las piezas de una misma articulación siguen agrupadas. A distancia larga se ocultan los accesorios.

![Detalle de las prendas](detalle-2.jpg)

## Costo medido

Ocho peatones de la cuarta página en el estudio de Babylon, con el mismo encuadre y niveles forzados. Las llamadas de dibujo incluyen el escenario. La columna con sombras incluye el pase de sombras.

| Nivel | Triángulos de cuerpo | Accesorios antes | Accesorios ahora | Llamadas sin sombras, antes y ahora | Llamadas con sombras, antes y ahora |
| --- | ---: | ---: | ---: | ---: | ---: |
| Cercano | 63.015 | 9.246 | 16.756 | 27 | 53 |
| Medio | 26.355 | 9.246 | 6.500 | 27 | 53 |
| Lejano | 7.461 | 0 | 0 | 15 | 29 |

Los 32 GLB comprimidos publicados pasan de 15.494.608 a 16.228.120 bytes en el entorno de prueba (+4,7 %). No se agregan solicitudes de red para la oclusión. El aumento de geometría cercana se concentra en los accesorios. La medición no estima FPS en hardware de destino.

![Rostros](detalle-3.jpg)

## Reproducción

La compilación habitual lee el archivo de oclusión ya generado. Para recalcularlo después de cambiar mallas, escala, pose o accesorios, ejecutar primero `(cd web && node tools/babylon/bake-cast.mjs)` con Blender instalado. La verificación y el video usan estos comandos desde la raíz.

```sh
(cd web && npm run build:babylon && node tools/babylon/diversity.test.mjs)
python art/characters/diversity/review.py
```

La captura requiere Playwright para Python, Pillow, Chromium y FFmpeg. El sombreado estático acompaña a los vértices durante la animación. Puede conservar sombras de la pose inicial al mover un brazo o al quitar una mochila. Las prendas siguen los huesos y pueden atravesar la ropa en flexiones extremas. El movimiento facial y la marcha siguen siendo los de la versión anterior.
