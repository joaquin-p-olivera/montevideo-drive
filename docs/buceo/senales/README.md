# Señales y frentes de Buceo

Imágenes del simulador a las 14 h con Chromium, 640 × 360, calidad media, sin tráfico móvil ni peatones. La referencia anterior es `d178e8a`. Las fotos de terceros se consultaron en origen.

| Lugar | Antes | Después |
|---|---|---|
| Solano y Rivera | ![Brazo sobre TaTa](rivera-antes.jpg) | ![Brazo sobre la calzada](rivera.jpg) |
| Solano hacia la Rambla | ![Casas antes](casas-antes.jpg) | ![Remate, aleros, acceso y baldosas](casas.jpg) |

| Verdi hacia Solano | Rambla y Solano |
|---|---|
| ![Ceda el paso y lomo](verdi.jpg) | ![Cruce sin el PARE espurio](rambla.jpg) |

| Rivera | Rambla |
|---|---|
| ![45](limite-rivera.jpg) | ![60](limite-rambla.jpg) |
| Batlle y Ordóñez | Asamblea |
| ![60](limite-batlle.jpg) | ![Ceda el paso](asamblea.jpg) |

## Qué se verificó

- En la versión anterior, 20 de los 24 cabezales suspendidos quedaban fuera de los triángulos de pavimento. Otros seis postes carecían de brazo. Ahora se prueba el centro y ambos lados de cada cabezal, la posición de cada base y el sentido de la cara respecto al grupo de cruce. Los 30 semáforos se coordinan en diez grupos. Cada eje tiene 18 segundos de verde, 3 de amarillo y 2 de rojo simultáneo antes de habilitar el otro eje. Son tiempos de simulación. Los cuatro repetidores de Rivera y Solano muestran el mismo estado que el cabezal principal. El largo de cada brazo se estima a partir del ancho pavimentado. La prueba no certifica la posición real de cada poste.
- [Verdi en 2020](https://www.mapillary.com/app/?pKey=125459289567060) y [detalle de 2019](https://www.mapillary.com/app/?pKey=3756388364488034). Se ajustaron dos avisos, un CEDA EL PASO y una franja de módulos amarillos y negros. El lomo es visual. Se excluyó un auto estacionado encima.
- [Rambla y Solano](https://www.mapillary.com/app/?pKey=1997817994231226) y [segunda vista](https://www.mapillary.com/app/?pKey=835244186076117). Se quitó un PARE inferido junto al separador y se corrigió el dorso de los demás. [Rambla hacia el oeste](https://www.mapillary.com/app/?pKey=1564504251822543) muestra las viseras y la carcasa ocre.
- [Casas 1050 y 1048](https://www.mapillary.com/app/?pKey=463971901379886) y [otra toma](https://www.mapillary.com/app/?pKey=464049454858865). Referencias laterales de 2016. Los relieves, el remate y las cubiertas son aproximaciones. No se pudo comprobar el estado actual.
- [Relevamiento de señales](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/49452091292). Se contrastaron detecciones de Mapillary y datos de [© OpenStreetMap contributors, ODbL](https://www.openstreetmap.org/copyright). Se revisaron 205 fotografías únicas en dos pasadas de Mapillary. El [registro de accesos](revision.md) distingue carteles observados, correcciones y 29 PARE inferidos que siguen sin confirmación. Las posiciones se ajustaron al pavimento del simulador y son aproximadas.

## Datos por tramo

`streetRules(segment)` separa el nombre municipal, la máxima en km/h y el sentido respecto al orden de `pts`. Una máxima explícita del tramo prevalece sobre la avenida. El valor general es 45. Para el modelo se usan 60 en Rambla República de Chile y Batlle y Ordóñez, 45 en Rivera y Solano. El extracto OSM también contiene registros de 45 en la Rambla, por lo que pueden existir excepciones. Los límites por sí solos no generan carteles.

La exportación conserva los nombres municipales. La instantánea existente incorpora 46 tramos identificados de 154. El contrato admite `both`, `forward`, `reverse` y `unknown`. Sin confirmación, `allowsTravel` devuelve `null`. El indicador anterior `two_way` incluye estimaciones. Se mantiene la lógica previa de circulación y estacionamiento mientras se valida el sentido por tramo.

## Repetición desde web

```sh
npm run build
node tools/check-signals.mjs
node tools/check-streets.mjs
node tools/check-solano.mjs
node tools/check-exteriors.mjs
# Con el visor servido en el puerto 8765
HIDE_HUD=1 SHOT_WIDTH=640 SHOT_HEIGHT=360 python tools/screenshots.py '&quality=medium&hour=14&traffic=0&people=0' brazo_rivera brazo_rambla ceda_verdi ceda_asamblea limite_rivera limite_rambla limite_batlle limite_batlle_sur ceda_velazco_rivera ceda_velazco_verdi ceda_ramos ceda_ramos_oeste ceda_arrascaeta acceso_9_junio detalle_arco
```
