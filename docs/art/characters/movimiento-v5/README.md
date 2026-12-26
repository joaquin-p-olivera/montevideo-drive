# F0-98 · Movimiento humano v5

[Escena grupal de 30 s](grupo.mp4) · [Arranque, giro y frenada](giro.mp4) · [Pendiente](pendiente.mp4) · [Caminata y trote](trote.mp4)

Los tres videos individuales duran 6 s a 20 fps. A la izquierda se usa la animación previa y a la derecha la misma trayectoria con el controlador nuevo. Héctor gira y se detiene, Marta sube una pendiente del 5,62 % y Santi acelera y vuelve a caminar. El visor reproduce la inclinación media de un tramo de Buceo sobre un decorado de prueba. La toma grupal alterna ocho integrantes del reparto en ambos sentidos. En el juego se conserva el máximo de dos actores cercanos con el rig completo.

## Integración

- GE conserva el control de la trayectoria, el rumbo objetivo, las pausas, la velocidad y el retroceso. La fase sale de la distancia recorrida. El cuerpo acompaña la aceleración y la frenada, la cabeza anticipa el próximo tramo y el torso suaviza el cambio de rumbo.
- Los perfiles medido, relajado, ágil y regular ajustan cadencia, inclinación, brazos y transferencia de peso. Se eligen por rol y velocidad del catálogo. El simulador puede indicar `gait` o `mood` (hurried, tired, calm). Esta entrega no genera estados de ánimo.
- Durante el apoyo se fija temporalmente la punta y se resuelve la pierna por cinemática inversa. Se consultan hasta ocho alturas por personaje y cuadro en vereda o calzada. La corrección se retira durante la carrera. Las acciones sociales conservan su pose y las reacciones prioritarias controlan la mirada.
- El controlador se reinicia al reasignar el actor o saltar en el tiempo. No cambia los GLB, el esqueleto, los LOD, las colisiones ni la población distante. No incluye física de caídas.

## Prueba de apoyo

Desplazamiento longitudinal medio en mm por cuadro de la punta izquierda en apoyo, antes → v5. Se muestrean 160 cuadros a 40 Hz por caso a 1,23 m/s. Se toman pares consecutivos con el pivote a menos de 16 mm del piso (6 mm nominales más 10 mm de tolerancia). Es una medida del hueso, no de toda la suela.

| Superficie | Ana | Leo |
| --- | ---: | ---: |
| Plana | 1,99 → 0,04 | 4,03 → 0,00 |
| Subida 5,62 % | 1,50 → 0,18 | 3,49 → 0,18 |
| Bajada 5,62 % | 3,39 → 0,12 | 3,12 → 0,19 |
| Triángulos de la vereda de Buceo | 1,51 → 0,17 | 3,49 → 0,18 |
| Tres escalones sintéticos | 7,11 → 0,59 | 10,63 → 0,02 |

La ruta de referencia en `props.walkways` va de (-43,99 / 115,26 / 15,83) a (-103,29 / 77,49 / 19,78). La prueba de vereda consulta la malla de la ciudad cerca del metro 21 e incluye la pendiente transversal.

Los escalones tienen 11,5 cm de altura y 60 cm de profundidad. Queda una desviación vertical de hasta 13,43 mm bajo la referencia con Ana y un cambio vertical de hasta 101,49 mm en un cuadro con Leo. El apoyo local todavía tiene límites en bordes abruptos. Las escaleras requieren planificación de la pisada para ajustarse a cada peldaño.

## Reproducción desde la raíz

Con las dependencias de web instaladas, Chromium, Playwright de Python y FFmpeg con drawtext disponibles, ejecutar

```sh
cd web
npm run build:babylon
node tools/babylon/stride.test.mjs
npm run lint
cd ..
python art/characters/diversity/motion.py
```
