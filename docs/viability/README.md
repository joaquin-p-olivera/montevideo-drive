# Sprint 13 · ¿Qué detalle cuesta más en Buceo?

El objetivo es recorrer Montevideo completo a 30 FPS estables desde un navegador de escritorio. El laboratorio compara WebGL 2 y WebGPU en el mismo tramo de Solano López desde la Rambla hacia Asamblea. Funciona en una página independiente y mantiene el juego en WebGL 2.

## Cómo probar en la Mac

1. Después del despliegue, abrir [la comparación de Buceo](https://joaquin-p-olivera.github.io/montevideo-drive/viabilidad.html) y verificar que diga **S13**. Cerrar el juego y otras pestañas 3D. Mantener la pestaña visible.
2. Para una primera prueba, elegir **F · Detalle por sector** y pulsar **Comparar**. Ambos motores recorren la misma escena a 1280 × 720 internos. Son 66 segundos más la preparación de recursos.
3. Usar **Copiar resultados** y pegar el texto en el chat. El informe queda en la pestaña hasta repetir o salir. Si falta un motor, la tabla indica N/D y se conserva el otro. No se necesita instalar software ni guardar archivos.
4. Elegir **Comparación completa** para localizar la primera caída. Se alternan los dos motores en cada etapa, en 12 pasadas de 33 segundos (6 min 36 s más las cargas). Para controlar el efecto del orden, dejar enfriar la máquina y repetir con el otro motor primero.
5. Elegir **Estabilidad · 15 min** para repetir F en un solo motor durante 30 vueltas. Comparar las primeras cinco vueltas con las últimas cinco. Revisar los intervalos entre cuadros, los tirones y los contadores de recursos. Cancelar u ocultar la pestaña interrumpe la medición y conserva las pasadas ya terminadas.

## Etapas acumulativas

Las metas sirven para decidir qué etapa investigar. Los valores medidos dependen del equipo, el navegador y el refresco de la pantalla.

| Etapa | Qué incorpora | Meta de FPS |
| --- | --- | ---: |
| A | Escena reducida del Sprint 12 con ortofoto, calles, edificios y árboles simples | 60 |
| B | Relieve del revoque, vidrios, marcos y balcones en 249 paños de fachada | 60 |
| C | 162 árboles detallados, 104 autos estacionados, 12 en movimiento y 60 peatones con trayectorias programadas | 50 |
| D | Luz solar, sombra dinámica de 1024 × 1024 y oclusión de contacto precalculada sobre el suelo | 40 |
| E | 176 vidrieras, reflejo con una captura fija del entorno y filtro de enfoque | 35 |
| F | Faroles y contenedores de Buceo que se crean y liberan por proximidad | 30 |

El laboratorio excluye la simulación interactiva, las misiones, el límite Eco y parte de los efectos de Ultra. La captura de E queda fija al iniciar cada pasada. F usa datos locales ya descargados, con un máximo de nueve celdas de 128 m y 1 MiB de geometría por celda. La [prueba regional](streaming.md) evalúa por separado el gestor de sectores de 256 m y la anticipación de descargas.

## Interpretar los datos

- **Referencia de la MacBook Air M2 de 16 GB**. En S12 las cuatro pasadas de A dieron 60 FPS, p95 de 17,4 y 17,3 ms en WebGL 2 y de 17,2 y 17,1 ms en WebGPU. Ningún intervalo superó 35 ms. El límite de refresco impide elegir motor con esa prueba.
- **Fluidez**. Después de preparar la ruta durante tres segundos a velocidad acelerada, cada vuelta mide 30 segundos normales. El p95 indica el tiempo que no superó el 95 % de los intervalos entre cuadros. Para 30 FPS, cada cuadro dispone de 33,3 ms. Revisar también el p99, el porcentaje por encima de 35 ms y los tirones de 70 ms o más. Un buen promedio puede ocultar pausas.
- **GPU**. El laboratorio intenta medir uno de cada cinco cuadros si no hay otra consulta pendiente. WebGL mide tiempo transcurrido y WebGPU suma pasadas de renderizado. Comparar cambios dentro de cada motor. Si no hay muestras válidas, los tiempos quedan en null. Los intervalos de pantalla siguen disponibles. La prueba no lee temperatura ni consumo.
- **Memoria**. La escena se inventaría al inicio. Los bytes son estimaciones de geometría y texturas, sin incluir los destinos internos de sombras y posprocesado. Los contadores de sectores incluyen la preparación. En el modo largo, cada vuelta registra también las geometrías y texturas informadas por Three.js. El ensayo automatizado de mobiliario alcanzó 2,64 MiB sin omisiones durante 30 vueltas virtuales y liberó todas las celdas al cerrar.

Antes de migrar de motor hay que contrastar la calidad de imagen y medir conducción sostenida con sectores transitables en el equipo real. Ver [plataformas](engines.md), [memoria](memory.md) y [simulación](simulation.md).

## Verificación en desarrollo

Desde web con el entorno de desarrollo instalado, ejecutar

```sh
npm run build
node --test tools/viability-*.test.mjs tools/test-regional-streaming.mjs
node tools/viability-stream.mjs
node tools/viability-sim.mjs
python3 tools/viability-smoke.py
```

El ensayo de simulación requiere el kernel de tráfico compilado. La prueba de navegador requiere Playwright, Pillow y Chromium con SwiftShader. Se puede indicar el ejecutable con CHROMIUM_PATH. El reloj acelerado sirve para comprobar las doce pasadas, la equivalencia del inventario y el comportamiento si falta WebGPU. Usar el navegador real sin automatización para medir rendimiento.
