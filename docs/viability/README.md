# Sprint 12 · Montevideo en el navegador

Mantener el juego en WebGL 2 mientras se evalúa WebGPU en una página independiente. La prioridad es recorrer Montevideo completo a 30 FPS estables con una calidad urbana comparable a GTA IV como referencia. Las misiones y la historia quedan para después de validar el recorrido, la nitidez y la carga de sectores.

## Cómo probar en la Mac

1. Después del despliegue, abrir [la comparación de Buceo](https://joaquin-p-olivera.github.io/montevideo-drive/viabilidad.html) con el juego y otras pestañas 3D cerradas.
2. Elegir **Comparar**. Mantener visible la pestaña. Ambas pasadas recorren Solano López desde la Rambla hacia Asamblea a 1280 × 720 internos. Cada una recorre la ruta en 3 segundos para preparar recursos y luego la mide durante 30 segundos a velocidad normal. La carga inicial queda fuera de la medición.
3. Usar **Copiar resultados** y pegar el texto en el chat. Repetir invirtiendo el orden después de que la máquina vuelva a temperatura similar. No requiere instalar software ni guardar archivos. Si falta WebGPU, se conserva el resultado de WebGL 2.

La escena contiene la geometría de Buceo, una ortofoto compartida, calles, fachadas repetibles y árboles simplificados. Se omiten tráfico, sombras y efectos de Ultra. La comparación usa WebGLRenderer y WebGPURenderer de Three.js. Se comprueba que el segundo use WebGPU y no haya vuelto a WebGL. Se miden intervalos de requestAnimationFrame con el refresco de pantalla como límite. No se pueden extrapolar estos resultados al juego completo.

## Qué guía la próxima decisión

- [Carga de sectores](streaming.md). La ciudad completa necesita una capa transitable que llegue a tiempo aun cuando se retrase el detalle. Los ensayos de red son independientes del recorrido gráfico.
- [Memoria](memory.md). La ortofoto ocupa cerca del 83 % de los bytes estimados de texturas de la escena reducida. Probar fondo liviano y recortes cercanos de alta resolución.
- [Simulación](simulation.md). El costo actual del tránsito en el ensayo aislado es bajo. Antes de migrar más código a Rust, medir consultas de proximidad con alta densidad.
- [Plataformas](engines.md). Decidir una migración solo con equivalencia visual y conducción sostenida en hardware real. Faltan una prueba de 15 minutos con tránsito y efectos, un corredor entre sectores con colisiones y mediciones en la Mac M2.

## Verificación en desarrollo

Con las dependencias de desarrollo de web instaladas, ejecutar desde web:

```sh
npm run build
node --test tools/viability-*.test.mjs tools/test-regional-streaming.mjs
node tools/viability-stream.mjs
node tools/viability-sim.mjs
```

El último comando requiere el kernel de tráfico compilado según [el ensayo de simulación](simulation.md). El bundle del laboratorio se genera aparte y solo se solicita desde viabilidad.html. El juego principal sigue usando su propia escena.
