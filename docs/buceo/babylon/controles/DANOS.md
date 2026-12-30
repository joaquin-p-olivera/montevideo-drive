# Daños del GT y del taxi en Play

[Ver prueba de impacto en Rivera](danos-gt-taxi.mp4)

El daño se acumula durante la conducción. Reiniciar o volver a colocar el vehículo lo repara. Esta versión no guarda las abolladuras al cargar una partida.

## Cómo probarlo

1. En Play, elegí el GT o el taxi. Activá las luces bajas con L y las balizas con B.
2. Tocá un obstáculo a velocidad de estacionamiento. Apoyar el paragolpes y mantener el acelerador no debería destruirlo.
3. En otra pasada, golpeá una esquina delantera. Compará el capó, los faros, los reflejos de las balizas, el parabrisas y la distancia entre el neumático y el guardabarros de cada lado. Al soltar el volante en una recta, el auto puede desviarse hacia el lado dañado.
4. Tras un impacto frontal fuerte y centrado, compará el arranque y la iluminación con los del auto recién reiniciado. Un golpe trasero no debería restar potencia al motor.

## Alcance

- El impulso recibido determina la severidad. Se usan seis zonas de chapa y cuatro estados de rueda. La simulación calcula el punto de contacto con tránsito en el sistema de coordenadas del auto y aprovecha el punto o la normal de las colisiones con obstáculos.
- El umbral inicial de 1,45 m/s corresponde al cambio normal de velocidad por el impacto. La velocidad indicada en el tablero por sí sola no predice el daño. Un roce oblicuo y un choque contra un ómnibus detenido tienen efectos diferentes.
- La malla se modifica al recibir daño y se restaura desde los vértices originales. Los paragolpes se descuelgan y los cristales se agrietan. Las piezas permanecen unidas y la envolvente de colisión conserva el tamaño original.
- Cada esquina puede perder sus luces. El haz principal compartido se desplaza hacia el faro sano y pierde potencia. La proyección cercana y las balizas se controlan por lado.
- El deterioro de las ruedas afecta alineación, altura, amortiguación y agarre. Una cubierta desinflada agrega resistencia a la marcha. El daño frontal grave limita la potencia. El vapor, el humo y las chispas se generan según el daño y el deslizamiento.
- Se aplica al GT y al C-Elysée jugables. Los vehículos de tránsito conservan su respuesta al impacto. Los ómnibus conservan sus controles y luces.

## Evidencia

Las dos pasadas parten a 79,2 km/h con un auto de tránsito detenido a 8,25 m del centro del jugador y desplazado 1,23 m hacia la derecha. Se suelta el acelerador y se aplica el freno después de 32 pasos de simulación. Las tomas de detalle comparan cada auto antes y después de su propio choque. Play en Chromium, WebGL 2 con SwiftShader, 640 × 360 por vista, simulación a 60 Hz y 10 capturas por segundo. El audio de la primera pasada se reconstruyó con el sintetizador del juego y la telemetría del GT.

Para repetir las verificaciones desde `web`, ejecutá `node --test tools/babylon/{crash-damage,dynamics,drive,vehicle-access,hero,taxi-light}.test.mjs` en Bash.

[Ver los choques bajo lluvia](danos-lluvia.mp4). Se redujo el desplazamiento lateral del obstáculo a 0,38 m. En esta toma la resolución es de 512 × 288 por vista, a las 13 h en el GT y a las 22 h en el taxi. Las imágenes finales comparan el capó, las ópticas y el paragolpes de cada auto.

## Rendimiento antes del primer choque

[Descargar tiempos en milisegundos](tiempos-4b.json). Se repitió el recorrido corto de rendimiento de Gráficos 4A con la rama de daños. En cada escena se descartaron tres cuadros y se midieron diez con lectura síncrona en WebGL 2 a 512 × 288, sin tránsito ni peatones. El coche está intacto. Esta medición incluye los materiales de daños, pero no el costo puntual de modificar los vértices ni el de dibujar partículas durante un choque.

Una primera prueba en sesiones separadas dio resultados muy dispares entre vehículos. El JSON conserva esa prueba en `pilot_separate_sessions`. Para la tabla se volvieron a medir ambas compilaciones en una misma sesión con [vehicle_frame_cost.py](../../../../web/tools/babylon/vehicle_frame_cost.py), con dos bloques de cinco cuadros por versión, alternando el orden A/B y B/A. Por eso la referencia 4A de esta tabla puede diferir de la de la etapa anterior. El total divide 60 cuadros por los segundos acumulados. Las variaciones incluyen ruido de carga en el servidor con SwiftShader por CPU y no pronostican los FPS de una GPU física.

| Escena | FPS 4A | FPS 4B | Variación |
| --- | ---: | ---: | ---: |
| GT · día | 0,917 | 0,815 | -11,1 % |
| GT · noche | 0,716 | 0,815 | +13,9 % |
| GT · lluvia | 0,346 | 0,351 | +1,3 % |
| Taxi · día | 0,749 | 0,778 | +3,9 % |
| Taxi · noche | 0,735 | 0,779 | +6,1 % |
| Taxi · lluvia | 0,314 | 0,321 | +2,3 % |
| **Total** | 0,533 | 0,546 | +2,5 % |

### Variación entre cuadros

La mediana muestra el tiempo de un cuadro típico en cada toma. Por ejemplo, en el GT de noche un cuadro de 4A demoró 2447 ms. El cálculo de FPS de arriba incluye ese cuadro y todos los demás.

| Escena | Mediana 4A (ms) | Mediana 4B (ms) |
| --- | ---: | ---: |
| GT · día | 1088,6 | 1213,5 |
| GT · noche | 1292,8 | 1204,9 |
| GT · lluvia | 2899,3 | 2844,5 |
| Taxi · día | 1259,6 | 1222,1 |
| Taxi · noche | 1331,2 | 1279,6 |
| Taxi · lluvia | 3212,7 | 3125,9 |
