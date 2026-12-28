# Mundo abierto en Play · Primera integración

Play y el [visor regional](regional-streaming.md) comparten la cola `ResourceWindow`.
Cada uno conserva su propio catálogo, sistema de coordenadas y regla de selección.
El navegador maneja las solicitudes, el montaje, la cancelación y la liberación
de recursos. Los datos de DE siguen versionados por su proceso de publicación.

## Qué se carga hoy

En Buceo, los techos y las marcas viales se descargan en sectores comprimidos.
Al iniciar, Play indexa los límites reales de cada archivo en celdas de 128 m.
Una pieza que cruza un borde se encuentra desde ambos lados y se carga una sola vez.
Al mover el foco se consultan las celdas cercanas y se ordenan por distancia al
rectángulo. Se mantienen los radios de detalle actuales, con 36 m adicionales
de precarga y hasta 65 m para reutilizar lo ya cargado al volver.

Se permiten seis lecturas simultáneas. Una solicitud cancelada cuenta hasta
que termina. Si se recibe una respuesta obsoleta se descarta antes de convertir
sus vértices. Una falla visible impide declarar lista la vista y habilita un
nuevo intento tras tres segundos en la siguiente selección.

El presupuesto de 16 MiB se aplica a los arreglos decodificados de estas dos
capas e incluye reservas pendientes. Se libera primero el margen de retención.
Si la vista y su precarga superan el presupuesto, se mantienen completas y
se informa el exceso en `network.overBudgetBytes`. `decodedAndReservedBytes`
cuenta posiciones, normales, UV, color e índices. Para evaluar la memoria
total hay que medir también la geometría fija, los temporales de descompresión,
las texturas, el heap y los buffers de GPU.

## Siguiente integración por corredor

1. DE entrega un catálogo regional versionado con origen horizontal, referencia
   vertical y dependencias de edificios. Validar ambos orígenes en un límite
   común antes de combinar la grilla EPSG:5382 con las coordenadas de Buceo.
2. GE usa el planificador regional para resolver edificios que pertenecen
   a otra celda y sus capas. Cargar un corredor contiguo y conservar el terreno
   y las colisiones anteriores hasta que el reemplazo esté listo y validado.
3. PE verifica materiales, uniones y sombras en el límite. Retirar la copia
   fija de cada capa migrada para evitar superficies dobles y memoria duplicada.
4. Repetir ida, vuelta, giro rápido y reconexión. Medir memoria al repetir
   el circuito, primera vista y pausas de más de 100 ms en la Mac a 30 FPS.

La cobertura jugable, la física y el tránsito siguen limitados a Buceo.
El índice mantiene los metadatos en memoria. La geometría fija de la ciudad
todavía se carga al inicio. Extender ese archivo a todo Montevideo impediría
que el consumo de memoria dependa solamente del entorno visible.

## Verificación local desde web

```sh
npm run build:babylon
node --test tools/babylon/sectors.test.mjs tools/babylon/streaming.test.mjs tools/test-regional-streaming.mjs
```

El recorrido de 182 posiciones compara los archivos residentes con la distancia
exacta a cada sector publicado. Las pruebas sintéticas con 10.000 entradas
verifican el índice y la liberación al volver. No miden FPS ni cobertura real.
