# F0-94 · Rostros, pelo y movimiento

[Primeros planos de Camila y Nico](rostros.mp4) · [Caminata de Sol y Daniel](marcha.mp4)

Cada comparativa muestra la revisión `cb20a45` del PR #467 a la izquierda y la actualización a la derecha. Ambos lados utilizan el mismo estudio de Rivera, luz, encuadre y reloj. Son dos tomas de cuatro segundos por video, a 20 cuadros por segundo. Los gestos del habla se animan sin audio.

## Qué mirar

- En los primeros planos, seguir los ojos antes del giro de cabeza y el cierre de los párpados. Al hablar se mueven la mandíbula, el labio superior, las comisuras, las mejillas y las cejas. En el encuentro de conflicto la expresión tensa reemplaza la sonrisa.
- Al pasar a Nico, mirar las diferencias de iluminación entre los mechones sobre la frente. Las normales siguen la curva de la cabeza y pasan a ser casi horizontales bajo las orejas. Las superficies de ambos lados reciben luz de forma coherente. El pelo sigue unido al rig y no tiene simulación física de hebras.
- Al caminar, comparar el desfase de los hombros respecto del giro del torso y las miradas de reojo. Se conserva la zancada original. La respiración y las miradas siguen el tiempo de simulación, mientras que los brazos y el torso siguen la distancia recorrida. Un sobresalto, una carrera o un giro por el tránsito reducen la mirada secundaria.

## Alcance

Los 32 integrantes del reparto mantienen el rig de 80 huesos y los tres niveles de detalle. El sombreado específico del pelo se aplica a los 23 modelos con mechones separados y la nueva rugosidad de piel, labios y ojos a los 31 con textura de cabeza independiente. El material de cuerpo de Diego usa una pieza única. Las texturas de cabello pasan de 256 a 384 píxeles por lado de cada celda. Los cuatro atlas de pelo y los cuatro de rugosidad suman 736.368 bytes adicionales en disco, sin peticiones nuevas. La memoria de texturas sin comprimir también crece.

Para probarlo en Buceo, abrir `play.html?rivera=volume&reparto=5` con detalle alto. Las parejas 14 y 15 incluyen a Daniel y Sol. Usar `reparto=conflicto` para ver los gestos de discusión.

## Reproducción

La compilación normal usa los atlas incluidos. Para volver a generarlos se necesitan los GLB fuente de la exportación local en `art/characters/target/diversity` y los modelos del reparto original. Ejecutar `python -m diversity.portrait` desde `art/characters`.

Para grabar, usar dos copias del repositorio, una en `cb20a45` y otra en la revisión actual. Usar el mismo visor y guion de captura de esta revisión en ambas copias, conservando el código y los recursos de juego propios de cada una. Con Chromium, Playwright, Pillow y FFmpeg instalados, compilar con `npm run build:babylon` desde web en cada copia. Desde las respectivas raíces, guardar las tomas en carpetas distintas y combinarlas en la copia actual.

```sh
python art/characters/diversity/compare.py /tmp/antes
python art/characters/diversity/compare.py /tmp/ahora
python art/characters/diversity/compare.py /tmp/antes /tmp/ahora
```
