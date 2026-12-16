# Sprint 12 · Motor para Montevideo completo

**Recomendamos mantener Three.js con WebGL 2 en producción** y evaluar WebGPU en paralelo. El primer hito es conducir entre sectores de Montevideo a escala 1:1 desde un enlace en PC o Mac, sin instalar aplicaciones ni descargar archivos manualmente. El navegador deberá obtener los recursos a medida que se necesitan. Priorizamos 30 FPS sostenidos y calidad urbana cercana a GTA IV como referencia visual. Historia y misiones pueden esperar.

## Opciones y costo de migración

| Opción | Costo relativo | Qué se conserva y qué falta |
| --- | --- | --- |
| Three.js con WebGL 2 | Bajo | Conserva la conducción, las fachadas, las sombras, los reflejos y la interfaz. Falta integrar la carga regional y mantener acotado el trabajo por cuadro. |
| [Three.js con WebGPU](https://threejs.org/manual/en/webgpurenderer) | Medio a alto | Conserva geometrías, datos, lógica de juego y simulación. Hay que adaptar materiales personalizados y posprocesado, comprobar la disponibilidad en cada navegador y sostener la vía WebGL 2. |
| [Godot 4 para web](https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_web.html) | Alto | Permite jugar por enlace mediante WebAssembly y el renderizador Compatibility con WebGL 2. Se pueden importar GLB y reutilizar la generación de datos. Habría que adaptar el gestor de sectores, los materiales, la física y la interfaz. Una prueba nativa no valida esta exportación. |
| [Unreal Engine con Pixel Streaming](https://dev.epicgames.com/documentation/en-us/unreal-engine/overview-of-pixel-streaming-in-unreal-engine) | Muy alto y recurrente | Permite jugar por navegador si un servidor ejecuta el juego y transmite video. Reutiliza los datos geográficos y modelos. Requiere rehacer la integración, financiar GPU remota y validar latencia y ancho de banda por sesión. Queda fuera del objetivo actual de ejecución local. |

En la base `817f02b`, 28 archivos de `web/src` mencionan `onBeforeCompile` o `ShaderMaterial`. Cada archivo puede incluir varios efectos o limitarse a referenciarlos. El [ensayo de Solano](../solano/lab/README.md) ya mostró que un tinte aplicado con GLSL se perdía al cambiar de renderizador y pudo recuperarse con TSL, el lenguaje de materiales de Three.js.

## Pruebas que determinan la decisión

1. **Comparar los renderizadores.** Repetir tres pares de recorridos de 30 segundos en la MacBook Air M2, alternando el orden, con la misma resolución interna y cámara. Confirmar el backend efectivo porque Three.js puede recurrir automáticamente a WebGL 2. Comparar la mediana del p95 y los tirones de al menos 70 ms. Si ambos alcanzan el límite de refresco, el resultado es inconcluso. Los intervalos entre cuadros tampoco miden consumo eléctrico.
2. **Comprobar continuidad.** Conectar el [gestor regional](../../web/src/world/streaming.mjs) al auto en un corredor real. A 120 km/h se recorren 100 m en los tres segundos de anticipación predeterminados. Probar cruces, giros y retornos con caché fría y caliente. Verificar colisiones antes de entrar, texturas legibles, ausencia de huecos y memoria estable tras varias vueltas. El límite de 32 MiB de archivos GLB deja fuera el costo de decodificar y subir recursos a la GPU.
3. **Validar la escena integrada.** Antes de migrar, repetir 15 minutos de conducción en hardware físico con tránsito, peatones, sombras y reflejos, a 1280 × 720 internos como mínimo. Con límite de 30 FPS proponemos una media de al menos 29,5 FPS y un p95 de hasta 35 ms. Revisar capturas equivalentes de día, noche y lluvia con PE. El circuito reducido del laboratorio no certifica la calidad de Ultra ni la cobertura de toda la ciudad.

Avanzar con WebGPU si mantiene el detalle y mejora la estabilidad de forma repetible en la escena integrada. Si los tirones coinciden con carga o decodificación, resolver primero esas pausas con Data Engineering antes de invertir en otro motor.
