# Sprint 14 · Pruebas de Ultra en escritorio

Desde `web`, después de `npm run build`, con Playwright, Chromium y Pillow instalados en el entorno de desarrollo, ejecutar

```sh
python3 tools/compare-ultra.py /tmp/ultra --software
python3 tools/compare-ultra.py /tmp/partida --live-only --seconds 30 --width 1280
```

Si Chromium está instalado fuera del directorio de Playwright, indicar el ejecutable con la variable `CHROMIUM`. Se puede usar `--software` también en el segundo comando como control funcional. Las cifras de SwiftShader dependen de la CPU del entorno de pruebas. Para medir la Mac hay que ejecutar el juego en esa máquina.

## Comparar imágenes

La primera prueba usa una cámara a nivel de calle en Ta-Ta y otra en la orilla. Se captura el primer cuadro después del cambio de posición y los dos desplazamientos siguientes. Cada llamada mueve la cámara y avanza una vez el reloj de simulación del modo de pruebas. Se fija la semilla aleatoria, la hora, el clima, el tráfico y la resolución interna. El modo de pruebas omite el limitador de cuadros y la resolución dinámica para que las imágenes sean comparables.

Cada variante se abre en una página nueva con un único cambio respecto a la base de Ultra.

| Serie | Qué permite comprobar |
| --- | --- |
| base | Configuración de referencia con reutilización del reflejo en el interior |
| seaReuse | Comportamiento anterior con `seaReuse=0`. Verificar el ahorro en Ta-Ta y preservar la costa |
| aoHalf | Con `aoHalf=1`, buscar halos, pérdida de relieve y parpadeo en los bordes |
| terrainLod | Con `terrainLod=1`, revisar juntas, horizonte y triángulos enviados al mover la cámara |

Para aislar una sola comparación se puede agregar `--variants terrainLod`. En `metrics.json`, cada entrada contiene la cámara, los triángulos, las llamadas de dibujo y los contadores del compositor. El total puede incluir otras pasadas. Los contadores miden trabajo enviado y no predicen el ahorro de tiempo en GPU.

Los PNG guardan el lienzo 3D sin interfaz. El archivo `diff-*.png` amplifica cuatro veces la diferencia absoluta de cada canal. En la escala de 0 a 255, `mae` es el error absoluto medio por canal y `peak` la diferencia máxima. `changedAny` cuenta todos los píxeles distintos y `changed` los que superan 12 niveles en algún canal. Revisar primero las diferencias concentradas en los bordes y comprobar si cambian entre cuadros. Una media baja puede ocultar un defecto pequeño pero visible.

## Verificar el límite de la partida

La segunda prueba abre la partida normal con un enlace antiguo que solicita calidad baja y 60 FPS. Verifica que la configuración efectiva sea Ultra a 30 FPS, que los selectores no estén visibles y que el auto reciba la tecla W. Cuenta como máximo una entrega por intervalo de animación del navegador si el contador de renderizado avanzó. Registra los intervalos, el p95, el máximo, las pausas de al menos 70 ms y el rango de anchos internos. El control del límite admite un cuadro de tolerancia en la ventana completa. Una máquina que rinde 20 FPS también respeta el límite. Hay que evaluar por separado si sostiene la fluidez deseada.
