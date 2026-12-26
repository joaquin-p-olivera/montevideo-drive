# Rivera y Solano López · Dirección artística

[Auditoría anotada · ocho zonas desde el GT](audit/README.md) ·
[Ver la comparación entre el juego y el concepto artístico](concept/README.md)

[F0-51](https://github.com/joaquin-p-olivera/montevideo-drive/issues/361) · [Piloto de 300 × 300 m](https://github.com/joaquin-p-olivera/montevideo-drive/issues/359) · Primera revisión para Joaquín

**Conservaría el giro de Showcase como referencia de composición. Todavía no lo aprobaría como objetivo de calidad.** El semáforo suspendido, las torres sobre la avenida, el cambio a escala baja y las chapas verdes permiten orientarse. En cambio, si tapo los nombres de los negocios, cuesta encontrar la entrada y reconocer dónde termina un padrón y empieza el siguiente. Invertiría el próximo presupuesto visible entre el cordón y el primer alero.

[Brief del módulo](storefront.md) · [Prueba desde el jugador y presupuesto visual](review.md)

## Qué sostiene el diagnóstico

- [#352, revisión 0fd8bf3][local]. Revisé las ocho parejas de arquitectura. En [terraces antes][tb] y [después][ta] se recuperan los retornos de los balcones. En [mural][m] ahora hay cortinas, rejas y sombra de antepecho. También se leen con [lluvia][r]. En [tower][t] el volumen cálido se separa de las torres frías. En [drive][d] el árbol tapa buena parte de esa ganancia. Preservar el canto de losas y el giro de la esquina antes que los interiores de los pisos altos.
- En [architecture/compare.mp4][v], comparar 0,00 con 2,40 s y 2,00 con 4,40 s. Al principio cambia el cuerpo superior izquierdo. Al doblar ya mandan el cordón, la sombra y los carteles a la derecha. En [peak/compare.mp4][p], 5,00–5,50 s, el cartel sale del cuadro y queda expuesta la hilera de locales. Peak es una iteración anterior de luz. Comparar dentro de cada clip. Son 18 muestras por pasada a 7,5 y 6 Hz respectivamente, repetidas cuatro cuadros cada una. No atribuir los saltos de muestreo al juego.
- [#358, revisión 4dd0425][regional], corredor opcional a 850 m. En el [control][rb] se repite el ladrillo a ambos lados. En el [resultado][ra] hay quiebre de color, vanos en profundidad y rejas a la derecha. La muestra de 16 sectores incluye 298 tramos medidos y 2.169 estimados. Los 37.101 frentes adicionales son cobertura general estimada. No certifican el aspecto de esta esquina. Nunca puntuar esas imágenes como el antes y después de Buceo.

## Tres prioridades, en orden de lectura al manejar

| Defecto y evidencia | Intervención y dueño | Aceptación propuesta en el piloto |
|---|---|---|
| **1 · Planta baja sin jerarquía.** En [drive][d] la base izquierda de Diamantis es una franja de paños oscuros casi iguales. En [shops][s] y [grido][g] hay fondo y mobiliario, pero la puerta comparte plano aparente con la vidriera. De [noche][n] gana el rótulo. | TA separa umbral, jamba y fondo en el kit. PE prueba luz lateral y reflejo que deje ver el interior. Aplicar al frente autorizado, sin asumir que el módulo pertenece a Diamantis. | Desde 15 m a 45°, con textos tapados, DA y TA señalan por separado el mismo acceso. A 3 m el fondo se desplaza respecto del marco al caminar. Repetir de noche sin perder el borde del umbral. |
| **2 · Piso continuo de maqueta.** En [shops][s] y [giro a 3,00 s][v] la misma cuadrícula corre del local al poste. En [understory][u] los troncos atraviesan la baldosa sin transición visible. | TA diseña cortes, alcorque y reparación compatibles con la evidencia de DE. PE integra contacto, rugosidad y filtrado en rasante. Conservar la trayectoria del cordón. | En dos frentes contiguos y un árbol, identificar junta de obra, transición al pie y borde del cordón en el giro y a pie. Cero juntas que crucen el hueco del árbol, sombras flotantes o patrones que centelleen. |
| **3 · Arbolado que aplana la calle al bajar detalle.** En [#358 después][ra] las masas verde claro cortan el cielo como bloques y ocultan cornisas. [Understory][u] muestra una alternativa con ramas y vacíos. Es un riesgo de transferencia entre escenas, sin evidencia de ese salto en #352. | TA conserva bifurcación, asimetría y huecos de copa en niveles intermedios. PE iguala valor de sombra y silueta entre niveles. DE confirma posiciones. | Marcar dos huecos grandes y una horqueta en A. Al pasar de 40 a 15 m en B siguen identificables donde A los muestra. Cero cambios súbitos de masa o sombra en ida y vuelta. Repetir en otra cuadra. |

## Cómo se debe sentir la calle

**Una tarde de actividad cotidiana en Buceo.** A 40 m se reconoce el cruce por alturas, verde de las señales y asfalto reparado. A 15 m una marquesina da sombra a la entrada y una medianera gastada corta el ritmo. A 3 m se entiende qué se repintó, por dónde se entra y dónde escurre el agua. La ciudad debe seguir siendo reconocible al apagar los textos comerciales.

- **Color.** Muestras de intención propias en sRGB, orientativas para la imagen diurna. Asfalto seco `#585652`, baldosa `#A29B8B`, revoque cal `#C6BBA3`, ladrillo `#925D46`, follaje en sombra `#394C36`, chapa verde `#29554C`. Reservar rojo y amarillo intensos para decisiones de tránsito y acentos puntuales. Calibrar albedos con DE por material. Estos colores no son mediciones ni valores para hornear luz.
- **Luz.** A las 16 h, sol tibio sobre cornisas, cielo algo frío en sombra, distancia con contraste decreciente. Fijar balance y exposición por pareja. Comparar en gris el blanco de la senda, el revoque al sol y la jamba bajo alero. Mantener textura en los dos primeros y separación del vidrio en la última. A las 21:30 iluminar el fondo habitado antes de subir emisión del cartel. Con lluvia, variar brillo por drenaje y tránsito.
- **Escala y uso.** Respetar anchos, retiros, esquinas, alturas y orientación de DE. Separar dato medido, estimación y decisión de arte por atributo. Conservar encuentro entre torre, comercio bajo, persiana, medianera y cables donde corresponda. Una reparación termina en una junta. El óxido baja de una fijación y el roce se concentra junto al tirador. Dejar superficies tranquilas.
- **Densidad.** Agrupar sombra, mobiliario y actividad junto al local. Reservar el paso peatonal, la línea de semáforos y el interior de la curva. Alternar copas permeables con tramos de cielo según inventario. Usar nombres de calle corroborados, precios en pesos y textos propios breves. Evitar repetir la misma oferta en cada paño.
- **Personas y vehículos.** Verificar a escala métrica un peatón junto a la puerta y el GT junto al cordón. En el mismo cuadro deben coincidir dirección de sombras, apoyo de pies y neumáticos, y transición de sol a sombra. La chapa puede reflejar cielo, la ropa conserva pliegues mates y el vidrio revela un segundo plano. Revisar al cruzar la sombra del edificio.

### Procedencia

Los enlaces apuntan a renders y documentación del proyecto. [Notas de captura y referencias de PE][notes]. El tratamiento propuesto es original. Para cotejo geográfico usar la pose equivalente y las fuentes permitidas de DE en privado. Registrar ID, fecha, licencia, encuadre y discrepancias. No se cotejó aquí una foto externa ni se redistribuyen fotografías. Joaquín decide la aprobación artística y el merge.

[local]: https://github.com/joaquin-p-olivera/montevideo-drive/pull/352
[regional]: https://github.com/joaquin-p-olivera/montevideo-drive/pull/358
[rb]: https://github.com/joaquin-p-olivera/montevideo-drive/blob/4dd0425ecdc25be775106e417c7355ab23e1b7d2/docs/architecture/regional-estimates-before.jpg
[ra]: https://github.com/joaquin-p-olivera/montevideo-drive/blob/4dd0425ecdc25be775106e417c7355ab23e1b7d2/docs/architecture/regional-estimates-after.jpg
[u]: https://github.com/joaquin-p-olivera/montevideo-drive/blob/0fd8bf3505b8cdca5c4795fb3d0ba40f6f9edda1/docs/buceo/rivera-trial/showcase/models/after/understory.jpg
[p]: https://github.com/joaquin-p-olivera/montevideo-drive/blob/0fd8bf3505b8cdca5c4795fb3d0ba40f6f9edda1/docs/buceo/rivera-trial/showcase/peak/compare.mp4
[v]: https://github.com/joaquin-p-olivera/montevideo-drive/blob/0fd8bf3505b8cdca5c4795fb3d0ba40f6f9edda1/docs/buceo/rivera-trial/showcase/architecture/compare.mp4
[notes]: https://github.com/joaquin-p-olivera/montevideo-drive/blob/0fd8bf3505b8cdca5c4795fb3d0ba40f6f9edda1/docs/buceo/rivera-trial/showcase/README.md
[tb]: https://github.com/joaquin-p-olivera/montevideo-drive/blob/0fd8bf3505b8cdca5c4795fb3d0ba40f6f9edda1/docs/buceo/rivera-trial/showcase/architecture/before/terraces.jpg
[ta]: https://github.com/joaquin-p-olivera/montevideo-drive/blob/0fd8bf3505b8cdca5c4795fb3d0ba40f6f9edda1/docs/buceo/rivera-trial/showcase/architecture/after/terraces.jpg
[d]: https://github.com/joaquin-p-olivera/montevideo-drive/blob/0fd8bf3505b8cdca5c4795fb3d0ba40f6f9edda1/docs/buceo/rivera-trial/showcase/architecture/after/drive.jpg
[r]: https://github.com/joaquin-p-olivera/montevideo-drive/blob/0fd8bf3505b8cdca5c4795fb3d0ba40f6f9edda1/docs/buceo/rivera-trial/showcase/architecture/after/rain.jpg
[s]: https://github.com/joaquin-p-olivera/montevideo-drive/blob/0fd8bf3505b8cdca5c4795fb3d0ba40f6f9edda1/docs/buceo/rivera-trial/showcase/architecture/after/shops.jpg
[t]: https://github.com/joaquin-p-olivera/montevideo-drive/blob/0fd8bf3505b8cdca5c4795fb3d0ba40f6f9edda1/docs/buceo/rivera-trial/showcase/architecture/after/tower.jpg
[m]: https://github.com/joaquin-p-olivera/montevideo-drive/blob/0fd8bf3505b8cdca5c4795fb3d0ba40f6f9edda1/docs/buceo/rivera-trial/showcase/architecture/after/mural.jpg
[g]: https://github.com/joaquin-p-olivera/montevideo-drive/blob/0fd8bf3505b8cdca5c4795fb3d0ba40f6f9edda1/docs/buceo/rivera-trial/showcase/architecture/after/grido.jpg
[n]: https://github.com/joaquin-p-olivera/montevideo-drive/blob/0fd8bf3505b8cdca5c4795fb3d0ba40f6f9edda1/docs/buceo/rivera-trial/showcase/architecture/after/night.jpg
