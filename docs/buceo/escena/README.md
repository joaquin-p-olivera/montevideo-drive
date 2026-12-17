# Rivera y Solano López a la altura de los ojos

Ensayo de escritorio de PE, tarea F0-21. Tras ejecutar `npm ci`, `npm run build` y `npm run serve` desde `web`, abrir [escena.html](http://localhost:8765/escena.html). Arranca en verano si se añade `?season=summer`. La toma inicial mira por Rivera hacia TaTa, a 1,70 m del terreno. El botón vuelve a cargar el otro tratamiento y conserva la vista en dron. El tránsito se reinicia. El ensayo usa el mundo del juego y deja intacta la partida guardada.

- [Ultra de control](http://localhost:8765/escena.html?baseline=1&hour=16&season=summer) y [ensayo](http://localhost:8765/escena.html?hour=16&season=summer).
- [Calzada húmeda](http://localhost:8765/escena.html?weather=wet&hour=17&season=summer).
- [Ensayo sin las carrocerías cercanas](http://localhost:8765/escena.html?omit=cars). Para aislar cambios, combinar nombres con comas en `omit`.

| Control | Qué mirar |
|---|---|
| air | Luz en la calle a través de nueve tramos de aire. Se consulta un campo de alturas de 256 × 256 m a 1 m por muestra. La posición del sol determina qué edificios tapan la luz. Las alturas tienen pasos de 0,5 m y un máximo de 127,5 m. La sombra de la vegetación en el aire queda fuera del modelo. |
| contact | Ocho direcciones de oclusión en la base de los edificios, además del GTAO. Se usa la profundidad del pase de color para respetar los recortes de las hojas. |
| gi, ssr | Transferencia precalculada y rebote en pantalla del [laboratorio anterior](../laboratorio-rivera/README.md) combinados con las sondas de Ultra. Los rayos de reflexión adicionales se limitan al pavimento húmedo del piloto. |
| sun, sky, print | Balance entre luz solar y ambiente, sombras, textura de las nubes y curva de salida. Los cambios finos de nubes sólo se aplican al cielo visible. |
| shops | Dos profundidades aparentes tras seis paños de vidrio. El patrón original se guía por la [referencia rectificada](../laboratorio-rivera/README.md) de Mapillary 1632134304603562. La profundidad de góndolas y luminarias es estimada. Los píxeles fotográficos quedan fuera del repositorio y del juego. |
| materials | Calzada, acera, muros y pilastras con los [escaneos existentes](../../../web/public/textures/CREDITS.md), desgaste por carril y escurrimiento. |
| trees | Copas con variación por rama, luz y sombra, sin cambiar posiciones ni especies. |
| cars | Modelos originales del jugador para SUV, sedán y compacto estacionados a menos de 16 m. Entre 16 y 48 m se conserva la malla urbana. La configuración de tráfico en movimiento se mantiene. |

## Ensayo técnico WebGPU

[rivera-gpu.html](http://localhost:8765/rivera-gpu.html) necesita WebGPU y un origen seguro o localhost. Comparar con el deslizador la versión sin efecto, la oclusión y la oclusión con rebote. Se usa un único fotograma de la escena de viabilidad D con materiales portables, geometría de Solano y corrección del terreno. SSGI en TSL usa cuatro direcciones, nueve pasos y filtro bilateral. El encuentro de la vereda y el terreno sigue visible. Esta prueba permite juzgar el efecto dentro de WebGPU. Las diferencias con el render de juego impiden usarla para elegir el motor.

## Repetición

Con Pillow, Playwright y Chromium instalados, ejecutar desde `web` los siguientes comandos. El workflow `Rivera scene lab 720p` también genera los dos videos y los montajes. El comparador rechaza cualquier diferencia de cámara, pose, hora, clima, resolución o cadencia. Se renderizan 20 cuadros por recorrido con un paso fijo de 0,1 s, sin resolución dinámica ni acumulación temporal.

```sh
node tools/scene-lab.test.mjs
python tools/scene-lab/gpu-check.py /tmp/rivera-gpu
for side in base head; do
  for route in rivera north more; do
    PYTHONPATH=tools python tools/scene-lab/route.py /tmp/rivera/$side "$route" "$side"
  done
done
python tools/motion-compare.py /tmp/rivera/base /tmp/rivera/head /tmp/rivera/videos --shots north rivera more
```

Los tiempos en SwiftShader no indican los FPS en una GPU física. Para decidir una promoción a Ultra falta medir el coste por pase a igual resolución en una GPU de escritorio y revisar la estabilidad durante la conducción.
