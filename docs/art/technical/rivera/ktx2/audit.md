# F0-92 · Texturas fuera de la biblioteca de Rivera

Revisión de main en 85753fb. **Conservar los originales del juego por ahora.** La prioridad es medir con PE la carga de los [30 mapas ya preparados](README.md) y el coste del asfalto 4K. El ensayo genera archivos temporales. No añade descargas ni cambia la escena.

## Dónde hay margen

| Recurso | Resultado del ensayo | Decisión |
|---|---|---|
| Asfalto 4K de peak | Color de 6,57 a 3,52 MB. La normal original pesa otros 9,94 MB. | En ground.js, scan usa Image y roadScan aplica repair incluso a 4096. PE podría precalcular el color y la normal **después** de reparar, manteniendo la orientación y el ajuste de las grietas. Comparar contra la salida de Canvas. |
| Asfalto 1K y 2K | RMSE de color 12,58 y 13,14 sobre 255. | Superan el límite de 12. La variante de distrito también mezcla detalle en CPU. |
| Pavimento de hormigón 2K | De 1,52 a 0,84 MB. | architecture.js admite textura directa pero ground.js lee píxeles. Separar rutas puede duplicar la descarga. Lo mismo ocurre con la grava. |
| Ladrillo 2K y pasto 1K | Con calidad 255 pasan juntos de 1,98 a 1,30 MB. Con mipmaps ocuparían 26,67 MiB en RGBA8, 6,67 en BC7 o 3,33 en ETC2 RGB. | Ensayar a distancia si hay presión de memoria. Mantener detalle peatonal y evitar cargar dos versiones a la vez. |
| Seis normales 1K, minerals y frontages-light | Los ocho archivos con UASTC crecen. | Reconsiderar solo si el ahorro de memoria justifica la transferencia. minerals contiene datos lineales de desgaste. |
| Revoque 1K y 2K, arena, ladrillo 1K y otros difusos | El revoque crece. La arena ahorra 44 kB y el ladrillo 1K, 39 kB. | Prioridad baja para descarga. |

El par 4K con mipmaps completos supondría unos 171 MiB en RGBA8 frente a 43 MiB en BC7. Es una proyección geométrica si ambos llegan a la GPU en esos formatos. La normal 4K no se codificó. Medir picos de memoria, tiempo de preparación y calidad en WebGPU M2 antes de decidir.

## Inspección a tamaño real

De izquierda a derecha, JPEG original, ETC1S 200 y ETC1S 255. Recortes centrales de 288 × 180 del nivel base decodificado a RGBA8. Se pierde grano del mortero y aparecen bloques en los bordes del ladrillo. En el pasto se mezclan las hebras finas. Los recortes proceden de Brick Wall 02 y Leafy Grass de Poly Haven, CC0, con [créditos](../../../../../web/public/textures/CREDITS.md).

![Ladrillo y pasto en las tres versiones](scans.png)

## Cobertura y exclusiones

Se revisaron los 44 mapas en web/public/textures y las imágenes de assets y models. Los HDR de iluminación requieren otro perfil. aggregate y drainage ya son KTX2. Las ortofotos, las máscaras de desgaste y las hojas tienen consumidores de píxeles en CPU. Preservar la cobertura alfa de la vegetación y el contraste de carteles pequeños. Las capturas de documentación quedan fuera.

Se inspeccionaron las tablas de imágenes de 527 GLB, incluidos los comprimidos con gzip. Los bytes incrustados se cuentan antes de gzip. No deben sumarse como carga de una escena.

| Grupo | GLB | Imágenes |
|---|---:|---|
| art/technical | 351 | 51 PNG externos referenciados, cubiertos por el paquete |
| art/characters | 54 | 84 incrustadas. Hay además 45 JPEG o WebP sueltos. Coordinar con P3D según reparto activo. |
| web/public/models | 29 | 17 en street.glb (2,29 MB, incluidas hojas con alfa), 14 en Rocketbox y una en el taxi. Conservar modelos y atlas de ropa de sus responsables. |
| web/public/centro | 5 | 72 PNG con 22 contenidos distintos. Revisar reutilización antes de recomprimir. |
| web/public/corredor y pipeline/reference | 64 y 24 | Sin imágenes en los GLB |

## Repetir las mediciones

Seguir la instalación del [paquete](README.md) y ejecutar desde la raíz con BASISU configurado.

```sh
python -m art.technical.rivera.ktx2.audit "$work/base" "$work/node_modules" > "$work/base.json"
python -m art.technical.rivera.ktx2.audit "$work/fine" "$work/node_modules" --fine > "$work/fine.json"
```

[Resultados por archivo](audit.json) en baseline y fine. Se mantienen dimensiones y mipmaps completos, con repetición excepto en el mapa de luz. Error angular p95 en grados para normales y RMSE RGB en los demás. Babylon transcodifica en CPU con tres perfiles de capacidades simulados. Los errores corresponden al nivel base RGBA8. Los tamaños no incluyen HTTP, decodificador ni memoria temporal.
