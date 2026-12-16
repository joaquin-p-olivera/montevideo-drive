# Memoria de la escena de Buceo

La ortofoto es el primer recurso que conviene dividir por sectores. La imagen de producción pesa 5,39 MiB en disco y requiere **77,58 MiB** si se mantiene en RGBA8 con todos los niveles de detalle. El suelo y los techos comparten esa textura. Repetirla en cada sector desperdiciaría memoria.

En la escena reducida del laboratorio, `populate` con los vectores de Buceo y las dimensiones de las cinco texturas produjo 10 geometrías, 1.115.890 triángulos de inventario, 42,23 MiB de atributos e índices y 93,66 MiB de texturas. La ortofoto representa el **82,8 % de los bytes de textura** de esta escena. Es un cálculo local con Node, reproducible sin GPU usando imágenes simuladas de 4096 × 3724, tres de 1024 × 1024 y una de 128 × 128. La versión Ultra jugable incorpora otros materiales y efectos.

## Inventario de partida

Cálculos sobre `web/public` en la revisión `817f02b`. Un MiB equivale a 1.048.576 bytes. El tamaño en disco puede diferir de la descarga HTTP comprimida.

| Recurso | Archivo | Estimación y alcance |
| --- | ---: | --- |
| `assets/ortho.jpg`, 4096 × 3724 | 5.652.040 bytes | 81.349.916 bytes de textura RGBA8 con mipmaps |
| La misma imagen a 2048 × 1862, hipótesis | Sin generar | 19,39 MiB con mipmaps, ahorro estimado de 58,19 MiB a costa de detalle |
| `assets/city.b64.txt` | 12.621.504 bytes | 9.466.128 bytes binarios tras Base64 y otros 10.365.440 bytes en vectores Float32 descomprimidos |
| 25 PNG y JPEG de `textures/` | 5.801.422 bytes | 149,33 MiB si todos se subieran una vez en RGBA8 con mipmaps. Excluye KTX2 y depende de los materiales activos |

Para verificar la geometría, `decodeCity` en `web/src/data.js` conserva vistas del búfer binario original y genera un Float32Array por cada entrada `u16q` de `assets/city.json`. El costo de esos nuevos vectores es cuatro veces la suma de sus campos `count`. Los 18,91 MiB resultantes describen memoria de los datos fuente. Sumarlos al inventario de geometría puede contar dos veces algunos atributos.

## Cómo leer la medición

`sceneBudget(scene)` recorre los objetos de la escena. Conviene tomar la muestra una vez resueltas las imágenes y fuera del intervalo cronometrado. Para reproducir las verificaciones, ejecutar `node --test tools/viability-memory.test.mjs` desde `web/`.

- `geometryBytes` cuenta índices, atributos, matrices y colores de instancias por identidad de búfer Three.js. Los atributos intercalados comparten almacenamiento. El conteo incluye la capacidad reservada aunque solo se usen algunas instancias.
- `textureBytes` cuenta cada objeto de textura una vez. Incluye los mapas de material, los uniformes de textura directos o en listas, el entorno y el fondo. Cada nivel usa su formato y tipo. Las dimensiones se dividen por dos redondeando hacia abajo hasta llegar a 1 × 1 para una cadena automática 2D. Una textura aún sin dimensiones o con formato desconocido aumenta `unknownTextures` y queda fuera de los bytes.
- `triangles` cuenta una vez cada malla por instancia activa y respeta su rango de dibujo. Incluye mallas fuera de cámara. Las pasadas de sombras y reflejos, el recorte por visibilidad y los grupos de material pueden cambiar el trabajo real de un cuadro.

Es un inventario estimado. El navegador puede compartir o copiar recursos entre texturas clonadas. Quedan fuera los búferes de pantalla, la profundidad, las sombras internas, el posprocesado, las cachés del controlador y las copias de imágenes en CPU. Se debe medir el rendimiento por separado.

## Siguiente prueba

1. Conservar una ortofoto de baja resolución para el fondo y precargar solo los recortes de alta resolución vecinos al vehículo. Comparar pavimento, techos y costuras desde las mismas cámaras.
2. Evaluar una versión KTX2 frente a JPEG midiendo por separado descarga, transcodificación y formato final en cada backend. Una conversión a RGBA8 puede anular el ahorro de memoria.
3. Registrar el inventario al entrar y salir de cada sector y al repetir el recorrido. Comprobar que se estabilice, liberar texturas compartidas al salir su último usuario y revisar también los contadores del renderizador para detectar recursos sin liberar. El presupuesto de archivos GLB del laboratorio regional cubre otra parte del costo.
