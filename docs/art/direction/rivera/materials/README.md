# Materiales y ciudad · Fase visual 2

[Guía de doce materiales](materials.md) · [Pruebas de aceptación](#prueba-de-aceptación) · [Tablero de DA](https://docs.google.com/spreadsheets/d/1vRM_MLtLzJcqcnvRJ8VpayjWLEc8em2DQxVY9KmJgGc/edit#gid=291226) · [F0-121 · #542](https://github.com/joaquin-p-olivera/montevideo-drive/issues/542)

**Primer encargo propuesto para TA después de #536.** Una cuadra de Rivera, del asfalto al zócalo de TaTa. Hacer legibles la reparación del pavimento, la pintura, la cuneta y el cambio de baldosa. Repetir el conjunto en otra cuadra antes de extenderlo. Dejar frentes, torres y costa para entregas independientes.

Se puede avanzar en escala, UV, perfiles y máscaras mientras PE trabaja en fase 1. Congelar la iluminación para comparar cada cambio. El valor final del color y el brillo se decide junto con PE después de [las pruebas de luz](../light-review/README.md). Los apoyos de árboles, postes y refugio pertenecen a [#536](https://github.com/joaquin-p-olivera/montevideo-drive/pull/536).

## Auditoría desde el jugador

Izquierda con HUD · **Play normal**. Derecha · **concepto IA**. Los números indican orden de revisión. Las ubicaciones de prueba son las del juego y los criterios son propuestas pendientes de validación.

### 01 · Calzada de Rivera · P0 · TA con PE

[![Calzada de Rivera · Play a la izquierda y concepto IA a la derecha](pairs/rivera.jpg)](pairs/rivera.jpg)

[Ampliar](pairs/rivera.jpg) · [Play original](../light-review/after/noon.jpg) · [Concepto IA](concept/rivera.png)

**Evidencia** · La doble amarilla y las fisuras ya existen. Entre el GT y la esquina, el paño claro disimula el límite de reparación y acerca pintura y asfalto. En #538 la diferencia local de la línea al mediodía cayó de 78,7 a 43,1. Esa medida incluye la luz.

**Intervención** · Ensayar dos mezclas con árido a escala, borde sellado y desgaste puntual de pintura. PE mantiene fija la exposición.

**Aceptación** · Desde el GT se sigue la doble amarilla hasta la línea y se reconoce la intervención sin confundirla con un obstáculo. La meta provisional de contraste de #538 se evalúa por separado con PE.

### 02 · Vereda de TaTa · P0 · TA + DE

[![Vereda de TaTa · Play a la izquierda y concepto IA a la derecha](pairs/tata.jpg)](pairs/tata.jpg)

[Ampliar](pairs/tata.jpg) · [Play original](play/tata.jpg) · [Concepto IA](concept/tata.png)

**Evidencia** · La cuadrícula uniforme llega al rebaje. El canto a la derecha se vuelve una banda oscura. La columna gris delante de la peatona parece cortada.

**Intervención** · Separar piezas, junta y cuneta. Variar por lote. Verificar la columna de perfil tras #536 con DE antes de moverla.

**Aceptación** · Desde 3 m a 45° se distingue la unión con el piso sin hueco. El cordón se desvanece en el rebaje sin escalón y mantiene libre el paso.

### 03 · Frente comercial · P0 · TA

[![Frente comercial · Play a la izquierda y concepto IA a la derecha](pairs/cafe.jpg)](pairs/cafe.jpg)

[Ampliar](pairs/cafe.jpg) · [Play original](play/cafe.jpg) · [Concepto IA](concept/cafe.png)

**Evidencia** · En El Ceibo se leen toldo y mesas. A la izquierda del mostrador, la hoja gris de la puerta queda casi plana. Las dos filas laterales repiten la secuencia de envases.

**Intervención** · Conservar el kit. Reforzar jamba, tirador y desgaste del umbral. Variar grupos y vacíos en los estantes usando el atlas existente. Las lámparas del concepto no son un pedido de iluminación.

**Aceptación** · A 15 m dos personas ubican la puerta sin leer el cartel. A 3 m y 45° se distinguen hoja, vidrio y fondo. No se repite la misma serie en estantes contiguos.

### 04 · Diamantis · P1 · TA

[![Diamantis · Play a la izquierda y concepto IA a la derecha](pairs/diamantis.jpg)](pairs/diamantis.jpg)

[Ampliar](pairs/diamantis.jpg) · [Play original](play/diamantis.jpg) · [Concepto IA](concept/diamantis.png)

**Evidencia** · Detrás del árbol, al otro lado del cruce, se reconocen las bandas de losas. El vidrio azul continuo hace que varias plantas parezcan iguales. La farmacia cercana es otro edificio.

**Intervención** · Preservar los perfiles y retornos. Agrupar persianas y cortinas por vivienda detrás de la baranda. Evitar copiar la altura o separación que inventó la IA.

**Aceptación** · A 40 m se distinguen basamento y torres. A 15 m se leen dos estados de ocupación distintos en la misma planta sin vibración de barandas.

### 05 · Rambla del Buceo · P1 · TA con DE

[![Rambla del Buceo · Play a la izquierda y concepto IA a la derecha](pairs/rambla.jpg)](pairs/rambla.jpg)

[Ampliar](pairs/rambla.jpg) · [Play original](../play-light/play/rambla.jpg) · [Concepto IA](concept/rambla.png)

**Evidencia** · El damero y las franjas rojas identifican el paseo. A su derecha, la franja verde tiene casi el mismo espesor y valor hasta el borde liso de arena.

**Intervención** · Mantener la traza. Romper el borde visual con claros de arena y matas agrupadas. DE verifica la costa y PE revisa la bruma aparte.

**Aceptación** · Desde el GT se distinguen baldosa, pasto y arena al avanzar. A 40 m persisten las franjas y los claros grandes sin un patrón de matas repetido.

## Validación en Play normal

**Qué se comparó.** Las cinco izquierdas son imágenes del juego con HUD. Las cinco derechas son conceptos originales generados con IA a partir de su pareja. Se conservan por separado. La IA modifica personas, rótulos, oclusiones y proporciones. No usarla para medir, obtener texturas ni decidir la posición de un apoyo. Solo las imágenes de Play sirven como evidencia de defectos.

**Repetición.** Compilar con `npm run build` en `web`, servir `public` y abrir `play.html` sin parámetros. Chromium, WebGPU sobre SwiftShader, Alta, 1280 × 720, despejado. Cámara propia del modo, sin vuelo. Al reanudar, dejar pasar tres callbacks de animación. Confirmar ubicación visual por dos hitos antes de aceptar una captura, porque Play puede descartar un punto ocupado. La simulación continúa y puede cambiar el tránsito.

| Vista | Revisión | Hora y posición inicial en metros locales, rumbo en radianes |
|---|---|---|
| Rivera | f71d8bb · [#538](../light-review/README.md) | 12:00 · partida nueva, GT quieto |
| TaTa | 0b38b24 | 12:00 · a pie (x −108,5 · y 191), −1,02 |
| El Ceibo | 0b38b24 | 12:00 · a pie (x −81 · y 190), 0,21 |
| Diamantis | 0b38b24 | 12:00 · GT quieto (x −129 · y 182,2), 0,94 |
| Rambla | f71d8bb · [#533](../play-light/README.md) | 16:00 · GT quieto (x 130 · y −25,5), 0,547 |

Para las dos partidas a pie se usó el guardado local v1 en perfiles descartables, modo `walk`, posición `walker` de la tabla y GT estacionado en la posición de la Rambla. Para Diamantis se reanudó el GT en el punto indicado. Las dos referencias previas del GT se enlazan en su revisión original. Entre las dos bases se integró #537 de conducción humana. Todas las vistas preceden a #536. **Repetir el control en la base de implementación** antes de juzgar apoyos o comparar una mejora de TA. No atribuir a TA las diferencias de luz de dos ramas.

### Prueba de aceptación

1. **A pie a 3 m.** Vista frontal y a 45°. Comprobar cantos, escala del grano, unión de zócalo con baldosa y base de poste. Rechazar hueco visible, textura estirada o dos superficies que alternen al mover la cámara. Verificar si el hueco es físico antes de pedir oclusión a PE.
2. **A 15 m.** Dos observadores señalan por separado la misma puerta con el rótulo tapado y distinguen la reparación vial de la pintura. Guardar el fotograma con sus respuestas. En fachadas conservar la lectura del vano por retranqueo y espesor.
3. **Desde el GT a 40 m y al pasar.** Grabar tres pasadas del mismo tramo con HUD. Retener perfil, separación de masas, franjas y señalización. Rechazar repetición visible de una mancha singular en módulos vecinos, destellos, juntas que vibran o vegetación que aparece en bloque. Comparar por esquina y posición. Usar las fachadas de los pasos 305 y 460 de [#474](https://github.com/joaquin-p-olivera/montevideo-drive/pull/474) como segunda muestra por posición.
4. **Transferencia y costo.** Repetir el kit vial en Donizetti entre Rivera y Verdi. Informar tamaño descargado, memoria de texturas, materiales, llamadas de dibujo y p95 de cuadro antes y después en el mismo equipo. Primero reducir poros, huellas y capas distantes. Proteger cordón, demarcación, retranqueos y siluetas. GE y PE revisan el costo. SwiftShader no certifica rendimiento en M2.
5. **Cierre.** Repetir a las 12 y 18:30 y al mediodía nublado con la luz de fase 1 estabilizada. Conservar el mismo material entre horas. Si el problema cambia con la exposición, pedir una prueba aislada a PE. DA adjunta veredicto por vista y Joaquín decide. Estas son pruebas pendientes para la implementación.
