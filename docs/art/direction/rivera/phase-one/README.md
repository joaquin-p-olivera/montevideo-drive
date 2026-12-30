# Fase 1 · Revisión de luz desde el GT

[PR de PE #540](https://github.com/joaquin-p-olivera/montevideo-drive/pull/540) · [Conceptos #533](../play-light/README.md) · [Protocolo #538](../light-review/README.md) · [Ocho criterios en el Sheet](https://docs.google.com/spreadsheets/d/1vRM_MLtLzJcqcnvRJ8VpayjWLEc8em2DQxVY9KmJgGc/edit#gid=291226&range=A39:G48)

**Conservar los ajustes de mediodía y cielo cubierto. Mantener abierta la fase 1.** Falta luz útil a media distancia de noche. Priorizar la salida del cruce en dirección al auto azul. Antes del merge, revisar movimiento, transiciones y la evidencia pendiente de PE. Joaquín decide.

## Ocho criterios de DA

|Criterio|Estado|Evidencia en Play|Acción|Se acepta cuando|
|---|---|---|---|---|
|[01 · Rebote](compare/noon.jpg)|Parcial|El asfalto baja de 163,3 a 134,1. Las juntas siguen visibles. El bajo de Diamantis se lee más plano que en #533.|PE · Aislar rebote de pared a exposición fija. Conservar la respuesta del asfalto.|Ver pilares, huecos y cordón sin bajar el contraste de la marca de 60.|
|[02 · Contacto](compare/noon.jpg)|Parcial|Se distingue el contacto de ruedas y cordón. A las 22 los pies apenas se separan de la baldosa iluminada.|PE · Filmar pie, poste y rueda al pasar del sol a sombra. Separar de los apoyos revisados en #536.|La sombra sigue la base durante el paso completo sin hueco ni halo.|
|[03 · Penumbra](compare/cloudy.jpg)|Por validar|La sombra del poste pierde definición con nubes. El dibujo de copa sobre TaTa es tenue. Cambiar de clima no prueba suavidad por distancia.|PE · Seguir base y extremo de un poste a sol fijo. Verificar antes si hay copa que proyecte sobre la vereda.|Borde más ancho lejos del contacto, sin escalones ni vibración durante la marcha.|
|[04 · Atmósfera](compare/rambla.jpg)|Parcial|Nublado separa auto y segunda fila de edificios. Mejora la curva de la Rambla. La punta sigue difusa y a las 18:30 persiste el velo en Rivera.|PE · Mantener el avance nublado. Comparar solo dispersión de tarde a igual exposición.|Distinguir refugio, segundo plano y fondo. En la costa conservar un horizonte continuo.|
|[05 · Exposición](compare/night.jpg)|Parcial|Mediodía supera la meta, 43,6 → 72,0. De noche la vereda cercana sube de 73,0 a 86,3 y se pierde la calle tras el auto azul.|PE · Prioridad alta. Ajustar el alcance de luz indirecta y fuentes existentes después del cruce. Fijar exposición global.|Dos observadores ubican refugio, cruce y cuadra siguiente. Conservar detalle de vidriera y negro del cielo.|
|[06 · Color](compare/sunset.jpg)|Cumple en fijo|A las 18:30 se separan ladrillo cálido y sombra fría. La diagonal de sol de #533 es más fuerte. Siguen legibles señales y pintura.|PE · Mantener la separación de temperatura. Evitar un tinte naranja global para imitar el cielo de la IA.|Conservar neutralidad de la fachada clara, verdes y doble amarilla en los cuatro estados de Rivera.|
|[07 · Coherencia](compare/wet.jpg)|Parcial|El vidrio ya recibía cielo en A. En B se lee el borde interior. De noche el peatón queda en silueta contra el piso claro.|PE · Comparar la respuesta vertical de ropa y fachada con la del pavimento frente a TaTa al caminar.|La figura conserva volumen al cruzar la luz. GT, copa, vereda y persona comparten dirección de iluminación.|
|[08 · Transiciones](compare/cloudy.jpg)|Por validar|Pasaron los barridos por minuto en cuatro climas. Las tomas fijas no muestran el cambio entre climas ni el encendido continuo.|PE · Entregar video sin cortes de 12 → 18:30 → 22 y regreso. A las 12 alternar Despejado → Nublado → Despejado. Repetir en marcha.|Sin saltos de exposición, destellos ni pérdida del cruce. Marcar tiempos y encendido de comercios y calle.|

## Lectura local de la imagen

Valores Y′ de 0 a 255. Cada celda compara A → B. La prioridad es la lectura de la calle desde el GT. Una diferencia mayor por sí sola no certifica la escena.

|Rivera|Línea|Asfalto|Diferencia|Luneta|
|---|---|---|---|---|
|12:00|207,0 → 206,1|163,3 → 134,1|43,6 → **72,0**|143,1 → 130,6|
|18:30|207,0 → 210,5|81,4 → 69,4|125,6 → 141,1|144,1 → 127,1|
|22:00|175,2 → 166,8|62,3 → 69,6|112,9 → 97,1|59,5 → 51,6|
|16:00 nublado|205,3 → 204,4|96,4 → 85,0|108,9 → 119,4|133,7 → 127,0|
|16:00 tras la lluvia|204,3 → 204,3|75,9 → 63,3|128,4 → 141,0|135,7 → 124,7|

Se aplicó el método de #538 sobre los JPEG originales, con la misma caja de luneta de B en ambas versiones. Y′ = 0,2126 R + 0,7152 G + 0,0722 B. Mediana por zona, resta antes del redondeo. Origen superior izquierdo, final excluido. Línea x [350,420) y [382,384), asfalto igual x e y [386,393), luneta x [615,662) y [431,441), vereda x [863,956) y [454,510). El GT ya incorpora #539 en ambos lados. La comparación con la luneta negra de #515 no aísla el efecto de PE.

## Seis comparaciones

**A** · Play normal en 39a553b, ancestro común de main y #540. **B** · Play normal en 3a9edb6 de #540. Así se excluye el cambio de apoyos de #536 de ambos lados. **C** · Ilustración IA de #533, guía cualitativa de luz. No medir sus píxeles ni copiar sus cambios de geometría, cartelería o posiciones.

### Mediodía · 12:00

[![Mediodía · 12:00 · Play antes y después y concepto IA](compare/noon.jpg)](compare/noon.jpg)

[A original](before/noon.jpg) · [B original](after/noon.jpg) · [C concepto IA](../play-light/concept/noon.png)

El asfalto recupera peso y la pintura conserva brillo. Mantener este cambio al incorporar el suelo de TA. El pavimento de C tiene una sombra de copa más rica. Comprobar la posición real de la copa antes de tocar sombras.

### Atardecer · 18:30

[![Atardecer · 18:30 · Play antes y después y concepto IA](compare/sunset.jpg)](compare/sunset.jpg)

[A original](before/sunset.jpg) · [B original](after/sunset.jpg) · [C concepto IA](../play-light/concept/sunset.png)

Mejora la separación entre el rótulo de El Ceibo y el piso en sombra. El primer plano ya tiene suficiente contraste. El fondo de C conserva siluetas más claras detrás del refugio.

### Noche · 22:00

[![Noche · 22:00 · Play antes y después y concepto IA](compare/night.jpg)](compare/night.jpg)

[A original](before/night.jpg) · [B original](after/night.jpg) · [C concepto IA](../play-light/concept/night.png)

El contorno del peatón se reconoce y la vereda queda más iluminada. El refugio y la cuadra siguiente se pierden en sombra. C permite seguir la calle por una sucesión de zonas iluminadas. Probar primero la distribución de las fuentes existentes.

### Nublado · 16:00

[![Nublado · 16:00 · Play antes y después](compare/cloudy.jpg)](compare/cloudy.jpg)

[A original](before/cloudy.jpg) · [B original](after/cloudy.jpg)

Control adicional sin concepto en #533. Ahora se distingue el auto azul contra el fondo y se separan las fachadas detrás de la parada. Conservar esta mejora.

### Tras la lluvia · 16:00

[![Tras la lluvia · 16:00 · Play antes y después y concepto IA](compare/wet.jpg)](compare/wet.jpg)

[A original](before/wet.jpg) · [B original](after/wet.jpg) · [C concepto IA](../play-light/concept/wet.png)

La doble amarilla y la línea resisten el reflejo. El brillo se concentra en el cruce, mientras en C también se fragmenta junto al cordón. Tratar rugosidad y acumulación de agua en fase 3.

### Rambla · 16:00

[![Rambla · 16:00 · Play antes y después y concepto IA](compare/rambla.jpg)](compare/rambla.jpg)

[A original](before/rambla.jpg) · [B original](after/rambla.jpg) · [C concepto IA](../play-light/concept/rambla.png)

Se distingue mejor la curva de torres detrás de las palmeras. La punta de tierra sigue casi fundida con el río y se ven copas aisladas. DE debe confirmar el soporte del terreno antes de atribuirlo a la niebla. El concepto reinterpreta el borde.

## Repetición y límites

Compilar ambas revisiones con `npm run build` en `web`. Servir `public`, abrir `play.html` sin parámetros en perfiles limpios. Chromium WebGPU sobre SwiftShader, Alta, 1280 × 720, HUD visible y GT a 0 km/h. Tomar la primera imagen tras tres callbacks de animación. En el menú cambiar a 18:30 y 22 despejado, luego a 16 nublado y tras la lluvia. Reanudar y esperar cuatro callbacks por cambio. JPEG calidad 95. La simulación sigue corriendo. No asumir coincidencia de peatones o tráfico. Para la Rambla, reanudar por separado el guardado de #533 a las 16 despejado, x 130, y −25,5 m y rumbo 0,547 rad. Comparar la curva, el cantero y la posición del GT.

Como contraste independiente, en la toma de PE de las 12 en Ultra 1080p con modo de prueba, la diferencia de línea da 73,1 escalando los límites por 1,5. Todas las láminas de esta revisión usan Play sin parámetros. Se descartó un inicio que cayó a WebGL 2.

Pasaron las pruebas de solar, eye-light y play-light, incluido el barrido minuto a minuto en cuatro climas. Eso verifica continuidad de parámetros dentro de cada clima. La revisión estática no certifica encendido en pantalla, estabilidad temporal, cambios entre climas, rendimiento en M2 ni la segunda lectura independiente. El corte 3a9edb6 solo publica cinco fotos de PE.
