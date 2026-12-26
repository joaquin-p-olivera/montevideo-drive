# Prado · F0-57 · #377

Sedán de cuatro puertas y variante taxi de Montevideo. Prototipo aislado sobre `f846d71`. [Vista delantera](front.jpg) · [Trasera](rear.jpg) · [Giro de 49 cuadros](turn.mp4) · [Cinco autos](group.jpg) · [Fila de veinte](row.jpg) · [Registro de Babylon](review.json)

![Prado taxi](front.jpg)

## Lectura y costo

|Distancia al centro|Civil · triángulos / bytes|Taxi · triángulos / bytes|Observación|
|---|---:|---:|---|
|3 m · LOD 0|[9.672 / 766.408](civil-3.jpg)|[10.752 / 850.636](taxi-3.jpg)|Se ven costuras de puertas, biseles, tapizado, volante, apoyacabezas y radios dobles.|
|15 m · LOD 1|[3.232 / 264.112](civil-15.jpg)|[4.120 / 333.368](taxi-15.jpg)|Se conservan vidrios, pilares y cartel. Desaparecen lentes secundarios, suciedad del zócalo y biseles.|
|40 m · LOD 2|[1.564 / 133.784](civil-40.jpg)|[1.588 / 135.644](taxi-40.jpg)|La franja y la forma del cartel identifican al taxi. Se omiten letras, butacas delanteras y radios.|

Cada GLB contiene diez nodos con una primitiva y un material PBR cada uno. Cero imágenes, cero bytes de texturas embebidas. Color de vértice lineal, pintura metálica 0,39 con rugosidad 0,24, vidrio alfa 0,51, tapizado rugoso. Paint, Glass, Trim, Cabin, Chrome y Lights separan superficies fijas. Las ópticas se agrupan y los espejos usan reflejo de entorno. Puertas fijas, sin pasajero, iluminación funcional ni reflejos locales. Las placas son ficticias. Los tres archivos por variante permiten elegir un nivel al cargar, sin transición automática durante el zoom.

**Prueba de software.** Chromium 156.0.8078.79, WebGL 2 sobre ANGLE SwiftShader, 1440 × 900. Cámara orbital a (0, 0,74, 0), azimut −1,27 rad y ángulo polar 1,31. Misma pose para ambas variantes a cada distancia. FOV vertical 1,27 rad a 3 m para encuadrar el auto y 0,66 a 15 y 40 m. El grupo usa 0,81. El visor mide el incremento de llamadas durante el cuarto render, incluido suelo, prepasada de vidrio y sombras. Un auto da 22 en cada nivel y cinco dan 102. En la fila a 105 m hay diez civiles y diez taxis sin instanciar, LOD 2. Sin sombras ni ruedas da 141, con las 80 ruedas animadas da 221 y al habilitar sombras da 402. El giro de las ruedas en esa fila estática sólo sirve para aislar el costo. La reducción geométrica cumple M-182 (25k/8k/2k), pero no reduce llamadas. PE y TA deben evaluar instancias por pieza y sombras compartidas antes de usar una flota.

**Alcance visual.** Del [concepto #367](../direction/rivera/concept/) y la [auditoría #372](../direction/rivera/audit/) tomamos separación entre vidrio, techo, fondo y calle. El estudio deja ver también la repetición del color civil y la pérdida de detalle del interior a distancia. No hubo foto Mapillary de este diseño original desde la misma cámara. Quedan pendientes evaluación de DA, movimiento en Rivera con iluminación del juego y prueba física en M2, WebGPU Ultra 1080p, 100 autos y 200 peatones durante 15 minutos. El video reproduce 16 cuadros por segundo elegidos para exportar. No mide FPS.

## Contrato para GE y PE

Metros, GLB diestro, +X hacia adelante, +Y arriba, −Z conductor. Origen en el suelo bajo el centro entre ejes. Importar en escena diestra o conservar la conversión de raíz de Babylon. [CAR_TYPES.sedan y carAxles](../../../web/src/carmodels.js) definen 4,45 × 1,74 × 1,47 m, batalla 2,60 m. FrontLeft y FrontRight en X +1,30, RearLeft y RearRight en −1,30. Centros Y 0,31, Z ±0,73757651, radio 0,31. Las ruedas giran localmente sobre Z y la dirección sobre Y. Puntos de diseño (X,Y,Z) para P3D, por lado según signo de Z:

|Fila|Superficie del asiento|Entrada exterior a pie|
|---|---|---|
|Delantera|(0,27 / 0,639 / ±0,367)|(0,34 / 0 / ±1,15)|
|Trasera|(−0,669 / 0,615 / ±0,37)|(−0,52 / 0 / ±1,15)|

El verificador lee los vértices de los seis GLB. Incluidos espejos y placas miden 4,530 × 1,776 m, altura 1,470 o 1,6345 m con cartel. [vehicleBody](../../../web/src/vehicle-contact.mjs) reserva 4,590 × 1,780 m para sedan. La rueda llega como máximo a 0,885 m del eje central en la curva ensayada de radio 16 m. A 7 m puede llegar a 0,940 m, hasta 5 cm fuera. **El taxi activo usa hatch**, 4,090 × 1,740 m. Sobresaldrían 22 cm por extremo y 1,8 cm por lado. No sustituirlo sin acuerdo con GE y PE.

En la secuencia, el centro del eje trasero recorre 3 m de arco. Para un centro de giro a distancia R, cada rueda sigue el radio hipotenusa de (R − z, x + 1,30). Su dirección es tangente y el ángulo de rodadura equivale a su recorrido dividido por 0,31. El test comprueba en avance y reversa que la velocidad de contacto se anula en ambos ejes del plano con tolerancia de 10⁻⁶ m/s. Es una comprobación cinemática ideal sin suspensión ni interacción con el simulador.

## Reproducción desde la raíz

Con Node 24, Python 3.12, NumPy, Playwright para Python, Chromium en /usr/bin/chromium y FFmpeg:

```sh
npm ci --prefix web
python3 art/vehicles/generate.py
node art/vehicles/verify.mjs
sh art/vehicles/serve.sh
```

Abrir http://127.0.0.1:8766/ o ejecutar en otra terminal `python3 art/vehicles/capture.py`. Parámetros de ejemplo `?civil&d=15`, `?move&d=8`, `?row&angle=-1.57&d=105`. Se puede fijar `lod=0`, 1 o 2. Los GLB se regeneraron idénticos y pasaron Khronos glTF Validator sin errores ni advertencias.

Autoría de formas, glifos, materiales, generador, visor y capturas originales de V3D para Montevideo Drive bajo [MIT](../../../LICENSE). Medidas del repositorio. La franja amarilla sobre blanco es una propuesta visual, sin identificación comercial. Único recurso artístico externo del visor, [Quarry 01 de Poly Haven, CC0](../../../web/public/textures/CREDITS.md), ya en el repo. Sin fotografías redistribuidas.

### Tope de dirección de GE · M-180 y M-192

GE confirmó la base sedan y mantener aparte el hatch. Con ±0,43 rad y todas las fases de rodadura, la envolvente delantera llega a 0,9487 m de semiancho. Son hasta 5,9 cm fuera de la huella, por encima de los 5 cm comentados para la curva de 7 m. El test acota el paso de rueda del generador con el polígono interior de radio 0,39 m y descuenta el desnivel de 0,03 m entre arco y centro. La esfera que contiene cada rueda cabe en ese arco incluso con giro máximo. Falta revisar con PE y GE la tolerancia lateral en el juego. No se modifica la colisión.
