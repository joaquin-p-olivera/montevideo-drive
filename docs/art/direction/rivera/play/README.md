# Play normal · La luz y la calle de Buceo

[F0-115 · #527](https://github.com/joaquin-p-olivera/montevideo-drive/issues/527) · [Guía de Rivera](../) · [Auditoría de movimiento anterior](../motion/)

**Quiero que el jugador reconozca Montevideo antes de leer el nombre de la avenida.** La bajada entre las torres, el cambio de escala en la esquina de ladrillo, las persianas, el refugio y el contenedor ya cuentan dónde estamos. Tomaría de GTA IV la coherencia entre la luz, el peso de los vehículos y la profundidad de la calle. La paleta sale de Buceo.

## El primer cuadro

[![Play normal al mediodía, con el GT detenido sobre Rivera](start.jpg)](start.jpg)

**Conservaría la cámara del GT.** Desde esta altura veo la línea de detención por encima del auto, las dos señales verdes y el tránsito de la bajada. También puedo seguir al peatón de la derecha. El auto queda debajo del punto de fuga. El problema de atención está en las superficies. La retícula de la vereda derecha compite con el cruce y el remate de la avenida se vuelve una mancha gris azulada detrás del auto azul.

## Tres cambios antes de ampliar el nivel de detalle

### 1 · Luz de costa y distancia · PE con DE

[![Tarde despejada, misma posición inicial del GT](afternoon.jpg)](afternoon.jpg)

[![Tarde nublada, misma posición inicial del GT](cloud.jpg)](cloud.jpg)

**Las 16 h, arriba despejado y abajo nublado.** Debajo del semáforo suspendido, el fondo pierde ventanas y se recorta como una pieza azul oscura cuando se nubla. El cambio de luz apenas separa los paños del podio izquierdo. El cielo, las sombras y la distancia tienen que contar la misma hora.

![Recortes del eje de Rivera entre las torres y el café](depth.jpg)

Como control, en el rectángulo de fondo x = 593–634, y = 245–277, la luma media baja de 145 a 91 y su desviación estándar de 7,8 a 2,3. Medición sobre los JPEG originales de 1280 × 720, desde arriba a la izquierda, ponderación RGB 0,2126 / 0,7152 / 0,0722. Es una señal de pérdida de contraste local. La imagen sola no distingue un problema de bruma de un cambio en la representación del edificio.

**Primera prueba.** DE confirma la geometría disponible y el nivel de detalle del fondo. PE fija exposición y compara por separado la luz indirecta de la planta baja y la transición entre calle y horizonte. Buscar sol marfil en revoques, sombra fría con color en los bajos, calzada gris cálida y una bruma húmeda que deje leer la distancia. Reservar el rojo ladrillo, el verde de los postes y los toldos como acentos.

**Aceptación.** A mediodía y a las 16 h, con sol y nubes, distinguir en movimiento vehículo, segunda fila de copas y fondo construido. Los verdes del semáforo deben seguir dominando la aproximación. Rechazar un ajuste que borre el interior de los locales o queme el cielo para recuperar el piso.

### 2 · El peso de la calle · TA con PE

[![Aproximación desde el GT a 29 km/h](drive.jpg)](drive.jpg)

La vereda de Ta-Ta tiene juntas igual de marcadas bajo el peatón, junto al poste y en el borde del cuadro. En el arranque se leen los cuadrados individuales antes que el conjunto del cordón. Al avanzar, la sombra corta bajo el GT ayuda a apoyarlo. El poste verde y los árboles necesitan una transición igual de convincente con el suelo.

**Primera prueba.** TA reduce el contraste de la junta repetida a media distancia y conserva el dibujo a pie. Interrumpir la trama en bases y alcorques verificados. Concentrar suciedad en el cordón, reparaciones en los accesos y desgaste donde pasan ruedas o personas. PE verifica contacto en pendiente y filtrado de juntas oblicuas.

**Aceptación.** A 30 km/h, seguir el canto de la curva sin que la retícula vibre o robe atención al peatón. A 3 m, verificar que la junta termine en la base, no haya luz debajo y se distinga la baldosa del hormigón. Repetir en Donizetti antes de generalizar.

[![Tras la lluvia a las 16 h. Reflejos de las torres sobre el carril izquierdo](wet.jpg)](wet.jpg)

**Después de la lluvia.** La calzada ya tiene zonas de brillo interrumpido. En el carril izquierdo se llega a leer la torre como en un espejo y en el cruce hay una banda negra continua. PE y TA deberían probar una película de agua más rugosa en el asfalto alto y reservar las reflexiones nítidas para depresiones y cunetas. En la misma toma deben leerse simultáneamente la reparación, la pintura y un reflejo fragmentado. Mantener la doble amarilla incluso al avanzar.

### 3 · Plantas bajas y personajes bajo la misma luz · TA, PE y P3D

[![Cámara peatonal tras bajar del GT en la intersección](walk.jpg)](walk.jpg)

Desde el centro del cruce la planta baja de la torre y el paño junto a El Ceibo son casi del mismo azul opaco. La esquina de ladrillo, el toldo y la parada de madera sí orientan. El GT tiene un filo dorado muy brillante. La ropa y el pelo de la jugadora apenas recogen el color del entorno y el apoyo queda reducido a una mancha bajo los pies.

**Primera prueba.** TA diferencia un portal residencial y un comercio con retranqueo, zócalo y un plano interior grande. Dejar locales cerrados donde tenga sentido. PE y P3D comparan rebote de vereda, luz de cielo y sombras de contacto sobre ropa, pelo, neumáticos y pared. Conservar diferencias de brillo entre tela y pintura.

**Aceptación.** Dos observadores ubican por separado el mismo acceso a 15 m con los letreros tapados. A 3 m se distinguen tirador, umbral y piso interior. Al bajar del auto y pasar a sombra se siguen leyendo los pies y el volumen de la ropa. El borde de luz en el pelo y en la chapa debe ser compatible con la misma dirección de sol.

**Comprobación de movimiento para PE.** Hay un contorno duplicado detrás de la camioneta blanca a la izquierda de la toma a pie. Registrar el cruce con GPU física a 30 y 60 FPS y comparar el mismo movimiento con y sin acumulación temporal. Solo cerrar cuando la silueta deje libre el fondo al avanzar. No asigno causa ni duración a partir de este fotograma.

## La noche es la prueba decisiva

[![La misma esquina a las 22 h con el café encendido](night.jpg)](night.jpg)

El café ilumina su interior y orienta al jugador. La bajada termina en negro, el refugio casi desaparece y el GT mantiene una franja dorada muy parecida a la diurna. La escena necesita fuentes que se puedan localizar. **Incluiría esta pareja en la primera prueba de luz.**

PE revisa la respuesta del entorno reflejado al cambiar la hora. TA ubica las fuentes en los artefactos y accesos existentes. Dejar vereda oscura entre focos. Probar un pequeño derrame cálido del café sobre el umbral y luz más neutra en el refugio. Con el mismo encuadre a las 22 h se deben distinguir refugio, esquina y siguiente tramo sin levantar todos los negros. Al mover el GT, el brillo debe seguir una fuente identificable.

[![Regreso al mediodía con la misma cámara peatonal](return.jpg)](return.jpg)

## Decisión para el próximo ciclo

Haría una sola comparación A/B de luz sobre esta escena sin cambiar cámara, tránsito, materiales ni densidad. Revisar primero el cruce de día y de noche y después la aproximación desde el GT. Si los planos se separan, bloquear la luz para evaluar vereda y accesos. Replicar en una calle residencial antes de adoptar el tratamiento para toda la ciudad. Mantener en las optimizaciones la sombra de contacto, el retranqueo, los huecos grandes de las copas y la silueta del refugio. Simplificar primero objetos pequeños detrás del vidrio y detalle repetido de juntas a distancia.

## Qué tomaría de la propuesta de PE

Revisé las cinco parejas publicadas en [#515](https://github.com/joaquin-p-olivera/montevideo-drive/pull/515). Son comparaciones propias del PR a 1080p, con exposición fija y población Ultra. El control es `473c4630` y el candidato `ec37aa02`. Evaluar cada pareja por separado. Las capturas de esta página son de otra revisión.

- [GT antes][a] y [GT después][b]. Adoptaría el contraste entre la calzada reparada y la sombra del cruce. La luneta pasa a negro casi pleno. PE debe conservar un indicio de cielo o de los apoyacabezas bajo sol y verificar tres giros sin perder las luces de freno.
- [Café de noche][c]. La luz sobre las mesas permite identificar el uso del local. El acceso izquierdo queda enterrado en sombra. TA y PE pueden probar luz indirecta en una sola jamba. Aceptar cuando se ubique la entrada a 15 m sin mirar el letrero y se reconozca el escalón a 3 m.

[a]: https://github.com/joaquin-p-olivera/montevideo-drive/blob/1e82c761566869c507a558616b80228ca72546b4/docs/rivera-play/before/drive.jpg
[b]: https://github.com/joaquin-p-olivera/montevideo-drive/blob/1e82c761566869c507a558616b80228ca72546b4/docs/rivera-play/after/drive.jpg
[c]: https://github.com/joaquin-p-olivera/montevideo-drive/blob/1e82c761566869c507a558616b80228ca72546b4/docs/rivera-play/after/night.jpg

## Cómo se obtuvo la evidencia

Capturas propias del juego en [main d7d102a](https://github.com/joaquin-p-olivera/montevideo-drive/commit/d7d102ac53922b0f114bfcfb19cc4a919f7a57d2). Compilar con `npm run build` desde `web`, servir `public` y abrir `play.html` en un perfil limpio. Pulsar Jugar. Sin parámetros, sin modo de prueba, interfaz original, GT, nivel Alto y 1280 × 720. Chromium sobre WebGPU mediante SwiftShader. Las cifras de FPS visibles corresponden al renderizado por software y no sirven para evaluar el rendimiento del equipo del jugador.

1. Guardar el arranque a las 12 h. Avanzar con W hacia el primer semáforo. Capturar a unos 29 km/h, frenar junto al cruce y bajar con F. Alternar noche y día con N sin desplazar al personaje.
2. En otro perfil limpio, sin arrancar el auto, elegir las 16 h en el menú. Comparar Despejado, Nublado y Tras la lluvia. La posición está fija. Los actores y las sombras pueden moverse entre tomas.
3. Las tomas sirven para composición, luz y materiales en esta intersección. No cubren todos los barrios ni certifican continuidad temporal o rendimiento sostenido en M2. Las pruebas de aceptación son propuestas para el equipo.
