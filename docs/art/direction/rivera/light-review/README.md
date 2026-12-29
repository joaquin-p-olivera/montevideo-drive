# Luz de Play desde el GT · F0-119

[Tablero de dirección visual](https://docs.google.com/spreadsheets/d/1vRM_MLtLzJcqcnvRJ8VpayjWLEc8em2DQxVY9KmJgGc/edit#gid=291226) · [Integración #515](https://github.com/joaquin-p-olivera/montevideo-drive/pull/515) · [Objetivos artísticos #533](https://github.com/joaquin-p-olivera/montevideo-drive/pull/533)

**Conservar el perfil de #515 y mantener abierta la fase 1.** La esquina ahora se reconoce por más que el cartel. Se ven los balcones de Diamantis en profundidad, los paños del comercio y los objetos en el umbral. El problema de mediodía está entre el GT y el cruce. La vereda, la calzada y la pintura se acercan en valor mientras el vidrio trasero pierde detalle.

## Cómo leer las cuatro láminas

**A** es Play normal en el padre inmediato `cf97e76`. **B** es Play normal con el merge `f71d8bb`. **C** es una ilustración generada con IA sobre una toma anterior (`e9fbd11`, #533). Usar C para discutir jerarquía y materiales. La referencia para posición de luminarias, texto y geometría sigue siendo el relevamiento. Las comparaciones conservan el cuadro completo. Los enlaces abren los originales.

Las dos partidas usan la misma cámara inicial y el selector GT. Cambia la silueta del vehículo. [districtVisuals](../../../../../web/src/babylon/film.js) activa en conjunto ocho grupos, además de los modelos y los frentes detallados. B incluye las torres. Este ensayo mide el resultado conjunto. Para atribuir causas, PE debe congelar la geometría de B y variar un control por vez.

### Mediodía · 12:00

[![Play anterior, Play integrado y concepto IA · Mediodía · 12:00](compare/noon.jpg)](compare/noon.jpg)

[A · original](before/noon.jpg) · [B · original](after/noon.jpg) · [C · concepto IA](https://github.com/joaquin-p-olivera/montevideo-drive/blob/8e681ffb27c740142172a7b22051ef06a05abbb3/docs/art/direction/rivera/play-light/concept/noon.png)

Contraste línea–asfalto de 78,7 a 43,1. Luneta de 19,5 a 4,7 con nueva carrocería. En C se recortan copa e interior.

**PE** · Aislar cielo y rebote sin alterar exposición. Probar el vidrio aparte con el mismo GT de B. **DA** · Objetivo DA provisional Δ ≥60. Ver la línea, el borde interior del vidrio y el umbral sin quemar el cartel.

### Atardecer · 18:30

[![Play anterior, Play integrado y concepto IA · Atardecer · 18:30](compare/sunset.jpg)](compare/sunset.jpg)

[A · original](before/sunset.jpg) · [B · original](after/sunset.jpg) · [C · concepto IA](https://github.com/joaquin-p-olivera/montevideo-drive/blob/8e681ffb27c740142172a7b22051ef06a05abbb3/docs/art/direction/rivera/play-light/concept/sunset.png)

Δ de 132,4 a 125,3. Mejora el canto cálido de la torre. La bajada se funde con el velo durazno. C separa los planos.

**PE** · Comparar densidad de bruma con dirección solar fija. Conservar sombra fría en el zócalo y separar el fondo. **DA** · Ubicar refugio, auto azul y continuidad de la calle detrás. La señal queda legible sin teñir la sombra.

### Noche · 22:00

[![Play anterior, Play integrado y concepto IA · Noche · 22:00](compare/night.jpg)](compare/night.jpg)

[A · original](before/night.jpg) · [B · original](after/night.jpg) · [C · concepto IA](https://github.com/joaquin-p-olivera/montevideo-drive/blob/8e681ffb27c740142172a7b22051ef06a05abbb3/docs/art/direction/rivera/play-light/concept/night.png)

Δ de 115,7 a 112,3. Se lee el cruce. El refugio y la bajada se funden en sombra en A y B. C encadena planos de luz.

**PE** · Probar rango en sombra e indirecta con las fuentes existentes. Conservar separación entre el peatón y la vereda. **DA** · Dos observadores ubican refugio, cruce y cuadra siguiente sin perder el verde ni lavar el cielo.

### Tras la lluvia · 16:00

[![Play anterior, Play integrado y concepto IA · Tras la lluvia · 16:00](compare/wet.jpg)](compare/wet.jpg)

[A · original](before/wet.jpg) · [B · original](after/wet.jpg) · [C · concepto IA](https://github.com/joaquin-p-olivera/montevideo-drive/blob/8e681ffb27c740142172a7b22051ef06a05abbb3/docs/art/direction/rivera/play-light/concept/wet.png)

Δ de 144,0 a 127,2. Se lee la doble amarilla. En B el cruce refleja el cielo y la vereda parece seca. C alterna agua y árido.

**PE** · Comparar altas luces en cielo y reflejos con material fijo. Reservar rugosidad y distribución de charcos para fase 3. **DA** · Conservar doble amarilla, pintura del cruce y canto del cordón. Evaluar Nublado por separado.

## Fase 1 · alcance exclusivo del próximo PR de PE

Máxima prioridad. PE implementa y DA evalúa. Se mantienen los modelos y las fuentes de luz existentes. Las pruebas de clima incluyen Nublado por separado. Los cambios de materiales y luminarias quedan para fases posteriores.

|Trabajo|Observación o límite|Prueba de PE|Aceptación de DA|
|---|---|---|---|
|Iluminación indirecta y rebote de color|Al mediodía el asfalto sube de 125 a 163. En la vereda se diluyen las juntas.|Fijar exposición y comparar aporte de cielo y rebote en el zócalo de Diamantis, la baldosa y el GT.|El bajo recibe color del entorno. Siguen visibles la junta, el cordón y la línea de detención.|
|Sombras de contacto|El contenedor tiene sombra. La toma inicial no resuelve el apoyo individual de pies, postes y cubiertas.|Avanzar despacio hasta el poste del cruce. Comparar la base a sol y sombra con oclusión activada y desactivada.|La sombra nace en la base y acompaña el movimiento, sin halo negro. Derivar a TA cualquier hueco físico.|
|Sombras de suavidad variable|En B se marca el canto de la torre. La trama de copa sobre vereda es tenue frente a C.|Comparar el borde en la base del poste, su extremo y la sombra alta del árbol a las 12 y 18:30.|El borde se ensancha con la distancia al receptor. La base se mantiene nítida, sin escalones ni parpadeo al mover el GT.|
|Dispersión atmosférica|El fondo azul de A se aclara en B. Al atardecer la bruma cálida aplana el final de Rivera.|Comparar el mismo sol variando solo dispersión. Usar refugio, copas y edificios lejanos. Repetir en la Rambla.|Tres planos distinguibles. La costa conserva un horizonte suave sin franja azul ni muro opaco.|
|Exposición y rango dinámico|A las 12 el contraste local de la línea cae de 78,7 a 43,1. La luneta de B mide 4,7.|Fijar el GT de B. Balancear cielo, fachada clara, umbral y vidrio. Medir la línea según protocolo F0-119.|Meta DA provisional Δ ≥60 al mediodía. Nubes, juntas claras y borde interno de luneta visibles sin lavar los negros.|
|Corrección de color|Al mediodía B acerca baldosa y asfalto al beige. En C el ladrillo cálido se distingue de la sombra fría.|Comparar corrección activada y neutra tras fijar exposición. Controlar revoque, ladrillo, follaje y chapa roja.|Conservar revoque neutro, ladrillo cálido y sombra fresca. Semáforo y doble amarilla se reconocen en las cuatro tomas.|
|Coherencia lumínica|El techo del GT toma cielo y el centro de la luneta queda casi negro tanto a las 12 como a las 18:30.|Con el mismo modelo recorrer sol y sombra junto al peatón, árboles y frente de TaTa. Comprobar dirección y respuesta al cielo.|Auto, persona, copa y fachada responden al mismo sol. El vidrio conserva volumen en sombra. Separar fallos de geometría.|
|Transiciones horarias y climáticas|Cuatro cuadros estáticos. Falta Nublado y evidencia continua. Tras la lluvia solo controla el pavimento húmedo.|Grabar sin cortes 12 → 18:30 → 22 y vuelta, luego Despejado → Nublado → Despejado a las 12. Repetir en movimiento.|Sin destellos, virajes bruscos, doble sol ni pérdida del cruce. Adjuntar video y tiempos de cada cambio.|

[Control costero de dispersión · Rambla del Buceo, 16:00](https://github.com/joaquin-p-olivera/montevideo-drive/blob/8e681ffb27c740142172a7b22051ef06a05abbb3/docs/art/direction/rivera/play-light/pairs/rambla.jpg). Toma independiente de B junto a su concepto IA. Separar palmeras cercanas, curva de edificios y horizonte.

## Protocolo de repetición para PE y DA

1. Compilar cada revisión con `npm run build` en `web`. Servir `public`, abrir `play.html` sin parámetros en perfiles nuevos de Chromium. WebGPU sobre SwiftShader, Alta, lienzo 1280 × 720, HUD visible, GT a 0 km/h. Confirmar encuadre por poste del semáforo, cordón y línea de detención.
2. Jugar y esperar tres callbacks de animación. Capturar a las 12. En la misma sesión cambiar la hora desde el menú a 18:30 y 22:00 con cielo despejado, después a 16:00 con «Tras la lluvia». Reanudar y esperar cuatro callbacks por cambio. Guardar JPEG de calidad 95. El tránsito y los peatones siguen su curso.
3. Medir los JPEG originales. Desde la esquina superior izquierda, usar intervalos de píxel con fin excluido. Calcular Y′ = 0,2126 R + 0,7152 G + 0,0722 B en valores codificados 0–255. Tomar la mediana de cada zona y restar antes de redondear. Es un control local de lectura, sin equivalencia en lux. Excluir la IA.
4. En la próxima prueba fijar B, hora, clima, cámara y modelo. Comparar primero la contribución del cielo y rebote con exposición fija, luego la bruma con el resto congelado y por último las fuentes locales. Archivar el valor cambiado y repetir en Play normal. Probar la luneta aparte. Si un ajuste mejora el fondo pero borra la marca vial o el peatón, descartarlo.
5. Para cerrar, dos personas deben identificar por separado las referencias de cada escena a tamaño de juego. Repetir la salida del GT hasta pasar el cruce en video y comprobar que las transiciones de sombra no produzcan saltos. Estas capturas estáticas en software dejan pendientes movimiento y rendimiento en M2. Joaquín decide la aceptación artística.

### Muestras locales

La línea ocupa x [350,420), y [382,384). El asfalto contiguo usa la misma x, y [386,393). Para el centro de luneta usar x [615,662), y [414,424) en A y [431,441) en B. Esta última comparación sirve para revisar el material con V3D porque cambió la carrocería.

|Hora|Línea A / B|Asfalto A / B|Δ A / B|Luneta A / B|
|---|---|---|---|---|
|12:00|203,6 / 206,3|124,9 / 163,2|78,7 / 43,1|19,5 / 4,7|
|18:30|209,2 / 206,6|76,9 / 81,4|132,4 / 125,3|23,9 / 4,7|
|22:00|172,3 / 174,1|56,6 / 61,9|115,7 / 112,3|11,0 / 3,7|
|16:00 mojado|197,8 / 199,6|53,7 / 72,4|144,0 / 127,2|19,5 / 4,7|

El objetivo provisional de 60 al mediodía busca recuperar aproximadamente la mitad de la separación perdida. No es un umbral perceptual universal.
