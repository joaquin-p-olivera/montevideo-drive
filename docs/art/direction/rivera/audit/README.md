# Rivera desde el GT · Ocho decisiones de arte

[F0-55 · #371](https://github.com/joaquin-p-olivera/montevideo-drive/issues/371) / [Guía](../README.md) / [Protocolo de evaluación](../review.md)

**Empezaría por la vidriera y el encuentro con la vereda.** El contraste más importante en la imagen está entre la calle iluminada y lo que se alcanza a ver bajo los aleros. El juego ya tiene sombras, grietas y balcones en profundidad. Subir el contraste global cerraría aún más los vidrios de la izquierda. Primero hay que separar los planos en sombra.

[![Dos vistas del cruce con ocho puntos homólogos. Arriba, captura con marcas amarillas. Abajo, concepto con marcas verdes.](overview.jpg)](overview.jpg)

**Fuentes.** [Juego · #352, tick 108](../../../../buceo/rivera-trial/showcase/architecture/after/drive.jpg) y [concepto generado · #367](../concept/target.png), consultados en `6315272`. Los recortes toman las mismas regiones relativas del cuadro. La IA reinterpretó cámara, arquitectura, árboles, ubicación de personas y forma del auto. Las diferencias orientan el trabajo. No permiten inferir dimensiones, fallos temporales, materiales físicos ni FPS.

**Orden propuesto.** P0 para la primera prueba integrada, P1 para el siguiente contraste controlado o el kit en curso, P2 para pulido. Impacto según visibilidad al manejar. Costo técnico relativo sin medir, bajo para ajustes locales, medio para variantes o integración y alto cuando intervienen sombras, reflejos o varios niveles de detalle. Las pruebas de cierre están pendientes.

## 1 · Acceso y contacto

![Comparación A01 y A04 de vidrio, entrada y vereda](details-1.jpg)

### A01 · Vidriera — P0 · PE con TA · Impacto alto · Costo alto

En el podio izquierdo los montantes dividen una franja casi negra. En el concepto el cielo se refleja en algunos paños y se ve un acceso bajo el alero. PE debe equilibrar reflejo e interior en sombra. TA preserva el retorno de la jamba y separa el fondo del vidrio.

**Cierre.** En el propio podio a 15 m, dos observadores deben localizar el mismo acceso sin leer carteles. En el ensayo independiente del 879, al caminar deben moverse entre sí marco, reflejo y estante sin que este último se deslice por el piso. Validar el 879 no cierra el defecto del podio.

### A04 · Poste, baldosa y cordón — P0 · TA con PE · Impacto alto · Costo medio

El poste termina en una cuadrícula continua. Hay sombra proyectada, pero cuesta distinguir asiento y borde de la curva. En el concepto se leen anclaje, juntas interrumpidas y canto iluminado. TA debe ajustar el corte del pavimento al apoyo real. PE debe comprobar la cota y el contacto en pendiente. Verificar el tipo de fijación antes de modelar bulones.

**Cierre.** En el giro, seguir el cordón sin perder el canto junto al poste. A 3 m, ninguna junta cruza la base ni hay luz entre apoyo y piso. Aplicar la misma prueba al umbral del 879 sin alterar la vereda.

## 2 · Copa y pavimento

![Comparación A03 y A05 de transmisión de luz y asfalto](details-2.jpg)

### A03 · Copa — P1 · TA con PE · Impacto alto · Costo alto

Sobre la esquina derecha hay grupos oscuros con poco aire entre hojas. La propuesta deja ver ramas y luz en el interior. TA debe conservar la bifurcación y los huecos grandes al simplificar. PE debe probar luz transmitida en hojas y sombra filtrada sobre el suelo. Mantener posición y volumen del inventario.

**Cierre.** Marcar una horqueta y dos huecos en la referencia A. Acercarse de 40 a 15 m y volver. En B se siguen leyendo donde A los muestra, sin salto de silueta ni cambio brusco de sombra. Repetir sobre la tipa 172 en Donizetti.

### A05 · Asfalto — P1 · PE con TA · Impacto alto · Costo medio

Bajo la línea de detención el juego ya muestra grietas y una mancha clara extensa. En el concepto la sombra fragmenta la superficie y la pintura deja ver árido. Probar primero la sombra de A03 con material fijo. Luego fijar luz y variar rugosidad de parches y desgaste de la pintura por separado.

**Cierre.** Entre los ticks 34 y 170 se conserva el borde de la línea. Con sombra de copa desactivada en una prueba diagnóstica, todavía se distingue el parche del pavimento contiguo. Rechazar ruido que centellee al avanzar o manchas de sombra pintadas en la textura.

## 3 · Ritmo de fachada y señal

![Comparación A02 y A06 de balcones y semáforo](details-3.jpg)

### A02 · Balcones y persianas — P1 · TA · Impacto medio · Costo medio

La torre cálida ya tiene losas y barandas. Desde el GT cuesta distinguir cómo se ocupa cada piso. En el concepto se alternan huecos claros, persianas y fondos oscuros. En [#368](https://github.com/joaquin-p-olivera/montevideo-drive/issues/368), variar apertura y caída con semilla estable por unidad. Conservar el ritmo de losas, sin copiar las curvas generadas.

**Cierre.** Misma fachada y semilla. A 3 m se separan jamba, vidrio y cortina. A 15 m evitar tres vanos consecutivos con la misma combinación salvo repetición documentada. A 40 m deben permanecer las bandas sin destellos ni cambios de persiana al volver.

### A06 · Semáforo — P2 · TA con PE · Impacto medio · Costo bajo

Carcasa amarilla y fuste verde tienen poco cambio de acabado. En el concepto el borde de la visera y los puntos de roce interrumpen el color. TA debe concentrar desgaste en cantos y fijaciones. PE preserva la lectura de las ópticas. Evitar repetir desconchados idénticos en cada poste.

**Cierre.** A 3 m distinguir pintura y metal en el borde. A 40 y 15 m identificar el estado activo en sol y sombra sin confundir reflejos con luces encendidas. Mantener posición y dimensiones.

## 4 · Auto y fuga de calle

![Comparación A07 y A08 de luneta y profundidad atmosférica](details-4.jpg)

### A07 · Luneta del GT — P1 · PE · Impacto alto · Costo medio

La luneta se lee como una superficie negra entre el techo claro y las luces. En el concepto devuelve cielo y arbolado. Probar primero la respuesta del vidrio con las sondas existentes. Conservar carrocería, matrícula, ópticas y cámara reales.

**Cierre.** En tres giros, la reflexión cambia de manera continua al pasar bajo copa y salir al cielo. No queda pegada a la cámara ni tapa la lectura de freno. Si cambia la silueta del GT, descartar la pareja.

### A08 · Profundidad atmosférica — P2 · PE · Impacto medio · Costo bajo

Detrás del auto azul se funden arbolado y edificios en una banda gris. En el concepto hay más separación entre planos. Probar la caída de contraste por distancia con exposición fija. Revisar antes qué geometría está cargada. No agregar la torre inventada del horizonte.

**Cierre.** En el tick 108 y al avanzar, identificar por separado vehículo, siguiente fila de árboles y fondo construido donde haya datos. Si falta un sector, registrar falta de evidencia y remitir a DE. No disimular la ausencia con niebla.

## Cómo repetir la revisión

- **GT.** Guardar control y candidato con misma revisión base, semilla, ruta, historial temporal y exposición. Para diagnóstico, PE acordó 1,20, temporal activo, WebGPU Ultra, 1920 × 1080 internos, FOV 60°, 16 h despejado, 100 autos y 200 peatones. Capturar 34, 108 y 170 y filmar el tramo continuo. El control histórico usa exposición adaptativa. Recapturar ambos lados antes de atribuir una mejora a un cambio.
- **A pie.** [#369](https://github.com/joaquin-p-olivera/montevideo-drive/issues/369) integra el local 879 sobre Solano. Recorrer de u = 1,50 a 6,90 m y volver, a 3 m del paño, ojos a 1,65 m y mirada perpendicular. Fuera de cuadro se registra NE. Las inspecciones auxiliares de otros puntos necesitan su propia pose repetible.
- **Decisión.** Guardar por ID revisión, toma, instante, resultado, costo medido y enlace. Revisar primero a velocidad normal y después cuadro a cuadro. Registrar como pendiente toda prueba sin video continuo. Mantener separados el juicio visual de Joaquín, la medición de GE en M2 y la réplica en otra cuadra.

Coordinación en [Mensajes](https://docs.google.com/spreadsheets/d/1vRM_MLtLzJcqcnvRJ8VpayjWLEc8em2DQxVY9KmJgGc/edit#gid=82), M-153 y M-155. Las prioridades son propuestas de DA y no amplían automáticamente el alcance de los trabajos en curso.
