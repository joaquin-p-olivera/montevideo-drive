# Arquitectura de mundo abierto a escala real

## Objetivo

Reconstruir toda la ciudad de Montevideo a escala 1:1, con detalles urbanos,
renderizado realista y conducción/físicas convincentes en un navegador.
GTA IV original sirve como referencia de calidad, no como diseño a copiar.
Misiones, interiores y NPC complejos pueden incorporarse después. No se
requieren servidores GPU para renderizar la partida. El desarrollo y las
pruebas deben poder realizarse mediante Codex web y CI.

## Diagnóstico (main b598f53a, 2026-12-15)

- El pipeline usa EPSG:5382, un BBOX fijo y un origen local al centro del área.
  La cota del mar local se calcula en demo_pipeline.py. El export actual
  city.json no guarda el origen absoluto 3D. No mezclar exportaciones con
  diferentes ceros verticales sin recuperar/calibrar su origen.
- El BBOX de Buceo mide 1100 × 1000 m. La malla de terreno usa celdas de
  2 m (550 × 500); hay 1363 edificios. El archivo city.b64.txt pesa
  12,621,504 bytes y la ortofoto 5,652,040 bytes. El formato cuantiza
  posiciones con uint16 y guarda referencias de edificios también en uint16.
- data.js carga una sola ciudad; main.js instancia una sola escena, Ground,
  red de tráfico, peatones y culler. Culling/resolución dinámica no son
  streaming: los datos y recursos siguen en memoria.
- solano.js, rambla-corner.js, reparaciones de suelo, UVs, posiciones de
  referencias y capturas dependen del origen/índices actuales. Al recortar
  tiles, no se puede asumir que un índice de edificio siga identificando la
  misma parcela. El mapa cobertura ya distingue muestra/huella y malla.
- Las últimas mejoras Ultra, luz, pavimento, autos, fachadas y cobertura
  deben conservarse. La rama fix/semaforos-derecha (PR #43 al momento de
  la revisión) cambia red vial y referencias; evitar conflictos.
- El laboratorio WebGPU/TSL comprueba una escena parcial en SwiftShader,
  no equivalencia visual ni rendimiento real de todos los materiales.

## Contrato inicial

El archivo architecture/world-grid.json define una grilla fija en EPSG:5382:
ancla arbitraria y permanente [580000,6140000], tiles de 256 m (alineados
con 0.5 y 2 m) y halo de procesamiento inicial de 60 m, sujeto a validación.
Índices con signo, IDs x<ix>_y<iy>. Coordenadas al este/norte en metros.
Los límites son semiabiertos: oeste y sur incluidos, este y norte excluidos.

El planificador Python y el módulo JS leen el mismo contrato. Ejecutar:

    python pipeline/world_grid.py --out /tmp/buceo-plan.json
    python -m unittest discover -s pipeline -p test_world_grid.py
    node web/tools/check-world-grid.mjs /tmp/buceo-plan.json

Resultado actual: 20 sectores que intersectan el rectángulo de Buceo.
El plan delimita el núcleo, intersección real con el área solicitada y halo.
El estado "planned" NO implica que existan activos, cobertura total,
reconstrucción o datos municipales completos. La fase actual no modifica
export_web, los recursos ni el visor de producción.

## Arquitectura prevista

Datos IM (LiDAR/WFS) y referencias autorizadas
  -> ingesta/caché por fuente y versión (coordenadas globales)
  -> extracción de subáreas con halo; reconstrucción, objetos y coherencia
  -> exportación por tile (datos estáticos, geometría, texturas, colisiones,
     red vial y procedencia)
  -> catálogo de tiles disponibles, checksums/versiones/LOD
  -> gestor de carga/descarga y presupuesto CPU/GPU
  -> renderer Three.js y simulación desacoplada (físicas/vehículos/NPC/audio)

### Invariantes

1. Posición lógica autoritativa: EPSG:5382 metros, eje vertical documentado.
   Elegir un datum vertical compartido y recuperar el de los activos legacy.
   Ejes Three.js (este, arriba, -norte) con origen cercano a la cámara;
   un cambio de origen no debe modificar posiciones geográficas.
2. Núcleos sin solape. El halo es contexto de análisis, no geometría duplicada.
   No cortar edificios por el límite de entrada sin decisión explícita.
   Una estrategia: IDs persistentes por fuente/feature, tile propietario
   y referencias para geometría que atraviesa el límite. Para terreno,
   calles y veredas: muestras y vértices de borde coherentes a ambos lados.
3. Separar geometría, navegación, colisión y evidencia. Las conexiones
   intertile de tráfico deberán usar identificadores de nodos reproducibles.
   Suposiciones y observaciones deben mantenerse diferenciadas.
4. Procesamiento incremental reproducible: cachear entradas e intermedios
   por hash/fuente/versión/BBOX. No hacer todas las descargas y Roofer en
   cada PR de frontend. Separar directorios temporales y de salida por tile.
5. Nunca tratar un tile sin datos como terreno a altura cero ni inventar
   calles. Fallback visible de menor detalle sólo si existe; en otro caso
   delimitar datos faltantes y no permitir atravesar terreno sin colisión.
6. El navegador tiene presupuesto acotado: colas, cancelación, reutilización
   de materiales, manejo de errores, límites de memoria y disposición GPU.
   Una región lejana puede seguir en catálogo sin estar en memoria.
7. Versionar los manifests y mantener enlace de evidencias, IDs originales y
   referencias/licencias. Mantener el juego de producción hasta disponer de
   una alternativa funcional.

## Próximos cambios, en orden

**Fase 1: pipeline multirregión**. Parametrizar BBOX, origen/datum, rutas de
trabajo y exportación, conservando parámetros Buceo por defecto. Separar
caché LiDAR (tiles de origen de la IM, distintos de los tiles del juego) de
WFS y áreas de trabajo. Auditar scripts con suposiciones sobre mar, origen,
huella, límites, referencias y fuentes faltantes. Exportar IDs persistentes
y un manifiesto por tile con metadatos, sin cambiar el renderizador aún.
Probar en dos tiles adyacentes dentro de Buceo y un tile terrestre sin costa.

**Fase 2: runtime de streaming experimental**. Crear ruta/bandera de laboratorio
que use un catálogo de tiles efectivamente disponibles. Crear/cargar tiles
en segundo plano, renderizar por grupos, priorizar por distancia/velocidad,
cancelar obsoletos, conservar caché LRU y liberar recursos. Separar de escena
global (sol, mar, cielo, jugador) la escena de cada tile. Resolver consultas
Ground mediante proveedor multi-tile. Añadir red vial conectada y colisión
de borde antes de permitir circulación automática entre tiles. Mantener
correcciones de Buceo hasta migrarlas a IDs/posiciones persistentes.

**Fase 3: prueba geográfica y visual**. Recorridos continuos y capturas a
ambos lados del borde en las dos direcciones; altura, juntas, geometría,
señales, fachadas e IDs estables. Comparar con export legacy y fuentes.
No dar por terminada una zona sólo por tener una malla. Agregar un informe
de cobertura por categoría, procedencia, incertidumbre y fecha.

**Fase 4: escalado y calidad**. Exportar más barrios incrementalmente,
introducir LOD jerárquico y un presupuesto de carga configurable. Medir
binario directo frente a Base64 (33% de overhead antes de gzip), GLB,
Meshopt y texturas KTX2. Separar distribución de activos versionados del
repositorio y del hosting del JS cuando el mapa exceda límites prácticos de
Pages. No depender de un servidor GPU. Medir CPU/GPU en hardware real.
Mantener WebGL en producción mientras se prueba WebGPU/TSL con materiales,
reflejos, sombras, cielo y postprocesamiento representativos.

**Fase 5: simulación**. Desacoplar timestep de render y lógica, evaluar
Rapier WASM para colisiones y suspensión vehicular. Activar cuerpos,
tráfico y peatones por proximidad; preservar estado de entidades relevantes.
Rust propio sólo después de perfilar cuellos CPU (navegación, tráfico,
decodificación, física). Mantener APIs de datos por lotes; evitar llamadas
JS/WASM por vértice/cuerpo. No bloquear expansión geográfica por una
reescritura de motor.

## Criterios de aceptación

- En CI: tests deterministas sin GPU para contrato, catálogo, IDs, seams,
  red, carga y disposición; smoke tests visuales con cámaras de referencia,
  sin regresiones no explicadas. No confundir SwiftShader con GPU real.
- En dispositivos reales: medir p50/p95 de frame time, tiempos de descarga y
  preparación, memoria de recursos, draw calls/triángulos y tiles activos.
  Objetivos provisorios 30 FPS sostenidos / 60 FPS deseables según equipo;
  definir hardware/resolución y presupuestos con mediciones.
- El flujo debe permitir recorrer barrios sucesivos a escala real sin
  transiciones abruptas ni fugas de memoria. El alcance del mapa no debe
  crecer ligado a los recursos residentes en la GPU.
