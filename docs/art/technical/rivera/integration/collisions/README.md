# F0-111 y F0-114 · Colisiones del personaje a pie en Buceo

Base `0570bff` con las once [paradas de Play](../../stops/play/README.md). [Resultados por objeto y recorrido](audit.json) · [Entrega de TA #522](https://github.com/joaquin-p-olivera/montevideo-drive/issues/522) · [Conexión a cargo de GE #523](https://github.com/joaquin-p-olivera/montevideo-drive/issues/523).

## Contenedores, papeleras y bancos · F0-114

[Entrega #526](https://github.com/joaquin-p-olivera/montevideo-drive/issues/526) sobre `a1118de`. Las pruebas usan el controlador real en un ensayo aislado. **Activación en Play pendiente de GE en #523**, junto con las paradas. Las ubicaciones corregidas sí se aplican directamente en Play.

| Grupo | Objetos | Recorridos válidos por motor | Cruces sin formas | Cruces con formas |
| --- | ---: | ---: | ---: | ---: |
| Contenedores del kit | 7 | 28 | 26 | 0 |
| Otros contenedores | 55 | 214 | 204 | 0 |
| Papeleras | 29 | 91 | 90 | 0 |
| Bancos de calle | 52 | 168 | 166 | 0 |
| Total | 143 | 501 | 486 | 0 |

Los resultados coincidieron en JS y Rapier. Se ensayaron los cuatro lados de cada objeto a 2 m/s, en pasos de 1/60 s. Se descartaron 71 de 572 inicios porque el personaje no podía ocuparlos en una o ambas configuraciones. Se midieron 143 objetos con al menos una aproximación válida. Con el proveedor original se podían ocupar los 143 centros y al activar las formas se pudieron ocupar cero.

En [audit.json](audit.json), `furnitureRuns` registra la cantidad de cruces completos por la huella. `minGap` mide la distancia mínima del eje del personaje al rectángulo, con una cápsula de radio 0,31 m y tolerancia de 1 mm. Se verifica cada paso. `deflected` identifica los desvíos alrededor de una esquina por índice, eje local, lado, avance, desplazamiento lateral y distancia mínima. El controlador conservó espacio al rodear las papeleras 11 y 13. Los ensayos anteriores de la auditoría se mantienen como línea de base.

### Reubicaciones en Play · PR #528

| Sitio | Antes · `9869a26` | Después | Centro corregido en metros (este, norte, altura) |
| --- | --- | --- | --- |
| Solano López y Rambla República de Chile | [Dos en la calzada](curb-before/rambla.jpg) | [Uno en la vereda](curb-after/rambla.jpg) | 69,54 · −13,03 · 9,541 |
| Detalle del cordón | [Vereda libre](curb-before/vereda.jpg) | [Apoyo en pendiente](curb-after/vereda.jpg) | Mismo punto |
| Índice 29 del inventario original | [Oculto en el edificio](curb-before/fachada.jpg) | [Sobre la vereda](curb-after/fachada.jpg) | 146,68 · 168,27 · 7,435 |

[containerSites](../../../../../../web/src/rivera-lab/container-sites.js) identifica las posiciones originales por coordenadas. Consolida (63,22 · −19,67) y (61,37 · −17,11) y desplaza (143,52 · 163,42), donde la máscara indicaba un techo a 19 m. Los índices posteriores al duplicado cambian. Play y el proveedor peatonal consumen las mismas posiciones. El archivo geográfico queda intacto.

Las ubicaciones se estimaron sobre la geometría del juego, pendientes de relevamiento de DE. La prueba muestrea la huella y una franja peatonal de 1,50 m sobre la malla de vereda sin calzada ni edificios. Comprueba los cuatro apoyos con tolerancia de 1 cm para ambas matrices de instancia. La inclinación se aplica al modelo y la huella peatonal conserva la orientación en planta.

Para repetir las capturas, compilar Play con `npm run build:babylon` en `web` para cada revisión y ejecutar desde la raíz el generador de este PR con `python -m art.technical.rivera.integration.showcase /tmp/curb-after curb-after`. Para la base usar `curb-before` en ambos argumentos. Las cámaras son idénticas.

### Entrega de datos a GE

Usar [streetObstacles(props)](../../../../../../web/src/rivera-lab/street-obstacles.js) una vez por distrito, antes de filtrar por cámara, nivel de detalle o evento de calle. El resultado incluye **183 cajas** con las 40 de paradas ya incorporadas. Evitar agregar por separado los bancos de refugios o el contenedor con tapa animada. Mantener los vehículos dinámicos y los cuerpos costeros en el proveedor peatonal.

- Contenedores de 1,88 × 1,28 m según el volumen máximo de los tres modelos y la geometría procedural.
- Papeleras de 0,44 × 0,50 m incluyendo el soporte posterior. Desplazamiento de 3 cm hacia el norte.
- Bancos de 1,70 × 0,5905 m orientados con la vereda. El centro se desplaza 9,525 cm hacia el respaldo para incluir los apoyos.

Las cajas son horizontales. El controlador actual impide saltar por encima de un banco. Las [pruebas](../../../../../../web/tools/babylon/street-obstacles.test.mjs) incluyen carrera, paso lateral, deslizamiento, puerta alternativa y retorno al auto. Falta verificar en Play la interacción con las animaciones de entrada, las partidas guardadas y el rendimiento en M2.

## Paradas

En esta revisión [OnFoot](../../../../../../web/src/on-foot.mjs) entrega a [la física peatonal](../../../../../../web/src/foot-physics.mjs) el vehículo del jugador y los cuerpos de la simulación, incluidos tránsito, estacionados y obstáculos costeros. El controlador consulta además el terreno y la máscara de edificios. Las mallas de las paradas quedan fuera de esa lista. **La conexión en Play sigue pendiente**. El ensayo añade las formas solo al proveedor de obstáculos de la prueba.

| Prueba con suelo local | Sin formas | Con formas JS | Con formas Rapier |
| --- | ---: | ---: | ---: |
| Centros de piezas en los que se puede estar de pie | 40/40 | 0/40 | 0/40 |
| Recorridos que pasan detrás del origen del refugio o poste | 11/11 | 0/11 | 0/11 |
| Puntos libres para esperar o pasar junto al poste | 11/11 | 11/11 | 11/11 |

Se parte a 1,40 m hacia la calzada y se avanza 90 pasos de 1/60 s a 2 m/s hacia el centro. En el registro, `finalU` es la distancia firmada al origen local. Las pruebas unitarias añaden carreras a 5 m/s sobre suelo plano, accesos frontales y laterales de Asturias. El control sin formas dio los mismos conteos en JS y Rapier.

### Entrega para GE

- El proveedor común ya incluye [stopObstacles(props.stops)](../../../../../../web/src/rivera-lab/stop-obstacles.js) al cargar el distrito. Comparte la selección de variante con el dibujo. Las 40 cajas horizontales usan metros de relevamiento, centro `x,y`, ángulo `heading` en radianes y semiejes `half,width`. No aplicar otra rotación, cambio de origen ni margen de cápsula.
- Incorporar las formas al proveedor peatonal conservando los cuerpos existentes. No agregar a la lista de vehículos del tránsito. Las formas siguen presentes al cambiar de LOD. No usar el techo como obstáculo horizontal.
- Comprobar ingreso, salida y restauración de partida cerca de señales y bancos. Verificar en Play el recorrido desde la vereda al ómnibus, el deslizamiento a lo largo del vidrio y los laterales abiertos de Asturias. El proveedor actual trata también los bancos como barreras de altura completa. Para permitir saltarlos hace falta definir la respuesta vertical con GE.

## Resto de la biblioteca integrada

**Cruces comprobados** con el controlador JS sobre el suelo exportado, sin tráfico. Cada recorrido parte a 1,10 m del plano de referencia y avanza 2,20 m a 2 m/s. En `crossings`, un valor negativo de `end` indica que el centro superó ese plano. `lateral` indica el desvío lateral en metros.

- Los siete contenedores de la biblioteca se atravesaron de lado a lado. Los siete terminaron a −1,10 m sin desvío. Primera prioridad junto con la vidriera.
- En el café de 879 se atravesaron ambos paños de vidrio y la puerta cerrada. Se llegó entre 0,95 y 1,10 m detrás de esos planos. El interior tiene 747 de 1.094 muestras compatibles con estar de pie. Resolver primero el perímetro y conservar el acceso si se vuelve interactivo.
- En la entrada de bronce de 870, el intento central se desvió y terminó 0,25 m antes del vidrio. La carpintería admite solapamientos en 111 de 394 muestras. Revisar jambas y umbral sin cerrar toda la vereda.
- En el frente 980 se admitieron 141 de 187 muestras a altura del cuerpo. Es evidencia de solapamiento parcial con la fachada. No demuestra que se pueda cruzar el edificio.
- El frente alto de 856, las seis ventanas y el balcón quedan sin muestras en la franja evaluada. Evitar proyectar automáticamente los módulos elevados al suelo.

### Elementos urbanos existentes

En cada fila se consultó `canStand` en el anclaje o en el punto medio del tramo. Una posición aceptada señala riesgo de solapamiento. Una posición rechazada puede deberse al terreno o al edificio colindante. Estos conteos por sí solos no prueban que se pueda cruzar cada elemento.

| Grupo | Posiciones aceptadas / evaluadas |
| --- | ---: |
| Contenedores restantes | 55 / 55 |
| Papeleras, bancos y bicicleteros | 29 / 29 · 52 / 52 · 1 / 1 |
| Árboles tras la poda y palmeras | 1.793 / 1.836 · 274 / 275 |
| Columnas de alumbrado y semáforos | 431 / 457 · 30 / 30 |
| Nomenclátor y PARE residuales | 68 / 69 · 29 / 29 |
| Postes revisados sin columna compartida | 15 / 15 |
| Cercos, muros y setos | 1.507 / 1.623 |
| Portones y garajes | 839 / 911 · 26 / 73 |

Después de los contenedores y el café, priorizar troncos, postes y mobiliario. Usar un índice espacial para no recorrer miles de posiciones en cada paso. Revisar accesos y segmentos residenciales por separado para mantener libres los retiros y entradas.

## Reproducción y límites

Desde `web/`, con dependencias instaladas y los datos locales del juego, ejecutar

```sh
node tools/babylon/audit-footprints.mjs /tmp/footprints.json
node --test tools/babylon/stop-obstacles.test.mjs tools/babylon/street-obstacles.test.mjs
```

El [auditor](../../../../../../web/tools/babylon/audit-footprints.mjs) reconstruye los emplazamientos de Play y usa terreno, calzada y veredas locales. Para los modelos TA mide vértices y centros de triángulos de LOD 0 entre 0,31 y 1,45 m sobre el suelo, deduplicados por milímetro en planta por primitiva. Las muestras no representan porcentajes de área. El ensayo aísla el mobiliario sin vehículos, cuerpos costeros, multitudes ni eventos. No mide movimiento de NPC, colisión vehicular, cámara, saltos ni rendimiento en M2.
