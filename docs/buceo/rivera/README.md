# Rivera y Asamblea al este de Solano López

Se trabajaron **26 tramos en 11 mallas**. Diez se incorporan al mapa de cobertura y la 597 ya tenía detalles sobre Solano. Con los cambios previos de la costa, el total pasa de 53 a 63 sobre 1363 mallas. Cada malla cuenta una sola vez aunque abarque varios frentes. El indicador no mide cuadras terminadas.

## Comparación en el visor

Capturas de Chromium en calidad media, a las 14 h, con la misma posición y semilla en cada par. Se desactivaron el tráfico móvil y los peatones. Los autos estacionados permanecen visibles.

| Lugar | Antes | Después |
|---|---|---|
| Rivera hacia Arrascaeta | ![Locales inferidos](curva-base.jpg) | ![Celosías y galerías](curva.jpg) |
| Vereda opuesta de Arrascaeta | ![Marquesinas](arrascaeta-base.jpg) | ![Ventanas con persianas y acceso](arrascaeta.jpg) |
| Rivera y Asturias | ![Cruce antes](sur-base.jpg) | ![Vivienda salmón y cerco de enfrente](sur.jpg) |
| Asamblea y pasaje 11 de Agosto | ![Esquina anterior](pasaje-base.jpg) | ![Fachada escalonada](pasaje.jpg) |
| Asamblea hacia Solano | ![Ventanas genéricas](ladrillo-base.jpg) | ![Ventanales altos y zócalo](ladrillo.jpg) |

| Detalles de Asturias | |
|---|---|
| ![Escalera lateral y terraza](escalera.jpg) | ![Cubierta de tejas, revoque y persianas](tejas.jpg) |

## Referencias y alcance

Fotografías de colaboradores de [Mapillary](https://www.mapillary.com/), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Los enlaces llevan a las tomas originales. Las capturas de esta página son del simulador. Las texturas del juego no incluyen las fotografías. Las fechas corresponden a los metadatos de las secuencias.

* **900 y 903.** La [aproximación desde el este](https://www.mapillary.com/app/?pKey=1423577993255796) y la [curva de la esquina](https://www.mapillary.com/app/?pKey=1841857000348649) de octubre de 2026 muestran las galerías cortas, las persianas y las celosías. La [vista lateral de 2016](https://www.mapillary.com/app/?pKey=517091919700821) permite seguir el retorno por Arrascaeta. La curva se aproxima mediante los planos de la malla.
* **618.** [Vista hacia el este](https://www.mapillary.com/app/?pKey=979217331096920) y [acceso](https://www.mapillary.com/app/?pKey=941468118818991) en marzo de 2026. Se distinguen tres hileras sobre pilares y la visera roja. Se estimó el ritmo de aberturas detrás de los árboles.
* **500 y 514.** [Ventana corrida en el volumen rojo y banda horizontal en el claro](https://www.mapillary.com/app/?pKey=1492613062713181) y [retorno sobre Asturias](https://www.mapillary.com/app/?pKey=1658415155303068). Se conservaron los huecos de los portones del inventario. **287** corresponde al [frente claro junto a la parada](https://www.mapillary.com/app/?pKey=1292978515674425). El arbolado oculta parte de las aberturas.
* **616 y 622.** [Casa de dos plantas y cubierta de tejas](https://www.mapillary.com/app/?pKey=1383946216904671) y [perfil del retiro](https://www.mapillary.com/app/?pKey=1829699331643036). Se mantuvo el techo LiDAR. La altura del cerco y los paños detrás de él son aproximados.
* **592 y 593.** [Esquina salmón](https://www.mapillary.com/app/?pKey=2412686439193545), [escalera exterior y terraza](https://www.mapillary.com/app/?pKey=1487639802725235) y [portón lindero](https://www.mapillary.com/app/?pKey=960052259887368), marzo de 2026. Se estimaron las dimensiones de los escalones y la posición de los equipos exteriores. El remate curvo está facetado. Se omitió la rotulación ilegible.
* **597.** [Vista desde el pasaje](https://www.mapillary.com/app/?pKey=1388070373358269), [encuentro de fachadas](https://www.mapillary.com/app/?pKey=1476140464140697) y [zócalo de Asamblea](https://www.mapillary.com/app/?pKey=1711541833164222), marzo de 2026. Las dos filas altas y la serie de aberturas bajas se ajustaron al ancho medido. La cantidad tras los árboles y el perfil escalonado del revestimiento son estimaciones.

## Verificación

Desde `web/`, ejecutar `npm run build`, `node tools/check-solano.mjs` y `python tools/check-coverage.py`. Las cámaras `rivera_arrascaeta`, `asturias` y `pasaje` en `tools/visual.py` permiten repetir las comparaciones en Actions. Las pruebas comprueban los extremos y alturas, la supresión de detalles superpuestos por tramo y la conservación de las cercas en los tramos sin coincidencia. El pavimento del pasaje comparte diez bordes rectos y 38 del arco en XYZ con la vereda municipal. Se conservan el cordón y la calzada. La escalera es visual y no incorpora colisiones propias.
