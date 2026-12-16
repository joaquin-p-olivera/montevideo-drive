# Buceo a mediodía

Comparación contra `fd82dbe` en PC. Cielo despejado, verano, 12 h, mismos datos geográficos, cámara y semilla por par. Las vistas principales usan Ultra con `riveraLab=all`, como en la captura del jugador. Los cambios de día también funcionan al entrar sin ese parámetro.

| Lugar | Antes | Después |
|---|---|---|
| Rivera y Solano López desde la SUV | ![Antes](base-rivera.jpg) | ![Después](final-rivera.jpg) |
| Contenedor junto a Farmashop | ![Antes](base-container.jpg) | ![Después](final-container.jpg) |
| Medianeras y vidrieras en Rivera | ![Antes](base-wall.jpg) | ![Después](final-wall.jpg) |
| TaTa desde la calzada | ![Antes](base-photo.jpg) | ![Después](final-photo.jpg) |
| Solano López | ![Antes](base-street.jpg) | ![Después](final-street.jpg) |
| Árboles junto a More Buceo | ![Antes](base-canopy.jpg) | ![Después](final-canopy.jpg) |
| Autos y casas | ![Antes](base-cars.jpg) | ![Después](final-cars.jpg) |

## Sin laboratorio

| Prueba | Antes | Después |
|---|---|---|
| Ultra en Solano López | ![Antes](baseline_std-street.jpg) | ![Después](std-street.jpg) |
| Alta en Rivera | ![Antes](oldhigh-rivera.jpg) | ![Después](high-rivera.jpg) |

## Nitidez a escala reducida

Con el mismo tamaño de ventana, se fuerza un búfer de 832 × 429. La primera fila compara las versiones. La segunda aísla el realce de medios tonos de la versión nueva con `detail=0` a la izquierda. El filtro usa cuatro lecturas de color en el paso final de SMAA, pierde intensidad en bordes muy contrastados y llega a cero de noche. Sigue vigente el ajuste dinámico de GE durante el juego.

| Prueba | Antes | Después |
|---|---|---|
| Versión anterior frente a la actual | ![Antes](reduced-rivera.jpg) | ![Después](scale-rivera.jpg) |
| Solo filtro en la versión actual | ![Antes](control-street.jpg) | ![Después](scale-street.jpg) |

Se promedian las diferencias absolutas de gris de los vecinos horizontales y verticales de cada PNG en escala de 0 a 255. Para medirlos a igual tamaño se amplían los cuadros reducidos a 1280 × 660 con interpolación bilineal. El contraste local también responde al ruido y a cambios de geometría. El filtro recupera parte del contraste que se pierde a menor escala. Los detalles por debajo del tamaño de píxel se pierden.

| Vista | Antes 100 % | Ahora 100 % | Antes 65 % | Ahora 65 % sin filtro | Ahora 65 % |
|---|---:|---:|---:|---:|---:|
| Rivera y Solano López desde la SUV | 7,93 | 9,84 | 4,87 | 4,81 | 5,93 |
| Solano López | 6,14 | 7,58 | 4,10 | 4,10 | 4,93 |

## Costo de escena

Chromium 156.0.8078.79 con SwiftShader sobre AMD EPYC 9V74 con dos CPU asignadas. Contadores del cuadro de prueba de `app.info()`. La medición incluye la escena completa. Solo una GPU física permitiría evaluar la fluidez real y el costo de las lecturas del filtro.

| Vista | Llamadas antes → ahora | Triángulos antes → ahora |
|---|---:|---:|
| Rivera y Solano López desde la SUV | 683 → 688 | 3489406 → 3483706 |
| Contenedor junto a Farmashop | 635 → 640 | 3414899 → 3411235 |
| Medianeras y vidrieras en Rivera | 670 → 675 | 3373781 → 3368521 |
| TaTa desde la calzada | 655 → 660 | 4372740 → 4354328 |
| Solano López | 733 → 738 | 4322038 → 4301718 |
| Árboles junto a More Buceo | 507 → 511 | 2596514 → 2581154 |
| Autos y casas | 678 → 683 | 4367628 → 4348408 |

## Criterios visuales y límites

- La foto de [Rivera del 21 de marzo de 2026](https://www.mapillary.com/app/?pKey=1632134304603562) sirve de guía para `photo`. En el paño derecho de TaTa, el recorte del juego de (928, 282) a (1035, 378), extremo final excluido, da RGB medio de 52,34 · 59,95 · 61,23 antes y 51,71 · 59,21 · 60,49 después. La [referencia rectificada](../laboratorio-rivera/) da 55,8 · 59,9 · 58,5. Las diferencias de óptica, clima y encuadre limitan la comparación.
- Se ve el contenedor [frente a Farmashop en junio de 2025](https://www.mapillary.com/app/?pKey=1402020134452164) y la [chapa, tapa y bandas en abril de 2025](https://www.mapillary.com/app/?pKey=1404437884077637). Se reutiliza un modelo de referencia en las ubicaciones existentes. A partir de 85 m se simplifican sus piezas.
- Se moduló la luz de contacto con el horizonte existente y la respuesta de los tonos claros al sol. El revoque se oscurece en los poros, bajo las cornisas y en el zócalo. Las aberturas conservan sus ubicaciones. La absorción, el desgaste y la distribución de hojas por rama son aproximaciones de material.
- En los autos se perfila la chapa posterior, se atenúa la pintura clara y se agregan elementos del portón en los modelos cercanos. Se mantienen las dimensiones que usa la simulación. El remate superior del cordón es un efecto de material en Ultra, estimado sobre tramos de la capa municipal y con prioridad de los accesos. Puede perder continuidad en curvas cerradas. Se conserva la vereda especial de la Rambla.
- Fotografías consultadas de [Mapillary y sus colaboradores](https://www.mapillary.com/) bajo [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Las imágenes publicadas aquí son capturas del simulador. Datos abiertos de la Intendencia de Montevideo y © [colaboradores de OpenStreetMap](https://www.openstreetmap.org/copyright).

## Repetir la prueba

Desde `web/`, con Node, Python, Pillow y Playwright con Chromium instalados. Para comparar con la versión anterior indicar con `--public` la carpeta pública compilada en esa revisión. El programa acepta `CHROMIUM` para elegir el ejecutable. Se detiene ante errores de compilación WebGL, página, carga de archivos o resolución inesperada.

```sh
npm ci
npm run build
node tools/daylight.test.mjs
python tools/daylight.py /tmp/dia
python tools/daylight.py /tmp/reducido --scale .65 --views rivera street
python tools/daylight.py /tmp/control --scale .65 --no-detail --views rivera street
python tools/daylight.py /tmp/normal --standard --views rivera street
python tools/daylight.py /tmp/alta --standard --quality high --views rivera photo
```
