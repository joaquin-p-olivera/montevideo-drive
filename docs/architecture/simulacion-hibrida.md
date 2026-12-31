# Play · Babylon.js y simulación progresiva en Rust/WASM

**Decisión para v6.2 (`21d8c0f9`).** Babylon.js conserva escena, cámara y render. JavaScript coordina el cuadro, los controles y las llamadas entre sistemas. La lógica intensiva de simulación, física, tráfico y NPC migrará progresivamente a Rust compilado a WebAssembly. Se migra una operación medible por vez, preferentemente por lotes y con datos residentes. La prioridad actual es mantener nitidez y 30 FPS estables.

[Play](../../web/src/traffic-kernel.mjs) ya exige `traffic.wasm`. Si falla la carga o el ABI, informa el error. [Rust](../../simulation/traffic.rs) calcula líderes, decisiones de avance, espacio de salida y selección de giros. [Tráfico JS](../../web/src/traffic.js) prepara restricciones, aplica las decisiones en orden y confirma o revierte movimientos ante contactos. Siguen en JS las consultas de calzada, el ajuste de ruedas, los contactos rectangulares y la búsqueda de vecinos evaluados abajo.

## Qué falta medir en el Mac

En v5 (`4113d391`), WebGPU limitado a 30 FPS promedió **29,72 FPS en 378 s**. Hubo 210 intervalos superiores a 50 ms, dos superiores a 100 ms en modo ómnibus. La fase de simulación medida desde JS rondó 1 ms de media e incluye llamadas WASM. La media no explica los picos. `gpuScene: null` indica ausencia de medición utilizable. Se desconoce el tiempo de GPU.

Antes de migrar, correlacionar en M2 los callbacks recibidos y filtrados, el intervalo presentado, los pasos físicos, la simulación, la carga de sectores y el envío de render. Separar conducción con escena residente de cambios de vista y arranque. Registrar tiempo GPU solo con contador válido. Comparar nitidez en el mismo recorrido y cámara. El presupuesto a 30 FPS es 33,33 ms por cuadro.

## Evidencia y orden de reevaluación

Todos los prototipos quedan **HOLD, fuera de Play**. CPU Linux compartida, Node 24.22.3, base v4 `f9bfe46420397845732ffcf912a29f88617d4ce4`. Las flechas comparan JS con la variante WASM de cada fase. Son ensayos independientes, sin rasterización.

| Orden | Fase medida | Resultado y condición para retomar |
| --- | --- | --- |
| 1 | Vecinos de reservas, 120 Hz | Con 150 autos, p99 del paso completo 21,54 → 12,45 ms. Con 60, 8,61 → 12,70 ms y p99 de reservas 0,63 → 2,00 ms. En esos casos, reservas ocupó menos de la mitad de cada paso del 1 % más lento. Con 1000 sintéticos, p99 solo de reservas 40,24 → 2,93 ms. |
| 2 | Índice persistente de calzada, 100 autos a 60 Hz | Tras 60 pasos, p95 de conducción y población 6,69 → 7,42 ms y p99 10,28 → 12,07 ms. Paridad en 732 381 consultas. Reconstruir cuatro copias costó 405,59 ms de mediana y 48,31 MiB. Comparar un índice compacto JS y recambio incremental antes de duplicar terreno. |
| 3 | NPC y consultas espaciales | Perfil JS de peligros peatonales, 34–149 µs de mediana según población. Priorizar si crece la densidad. En 384 000 pasos individuales no se observó recálculo de ruta que justifique migrar la búsqueda de caminos. |
| 4 | Contacto rectangular por ejes separadores (SAT) | Al cambiar población, 155 candidatos para 60 autos. Reinicio, selección y publicación en régimen, mediana 147 → 140 µs y p99 1002 → 1188 µs. En marcha hubo como máximo dos candidatos por reserva en la ruta medida. Agrupar entre confirmaciones rompería el orden. |
| 5 | Ruedas, GT seco con 60 autos | Consulta, ajuste y copia a búfer, medianas de 47,1 µs en JS original, 40,3 en JS por lote y 41,2 en WASM por lote. Preparar alturas tomó 37,5 µs. El ensayo excluye física posterior y matrices. Revisar primero la calzada. |

## Condiciones para activar un módulo nuevo

1. **Paridad.** Comparar con JS a 30/60/120 Hz, semillas y entradas idénticas, poblaciones nuevas de 60/100, 100/200 y 150/300 autos/peatones. Verificar identidad, orden, empates, buses, reinicios, reservas, primer impacto y bordes de sector. Documentar tolerancias numéricas sin cambiar decisiones.
2. **Coste completo.** Alternar A/B y B/A en procesos limpios. Separar descarga, compilación, instancia, primer uso y calentamiento. Medir selección, empaquetado, copias, ejecución, aplicación y paso total. Registrar memoria, asignaciones, GC, p50/p95/p99, máximos y cuadros sobre presupuesto sin eliminar picos.
3. **Aceptación.** Exigir ganancia repetible del paso total sin deterioro de colas, arranque ni estabilidad en la carga actual. Confirmar en Play M2 con igual límite, resolución, calidad, población y frecuencia física. Mantener el experimento desactivado y el camino JS verificable ante fallo o exceso de capacidad. Exigir revisión independiente antes de integrar.

## Reproducción

[Experimento SAT remoto y comandos](https://github.com/joaquin-p-olivera/montevideo-drive/tree/21389ccff8d04130a230b30cbbd11ef5c32c9491/web/tools/contact-sat) en `experiment/dot-contact-wasm`. El ensayo de fase completa se conserva aparte. Calzada local `9e0bbe1ed6eb77feaf1023e9bc974a9162063d91` en `road.bundle`, directorio `simulation/experiments/road-sampler`.

Archivo local de GE `GE-Rust-HOLD-v4.zip`, SHA-256 `80562f4089e367582b69ccdbb112eb4603cef789f7a9710325608e31377ab13b`. Requiere acceso al archivo, dependencias web, recursos v4, tráfico compilado y Rust 1.101.0 con destino `wasm32-unknown-unknown`. Ejecutar `sha256sum -c SHA256SUMS` al extraer. Descomprimir cada ZIP por separado y seguir su README para preparar las rutas y compilar.

| Archivo local | Comandos de referencia |
| --- | --- |
| `GE-neighbors-reset-v4.zip` | `sh build.sh && node check.mjs && sh run.sh && sh scale.sh` |
| `GE-road-sampler-branch.zip` | `git bundle list-heads road.bundle` y, en el laboratorio extraído según README, `node check.mjs && node live.mjs` |
| `GE-reset-NPC-v4.zip` | `node npc.mjs && python3 summary.py`. SHA-256 fuera del manifiesto, `80b062fb60a7dc5976849030011815ebe4fca57706bb712151d2dbc5da66fb47` |
| `GE-contact-phase.zip` | Desde el checkout SAT, `node "$D/phase.mjs" "$D/contact.wasm" "$D/a.json"` y repetir con `"$D/b.json" --reverse` |
| `GE-wheel-contact-v4.zip` | `node collect.mjs && node bench.mjs a.json && node bench.mjs b.json --reverse && python3 analyze.py` |
