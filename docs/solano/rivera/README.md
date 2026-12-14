# Rivera y Solano López

Capturas del simulador a las 14 h con Chromium, SwiftShader y calidad media. Las cámaras son idénticas en ambas columnas. La primera muestra la versión local 60cc235. La segunda combina las correcciones de esta rama con los cambios en la rama principal hasta 127e85d. También cambian el arbolado, el alumbrado y las marcas viales.

| Cámara | Antes | Después |
|---|---|---|
| tata_rivera | ![Rivera antes](rivera-base.jpg) | ![TaTa Express y Grido](rivera.jpg) |
| tata_esquina | ![Esquina antes](esquina-base.jpg) | ![Dos frentes de TaTa](esquina.jpg) |
| tata_solano | ![Solano antes](solano-base.jpg) | ![TaTa sobre Solano](solano.jpg) |
| farmashop_rivera | ![More antes](more-base.jpg) | ![Farmashop sobre Rivera](more.jpg) |
| farmashop_solano | ![Base de la torre antes](torre-base.jpg) | ![Retorno de Farmashop](torre.jpg) |

Las capturas de marzo de 2025 aportadas por el usuario y las vistas de Mapillary de [Solano](https://www.mapillary.com/app/?pKey=1623818222260042), [Rivera](https://www.mapillary.com/app/?pKey=1418194913855844) y [Farmashop](https://www.mapillary.com/app/?pKey=1403506297500113) se usaron como referencia. Los rótulos se dibujan con Canvas y tipografías disponibles en el navegador. No se distribuyen las fotografías. La separación de TaTa y Grido, el ancho de las aberturas, las alturas y las franjas de vereda son estimaciones. La envolvente de esa esquina sigue condicionada por el hueco de la exportación municipal. La farmacia sigue cinco tramos de la torre 864. Se toma la altura de la entrada sobre el terreno porque la base LiDAR queda aproximadamente 1,5 m por debajo. La altura de la marquesina se conserva a lo largo de la curva. No se modelaron interiores nuevos.

## Veredas

La corrección de altura incluye el arco completo del cordón de TaTa. Antes quedaban vértices hasta 96 cm por encima del terreno en el borde del recorte. La prueba recorre ambos niveles del cordón y la vereda del cruce. La pendiente general de la avenida se mantiene. Frente a la farmacia, una sola superficie conecta la fachada con la vereda, siguiendo los cambios de dirección del edificio.

Sobre Rivera, el borde estimado dejaba una franja de terreno sin cubrir. El piso de Farmashop ahora termina en los vértices de la vereda municipal. La prueba verifica que los 29 segmentos compartan los dos extremos, incluida la altura, con los triángulos originales.

| Antes de conectar el piso | Tras conectar el piso |
|---|---|
| ![Franja sobre Rivera](more-sin-empalme.jpg) | ![Empalme sobre Rivera](more.jpg) |
| ![Hueco frente a Farmashop](torre-sin-vereda.jpg) | ![Frente pavimentado](torre.jpg) |

## Señalización

| Solano López | Verdi | Cruce hacia Rivera |
|---|---|---|
| ![Placa Solano](placa.jpg) | ![Placa Verdi](verdi.jpg) | ![Brazo del semáforo](verde.jpg) |

Las [placas de Rivera y Solano](https://www.mapillary.com/app/?pKey=1403506297500113) y [Juan M. Espinosa](https://www.mapillary.com/app/?pKey=2159148661579595) orientan el color y la jerarquía tipográfica. Se conserva la dirección de los ejes y el nombre del inventario municipal, salvo ajustes de ortografía y abreviaturas. Se omiten cuatro etiquetas de vías sin denominación, la publicidad y la numeración de cuadra sin verificar. Las flechas dobles de Solano se basan en la vista de Rivera. La revisión por foto no abarca los 69 postes.

Los 65 semáforos de 19 cruces se mantienen verdes para todos los sentidos. Los vehículos reciben el mismo estado. El ciclo previo queda desactivado mediante `FIXED_GREEN` en `traffic.js`. Este modo permite entradas simultáneas de tránsito transversal.

## Reproducir

Desde `web/`, con Chromium y Playwright instalados y `public/` servido en el puerto 8765, ejecutar los siguientes comandos.

```sh
npm run build
node tools/check-signals.mjs
node tools/check-solano.mjs
HIDE_HUD=1 SHOT_WIDTH=760 SHOT_HEIGHT=430 python tools/screenshots.py '&quality=medium' tata_rivera tata_solano farmashop_rivera farmashop_solano tata_esquina placa_solano placa_verdi semaforo_rivera
```
