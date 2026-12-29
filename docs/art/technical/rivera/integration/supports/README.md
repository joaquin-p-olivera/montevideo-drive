# F0-118 · Árboles, columnas y carteles en Buceo

[Issue #534](https://github.com/joaquin-p-olivera/montevideo-drive/issues/534) · [Inventario de correcciones](sites.csv) · [Ensayo peatonal](physics.json) · [Integración de GE #523](https://github.com/joaquin-p-olivera/montevideo-drive/issues/523)

Play aplica estas posiciones al cargar el distrito. De 2.726 ubicaciones se corrigieron **178**. En 92 el centro estaba en la calzada. En otras 86 la tocaba una base o una placa. Tras el ajuste quedaron **cero intersecciones en el muestreo**. Se conservaron los modelos, especies, cantidad de instancias, orientación de los carteles y sentidos de tránsito.

Las coordenadas son ajustes sobre las mallas de Play. La calle del [CSV](sites.csv) es la más próxima en la red a menos de 25 m cuando hay nombre. Los destinos exactos quedan pendientes de verificación en campo por DE. El archivo geográfico original permanece intacto.

## Capturas de Play

Misma cámara, sol a las 16 h y calidad Ultra. Chromium 156 con WebGPU por software a 1600 × 900. Ambas series usan el detalle de Rivera de #515 y las mismas 15 texturas KTX2 de Solano. Las imágenes documentan posición y apoyo. No permiten estimar rendimiento en M2.

| Rambla República de Chile y 9 de Junio | Después |
| --- | --- |
| ![Cartel sobre el asfalto](before/name-49.jpg) | ![Cartel sobre la vereda](after/name-49.jpg) |
| **Rivera y Batlle y Ordóñez** | **Después** |
| ![Poste en el carril](before/name-4.jpg) | ![Poste junto al cordón](after/name-4.jpg) |
| **Camino del parque** | **Después** |
| ![Dos palmeras sobre el camino](before/palm-69.jpg) | ![Camino despejado](after/palm-69.jpg) |
| **Refugio de Rivera** | **Después** |
| ![Señal y banco sobre la calle](before/bus-0.jpg) | ![Conjunto retirado de la calzada](after/bus-0.jpg) |

| Punto | Antes | Después |
| --- | --- | --- |
| Batlle y Ordóñez y Ramos | [name-6](before/name-6.jpg) | [name-6](after/name-6.jpg) |
| Av. Ing. Juana Pereyra | [name-29](before/name-29.jpg) | [name-29](after/name-29.jpg) |
| Asamblea y Carlos Lallemand | [name-35](before/name-35.jpg) | [name-35](after/name-35.jpg) |
| Rambla y calzada de servicio | [name-46](before/name-46.jpg) | [name-46](after/name-46.jpg) |
| Rambla y Arrascaeta | [name-47](before/name-47.jpg) | [name-47](after/name-47.jpg) |
| Rambla y Asturias | [name-48](before/name-48.jpg) | [name-48](after/name-48.jpg) |
| Rivera y Juan M. Espinosa | [name-51](before/name-51.jpg) | [name-51](after/name-51.jpg) |
| Árbol junto al contenedor de Arrascaeta | [tree-75](before/tree-75.jpg) | [tree-75](after/tree-75.jpg) |
| Árbol en Juan M. Espinosa | [tree-1644](before/tree-1644.jpg) | [tree-1644](after/tree-1644.jpg) |
| Columna en Juan M. Espinosa | [lamp-136](before/lamp-136.jpg) | [lamp-136](after/lamp-136.jpg) |

## Revisión individual

[Planos 1–48](atlas-1.png) · [49–96](atlas-2.png) · [97–144](atlas-3.png) · [145–178](atlas-4.png)

Los planos indican el anclaje original y el nuevo. La escala cambia con la distancia. Los índices identifican la fila dentro de cada grupo visible en esta revisión. En el juego se busca por clase y coordenadas originales para tolerar reordenamientos del export.

| Elemento | Revisados | Centro | Borde o placa | Movidos |
| --- | ---: | ---: | ---: | ---: |
| Árboles tras la poda | 1.836 | 67 | 46 | 113 |
| Palmeras, incluida la hilera de Rivera | 275 | 7 | 6 | 13 |
| Columnas de alumbrado | 457 | 8 | 2 | 10 |
| Mástiles de semáforos | 30 | 0 | 0 | 0 |
| Nomenclátor | 69 | 9 | 28 | 37 |
| PARE | 29 | 0 | 0 | 0 |
| Otros postes de señalización independientes | 15 | 0 | 4 | 4 |
| Bolardos de Pereyra | 4 | 0 | 0 | 0 |
| Paradas | 11 | 1 | 0 | 1 |

Se revisaron ambas superficies de calzada, asfalto y hormigón. Se contrastaron el centro, el perímetro de los apoyos, la proyección de las placas y las piezas de las paradas. Los dos carteles montados en columnas comparten el apoyo. No se proyectan las copas ni los brazos de las luminarias al suelo. El refugio y su señal se trasladaron juntos 1,4 m. Las otras diez paradas conservan su ubicación.

El generador fuera del juego prueba 48 orientaciones cada 20 cm. Descarta calzada, edificios, diferencias de altura excesivas y proximidad a otros apoyos o mobiliario. Prefiere recorridos cortos, veredas y separación entre árboles. De los destinos, 138 están en la malla de vereda, 9 sobre el pavimento complementario del parque y 31 en márgenes de terreno fuera de la calzada. La revisión comprende los objetos cargados por el distrito de Buceo. No certifica sectores futuros ni anchos accesibles de todas las aceras.

## Colisiones peatonales

El distrito prepara una cuadrícula de 8 m con **2.898 cajas**. Incluye 2.715 apoyos, 143 piezas de mobiliario y 40 piezas de paradas. Los troncos se dimensionan por especie de palmera o por altura y radio de copa del árbol. Las cajas de sección cuadrada aproximan las bases redondas. Son independientes de la visibilidad y el nivel de detalle.

**GE debe conectar la consulta en [#523](https://github.com/joaquin-p-olivera/montevideo-drive/issues/523).** Al preparar los obstáculos del personaje, conservar los cuerpos dinámicos y costeros y anexar los estáticos con `city.streetIndex(out, x, y, reach)`. Usar el centro de cada consulta en metros este y norte, incluso al evaluar puertas y partidas guardadas. El alcance incluye el radio del personaje, recorrido del paso y margen. La función agrega el radio de cada caja y devuelve el mismo arreglo. Reutilizar el arreglo y limpiar el tramo estático entre consultas. No sumar otra vez las cajas de #524 o #528. La cuadrícula es para el personaje a pie. No altera el contacto de vehículos.

En el ensayo aislado con el controlador real, JS y Rapier coincidieron. De 10.860 intentos por motor se comprobaron 10.506 aproximaciones válidas. Hubo 10.096 cruces completos sin el proveedor y **cero con él**. En cada paso se midió la distancia de la cápsula a la caja. Se usaron cuatro direcciones, 5 m/s y pasos de 1/30 s. Si el inicio a 1 m estaba bloqueado se probaron distancias de hasta 2 m en el mismo eje. Una trayectoria inválida no cuenta como éxito.

Se comprobaron los 2.715 centros. Antes eran ocupables 2.644 y con las cajas ninguno. Cuatro ubicaciones ajenas a la calzada carecen de inicios válidos por la máscara de edificios. Son el árbol 1798 y las columnas 153, 331 y 409. [El informe](physics.json) conserva sus coordenadas para DE. No se infirió una reubicación desde esa máscara. Ninguna pertenece a los 178 cambios.

En una consulta a 0,85 m desde cada uno de los 2.715 centros, la mediana y el percentil 95 fueron una caja devuelta y el máximo fue cuatro. Se cuentan candidatos mediante el índice completo, incluidos los objetos de #524 y #528. La cifra no mide tiempos de fotograma.

## Reproducción

Desde `web/`, con las dependencias instaladas y los datos de Play disponibles, correr los siguientes comandos. Omitir `--write` para cotejar el inventario sin reescribir el JSON y el CSV.

```sh
npm run build
node tools/babylon/supports.mjs --write --maps /tmp/supports.json
node tools/babylon/supports.mjs
node tools/babylon/audit-supports.mjs /tmp/physics.json
node --test tools/babylon/supports.test.mjs tools/babylon/street-obstacles.test.mjs tools/babylon/stop-obstacles.test.mjs
```

Desde la raíz, usar Pillow y las fuentes DejaVu para los planos. Para las fotos usar Playwright con Chromium. Compilar la base `f71d8bb` para la primera serie y este PR para la segunda, usando el capturador de este PR en ambos casos. El parámetro de prueba permite fijar las cámaras. Las correcciones están activas en Play normal.

```sh
python -m art.technical.rivera.integration.support_atlas /tmp/supports.json /tmp
python -m art.technical.rivera.integration.showcase /tmp/before supports-before
python -m art.technical.rivera.integration.showcase /tmp/after supports-after
```
