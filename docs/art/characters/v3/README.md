# F0-69 · Movimiento humano v3

[Seis peatones durante 30 segundos](group.mp4) · [Peatona](woman.mp4) · [Peatón](man.mp4) · [Código del visor](../../../../art/characters/v3)

![Seis caminantes en la misma escena](group.png)

## Cómo comparar

En los clips individuales de 13 s, la mitad izquierda adapta los perfiles anteriores de [#401](../v2/README.md) y [#406](../resident/README.md) al nuevo recorrido. Comparten con v3 el modelo, el rumbo, la velocidad, el peso de mezcla de base, la escala y la cámara relativa. Es una comparación controlada en Babylon, fuera del juego. Las correcciones anteriores, calibradas para salir en línea recta a 1 m/s, se orientan con la trayectoria. La mitad derecha usa v3.

- **0–2 s** · De espera a marcha a 1 m/s. Observar el retraso de las manos.
- **2–6 s** · Giro de 45° y contragiro de 90°. La mirada anticipa el cambio de dirección. Se llega a 1,32 m/s.
- **6–11,3 s** · Marcha a 1,65 m/s, reducción de velocidad y vuelta de 180° en arco.
- **11,3–13 s** · Frenada hasta el reposo. Comparar el pie de apoyo y la separación entre los zapatos.

[Fotograma de la peatona](woman.png) · [Fotograma del peatón](man.png)

El grupo usa una sola cámara, seis esqueletos, tres filas y un recorrido de unos 38 m con baranda fija como referencia. Cada persona tiene un reloj de mirada, fase de paso, amplitud de brazos y velocidad propios. Son trayectorias de ensayo reproducibles, sin navegación ni evasión. El tiempo del video corresponde al de simulación. En esta marcha recta los seis promedios de desplazamiento residual están entre 0,059 y 0,074 mm por intervalo de 60 Hz, con un pico de 0,410 mm.

## Decisiones de movimiento

Reutilizamos los dos atuendos de [v2](../../../../art/characters/v2/ROCKETBOX-LICENSE.md) y los cuatro de [resident](../../../../art/characters/resident/ROCKETBOX-LICENSE.md), derivados de Microsoft Rocketbox (MIT). Sin GLB, mapas ni clips adicionales. Cada rig tiene 80 huesos. La ropa y las piernas siguen los clips originales. El visor superpone rotaciones en columna, cuello, cabeza y ojos. La mirada usa el rumbo previsto a 440 ms y pequeñas miradas laterales con adelanto ocular de 150 ms.

La simulación aporta posición, distancia acumulada y rumbo. Se conservan walkPhase y las zancadas de 1,18077 m y 1,52939 m. En la frenada programada, el reloj de animación se acerca gradualmente a la fase de paso elegida para cada rig durante los últimos dos ciclos. No cambia el punto de detención. En el plano horizontal se integra el movimiento residual de la suela en coordenadas del mundo y se sustrae la tendencia local con una ventana de coseno de ±1 s. La corrección visual tiene un límite radial de 9,9 cm. La altura se ajusta al vértice más bajo del calzado.

**Límite de integración.** El visor precalcula las correcciones con el recorrido completo a 60 Hz y las interpola al reproducir. Para usarlo en vivo, GE y PE deberán resolver la anticipación cuando se desconozca la ruta futura y compartir datos entre instancias. No se modificaron los controladores, el reloj, las rutas ni los rigs activos del juego.

## Contacto medido en Babylon

En cada par de muestras se consideran los mismos vértices de calzado a menos de 4 mm del suelo en ambas. Se calcula la mediana de su desplazamiento por eje y la longitud del vector horizontal resultante. Los intervalos sin vértices comunes aportan cero, según el criterio de v2. Los valores son **milímetros por intervalo**, incluidos reposo, curvas y transiciones. No miden el recorrido acumulado ni el deslizamiento de cada pie por separado.

| Recorrido | Media base → v3 a 60 Hz | Pico base → v3 a 60 Hz | Media / pico v3 a 30 Hz | Corrección máxima v3 |
| --- | ---: | ---: | ---: | ---: |
| Peatona · Arena | 2,233 → 0,744 | 34,346 → 2,815 | 1,595 / 15,514 | 7,53 cm |
| Peatón · Chaqueta | 1,996 → 0,705 | 38,988 → 3,558 | 1,497 / 14,352 | 5,73 cm |

### Caso adicional solicitado por GE

Se ensayaron dos fases separadas por medio ciclo. Marcha a 1,20 m/s, detención inmediata al segundo, mezcla con espera en 1/6 s, giro en el sitio de 180°, reanudación al tercer segundo y un segundo de regreso. El giro de prueba rota la raíz sobre la espera para verificar el contrato de distancia y fase. Falta una animación específica de pivote con pasos. La distancia y la fase de marcha permanecen congeladas durante la pausa. Se usa el mismo ajuste a 60 Hz, muestreado también a 30 Hz.

| Rig y fase | Media / pico a 30 Hz | Media / pico a 60 Hz | Semiancho máximo a 60 Hz |
| --- | ---: | ---: | ---: |
| Peatona A | 3,52 / 9,64 | 1,72 / 3,46 | 30,54 cm |
| Peatona B | 3,96 / 7,12 | 1,98 / 3,45 | 30,54 cm |
| Peatón A | 1,97 / 3,58 | 1,00 / 1,63 | 34,19 cm |
| Peatón B | 2,59 / 8,16 | 1,27 / 2,06 | 35,05 cm |

El semiancho mide el vértice más alejado del eje paralelo a un cordón teórico, con la corrección visual incluida. Mantener la reserva de GE de 10 cm extra por lado sobre el ancho corporal. Verificar en la calle real antes de integrar. Quedan picos de desplazamiento medidos en los cambios de apoyo, especialmente al muestrear a 30 Hz.

## Reproducción desde la raíz del repositorio

Con las dependencias de web instaladas, Chromium, FFmpeg, Python y Playwright disponibles.

```sh
node art/characters/v3/path.test.mjs
cd art/characters
NODE_PATH=../../web/node_modules ../../web/node_modules/.bin/esbuild v3/viewer.mjs --bundle --format=esm --outfile=target/v3.js
python -m http.server 8790 --bind 127.0.0.1
```

Abrir http://127.0.0.1:8790/v3/ y elegir Peatona, Peatón o Grupo. La barra permite pausar y buscar cualquier instante. En otra terminal, desde la raíz, ejecutar `python art/characters/v3/capture.py` para regenerar los MP4, PNG y métricas. Se puede pasar `woman`, `man` o `group` por separado. Con `?fixed&view=man` o `?fixed&view=woman`, ejecutar `verify()` en la consola para repetir la prueba de GE.

Babylon 9.40, Chromium 156, WebGL2 por software (SwiftShader, Linux). Captura a tiempos fijos, 1120 × 630, H.264 a 24 fps. El contador de la escena con sombras dio 14 llamadas de dibujo para la comparación femenina, 6 para la masculina y 31 para los seis peatones con baranda. Los Hz de las pruebas describen el muestreo, no el rendimiento. Pendiente la prueba física en M2 y WebGPU.
