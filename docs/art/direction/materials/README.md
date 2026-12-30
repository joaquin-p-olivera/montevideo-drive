# Montevideo Drive · Materiales de Play desde el GT

**DA · F0-130 · [#566](https://github.com/joaquin-p-olivera/montevideo-drive/issues/566) · main c5419ad con #563 y #561**

**Decisión.** Conservar el asfalto base. Ya se solicitan color y normal 4K. El primer ensayo de suelo debería corregir cómo termina una reparación y cómo se desprende la pintura. En paralelo, terminar un comercio de Rivera con profundidad verificable y probar por separado la rugosidad de cada material de fachada. Son cambios que se pueden juzgar mientras se conduce.

[Visor con siete anotaciones](visor.html) · [Guía y seis conceptos de acabado](superficies.md) · [Inventario explicado](inventario.md) · [Texturas](texturas.csv) · [Materiales](materiales.csv)

Para el visor, ejecutar `python3 -m http.server 8080 --bind 127.0.0.1` en esta carpeta y abrir `http://127.0.0.1:8080/visor.html`. Permite alternar tomas y ocultar marcas. En GitHub se pueden ampliar las tomas siguientes y usar las coordenadas de la tabla.

## Evidencia de Play · cámara de seguimiento normal

[![Visor de la captura de mediodía con siete puntos](anotaciones.png)](noon.jpg)

[Ver la captura completa sin marcas](noon.jpg)

|12 h · lluvia recién seleccionada|22 h · mismo clima seleccionado|
|---|---|
|[![Transición de lluvia](wet.jpg)](wet.jpg)|[![Noche](night.jpg)](night.jpg)|

### Anotaciones y orden de trabajo

Coordenadas en píxeles desde arriba a la izquierda. P0 se refiere al orden de los ensayos de arte, sin bloquear el merge anterior. El detalle de producción y las pruebas de aceptación están en la [guía](superficies.md).

|Punto|Lectura desde el GT|Acción, responsable y prueba de salida|
|---|---|---|
|1 · 488,563 · P0|El cambio de tono detrás del GT tiene dos lados muy rectos y se lee como superposición. La causa exacta puede incluir iluminación o cambio de paño.|PE aislar sombra, campo de desgaste y material por separado. Si es un corte, TA dar espesor aparente al borde y continuidad al árido. Conservar contraste de pavimentos sin un rectángulo que parezca pegado al suelo en 36 m.|
|2 · 338,536 · P0|La doble amarilla sigue muy saturada y regular frente al gris gastado. Se perciben manchas, pero la franja apenas pierde material.|TA ensayar una pérdida de cobertura pequeña donde cruzan ruedas. PE mezclar con la misma normal de calzada. Comparar a 3 y 30 m, con los límites y el color vial intactos.|
|3 · 789,530 · P0|Al activar lluvia la calzada cambia antes que la vereda. En la esquina el contacto del cordón se apoya en una línea oscura muy continua.|PE comparar selección discreta de mapas de rain.js con la interpolación de dampPaving. TA variar la base por acumulación de sedimento. Exigir continuidad en ambos sentidos y un límite visible sin línea negra uniforme.|
|4 · 846,465 · P2|La cobertura de #561 se mantiene y los dos fragmentos negros llaman más la atención que la cavidad. El resto del paño conserva buena escala.|TA suavizar el contraste de uno de los cantos y variar sus siluetas. Desde el GT deben leerse como una rotura anclada al paño. No rehacer la vereda completa.|
|5 · 1080,327 · P0 comercial|Detrás de los marcos de TaTa la zona central se ve oscura y casi plana. Los carteles se reconocen mejor que los objetos.|TA continuar [#558](https://github.com/joaquin-p-olivera/montevideo-drive/issues/558) en un vano verificado, sin duplicar locales. PE probar reflejo oblicuo. Distinguir marco, exhibición y fondo al pasar de frente a 45° de día y de noche.|
|6 · 198,156 · P1|En el árbol izquierdo cuesta separar las hojas inferiores de la sombra. La copa sobre el café ofrece un control mejor de huecos.|TA agrupar hojas y preservar claros. PE evaluar iluminación de reverso y cobertura de mip. Sin halo claro ni salto de densidad en la aproximación.|
|7 · 339,263 · P1|El frente izquierdo encadena módulos azul grisáceo y cuesta distinguir locales. En otros paños minerales hay además una limitación comprobada de rugosidad compartida. Son problemas distintos.|TA variar profundidad en vanos documentados y entregar muestras de revoque y ladrillo. PE comparar cada muestra con su rugosidad propia frente a la de pavimento con exposición fija. Mantener la modulación del edificio y diferenciar material por brillo a 45°.|

## Comprobación y límites

En dos zonas contiguas de calle la diferencia de tono se mantiene casi idéntica cuando comienza la lluvia. La vereda apenas cambia en esa misma toma. Conviene aislar el cambio de mapa antes de oscurecer globalmente el material.

|Área x,y · ancho × alto|Mediana en seco|Inicio de lluvia|Cambio|
|---|---:|---:|---:|
|Calle izquierda 360,592 · 64 × 36|116,6|107,7|−8,9|
|Calle derecha 465,592 · 64 × 36|92,0|83,0|−9,0|
|Vereda próxima 882,490 · 126 × 84|153,6|153,4|−0,2|
|Vereda al fondo 910,399 · 100 × 40|162,9|162,4|−0,5|

Mediana de Y′ por píxel de JPEG decodificado a RGB de 8 bits, con pesos 0,2126 / 0,7152 / 0,0722, redondeada a una décima. Es señal de pantalla con luces, sombras y exposición. No mide reflectancia física.

1. Construir con `npm run build:runtime` en web. Servir web/public, abrir play.html sin parámetros en perfil limpio, pulsar inicio y dejar el GT a 0 km/h. Chromium WebGPU con SwiftShader, tráfico JS por ausencia de Rust, 1280 × 720. Guardar JPG calidad 95 con HUD. Se esperaron tres callbacks de animación tras inicio y cuatro tras cada reanudación. Cambiar de despejado a lluvia a las 12 y luego a 22 h manteniendo lluvia seleccionada. El tráfico y el tiempo de simulación pueden variar.
2. [La transición](../../../../web/src/babylon/weather-transition.js) dura 1,6 s simulados. [game.js](../../../../web/src/babylon/game.js) limita el paso. El número de callbacks no certifica que haya terminado. En [rain.js](../../../../web/src/babylon/rain.js) la selección de mapa cambia al primer peso positivo. Repetir sincronizado a 0, 0,8 y 1,6 s, de ida y vuelta, en M2. Como control histórico [#563 a 0,8 s](../../../facade-play/after/cloudburst.jpg) y [1,6 s](../../../facade-play/after/rain.jpg) usan otra cámara y preceden a #561.
3. Revisé también muestras 0, 5, 10 y 15 del [recorrido previo de #563](../../../facade-play/drive.webp). En 31,6 m se reconocen las reparaciones oscuras rectangulares y la continuidad de las marcas al cruzar. Esa secuencia a 5 Hz no valida parpadeo ni las veredas nuevas. Quedan abiertos el recorrido continuo del build actual, una pasada de costa, la estabilización climática y las mediciones M2. El contador del render por software no es una referencia de rendimiento.

### Lectura de noche

A las 22 h el brillo cálido en el carril derecho ayuda a ubicar el contacto del GT con el piso. Preservarlo. El vano central de TaTa pasa de 75,0 a 129,1 de mediana Y′ en (1060,307), 30 × 44 px. Se separa la carpintería, pero el fondo claro compite con los productos. En #558 comparar dos profundidades de estantería manteniendo la exposición. PE debe revisar también la banda muy iluminada de la vereda opuesta, debajo del árbol izquierdo. Aceptar si conserva juntas y pies del peatón sin apagar el reflejo del carril.
