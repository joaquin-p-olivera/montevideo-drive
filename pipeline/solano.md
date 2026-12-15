# Solano López entre Verdi y Rivera

Primera reconstrucción visual sobre los activos de la rama. Las fotos sirven como referencias visuales. El juego distribuye geometría y un cartel dibujado con Canvas, sin píxeles de Mapillary ni de Google. Los índices corresponden a city.json y pueden cambiar al volver a exportar la ciudad.

## Cobertura y evidencia

[Relevamiento original](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/49315945365). Se recuperaron 232 JPEG para 232 identificadores únicos, incluidos 39 de 2026 y 44 de 2025. Ninguna toma figura como panorámica. Las vistas laterales de 2016 presentan distorsión de gran angular. Se priorizó la secuencia diurna o al atardecer sobre los recorridos nocturnos. Las fotos recientes que cruzan Rivera suelen mirar a lo largo de la avenida.

Las estaciones se miden en metros desde Verdi hacia Rivera. El eje va de (-33.72, 116.13) a (-97.70, 203.07) en coordenadas locales. Se restó el origen (580350, 6137950) a las coordenadas EPSG:5382. Los valores transversales positivos apuntan al noreste. La posición calculada de varias cámaras de 2026 cae dentro de la edificación oeste. Para la asociación se compararon el orden de los frentes, retranqueos, medianeras, árboles, portones y cambios de altura contra la ortofoto municipal y los vértices de wall_pos. Los ángulos de cámara no garantizan la identificación de un padrón.

| Lado e índices | Rasgos usados | Referencias de Mapillary |
|---|---|---|
| Oeste 977 y 978 | Esquina, frentes comerciales escalonados, óptica, fiambrería y casa roja detrás | [2026](https://www.mapillary.com/app/?pKey=4453752098275657) · [lateral](https://www.mapillary.com/app/?pKey=255652213009511) · [acceso](https://www.mapillary.com/app/?pKey=1034841633589925) |
| Oeste 980 y 981 | Dos columnas de balcones, celosía, rejas y portón de madera | [2026](https://www.mapillary.com/app/?pKey=1504604921073688) · [frente](https://www.mapillary.com/app/?pKey=500459961402069) · [portón](https://www.mapillary.com/app/?pKey=916750812226850) |
| Oeste 982 y 983 | Marquesina Las Brisas y locales contiguos | [2026](https://www.mapillary.com/app/?pKey=1498101375084857) · [Actitud](https://www.mapillary.com/app/?pKey=1861327531098149) · [contiguos](https://www.mapillary.com/app/?pKey=1468927314716793) · [lateral](https://www.mapillary.com/app/?pKey=229740845588986) |
| Este 868, 869 y 870 | Esquina, negocio blanco junto al ciprés, balcones corridos | [2026](https://www.mapillary.com/app/?pKey=1593253981765469) · [esquina](https://www.mapillary.com/app/?pKey=823078421749692) · [balcones](https://www.mapillary.com/app/?pKey=321974569362878) |
| Este 872, 873 y 874 | Banda horizontal, par de ventanas altas, persianas | [frente](https://www.mapillary.com/app/?pKey=220541769510163) · [continuación](https://www.mapillary.com/app/?pKey=777724386225853) |
| Este 875, 876 y 879 | Local adelantado, planta alta y terraza junto a Rivera | [local](https://www.mapillary.com/app/?pKey=1110106396154095) · [terraza](https://www.mapillary.com/app/?pKey=1925221410977831) |

Los 15 índices cubren las mallas detectadas con vértices de pared a menos de 21 m del eje dentro del tramo. En el oeste, del metro 73 al 94, faltaban techos y paredes en la exportación. La ortofoto y las tomas de [Solano](https://www.mapillary.com/app/?pKey=1623818222260042) y [Rivera](https://www.mapillary.com/app/?pKey=1418194913855844) sustentan una envolvente comercial aproximada. El volumen de 21 × 18 m con dos alturas estimadas (4,4 y 4,8 m) no es una medición LiDAR. La altura de terreno exportada subía de 14,7 a 18,3 m. Se limita la pendiente local de la acera a partir de la rasante de la calle y se agrega colisión en una copia de la grilla. Se omite la envolvente si una exportación posterior ya tiene techo en el sector o no se reconoce la pared de 983. Las correspondencias de las divisiones comerciales, en particular en 977 y 983, y las de 873–879 son provisionales. La cantidad de paños, los colores, las profundidades y las alturas de antepechos son aproximaciones visuales. No se han verificado todos los usos comerciales actuales ni se reconstruyeron las veredas.

[Comparación de las mallas 980 y 981](../docs/buceo/balcones/). Se ubicaron los portones en la línea de los cercos exportados, a 9,08 m del eje, entre las estaciones 34,78 y 53,16 m. Cada reemplazo depende de reconocer ambos extremos de su frente en la malla.

[Comparación de Solano este, Verdi y Rivera](../docs/buceo/frentes/). En la malla 872 se comprobó la continuidad hasta el vértice del metro 48,8 con varios quiebres pequeños. Se aproximó con un solo plano entre 34,6 y 48,8. Los muretes de 873 y 874 se activan por separado al reconocer sus respectivos extremos.

## Extensión a los cinco tramos marcados

[Galerías de Actions](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/49323096247). Se seleccionaron 224 fotos entre cinco galerías, con 213 identificadores únicos. De ellos, 193 no estaban en la galería original. El relevamiento amplio de 6499 registros declara cobertura truncada. Las distancias son aproximadas y corresponden a la red local de la IM.

| Tramo | Selección y evidencia | Alcance de esta pasada |
|---|---|---|
| Solano hacia la Rambla, 198 m | 70 fotos. [Esquina](https://www.mapillary.com/app/?pKey=1265370280546133), [bloque](https://www.mapillary.com/app/?pKey=803650920583554), [balcones](https://www.mapillary.com/app/?pKey=511825273583147), [casa roja](https://www.mapillary.com/app/?pKey=2793419717586571), [parque](https://www.mapillary.com/app/?pKey=1417715065250909), [costa](https://www.mapillary.com/app/?pKey=4069525923098172) | 1208, 1047, 1196, 1193, 1189, 1187, 1209, [1201 y 1203](https://www.mapillary.com/app/?pKey=479488139994010), [1050](https://www.mapillary.com/app/?pKey=464049454858865) ([otra toma](https://www.mapillary.com/app/?pKey=463971901379886)). Las laterales de 2016 son las más útiles para las aberturas. Se cotejó Bocatti con la secuencia de 2026. |
| Solano al norte de Rivera, 115 m | 47 fotos. [Acceso](https://www.mapillary.com/app/?pKey=290243972820367), [vista en 2026](https://www.mapillary.com/app/?pKey=884338018000165) | 597, con acceso y paños de ladrillo. Vista parcial por arbolado. |
| Rivera al oeste, 104 m | 27 fotos. [2026](https://www.mapillary.com/app/?pKey=2261184518145316), [2025](https://www.mapillary.com/app/?pKey=1458770902630224) | 856, con frente de ladrillo y bandas claras. La distribución de vanos es tentativa. |
| Rivera al este, 148 m | 47 fotos. [Esquina naranja](https://www.mapillary.com/app/?pKey=1083935591462129), [torre opuesta](https://www.mapillary.com/app/?pKey=1418194913855844) | Retorno de 879 y torre 864 en el cruce. Los bordes curvos siguen puntos de la malla. El paso vertical es el del modelo exportado y no constituye un conteo fotográfico. |
| Verdi al este, 181 m | 33 fotos. [Esquina inicial](https://www.mapillary.com/app/?pKey=504982010693143), [siguiente cruce](https://www.mapillary.com/app/?pKey=1501799793668940) | Retorno de 868 y bandas de 745 junto al extremo. El arbolado limita la identificación de los frentes intermedios. |

Las intervenciones se anclan en 29 índices, además del tramo sin malla. No se completó cada parcela de los cinco corredores. Las ventanas usan vidrio sombreado y el entorno del simulador. Las transparencias de las barandas, tipografías, retranqueos y divisiones comerciales son aproximaciones. Se actualizaron las placas y el estado de los semáforos. Ver [esquina de Rivera](../docs/solano/rivera/).

## Repetir la inspección

Con los artefactos descomprimidos y las dependencias de pipeline/requirements.txt instaladas, ejecutar

```sh
python pipeline/solano_review.py mapillary-target.json gallery data/solano
```

Para los cinco corredores, ejecutar `python pipeline/mapillary_corridors.py` desde la carpeta que contiene mapillary-survey.json. Las rutas usan índices de props.json de esta versión. Cada sector de 9 m conserva la captura más reciente por sentido, lateral o panorama.

Para la cuadra inicial se generan 20 mosaicos locales y stations.json con los enlaces, fechas, secuencias, orientaciones y posiciones. Conservarlos juntos. Para una nueva exportación, verificar ambos extremos superiores de cada segmento en web/src/solano.js. El visor omite la intervención si falla cualquiera de las coincidencias espaciales (tolerancia de 18 cm). La prueba comprueba la lista de anclajes y simula una exportación con índices incompatibles.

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

### Locales del frente 983

La [vista de Actitud](https://www.mapillary.com/app/?pKey=1861327531098149) permite distinguir el rótulo angosto sobre lamas, la curva del toldo, el marco negro y un paño estrecho a la derecha. El [segundo ángulo](https://www.mapillary.com/app/?pKey=1468927314716793) confirma la franja amarilla de Huracán junto a Las Brisas. El número de contacto queda sin transcribir por falta de nitidez. Los anchos y tonos son estimaciones visuales. Las lamas se dibujan en el atlas compartido para evitar que el plano del cartel tape el relieve.

La [vista del 29 de abril de 2026](https://www.mapillary.com/app/?pKey=1494664585463237) y la [salida del frente](https://www.mapillary.com/app/?pKey=2466837997096813) muestran la marquesina de San Pedro sobre la vidriera, con acceso lateral fuera del rótulo, dos faldones y cuatro distintivos alrededor del nombre. Se representaron sus siluetas y colores aproximados. El reflejo impide confirmar las marcas y la letra chica.
