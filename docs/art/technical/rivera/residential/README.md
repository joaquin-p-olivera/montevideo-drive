# Rivera · Revoque y torre con retiros

[F0-103 · #480](https://github.com/joaquin-p-olivera/montevideo-drive/issues/480) · [Fuentes y seis GLB](../../../../../art/technical/rivera/residential/) · [Jacarandá · ocho plantas](../brick/README.md)

Continuación de [#479](https://github.com/joaquin-p-olivera/montevideo-drive/pull/479) sobre los otros dos perfiles de [F0-87](../apartments/README.md). Los nombres son ficticios. Las dimensiones derivan de mallas regionales. Faltan referencias de fachada verificadas para atribuir materiales, uso o nombre a un padrón. Se conservan aparte los frentes parciales y todos los modelos originales.

Las cámaras, iluminación, resolución y exposición son idénticas en cada par. Visor aislado de Babylon.js en Chromium 156, WebGL con SwiftShader, 1600 × 900. Distancias horizontales al punto de mira. Abrir cada imagen para verla a tamaño completo.

## Las Acacias · cuatro plantas

Cuerpo de 8,8 × 12,8 m. Revoque ocre con pérdida de pintura, escurrimientos continuos sobre la medianera y acceso de azulejo verde. Se conservan las rejas y la posición de los vanos. Las jardineras alternan de lado. El primer balcón tiene lona de franjas terracota.

| Vista | Antes · f2ef648 | Después · F0-103 |
|---|---|---|
| Portal a 5 m | ![Portal original](plaster/before/entry.jpg) | ![Portal revisado](plaster/after/entry.jpg) |
| Balcones a 7 m | ![Balcones original](plaster/before/balcony.jpg) | ![Balcones revisado](plaster/after/balcony.jpg) |
| Conducción a 12 m | ![Conducción original](plaster/before/drive.jpg) | ![Conducción revisado](plaster/after/drive.jpg) |
| Frente a 16 m | ![Frente original](plaster/before/street.jpg) | ![Frente revisado](plaster/after/street.jpg) |
| LOD1 a 32 m | ![LOD1 original](plaster/before/lod1.jpg) | ![LOD1 revisado](plaster/after/lod1.jpg) |
| LOD2 a 65 m | ![LOD2 original](plaster/before/lod2.jpg) | ![LOD2 revisado](plaster/after/lod2.jpg) |

Mediciones de Babylon [antes](plaster/before/stats.json) y [después](plaster/after/stats.json).

## Brisas · doce plantas

Cuerpo de 21,4 × 29,1 m. Los dos retiros conservan su profundidad. Vidrio ahumado con juntas y perfil inferior, columnas con listones de madera y un portal con luz precalculada. Las lonas se limitan a un vano por balcón para dejar libres los parasoles verticales.

| Vista | Antes · f2ef648 | Después · F0-103 |
|---|---|---|
| Portal a 6 m | ![Portal original](terrace/before/entry.jpg) | ![Portal revisado](terrace/after/entry.jpg) |
| Balcones a 10 m | ![Balcones original](terrace/before/balcony.jpg) | ![Balcones revisado](terrace/after/balcony.jpg) |
| Conducción a 20 m | ![Conducción original](terrace/before/drive.jpg) | ![Conducción revisado](terrace/after/drive.jpg) |
| Frente a 44 m | ![Frente original](terrace/before/street.jpg) | ![Frente revisado](terrace/after/street.jpg) |
| LOD1 a 55 m | ![LOD1 original](terrace/before/lod1.jpg) | ![LOD1 revisado](terrace/after/lod1.jpg) |
| LOD2 a 95 m | ![LOD2 original](terrace/before/lod2.jpg) | ![LOD2 revisado](terrace/after/lod2.jpg) |

Mediciones de Babylon [antes](terrace/before/stats.json) y [después](terrace/after/stats.json).

## Costos

| Perfil | LOD | Triángulos antes → después | GLB en bytes antes → después |
|---|---|---:|---:|
| Las Acacias | 0 | 3828 → 4748 | 361.296 → 447.688 |
| | 1 | 1404 → 1544 | 133.436 → 146.504 |
| | 2 | 560 → 574 | 54.096 → 55.336 |
| Brisas | 0 | 15.678 → 17.308 | 1.475.200 → 1.628.332 |
| | 1 | 8250 → 8684 | 776.964 → 817.672 |
| | 2 | 3210 → 3224 | 303.196 → 304.440 |

Un material y una llamada de dibujo por edificio en el pase principal, sin sombras ni entorno. Los brazos de los toldos y las jardineras se retiran en LOD1. LOD2 conserva la marquesina y simplifica los balcones sin lonas. Medir las transiciones en movimiento con PE y el costo integrado en M2 antes de elegir distancias. El brillo del hall es parte del color, sin luces dinámicas.

- Los dos perfiles comparten **1.551.355 bytes** de texturas, frente a 1.680.116 del conjunto base. El atlas de Jacarandá sigue separado. Si se mantienen los tres edificios de detalle, los dos atlas suman 3.082.141 bytes. Identificar la familia en la caché y compartir los mapas entre variantes y niveles.
- Color 2048² ETC1S de 699.891 bytes. Normales y rugosidad con metalicidad a 1024² en PNG, de 578.378 y 273.086 bytes. Los candidatos UASTC eran mayores. El conjunto con respaldo íntegro en PNG ocupa 2.984.563 bytes. [Mediciones de compresión](../ktx2/metrics.json).

## Reproducción

Desde la raíz, con DejaVu Serif, DejaVu Sans y el [entorno de compresión](../ktx2/README.md). Si cambian los PNG, ejecutar encode y select_maps según esa guía antes de capturar.

```sh
python -m art.technical.rivera.residential.residential
python -m unittest art.technical.rivera.residential.test_residential art.technical.rivera.brick.test_brick
python -m art.technical.rivera.residential.capture "$work/node_modules"
```

Geometría y gráficos originales derivados de los generadores de TA. Grano y relieve de Clay Plaster, Amal Kumar, Poly Haven CC0. [Procedencia de los mapas locales](../../../../../web/public/textures/CREDITS.md).
