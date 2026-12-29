# F0-111 · Colisiones del personaje a pie en Buceo

Base `0570bff` con las once [paradas de Play](../../stops/play/README.md). [Resultados por objeto y recorrido](audit.json) · [Entrega de TA #522](https://github.com/joaquin-p-olivera/montevideo-drive/issues/522) · [Conexión a cargo de GE #523](https://github.com/joaquin-p-olivera/montevideo-drive/issues/523).

## Paradas

En esta revisión [OnFoot](../../../../../../web/src/on-foot.mjs) entrega a [la física peatonal](../../../../../../web/src/foot-physics.mjs) el vehículo del jugador y los cuerpos de la simulación, incluidos tránsito, estacionados y obstáculos costeros. El controlador consulta además el terreno y la máscara de edificios. Las mallas de las paradas quedan fuera de esa lista. **La conexión en Play sigue pendiente**. El ensayo añade las formas solo al proveedor de obstáculos de la prueba.

| Prueba con suelo local | Sin formas | Con formas JS | Con formas Rapier |
| --- | ---: | ---: | ---: |
| Centros de piezas en los que se puede estar de pie | 40/40 | 0/40 | 0/40 |
| Recorridos que pasan detrás del origen del refugio o poste | 11/11 | 0/11 | 0/11 |
| Puntos libres para esperar o pasar junto al poste | 11/11 | 11/11 | 11/11 |

Se parte a 1,40 m hacia la calzada y se avanza 90 pasos de 1/60 s a 2 m/s hacia el centro. En el registro, `finalU` es la distancia firmada al origen local. Las pruebas unitarias añaden carreras a 5 m/s sobre suelo plano, accesos frontales y laterales de Asturias. El control sin formas dio los mismos conteos en JS y Rapier.

### Entrega para GE

- Construir una vez [stopObstacles(props.stops)](../../../../../../web/src/rivera-lab/stop-obstacles.js) al cargar el distrito. Comparte la selección de variante con el dibujo. Las 40 cajas horizontales usan metros de relevamiento, centro `x,y`, ángulo `heading` en radianes y semiejes `half,width`. No aplicar otra rotación, cambio de origen ni margen de cápsula.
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
| Contenedores restantes | 55 / 56 |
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
node --test tools/babylon/stop-obstacles.test.mjs
```

El [auditor](../../../../../../web/tools/babylon/audit-footprints.mjs) reconstruye los emplazamientos de Play y usa terreno, calzada y veredas locales. Para los modelos TA mide vértices y centros de triángulos de LOD 0 entre 0,31 y 1,45 m sobre el suelo, deduplicados por milímetro en planta por primitiva. Las muestras no representan porcentajes de área. El ensayo aísla el mobiliario sin vehículos, cuerpos costeros, multitudes ni eventos. No mide movimiento de NPC, colisión vehicular, cámara, saltos ni rendimiento en M2.
