# Solano López · vidrieras y balcones

Comparación con `main` en 9e1895a9. Chromium con SwiftShader, 760 × 430, calidad media y la misma cámara en cada par. El tránsito puede cambiar. Las capturas son del simulador.

| Cámara | Antes | Después |
|---|---|---|
| solano_noche · 21 h | ![Antes de noche](noche-base.jpg) | ![Comercios iluminados](noche.jpg) |
| solano_brisas · 14 h | ![Antes en Las Brisas](brisas-base.jpg) | ![Borde ondulado y vidriera](brisas.jpg) |
| solano_locales · 14 h | ![Antes en Huracán y Actitud](locales-base.jpg) | ![Marquesina y toldo](locales.jpg) |
| solano_san_pedro · 14 h | ![Antes en San Pedro](san_pedro-base.jpg) | ![Frente de la fiambrería](san_pedro.jpg) |
| solano_olaplex · 14 h | ![Antes en Olaplex](olaplex-base.jpg) | ![Umbral y vidrio](olaplex.jpg) |
| solano_celosia · 14 h | ![Antes en la torre baja](celosia-base.jpg) | ![Barandas y celosía](celosia.jpg) |

## Qué se pudo verificar

- La [vista lateral de Las Brisas](https://www.mapillary.com/app/?pKey=229740845588986) permite distinguir el borde ondulado encima del vidrio. Es una toma antigua y el detalle podría haber cambiado.
- Las vistas de [Huracán](https://www.mapillary.com/app/?pKey=1468927314716793), [Actitud](https://www.mapillary.com/app/?pKey=1861327531098149) y [San Pedro](https://www.mapillary.com/app/?pKey=1494664585463237) orientan los cambios en toldos, luz y marquesinas.
- [La celosía y el cartel de Olaplex](https://www.mapillary.com/app/?pKey=1504604921073688) aparecen en veredas opuestas. La altura del umbral se ajustó al terreno del simulador. La separación y el tinte de las barandas son aproximados.

[Registro de imágenes de Mapillary y datos geográficos](../../../pipeline/solano.md)

## Cómo funciona

Las siete aberturas de los cuatro frentes comerciales se dibujan en una malla compartida. El shader calcula dónde incide la mirada en un recinto virtual de 3,4 m de fondo. Una capa a 48 cm representa el plano de exhibición en los locales con mostrador. Las profundidades, siluetas, luces y horarios son recursos de simulación. Las fotos exteriores no permiten reconstruir los interiores reales. El quinto edificio usa el material de vidrio existente con un tinte propio para los balcones.

El atlas de carteles comparte el ciclo de luz del simulador. El efecto nocturno alcanza los nueve carteles del conjunto. Se mantienen las mallas LiDAR y las comprobaciones de anclaje por segmento. No se incluyen fotos ni pesos de modelos.

## Reproducción

Desde `web/` ejecutar `npm run build` y `node tools/check-solano.mjs`. Con el servidor local en el puerto 8765, las vistas se pueden repetir con Playwright usando el siguiente comando.

```sh
HIDE_HUD=1 SHOT_WIDTH=760 SHOT_HEIGHT=430 python tools/screenshots.py '&quality=medium' solano_noche solano_brisas solano_locales solano_san_pedro solano_olaplex solano_celosia
```
