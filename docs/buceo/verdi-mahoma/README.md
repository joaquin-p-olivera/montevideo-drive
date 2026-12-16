# Buceo · Verdi y Mahoma entre Solano López y Arrascaeta

La intervención añade **18 frentes sobre 17 mallas**. La esquina de Mahoma tiene dos caras tratadas y cuenta una sola vez. Las mallas con tratamiento manual pasan de 164 a 181 sobre las 1.363 de este recorte de Buceo (13,28 %). Hay otras 79 con elevaciones inferidas y 1.103 sin intervención registrada. La cobertura mide trabajo sobre una malla, incluso si solo se trató una fachada. La verificación fotográfica es parcial.

## Comparación a nivel de calle

Todas las imágenes son del simulador en Ultra. Abrí cada captura para verla en detalle.

| Vista | Base e6be4b6 | Intervención |
| --- | --- | --- |
| Mahoma desde Solano López | ![Antes, Mahoma desde Solano López](base-m_oeste.jpg) | ![Después, Mahoma desde Solano López](nuevo-m_oeste.jpg) |
| Acceso vehicular y vereda | ![Antes, Acceso vehicular y vereda](base-m_acceso.jpg) | ![Después, Acceso vehicular y vereda](nuevo-m_acceso.jpg) |
| Patio de Verdi | ![Antes, Patio de Verdi](base-v_jardin.jpg) | ![Después, Patio de Verdi](nuevo-v_jardin.jpg) |
| Ladrillo a la sombra de las copas | ![Antes, Ladrillo a la sombra de las copas](base-v_cruce.jpg) | ![Después, Ladrillo a la sombra de las copas](nuevo-v_cruce.jpg) |
| Mahoma hacia Arrascaeta | ![Antes, Mahoma hacia Arrascaeta](base-m_sur.jpg) | ![Después, Mahoma hacia Arrascaeta](nuevo-m_sur.jpg) |
| Garaje de la fachada 1068 | ![Antes, Garaje de la fachada 1068](base-m_porton.jpg) | ![Después, Garaje de la fachada 1068](nuevo-m_porton.jpg) |
| Tramo final de Mahoma | ![Antes, Tramo final de Mahoma](base-m_fin.jpg) | ![Después, Tramo final de Mahoma](nuevo-m_fin.jpg) |
| Verdi tras la lluvia | ![Antes, Verdi tras la lluvia](base-v_lluvia.jpg) | ![Después, Verdi tras la lluvia](nuevo-v_lluvia.jpg) |
| Mahoma de noche | ![Antes, Mahoma de noche](base-m_noche.jpg) | ![Después, Mahoma de noche](nuevo-m_noche.jpg) |
| Vegetación y arena | ![Antes, Vegetación y arena](base-costa_pasto.jpg) | ![Después, Vegetación y arena](nuevo-costa_pasto.jpg) |
| Orilla | ![Antes, Orilla](base-costa_borde.jpg) | ![Después, Orilla](nuevo-costa_borde.jpg) |

## Alcance de las referencias

El [relevamiento acotado](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/49798744400) devolvió 719 registros sin celdas saturadas. Se tomó una cámara convencional por tramo de 6 m y sector de 45°, dando preferencia a la más reciente. Se seleccionaron 65 vistas sobre Verdi (2016–2022) y 4 sobre el comienzo de Mahoma (2016). La selección es geográfica. Se descartaron como evidencia vistas incompatibles con la cuadra, por ejemplo la secuencia del 8 de mayo de 2019 con bloques continuos de ladrillo. La posición estimada puede desviarse de la real.

| Referencia externa | Cámara aproximada en Alta | Uso |
| --- | --- | --- |
| [Mahoma, 18/11/2016](https://www.mapillary.com/app/?pKey=1666864650168513) y [contracampo](https://www.mapillary.com/app/?pKey=1083895822104289) | [Esquina desde Solano](alta-1666864650168513.jpg) | Voladizo, tonalidad y toldos históricos en 1220. Se conservaron los volúmenes del LiDAR más reciente. La referencia es anterior a esas geometrías. El uso actual del local queda por confirmar. |
| [Verdi, 08/05/2020](https://www.mapillary.com/app/?pKey=515934716482628) | [Inicio de cuadra](alta-515934716482628.jpg) | Escala de los retiros, muros bajos, aberturas y rejas. |
| [Verdi, 08/05/2020](https://www.mapillary.com/app/?pKey=323513539132215) y [detalle](https://www.mapillary.com/app/?pKey=1166591350420680) | [Hacia el patio](alta-323513539132215.jpg) | Murete, cerco oscuro y vegetación. Se dejó un paso estimado de 1,50 m hacia el acceso municipal del patio de la malla 1071. |
| [Verdi, 08/05/2020](https://www.mapillary.com/app/?pKey=512257276581529) | [Tramo medio](alta-512257276581529.jpg) | Frente angosto de ladrillo y rejas. |
| [Verdi, 08/05/2020](https://www.mapillary.com/app/?pKey=330017131977278) | [Hacia Arrascaeta](alta-330017131977278.jpg) | Cerramientos y sombra del arbolado. Hay diferencias en la continuidad de las copas. |

Los identificadores corresponden a la exportación actual. En Verdi se trabajaron 888, 890, 1067 y 1071. En Mahoma, 1066, 1068, 1070, 1078, 1083, 1220, 1221, 1222, 1243, 1244, 1247, 1255 y 1264. Los puntos extremos y las alturas corresponden a los paños de la malla municipal. La subdivisión de ventanas y pisos, los perfiles, la vegetación del patio y los acabados son interpretaciones. Faltan fotos del interior de la cuadra de Mahoma y referencias actuales de la esquina. No se adjudicaron comercios por nombre ni se añadieron interiores.

Fuentes geográficas del proyecto · Intendencia de Montevideo (geometría, LiDAR 2024, accesos, ortofoto y parcelario), [© colaboradores de OpenStreetMap](https://www.openstreetmap.org/copyright). Fotografías de consulta de [Mapillary y sus colaboradores](https://www.mapillary.com/), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Cada enlace permite consultar la ficha original y su autor. La galería temporal de Actions caduca a los tres días. El juego y este informe no distribuyen originales ni enlaces de descarga firmados.

## Renderizado y medición

Se conservan los siete niveles de tinte del vidrio con interpolación en el shader. Cada caja pasa de 52 a 12 triángulos. La copa cercana conserva 96 grupos de hojas, con 40 plegados y 56 planos, y pasa de 384 a 272 triángulos. La sombra indirecta considera ambos ejes rotados de la copa. En los frentes detallados se calcula el resguardo de la proyección dominante sobre cada paño para modular la luz indirecta y localizar escurrimientos.

En Ultra se proyecta cada acceso vehicular inferido hacia el primer cordón alineado. Se aceptaron 37 de 81. El mapa auxiliar RGBA8 usa una celda de 2 m por lado (aprox. 1,1 MB). El desgaste de losetas y borde usa relieve de material. Se mantienen las alturas de conducción, el sistema de colisiones y el terreno original. En la playa la distribución de matas y el material comparten el límite de vegetación. Las ondulaciones y la espuma son aproximaciones visuales.

Las sumas corresponden a **29 vistas de Ultra y 13 de Alta**, emparejadas por cámara y calidad con la base e6be4b6. [Contadores por cámara](metricas.json) de la primera iteración 10f801b, antes de ajustar el patio. La toma de patio en la galería muestra la revisión 706a2f8. La [nueva prueba puntual](revision-patio.json) se mantiene separada de las sumas. Las vistas de referencia de Alta también corresponden a la primera iteración.

| Calidad | Métrica | Base | Intervención | Diferencia |
| --- | --- | ---: | ---: | ---: |
| Alta | Llamadas de dibujo | 6.677 | 6.736 | +0,88 % |
| Alta | Triángulos | 40.254.271 | 39.913.375 | -0,85 % |
| Ultra | Llamadas de dibujo | 18.688 | 18.839 | +0,81 % |
| Ultra | Triángulos | 106.561.122 | 105.325.008 | -1,16 % |

En Ultra suben los triángulos en dos vistas de Mahoma, `m_sur` (+8.690) y `m_patio` (+13.850). En Alta suben en `costa_agua` (+440). El mayor aumento de llamadas de dibujo fue de 11 en `v_noche` de Ultra.

Los contadores incluyen pasadas auxiliares, por lo que la posición y el orden de los controles importan. Chromium con SwiftShader permite validar errores de render y comparar geometría enviada. Falta medir tiempo de cuadro y estabilidad en una GPU de PC o Mac.

### Reproducción

Desde `web/`, con las dependencias de Node y Python instaladas y Chromium disponible para Playwright, ejecutar los mismos circuitos en cada versión. Para la base usar el script de esta rama y pasar el directorio público compilado de la base a `--public`. Iniciar cada circuito por separado para preservar la hora, el clima y el estado de los reflejos.

```sh
npm run build
PE_QUALITY=ultra PE_VIEWS="v_solano v_oeste v_ladrillo v_jardin v_cruce v_este v_retorno m_oeste m_torre m_porton m_norte m_sur m_patio m_fin m_retorno arboles auto altura costa_ladera costa_arena costa_agua v_lluvia m_tarde v_noche m_noche" python tools/coast.py /tmp/ultra --district
PE_QUALITY=ultra PE_VIEWS="m_acceso costa_borde costa_pasto 1666864650168513" python tools/coast.py /tmp/extra --district
PE_QUALITY=high PE_VIEWS="v_oeste v_ladrillo v_jardin v_retorno m_oeste m_porton m_sur m_retorno arboles auto altura costa_ladera costa_agua 1666864650168513 515934716482628 323513539132215 512257276581529 330017131977278" python tools/coast.py /tmp/alta --district
PE_QUALITY=ultra PE_VIEWS="v_jardin v_cruce 323513539132215 m_oeste" python tools/coast.py /tmp/patio --district
```
