# S18 · Consultas de proximidad peatonal

En Buceo, cada paso de tráfico precede al de peatones. La cámara ya filtra las poses visibles y a más de 250 m se omite la animación de marcha. Incluso detrás de la cámara cada persona sigue avanzando y comprobando si hay vehículos en su trayectoria. Con 100 autos y 200 personas el recorrido directo llega a 20.000 pares por paso, sin contar al jugador.

## Cambio

A partir de 32 personas y 24 autos, el grupo reconstruye un índice de franjas de 32 m de ancho sobre el eje este tras cada paso de tráfico. Para una consulta sobre la vereda, un auto solo puede ser candidato si la separación en el eje este es como máximo `(|v| + 2) × 1,8 + radio + 1` metros. Es el descarte inicial del cálculo original, también en reversa. Cada auto se registra en todas las franjas que interceptan ese alcance, con un metro adicional de margen. Las 64 franjas se reutilizan cada 2.048 m. La coincidencia entre franjas lejanas puede agregar comprobaciones, nunca quitar una válida.

Cada consulta sigue verificando la trayectoria relativa y el rectángulo orientado de los vehículos candidatos en el mismo orden. El jugador se comprueba primero. Las consultas para entrar en un cruce marcado usan la lista completa porque pueden necesitar más de 1,8 s de anticipación. En los perfiles pequeños o ante alcances excepcionales se mantiene el barrido original. Si todos los vehículos están en una misma franja la reducción puede desaparecer.

## Verificación

Ejecutar desde `web/` con las dependencias instaladas.

```sh
node --test tools/pedestrian-*.test.mjs tools/s18-distance.test.mjs
node tools/s18-distance.mjs
```

Se comparan 24.000 respuestas frente al barrido completo, incluidos buses, giros, reversa, bordes de franja y coordenadas negativas. Hay pruebas de cambio de posición entre pasos, jugador, cruces largos y peatones fuera de cámara.

El microbenchmark usa la red de Buceo con 100 sedanes, 200 caminantes sobre las veredas originales y el jugador oculto. Tras un paso de tráfico conserva las posiciones con delta cero y excluye las poses visibles. Se alterna el orden entre barrido completo e índice, incluida su reconstrucción. Tras tres pares de calentamiento se toma la mediana de 13 lotes de 250 actualizaciones por variante.

| Referencia de desarrollo · Linux, Node 24.22.3 | µs por actualización |
| --- | ---: |
| Barrido completo | 337,6 |
| Índice por alcance | 61,0 |

Esta reducción de aproximadamente 82 % corresponde a la actualización peatonal de ese estado fijo. La carga del equipo y la distribución espacial influyen en los tiempos. Para medir movimiento, vehículos variados y el costo conjunto usá el [ensayo de simulación](s18-simulation.md). El rendimiento gráfico y la temperatura de la M2 requieren una prueba en el dispositivo.
