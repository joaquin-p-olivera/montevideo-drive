# Montevideo Drive

Modelo 3D navegable de Montevideo construido a partir de datos abiertos de la Intendencia (LiDAR 2024 + capas GIS), para recorrer en el navegador volando o manejando.

La demo actual cubre 1,1 × 1,0 km de **Buceo**: More Buceo (Av. Rivera y Av. Solano López), la zona del puerto y la rambla con la Playa del Buceo.

**Demo en línea:** https://joaquin-p-olivera.github.io/montevideo-drive/
[Mapa de cobertura de Buceo](https://joaquin-p-olivera.github.io/montevideo-drive/cobertura/) · Elegí una capa y tocá un edificio, una muestra fotográfica o un tramo de calle para ver su ficha. En celulares, abrí **Avance y capas** para ver los totales y descargar el HTML sin conexión.

El mapa se genera con `npm run build` en `web/` y se actualiza al publicar `main`. Cuenta las mallas con intervenciones de Solano y Rambla, incluso parciales. Las muestras de color se cuentan por huella y los tramos provienen de la red de tráfico. Ninguna de estas marcas certifica que una cuadra esté terminada.


## Cómo está organizado

```
pipeline/   Python: descarga y procesa los datos → genera los assets que usa la web
web/        JavaScript + Babylon.js para el juego en el navegador
archive/    Intentos anteriores (render en Blender, proyecto en Unreal Engine 5), solo como referencia
data/       (ignorada por git) entradas descargadas y archivos intermedios
```

Las dos partes se comunican solo a través de `web/public/assets/`: el pipeline lo escribe y el visor lo lee.

## Datos de origen

| Dato | Fuente | Uso |
|---|---|---|
| LiDAR 2024 (`.laz`, cuadrículas J-29-C-4-N-7, N-8, P-1 y P-2) | Intendencia de Montevideo (índice WFS `fa_sig_lidar2024_v4`) | terreno, alturas, ortofoto RGB, techos |
| Inventario vial (ancho, firme, doble vía, cantero) y cruces | WFS de la IM | asfalto/hormigón, marcas viales, cebras, semáforos, red de tránsito |
| Parcelas, aceras, vías, manzanas, espacios públicos, rambla | WFS `mapstore-base` de la IM | huellas de edificios, calles y veredas |
| Árboles (especie y altura), luminarias, contenedores, paradas | WFS `mapstore-tematicas` de la IM | objetos de la calle |

Los datos crudos de la IM **no se incluyen en el repo**: las capas WFS las baja `pipeline/fetch_wfs.py` y las cuadrículas LiDAR `pipeline/fetch_lidar.py` (a partir del índice de la IM). Sí se incluyen los assets derivados que usa la web (`web/public/assets/`, ~7 MB), para que GitHub Pages pueda servirlos. Datos: © Intendencia de Montevideo, publicados como datos abiertos; se reutilizan con atribución.

## Pipeline (Python)

Requisitos: Python 3.11+, las dependencias de `pipeline/requirements.txt` y el binario de [Roofer](https://github.com/3DBAG/roofer) (reconstrucción de techos LoD 2.2).

```bash
cd pipeline
pip install -r requirements.txt
# Correr todo (baja las capas de la IM y las cuadrículas LiDAR que cubren el área de config.py):
ROOFER_BIN=/ruta/a/roofer python3 run_all.py
# o un paso suelto: python3 run_all.py --only web
```

| Paso | Script | Salida (en `data/work/` salvo el último) |
|---|---|---|
| `wfs` | `fetch_wfs.py` | capas GeoJSON en `data/wfs/` |
| `lidar` | `fetch_lidar.py` | cuadrículas `.laz` que cubren el área, en `data/lidar/` |
| `area` | `demo_pipeline.py` | puntos del área, ortofoto, terreno y mar, huellas por parcela, calles y veredas, árboles y mobiliario |
| `roofer` | binario Roofer | edificios LoD 2.2 (CityJSONSeq) |
| `meshes` | `cityjson_to_mesh.py` | mallas de edificios con techos y paredes separados |
| `parking` | `parking_spots.py` | lugares de estacionamiento junto al cordón |
| `streets` | `street_details.py` | tipo de calzada, marcas viales (solo las que se ven pintadas en la ortofoto), sendas peatonales, carteles con nombre de calle, PARE, bancos, papeleras, semáforos y red de tránsito |
| `props` | `refine_props.py` | árboles verificados contra el LiDAR (altura y copa reales, sin troncos sobre la calzada), faroles y paradas fuera de la calzada |
| `facades` | `facades.py` | estilo de fachada por edificio (casa, edificio de apartamentos, torre, muro cortina), material y color tomados del pretil en la ortofoto, pisos, comercios por permisos de construcción, puertas reales en los accesos numerados de la IM |
| `houses` | `houses.py` | retiros frontales de las casas: rejas sobre muro bajo o setos (si la ortofoto muestra verde), portones en las puertas y en las entradas de auto detectadas en la ortofoto, cortinas de garaje |
| `web` | `export_web.py` | `web/public/assets/` (geometría comprimida, ortofoto, objetos) |

Coordenadas: EPSG:5382 (SIRGAS-ROU98 / UTM 21S); los assets usan metros locales (x este, y norte, z arriba) con origen en el centro del área. Configuración en `pipeline/config.py` (`MVD_DATA_DIR` cambia la carpeta de datos).

## Juego web con Babylon.js

```bash
cd web
npm ci
npm run build:pages
npm run serve
```

Abrí [el juego local](http://localhost:8765/play.html). Usa WebGPU cuando está disponible y vuelve a intentar con Babylon sobre WebGL 2 si falla el arranque. Para probar esa ruta directamente, abrí [WebGL 2](http://localhost:8765/play.html?renderer=webgl). Usá WASD para moverte, C para cambiar de cámara, F para subir o bajar y Esc para configurar el juego.

- `src/babylon/game.js` conecta los controles, el audio, la partida y la presentación. `src/babylon/engine.js` gestiona ambos motores gráficos de Babylon.
- `src/babylon/district.js` reúne el terreno, los edificios, la vegetación y el mobiliario. `src/babylon/vehicle-streams.js` prepara los vehículos a partir de modelos GLB.
- `src/centro/viewer.js` permite revisar lotes de Centro en Babylon sin modificar los datos de origen.
- `node tools/babylon/bundle-report.mjs` enumera las dependencias de Three.js que aún llegan al juego desde generadores de geometría y materiales compartidos. La compilación del juego excluye el renderizador de Three.js.

GitHub Pages arma el sitio en un directorio separado. Las direcciones antiguas de los laboratorios de Rivera abren el comparador de Babylon. Los experimentos de viabilidad y corredor conservan sus propios motores. Para ejecutar también la referencia histórica de Three.js en local, usá `npm run build` y abrí `/?test=1`. El juego publicado no incluye ese visor.

## Estado

Demo jugable de un barrio. Ya incluye oclusión ambiental (GTAO), nubes, gradación de color, árboles con follaje, balcones en las torres y texturas PBR de Poly Haven (CC0) en calles y veredas. También: calles de asfalto u hormigón según el inventario vial de la IM; líneas de carril y sendas peatonales solo donde la ortofoto 2024 muestra pintura (las pocas cebras reales están revisadas a mano en `pipeline/reference/crosswalks.json`); carteles con el nombre real de las calles, señales de PARE, bancos y papeleras en la rambla, semáforos y algo de tránsito (`?traffic=N` en la URL cambia la cantidad de autos). Pendiente: controles táctiles, fachadas con más detalle y extender el área a otras zonas de la costa.
