# Inventario de Play · lectura y límites

[Diagnóstico](README.md) · [Archivos y resolución](texturas.csv) · [Canales por material](materiales.csv)

## Qué cuenta cada fila

Base c5419adc6f760a43b03c290e63d560025ca12cb1. Tras `npm run build:runtime` en web, recorrido recursivo de web/public, incluidos los derivados del build, sin los clientes independientes centro y corredor. La biblioteca de autoría fuera de Play queda en F0-127. No se suman fotos de documentación, archivos de Blender ni variantes de otros clientes al presupuesto de Play.

* **texturas.csv** contiene las imágenes sueltas y las embebidas por bufferView en GLB o GLB.GZ. Formato y dimensiones de cabecera, bytes del archivo o bloque de imagen extraído, prefijo de 16 hexadecimales del SHA-256 del contenido para comparar copias. Para KTX2, ancho y alto de nivel base. Los JPEG no indican coste GPU. Las referencias externas de un GLB se cuentan en su ruta propia.
* **materiales.csv** lista cada entrada glTF, por contenedor e índice desde cero. BC es color base, MR rugosidad en G y metal en B, N normal, AO oclusión y E emisión. Una ruta es relativa al GLB y #n identifica su imagen interna. Los factores incluyen valores por defecto glTF y describen el archivo antes de adaptadores. Un campo vacío puede recibir color de vértice, texturas o parámetros en ejecución. Un ejemplo es Rivera brick de frontages.glb. En walk-kit se aprovechan datos de los recursos y el atlas común sustituye lecturas individuales.
* **200** indica respuesta HTTP observada al menos una vez en la sesión del GT, con rutas locales sin query. En imágenes internas y materiales informa del **contenedor**. No prueba visibilidad, residencia GPU ni uso de cada LOD. **—** significa sin respuesta observada en esta muestra. Incluye alternativas válidas, como modelos PNG de Solano si falla el decodificador KTX2. El [cargador](../../../../web/src/babylon/kit-textures.js) contempla ambas rutas. No borrar por esta columna.

## Qué llega a la pantalla además de los archivos

|Grupo|Fuente y construcción|Decisión|
|---|---|---|
|Calle|[ground.js](../../../../web/src/babylon/ground.js), [rain-field.js](../../../../web/src/babylon/rain-field.js) y [dry-ground.js](../../../../web/src/rivera-lab/dry-ground.js). Color y normal peak 4096². Rough 1024² y fractures 2048² alimentan campos 1024² de seco, mojado y pintura. El escaneo 4K evita el lienzo intermedio 2K.|Los dos JPEG peak suman 16.505.583 bytes. Hay variantes de 1K y 2K. aggregate.ktx2 y drainage.ktx2 están en disco y no aparecen en esta traza. La función aggregate de ground.js mezcla muestras en memoria. Su nombre no demuestra carga de ese archivo.|
|Piso peatonal|[walk-kit.js](../../../../web/src/rivera-lab/walk-kit.js), atlas WEBP y datos de cuatro GLB. En ground.js la rama de atlas genera color y ORM. La otra utiliza escaneos de baldosas. El cordón sí pide rough de pavimento.|La ausencia de concrete_tiles_rough en red es compatible con #561. Conservar correspondencia de juntas al comprimir.|
|Edificios|[architecture.js](../../../../web/src/babylon/architecture.js), [fachadas](../../../../web/src/babylon/facade-atlas.js), [frentes](../../../../web/src/babylon/fronts.js). Escaneos más paños generados, ventanas y materiales adaptados. mineralWash ya aporta escurrimiento y poro en la ruta mineral de ground.js.|Probar rugosidad específica en un vano comprobado. Evitar duplicar suciedad y luz precalculada.|
|Vegetación y suelo natural|Conjunto willow con color, N, AO, rough más siluetas ash, oak, pine. Jacarandá con imágenes internas en street.glb, fresnos con bark y sprays externos. leafy_grass, grava y arena aportan color.|Revisar cobertura alfa en movimiento antes de sumar hojas. Mantener la escala distinta de césped (2 m), grava (2,1 m) y arena (15 m). No extrapolar mediciones de la esquina a la Rambla.|
|Cielo, costa y ambiente|quarry y blouberg HDR, waternormals, ortofotos, [nubes](../../../../web/src/babylon/clouds.js), [rebote](../../../../web/src/babylon/bounce.js), [sondas](../../../../web/src/babylon/rivera-probes.js) y [corrección de color](../../../../web/src/babylon/film.js).|Separar mapas de entorno, datos geográficos y tablas generadas de los materiales de superficie. Reservar una salida costera para evaluar repetición y horizonte.|
|Vehículos y personajes|sedan-player declara pintura, carrocería, extremos, vidrio, patente y rueda. [Panorama](../../../../web/src/babylon/car-panorama.js) y [luces](../../../../web/src/babylon/street-light.js) modifican la lectura. Los grupos diversity piden WEBP externos además de mallas comprimidas.|Usar el techo del GT, las ruedas y el peatón como controles de exposición y apoyo. Antes de cambiar el asfalto verificar que no se borre la sombra del neumático ni se recorte el peatón. Coordinar los cambios de sus materiales con VD y P3D.|

Las texturas que genera la GPU, los canvas, atlas temporales, buffers de sectores, mapas de sombras, reflejos y objetivos de render no tienen una fila de imagen independiente. Para medir residencia hace falta una captura de recursos del dispositivo. Las fuentes preexistentes conservan sus [créditos generales](../../../../web/public/textures/CREDITS.md) y [de Rivera](../../../../web/public/textures/rivera/CREDITS.md). Sólo se incluyen vistas del juego con HUD y atribuciones y una lámina original. No se extraen ni adjuntan fotografías de relevamiento.

## Recuento de la sesión

|Unidad|Disponibles|Con respuesta directa o del contenedor|
|---|---:|---:|
|Imágenes externas|126|75|
|Imágenes embebidas|33|18|
|Total de imágenes por ruta e índice|159|93|
|Contenidos de imagen distintos por huella|136|93|
|Contenedores GLB y GLB.GZ|192|77|
|Entradas de material glTF|411|172|

Las 75 imágenes externas observadas suman 47.579.077 bytes en disco contando cada ruta una vez. Los dos JPEG 4K de la calle representan el 34,7 % de ese subtotal. Se incluyen ortofotos y entorno. La suma excluye mallas y texturas internas, solicitudes repetidas, caché y compresión HTTP. No equivale a transferencia de la página entera.

Para reproducir el cruce, guardar las respuestas del navegador durante las tres tomas, quitar origen y parámetros y deduplicar por ruta. Descomprimir GLB.GZ, leer el bloque JSON glTF y resolver material → índice de textura → source o KHR_texture_basisu → índice de imagen. Contar cada bufferView de imagen en su contenedor y cada URI externa en su ruta. Cruzar ambos listados con las respuestas 200. Los LOD y la población pueden cambiar entre sesiones.
