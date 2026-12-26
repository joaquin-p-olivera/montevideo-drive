# Jacarandá · Estudio de un edificio de ocho plantas

[F0-101 · #478](https://github.com/joaquin-p-olivera/montevideo-drive/issues/478) · [Generador y GLB](../../../../../art/technical/rivera/brick/) · [Perfil original](../apartments/README.md)

Mismo edificio, luz, exposición y cámaras en el visor de apartamentos de Babylon.js. Se aísla el modelo para poder ver el lateral y el portal. Las distancias son horizontales al centro de la fachada. Abrir cada captura para verla a 1600 × 900.

| Vista | Antes · 1be17cb | Después · F0-101 |
|---|---|---|
| Portal a 5 m | ![Portal original](before/entry.jpg) | ![Portal con marquesina y luz cálida precalculada](after/entry.jpg) |
| Desde el auto a 14 m | ![Conducción original](before/drive.jpg) | ![Conducción revisada](after/drive.jpg) |
| Balcones a 9 m | ![Antepechos originales](before/balcony.jpg) | ![Toldos y jardineras](after/balcony.jpg) |
| Frente a 28 m | ![Edificio original](before/street.jpg) | ![Edificio revisado](after/street.jpg) |
| LOD1 a 45 m | ![Intermedio original](before/lod1.jpg) | ![Intermedio revisado](after/lod1.jpg) |
| LOD2 a 85 m | ![Lejano original](before/lod2.jpg) | ![Lejano revisado](after/lod2.jpg) |

## Qué evaluar

- A pie, el marco del portal y el cielorraso de madera separan el acceso del portón. La placa usa una celda libre del atlas. El brillo interior está pintado y no requiere luces dinámicas.
- Desde el auto, mirar el cambio de escala del ladrillo, las juntas de los antepechos y el escurrimiento continuo por la medianera. Cuatro balcones llevan lona con dos profundidades de apertura y otros cuatro tienen jardineras.
- LOD1 conserva la silueta de los toldos y elimina los brazos y las plantas. En LOD2 desaparecen las lonas. Probar la transición en movimiento con PE antes de definir distancias de cambio.

El cuerpo conserva los 10,1 × 22,4 m del perfil brick. La [malla regional de referencia](../apartments/README.md#de-dónde-salen-las-proporciones) orienta las proporciones. El nombre Jacarandá, el uso y el tratamiento del frente son propuestas visuales. Falta validar identidad, pose y materiales con DE y una referencia fotográfica antes de asignarlo a un padrón. Se conserva aparte el frente parcial para edificios con comercio relevado en planta baja.

## Costos por edificio

| Nivel | Triángulos antes → después | GLB en bytes antes → después |
|---|---:|---:|
| LOD0 | 5694 → 7072 | 536.700 → 666.144 |
| LOD1 | 2898 → 3188 | 273.872 → 301.044 |
| LOD2 | 1214 → 1240 | 115.572 → 117.940 |

[Medición original](before/stats.json) y [medición nueva](after/stats.json) en Chromium 156, WebGL y SwiftShader. Un material y una llamada de dibujo en el pase principal para cada nivel, sin contar sombras ni entorno. Queda pendiente medir FPS y memoria en WebGPU sobre la M2.

Los mapas pasan de 1.680.116 a 1.530.786 bytes con entrega mixta. El color ETC1S 2048² ocupa 726.960 bytes. Normal y rugosidad con metalicidad a 1024² conservan PNG porque los candidatos UASTC pesaban más. Con los tres PNG son 3.107.939 bytes. [Mediciones de compresión](../ktx2/metrics.json). El atlas original se comparte entre perfiles. Si se mantienen ambos en memoria, este conjunto suma su costo completo. Separar las claves de caché por familia.

## Reproducción

Desde la raíz, con DejaVu Serif y el [entorno de compresión](../ktx2/README.md) disponible. Regenerar los candidatos y seleccionar los mapas según esa guía si cambian los PNG.

```sh
python -m art.technical.rivera.brick.brick
python -m unittest art.technical.rivera.brick.test_brick
python -m art.technical.rivera.brick.capture "$work/node_modules"
```

Materiales derivados de Brick Wall 02 de Dimitrios Savva y Clay Plaster de Amal Kumar, Poly Haven CC0. [Procedencia de los mapas locales](../../../../../web/public/textures/CREDITS.md). Geometría y lettering generados desde el kit original de TA.
