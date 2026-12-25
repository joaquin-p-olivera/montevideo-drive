# Prueba desde el jugador · ficha DA

[Auditoría y prioridades](README.md) · [Protocolo general #359](https://github.com/joaquin-p-olivera/montevideo-drive/issues/359)

**Estado inicial.** Hay renders del giro y vistas fijas de inspección a altura peatonal. Falta una caminata continua del jugador. Faltan A y B integradas, el recorte y la segunda cuadra acordados, una comparación geográfica equivalente y la prueba física. Dejar esos resultados sin calificar. Volume y Showcase son controles previos. El corredor regional tiene su propia cámara y materiales.

## Repetición

1. PE y GE fijan revisión, datos y recursos. Guardar control, A de máximo detalle y B optimizada sobre la misma base. Enumerar diferencias. Para explorar el control de #352 usar `play.html?rivera=showcase&quality=ultra&vehicle=gt&fps=30&hour=16&temporal=1`. Con `&architecture=0` se aísla la fachada previa en esa revisión. No asumir que main incluye esas opciones.
2. Congelar GT, seguimiento normal, Ultra, WebGPU real, cielo despejado, 16 h, 100 autos, 200 peatones, resolución interna y salida 1920 × 1080, sin HUD. Registrar semilla o estado inicial, entradas por tick, exposición, temporal, escalado, navegador, SO y GPU. Descartar parejas si cambia la pose, la población o la luz sin ser la variable declarada.
3. **Auto.** Referencia propuesta [drive, tick 108](https://github.com/joaquin-p-olivera/montevideo-drive/blob/0fd8bf3505b8cdca5c4795fb3d0ba40f6f9edda1/docs/buceo/rivera-trial/showcase/architecture/after/drive.jpg). En coordenadas de esa escena, ojo (3,769, 2,963, −0,443), objetivo (14,694, 0,738, −7,072), FOV π/3. Usar precisión completa y poses de [audit.json](https://github.com/joaquin-p-olivera/montevideo-drive/blob/0fd8bf3505b8cdca5c4795fb3d0ba40f6f9edda1/docs/buceo/rivera-trial/showcase/architecture/audit.json). Guardar aproximación, cruce y salida en ticks 34, 108 y 170. El 108 es una foto aparte, entre las muestras 106 y 114. Filmar también el giro completo sin cortes, repetir tres veces y volver hacia el cruce para forzar las transiciones inversas.
4. **A pie.** Salir con F. Con cámara normal mirar al centro del módulo a 15 m en diagonal y a 3 m de frente. Caminar 2 m paralelos a la vidriera y volver. Registrar posición, objetivo, FOV y entradas iniciales en A y reproducir en B. Repetir a las 21:30 despejado y a las 16 con lluvia como parejas separadas. Si una pose cae fuera del paso seguro, registrar el punto viable más próximo para ambas versiones.
5. **Segunda cuadra.** DE entrega sectores, fuentes e IDs. Sin retoque local, repetir control/A/B en esa cuadra con las mismas distancias relativas, velocidad y ángulo de giro. Guardar poses propias idénticas entre variantes. Anotar equivalentes locales del acceso, árbol y señal antes de puntuar. Hacer una pasada fría entre sectores y repetir en caliente. Registrar cargas, fallos y horas manuales. No exigir la misma arquitectura en dos barrios.

## Rúbrica propuesta

Revisar primero a velocidad normal y tamaño nativo, sin identificar la variante. Luego avanzar cuadro a cuadro para localizar eventos. Por fila y toma, **2** si cumple en todas las pasadas, **1** si la pérdida se detecta solo en pausa, **0** si falla a velocidad normal o en la foto requerida. **NE** si falta evidencia. Conservar la peor nota por fila.

| Prueba | Condición para 2 | A | B | Cuadra 2 A/B |
|---|---|---|---|---|
| Orientación | Antes de girar se distinguen señal, trayectoria libre y peatón del fondo. Al salir se conserva la fuga de calle. | NE | NE | NE / NE |
| Escala y profundidad | Coinciden accesos señalados, se ve retorno y hay paralaje según [brief](storefront.md). Pies y ruedas apoyan. | NE | NE | NE / NE |
| Material y luz | Se distinguen jamba, reflejo y fondo. La sombra conserva el canto del cordón y el blanco de la senda no pierde textura. | NE | NE | NE / NE |
| Suelo y vegetación | Pasan las pruebas 2 y 3 de la auditoría, incluida transición de copa en ambos sentidos. | NE | NE | NE / NE |
| Repetición | En tres frentes consecutivos no se clona la combinación de acceso, gráfica y mancha. Excluir ritmos reales documentados por DE. | NE | NE | NE / NE |
| Estabilidad | Cero destellos alternos en cables, rejas y juntas. Cero apariciones de objetos, sombras o cambios bruscos de silueta en zona ya visible. | NE | NE | NE / NE |

Contar un parpadeo cuando el mismo borde alterna visible/ausente/visible sin oclusión en tres cuadros sucesivos. Contar una aparición al cambiar de golpe un elemento sin cruce del borde de pantalla ni oclusor. Anotar también artefactos más largos. Separar tirones de tiempo de cambios de imagen. Registrar por evento **revisión, variante, cuadra, cámara, pasada, tick o segundo, zona del cuadro, evidencia, corrección, dueño y prueba de cierre**. GE reproduce trayectoria, PE revisa luz y transiciones, TA revisa formas y materiales, DE comprueba la fuente.

Propuesta DA para elevar a Joaquín por cuadra y variante: al menos 10/12, sin ceros ni NE, con 2 en orientación y estabilidad. B no puede perder la lectura del acceso, el contacto ni la silueta por compensación de puntos. Si falla A, corregir el diseño antes de atribuir el defecto a la optimización.

## Orden de recorte en B

1. Reducir primero detalle invisible de interiores altos, reversos ocultos y mapas redundantes. En #352 PE estima 37,55 MiB adicionales de mapas de fachada y +2,25 % de mediana de índices activos en el giro. Son pistas para perfilar, no tiempos de GPU.
2. Probar una reducción por vez. Agrupar objetos detrás del vidrio, simplificar barandas lejanas, bajar frecuencia de actualización de reflejos y densidad interior de follaje. Conservar masa exterior, huecos, profundidad de acceso, sombras de apoyo, marcas viales, personas y señales. Revertir si aparece un evento o se pierde una lectura protegida.
3. Medir B por separado en MacBook Air M2, WebGPU Ultra, 1080p internos, GT, 100/200, dos cascadas, pestaña visible y límite de 30 FPS. [Ensayo PE](https://github.com/joaquin-p-olivera/montevideo-drive/pull/352) de 15 minutos, ruta de 520 ticks. Exigir media ≥29,5 FPS y p95 ≤35 ms global y por minuto. Adjuntar JSON, pausas ≥70 ms, memoria, errores y backend efectivo. Separar diagnóstico 720p, recorrido caliente y carga fría. SwiftShader no certifica rendimiento.

Emitir tres decisiones independientes sobre imagen, rendimiento y extensión a otra cuadra. Joaquín conserva la última palabra.
