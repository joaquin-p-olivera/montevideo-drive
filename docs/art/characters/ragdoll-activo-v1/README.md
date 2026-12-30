# F0-133 · Ragdoll activo v1

[Caída en carrera](caida.mp4) · [Tropiezo al frenar](tropiezo.mp4) · [Grupo en Rivera, 30 s](rivera-30s.mp4) · [Prueba técnica de los dos rigs](direcciones.mp4)

En Play, bajá del GT con **F** frente al TaTa de Rivera. Alcanzá por detrás a un peatón que camine solo por la vereda manteniendo **Shift**. Repetí la maniobra soltando Shift antes de alcanzarlo. La velocidad de entrada, la dirección y el espacio para caer determinan la respuesta. El cambio está activo de forma predeterminada y se aplica solo a los NPCs.

[![La peatona adelanta un brazo para protegerse](caida.jpg)](caida.mp4)

[![Al frenar, un paso más alto ayuda a recuperar el equilibrio](tropiezo.jpg)](tropiezo.mp4)

## Qué se simula

La [interacción v2](../interaccion-fisica-v2/README.md) sigue decidiendo si hay roce, tropiezo, apoyo o caída. El impacto de un vehículo tiene prioridad y conserva la trayectoria de la pelvis que calcula el [sistema de atropellos](../../../../web/src/babylon/fall.js). El tiempo de recuperación, la ruta y los controles de la jugadora se mantienen.

El [controlador](../../../../web/src/babylon/active-ragdoll.js) sigue las poses de referencia con 11 articulaciones motorizadas y 13 grados de libertad sobre el rig de 80 huesos. Usa los ejes de la pose neutra y conserva las longitudes. Cada motor integra velocidad y ángulo en subpasos de hasta 1/120 s. La dirección, el lado y la intensidad del golpe modifican el impulso inicial. Los brazos se abren de forma asimétrica, el cuello se recoge y las rodillas flexionan. Los motores ceden al principio y recuperan rigidez al levantarse.

El contacto con el piso, los vehículos y los contenedores se muestrea sobre el rig ya apoyado. Las fuerzas de contacto y la gravedad generan un momento alrededor de cada eje para el paso siguiente. La propia pose limita la penetración en el piso y los topes articulares evitan invertir codos y rodillas. Se reutiliza la física de Play sin incorporar otro motor, modelos ni animaciones descargables.

El [reparto](../../../../web/src/babylon/urban-cast.js) asigna hasta cuatro simulaciones dentro de 16 m del observador, con prioridad para los atropellos y después por proximidad. Fuera de ese presupuesto se conserva la representación anterior. Al terminar la reacción o liberar el actor se descarta su estado.

### Límites

Es una simulación híbrida. El desplazamiento global y la secuencia de incorporación siguen guiados. El contacto se aproxima con puntos de apoyo, radios y cajas. Puede haber deslizamiento o intersecciones de ropa y extremidades. No hay autocolisión completa, transferencia de fuerza al vehículo ni simulación física de los 80 huesos.

## Captura y medición

Base `cbb49ae` (#569). Ambas versiones usan la misma peatona, semilla, cámara inicial y teclas por comparación. Se grabó el juego compilado en Chromium 156 con WebGL 2 y SwiftShader a 1920 × 1080. El grabador usa `play.html?test=1&renderer=webgl` para controlar el reloj a 60 Hz y leer contadores. Inicia la partida, baja del auto y mueve a la jugadora con los controles normales. Los videos muestrean 12 cuadros por segundo de simulación. Las comparativas muestran los dos recortes sincronizados y luego una repetición de la nueva versión a media velocidad y cuadro completo.

| Prueba | Cuadros con motores | Distancia mínima en ambas versiones | Llamadas de dibujo, mediana / p95 antes y después |
| --- | ---: | ---: | ---: |
| Carrera | 45 de 61 | 0,582 m | 601 / 602 |
| Frenada | 16 de 35 | 0,577 m | 601 / 602 |

El [registro de Play](play.json) incluye los índices activos, bytes residentes y primer instante observado de cada reacción. La carga de sectores puede variar entre ejecuciones. La [prueba técnica](direcciones.mp4) muestra F11 y M12 a 24 fps en el visor de rigs con impulsos controlados de 5,1 m/s hacia atrás y de costado.

También probé abrir `play.html` sin parámetros y sin la interfaz de pruebas. Con la grabación grupal en paralelo, el primer cuadro WebGPU superó el tiempo de espera y Play activó WebGL 2 compatible. Al repetirlo sin capturas en curso, arrancó directamente en WebGPU. En ambas pruebas pude bajar del GT con F, caminar y guardar el avance. Estas comprobaciones verifican el arranque y los controles. La evidencia visual del contacto corresponde a WebGL 2.

### Grupo en Rivera

El menú está configurado en 300 peatones para el barrio. La escena conserva los 360 cuadros consecutivos de 30 segundos. Cinco NPCs reaccionan a la jugadora. El peatón con chaleco pierde el equilibrio a los 2,42 s y completa la reacción a los 6,08 s. La cámara lo sigue desde el costado y un poste tapa parte de la escena. A los 24 s se cruzan otros dos peatones. Hubo 44 cuadros con motores activos, con una separación mínima de 0,595 m en el recorrido. En toda la toma la mediana de llamadas de dibujo fue 507 y el p95 fue 534. El límite de cuatro cuerpos simultáneos se comprueba por separado en la prueba de reparto.

### CPU por paso de simulación

[Resultados de las tres ejecuciones](cpu.json). Node 24.22.3 y Babylon NullEngine, con 100 peatones y 60 vehículos. El [banco de pruebas](../../../../web/tools/babylon/contact-bench.mjs) actualiza jugadora, reparto, tráfico y rigs en una ruta controlada con suelo plano. Se alternan las versiones con dos recorridos de calentamiento y seis medidos de 810 pasos a 60 Hz por versión y ejecución. La caída ocupa 223 pasos por recorrido. Las cifras son la mediana de las tres mediciones de cada estadístico.

| Muestra por versión y ejecución | Mediana anterior | Mediana activa | p95 anterior | p95 activo |
| --- | ---: | ---: | ---: | ---: |
| Recorrido, 4860 pasos | 1,260 ms | 1,242 ms | 2,167 ms | 2,352 ms |
| Solo caída, 1338 pasos | 1,312 ms | 1,339 ms | 2,166 ms | 2,371 ms |

En la caída el incremento de la mediana fue de 0,027 ms y el del p95 de 0,205 ms. Los resultados varían entre corridas. Se mide CPU sin rasterización. Quedan por medir los FPS y el costo en GPU en hardware físico con PE.

### Reproducción

1. Compilar la base y la rama con `npm run build:babylon` desde el directorio `web` de cada checkout, con dependencias instaladas.
2. Desde una carpeta vacía, usar [player_balance.py](../../../../art/characters/diversity/player_balance.py) con Python, Playwright, Chromium, Pillow y FFmpeg. Pasar como primer argumento `before-caida` o `before-tropiezo` y como segundo la carpeta `web/public` de la base. Repetir con `after-caida`, `after-tropiezo` y `active-group` contra la rama. Exportar con `active-compare` y la carpeta de destino.
3. Para los ángulos complementarios ejecutar `python3 art/characters/diversity/balance_review.py direcciones.mp4 --active` desde la raíz.
4. En `web`, ejecutar tres veces `node tools/babylon/contact-bench.mjs /ruta/base/web --active`. Para las comprobaciones de rigs, prioridad, límite de actores y reinicio, ejecutar `node --test tools/babylon/impact.test.mjs tools/babylon/urban-cast.test.mjs` y `npm run lint`.
