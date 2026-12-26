# Prado · F0-57 · #377

Sedán civil y taxi montevideano 1057. Prototipo aislado sobre `f846d71`. [Vista delantera](front.jpg) · [Trasera](rear.jpg) · [Giro de 49 cuadros](turn.mp4) · [Cinco autos](group.jpg) · [Fila de veinte](row.jpg) · [Registro de Babylon](review.json)

## Unidad 1057

![Taxi blanco con franja amarilla](catalog.jpg)

[En la calle](portrait.jpg) · [Perfil ortográfico](profile.jpg)

[Al atardecer](evening.jpg) · [Giro](turn.mp4) · [Desde atrás en movimiento](chase.mp4)

## Carrocería de referencia

No se identificó en GitHub una malla del 301 o del C‑Elysée con permiso verificable para modificar y redistribuir el modelo editable. No se pudo consultar el catálogo de Sketchfab desde este entorno. Los seis GLB se generan con superficies propias sobre la base del proyecto. Las imágenes de terceros se consultaron sólo como referencias externas. Se mantienen el emblema Prado, la distancia entre ejes de 2,60 m y los puntos de anclaje del juego.

La [vista tres cuartos del Peugeot 301](https://github.com/Rebaiahmed/PFE/blob/1c74fe02fab01b0ee7f8f6f1c17d18851741d7fc/public/images/peugeot301.jpg) orientó el contorno trapezoidal de la parrilla, las tres lamas, el retorno de las ópticas, las tomas de los antiniebla, las nervaduras del capó y el paño fijo de la puerta trasera. En los laterales se separaron la línea de cintura, las manijas y la franja. Se eliminó la moldura negra que cruzaba las puertas.

**Comparación de terminaciones.** [301 blanco](https://github.com/ecarinagr5/AMPLandingpage/blob/306dfb1282fb55bd50a7bef42cc1b994a0f105de/content/img/301blancog.png) · [Óptica delantera y toma inferior](https://github.com/ecarinagr5/AMPLandingpage/blob/306dfb1282fb55bd50a7bef42cc1b994a0f105de/content/img/peugeot301-3.jpg) · [Óptica trasera](https://github.com/ecarinagr5/AMPLandingpage/blob/306dfb1282fb55bd50a7bef42cc1b994a0f105de/content/img/peugeot301-4.jpg). En el Prado la luz trasera se prolonga hacia el baúl. Las cazoletas delanteras y el dibujo de la luz se resuelven en el atlas.

**Cámara 301.** En una copia de trabajo a 895 × 484, los centros de las ruedas están aproximadamente en (483,342) y (148,281). Los diámetros aparentes son 140 y 98 px. El ajuste por mínimos cuadrados usó la batalla, el radio y los extremos de la carrocería del juego. En el [visor](../../../art/vehicles/viewer.js), `?catalog&reference&lod=0` usa azimut 0,8362, ángulo polar 1,4826, radio 5,909 m y campo vertical 0,47168 rad para relación de aspecto 1,85. El campo se amplía al reducir la relación de aspecto para conservar el ancho del encuadre. Se centra la toma en el vehículo. El recorte cambia respecto de la referencia. Los paragolpes, las ruedas de acero y la cabina conservan diferencias de forma.

![Vista desde el ángulo del 301](reference.jpg)

## Estudio de cabina

Abrí [compare.html](compare.html) desde una copia local del repositorio. Arrastrá la división entre la revisión anterior y la actual en seis vistas.

![Anterior y tres alternativas a escala constante](study.jpg)

La [imagen del C‑Elysée](https://github.com/bcgcar/www.bcglocationvoitures.com/blob/d56c46faf15e8b0ccd4fc1e3691a4f1693ba3fac/uploads/1718360808-c-elysee.jpg) de 1200 × 800 px permite estimar la altura proyectada del vidrio en el centro. Tomando bordes en Y ≈ 228 y 326, techo en 208 y suelo en 645, la relación es 98 / 437 ≈ 22 %. Es una guía fotográfica con margen de varios píxeles. La cámara se aproximó con los centros de rueda visibles, a 9,3 m, azimut −0,624, ángulo polar 1,5562 y campo vertical 0,319 rad. Se mantiene fija para las cuatro vistas.

[El estudio](../../../art/vehicles/study.py) proyecta la franja central de 11 cm de Glass y compara su altura con la distancia proyectada del techo de Paint a la base de FrontLeft. Excluye el cartel. La versión `2c91981` daba 22,3 %. Se conservó una proporción próxima en B (22,8 %). A alcanza 24,6 % y C queda en 16,8 %. Ambas se exportan únicamente en un directorio temporal. La [cabina](../../../art/vehicles/glazing.mjs) comparte curvas entre el techo y los parantes. El cambio de la superficie lateral permite separar el paño fijo trasero y perfilar el marco con un borde metálico.

El taxi lleva ruedas de acero estampado. En los dos niveles próximos el dibujo de la banda de rodamiento y el texto del flanco giran con el neumático. En primer plano se ven los cinco bulones, el labio de la llanta y las catorce marcas de ventilación. Los calados se simulan con discos oscuros. Las faldillas se solapan con el revestimiento interior del paso de rueda. El generador comprueba que la esfera que contiene cada rueda queda delante de la faldilla en todo el giro. Hay salpicaduras en los pasos de rueda, faldillas, antena, mampara con paños ahumados, taxímetro y señal roja de LIBRE. El número de unidad se repite en las puertas y junto a las ópticas traseras.

El nodo Dispatch usa el atlas también para emisión. El letrero y el indicador son estáticos. La prueba de atardecer añade luz baja, dos haces que siguen al auto sobre el piso y halo selectivo en las lámparas. Estos efectos se ejecutan en el visor. La matrícula es ficticia.

## Revisión visual · vidrio, chapa y apoyo

|Misma escena y cámara · modelo de `2c91981`|Prado revisado|
|---|---|
|![Ángulo 301 anterior](before-reference.jpg)|![Ángulo 301 actual](reference.jpg)|
|![Catálogo anterior](before-catalog.jpg)|![Catálogo actual](catalog.jpg)|
|![Frente anterior](before-detail.jpg)|![Frente actual](detail.jpg)|
|![Trasera anterior](before-tail.jpg)|![Trasera actual](tail.jpg)|
|![Perfil anterior](before-profile.jpg)|![Perfil actual](profile.jpg)|
|![Taxi anterior](before-street.jpg)|![Taxi revisado](street.jpg)|
|![Luneta anterior](before-chase.jpg)|![Luneta revisada](chase.jpg)|
|![Civil anterior](before-quarter.jpg)|![Civil revisado](quarter.jpg)|

[Secuencia de luneta](chase.mp4) · [Flanco opuesto](opposite.jpg) · [Estudio previo del sedán de Buceo](../../buceo/vehiculos-glb/sedan-paint-145.jpg)

Catálogo usa LOD 0 forzado a 13,5 m, ángulo polar de 1,514 rad y campo vertical de 0,229 rad para evitar que la cercanía agrande la trompa. El perfil ortográfico muestra 5,30 m de ancho sin distorsión de perspectiva. Ambas columnas se renderizaron en el visor actualizado con la misma cámara, fondo, contraste e iluminación para cada par. Cambia el GLB. En el frente, la línea de luces dobla sobre el guardabarros y la parrilla sigue la curvatura del paragolpes. En el civil, el pilar trasero se une al baúl por una superficie curva. La luneta deja ver los apoyacabezas entre reflejos. El cartel, las matrículas de ensayo y las juntas usan un atlas con UV independientes por lado.

**A07.** Cámara detrás del taxi a 7 m, con inclinación de 21,8° y seguimiento del centro del vehículo. Una sonda cúbica de 512 px por cara captura una vez la calle sin autos. La orientación del vidrio y el ángulo de vista cambian durante el giro. La sonda queda fija, así que el reflejo no reproduce el paralaje completo al desplazarse ni incluye otros autos. La capa de barniz viaja en los GLB. Para ver los árboles reflejados hace falta también la sonda del visor o su equivalente en el juego.

**A05 y A08.** Asfalto con textura y normales, oclusión bajo el piso y en los cuatro apoyos, sombra de copas y pérdida de contraste con la distancia. La calle es una maqueta de iluminación con módulos del proyecto. Se repiten fachadas y grietas. No representa la esquina real, el tráfico ni la cámara exacta del tick 108.

## Lectura y costo

|LOD|Civil · triángulos / bytes|Taxi · triángulos / bytes|
|---|---|---|
|0|[23.322 / 1.395.272](civil-3.jpg)|[24.822 / 1.638.764](taxi-3.jpg)|
|1|[6.312 / 520.240](civil-15.jpg)|[7.796 / 723.380](taxi-15.jpg)|
|2|[1.798 / 187.420](civil-40.jpg)|[1.452 / 213.972](taxi-40.jpg)|

El civil tiene once nodos y el taxi doce, con una primitiva y un material PBR por nodo. Paint, Glass, Trim, Cabin, Chrome, Lights y Tail separan las superficies fijas. Los cuatro centros de rueda se conservan. Pintura con metalicidad 0,32 y rugosidad 0,245, vidrio alfa 0,835 y barniz KHR_materials_clearcoat. Puertas fijas y espejos sin cámara. El visor elige el LOD al cargar. El zoom no lo cambia.

Un PNG sRGB por GLB, de 2048, 1024 o 512 px de lado. Civil, 391.177 / 239.275 / 83.614 bytes. Taxi, 483.625 / 349.194 / 125.023 bytes. El sombreado de las puertas se aplica una sola vez en el atlas. El número de texturas y su resolución se mantienen. Presupuestar 16 / 4 / 1 MiB en RGBA8 antes de mipmaps por atlas sin compartir. Las texturas del entorno se contabilizan aparte.

**Prueba de software.** Chromium 156.0.8078.79, WebGL 2 sobre ANGLE SwiftShader, 1440 × 900. Cámara orbital a (0, 0,74, 0), azimut −1,27 rad y ángulo polar 1,31. Misma pose para ambas variantes a cada distancia. FOV vertical 1,27 rad a 3 m para encuadrar el auto y 0,66 a 15 y 40 m. El grupo usa 0,81. El visor mide el incremento de llamadas durante el cuarto render, incluido suelo, prepasada de vidrio y sombras. En estudio, un civil da 24 llamadas y un taxi 26. El grupo de cinco da 122. El contacto añade una llamada por auto incluso al desactivar la sombra direccional. En la fila a 105 m hay diez civiles y diez taxis sin instanciar, LOD 2. Sin sombras ni ruedas da 191, con las 80 ruedas animadas da 271 y al habilitar sombras da 481. Frente a las 461 de da9a435, se suman veinte llamadas por el cartel independiente y su sombra en los diez taxis. La escena de calle completa registra 109 llamadas en el frente del taxi, 126 desde atrás y 113 en el ensayo al atardecer, sin incluir la captura inicial de la sonda. El giro de las ruedas en esa fila estática sólo sirve para aislar el costo. La reducción geométrica cumple M-182 (25k/8k/2k), pero no reduce llamadas. PE y TA deben evaluar instancias por pieza y sombras compartidas antes de usar una flota.

**Alcance visual.** Del [concepto #367](../direction/rivera/concept/) y la [auditoría #372](../direction/rivera/audit/) tomamos separación entre vidrio, techo, fondo y calle. El estudio deja ver también la repetición del color civil y la pérdida de detalle del interior a distancia. No hubo foto Mapillary de este diseño original desde la misma cámara. Quedan pendientes evaluación de DA, movimiento en Rivera con iluminación del juego y prueba física en M2, WebGPU Ultra 1080p, 100 autos y 200 peatones durante 15 minutos. El video reproduce 16 cuadros por segundo elegidos para exportar. No mide FPS.

## Contrato para GE y PE

Metros, GLB diestro, +X hacia adelante, +Y arriba, −Z conductor. Origen en el suelo bajo el centro entre ejes. Importar en escena diestra o conservar la conversión de raíz de Babylon. [CAR_TYPES.sedan y carAxles](../../../web/src/carmodels.js) definen 4,45 × 1,74 × 1,47 m, batalla 2,60 m. FrontLeft y FrontRight en X +1,30, RearLeft y RearRight en −1,30. Centros Y 0,31, Z ±0,73757651, radio 0,31. Las ruedas giran localmente sobre Z y la dirección sobre Y. Puntos de diseño (X,Y,Z) para P3D, por lado según signo de Z:

|Fila|Superficie del asiento|Entrada exterior a pie|
|---|---|---|
|Delantera|(0,27 / 0,639 / ±0,367)|(0,34 / 0 / ±1,15)|
|Trasera|(−0,669 / 0,615 / ±0,37)|(−0,52 / 0 / ±1,15)|

**Ópticas para GE · M-407-V3D.** El origen de los nodos Lights y Tail sigue en el pivote del vehículo. Centros aproximados medidos sobre los reflectores en LOD 0, en metros. El haz del visor parte en (2,114 / 0,645 / ±0,609), unos 30 mm por delante del faro exterior para evitar que la fuente quede dentro del reflector.

|Elemento|X|Y|Z|
|---|---:|---:|---:|
|Faro exterior|2,084|0,629|±0,574|
|Faro interior|2,151|0,623|±0,440|
|Antiniebla|2,087|0,345|±0,549|
|Segmento trasero central|−2,064|0,811|±0,643|

El verificador lee los vértices de los seis GLB. Con espejos y placas, la envolvente simétrica máxima ocupa 4,486 × 1,767 m. Altura máxima 1,470 m civil y 1,628 m taxi. [vehicleBody](../../../web/src/vehicle-contact.mjs) reserva 4,590 × 1,780 m para sedan. La rueda llega como máximo a 0,883 m del eje central en la curva ensayada de radio 16 m. A 7 m puede llegar a 0,936 m, hasta 5 cm fuera. Al tope de dirección, el neumático del taxi puede sobresalir hasta 5,2 cm y el del civil hasta 5,5 cm. **El taxi activo usa hatch**, 4,090 × 1,740 m. Sobresaldrían hasta 19,8 cm longitudinales y 1,4 cm por lado. No sustituirlo sin acuerdo con GE y PE.

En la secuencia, el centro del eje trasero recorre 3 m de arco. Para un centro de giro a distancia R, cada rueda sigue el radio hipotenusa de (R − z, x + 1,30). Su dirección es tangente y el ángulo de rodadura equivale a su recorrido dividido por 0,31. El test comprueba en avance y reversa que la velocidad de contacto se anula en ambos ejes del plano con tolerancia de 10⁻⁶ m/s. Es una comprobación cinemática ideal sin suspensión ni interacción con el simulador.

## Reproducción desde la raíz

Con Node 24, Python 3.12, NumPy, Pillow, DejaVu Sans Condensed Bold, Playwright para Python, Chromium en /usr/bin/chromium y FFmpeg:

```sh
npm ci --prefix web
python3 art/vehicles/generate.py
node art/vehicles/verify.mjs
sh art/vehicles/serve.sh
```

Abrir http://127.0.0.1:8766/ o ejecutar en otra terminal `python3 art/vehicles/capture.py`. Para generar los ocho controles con la versión previa disponible en Git, ejecutar `BASELINE=2c91981 python3 art/vehicles/capture.py`. Playwright intercepta únicamente el GLB del auto. Con el mismo servidor y el historial local, ejecutar `python3 art/vehicles/study.py` para regenerar la lámina de cabinas. La vista inicial es el taxi blanco en la calle. Parámetros de ejemplo `?catalog&d=13.5&lod=0&angle=-.90`, `?profile&d=6`, `?street&evening&portrait&d=7&angle=-.74`, `?street&chase&angle=-3.14159&d=7&move`, `?civil&d=15`, `?move&d=8`, `?row&angle=-1.57&d=105`. Se puede fijar `lod=0`, 1 o 2. Los GLB se regeneraron idénticos y pasaron Khronos glTF Validator sin errores ni advertencias.

**Procedencia.** V3D adaptó las superficies paramétricas de [coachwork](../../../web/tools/coachwork/) del proyecto, diseñó la cabina, decoración y materiales del Prado y preparó el visor y las pruebas bajo [MIT](../../../LICENSE). La decoración, las ruedas de acero y el equipo de taxi son diseños de V3D. Letras rasterizadas con [DejaVu Sans](https://dejavu-fonts.github.io/License.html), sin redistribuir la fuente. La maqueta usa los [árboles y vidrieras de TA](../../../art/technical/rivera/), además de Quarry 01, Asphalt 02 y Concrete Tiles de [Poly Haven, CC0](../../../web/public/textures/CREDITS.md). No se incluyen fotos de Mapillary.

### Tope de dirección de GE · M-180 y M-192

GE confirmó la base sedan y mantener aparte el hatch. Con ±0,43 rad y todas las fases de rodadura, la envolvente delantera llega a 0,9445 m de semiancho en el civil y 0,9415 m en el taxi. Son hasta 5,5 y 5,2 cm respectivamente fuera de la huella. El test acota el paso de rueda con la cuerda del arco interior de radio 0,364 m. La esfera que contiene cada rueda cabe en ese arco incluso con giro máximo. Falta revisar con PE y GE la tolerancia lateral en el juego. No se modifica la colisión.
