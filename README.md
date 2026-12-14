# Montevideo Drive

Modelo 3D navegable de Montevideo construido a partir de datos abiertos de la Intendencia (LiDAR 2024 + capas GIS), para recorrer en el navegador volando o manejando.

La demo actual cubre un rectángulo de 400 × 880 m en **Buceo**: desde la zona de More Buceo (Av. Rivera y Av. Solano López) hasta la rambla y la Playa del Buceo.

**Demo en línea:** https://joaquin-p-olivera.github.io/montevideo-drive/

## Cómo está organizado

```
pipeline/   Python: descarga y procesa los datos → genera los assets que usa la web
web/        JavaScript + three.js: el visor/juego que corre en el navegador
archive/    Intentos anteriores (render en Blender, proyecto en Unreal Engine 5), solo como referencia
data/       (ignorada por git) entradas descargadas y archivos intermedios
```

Las dos partes se comunican solo a través de `web/public/assets/`: el pipeline lo escribe y el visor lo lee.

## Datos de origen

| Dato | Fuente | Uso |
|---|---|---|
| LiDAR 2024 (`.laz`, cuadrículas J-29-C-4-N-7 y J-29-C-4-P-1) | Intendencia de Montevideo | terreno, alturas, ortofoto RGB, techos |
| Parcelas, aceras, vías, manzanas, espacios públicos, rambla | WFS `mapstore-base` de la IM | huellas de edificios, calles y veredas |
| Árboles (especie y altura), luminarias, contenedores, paradas | WFS `mapstore-tematicas` de la IM | objetos de la calle |

Los datos crudos de la IM **no se incluyen en el repo**: el LiDAR se descarga a mano y las capas WFS las baja `pipeline/fetch_wfs.py`. Sí se incluyen los assets derivados que usa la web (`web/public/assets/`, ~7 MB), para que GitHub Pages pueda servirlos. Datos: © Intendencia de Montevideo, publicados como datos abiertos; se reutilizan con atribución.

## Pipeline (Python)

Requisitos: Python 3.11+, las dependencias de `pipeline/requirements.txt` y el binario de [Roofer](https://github.com/3DBAG/roofer) (reconstrucción de techos LoD 2.2).

```bash
cd pipeline
pip install -r requirements.txt
# 1. Copiar las cuadrículas LiDAR a data/lidar/ (nombres en config.py)
# 2. Correr todo:
ROOFER_BIN=/ruta/a/roofer python3 run_all.py
# o un paso suelto: python3 run_all.py --only web
```

| Paso | Script | Salida (en `data/work/` salvo el último) |
|---|---|---|
| `wfs` | `fetch_wfs.py` | capas GeoJSON en `data/wfs/` |
| `area` | `demo_pipeline.py` | puntos del área, ortofoto, terreno y mar, huellas por parcela, calles y veredas, árboles y mobiliario |
| `roofer` | binario Roofer | edificios LoD 2.2 (CityJSONSeq) |
| `meshes` | `cityjson_to_mesh.py` | mallas de edificios con techos y paredes separados |
| `parking` | `parking_spots.py` | lugares de estacionamiento junto al cordón |
| `web` | `export_web.py` | `web/public/assets/` (geometría comprimida, ortofoto, objetos) |

Coordenadas: EPSG:5382 (SIRGAS-ROU98 / UTM 21S); los assets usan metros locales (x este, y norte, z arriba) con origen en el centro del área. Configuración en `pipeline/config.py` (`MVD_DATA_DIR` cambia la carpeta de datos).

## Visor web (three.js)

```bash
cd web
npm install
npm run build      # genera public/app.js
npm run serve      # http://localhost:8765
```

Cada push a `main` que toque `web/` se publica solo en GitHub Pages (`.github/workflows/pages.yml`).

- `src/data.js`: carga y decodifica los assets; consultas de altura del terreno y edificios.
- `src/world.js`: terreno, edificios con fachadas procedurales, calles, mar, alrededores y nubes.
- `src/props.js`: árboles, luminarias, autos estacionados, contenedores y paradas (instanciados).
- `src/player.js`: controles de dron y de auto, con colisiones.
- `src/main.js`: render, cielo, hora del día, día/noche, interfaz y minimapa.
- `tools/screenshots.py`: capturas automáticas en un navegador sin pantalla (Playwright), para probar cambios.

Controles: arrastrar para mirar, WASD para moverse, C cambia entre dron y auto, N día/noche, clic en el minimapa para ir a un lugar.

## Estado

Demo jugable de un barrio. Ya incluye oclusión ambiental (GTAO), nubes, gradación de color, árboles con follaje, balcones en las torres y texturas PBR de Poly Haven (CC0) en calles y veredas. Pendiente: modelos reales de autos, marcas viales, fachadas con más detalle y extender el área a otras zonas de la costa.
