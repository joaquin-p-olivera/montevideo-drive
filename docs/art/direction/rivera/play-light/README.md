# Cuatro luces en Rivera y una vista de la Rambla desde el GT

[Ver las cuatro luces de Rivera](overview.jpg) · [F0-117 · #532](https://github.com/joaquin-p-olivera/montevideo-drive/issues/532) · [Diagnóstico de Play · #529](https://github.com/joaquin-p-olivera/montevideo-drive/pull/529)

**Izquierda · Play normal. Derecha · Concepto original generado con IA.** La primera columna conserva la interfaz. La segunda propone una dirección de iluminación y materiales. Para evaluar la luz, mirá la misma esquina de ladrillo, el asfalto delante del GT y la bajada de Rivera en cada fila.

## Mediodía · 12:00

[![Mediodía. Captura real a la izquierda y propuesta artística a la derecha](pairs/noon.jpg)](pairs/noon.jpg)

[Ampliar el par](pairs/noon.jpg) · [Captura real](play/noon.jpg) · [Concepto en PNG](concept/noon.png)

Seguí la sombra de la copa desde el cordón hasta la baldosa. El sol debe dar volumen a la esquina sin borrar el interior de la planta baja. Mantener separados el auto azul, los árboles y los edificios al fondo.

## Atardecer · 18:30

[![Atardecer. Captura real a la izquierda y propuesta artística a la derecha](pairs/sunset.jpg)](pairs/sunset.jpg)

[Ampliar el par](pairs/sunset.jpg) · [Captura real](play/sunset.jpg) · [Concepto en PNG](concept/sunset.png)

La luz baja recorta balcones y ladrillo. Los bajos conservan sombra fría y las primeras luces interiores hacen visible el acceso. Mantener la lectura del semáforo sin teñir toda la calle de naranja.

## Noche · 22:00

[![Noche. Captura real a la izquierda y propuesta artística a la derecha](pairs/night.jpg)](pairs/night.jpg)

[Ampliar el par](pairs/night.jpg) · [Captura real](play/night.jpg) · [Concepto en PNG](concept/night.png)

La hilera de luminarias permite seguir la bajada. Buscar luz neutra en el supermercado, cálida en el café y oscuridad entre focos. El brillo del GT debe corresponder a una fuente cercana.

## Tras la lluvia · 16:00

[![Tras la lluvia. Captura real a la izquierda y propuesta artística a la derecha](pairs/wet.jpg)](pairs/wet.jpg)

[Ampliar el par](pairs/wet.jpg) · [Captura real](play/wet.jpg) · [Concepto en PNG](concept/wet.png)

La torre se refleja por partes. Reservar el reflejo más definido para cunetas y charcos, con árido visible entre ellos. Deben seguir leyéndose la doble amarilla y el canto de la vereda.

## Alcance de las cuatro tomas de Rivera

Capturas de [main e9fbd11](https://github.com/joaquin-p-olivera/montevideo-drive/commit/e9fbd11e65d55476ac070c0f46d19f1250485f98) en una única partida nueva de `play.html` sin parámetros. Chromium con WebGPU sobre SwiftShader, 1280 × 720, nivel Alta. GT detenido a 0 km/h en la cámara inicial. Solo se cambiaron la hora y el clima en el menú. Las tres primeras tomas son despejadas y la cuarta usa **Tras la lluvia**. La simulación continuó entre capturas. El contador visible no representa rendimiento en hardware de juego.

Cada concepto parte de la captura correspondiente. El de mediodía sirvió además como referencia de materiales para los otros tres. Los PNG de 1672 × 941 son ilustraciones de intención. La generación reinterpretó letras, vehículos, peatones, edificios y luminarias. Para geometría, señalización y ubicación de objetos rigen el juego y los datos verificados. Las láminas igualan el tamaño de presentación y mantienen los archivos originales por separado.

**Primera prueba para PE y TA.** Priorizaría la pareja de noche. Desde el mismo GT, comprobar que se distingan el refugio, el cruce y el siguiente tramo sin aclarar todos los negros. Después repetir al mediodía para verificar que la luz indirecta conserve color en sombra.

## Rambla República de Chile · Playa del Buceo · 16:00

[![Rambla desde el GT. Captura real a la izquierda y concepto IA a la derecha](pairs/rambla.jpg)](pairs/rambla.jpg)

[Ampliar el par](pairs/rambla.jpg) · [Captura real](play/rambla.jpg) · [Concepto en PNG](concept/rambla.png)

Quinta referencia independiente. Play normal en [f71d8bb](https://github.com/joaquin-p-olivera/montevideo-drive/commit/f71d8bbd59c6a75b402e9c67ef553b4daf153a01) tras #515. Misma cámara de seguimiento del GT, partida local preparada con posición de guardado x 130, y −25,5 m, rumbo 0,547 rad. Despejado, Alta, 0 km/h, Chromium WebGPU sobre SwiftShader a 1280 × 720. Sin parámetros ni cámara libre.

**Prueba de dispersión para PE y DA.** En Play el último tramo de edificios casi desaparece y los árboles lejanos quedan aislados sobre el agua. Separar los balcones cercanos, la curva edificada y la punta costera por contraste decreciente. Las sombras de las palmeras deben apoyar sobre la calzada. Conservar juntas en las baldosas claras y distinguir pasto, arena y Río de la Plata sin saturar el agua. Si persisten copas sueltas al reducir la bruma, revisar el soporte del terreno con DE.

La ilustración IA reinterpreta la costa, autos, peatones, ventanas y vegetación. Usarla para discutir luz y profundidad. La posición de cada elemento se verifica en el juego y el relevamiento.
