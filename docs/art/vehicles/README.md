# Citroën C-Elysée · F0-57 · #377

Sedán civil y taxi montevideano 1057. Prototipo aislado para el visor Babylon. [Vista delantera](front.jpg) · [Trasera](rear.jpg) · [Giro de 49 cuadros](turn.mp4) · [Cinco autos](group.jpg) · [Fila de veinte](row.jpg) · [Registro de Babylon](review.json)

## Unidad 1057

![Taxi blanco con franja amarilla](catalog.jpg)

[En la calle](portrait.jpg) · [Perfil ortográfico](profile.jpg)

[Al atardecer](evening.jpg) · [Giro](turn.mp4) · [Desde atrás en movimiento](chase.mp4)

## Fuente y adaptación

Adaptación de [Citroen C-elysee](https://sketchfab.com/3d-models/citroen-c-elysee-365c36efd01f4ab094a61484de40b4a7) de [Nieve5677](https://sketchfab.com/niev), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). El GLB de origen de 26.955.432 bytes identifica autor, licencia y enlace en `asset.extras`. Los derivados conservan estos créditos en `asset.copyright`. Incluir [la atribución](../../../art/vehicles/ATTRIBUTION.md) al distribuir el juego. La licencia de la malla no concede derechos de marca. El emblema frontal permanece visible y requiere revisión de DA antes de la publicación del juego.

![Comparación del Prado y el C-Elysée](study.jpg)

Abrí [compare.html](compare.html) desde una copia local del repositorio para desplazar la división entre el Prado de `eab6fd6` y el C-Elysée en seis vistas.

La carrocería, cristales, manijas, espejos, parrilla y contornos de las luces derivan del GLB recibido. Se separaron islas por conectividad y se redujo cada pieza en Blender con presupuestos propios. La transferencia de normales descarta las caras del lado opuesto en los pliegues. Se ajustaron las dimensiones a los ejes del juego y se comprimieron los extremos de los retrovisores para que entren en la huella. Las ópticas usan superficies simétricas con reflectores dibujados en el atlas. Los faros antiniebla carecen de haz propio.

El habitáculo usa las butacas, tablero y volante de V3D. Se reemplazaron ruedas, pasarruedas, fondo y matrículas. El civil y el taxi comparten ruedas de acero. En LOD 2 se omiten los espejos exteriores, las manijas y el equipo fino del taxi. Las juntas y los reflejos pueden cambiar al simplificar la chapa. El taxi blanco conserva el número 1057, franja amarilla, identificación ficticia STX 1057, mampara, taxímetro y cartel de techo. No hay variante negra.

En los dos niveles próximos del taxi el dibujo de la banda de rodamiento y el texto del flanco giran con el neumático. En primer plano se ven los cinco bulones, el labio de la llanta y las catorce marcas de ventilación. Los calados se simulan con discos oscuros. El generador comprueba que la esfera que contiene cada rueda queda delante de la faldilla en todo el giro. Hay salpicaduras en los pasos de rueda, faldillas, antena, mampara con paños ahumados, taxímetro y señal roja de LIBRE. El número de unidad se repite en las puertas y junto a las ópticas traseras.

El nodo Dispatch usa el atlas también para emisión. El letrero y el indicador son estáticos. La prueba de atardecer añade luz baja, dos haces que siguen al auto sobre el piso y halo selectivo en las lámparas. Estos efectos se ejecutan en el visor. La matrícula es ficticia.

## Revisión visual · vidrio, chapa y apoyo

|Misma escena y cámara · modelo de `eab6fd6`|C-Elysée|
|---|---|
|![Tres cuartos anterior](before-reference.jpg)|![Tres cuartos actual](reference.jpg)|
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
|0|[23.813 / 1.879.952](civil-3.jpg)|[24.337 / 2.070.404](taxi-3.jpg)|
|1|[7.587 / 782.296](civil-15.jpg)|[7.751 / 923.216](taxi-15.jpg)|
|2|[1.933 / 244.204](civil-40.jpg)|[1.979 / 290.856](taxi-40.jpg)|

El civil tiene once nodos y el taxi doce, con una primitiva y un material PBR por nodo. Paint, Glass, Trim, Cabin, Chrome, Lights y Tail separan las superficies fijas. Los cuatro centros de rueda se conservan. Pintura con metalicidad 0,32 y rugosidad 0,245, vidrio alfa 0,835 y barniz KHR_materials_clearcoat. Puertas fijas y espejos sin cámara. El visor elige el LOD al cargar. El zoom no lo cambia.

Un PNG sRGB por GLB, de 2048, 1024 o 512 px de lado. Civil, 387.766 / 235.511 / 82.174 bytes. Taxi, 479.557 / 344.156 / 123.911 bytes. El sombreado de las puertas se aplica una sola vez en el atlas. El número de texturas y su resolución se mantienen. Presupuestar 16 / 4 / 1 MiB en RGBA8 antes de mipmaps por atlas sin compartir. Las texturas del entorno se contabilizan aparte.

**Prueba de software.** Chromium 156.0.8078.79, WebGL 2 sobre ANGLE SwiftShader, 1440 × 900. Cámara orbital a (0, 0,74, 0), azimut −1,27 rad y ángulo polar 1,31. Misma pose para ambas variantes a cada distancia. FOV vertical 1,27 rad a 3 m para encuadrar el auto y 0,66 a 15 y 40 m. El grupo usa 0,81. El visor mide el incremento de llamadas durante el cuarto render, incluido suelo, prepasada de vidrio y sombras. En estudio, un civil da 24 llamadas y un taxi 26. El grupo de cinco da 122. El contacto añade una llamada por auto incluso al desactivar la sombra direccional. En la fila a 105 m hay diez civiles y diez taxis sin instanciar, LOD 2. Sin sombras ni ruedas da 191, con las 80 ruedas animadas da 271 y al habilitar sombras da 481. Frente a las 461 de da9a435, se suman veinte llamadas por el cartel independiente y su sombra en los diez taxis. La escena de calle completa registra 109 llamadas en el frente del taxi, 126 desde atrás y 113 en el ensayo al atardecer, sin incluir la captura inicial de la sonda. El giro de las ruedas en esa fila estática sólo sirve para aislar el costo. La reducción geométrica cumple M-182 (25k/8k/2k), pero no reduce llamadas. PE y TA deben evaluar instancias por pieza y sombras compartidas antes de usar una flota.

**Alcance visual.** Del [concepto #367](../direction/rivera/concept/) y la [auditoría #372](../direction/rivera/audit/) tomamos separación entre vidrio, techo, fondo y calle. El estudio deja ver también la repetición del color civil y la pérdida de detalle del interior a distancia. No hubo foto Mapillary de este modelo desde la misma cámara. Quedan pendientes evaluación de DA, movimiento en Rivera con iluminación del juego y prueba física en M2, WebGPU Ultra 1080p, 100 autos y 200 peatones durante 15 minutos. El video reproduce 16 cuadros por segundo elegidos para exportar. No mide FPS.

## Contrato para GE y PE

Metros, GLB diestro, +X hacia adelante, +Y arriba, −Z conductor. Origen en el suelo bajo el centro entre ejes. Importar en escena diestra o conservar la conversión de raíz de Babylon. [CAR_TYPES.sedan y carAxles](../../../web/src/carmodels.js) definen 4,45 × 1,74 × 1,47 m, batalla 2,60 m. FrontLeft y FrontRight en X +1,30, RearLeft y RearRight en −1,30. Centros Y 0,31, Z ±0,73757651, radio 0,31. Las ruedas giran localmente sobre Z y la dirección sobre Y. Puntos de diseño (X,Y,Z) para P3D, por lado según signo de Z:

|Fila|Superficie del asiento|Entrada exterior a pie|
|---|---|---|
|Delantera|(0,27 / 0,639 / ±0,367)|(0,34 / 0 / ±1,15)|
|Trasera|(−0,669 / 0,615 / ±0,37)|(−0,52 / 0 / ±1,15)|

**Ópticas para GE · M-407-V3D.** El origen de los nodos Lights y Tail sigue en el pivote del vehículo. Centros aproximados medidos sobre los reflectores en LOD 0, en metros. El haz del visor parte en (1,980 / 0,721 / ±0,540), unos 24 mm por delante del faro interior para evitar que la fuente quede dentro del reflector.

|Elemento|X|Y|Z|
|---|---:|---:|---:|
|Faro exterior|1,831|0,730|±0,688|
|Faro interior|1,956|0,720|±0,540|
|Antiniebla|1,903|0,404|±0,677|
|Segmento trasero central|−2,044|0,794|±0,701|

El verificador lee los vértices de los seis GLB. Con espejos y placas, la envolvente simétrica máxima ocupa 4,519 × 1,774 m. Altura máxima 1,470 m civil y 1,628 m taxi. [vehicleBody](../../../web/src/vehicle-contact.mjs) reserva 4,590 × 1,780 m para sedan. La rueda llega como máximo a 0,880 m del eje central en la curva ensayada de radio 16 m. A 7 m puede llegar a 0,934 m, hasta 5 cm fuera. Al tope de dirección, los neumáticos pueden sobresalir hasta 5,2 cm en ambas variantes. **El taxi activo usa hatch**, 4,090 × 1,740 m. Sobresaldrían hasta 21,5 cm longitudinales y 1,7 cm por lado. No sustituirlo sin acuerdo con GE y PE.

En la secuencia, el centro del eje trasero recorre 3 m de arco. Para un centro de giro a distancia R, cada rueda sigue el radio hipotenusa de (R − z, x + 1,30). Su dirección es tangente y el ángulo de rodadura equivale a su recorrido dividido por 0,31. El test comprueba en avance y reversa que la velocidad de contacto se anula en ambos ejes del plano con tolerancia de 10⁻⁶ m/s. Es una comprobación cinemática ideal sin suspensión ni interacción con el simulador.

## Reproducción desde la raíz

Los GLB optimizados están versionados. El visor y las pruebas funcionan sin el archivo de origen. Usar Node 24 y las dependencias de web. Para las capturas se usaron Playwright para Python, Chromium en /usr/bin/chromium y FFmpeg.

Para regenerar los seis archivos, descargar el GLB de Sketchfab enlazado arriba. La versión de trabajo se identifica por SHA-256 `55e4091755ee46a31c4d260c6a95ce2232b3d2fc2e223d54cd167945c96725d8`. La fuente sin optimizar queda fuera del repositorio. El [importador](../../../art/vehicles/elysee.py) comprueba el hash antes de leer las islas. Se usó Blender 4.3.2 en PATH, Python 3.12, NumPy 2.3.5, SciPy 1.17.0, Pillow 13.0.0 y DejaVu Sans Condensed Bold. El [generador anterior](../../../art/vehicles/generate.py) conserva el prototipo paramétrico y exige una carpeta de salida separada.

```sh
npm ci --prefix web
export PYTHONDONTWRITEBYTECODE=1
# Opcional, sólo para reconstruir los modelos
python3 art/vehicles/elysee.py /ruta/citroen_c-elysee.glb
node art/vehicles/verify.mjs
sh art/vehicles/serve.sh
```

Abrir http://127.0.0.1:8766/ o ejecutar en otra terminal `python3 art/vehicles/capture.py`. Para generar los ocho controles con la versión previa disponible en Git, ejecutar `BASELINE=eab6fd6 python3 art/vehicles/capture.py`. Playwright intercepta únicamente el GLB del auto. Una vez capturadas ambas versiones, ejecutar `python3 art/vehicles/study.py` para regenerar la comparación de carrocerías. La vista inicial es el taxi blanco en la calle. Parámetros de ejemplo `?catalog&d=13.5&lod=0&angle=-.90`, `?profile&d=6`, `?street&evening&portrait&d=7&angle=-.74`, `?street&chase&angle=-3.14159&d=7&move`, `?civil&d=15`, `?move&d=8`, `?row&angle=-1.57&d=105`. Se puede fijar `lod=0`, 1 o 2. Los GLB se regeneraron idénticos y pasaron Khronos glTF Validator sin errores ni advertencias.

### Tope de dirección de GE · M-180 y M-192

La rotación de las ruedas se evaluó con dirección de ±0,43 rad. Ambas variantes alcanzan 0,9415 m de semiancho en el peor caso, unos 5,2 cm fuera de la huella. El [verificador](../../../art/vehicles/verify.mjs) obtiene el radio de la esfera de cada rueda y calcula la distancia mínima del pivote a todos los triángulos fijos mediante proyección. El margen mínimo entre esfera y superficies fijas es 16,1 mm en los seis GLB. Esta prueba incluye todas las fases de giro alrededor del pivote, sin desplazamiento por suspensión. La tolerancia lateral de la física sigue pendiente con GE y PE.
