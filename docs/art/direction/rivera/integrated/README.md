# Rivera y Solano López · Qué queda después del giro

[F0-93 · #461](https://github.com/joaquin-p-olivera/montevideo-drive/issues/461) · [Auditoría de referencia](../audit/) · Capturas reales de `9c27997`

**Todavía no aprobaría la cuadra como patrón para replicar.** El toldo de El Ceibo funciona como referencia al doblar. Cuando sale de cuadro, los locales vecinos dependen demasiado del cartel para que el jugador entienda qué hay detrás del vidrio. La próxima prueba debería resolver un acceso y su encuentro con la vereda en esa misma pasada.

## Dónde mirar

**1 · GT 108, antes de cruzar.** Seguí la planta baja bajo los balcones de la izquierda. Hay un corte vertical junto a la persona de rosa, pero cuesta distinguir la entrada de los paneles contiguos. En la esquina opuesta, a la derecha del semáforo, se ve el toldo de El Ceibo.

![GT en Rivera, con el podio a la izquierda y el café en la esquina opuesta](gt108.jpg)

**2 · GT 240, ya sobre Solano.** El café queda cortado por el borde izquierdo y una rama. A la derecha, el comercio de la esquina deja ver estantes. En los paños grises bajo la franja roja casi solo se leen los montantes y la reja.

![Salida del cruce con el borde del toldo a la izquierda y la galería comercial a la derecha](gt240.jpg)

**Corrección de M-375-DA.** Atribuí al 879 el frente derecho al terminar el giro. Compará [sin local][off] y [con local][on] en 108 y seguí el toldo rayado en [170][turn]. El local pasa de la derecha del cuadro a la izquierda. Alargar la toma sirve para evaluar los vecinos. Para revisar el umbral hay que cambiar de punto de vista.

[off]: ../../../../buceo/rivera-trial/showcase/solano879/before/gt108.jpg
[on]: ../../../../buceo/rivera-trial/showcase/solano879/after/gt108.jpg
[turn]: ../../../../buceo/rivera-trial/showcase/solano879/after/gt170.jpg

**3 · GT 305, las dos veredas en el mismo cuadro.** Esta es la toma que usaría para el próximo A/B. Bajo la marquesina amarilla y bajo el toldo negro se repiten dos hileras de envases, con una distribución y una paleta muy parecidas. El rótulo diferencia los negocios más que la mercadería.

![Las dos exhibiciones enfrentadas vistas desde el GT](gt305.jpg)

**4 · GT 368, transición residencial.** Las rejas y el zócalo de piedra de la derecha cambian la escala de la calle. A la izquierda se repite el vidrio azul opaco y el tronco cercano parece salir directamente de una superficie lisa.

![Cambio de uso, vidrios azules a la izquierda y frente residencial a la derecha](gt368.jpg)

**5 · GT 460, siguiente cruce.** Tapá los rótulos de la óptica y el café. Los paños celestes apenas dan pistas sobre el uso o el acceso. Mirá también el pie del árbol a la derecha y la luneta del GT al entrar en sombra.

![Frentes del siguiente cruce y árbol sobre la vereda de la derecha](gt460.jpg)

**6 · A altura peatonal, desde la esquina.** La ochava tapa el café. Los tiradores indican la entrada, pero el paño es tan opaco que apenas se adivina el interior. Usaría esta toma como control cercano de A01. PE y TA deberían conservar los tiradores y separar fondo y reflejo al desplazarse un metro a cada lado. Para ver el café de frente, consultar la [vista previa de #375](../../../../buceo/rivera-trial/showcase/solano879/after/front.jpg).

![Vista oblicua desde la esquina, con tiradores claros sobre el vidrio azul](side.jpg)

## Tres prioridades para la próxima pasada

| Orden y evidencia | Cambio propuesto | Cómo decidir |
|---|---|---|
| P0 · A01 · Podio en 108 y óptica en 460 | **PE con TA**. Ensayar un solo vano por frente con jamba en sombra, reflejo de calle y un segundo plano interior. Dejar fijos cielo y exposición. | Dos personas por separado marcan la misma entrada a 15 m con rótulos ocultos. A 3 m y en desplazamiento lateral, marco y fondo se separan y los objetos permanecen apoyados. |
| P0 · A04 · Poste verde en 108, árboles en 368 y 460 | **TA con PE**. Verificar la base a 3 m. Interrumpir juntas según la huella del poste y resolver el alcorque donde corresponda. Conservar la pendiente y el cordón. | El canto se puede seguir durante el giro. A 3 m se ve el límite de cada apoyo, sin juntas atravesándolo ni luz por debajo. Las vistas del GT justifican inspección, no demuestran flotación. |
| P1 · Identidad comercial en 305 | **TA con PE**. Probar dos [interiores del kit](../../../technical/rivera/interiors/) compatibles con el uso de cada local. Contrastar una masa alta lateral y mostrador bajo con estantes agrupados y espacio vacío. Mantener la arquitectura. | En 305 sin rótulos, dos observadores distinguen ambos frentes por silueta y ubican de qué lado está cada uno tras la pasada. A 3 m ningún producto atraviesa el vidrio. |

## Qué preservar al bajar detalle

- **A02 y A06.** En 108 se leen las bandas de balcón y el verde activo. Conservar ambas antes que herrajes o desgaste de pintura. Faltan el retorno a la misma persiana y la verificación de viseras a 3 m.
- **A03 y A05.** En 240 se leen la horqueta izquierda y el parche rectangular del asfalto. Mantener huecos grandes, borde del parche y demarcación. Comprobar continuidad de sombra y pintura en video antes de simplificar hojas o árido.
- **A07.** En 108, 305 y 460 la luneta conserva un centro casi negro. PE puede probar las sondas existentes con el mismo GT. Aceptar si el cambio copa/cielo se sigue en tres giros sin tapar el freno. Las fotos no prueban que el reflejo esté fijo.
- **A08.** En 460 se separan el vehículo claro, el cruce y la arboleda posterior. Mantener la exposición para el próximo A/B. No hay evidencia suficiente para retocar la niebla.

## Reproducción

Compilar con `npm run build` en `web`. Usar la configuración de [solano_capture.py](../../../../../web/tools/babylon/solano_capture.py) con variante `coffee`. Chromium 156, WebGPU SwiftShader, Ultra, 1920 × 1080, 16 h despejado, temporal activo, exposición fija, 100 autos y 200 peatones. Ocultar interfaz y redimensionar antes de la primera llamada.

En una misma sesión llamar a `study.passage(tick, null)` para 108, 240, 305, 368 y 460 en ese orden, guardando el lienzo completo tras cada espera. Para la última vista usar `study.passage(0, [-80, 201, -75, 191, 1.65])`. Es una cámara de inspección a altura de ojos. Si hay solicitudes pendientes, repetir la pose tras 800 ms, hasta cuatro veces. Las seis tomas terminaron con cero errores y cero solicitudes pendientes.

Muestras espaciadas de la ruta a 60 ticks/s. No permiten medir parpadeo, saltos entre niveles de detalle ni rendimiento en M2. El [video anterior](../../../../buceo/rivera-trial/showcase/solano879/drive/after.mp4) termina en 222. Para atribuir mejoras hace falta repetir control y candidato con el mismo historial temporal y filmar el tramo continuo.
