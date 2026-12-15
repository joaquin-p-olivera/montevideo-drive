# Buceo desde la calle

Comparación con `0c32590` (PR 59 integrado). Ambas versiones se ejecutaron con Chromium 156 y SwiftShader a 800 × 450, en calidad Ultra a las 13 h, con semilla 42, sin tráfico dinámico ni peatones. Las imágenes son capturas del simulador.

| Cámara de prueba | Antes | Ahora |
|---|---|---|
| More Buceo sobre Farmashop | ![Torre anterior](antes-more.jpg) | ![Torre con retranqueo y barandas](more.jpg) |
| Esquina de Verdi | ![Encuentro de fachadas](antes-verdi.jpg) | ![Bandas y persianas de esquina](verdi.jpg) |
| Solano López | ![Frente anterior](antes-tata.jpg) | ![Marquesina y letras de TaTa](tata.jpg) |
| Edificio con celosía | ![Cerramientos anteriores](antes-celosia.jpg) | ![Perfiles y vidrio](celosia.jpg) |

## Qué se pudo comprobar

- [Rivera y Solano López en Mapillary](https://www.mapillary.com/app/?pKey=1418194913855844) y las referencias aportadas de marzo de 2025 muestran las barandas con paños de vidrio, la franja vertical oscura y los apoyos cilíndricos. La proyección y el ancho del entrante se estimaron a partir de las vistas. Los 24 niveles de balcones siguen el paso de 2,90 m de la exportación municipal y la altura del cuerpo principal. Falta confirmar el conteo fotográfico piso por piso.
- Para [Verdi en 2022](https://www.mapillary.com/app/?pKey=1501799793668940) se ajustaron el encuentro de las bandas, la persiana que llega al extremo, las pequeñas ventilaciones y cuatro equipos exteriores. Las repeticiones en pisos fuera de cuadro son aproximadas.
- En [Solano López](https://www.mapillary.com/app/?pKey=1623818222260042) se revisó la marquesina de TaTa. El letrero se dibuja en el atlas del juego. El volumen de la tienda sigue siendo una estimación descrita en el [relevamiento](../../../pipeline/solano.md).
- Las [dos columnas de balcones y la celosía](https://www.mapillary.com/app/?pKey=1504604921073688) sirven para controlar reflejos y marcos. Se mantienen los dos cerramientos altos observados.

Las fotos se usaron como referencia visual. Cada enlace de Mapillary lleva a la captura y a los créditos del autor. Los materiales y la geometría se generan dentro del juego.

## Alcance

Hay 832 aberturas con cuatro perfiles cada una en la capa de fachadas personalizadas. Los perfiles se dibujan a menos de 78 m y se mantienen fuera de la captura de reflejos del barrio. Las ventanas de los edificios procedurales simulan un retranqueo de 14 cm dependiente del punto de vista. Las barras permanecen en el plano del muro. Ambos tratamientos se atenúan o se retiran con la distancia.

Se conservan los identificadores, las mallas municipales, los techos, la red vial y las colisiones. Es un refinamiento de edificios existentes. El porcentaje de edificios relevados no cambia.

## Reproducción

Las cámaras `more`, `esquina_verdi`, `tata` y `celosia` están en [visual.py](../../../web/tools/visual.py). Para la vista frontal de TaTa de esta tabla se usó `app.eye(-85,183,1.65,-96,181,2.9)` en modo de prueba. GitHub Actions usa su hora y resolución habituales para comparar ambas revisiones. Desde `web/` se puede ejecutar la serie local con Chromium de Playwright instalado.

```sh
npm ci
npm run build
node tools/check-solano.mjs
python tools/visual.py /tmp/buceo-ultra --public public --quality ultra
```

## Coste observado en la vista `more`

Se tomó el contador `app.info()` tras colocar la primera cámara del recorrido. Incluye las pasadas auxiliares de Ultra. El valor permite controlar el trabajo enviado al renderizador. La ejecución con SwiftShader no permite estimar los FPS de una GPU de escritorio.

| Versión | Llamadas de dibujo | Triángulos |
|---|---:|---:|
| Referencia | 684 | 7.648.140 |
| Prototipo con perfiles en la tanda general | 691 | 8.087.404 |
| Final con perfiles cercanos y ajustes de la esquina | 697 | 7.823.836 |

La última versión agregó 13 llamadas y un 2,30 % de triángulos respecto de la referencia en esta vista. En el prototipo los marcos también entraban en la actualización de reflejos. El lote independiente y el límite de distancia redujeron la geometría procesada pese a los detalles adicionales.
