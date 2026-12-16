# Buceo a nivel de calle

Comparación entre `f31c3be` y el renderizador de `9616cf1`. Las imágenes son capturas del simulador. Abrí cada una para ver el detalle a 864 × 422. El [registro por cámara](mediciones.json) conserva posición y contadores.

## Qué mirar en Ultra

| Escena | Antes | Con el PR |
|---|---|---|
| Verdi · persiana, puerta y reja | ![Base de Verdi · persiana, puerta y reja](pre-porton_verdi.jpg) | ![Cambio de Verdi · persiana, puerta y reja](post-porton_verdi.jpg) |
| Rivera · garaje | ![Base de Rivera · garaje](pre-porton_rivera.jpg) | ![Cambio de Rivera · garaje](post-porton_rivera.jpg) |
| Verdi · ladrillo y juntas | ![Base de Verdi · ladrillo y juntas](pre-ladrillo.jpg) | ![Cambio de Verdi · ladrillo y juntas](post-ladrillo.jpg) |
| Solano López · setos y muro | ![Base de Solano López · setos y muro](preG-seto.jpg) | ![Cambio de Solano López · setos y muro](postG-seto.jpg) |
| Solano López · arbolado | ![Base de Solano López · arbolado](pre-troncos.jpg) | ![Cambio de Solano López · arbolado](post-troncos.jpg) |
| Rambla · cordón y pavimento | ![Base de Rambla · cordón y pavimento](pre-cordon.jpg) | ![Cambio de Rambla · cordón y pavimento](post-cordon.jpg) |
| Solano López · vehículo estacionado | ![Base de Solano López · vehículo estacionado](pre-vehiculo.jpg) | ![Cambio de Solano López · vehículo estacionado](post-vehiculo.jpg) |
| Solano López · ventanas a las 22 h | ![Base de Solano López · ventanas a las 22 h](preG-dobles_night.jpg) | ![Cambio de Solano López · ventanas a las 22 h](postG-dobles_night.jpg) |
| Rivera · vereda mojada a las 22 h | ![Base de Rivera · vereda mojada a las 22 h](preG-vidriera_mojada.jpg) | ![Cambio de Rivera · vereda mojada a las 22 h](postG-vidriera_mojada.jpg) |
| Rivera · cruce a las 23.45 h | ![Base de Rivera · cruce a las 23.45 h](pre-noche_seca.jpg) | ![Cambio de Rivera · cruce a las 23.45 h](post-noche_seca.jpg) |

Las chapas plegadas se dibujan a menos de 23 m. Marcos, herrajes y travesaños se ven a menos de 48 m. La base conserva el hueco de cada acceso. En los setos, los brotes aparecen a menos de 26 m. Los troncos cercanos tienen raíces acanaladas y una bifurcación adicional por rama principal.

El ladrillo usa la media lineal de la textura para conservar el color de cada frente. La madera, el revoque y los muros de los jardines varían con la exposición y la humedad. Las juntas siguen la longitud de cada tramo de cordón. El desgaste del pavimento se calcula alrededor de los troncos presentes en la escena.

El dibujo de los neumáticos gira con las ruedas. Se filtraron el grano de la pintura y los prismas de las ópticas a distancia. Los seis modelos conservan dimensiones y contacto con el piso. Se ahorran 144 triángulos por vehículo lejano al omitir caras ocultas.

De noche, 209 paños de ventanas altas reciben luz con un patrón estable. Las barandas quedan excluidas. Los accesos vidriados tienen luz tenue y las vidrieras proyectan luz sobre la vereda según sus dimensiones. Las superficies mojadas de Ultra reutilizan ese mapa. La ocupación, el desgaste, los herrajes y las variaciones de vegetación son aproximaciones gráficas.

## Alta

| Escena | Antes | Con el PR |
|---|---|---|
| Frente residencial | ![Base de Frente residencial](preH-183.jpg) | ![Cambio de Frente residencial](postH-183.jpg) |
| Vista desde el vehículo | ![Base de Vista desde el vehículo](preH-auto.jpg) | ![Cambio de Vista desde el vehículo](postH-auto.jpg) |
| Comercios a las 22 h | ![Base de Comercios a las 22 h](preN-locales_night.jpg) | ![Cambio de Comercios a las 22 h](postN-locales_night.jpg) |

## Comparación geográfica

Las siguientes cámaras usan la posición redondeada y el rumbo de la foto. Altura, inclinación, campo visual y luz son aproximados. El juego muestra el mediodía incluso cuando la referencia se tomó al atardecer.

| Referencia externa | Simulador |
|---|---|
| [Solano López hacia el noroeste · 24/04/2025](https://www.mapillary.com/app/?pKey=1722182624999780) | ![Solano López hacia el noroeste](post-1722182624999780.jpg) |
| [Solano López hacia Rivera · 29/04/2026](https://www.mapillary.com/app/?pKey=944217058411599) | ![Solano López hacia Rivera](post-944217058411599.jpg) |
| [Rivera hacia el este · 21/03/2026](https://www.mapillary.com/app/?pKey=1379657237250733) | ![Rivera hacia el este](post-1379657237250733.jpg) |

En la vista hacia el noroeste se reconocen la curva de More y la galería de Diamantis. La posición aparente del cruce en la toma hacia el sur difiere de la foto. En Rivera hacia el este se aprecia más arbolado en la referencia y todavía faltan varios frentes comerciales. Esas imágenes no bastan para asignar cada local a una parcela.

El [frente con dos setos](https://www.mapillary.com/app/?pKey=479488139994010) se distingue en una toma del 18/11/2016. Las vistas de detalle se acercan al muro para evitar el contenedor. La toma permite comprobar el hueco entre ambos setos, pero su estado actual sigue pendiente de confirmar. La [Rambla del 17/06/2026](https://www.mapillary.com/app/?pKey=36371524495827848) muestra diferencias en el separador y en los edificios de fondo. Queda pendiente cotejar su geometría. La cobertura se mantiene en 160 modelos personalizados y 79 elevaciones inferidas.

Datos de la Intendencia de Montevideo. Referencias de [Mapillary y sus colaboradores](https://www.mapillary.com/) bajo [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Cartografía de [© colaboradores de OpenStreetMap](https://www.openstreetmap.org/copyright). Las fotos se consultaron externamente y se conservan los créditos de materiales del visor.

## Costo de dibujo

| Muestra | Métrica | Antes | Con el PR | Variación |
|---|---|---:|---:|---:|
| Ultra · 31 vistas | Llamadas de dibujo | 21.719 | 21.884 | +0,76 % |
| Ultra · 31 vistas | Triángulos | 158.195.238 | 128.509.925 | -18,76 % |
| Alta · 10 vistas | Llamadas de dibujo | 5.536 | 5.581 | +0,81 % |
| Alta · 10 vistas | Triángulos | 39.467.469 | 37.307.517 | -5,47 % |

Suma de un cuadro por vista, con las pasadas que registra el simulador. Incluye saltos de cámara que fuerzan la actualización completa del reflejo en Ultra. Al conducir, el motor reparte la captura entre seis cuadros y puede reutilizarla en reposo. Los herrajes y brotes agregan lotes cercanos. Los resultados dependen del recorrido.

El recorte de Ultra se hace una vez por cubo de reflejo y contempla las seis caras, incluso lo que queda detrás del jugador. La prueba geométrica usa 8.739 instancias de vidrio y acabados. Conserva 1.953 en Rivera y Solano López, 2.218 en Solano al sur de Verdi y 699 en Rivera hacia el este. La prueba compara las cajas de cada pieza con los límites del cubo y repite el primer control al final del recorrido.

Equipo de prueba con Linux, AMD EPYC 9V74, cuota de 2 CPU y 8 GiB de memoria. Chromium 156.0.8078.79 con SwiftShader, semilla 42, 48 peatones, furgón y tráfico dinámico desactivado. Sin errores de carga, consola ni sombreadores en estas tandas. Queda por medir la fluidez en una Mac física.

## Repetir las comparaciones

Compilá ambas revisiones con `npm ci` y `npm run build` desde `web/`. Usá las herramientas del PR para las dos versiones y cambiá `PUBLIC` y `OUT` en cada ejecución. La serie nocturna de Alta fija la hora directamente porque el selector de clima solo actúa en Ultra. Cada línea abre una sesión nueva.

```bash
cd web
PUBLIC=public
OUT=/tmp/detalle
node tools/check-solano.mjs
node tools/check-light.mjs
node tools/check-exteriors.mjs
node tools/check-pavement.mjs
node tools/check-vehicles.mjs
PE_QUALITY=ultra PE_VIEWS="dobles porton porton_verdi porton_rivera celosia ladrillo 183 986 tata locales vehiculo arbol troncos cordon asfalto auto altura 1722182624999780 944217058411599 1379657237250733 lluvia tata_wet locales_night 944217058411599_night porton_verdi_night vehiculo_night noche_seca" python tools/coast.py "$OUT/ultra" --public "$PUBLIC" --district
PE_QUALITY=ultra PE_VIEWS="seto seto_frente dobles_night vidriera_mojada" python tools/coast.py "$OUT/cerca" --public "$PUBLIC" --district
PE_QUALITY=high PE_VIEWS="dobles porton_verdi 183 vehiculo arbol galeria auto altura" python tools/coast.py "$OUT/alta" --public "$PUBLIC" --district
PE_QUALITY=high PE_VIEWS="locales_night noche_seca" python tools/coast.py "$OUT/noche" --public "$PUBLIC" --district
```
