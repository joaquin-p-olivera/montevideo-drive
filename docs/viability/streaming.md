# ¿Llegan los sectores antes que el auto?

El [gestor regional](../../web/src/world/streaming.mjs) de Data Engineering completó a tiempo cuatro cruces de límite de sector con tres segundos de anticipación y dos con la anticipación desactivada. Al bajar el caudal simulado por solicitud a 640 KiB/s, incluso con predicción faltó contenido en dos cruces. Conviene priorizar una capa mínima de terreno, calzada y colisiones antes de descargar el detalle del entorno.

## Prueba reproducible

Desde la raíz del repositorio en CI o en el entorno de desarrollo con Node 22.12 o posterior, sin instalar nada en la Mac de juego:

```sh
node --test web/tools/viability-stream.test.mjs web/tools/test-regional-streaming.mjs
node web/tools/viability-stream.mjs
```

Para repetir con un [catálogo regional](../architecture/regional-streaming.md) local:

```sh
REGIONAL_CATALOG=data/world/buceo-adjacent/world.json node web/tools/viability-stream.mjs
```

El segundo modo usa las coordenadas, tamaños de GLB y dependencias declaradas en el catálogo. Selecciona el primer conjunto de tres sectores adyacentes en L. Si solo hay pares contiguos, hace una ida y vuelta recta. El informe identifica la revisión, el recorrido y las referencias a edificios ausentes en origen por separado. No descarga los GLB ni valida sus imágenes, colisiones o empalmes.

## Escenario y resultados

El ensayo de referencia usa un catálogo sintético de 300 sectores de 256 m de lado. Cada sector tiene cuatro capas de 1 MiB y comparte un edificio con su vecino al norte cuando existe. La trayectoria va del centro de x4_y5 al de x5_y5, gira hacia x5_y6 y regresa por el mismo camino. Son 1.024 m a 32 m/s (115,2 km/h) durante 32 segundos de reloj virtual. Los cambios bruscos de dirección comprueban la cancelación de cargas especulativas.

El planificador y el gestor ejecutan su código real. El adaptador simula dos solicitudes simultáneas independientes, cada una con 100 ms fijos más el tiempo de transferencia redondeado hacia arriba al siguiente paso de 1/30 s. La carga inicial con el vehículo quieto se registra aparte. Un cruce está listo si, al entrar, el sector actual tiene sus cuatro capas y todos los edificios requeridos de otros sectores. La tabla mide la disponibilidad del sector actual durante 960 pasos de simulación.

| Anticipación | KiB/s por solicitud | Cruces listos | Pasos incompletos | Mayor intervalo incompleto | Pico de GLB residentes y reservados |
| --- | ---: | ---: | ---: | ---: | ---: |
| 3 s | 1.024 | 4/4 | 0 | 0 s | 12 MiB |
| 0 s | 1.024 | 2/4 | 47 | 0,80 s | 10 MiB |
| 3 s | 640 | 2/4 | 66 | 1,10 s | 12 MiB |

Con predicción se cancelaron ocho solicitudes antes del cierre en cada recorrido. Ningún resultado obsoleto se incorporó a la escena simulada. Los ensayos verifican los límites de nueve sectores, dos solicitudes y 32 MiB de archivos GLB residentes y reservados. Al salir se liberaron todos los recursos simulados. También se prueba el rechazo de un sector cuyo edificio vecino haría superar un presupuesto de 4 MiB.

## Antes de llevarlo al juego

1. **Data Engineering**. Entregar un corredor conectado con alturas y origen compatibles con Buceo, referencias a edificios resueltas, carriles y colisiones transitables. Incluir tamaños por capa y una versión de baja resolución que llegue primero.
2. **Gameplay**. Conectar la velocidad real del vehículo al gestor, mantener el suelo y los contactos al cruzar y probar frenadas, giros y recorridos repetidos con caché fría y caliente.
3. **Gráficos**. Medir memoria de texturas y geometría decodificada, tiempos de descarga, descompresión y subida a GPU, aparición tardía de objetos y tiempos por cuadro durante 15 minutos en un navegador de escritorio.

Los 30 pasos por segundo son un parámetro del ensayo. La fluidez a 30 FPS en el M2, la continuidad visual y la viabilidad del mapa completo siguen pendientes de la prueba integrada.

## Catálogo de 300 sectores de Data Engineering

Repetimos la prueba con el artefacto `orchestrated-world-lab` de la [ejecución 49711799667](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/49711799667). Verificamos tamaño y SHA-256 de las 1.200 entradas GLB de la revisión `adbebff25d0fee7f355c201e715eb4b65aad00ee0f268335e4aa42f32903a8ab`. Para reproducir el barrido con ese catálogo extraído, usar desde la raíz:

```sh
REGIONAL_CATALOG=/ruta/al/world.json node web/tools/viability-corridors.mjs
```

Hay 299 sectores que permiten girar. Para cada uno se elige un vecino horizontal y uno vertical, con preferencia por oeste y norte. Se viaja entre centros de celdas y se regresa, con cuatro cruces por recorrido. Los trayectos pueden compartir límites. Se usan los tamaños y dependencias reales, con el reloj y la red simulados de la prueba anterior. No se siguen carriles ni se contabilizan decodificación, GPU o caché HTTP.

| Anticipación | KiB/s por solicitud | Cruces listos de 1.196 | Recorridos completos sin retrasos de 299 | Mayor demora continua | Máximo reservado con residentes |
| --- | ---: | ---: | ---: | ---: | ---: |
| 0 s | 1.024 | 411 (34,4 %) | 11 | 2,83 s | 18,15 MiB |
| 3 s | 1.024 | 1.128 (94,3 %) | 241 | 1,07 s | 20,11 MiB |
| 5 s | 1.024 | 1.147 (95,9 %) | 256 | 1,07 s | 21,95 MiB |
| 3 s | 640 | 484 (40,5 %) | 17 | 4,33 s | 20,11 MiB |

Los 176 recorridos con referencias de edificios ausentes en origen se contabilizan aparte de la disponibilidad de las capas declaradas. No hubo descartes por presupuesto. Aumentar la anticipación a cinco segundos recuperó 19 cruces y dejó 49 tardíos. El siguiente experimento debe separar la base transitable del detalle visual y medir ambas llegadas a distintas velocidades. Estos datos no justifican por sí solos cambiar los valores de producción.

Como control funcional independiente en Chromium con SwiftShader, el laboratorio regional actual cargó los GLB locales de x-11_y-10, x-10_y-10 y x-10_y-9 y volvió por el mismo camino. Se esperó la carga en cada centro. Al salir del mapa, los contadores de geometrías, capas cargadas y bytes GLB reservados volvieron a cero. Queda pendiente validar conducción real a velocidad continua.

## Corredor propuesto por DE para la integración

El archivo `urban-route.json` del artefacto `orchestrated-world-smoke` de la misma ejecución contiene 39 centros conectados desde x-32_y-12 hasta x1_y-9. El ensayo interpola entre centros cada 1/30 s y vuelve por el mismo camino. Las muestras de borde del archivo no son paradas. Los 38 límites por sentido dan 76 cruces en 19,456 km de ida y vuelta.

```sh
REGIONAL_CATALOG=/ruta/al/world.json REGIONAL_ROUTE=/ruta/a/urban-route.json node web/tools/viability-stream.mjs
```

A 115,2 km/h con 1.024 KiB/s por solicitud, se completaron a tiempo 32 de 76 cruces sin predicción y los 76 con tres segundos de anticipación. Pasar a cinco segundos mantuvo los 76 y aumentó la reserva máxima de 16,88 a 19,78 MiB. Con tres segundos y 640 KiB/s, solo 56 de 76 estuvieron listos. La demora continua máxima fue 2,07 s en esa última variante.

Hay 142 referencias ausentes declaradas en origen a lo largo de esos 39 sectores. La prueba mide disponibilidad de capas declaradas con una red simulada. Para habilitar el auto faltan alturas de calzada, datum vertical compatible, colisionadores, accesos de cordón y continuidad de carriles. Los 76 cruces listos no certifican transitabilidad.

## Sprint 13 · Tres idas y vueltas sin reiniciar el gestor

Con el catálogo y el corredor anteriores se hicieron 228 cruces en 58,368 km y 30 min 24 s de reloj virtual. Cada variante mantuvo el mismo gestor, las solicitudes pendientes y los recursos residentes entre vueltas.

```sh
REGIONAL_LAPS=3 REGIONAL_CATALOG=/ruta/al/world.json REGIONAL_ROUTE=/ruta/a/urban-route.json node web/tools/viability-stream.mjs
```

| Anticipación | KiB/s por solicitud | Cruces listos | Pico de GLB residentes y reservados |
| --- | ---: | ---: | ---: |
| 0 s | 1.024 | 96/228 | 15,03 MiB |
| 3 s | 1.024 | 228/228 | 16,88 MiB |
| 5 s | 1.024 | 228/228 | 19,78 MiB |
| 3 s | 640 | 168/228 | 16,88 MiB |

En cada regreso el gestor registró 5.279.120 bytes residentes y reservados. Tras el cierre quedaron cero. Las tres vueltas reprodujeron los mismos resultados porque la velocidad y la latencia son fijas. Los 60 cruces tardíos con el caudal bajo justifican probar una capa mínima de calzada y colisiones antes del detalle. Sigue pendiente medir descargas, decodificación y continuidad física en el navegador.
