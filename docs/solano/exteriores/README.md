# Materiales de Solano López y Rivera

Las dos columnas muestran capturas del simulador con la misma cámara en Chromium y SwiftShader a las 14 h. La primera corresponde al commit 2933aea del PR #2. El tránsito puede variar.

| Cámara | Antes | Materiales exteriores |
|---|---|---|
| Solano hacia Verdi a 1,65 m | ![Antes desde la calle](auto-base.jpg) | ![Vista hacia Verdi](auto.jpg) |
| Las Brisas | ![Antes en la panadería](brisas-base.jpg) | ![Pilares y vereda](brisas.jpg) |
| Portón junto a Las Brisas | ![Antes en el portón](porton-base.jpg) | ![Tablas y rejas](porton.jpg) |
| Rivera al oeste | ![Antes en Rivera](rivera_oeste-base.jpg) | ![Ladrillo en Rivera](rivera_oeste.jpg) |
| Solano hacia la Rambla | ![Antes en las viviendas](casas-base.jpg) | ![Viviendas](casas.jpg) |
| Solano al norte de Rivera | ![Antes en el acceso](norte-base.jpg) | ![Acceso detrás de los árboles](norte.jpg) |

## Evidencia y aproximaciones

Las [referencias por edificio](../../../pipeline/solano.md) sustentan la elección del ladrillo en los edificios 597, 856, 982 y 1201 y del portón en 981. Las texturas de 2 m de ladrillo y revoque son [materiales CC0 de Poly Haven](../../../web/public/textures/CREDITS.md). El shader conserva el color de cada pieza y utiliza mapas de normales para el relieve. Las tablas usan una variación direccional del grano del revoque. Las juntas, el desgaste y los brillos son aproximaciones.

La proyección de las baldosas sigue el eje local de Solano en tres tramos y conserva las coordenadas anteriores en el resto de la ciudad. El patrón y el tono se estiman visualmente. Se mantienen las geometrías de acera y cordón, los árboles, las colisiones y los interiores. La intervención se limita a edificios ya identificados.

## Reproducción

En `web/` ejecutar `npm run build`, `node tools/check-solano.mjs` y servir `public/` en el puerto 8765. Con Playwright y Chromium instalados, ejecutar el siguiente comando en otra terminal desde `web/`.

```sh
HIDE_HUD=1 SHOT_WIDTH=760 SHOT_HEIGHT=430 python tools/screenshots.py '&quality=medium' solano_norte solano_rivera_oeste solano_casas solano_porton solano_brisas solano_auto
```

## Control de materiales y geometría

La prueba de anclajes recorre tres cámaras y vuelve a la primera. Comprueba que al descartar instancias fuera de vista los datos de acabado y las filas de los carteles sigan asociados a su transformación original.

En la última cámara, hacia Verdi, el contador de Three.js registró 174 llamadas de dibujo en ambas versiones y pasó de 1.792.289 a 1.789.505 triángulos. Se quitaron 116 cajas que dibujaban juntas de mortero. Esta medición corresponde a un fotograma y no permite inferir los FPS en dispositivos reales.
