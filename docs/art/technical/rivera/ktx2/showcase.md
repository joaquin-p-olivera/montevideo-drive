# F0-96 · Pruebas de integración para PE

[Seguimiento #468](https://github.com/joaquin-p-olivera/montevideo-drive/issues/468) · main 4778483 · [Showcase 99c10bf](https://github.com/joaquin-p-olivera/montevideo-drive/tree/99c10bf26e724a784fbf1bbd86165396bcf2e7b7)

Ver [F0-108](../integration/ktx2/README.md) para activar el paquete opcional en el juego y comparar capturas.

## Publicar por modelo

Los 30 KTX2 de #463 quedan disponibles para toda la biblioteca. Al cruzar la lista de publicación de #466 con las imágenes de los GLB, aparecen **12 KTX2 y 8 PNG** en 54 GLB de tres niveles. Los 12 cubren color de apartamentos, interiores y comercios, corteza y dos mapas por familia de balcones, contenedores, entradas y ventanas. Se conservan los 20 PNG como respaldo. La suma de texturas únicas para un lector compatible baja de 9.870.279 a 5.521.999 bytes (44,1 %). Son archivos publicados potencialmente utilizables, sin contar modelos, decodificador ni cachés. La descarga efectiva depende del recorrido.

Ejecutar desde la raíz con el código de TA y la carpeta de fuentes de PE. La variable pe apunta a un checkout con block-assets.js de #466. El ejemplo replica las tres excepciones de la raíz de web/tools/babylon/build.mjs en esa revisión. En producción conviene obtener la lista del propio build.

```sh
pe=/ruta/al/checkout-de-PE
out=$(mktemp -d)
node --input-type=module - "$pe" <<'JS' > "$out/models.json"
import { pathToFileURL } from 'node:url';
const { blockAssets } = await import(pathToFileURL(process.argv[2] + '/web/src/rivera-lab/block-assets.js'));
const assets = { ...blockAssets, '': ['coffee', 'books', 'open-coffee'] };
console.log(JSON.stringify(Object.entries(assets).flatMap(([family, names]) =>
  names.flatMap(name => [0, 1, 2].map(i => [family, name + '-' + i + '.glb'].filter(Boolean).join('/'))))));
JS
python -m art.technical.rivera.ktx2.subset "$pe/art/technical/rivera" "$out/solano" < "$out/models.json"
```

El exportador recibe GLB originales, comprueba cada PNG seleccionado contra el manifiesto y agrega KHR_texture_basisu opcional. Publicar solo si terminó correctamente. La validación de #466 admite únicamente URI PNG. Mantenerla para fuentes y copiar la salida completa en un directorio alternativo después de validar. No pasar las variantes de nuevo por ese filtro. Conservar las rutas relativas y servir image/ktx2. Inicializar el [decodificador local](README.md) antes de importar. Si falla, volver al directorio original. En la pestaña de red verificar que una carga exitosa evite pedir el PNG del mismo mapa.

## Asfalto 4096²

Se usó Chromium con las funciones layer, pixels y repair de ground.js sobre los dos [escaneos CC0 de Rob Tuytel](../../../../../web/public/textures/CREDITS.md). Se conserva la orientación de Canvas antes de la subida. El ensayo usa 13 niveles por mapa, repetición, ETC1S q200 en sRGB y UASTC nivel 1 con Zstandard sin RDO para la normal lineal renormalizada en los mipmaps. [Datos de Babylon](peak.json).

| Mapa | JPEG original | KTX2 reparado | Error frente a Canvas reparado |
|---|---:|---:|---:|
| Color | 6.566.922 B | 3.510.103 B | RMSE RGB 10,931 / 255 |
| Normal | 9.938.661 B | 19.331.971 B | p95 angular 6,04° |

Izquierda, salida de Canvas. Derecha, decodificación RGBA8 del nivel base. Recorte de 320 × 154 en (350, 2000) dentro de la franja reparada. Aunque los errores pasan los umbrales del kit, se ven bloques en el árido fino.

![Color y normal del asfalto reparado](peak.png)

**Probar primero solo el color.** Con la normal JPEG actual, el par pasa de 16,51 a 13,45 MB. Si el color termina en BC7 y la normal en RGBA8, el contenido con mipmaps pasaría de 170,67 a 106,67 MiB. Ambos mapas en BC7 ocuparían 42,67 MiB pero exigirían 22,84 MB de archivos. Son estimaciones de bloques, sin asignaciones auxiliares ni mediciones en M2. No publicar por defecto las variantes experimentales.

Para regenerar en un directorio vacío, usar la instalación de [F0-92](README.md), con BASISU absoluto y Chromium local.

```sh
python -m art.technical.rivera.ktx2.asphalt "$work/peak" "$work/node_modules" > "$work/peak.json"
```

## Controles propuestos a PE

1. Dejar el control PNG y JPEG de #466. Comparar primero solo los GLB mixtos con el mismo recorrido GT y a pie, cámara, hora, exposición y calidad. Revisar cristales, follaje, transiciones y materiales lineales.
2. En una segunda prueba, solo en la rama high y peak de 4096, cargar color.ktx2 directamente y omitir scan y repair para el color. Mantener la normal original con repair, el campo de desgaste, grietas y pintura. No cambiar las rutas de 1K y 2K.
3. Comprobar la coincidencia del relieve con el color. La ruta DynamicTexture usa update(true). Verificar la inversión vertical de la textura comprimida y compensar una sola vez si corresponde. Mantener repetición de 3 m y anisotropía 8. Revisar costuras y grano con luz rasante.
4. Medir en WebGPU M2 a 1080p, Alta y Ultra, caché fría y caliente, formato final, bytes, memoria máxima y tiempos de cuadro p50 y p95. Comparar con el presupuesto de 33,3 ms y volver al control ante degradación.
