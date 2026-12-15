# Rivera, Solano López y Verdi

Capturas del simulador en Chromium, calidad media, a las 14 h. Las referencias fotográficas se consultaron en origen. Las imágenes de Google Maps aportadas por el usuario se usaron para comparar la disposición de los semáforos de marzo de 2025.

| Solano hacia Rivera | Rivera hacia Solano |
|---|---|
| ![Semáforo visto desde Solano](solano.jpg) | ![Semáforo visto desde Rivera](rivera.jpg) |

El poste queda a la derecha de quien se acerca al cruce. En Rivera y Solano se agregó un segundo cabezal bajo en el mismo poste y se despejaron las copas delante de las luces. Se comprobó la geometría de los 30 postes y cabezales elevados de los diez grupos del mapa. El chequeo contrasta la posición del poste con el frente de la luz, la calzada y las medianas. En Rivera y Solano comprueba además que los cuatro apoyos coincidan con la malla de vereda. En otros cruces hay franjas laterales sin malla de vereda. Queda pendiente el contraste fotográfico de cada posición fuera de la esquina.

## Edificios

| Verdi y Arrascaeta antes | Después |
|---|---|
| ![Esquina anterior](verdi-base.jpg) | ![Esquina con frente de ladrillo, rejas y bandas](verdi.jpg) |

Las mallas 607 y 608 se ajustaron sobre Verdi. El frente 745 se prolongó por Arrascaeta. Las referencias son las tomas de [enero de 2020](https://www.mapillary.com/app/?pKey=499708051154648), [mayo de 2020](https://www.mapillary.com/app/?pKey=1149618908776783) y [septiembre de 2022](https://www.mapillary.com/app/?pKey=1501799793668940). Las ventanas y rejas tienen dimensiones estimadas. La fecha y el encuadre limitan la verificación de los pisos altos.

![Basamento de las torres sobre Rivera](diamantis.jpg)

En Diamantis, las bases de las mallas 725, 606 y 568 tienen distintas cotas, pero el remate reconstruido se mantiene cerca de 14,8 m en el sistema local. Se contrastó la [vista de Rivera de 2026](https://www.mapillary.com/app/?pKey=2647459282361302) con dos vistas laterales de 2016 ([primera](https://www.mapillary.com/app/?pKey=482303326220669), [segunda](https://www.mapillary.com/app/?pKey=496608978451606)). Los perfiles, la separación y especie de las palmeras y los intervalos entre torres son aproximaciones. La intervención cubre el basamento.

## Cobertura de la red

El [mapa de avance](https://joaquin-p-olivera.github.io/montevideo-drive/cobertura/) muestra flechas al acercarse. La ficha de cada tramo vinculado indica los identificadores de vías de [© OpenStreetMap y sus colaboradores](https://www.openstreetmap.org/copyright), ODbL. Los nombres siguen el eje vial de la Intendencia de Montevideo. Se usaron las etiquetas explícitas de sentido, con coincidencia de nombre, posición y orientación. Las vías con datos ambiguos conservan el estado pendiente. Los vehículos mantienen las reglas anteriores en los tramos sin confirmar. La velocidad por defecto sigue siendo 45 km/h.

Para repetir el relevamiento, ejecutar **Buceo road inventory** en Actions o, con pyproj instalado, desde la raíz del repositorio.

```sh
python pipeline/audit_roads.py
python pipeline/street_matches.py
```

El segundo comando actualiza la red de `web/public/assets/props.json`. Ejecutarlo tras volver a exportar la ciudad. En Actions, el artefacto `calles-im` incluye la propuesta de red y sus fuentes. Publicar los cambios requiere revisar la correspondencia geográfica e incorporarlos al repositorio.

Las cámaras `semaforo_solano`, `semaforo_rivera`, `diamantis` y `arrascaeta` forman parte de la comparación visual automática. Las pruebas complementarias se ejecutan desde `web/`.

```sh
npm run build
node tools/check-signals.mjs
node tools/check-streets.mjs
node tools/check-solano.mjs
python tools/check-coverage.py
```
