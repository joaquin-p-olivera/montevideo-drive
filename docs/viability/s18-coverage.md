# S18 · Límite regional de Rivera y Solano López

El cruce de las vías 79, 81, 83 y 85 en `web/public/assets/props.json` está en (580252,08 m E, 6138151,60 m N), EPSG:5382. El cuadrado de 300 × 300 m centrado allí comparte **46.176 de 90.000 m²** con las celdas del plan de visibilidad regional. La escena local de Buceo y el catálogo del corredor se cargan por separado.

| Evidencia | Sectores | Área del piloto dentro de esas celdas |
| --- | ---: | ---: |
| Índice histórico de frentes del repositorio, revisión `24a9b811` | 300 | 51,31 % |
| Plan de visibilidad de [#358](https://github.com/joaquin-p-olivera/montevideo-drive/actions/runs/51860155863), revisión `ab6f12ce` | 350 | 51,31 % |
| Catálogo publicado en `web/public/corredor/world.json`, revisión `8b6d5be8` | 16 | 0 % |

Estas proporciones miden la intersección de superficies. Una celda indexada puede carecer de fachadas, colisiones o datos cargados. El recorrido propio del corredor sí encuentra sus 11 sectores en su catálogo.

## Dónde comprobar la transición

El índice y el plan incluyen `x0_y-8` y `x0_y-7`. Faltan `x1_y-8` y `x1_y-7`. El script corta cada segmento en los bordes de la grilla, incluso entre muestras. Las distancias se miden sobre el eje horizontal de las vías. El recorrido de diagnóstico no presupone sentidos habilitados.

| Recorrido local | Cambios de celda desde el inicio |
| --- | --- |
| Solano 79 desde el cruce | A 5,87 m entra en `x1_y-8`, fuera del plan. |
| Rivera 83 desde el cruce hacia el este | A 4,56 m entra en `x1_y-8` y a 110,51 m en `x1_y-7`. |
| Control Donizetti 63 y continuación por 41 | Parte de `x0_y-8`, pasa a `x0_y-9` a 153,56 m y a `x1_y-9` a 220,71 m. Los tres figuran en el plan. |

El pivote propuesto para el frente de Solano 879 en M-145, (−74,879 m, +191,038 m) local, cae en `x1_y-8`. Cuando esa celda aparezca, `checkOverlap879` pedirá revisar el solapamiento. PE y DE deben identificar la huella homóloga, acordar un único dueño visual del frente y probar el cruce en ambas direcciones. La señal solo detecta coincidencia de sector. El control de identificadores únicos de edificios en `validateCatalog` opera dentro de cada mundo regional. No existe aquí una equivalencia automática entre el índice local 879 y los identificadores regionales.

## Reproducir desde la raíz

```sh
node --test web/tools/s18-coverage.test.mjs
node web/tools/s18-coverage.mjs
# Opcional, mientras esté disponible el artefacto del plan de DE
gh run download 51860155863 -n regional-street-plan -D /tmp/s18-plan
node web/tools/s18-coverage.mjs /tmp/s18-plan/report.json
# También acepta un world.json regional descomprimido
node web/tools/s18-coverage.mjs /ruta/al/world.json
```

Al reemplazar el índice versionado, revisar los valores de referencia del test. Las pruebas verifican intersecciones, cambios de sector, propiedad duplicada y distinción entre el índice, el informe y el catálogo. Quedan pendientes la unión de escenas, la conducción en frío, el contraste de alturas y el tiempo real de carga.
