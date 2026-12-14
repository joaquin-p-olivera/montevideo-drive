# Solano López entre Verdi y Rivera

Primera reconstrucción visual sobre los activos de la rama. Las fotos sirven como referencias visuales. El juego distribuye geometría y un cartel dibujado con Canvas, sin píxeles de Mapillary ni de Google. Los índices corresponden a city.json y pueden cambiar al volver a exportar la ciudad.

## Cobertura y evidencia

[Relevamiento original](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/49315945365). Se recuperaron 232 JPEG para 232 identificadores únicos, incluidos 39 de 2026 y 44 de 2025. Ninguna toma figura como panorámica. Las vistas laterales de 2016 presentan distorsión de gran angular. Se priorizó la secuencia diurna o al atardecer sobre los recorridos nocturnos. Las fotos recientes que cruzan Rivera suelen mirar a lo largo de la avenida.

Las estaciones se miden en metros desde Verdi hacia Rivera. El eje va de (-33.72, 116.13) a (-97.70, 203.07) en coordenadas locales. Se restó el origen (580350, 6137950) a las coordenadas EPSG:5382. Los valores transversales positivos apuntan al noreste. La posición calculada de varias cámaras de 2026 cae dentro de la edificación oeste. Para la asociación se compararon el orden de los frentes, retranqueos, medianeras, árboles, portones y cambios de altura contra la ortofoto municipal y los vértices de wall_pos. Los ángulos de cámara no garantizan la identificación de un padrón.

| Lado e índices | Rasgos usados | Referencias de Mapillary |
|---|---|---|
| Oeste 977 y 978 | Esquina, frentes comerciales escalonados, óptica, fiambrería y casa roja detrás | [2026](https://www.mapillary.com/app/?pKey=4453752098275657) · [lateral](https://www.mapillary.com/app/?pKey=255652213009511) · [acceso](https://www.mapillary.com/app/?pKey=1034841633589925) |
| Oeste 980 y 981 | Dos columnas de balcones, celosía, rejas y portón de madera | [2026](https://www.mapillary.com/app/?pKey=1504604921073688) · [frente](https://www.mapillary.com/app/?pKey=500459961402069) · [portón](https://www.mapillary.com/app/?pKey=916750812226850) |
| Oeste 982 y 983 | Marquesina Las Brisas y locales contiguos | [2026](https://www.mapillary.com/app/?pKey=1498101375084857) · [contiguos](https://www.mapillary.com/app/?pKey=1468927314716793) · [lateral](https://www.mapillary.com/app/?pKey=229740845588986) |
| Este 868, 869 y 870 | Esquina, negocio blanco junto al ciprés, balcones corridos | [2026](https://www.mapillary.com/app/?pKey=1593253981765469) · [esquina](https://www.mapillary.com/app/?pKey=823078421749692) · [balcones](https://www.mapillary.com/app/?pKey=321974569362878) |
| Este 872, 873 y 874 | Banda horizontal, par de ventanas altas, persianas | [frente](https://www.mapillary.com/app/?pKey=220541769510163) · [continuación](https://www.mapillary.com/app/?pKey=777724386225853) |
| Este 875, 876 y 879 | Local adelantado, planta alta y terraza junto a Rivera | [local](https://www.mapillary.com/app/?pKey=1110106396154095) · [terraza](https://www.mapillary.com/app/?pKey=1925221410977831) |

Los 15 índices cubren las mallas detectadas con vértices de pared a menos de 21 m del eje dentro del tramo. Queda una discontinuidad al oeste desde aproximadamente el metro 72 hasta Rivera, donde las imágenes muestran más locales. No se agregó una huella sin medir. Las correspondencias de las divisiones comerciales, en particular en 977 y 983, y las de 873–879 son provisionales. La cantidad de paños, los colores, las profundidades y las alturas de antepechos son aproximaciones visuales. No se han verificado todos los usos comerciales actuales ni se reconstruyeron las veredas.

## Repetir la inspección

Con los artefactos descomprimidos y las dependencias de pipeline/requirements.txt instaladas, ejecutar

```sh
python pipeline/solano_review.py mapillary-target.json gallery data/solano
```

Se generan 20 mosaicos locales y stations.json con los enlaces, fechas, secuencias, orientaciones y posiciones. Conservarlos juntos. Para una nueva exportación, verificar ambos extremos superiores de cada segmento en web/src/solano.js. El visor omite la intervención si falla cualquiera de las coincidencias espaciales (tolerancia de 18 cm). La prueba comprueba la lista de anclajes y simula una exportación con índices incompatibles.

```sh
cd web
npm ci
npm run build
node tools/check-solano.mjs
npm run serve
```

Desde otra terminal en web, con Playwright y Chromium instalados

```sh
HIDE_HUD=1 python tools/screenshots.py '&quality=medium' solano_sur solano_oeste solano_este solano_verdi solano_porton solano_terraza
```

Se puede indicar el ejecutable con CHROMIUM_PATH. Las fotos antiguas laterales ayudan a contar huecos. Una homografía por plano podría mejorar la medición de paños una vez corregida la distorsión. Una segmentación de ventanas como SegFormer CMP no determina el padrón ni resuelve las oclusiones. No se entrenó ni se ejecutó ese modelo.

Referencias visuales de los colaboradores de [Mapillary](https://www.mapillary.com/) bajo [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), con enlaces a los autores en cada imagen. Intersecciones © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. Geometría y ortofoto de la Intendencia de Montevideo.
