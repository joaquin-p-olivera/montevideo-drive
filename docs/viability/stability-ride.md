# Estabilidad de la imagen en movimiento

La prueba reproduce un giro lento de cámara en el cruce de Rivera y Solano López y frente a una reja. Permite revisar cómo cambian de un cuadro a otro las líneas de los balcones, los cables, los marcos y las marcas viales. La posición fija permite calcular cuánto se debería desplazar cada detalle estático, incluso sin conocer su profundidad.

## Repetir la prueba

Desde `web/`, con la aplicación compilada mediante `npm run build`, se necesitan Pillow, NumPy y Playwright con Chromium. Si se usa el navegador del sistema, definir `CHROMIUM` con la ruta del ejecutable.

```sh
python3 tools/stability-ride.py /tmp/estabilidad --frames 6 --shots rivera porton
python3 tools/stability-ride.py /tmp/estabilidad-ao --width 880 --shots rivera --ao
```

El script guarda los PNG del lienzo 3D y un informe `stability.json` con la versión de Chromium, la huella SHA-256 del paquete, las variantes, las matrices reales de la cámara y las mediciones. Cada serie usa el mismo paquete de la aplicación.

| Serie | Ajuste |
| --- | --- |
| `reference` | Se desactivan los cambios del filtro temporal, las líneas y el pasto mediante `stableTaa=0&stableLines=0&grassAhead=0`. |
| `s15` | Ajustes del juego en la misma toma. |
| `ao` | Solo con `--ao`. Añade `aoBudget=1` a la serie `s15` para evaluar la oclusión ambiental. |

Se usa SwiftShader, Ultra, clima despejado, hora 12:15 y semilla 42. Se incluyen los autos estacionados. Se desactivan el tránsito y los peatones. La cámara gira unos 0,65 píxeles por cuadro en el centro de la imagen. En modo de prueba, `taa=1` activa el filtro temporal y la resolución queda fija. Se descartan el corte, el primer cuadro en movimiento y los pares que los contengan. Con seis cuadros se analizan tres pares por toma. El informe resume las medianas de cada toma.

## Interpretar las mediciones

- `residual` mide la diferencia absoluta media de luminancia de cuadros consecutivos, en una escala de 0 a 255. Para cada píxel se promedian los rayos de vista de ambos cuadros y se proyecta la dirección resultante en cada imagen. Se interpola una vez en cada lado y se descartan cinco píxeles del perímetro.
- `over12Pct` mide el porcentaje de píxeles cuyo residuo supera 12 niveles.
- `contrast` mide la diferencia absoluta media entre píxeles vecinos horizontales y verticales de la captura original. Una caída fuerte junto con la del residuo puede indicar pérdida de nitidez.
- `calls` y `triangles` cuentan el trabajo enviado al renderizador. Las variantes pueden tener costos de GPU distintos aun con idénticos contadores.
- `aoDelta` y `aoOver12Pct` comparan la luminancia de la serie opcional `ao` con `s15` en idéntica pose. Revisar contornos de postes, marcos y balcones.

La vegetación, las sombras y los reflejos pueden cambiar durante el paneo. El residuo incluye esos efectos y el error de interpolación. Revisar los PNG para detectar rastros o pérdida de detalle. La conducción, los FPS sostenidos, la resolución dinámica y la temperatura necesitan otra prueba en la Mac.
