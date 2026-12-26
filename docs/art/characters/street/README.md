# F0-90 · Comportamiento peatonal v3

[Escena grupal, 30 s](grupo.mp4) · [Contenedor, 6 s](contenedor.mp4) · [Bolsa, 7 s](bolsa.mp4) · [Entrega de moneda, 7 s](monedas.mp4) · [Rechazo, 6 s](rechazo.mp4)

## Cómo probarlo

Con las dependencias de `web` instaladas, ejecutar `npm run build:babylon` en esa carpeta y servir `web/public` desde localhost. Abrir `play.html?rivera=volume&reparto=calle` con detalle medio o alto. También se admite `rivera=showcase`. Buscar el contenedor de la vereda de Rivera en las coordenadas locales (-115,11 m, 198,73 m), cerca del inicio de Buceo. Con C se puede acercar la cámara en modo dron. A pie, J permite alternar las vistas de los dos personajes.

| Tiempo desde la entrada | Qué observar |
| --- | --- |
| 0–4 s | Ricardo se acerca y se detiene delante del contenedor. |
| 4–9 s | Levanta la tapa con la izquierda y busca con la derecha. |
| 9–15 s | Agarra la bolsa por el nudo, la saca por encima del borde y la suelta. Al caer, la bolsa rebota y quedan dos papeles y una lata en la vereda. |
| 15–20 s | Se da vuelta, camina y se detiene frente a Victoria. |
| 20–25 s | Pide una moneda con la palma abierta. En la primera visita Victoria se la entrega. En la siguiente hace un gesto de rechazo. |
| 25–35 s | Cada uno sigue su camino. La tapa queda cerrada y los objetos permanecen hasta salir de la zona. |

El encuentro empieza al entrar a menos de 28 m con el detalle activo. Alejarse más de 42 m y volver permite ver la otra respuesta. El reloj sigue a la simulación. Al reiniciarla vuelve a la primera respuesta.

## Alcance

Es una escena opcional con dos personajes y un sitio seleccionados explícitamente. El resto de la población usa sus rutas habituales. No hay selección por apariencia, intercambio de saldo, agresiones ni cambios a las reglas del tránsito. Los dos participantes siguen trayectorias locales preparadas para esta vereda. No resuelven por sí mismos un vehículo que se suba al cordón ni la interferencia de otro peatón. El modo de descanso y las parejas numeradas se mantienen independientes.

La escena utiliza los dos rigs cercanos de Rocketbox. El contenedor móvil sustituye una sola instancia en cada lote de detalle. Si faltan los modelos o el sitio, se conservan los lotes originales. La tapa se desliza por guías concéntricas. La posición del asa dirige el brazo izquierdo por cinemática inversa. El nudo guía la derecha hasta la suelta y la moneda sigue los dedos durante la entrega. La caída usa gravedad de 9,81 m/s² y un rebote acotado. Los residuos siguen trayectorias preparadas y se reutilizan entre visitas.

## Evidencia y reproducción

Capturas del juego en Buceo con WebGL, desde la cámara de inspección y con el auto detenido.

| Búsqueda | Extracción | Entrega |
| --- | --- | --- |
| ![Ricardo busca dentro del contenedor](rivera-contenedor.jpg) | ![Ricardo levanta la bolsa](rivera-bolsa.jpg) | ![Victoria le entrega una moneda](rivera-monedas.jpg) |

Los videos usan el mismo controlador con una cámara de estudio y los locales de Rivera. La escena grupal añade cinco caminantes en distintos momentos. El estudio usa una vereda plana y espacio para pasar por la derecha. En la toma grupal Victoria accede al pedido. El clip de rechazo muestra la otra respuesta. En el mapa el paso se adapta al lado disponible y se compensa la pendiente. La frecuencia de muestreo de los videos es de 20 cuadros por segundo, independiente de la velocidad de render.

Desde la raíz del repositorio, con Chromium, Playwright para Python y FFmpeg instalados, después de compilar Babylon se puede reproducir la captura completa o elegir tomas.

```sh
python art/characters/street/capture.py
python art/characters/street/capture.py monedas bolsa
(cd web && node --test tools/babylon/street-life.test.mjs)
```

Las pruebas usan los modelos y el inventario del juego. Verifican el reemplazo de las dos instancias de detalle del mismo contenedor, la disponibilidad de los rigs para la escena, el contacto de las manos, el depósito de la bolsa, ambas respuestas, el reinicio y la reutilización de mallas.
