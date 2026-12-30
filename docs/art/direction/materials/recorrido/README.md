# Rivera en movimiento desde el GT

**Dirección Artística · F0-132 · [#571](https://github.com/joaquin-p-olivera/montevideo-drive/issues/571) · [Evaluación anterior](../README.md)**

[Comparación sincronizada](comparacion.mp4) · [Seco](seco.mp4) · [Lluvia](lluvia.mp4) · [Noche](noche.mp4) · [Detalle a 30 Hz](cruce.mp4) · [Mediciones](muestras.csv) · [Método](metodo.md)

**Priorizaría el brillo de la vereda opuesta bajo lluvia y el salto del vehículo blanco.** El primer problema borra la superficie durante la aproximación. El segundo distrae justo cuando hay que leer el cruce. Para TA, la mejora de mayor alcance es variar los cortes y el desgaste de la calle sin aumentar la resolución.

![Tres capturas animadas de Play, ordenadas por tiempo de aceleración](comparacion.webp)

Videos reales de Play, sin interpolación de imágenes. La vista previa está reducida. Para juzgar los bordes usar los MP4 individuales. En GitHub, si el reproductor no aparece, abrir el archivo y elegir Download raw file. El espejo, la precipitación y los cambios de luz son del juego.

## Cómo comparar

Mismo arranque de Rivera, misma dirección y cuatro segundos con W. Cada toma conserva su cámara, la exposición automática y la física. La comparación por tiempo muestra la conducción. Para mirar el mismo lugar hay que emparejar por distancia. A los 2 s el GT recorrió 9,57 m en seco y 7,91 m con lluvia. El par seco 2,0 s y lluvia 2,2 s lo ubica prácticamente en el mismo sitio.

|Pasada|A los 9,58 m|Alrededor de 29,7 m|Distancia y velocidad a los 4 s|
|---|---|---|---|
|Seco · 12 h|[![Seco a 2,0 s](seco-020.jpg)](seco-020.jpg) 2,0 s|[![Seco a 3,5 s](seco-035.jpg)](seco-035.jpg) 3,5 s|38,47 m · 66,7 km/h|
|Lluvia · 12 h|[![Lluvia a 2,2 s](lluvia-022.jpg)](lluvia-022.jpg) 2,2 s|[![Lluvia a 3,9 s](lluvia-039.jpg)](lluvia-039.jpg) 3,9 s|31,17 m · 55,0 km/h|
|Noche · 22 h|[![Noche a 2,0 s](noche-020.jpg)](noche-020.jpg) 2,0 s|[![Noche a 3,5 s](noche-035.jpg)](noche-035.jpg) 3,5 s|38,47 m · 66,7 km/h|

Ampliar cada imagen para inspeccionar el original. Los pares de día y lluvia difieren 1 cm y 4,7 cm en recorrido, respectivamente. El auto puede cabecear de forma distinta y los actores siguen su propio reloj. Las fotos permiten comparar superficies y la evolución de la luz, sin restar píxeles como si todo el contenido coincidiera.

Se verificaron las 123 muestras principales sin choques del GT, errores ni sectores pendientes, con WebGPU, detalle de Play y antialiasing temporal activos. Las tres pasadas se hicieron en main 553585d, con #568 integrado y antes de los cambios comerciales de #570. Para la noche elegí piso seco y 22 h para separar el efecto de las luces del de la lluvia. La muestra de lluvia se hizo con precipitación activa desde el arranque y 2,5 s de espera simulada. En #568 la opción elegida era «Tras la lluvia». El nuevo recorrido sustituye aquella referencia para juzgar tormenta sostenida. El cambio entre climas sigue siendo una prueba aparte.

## 1 · Lluvia · PE con TA

**Prioridad alta.** Al inicio de [lluvia](lluvia.mp4) mirar al peatón sobre la vereda opuesta, entre el árbol de la torre y la parada. Al avanzar hasta 1,8 s el peatón se recorta contra una franja marfil casi continua. En el mismo recorrido se puede seguir la modulación de las baldosas a la derecha del poste verde. Conservar el grano visible entre charcos, el reflejo interrumpido del GT y la separación del cordón cercano.

|Recorte inicial x, y, ancho, alto|Seco 12 h|Lluvia 12 h|
|---|---:|---:|
|Vereda opuesta · 170, 191, 44, 5|112,2 · 37,7|216,0 · 6,0|
|Vereda próxima · 600, 280, 65, 35|152,6 · 56,3|109,9 · 56,0|
|Calzada inferior · 280, 345, 176, 70|100,0 · 25,4|57,0 · 20,7|

Cada celda muestra mediana Y′ y amplitud P90 − P10, en escala 0–255 y redondeadas desde los percentiles publicados a una décima. La banda lejana tiene sólo cinco píxeles de alto. Es una alarma de pérdida de detalle en esta vista, no una medición física. No hay píxeles por encima de 245 en ese recorte de lluvia. El problema es la uniformidad del brillo aunque no llegue a blanco puro.

**Ensayo.** PE aislar aporte especular, cielo e iluminación indirecta de esa vereda manteniendo la cámara. TA revisar continuidad de rugosidad y retención entre paños. Comparar sólo un cambio por vez contra [ground.js](../../../../../web/src/babylon/ground.js) y [rain.js](../../../../../web/src/babylon/rain.js). Confirmar a 1280 × 720 antes de cambiar la respuesta global. Aceptar cuando se pueda seguir el contacto de los pies y el borde del cordón durante la aproximación sin perder las juntas próximas ni las zonas mates de la calle. A 768 × 432 propongo como señal secundaria recuperar al menos 12 niveles de amplitud en el recorte lejano, sin ruido añadido.

## 2 · Seco · TA con PE

**Prioridad alta para la próxima pasada de suelo.** La reparación del arranque permanece anclada al piso y abandona la imagen al avanzar. A 2,6–3,4 s se suceden más cortes rectangulares a ambos lados del eje del GT. La doble amarilla y los trazos blancos hacen legible el cruce, pero su borde uniforme y las esquinas casi idénticas de las reparaciones reducen la sensación de desgaste acumulado.

[block-surface.js](../../../../../web/src/babylon/block-surface.js) genera once cortes por eje con el mismo tipo de contorno de cuatro lados. [dry-ground.js](../../../../../web/src/rivera-lab/dry-ground.js) añade desgaste localizado. Son capas a aislar en el ensayo. El video no identifica por sí solo qué capa produjo cada mancha.

**Ensayo.** TA variar el remate de las zanjas según dirección de obra, con un paño bien cortado, un borde desgranado y un sello parcial. Perder pequeñas islas de pintura en las huellas sin mover marcas. PE alternar la máscara de reparación y la contribución de la sombra por separado. Mantener el escaneo 4K como referencia. Aceptar si las dos reparaciones consecutivas se distinguen por su borde al pasar, la señalización conserva su lectura a 30 m y el arreglo no se desplaza respecto de las grietas.

## 3 · Control del cruce · GE y PE

[Video independiente](cruce.mp4) · [31 muestras y posiciones](cruce.csv)

![Seis imágenes consecutivas del vehículo blanco durante el giro](cruce.jpg)

**Prioridad alta de diagnóstico.** Seguir el auto blanco que llega de frente por la izquierda. Entre 1,633 y 1,667 s pasa de vista casi frontal a exponer todo el lateral, con restos de su posición sobre el fondo. El cambio persiste al presentar cada paso de 1/30 s. Las 11 posiciones del GT comunes a esta repetición y al video seco coinciden dentro de 0,1 mm por eje. El contador de SUV próximos pasa de cero a uno recién a 1,733 s. Ese contador agregado no identifica al auto. No alcanza para atribuir el salto a un LOD, a una deformación o al antialiasing.

**Ensayo.** GE registrar id, posición, rumbo e instancia del vehículo entre 1,5 y 1,9 s. PE comparar la misma traza con historial temporal activo e inactivo y marcar el cuadro de cambio de malla. Si el rumbo es continuo y el contorno cambia con la malla, coordinar con VD. Aceptar cuando el frente, los ejes y el techo describan un giro continuo y quede una sola silueta por cuadro. El recorte muestra x 160, y 132, 204 × 92, ampliado al doble.

## 4 · Noche despejada · PE con TA

**Prioridad media.** A 0–1,5 s las luces de los apartamentos, la separación de las baldosas junto a TaTa y la transición de luz cálida a sombra sostienen el volumen de la esquina. Mantener ese contraste. En el [encuadre a 3,5 s](noche-035.jpg), la cara lateral de la parada de la izquierda apenas se separa del fondo oscuro. Las copas de las palmeras se confunden con la planta baja de la torre. La doble amarilla sigue legible mientras que el borde izquierdo se pierde antes de llegar a la parada.

**Ensayo.** PE comparar el aporte difuso local en la parada y el pie de la torre manteniendo fijos cielo, faros y exposición. TA verificar que al variar el nivel de detalle sobrevivan los claros entre hojas y el perfil de los troncos. Aceptar cuando pueda seguirse el poste, la cubierta del refugio y el borde de la vereda de 3,2 a 4 s sin convertir las ventanas encendidas en manchas blancas. No usar la lectura de los interiores de estas tomas para cerrar #570.

### Qué conservar

El café cambia del nivel 2 al 1 en seco a 2,3 s y con lluvia a 2,5 s. Se mantiene reconocible por el frente de ladrillo, la franja roja y la esquina arbolada. No veo un salto dominante en esos cuadros. Preservar esa silueta, la lectura de las marcas a distancia y los reflejos discontinuos del agua antes que la textura fina del fondo. Validar el parpadeo de alta frecuencia a velocidad nativa en equipo real.
