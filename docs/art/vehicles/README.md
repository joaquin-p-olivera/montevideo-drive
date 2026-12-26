# Prado · F0-57 · #377

Sedán de cuatro puertas y variante taxi de Montevideo. Prototipo aislado sobre `f846d71`. [Vista delantera](front.jpg) · [Trasera](rear.jpg) · [Giro de 49 cuadros](turn.mp4) · [Cinco autos](group.jpg) · [Fila de veinte](row.jpg) · [Registro de Babylon](review.json)

## Revisión visual · vidrio, chapa y apoyo

|Misma escena y cámara · modelo de `ce571db`|Prado revisado|
|---|---|
|![Taxi anterior](before-street.jpg)|![Taxi revisado](street.jpg)|
|![Luneta anterior](before-chase.jpg)|![Luneta revisada](chase.jpg)|
|![Civil anterior](before-quarter.jpg)|![Civil revisado](quarter.jpg)|

[Secuencia de luneta](chase.mp4) · [Flanco opuesto](opposite.jpg) · [Estudio previo del sedán de Buceo](../../buceo/vehiculos-glb/sedan-paint-145.jpg)

La comparación mantiene cámara, fondo, sol y sonda. Cambia el GLB. En el frente, la línea de luces dobla sobre el guardabarros y la parrilla sigue la curvatura del paragolpes. En el civil, el pilar trasero se une al baúl por una superficie curva. La luneta deja ver los apoyacabezas entre reflejos. El cartel, las matrículas de ensayo y las juntas usan un atlas con UV independientes por lado.

**A07.** Cámara detrás del taxi a 7 m, con inclinación de 21,8° y seguimiento del centro del vehículo. Una sonda cúbica de 512 px por cara captura una vez la calle sin autos. La orientación del vidrio y el ángulo de vista cambian durante el giro. La sonda queda fija, así que el reflejo no reproduce el paralaje completo al desplazarse ni incluye otros autos. La capa de barniz viaja en los GLB. Para ver los árboles reflejados hace falta también la sonda del visor o su equivalente en el juego.

**A05 y A08.** Asfalto con textura y normales, oclusión bajo el piso y en los cuatro apoyos, sombra de copas y pérdida de contraste con la distancia. La calle es una maqueta de iluminación con módulos del proyecto. Se repiten fachadas y grietas. No representa la esquina real, el tráfico ni la cámara exacta del tick 108.

## Lectura y costo

|Distancia al centro|Civil · triángulos / bytes|Taxi · triángulos / bytes|Observación|
|---|---:|---:|---|
|3 m · LOD 0|[24.136 / 1.086.432](civil-3.jpg)|[24.476 / 1.131.600](taxi-3.jpg)|Se ven costuras, biseles, limpiaparabrisas, apoyacabezas, discos y radios dobles.|
|15 m · LOD 1|[6.064 / 350.652](civil-15.jpg)|[6.116 / 375.676](taxi-15.jpg)|Se mantienen vidrios, pilares y cartel. Menos muestras de superficie y radios simples.|
|40 m · LOD 2|[1.842 / 139.144](civil-40.jpg)|[1.866 / 155.176](taxi-40.jpg)|La franja y la silueta del cartel identifican al taxi. Se omiten letras del cartel, espejos externos y butacas delanteras.|

Cada GLB tiene once nodos con una primitiva y un material PBR por nodo. Paint, Glass, Trim, Cabin, Chrome, Lights y Tail separan las superficies fijas. Pintura con metalicidad 0,42 y rugosidad 0,21, vidrio alfa 0,77, barniz KHR_materials_clearcoat y emisión fija de ópticas. Puertas fijas y espejos sin cámara. El visor elige el LOD al cargar. El zoom no lo cambia.

Un PNG sRGB por GLB, de 2048, 1024 o 512 px de lado. Civil, 60.055 / 83.726 / 34.809 bytes. Taxi, 78.651 / 104.731 / 49.070 bytes. El filtrado de reducción genera tonos intermedios que comprimen peor en LOD 1. Presupuestar 16 / 4 / 1 MiB en RGBA8 antes de mipmaps por atlas sin compartir. Las texturas del entorno se contabilizan aparte.

**Prueba de software.** Chromium 156.0.8078.79, WebGL 2 sobre ANGLE SwiftShader, 1440 × 900. Cámara orbital a (0, 0,74, 0), azimut −1,27 rad y ángulo polar 1,31. Misma pose para ambas variantes a cada distancia. FOV vertical 1,27 rad a 3 m para encuadrar el auto y 0,66 a 15 y 40 m. El grupo usa 0,81. El visor mide el incremento de llamadas durante el cuarto render, incluido suelo, prepasada de vidrio y sombras. En estudio, un auto da 24 en cada nivel y cinco dan 116. El contacto añade una llamada por auto incluso al desactivar la sombra direccional. En la fila a 105 m hay diez civiles y diez taxis sin instanciar, LOD 2. Sin sombras ni ruedas da 181, con las 80 ruedas animadas da 261 y al habilitar sombras da 461. Frente a las 402 llamadas de la versión anterior, la prueba con veinte suma 59. Se separaron las luces traseras y se agregó el apoyo bajo cada vehículo. La escena de calle completa registra 107 llamadas en el frente del taxi y 124 desde atrás, sin incluir la captura inicial de la sonda. El giro de las ruedas en esa fila estática sólo sirve para aislar el costo. La reducción geométrica cumple M-182 (25k/8k/2k), pero no reduce llamadas. PE y TA deben evaluar instancias por pieza y sombras compartidas antes de usar una flota.

**Alcance visual.** Del [concepto #367](../direction/rivera/concept/) y la [auditoría #372](../direction/rivera/audit/) tomamos separación entre vidrio, techo, fondo y calle. El estudio deja ver también la repetición del color civil y la pérdida de detalle del interior a distancia. No hubo foto Mapillary de este diseño original desde la misma cámara. Quedan pendientes evaluación de DA, movimiento en Rivera con iluminación del juego y prueba física en M2, WebGPU Ultra 1080p, 100 autos y 200 peatones durante 15 minutos. El video reproduce 16 cuadros por segundo elegidos para exportar. No mide FPS.

## Contrato para GE y PE

Metros, GLB diestro, +X hacia adelante, +Y arriba, −Z conductor. Origen en el suelo bajo el centro entre ejes. Importar en escena diestra o conservar la conversión de raíz de Babylon. [CAR_TYPES.sedan y carAxles](../../../web/src/carmodels.js) definen 4,45 × 1,74 × 1,47 m, batalla 2,60 m. FrontLeft y FrontRight en X +1,30, RearLeft y RearRight en −1,30. Centros Y 0,31, Z ±0,73757651, radio 0,31. Las ruedas giran localmente sobre Z y la dirección sobre Y. Puntos de diseño (X,Y,Z) para P3D, por lado según signo de Z:

|Fila|Superficie del asiento|Entrada exterior a pie|
|---|---|---|
|Delantera|(0,27 / 0,639 / ±0,367)|(0,34 / 0 / ±1,15)|
|Trasera|(−0,669 / 0,615 / ±0,37)|(−0,52 / 0 / ±1,15)|

El verificador lee los vértices de los seis GLB. Con espejos y placas, la envolvente simétrica máxima ocupa 4,522 × 1,780 m. Altura máxima 1,470 m civil y 1,605 m taxi. [vehicleBody](../../../web/src/vehicle-contact.mjs) reserva 4,590 × 1,780 m para sedan. La rueda llega como máximo a 0,883 m del eje central en la curva ensayada de radio 16 m. A 7 m puede llegar a 0,936 m, hasta 5 cm fuera. **El taxi activo usa hatch**, 4,090 × 1,740 m. Sobresaldrían hasta 21,6 cm longitudinales y 2 cm por lado. No sustituirlo sin acuerdo con GE y PE.

En la secuencia, el centro del eje trasero recorre 3 m de arco. Para un centro de giro a distancia R, cada rueda sigue el radio hipotenusa de (R − z, x + 1,30). Su dirección es tangente y el ángulo de rodadura equivale a su recorrido dividido por 0,31. El test comprueba en avance y reversa que la velocidad de contacto se anula en ambos ejes del plano con tolerancia de 10⁻⁶ m/s. Es una comprobación cinemática ideal sin suspensión ni interacción con el simulador.

## Reproducción desde la raíz

Con Node 24, Python 3.12, NumPy, Pillow, DejaVu Sans Condensed Bold, Playwright para Python, Chromium en /usr/bin/chromium y FFmpeg:

```sh
npm ci --prefix web
python3 art/vehicles/generate.py
node art/vehicles/verify.mjs
sh art/vehicles/serve.sh
```

Abrir http://127.0.0.1:8766/ o ejecutar en otra terminal `python3 art/vehicles/capture.py`. Para generar los tres controles con la versión previa disponible en Git, ejecutar `BASELINE=ce571db python3 art/vehicles/capture.py`. Playwright intercepta únicamente el GLB del auto. Parámetros de ejemplo `?street&chase&angle=-3.14159&d=7&move`, `?civil&d=15`, `?move&d=8`, `?row&angle=-1.57&d=105`. Se puede fijar `lod=0`, 1 o 2. Los GLB se regeneraron idénticos y pasaron Khronos glTF Validator sin errores ni advertencias.

**Procedencia.** V3D adaptó las superficies paramétricas de [coachwork](../../../web/tools/coachwork/) del proyecto, diseñó la cabina, decoración y materiales del Prado y preparó el visor y las pruebas bajo [MIT](../../../LICENSE). La franja blanca y amarilla es una propuesta de diseño. Letras rasterizadas con [DejaVu Sans](https://dejavu-fonts.github.io/License.html), sin redistribuir la fuente. La maqueta usa los [árboles y vidrieras de TA](../../../art/technical/rivera/), además de Quarry 01, Asphalt 02 y Concrete Tiles de [Poly Haven, CC0](../../../web/public/textures/CREDITS.md). No se incluyen fotos de Mapillary.

### Tope de dirección de GE · M-180 y M-192

GE confirmó la base sedan y mantener aparte el hatch. Con ±0,43 rad y todas las fases de rodadura, la envolvente delantera llega a 0,9445 m de semiancho. Son hasta 5,5 cm fuera de la huella. El test acota el paso de rueda con la cuerda del arco interior de radio 0,364 m. La esfera que contiene cada rueda cabe en ese arco incluso con giro máximo. Falta revisar con PE y GE la tolerancia lateral en el juego. No se modifica la colisión.
