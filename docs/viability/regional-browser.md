# Sprint 14 · Sectores en movimiento con GLB reales

Esta prueba de desarrollo utiliza el [laboratorio de Data Engineering](../architecture/regional-streaming.md) y su gestor de sectores. Chromium recorre un tramo de ida y vuelta a velocidad constante, sin esperar descargas en los cruces. El único punto donde espera a que terminen de cargar las capas es el centro inicial. La cámara aérea conserva la orientación del laboratorio. Sigue pendiente integrar alturas, carriles y colisiones en el juego.

## Ejecutar

Con las dependencias de desarrollo de `web`, Python, Pillow, Playwright y Chromium instaladas, desde la raíz del repositorio, usar el paquete regional validado y el archivo de centros de la misma revisión. La [ejecución de referencia](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/49711799667) los publica en `orchestrated-world-lab` y `orchestrated-world-smoke`.

```sh
node --test web/tools/viability-corridor.test.mjs
python3 web/tools/viability-corridor.py --world data/world --route data/smoke/urban-route.json --centers 3 > tramo.json
```

Indicar `CHROMIUM_PATH` si se usa un ejecutable externo a Playwright. El directorio de `--world` debe tener `world.json` y `assets/*.glb`. La herramienta arma un servidor temporal en localhost, compila el laboratorio desde el código actual y reutiliza los GLB. El sitio publicado y la carpeta de entrada quedan intactos.

- Con tres centros son 1.024 m, cuatro cruces y unos 32 segundos más la preparación.
- Al omitir `--centers` se recorre toda la ruta entregada. El corredor de 39 centros de la revisión `adbebff2` equivale a 76 cruces y 608 segundos en movimiento a los 32 m/s predeterminados. Se puede variar la velocidad en m/s con `--speed`.
- Cada muestra `center` debe identificar un sector del catálogo y su centro exacto en coordenadas métricas. Se omiten los puntos de borde y se rechazan saltos entre sectores no adyacentes.

## Leer el informe

`groundReadyCrossings` comprueba la disponibilidad de terreno y calles en el primer cuadro de cada nuevo sector. `readyCrossings` exige además edificios, mobiliario y los nodos de edificios vecinos declarados en el catálogo. `missingBuildingReferences` cuenta por separado las referencias ya ausentes en origen. `incompleteMs` y `longestGapMs` estiman cuánto tiempo quedó incompleto el sector actual entre observaciones del navegador. Si una pausa impide observar con fiabilidad los cruces, la prueba falla.

El gestor comprueba tamaño y SHA-256 de los GLB antes de decodificarlos y adjuntarlos. Los picos de ocupación, geometrías y solicitudes se muestrean por cuadro. La reserva en bytes corresponde a archivos GLB, sin incluir las asignaciones internas de la GPU. El cierre exige que se liberen todas las capas, solicitudes, reservas y geometrías. El contador de descartes puede incluir cargas canceladas después de comenzar la decodificación.

El servidor local y SwiftShader permiten comprobar el ciclo de carga real. El informe de intervalos incluye la instrumentación y el trabajo del navegador de pruebas. Para estimar tiempos de red en otras condiciones, consultar el [ensayo de transferencia simulada](streaming.md). La fluidez y temperatura en la Mac requieren mediciones independientes.

## Tramo verificado en el Sprint 14

Se usó el catálogo completo `adbebff2` con los GLB del bloque de 16 sectores de la misma ejecución (artefacto 16961175388). Este tramo alternativo sigue seis centros conectados desde `x-28_y1` hasta `x-23_y1`. Se seleccionó porque el bloque contiene también las dependencias vecinas y el sector que el gestor anticipa al acercarse al extremo. El corredor principal de 39 centros queda pendiente en esta prueba de navegador.

Para reproducirlo, guardar el catálogo original como `data/world/world.json`. Con el paquete regional completo se puede omitir la extracción del ZIP. Si solo se dispone del bloque, guardar el ZIP como `data/bloque.zip`. Generar la ruta de seis centros desde la raíz del repositorio con

```sh
python3 - <<'PY'
import hashlib, json
from pathlib import Path
from zipfile import ZipFile
root = Path("data/world")
catalog = json.loads((root / "world.json").read_text())
assert catalog["revision"] == "adbebff25d0fee7f355c201e715eb4b65aad00ee0f268335e4aa42f32903a8ab"
archive = Path("data/bloque.zip")
if archive.exists():
    (root / "assets").mkdir(exist_ok=True)
    with ZipFile(archive) as z:
        for name in z.namelist():
            if name.endswith(".glb"):
                payload = z.read(name)
                assert hashlib.sha256(payload).hexdigest() == Path(name).stem
                (root / "assets" / Path(name).name).write_bytes(payload)
tiles = {t["id"]: t for t in catalog["tiles"]}
route = []
for x in range(-28, -22):
    t = tiles[f"x{x}_y1"]
    route.append(dict(tile=t["id"], sample="center", position=[v+128 for v in t["origin"][:2]]))
Path("data/seis-centros.json").write_text(json.dumps(route))
PY
python3 web/tools/viability-corridor.py --world data/world --route data/seis-centros.json > seis.json
```

El laboratorio de DE abre el primer elemento del catálogo. La herramienta coloca allí el primer centro de la ruta en la copia temporal, conservando todos los sectores, la revisión y las referencias de los GLB. Así evita solicitar recursos de otro barrio al iniciar con un bloque parcial. El informe registra el estado inicial en `bootstrap`. Un error HTTP o una capa inaccesible durante el ensayo hacen fallar la prueba. El tiempo de preparación excluye lo que ya estaba cargado al tomar el control del laboratorio.

En localhost con SwiftShader, la ida y vuelta de 2.560 m tomó 80,35 s a 32 m/s. Los diez cruces tuvieron todas las capas y dependencias declaradas en la primera observación dentro de cada sector. Hubo 262 observaciones en movimiento, con un intervalo máximo de 1,78 s. Puede haber demoras entre muestras. El catálogo declara 47 referencias ausentes en los seis centros. El pico observado de GLB residentes y reservados fue de 11.235.792 bytes. Se completaron y liberaron 60 capas, con cero reservas, geometrías y solicitudes pendientes al cerrar.
