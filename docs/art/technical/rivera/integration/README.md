# Rivera · Qué se puede usar en el juego

[Auditoría peatonal de Buceo y entrega a GE](collisions/README.md)

[F0-106 · #508](https://github.com/joaquin-p-olivera/montevideo-drive/issues/508) · [F0-107 · #510](https://github.com/joaquin-p-olivera/montevideo-drive/issues/510) · [Generadores](../../../../../art/technical/rivera/integration/) · Base 15e3189 con la variante B

**[Frente 980 en el juego · antes y después](game/README.md)**. Play y Showcase usan la versión B en la ruta de front-plaster. Conserva el origen, comparte el atlas con el frente de ladrillo y reduce triángulos en los tres niveles.

## Inventario verificado

- [399 GLB](models.csv) en 26 grupos por carpeta, con 133 modelos y tres niveles por modelo. Suman 32.130.608 bytes. Cada fila muestra ruta lógica, nivel, bytes, triángulos, primitivas, materiales y mapas. Para obtener la ruta del archivo, añadir -LOD.glb al modelo con el número del nivel.
- [66 PNG](maps.csv) incluyen 65 mapas referenciados y una máscara de autoría en wear. Los GLB usan 40.445.127 bytes de PNG únicos. Hay 40 alternativas KTX2 en el catálogo. Si el lector elige esas alternativas, los mapas suman 19.741.513 bytes. [Detalle de calidad](../ktx2/metrics.json). Las variantes de asfalto 4K son [ensayos externos](../ktx2/showcase.md) y quedan fuera de estas cifras.
- [30 posiciones estáticas y un anclaje comercial](report.json) reconstruidos con los datos locales y funciones de la cuadra. Los conteos de sitios se repiten en los tres niveles del CSV. No sumarlos entre niveles. Las primitivas son una referencia de costo, no una medición de las llamadas de todo el juego.

| Ruta en models.csv | Modelos | GLB | Bytes GLB | Uso |
|---|---:|---:|---:|---|
| block | 15 | 45 | 4.583.680 | Cuadra de Play y Showcase con ubicaciones concretas |
| store-option | 7 | 21 | 2.591.056 | Combinaciones alternativas en un solo vano |
| library | 111 | 333 | 24.955.872 | Fuera del paquete web de Solano |

El [build de Babylon](../../../../../web/tools/babylon/build.mjs) copia [66 GLB](showcase.json) y 23 PNG de respaldo. F0-108 publica el [paquete predeterminado KTX2](ktx2/README.md). La auditoría comprueba igualdad byte por byte con las fuentes y detecta archivos sobrantes o faltantes. La [lista de familias](../../../../../web/src/rivera-lab/block-assets.js) se importa en la prueba. Los tres modelos de raíz se cotejan también con el directorio publicado.

### Qué llega a cada modo

- **Play normal**. El [juego](../../../../../web/src/babylon/game.js) activa directamente los modelos de Solano, incluido el café con su interior. En el Play detallado actual, el inventario también sustituye los dos fresnos y la tipa del [piloto TA-2](trees/README.md).
- **Showcase con civiles y arquitectura activa**. Con block distinto de 0 se instancian los grupos de la tabla siguiente. El [cargador](../../../../../web/src/babylon/rivera-block.js) prepara los tres niveles de cada grupo presente y elige por distancia. El [local](../../../../../web/src/babylon/solano-store.js) prepara sus niveles aparte. Con café abierto e interior cafe corresponden 51 GLB potenciales de los 66 publicados. Ver [mediciones anteriores](ktx2/README.md) y [actualización de paradas](../stops/play/README.md).
- **Visores**. Los generadores de TA usan sus propios recursos. Los visores de personajes reutilizan coffee, books y la parada timber. El visor de vehículos copia árboles y dos comercios. Ninguno de esos usos habilita por sí solo el recurso en Play.

| Grupo | Selección comprobada | Siguiente decisión |
|---|---|---|
| apartments | front-plaster 980 y front-brick 856 | B activa en 980 para Play y Showcase. En 856 mantener el local PuntoColor debajo de los siete pisos. |
| windows, balconies, entrances | iron-1 ×3 y balcón iron en 978, aluminium-2 ×3 en 879, acceso bronze en 870 | Conservar corte del vano y evitar doble carpintería. |
| trees | tree-273 y tree-297 en Rivera, tree-172 en Donizetti | [TA-2 en Play](trees/README.md) conserva poda y gálibo. |
| stops | 4 postes, 4 refugios metálicos y 2 de madera | [Asturias conserva su variante abierta](../stops/play/README.md). |
| bins | clean ×3, marked ×2, steel ×2 antes de eventos | El [evento de calle](../../../../../web/src/babylon/street-event.js) puede retirar un contenedor para animarlo. basket y worn siguen fuera. |
| Raíz e interiors | coffee, books u open-coffee con un interior cafe, market, pharmacy o bakery | Un solo [vano de 5,40 × 3,60 m](../../../../../web/src/rivera-lab/solano-bay.js) en 879. Revisar profundidad y umbral antes de usar un local completo. |

### Cola de integración de las demás familias

| Prioridad | Grupos y variantes | Condición de uso |
|---|---|---|
| 1 | displays, grocer, shops | PE y DA prueban un local a la vez. Retirar frente e interior anteriores juntos. Medir reflejos del vidrio y legibilidad del acceso. |
| 2 | apartments completos, brick, residential y variantes de aberturas | DE identifica el tramo visible. Reutilizar superficies y módulos. Evitar superponer edificios completos a la malla geográfica. Jacarandá sigue sin asignación. |
| 3 | awnings, garages, fences, gardens, roofs, utilities | Confirmar comercio, lindero, retiros y equipo visible. Respetar aleros y accesos. |
| 4 | furniture, lamps, signals, overhead y variantes de árboles y contenedores | Cruzar cada objeto con el inventario de DE. GE conserva señales, colisión y objetos interactivos. Desactivar el equivalente anterior solo tras verificar identidad y posición. |
| 5 | sidewalks, wear | Probar una vereda relevada, con pendiente y zócalo. Evitar superponer planos o alterar el suelo de física. |

Los directorios finishes, ktx2 e integration contienen herramientas. El inventario cuenta los modelos fuente una sola vez y excluye exportaciones temporales.

## Piloto de Solano López

DE confirmó en M-508-DE el frente oeste entre Verdi y Rivera, índice local 980. Extremos locales (34,8 y −15,4) y (44,1 y −14,2) en metros, ancho modelado 9,377 m, eje 331° y normal 61° NE de grilla. Altura superior +13,28 m sobre la base local. Las [referencias del tramo](../../../../../pipeline/solano.md) y la [comparación previa](../../../../buceo/balcones/README.md) muestran dos columnas, cuatro balcones abiertos y dos cerramientos en diagonal. El portón de la casa vecina queda fuera. No se confirmó el acabado exacto ni un padrón. No se usaron fotos como texturas.

| Variante | Fachada | Acceso |
|---|---|---|
| [A · front-plaster anterior](apartments/stats.json) | ![A](apartments/street.jpg) | ![A portal](apartments/entry.jpg) |
| [B · front-980 con atlas compartido](shared/stats.json) | ![B](shared/street.jpg) | ![B portal](shared/entry.jpg) |
| [C · front-980 con atlas residencial](residential/stats.json) | ![C](residential/street.jpg) | ![C portal](residential/entry.jpg) |

Visor aislado Babylon.js a 1600 × 900 en Chromium y SwiftShader. Las tomas usan la misma cámara y luz, a 16 y 5 m. Se muestra geometría local sin la transformación del terreno. El piloto regenera A como control y verifica la igualdad de B con el modelo publicado salvo el nombre del nodo. B y C usan la misma geometría, sin nombres inventados. Las superficies vidriadas son opacas y simuladas en el atlas. El cotejo fotográfico desde idéntica pose queda pendiente.

| Nivel | Triángulos A → B o C | Bytes GLB con extensión A → B o C |
|---|---:|---:|
| 0 | 2220 → 1584 | 210.280 → 150.492 |
| 1 | 996 → 870 | 95.220 → 83.372 |
| 2 | 456 → 388 | 44.456 → 38.056 |

Una llamada por nivel en el pase principal aislado. B reutiliza los tres mapas de apartments. C añade 1.551.355 bytes de mapas mixtos si front-brick sigue cargado. [Contrato y tamaños antes de añadir la extensión](pilot.json). El paquete de revisión contiene las tres opciones y respaldos. Seleccionar solo una en ejecución.

### Orden de prueba y reversión

1. **PE**. Para la comparación se mantiene apartments/front-plaster en [solano.js](../../../../../web/src/solano.js). Las versiones A y B usan apartments/Shell y las mismas bandas de 32, 78 y 260 m. Mantener giro, escala, cota y anclaje. C queda aislada para evitar mezclar atlas.
2. **GE**. Repetir el mismo recorrido de conducción y acceso a pie en M2, 1080p, misma hora, tránsito y calidad. Separar primera carga y caché caliente. Comparar p95 de cuadro con 33,3 ms para 30 FPS, pausas, memoria y errores de carga. Registrar las transiciones y eliminar duplicados antes de probar Play. Si hay regresión, restaurar los tres GLB de 15e3189 y reconstruir el paquete.
3. **DE y DA**. Contrastar orientación, alineación, rejas y cerramientos desde la calle. Validar por tramo antes de extender a 856 o 879. No propagar el índice local a otros sectores.
4. **Compresión por separado**. La exportación mixta de los 66 GLB suma 7.187.344 bytes de modelos y 6.244.568 de mapas elegidos, frente a 7.174.736 y 11.135.076. Son 15 KTX2 y 8 PNG activos más los respaldos. Estas cifras corresponden al exportador Python. La [prueba en Showcase](ktx2/README.md) mide el build de Node, el decodificador y los recursos pedidos en la escena. Los bytes no incluyen decodificador ni equivalen a memoria GPU.

## Reproducción

Desde la raíz, con dependencias web instaladas y el [entorno de TA](../ktx2/README.md). Usar un directorio temporal vacío por exportación.

```sh
(cd web && npm run build)
python -m art.technical.rivera.integration.audit
out=$(mktemp -d)
python -m art.technical.rivera.ktx2.subset art/technical/rivera "$out/showcase" < docs/art/technical/rivera/integration/showcase.json
python -m art.technical.rivera.integration.pilot "$out/pilot"
python -m unittest art.technical.rivera.integration.test_integration
(cd web && node --test tools/babylon/{rivera-block,rivera-models,solano-store}.test.mjs)
```

Para regenerar también las capturas, pasar al piloto un segundo parámetro con la ruta a node_modules del decodificador local. La sonda usa los datos construidos y las funciones del juego con un lienzo simulado. No arranca la simulación. La comprobación del informe requiere el build web.
