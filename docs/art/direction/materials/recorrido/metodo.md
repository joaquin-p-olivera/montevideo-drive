# Cómo repetir la pasada del GT

[Evaluación](README.md) · [Muestras originales en CSV](muestras.csv) · [Base 553585d](https://github.com/joaquin-p-olivera/montevideo-drive/commit/553585ddf9e9da6f595c6fdede3d5f666cf8a80f)

## Cámara y entrada

Partir de un perfil vacío por condición. Ejecutar `npm run build:runtime` en web y servir web/public. Esta medición usó Chromium con SwiftShader y WebGPU, tráfico JS, resolución de captura 768 × 432, calidad Ultra, antialiasing temporal, exposición automática y luces del GT en auto. La cámara de seguimiento, el vehículo y el escenario los controla Play. No se usaron poses libres ni el modo showcase.

Para reproducir visualmente en Play normal, arrancar en Rivera con el GT, esperar quieto y sostener W sin girar cuatro segundos. Hacerlo de nuevo con el clima y la hora de cada fila. Para comparar cuadros exactos usar el reloj de ensayo de [Play](../../../../../web/src/babylon/game.js) y una página nueva por fila, como en [la herramienta de PE](../../../../../web/tools/babylon/facade_play.py). El modo de prueba permite controlar los pasos y omite la partida guardada. Se ocultó la interfaz para que las muestras quedaran libres de texto.

|Toma|hour|weather|Control|
|---|---:|---|---|
|Seco|12|clear|Referencia con sol|
|Lluvia|12|rain|Precipitación activa y piso mojado|
|Noche|22|clear|Iluminación nocturna sobre piso seco|

**Aclaración sobre #568.** El valor `wet` de aquella toma corresponde a «Tras la lluvia» en [el menú](../../../../../web/public/play.html). [session.js](../../../../../web/src/babylon/session.js) activa tormenta sólo con `rain`. No comparar el brillo de aquella toma temprana como si fuese una tormenta estabilizada. Aquí se inicia con el clima ya elegido. En [weather-transition.js](../../../../../web/src/babylon/weather-transition.js) la primera selección arranca en el objetivo. Además avanzamos 75 pasos de 1/30 s antes de muestrear, más que los 1,6 s que tarda un cambio desde otro estado. La comprobación del clima usa selección, reloj y estado del GT. No se lee un uniform de cada shader.

## Receta exacta

En una página Playwright de 768 × 432, con la carpeta de salida existente y `root` terminado en barra, usar el siguiente bucle por fila. Dar tiempo al primer render por software.

```python
page.set_default_timeout(900000)
page.goto(root + f"play.html?test=1&quality=ultra&vehicle=gt&hour={hour}&weather={weather}&fps=30",
          wait_until="commit")
page.wait_for_function("window.ready || window.failed")
page.locator("#start").click()
page.add_style_tag(content="body>*:not(#world){display:none!important}")
page.evaluate("()=>{for(let j=0;j<75;j++) study.tick(1/30)}")
for i in range(41):
    if i == 1:
        page.keyboard.down("w")
    data = page.evaluate("""async n => {
      for (let j=0; j<n; j++) study.tick(1/30)
      const state = await study.settle()
      return {state, observer: study.observer()}
    }""", 3 if i else 0)
    page.screenshot(path=folder / f"{i:03}.jpg", quality=94)
page.keyboard.up("w")
```

La primera imagen es el reposo y la última corresponde a 4,0 s de aceleración. Se presentan 41 imágenes a 10 Hz por toma, incluyendo la retención final de 0,1 s. Es una trayectoria sin cortes. Los pasos intermedios avanzan la simulación sin dibujar tres veces. La composición apila los tres videos por tiempo de entrada y muestra la distancia de cada auto. No interpola imágenes. La cadencia de reproducción no mide FPS de hardware.

Para el control de estela, iniciar otra sesión seca, conservar los 75 pasos previos y pulsar W antes del bucle. Sustituir 41 por 31 y el número de pasos por `1 if i else 30`. El primer render de control ocurre a 1,0 s y el último a 2,0 s. Comparar con las muestras 10 a 20 de seco. El historial temporal del control arranca en otra posición y la simulación es independiente. Las primeras imágenes de calentamiento no sirven para comparar acumulación.

## Lectura de datos

Cada fila usa el reloj de simulación. La distancia es el recorrido que integra [drive.js](../../../../../web/src/babylon/drive.js), las coordenadas son locales en metros y la velocidad se convierte a km/h. El indicador de mojado pertenece al vehículo. Las mallas de reflejo proceden de la instrumentación del espejo, con campo vacío si no se informa. El nivel de detalle pertenece al café, no a todos los comercios.

Para cada JPG decodificado en RGB de 8 bits se calcula Y′ = 0,2126 R + 0,7152 G + 0,0722 B. El cambio medio es la media del valor absoluto de la diferencia de Y′ entre imágenes consecutivas de pantalla completa, inicializada en cero. Incluye cámara, lluvia y tránsito. Sirve para localizar cuadros a inspeccionar, no para atribuir un salto al motor. Mediana y contraste P90 menos P10 se calculan en x = 280…455 e y = 345…414, debajo del GT. En las 41 muestras de lluvia se comprobó el indicador de reflejo plano activo y el estado mojado del GT en 1. La región es fija en pantalla. Atraviesa pintura, sombra y parches distintos a medida que avanza el auto. No mide la reflectancia de un mismo texel.

## Alcance y créditos

Las capturas muestran el juego existente, con su señalética y materiales. No se incluyen fotos fuente. [Créditos de texturas](../../../../../web/public/textures/CREDITS.md) · [Créditos de Rivera y vidriera adaptada de sirgabouy en Mapillary, CC BY-SA 4.0](../../../../../web/public/textures/rivera/CREDITS.md) · [Licencia CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Datos de la Intendencia de Montevideo y © OpenStreetMap contributors, ODbL. Torino de FrankFkN y C-Élysée de Nieve5677, adaptados bajo CC BY 4.0.

Mientras se capturaban las tres tomas sobre la misma base se integraron [#570](https://github.com/joaquin-p-olivera/montevideo-drive/pull/570) para comercios y [#569](https://github.com/joaquin-p-olivera/montevideo-drive/pull/569) para personajes. Ver [la pasada específica de comercios de TA](https://github.com/joaquin-p-olivera/montevideo-drive/blob/5a334cb43e91b1c1fc3eaca39cae19582ea0bd9c/docs/art/technical/rivera/integration/shops/gt.mp4) en su propio encuadre. Estas muestras no certifican esos dos cambios. No se midieron rendimiento en M2, parpadeo a 60 Hz, calles fuera del tramo ni noche con lluvia.
