# Exteriores de Buceo

[Tres carrocerías GLB, comparativa en Solano López y siluetas mate](vehiculos-glb/)

[Materiales de calle, vegetación, vehículos y costa en Ultra, con comparación a 720p](materiales-720p/)

[Buceo en movimiento, recorridos pareados y diagnóstico de Ultra](movimiento/)

[Buceo a mediodía, siete cámaras y prueba de nitidez a escala reducida](dia/)

[Faros al conducir y al bajar del auto, Rivera a las 21:30](faros/)

[Laboratorio de Rivera y Solano López, siete cámaras y seis controles aislados](laboratorio-rivera/)

[Verdi, Espinosa y Ramos, 27 frentes y comparativas de Alta y Ultra](verdi-espinosa-ramos/)

[Arrascaeta entre Rivera y la Rambla, arbolado estacional y presupuesto por sector](arrascaeta/)

[Verdi y Mahoma entre Solano López y Arrascaeta, accesos y costa](verdi-mahoma/)

[Rivera y Velazco, Rambla junto a Arrascaeta y rendimiento de los reflejos](rivera-y-costa/)

[Detalle a nivel de calle, luces nocturnas y costo de los reflejos](detalle-a-pie/)

[Luz de cielo, materiales y geometría visible en Alta y Ultra](profundidad-urbana/)

[Playa, pretil, 47 frentes residenciales nuevos y mediciones de Ultra](terreno-y-luz/)

[Frentes PBR, mapa de cobertura y diagnóstico de PC](fachadas-pbr/)

[Playa Buceo, Rambla y Solano López en Ultra](costa-ultra/)

[Devoto Express, galería de Diamantis, vehículos y arbolado](escala-calle/)

[Barandas al atardecer y alumbrado nocturno en Solano López y Rivera](destellos/)

[Luz de calle, sombra de las copas y vidrieras](iluminacion/)

[Balcones, aberturas y materiales de las fachadas](profundidad/)

[Vehículos en pendiente, carrocerías y arbolado](vehiculos/)

[Clima, pavimento y luz de Rivera y Solano López](clima/)

[Ómnibus de Rivera, flota y vegetación](flota-verde/)

[Iluminación, materiales, vegetación y vehículos en Ultra](graficos/)

[Frentes de Ramos, Asamblea, Verdi, Arrascaeta y Rivera](manzanas/)

[Rivera en Arrascaeta y Asturias, Asamblea en el pasaje 11 de Agosto](rivera/)

[Solano López hacia la playa y Rambla República de Chile](costa/)

[Solano López desde Diamantis hasta Asamblea](norte/)

[Semáforos, inventario vial, Diamantis y la esquina de Verdi y Arrascaeta](cruces/)

[Luz indirecta, sombras y reflejos de edificios y vehículos](luz/)

[Pavimentos, cordones y sombras de contacto en Ultra](pavimentos/)

[Solano este, PuntoColor sobre Rivera y el edificio de bandas grises de Verdi](frentes/)

[Balcones, celosía y portones entre Verdi y Rivera](balcones/)

[Vehículos y arbolado de Solano López](flota/)

[Estabilidad del dron y medición de rendimiento en Ultra](estabilidad/)

[Calidad Ultra en PC y comparación con Alta](ultra/)

[Señales y frentes. Comparaciones y pruebas](senales/README.md)

La exportación contiene 1.363 edificios. Las mejoras generales afectan a los elementos que cada uno ya tenía. La prueba de Solano identifica 35 índices con intervenciones específicas y en la Rambla se comprobó por separado la esquina de la malla 1008. Una intervención puede cubrir solo un frente. El resto del mapa aún requiere cotejo por parcela.

## Qué se pudo contrastar

| Frente | Observación y referencia | Qué sigue siendo aproximado |
|---|---|---|
| 1201 y 1203, Solano hacia la Rambla | [Vista lateral de noviembre de 2016](https://www.mapillary.com/app/?pKey=479488139994010). Seto sobre murete, ladrillo, rejas y borde de tejas en la casa contigua. | Altura del seto, tonos y estado actual. Un contenedor tapa parte del acceso. |
| 1050, casa del arco | [Vista frontal](https://www.mapillary.com/app/?pKey=464049454858865) y [continuación](https://www.mapillary.com/app/?pKey=463971901379886) de noviembre de 2016. Dos portones de anchos distintos, pilares claros, cubierta liviana y molduras. | Las dimensiones del cerramiento se estiman a partir de la imagen y la línea de parcela. |
| 1048, inmediatamente al sur de la casa del arco | [Vista de 2016](https://www.mapillary.com/app/?pKey=463971901379886). El volumen estrecho con hastial y balcón antecede al cuerpo retirado. | Se personalizó el cuerpo delantero. El fondo y el acceso lateral aún son parciales. |
| 982, Las Brisas | [Toma de 2026](https://www.mapillary.com/app/?pKey=1498101375084857) y [frente anterior](https://www.mapillary.com/app/?pKey=229740845588986). Letrero en cursiva, motivos laterales y lona dividida. | El trazado de las letras y el relieve se interpretaron a mano. |
| 1008, Rambla República de Chile | [Octubre de 2026](https://www.mapillary.com/app/?pKey=1481502540549437) y [dos tomas](https://www.mapillary.com/app/?pKey=3647327908747955) de [noviembre](https://www.mapillary.com/app/?pKey=1388912776425580). Esquina vidriada, perfiles oscuros y losas corridas. | La identificación usa la posición de la esquina, el cambio de dirección de los muros y las alturas. El paso entre losas proviene del modelo. Barandas y perfiles son estimaciones. |

Las fotos de Mapillary se consultaron como referencias. Los enlaces permiten revisar las imágenes y sus autores en origen. Se publican únicamente capturas del simulador. Las vistas laterales antiguas aportan detalles que no permiten confirmar las tomas recientes. Ver también [el relevamiento de Solano](../../pipeline/solano.md) y [la galería de Rivera y la Rambla](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/49368912178).

## Controles del conjunto

- Se mantuvieron 2.041 registros de accesos municipales. Comparten geometría cuando coinciden exactamente los cinco campos exportados. Hay 817 posiciones únicas de puertas de vivienda y 331 de otros accesos. Una dirección no garantiza que se vea una puerta en ese punto.
- En los 920 portones del inventario base se midió la distancia horizontal de cada extremo al extremo de cerco más cercano. La mediana pasó de 52,1 cm a 4,7 mm. Hay 1.730 de 1.840 extremos dentro de 3 cm. Esta medida comprueba la coherencia del modelo, no la ubicación real en campo. Los cortes sin cerco contiguo y las diferencias de altura requieren revisión.
- La orientación de las 81 cortinas de garaje se comprobó contra la normal de parcela. Los 89 toldos, 156 equipos de aire y 607 tanques provienen de estimaciones del generador anterior. Se retocó su geometría en los mismos lotes de instancias. No están verificados uno por uno.

Desde la carpeta web se puede ejecutar lo siguiente.

```sh
npm run build
node tools/check-exteriors.mjs
node tools/check-solano.mjs
node tools/check-signals.mjs
```

Para repetir las cámaras, servir public en el puerto 8765 y ejecutar con Chromium y Playwright disponibles.

```sh
HIDE_HUD=1 SHOT_WIDTH=640 SHOT_HEIGHT=360 python tools/screenshots.py '&quality=medium&hour=14&traffic=0&people=0' detalle_seto detalle_arco detalle_brisas detalle_casa detalle_acceso detalle_toldo detalle_garaje detalle_rambla detalle_torre detalle_casa_lateral detalle_acceso_lateral detalle_hastial
```
