# Rivera · Revisión de materiales de la biblioteca

[F0-89](https://github.com/joaquin-p-olivera/montevideo-drive/issues/455) · [Fuentes](../../../../../art/technical/rivera/finishes/) · [Inventario de 351 GLB](inventory.json) · [Mediciones en Babylon](scenes.json)

Tomé como referencia de acabado la [segunda versión de los apartamentos](../apartments/README.md). Revisé las capturas existentes de las 21 familias y medí todos los GLB. Actualicé 156 modelos de ocho familias. Los 195 restantes conservan sus materiales.

## Comparación desde la calle

Cada pareja usa el mismo visor, geometría, cámara, exposición y luz. A la izquierda se cargaron los archivos de c108cdd. A la derecha se cargaron los archivos de esta revisión. Abrir cada captura a tamaño completo para ver las juntas.

| Antes | Ahora |
|---|---|
| ![Portón inicial](gate-before.jpg) | ![Pilares con hiladas a escala](gate-after.jpg) |
| ![Muro inicial](brick-before.jpg) | ![Ladrillo y coronamiento](brick-after.jpg) |
| ![Vereda inicial](paving-before.jpg) | ![Juntas y áridos](paving-after.jpg) |
| ![Esquina inicial](balcony-before.jpg) | ![Canto e intradós](balcony-after.jpg) |
| ![Conducción inicial](drive-before.jpg) | ![Conducción a 15 m](drive-after.jpg) |

| Otras vistas | Original | Revisión |
|---|---|---|
| Acceso con buzones | [Antes](entry-before.jpg) | [Ahora](entry-after.jpg) |
| Portón de madera | [Antes](wood-before.jpg) | [Ahora](wood-after.jpg) |
| Fachadas a 40 m | [Antes](far-before.jpg) | [Ahora](far-after.jpg) |
| Cerco y vereda | [Antes](fence-before.jpg) | [Ahora](fence-after.jpg) |
| Ventanas y balcones a 15 m | [Antes](windows-before.jpg) | [Ahora](windows-after.jpg) |
| Lona de librería | [Antes](cloth-before.jpg) | [Ahora](cloth-after.jpg) |
| Banco del refugio | [Antes](bench-before.jpg) | [Ahora](bench-after.jpg) |
| Parada completa | [Antes](stop-before.jpg) | [Ahora](stop-after.jpg) |

En conducción cambia sobre todo el contraste entre basamento, pilares y losa. A 40 m el relieve se atenúa. Las paredes lisas de relleno y la calzada gris son referencias de los visores. Son composiciones de prueba sin correspondencia con un padrón o una pose de Mapillary. Para validar fidelidad urbana hace falta comparar cada frente con evidencia del inmueble real.

## Cambios por familia

| Kit | GLB | Corrección | Aumento en bytes |
|---|---:|---|---:|
| Garajes | 12 | Los pilares de 2,19 m pasan de 14 a 28 hiladas. Las juntas mantienen el paso al doblar. Veta, abrasión y rugosidad del portón. | 234.294 |
| Accesos | 9 | Grano y poros de piedra, juntas de revestimientos y desgaste en madera y metal. | 196.869 |
| Veredas | 18 | Relieve alineado con las grietas, canales y botones existentes. Menos uniformidad en el árido. | 280.173 |
| Cerramientos | 24 | Desaturación del ladrillo y relieve de mortero. UV ajustadas en los retornos del muro. Se conserva el recorte de reja. | 269.957 |
| Balcones | 39 | Hormigón menos claro, variación de porosidad en canto y losa, madera y herrajes. | 182.805 |
| Ventanas | 27 | Suciedad en alféizares, variación de veta, marcos y persianas. | 202.388 |
| Refugios | 9 | Veta según orientación de postes y listones, abrasión en techo y asiento. | 126.863 |
| Toldos | 18 | Fibra, decoloración y variación de rugosidad en la lona. Se conservan los dibujos de cartelería. | 82.126 |

## Resto de la biblioteca

| Kit | Observación y decisión |
|---|---|
| Frente comercial | En la librería sigue destacándose la uniformidad de los libros y la pintura. Conservar la base de PE mientras se valida el vidrio en movimiento. |
| Interiores | La farmacia depende de tiras de producto en el fondo. Revisar repetición desde la cámara real detrás del vidrio antes de sumar geometría. |
| Apartamentos | Ya incluyen normales y juntas a escala. Mantener como referencia de materiales. |
| Contenedores | La lectura del desgaste y las señales distingue las variantes. Preservar la versión limpia y las papeleras verdes. |
| Mobiliario menor | Los listones del banco y los bolardos ya se separan por color. Evaluar continuidad con los refugios cuando compartan escena. |
| Jardines | La repetición del follaje es más visible que la superficie de las macetas. Priorizar siluetas si se retoma. |
| Árboles | La corteza tiene contraste y el follaje depende del recorte alfa. Probar a contraluz antes de cambiar mapas. |
| Alumbrado | En conducción mandan el brazo y la luminaria. Revisar brillo de noche con PE. |
| Cableado aéreo | A distancia dominan cables y aisladores. Evaluar parpadeo en movimiento. |
| Azoteas | La caseta ya tiene manchas y los tanques se reconocen por el perfil. Reservar el detalle fino para vistas cercanas. |
| Semáforos | Conservar la identificación cromática de estados y revisar legibilidad bajo el sol. |
| Equipos de fachada | La oxidación del condensador envejecido ya contrasta con el equipo nuevo. Conservar rejillas. |
| Desgaste localizado | Mantener parches, grietas y piezas faltantes independientes. Evitar duplicar una rotura sobre la misma baldosa. |

## Costo y uso

Los GLB y PNG de las ocho familias pasan de 13.914.448 a 15.489.923 bytes. El total de la biblioteca pasa de 38.917.601 a 40.493.076 bytes. Los números incluyen todos los niveles y variantes en disco. El inventario suma triángulos y primitivas por nivel dentro de cada carpeta, con la raíz identificada como rivera.

Distribuir **normal.png junto a paint.png y surface.png** por cada familia modificada. Mapa de normales lineal de 512 × 512 compartido entre niveles, escala 0,72 y una muestra adicional en el material base. El vidrio independiente conserva su definición. Mantener una copia por familia en GPU. Si se cargan los ocho mapas nuevos juntos, suman unos 10,67 MiB en RGBA8 con mipmaps sin compresión. Los materiales de diferentes carpetas pueden compartir nombre y usar mapas distintos.

| Escena en Babylon | Triángulos | Materiales | Llamadas antes y después |
|---|---:|---:|---:|
| Garajes LOD0 / 1 / 2 | 33.828 / 14.816 / 5.656 | 4 | 8 |
| Cercos LOD0 | 32.140 | 9 | 30 |
| Toldos LOD0 | 28.188 | 6 | 13 |
| Refugios LOD0 | 34.720 | 8 | 15 |
| Balcones LOD0 | 25.060 | 4 | 20 |

Cada fila usa el conjunto de módulos que cuenta su visor sin pases de sombra. Las escenas tienen distintas cantidades de instancias. Chromium 156, WebGL sobre SwiftShader, 1440 × 810. La igualdad de llamadas no garantiza el mismo tiempo de GPU. Falta probar en WebGPU sobre M2. Sin cambios en el motor, las ubicaciones o la automatización de DE.

## Reproducción

Desde la raíz con NumPy, Pillow, Playwright, Chromium en /usr/bin/chromium y las dependencias de web instaladas. Para recuperar los originales, Git debe tener el commit c108cdd. La revisión modifica los generadores de arte de cada familia y añade una opción al exportador común que está desactivada por defecto.

```sh
for kit in awnings balconies entrances fences garages sidewalks stops windows
do
  python -m "art.technical.rivera.$kit.$kit"
done
python -m art.technical.rivera.finishes.audit
python -m art.technical.rivera.finishes.capture
python -m unittest art.technical.rivera.finishes.test_finishes
```

La auditoría comprueba posiciones, normales geométricas, índices, colores de vértice y estructura de los modelos contra el commit original. Permite cambios de UV en garajes y cercos. Las capturas sustituyen únicamente el origen de los archivos y comprueban los contadores de las dos versiones. Los visores de cada kit siguen disponibles para regenerar otras vistas.
