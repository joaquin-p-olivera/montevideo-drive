# Rivera y Rambla desde el GT · Segunda evaluación de luz

**Conservaría la nueva iluminación de vidrieras y el contraste de la demarcación. Dejaría abierta la fase 1.** La noche ganó mucho en la primera esquina. Más allá del auto azul se pierde la continuidad de Rivera. Es la primera corrección que pediría antes de seguir subiendo el contraste.

[F0-126](https://github.com/joaquin-p-olivera/montevideo-drive/issues/554) · [PE #540](https://github.com/joaquin-p-olivera/montevideo-drive/pull/540) · [Primera evaluación #550](https://github.com/joaquin-p-olivera/montevideo-drive/pull/550) · [Objetivos #533](../play-light/)

**A** es Play de la primera evaluación de #540. **B** es una captura nueva de DA tras los cinco cambios de código. **C** es el concepto original generado con IA, una referencia de luz y materiales. Para juzgar un cambio, comparar A con B. Las diferencias de edificios, peatones y encuadre que introduce la ilustración quedan fuera del veredicto.

## Noche · 22:00

[![Comparación de night desde el GT](compare/night.jpg)](compare/night.jpg)

[Play A](before/night.jpg) · [Play B](after/night.jpg) · [Concepto IA](../play-light/concept/night.png)

La vidriera de TaTa ilumina un sector identificable de baldosa. Aparecen juntas y variación bajo los focos. En el objetivo se puede seguir el recorrido de la vereda hasta la próxima cuadra por pequeñas fuentes sucesivas. En B el peatón se recorta oscuro y la bajada detrás del auto azul se cierra. **PE · P1.** Recuperar aportes locales sobre el segundo tramo y un lateral del peatón. Aceptar cuando se distingan cordón, silueta del refugio y continuidad del carril después del cruce sin blanquear la vidriera.

## Atardecer · 18:30

[![Comparación de sunset desde el GT](compare/sunset.jpg)](compare/sunset.jpg)

[Play A](before/sunset.jpg) · [Play B](after/sunset.jpg) · [Concepto IA](../play-light/concept/sunset.png)

Es el mayor cambio de hora percibida. El borde rosado del cielo y el ladrillo cálido separan el fondo del primer plano frío. En la referencia el sol también cruza la vereda y recorta los balcones. En B la calzada tira al violeta y la mayor parte de la vereda queda pareja. **PE · P2.** Ajustar la luz rasante y moderar el color del relleno. Aceptar cuando una sombra oblicua permita leer el relieve de la planta baja y siga distinguiéndose el gris de las baldosas.

## Mediodía · 12:00

[![Comparación de noon desde el GT](compare/noon.jpg)](compare/noon.jpg)

[Play A](before/noon.jpg) · [Play B](after/noon.jpg) · [Concepto IA](../play-light/concept/noon.png)

La doble amarilla recupera carácter ámbar y se distingue del blanco transversal. La vereda pierde el velo beige. El cielo azul intenso y la vereda casi sin sombras de hojas todavía compiten con la profundidad del cruce. **PE + TA · P2.** Comprobar qué copas proyectan sombra y preservar huecos de luz a escala de baldosa. Desde el GT deben leerse apoyo del tronco, sombra fragmentada y acceso a TaTa sin oscurecer toda la manzana.

## Tras la lluvia · 16:00

[![Comparación de wet desde el GT](compare/wet.jpg)](compare/wet.jpg)

[Play A](before/wet.jpg) · [Play B](after/wet.jpg) · [Concepto IA](../play-light/concept/wet.png)

Hay reflejo en la vereda derecha y más variación junto al GT. La punta de la vereda izquierda junto al contenedor queda muy clara, mientras que la reflexión del cruce acaba en una franja marcada. El concepto reparte el agua en sectores irregulares. **PE + TA · P1.** Revisar la transición entre paños y el brillo de la esquina. Aceptar cuando al avanzar sobre la línea se conserven las juntas, el reflejo cambie con la vista y la demarcación se lea de ambos lados. Al integrar #549 resolver en dampPaving el parámetro play y la activación del acabado seco. Repetir seco → mojado → seco.

## Nublado · 16:00

[![Comparación de cloudy desde el GT](compare/cloudy.jpg)](compare/cloudy.jpg)

[Play A](before/cloudy.jpg) · [Play B](after/cloudy.jpg)

Control adicional sin concepto equivalente. La vereda mantiene su valor y la calle gana separación cromática. Conservar esta luz difusa como control al ajustar la sombra solar. La doble amarilla no debe convertirse en el elemento más luminoso del cruce.

## Rambla República de Chile · 16:00

[![Comparación de rambla desde el GT](compare/rambla.jpg)](compare/rambla.jpg)

[Play A](before/rambla.jpg) · [Play B](after/rambla.jpg) · [Concepto IA](../play-light/concept/rambla.png)

El cielo gana nubes y la baldosa clara conserva juntas. La bruma violácea se come la segunda fila de edificios y deja varias copas oscuras aisladas contra el río. En el concepto todavía se reconoce la curva construida y las sombras de las palmeras atraviesan la avenida. **PE + DE · P1.** Comparar con dispersión reducida solo para diagnóstico. Si las copas siguen separadas, verificar soporte y continuidad del terreno con DE. Aceptar cuando se distingan balcones próximos, curva y punta con contraste decreciente y todas las copas tengan apoyo visual. Conservar el agua gris verdosa.

## Ocho criterios de fase 1

| Criterio | Lectura de DA | Prueba para cerrar |
|---|---|---|
| Indirecta y rebote | Parcial. Mejor lectura de los locales, poco modelado del peatón. | PE debe conservar un lateral iluminado en el paso de la vidriera al poste. |
| Contacto | Parcial. El GT apoya, la base del cordón forma una banda oscura. | PE y TA deben separar cara y cuneta con #549 a 3 m y 45°. |
| Suavidad variable | Pendiente. Falta una proyección larga legible a las 18:30. | PE debe mostrar en una misma sombra borde firme al pie y más suave a distancia. |
| Dispersión | Parcial. La bajada y la costa necesitan controles separados. | PE debe mantener tres planos de contraste decreciente en la costa y una segunda cuadra legible a las 22. |
| Exposición | Mejora local. La ganancia de contraste nocturno proviene sobre todo del piso más oscuro. | PE debe mantener detalle en el local, la vereda mojada y el fondo al doblar. |
| Color | Avance. Ámbar más legible, azul y violeta dominantes en algunos paños. | DA y PE deben comparar cielo, gris de vereda y ladrillo en las tres horas despejadas. |
| Coherencia | Parcial. La luz del local se lee mejor sobre piso que sobre personas. | PE y VD deben verificar luneta, ropa y pavimento al pasar por la misma fuente. |
| Transiciones | Abierto. Seis estados fijos. | PE y GE deben registrar sin cortes un cambio horario y uno de clima en WebGPU. DA revisará saltos de exposición, halos y reflejos. |

## Medición en Rivera

Medianas de luma codificada Y′ en los JPEG originales, escala 0–255, con pesos RGB 0,2126 / 0,7152 / 0,0722. La diferencia entre línea y asfalto se calcula antes del redondeo. El muestreo local explica la lectura de la marca, sin medir iluminación física ni sustituir la inspección visual.

| Estado | Línea A → B | Asfalto vecino A → B | Diferencia A → B | Vereda derecha A → B |
|---|---:|---:|---:|---:|
| Mediodía | 206,1 → 213,9 | 134,1 → 134,9 | 72,0 → 79,0 | 139,6 → 144,4 |
| Atardecer | 210,5 → 217,6 | 69,4 → 80,3 | 141,1 → 137,3 | 64,4 → 69,2 |
| Noche | 166,8 → 169,6 | 69,6 → 52,1 | 97,1 → 117,5 | 86,3 → 69,3 |
| Nublado | 204,4 → 209,2 | 85,0 → 88,6 | 119,4 → 120,6 | 93,5 → 93,4 |
| Tras la lluvia | 204,3 → 212,2 | 63,3 → 69,4 | 141,0 → 142,8 | 94,2 → 116,5 |

Origen en la esquina superior izquierda, píxeles inclusivos. Línea x 350–419, y 382–383. Asfalto x 350–419, y 386–392. Vereda x 863–955, y 454–509. La Rambla usa otra composición y queda fuera de estas muestras.

## Reproducción y alcance

- A reutiliza los originales de #550 en 3a9edb6. Verifiqué que web/src y web/public coinciden con 64fe5e3, padre de la serie. Así se mantiene el mismo conjunto de vehículos. El Play anterior de #533 se puede consultar en sus pares originales.
- B evalúa el efecto conjunto de 678c507 (cielo), 279d2d5 (luminarias), 9b2a259 (grano y pintura), 3253167 (horizonte y locales) y 45ae81b (reflejos mojados). El siguiente commit ee72c47 publica evidencia. No se aisló cada cambio en cinco builds.
- Compilar con npm run build en web. Abrir play.html sin parámetros, perfil nuevo, GT detenido en cámara de seguimiento, calidad Alta, exposición automática, HUD visible. Chromium WebGPU sobre SwiftShader, 1280 × 720, JPEG 95. Capturar tras tres callbacks de animación al iniciar. Cambiar desde el menú a 18:30 y 22:00 despejado, luego 16:00 nublado y tras la lluvia. Esperar cuatro callbacks al reanudar cada vez. El tránsito sigue activo.
- Costa en partida separada, GT a 0 km/h, x 130 m, y −25,5 m, rumbo 0,547 rad, despejado. Misma cámara. Los paneles redimensionan la referencia IA para comparar. Los originales de Play se conservan en [A](before/) y [B](after/).
- Compilación y pruebas de bounce, buceo-visual, play-light, solar y eye-light correctas. Las capturas estáticas en software no certifican fluidez ni costo en M2. Joaquín decide el cierre y el merge.
