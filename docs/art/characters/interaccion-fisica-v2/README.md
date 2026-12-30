# F0-131 · Interacción física entre personajes v2

[Alcance en carrera](caida.mp4) · [Frenada antes del contacto](tropiezo.mp4) · [Rivera en grupo, 30 s](rivera-30s.mp4) · [Prueba técnica de dirección](direcciones.mp4)

En `play.html`, bajá del GT con **F** frente al TaTa de Rivera. Seguí a un peatón que camine solo por la vereda. Alcanzalo desde atrás manteniendo **Shift** y después probá soltar Shift unos pasos antes. De frente seguirá intentando esquivarte. El cruce, la velocidad y los obstáculos determinan el resultado. La función está activa en la partida normal.

[![Comparación de la caída hacia adelante frente al TaTa](caida.jpg)](caida.mp4)

[![Comparación del tropiezo después de soltar Shift](tropiezo.jpg)](tropiezo.mp4)

## Respuesta al contacto

La [separación de v1](../interaccion-fisica-v1/README.md) limita el movimiento hacia la otra persona en cada paso de 1/120 s y conserva la velocidad tangencial. Se usa la componente de la velocidad de la jugadora sobre la normal de contacto. Es una medida de intensidad en m/s, no una fuerza en newtons. El [selector](../../../../web/src/babylon/balance.js) resuelve la respuesta en el sistema local del peatón.

| Condición | Respuesta |
| --- | --- |
| Hasta 2,1 m/s | Se mantienen el roce, la mirada y el gesto de hombros de v1. |
| Más de 2,1 m/s | Dos pasos de apoyo y un tercero más corto. Recuperación de 1,35 s. |
| Desde 4,55 m/s con espacio libre | Caída de 3,72 s. Hacia adelante se apoyan las manos y las rodillas. De costado se protege el hombro. Hacia atrás se recoge la cabeza. |
| Pared o vehículo en la zona de apoyo | El peatón acorta el desplazamiento y se protege durante 1,64 s. Ante un desnivel de más de 24 cm acorta el paso. |
| Jugadora en el suelo con más de 3,1 m/s de entrada normal | Reequilibrio de 0,94 s, sin bloquear los controles, cambiar la cámara ni forzar un derribo. |
| Vecino próximo en la dirección del impulso | Con una entrada de al menos 3,4 m/s, se puede transferir el 54 % de la intensidad una vez a un vecino a menos de 63 cm. El receptor no puede volver a propagarla. |

Los peatones en pareja, conversación, fuga o cruce conservan su tratamiento previo. Un vehículo tiene prioridad. Al perder el equilibrio, el peatón pausa su progreso por la ruta, ocupa más espacio al caer y recupera la marcha después de levantarse. Si la jugadora sube al auto durante la caída, el peatón completa la incorporación.

La [pose](../../../../web/src/babylon/balance-pose.js) usa los ejes y la pose neutra de los rigs Rocketbox de 80 huesos existentes. Se limita la flexión de las rodillas y se traslada la pelvis según el contacto más bajo del cuerpo con el piso. No se escalan huesos. No se agregan mallas, texturas, audio ni archivos de animación al juego. Las manos y el apoyo contra obstáculos son aproximados. Puede haber deslizamiento o intersección de ropa y extremidades, particularmente en aglomeraciones. La simulación usa una envolvente corporal local y posturas procedurales, sin ragdoll activo por articulación.

## Evidencia de Play

- Base v1 en `c5419ad`, con #556 y las veredas de #561. Las comparativas usan la misma peatona, semilla, cámara inicial y teclas por par. La toma de carrera precede a los retoques de espalda y lateral y a las correcciones para desniveles y salida de la jugadora. La caída frontal en terreno libre conserva la misma secuencia. La toma grupal y la frenada se capturaron con esos ajustes.
- Chromium 156 y WebGL 2 con SwiftShader. El [script de captura](../../../../art/characters/diversity/player_balance.py) usa el Play compilado con `?test=1&renderer=webgl` para controlar el reloj y leer la telemetría. Inicia desde el menú, pulsa F y opera teclado y ratón. No inyecta contactos, personajes ni poses.
- Reloj de 60 Hz y un cuadro del canvas cada cinco pasos, sin interfaz HTML. Cada panel recorta los mismos 960 × 1080 píxeles de la fuente de 1920 × 1080. Primero se ven v1 y v2 a velocidad de simulación y después v2 a 0,5× en cuadro completo. El indicador muestra la velocidad de la jugadora en ese cuadro. Los eventos de `play.json` indican el primer cuadro de cada respuesta en segundos desde el inicio de cada toma.
- La [prueba de dirección](direcciones.mp4) es independiente del recorrido en Play. Muestra en el visor de personajes dos impulsos controlados de 5,1 m/s con F11 y M12, a 24 fps. Sirve para ver el apoyo de la espalda y el costado sin oclusiones.

### Escena grupal

En el menú se eligieron 300 peatones para todo el barrio. La [toma de Rivera](rivera-30s.mp4) conserva los 360 cuadros seguidos, sin cortes ni repeticiones. Cinco peatones respondieron. La menor distancia observada entre la jugadora y un peatón fue de 0,56 m. Se registraron 508,5 llamadas de dibujo en la mediana y 534 en p95. El recorrido y la cámara difieren de las comparativas.

| Tiempo | Qué mirar |
| --- | --- |
| 0–2 s | El primer peatón se abre y recoge el hombro. |
| 2–7 s | El peatón de chaleco pierde el equilibrio. Al seguir la cámara a la jugadora, parte de la caída queda a la derecha del cuadro. La comparativa individual permite revisar el apoyo completo. |
| 11–16 s | Otro peatón deja espacio al cruzarse el grupo frente al semáforo. |
| 23–30 s | Dos peatones se aproximan y ceden el paso. |

La transferencia de impulso entre dos peatones y el apoyo frente a obstáculos se verifican en [pruebas controladas](../../../../web/tools/babylon/personal-space.test.mjs). No se activaron en este recorrido.

## Rendimiento

[Datos de Play](play.json) · [Corridas de CPU](cpu.json)

| Recorrido | Cuadros por versión | Dibujo v1 mediana / p95 | Dibujo v2 mediana / p95 | Distancia mínima v1 / v2 |
| --- | ---: | ---: | ---: | ---: |
| Carrera | 61 | 601 / 602 | 601 / 602 | 0,604 / 0,582 m |
| Frenada | 35 | 601 / 602 | 601 / 602 | 0,615 / 0,577 m |

Se cuentan llamadas de dibujo. La distancia es horizontal entre ambos centros en los cuadros muestreados. El mínimo objetivo es 0,56 m. Los archivos de métricas también registran índices activos y bytes de sectores residentes. Estos últimos dependen del ritmo de carga del mapa.

| CPU por paso de simulación | v1 | v2 | Diferencia |
| --- | ---: | ---: | ---: |
| Mediana | 1,063 ms | 1,072 ms | +0,009 ms |
| p95 | 1,589 ms | 1,607 ms | +0,018 ms |

Node 24.22.3 sobre Intel Xeon Platinum 8573C. En las tres corridas la mediana de v2 fue algo más alta. Las diferencias son pequeñas frente a la dispersión observada entre corridas.

El [banco de pruebas](../../../../web/tools/babylon/contact-bench.mjs) alterna la base y la rama en Babylon NullEngine con 100 peatones y 60 vehículos. Incluye controlador de la jugadora, avatar, actores, simulación y animación. La jugadora se mueve en un tramo de control plano a 14,75 m sin obstáculos de vehículos. En Play se utilizan las colisiones y alturas reales. Se descartan dos pasadas de calentamiento y se miden seis de 810 pasos por corrida y versión. Se informa la mediana de tres corridas por estadístico, con 14 580 pasos medidos por versión.

La medición de CPU excluye el renderizado. Los 12 fps de los videos de Play son la frecuencia de captura. La fluidez en GPU física y las estelas de WebGPU en M2 requieren una revisión aparte.

## Verificación

Se inició también una partida en `play.html` sin parámetros con WebGPU por software. Se comprobó la salida del GT, el desplazamiento y el guardado al pausar sin errores de página. En la rama pasaron lint, la compilación de Babylon, la comprobación de 57 sectores y 126 archivos de pruebas. La suite incluye 18 casos de contacto y verifica las alturas de apoyo y la continuidad de la pelvis en ambas direcciones laterales, de frente y de espalda con dos rigs.

## Reproducción

Preparar una copia del repositorio en `c5419ad` y otra en la rama del PR. En el directorio `web/` de ambas, ejecutar `npm ci` y `npm run build:babylon`. Para capturar se usan Python, Playwright, Chromium, Pillow, DejaVu y FFmpeg con x264 y drawtext. Desde la raíz del PR, con `BASE` apuntando a la ruta absoluta del directorio web de v1, ejecutar en Bash

```bash
ROOT="$PWD"
ART="$ROOT/art/characters/diversity"
cd web
npm run lint
node tools/babylon/personal-space.test.mjs
node tools/babylon/impact.test.mjs
for i in 1 2 3; do node tools/babylon/contact-bench.mjs "$BASE"; done
cd "$(mktemp -d)"
for clip in caida tropiezo; do
  python3 "$ART/player_balance.py" "before-$clip" "$BASE/public"
  python3 "$ART/player_balance.py" "after-$clip" "$ROOT/web/public"
done
python3 "$ART/player_balance.py" group "$ROOT/web/public"
python3 "$ART/player_balance.py" compare "$PWD/videos"
python3 "$ART/balance_review.py" "$PWD/videos/direcciones.mp4"
```

[PR #569](https://github.com/joaquin-p-olivera/montevideo-drive/pull/569) · [Coordinación P3D, GE y PE](https://docs.google.com/spreadsheets/d/1vRM_MLtLzJcqcnvRJ8VpayjWLEc8em2DQxVY9KmJgGc/edit#gid=82&range=A485:H486)
