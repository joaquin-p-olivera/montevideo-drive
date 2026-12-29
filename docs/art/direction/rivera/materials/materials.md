# Guía de superficies · Buceo

[Volver a las cinco comparaciones](README.md) · [Kit comercial de TA](../../../technical/rivera/README.md)

## Qué debe contar cada superficie

En Rivera, el mantenimiento se lee en la diferencia entre una zanja reparada y el paño anterior. En el acceso comercial, en el canto pulido donde pisa la gente. En la Rambla, en la arena que se junta del lado protegido del cordón. Si la misma mancha funciona igual al girarla 180°, revisar qué la produjo.

Los rangos siguientes son **puntos de partida propuestos por DA** para autoría en seco. No son medidas de obra ni valores aprobados. Usar la escala de la geometría existente y validar dimensiones con DE. R es rugosidad perceptual de 0 a 1, sujeta a la convención del material del juego. Las cifras de detalle no autorizan mover bordes, alterar pendientes ni inventar infraestructura.

| Familia | Escala orientativa | R en seco | Señal de uso y forma de construirla |
|---|---|---|---|
| Asfalto | árido 3–10 mm, reparación 0,6–2 m de ancho | 0,72–0,90 | Dos mezclas de árido mate. Más compacto en rodadas. Máscara irregular de junta sellada y un cambio ancho de mezcla por intervención. Reducir el normal fino al alejarse. |
| Pintura vial | ancho del trazado actual, pérdidas de 1–4 cm | 0,52–0,73 | Conservar el eje y el borde continuo a distancia. Pérdidas pequeñas donde cruzan ruedas. Evitar franjas enteras desvanecidas. |
| Baldosa de vereda | usar el módulo del paño, junta 3–8 mm | 0,62–0,83 | Separar junta, cuerpo y canto. Variar por lote o reposición, nunca un color aleatorio por pieza. Las franjas rojas de la Rambla siguen el despiece original. |
| Hormigón de vereda | paños de 1–2 m | 0,68–0,88 | Grano fino, encuentro de coladas y una reparación localizada junto a una intervención existente. No repetir la misma fractura en cada paño. |
| Cordón y cuneta | desconchados 1–5 cm | 0,70–0,89 | Reservar la geometría para la silueta. Suciedad al pie, canto algo más claro. Mantener intactos el rebaje y el paso peatonal. |
| Revoque | grano 1–3 mm, escurridos 10–60 cm | 0,72–0,90 | Paños minerales claros con lavado bajo goterones y salpicadura baja. Evitar una franja de humedad idéntica en todas las fachadas. |
| Ladrillo visto | cara de referencia 24 × 6 cm, junta 1 cm | 0,70–0,88 | Mortero retraído. Alinear hiladas en esquinas y cortar en dinteles. Mantener variación por partida dentro de la misma familia de arcilla. |
| Hormigón visto | poros 2–8 mm, escala de losa existente | 0,66–0,86 | Diferenciar intradós, cara y vierteaguas. Añadir escurrido solo bajo puntos de descarga. |
| Metal pintado | desgaste 2–10 mm en bordes de uso | 0,35–0,60 | Pintura dieléctrica. Reservar respuesta metálica para metal expuesto. Óxido mate junto a fijaciones vulnerables, lejos de aluminio intacto. |
| Vidrio comercial | paños definidos por marcos, huellas a altura de mano | 0,08–0,20 | Separar marco, plano de vidrio y fondo con profundidad. Reservar huellas para tiradores. Verificar el acceso desde ambos sentidos. |
| Vidrio residencial | unidad de ventana y balcón existente | 0,12–0,26 | Cortinas o persianas agrupadas por vivienda detrás del vidrio. Variar ocupación antes que teñir cada ventana. |
| Pasto y arena | grupos de 0,3–1,5 m y claros mayores | 0,75–0,95 | Máscara según borde y exposición. Mantener algunos vacíos. Concentrar volumen cerca de la vereda y resolver la masa lejana en el suelo. |

## Entrega mínima del primer PR de TA

1. Trabajar sobre la base que incluya las ubicaciones resueltas de #536. Comparar una sola cuadra y una segunda muestra fuera del cruce. Registrar los SHA de control y propuesta. Si cambia PE entre tomas, reconstruir ambas sobre la misma revisión.
2. Entregar un conjunto reutilizable de calzada seca, demarcación, baldosa y cordón. Una hoja de muestras debe incluir regla de un metro, escala UV, origen, licencia y canales de cada recurso. Usar autoría original o recursos con redistribución permitida. Excluir fotografías de calle, recortes de los conceptos y sus logotipos.
3. Base de color en sRGB sin sombras pintadas. Normales y máscaras como datos lineales. Verificar orientación de normales y empaquetado en el material existente. Revisar mipmaps al ras y en movimiento. Reutilizar atlas y máscaras antes de sumar materiales por baldosa. Coordinar con PE cualquier shader nuevo.
4. Adjuntar pares a idéntica luz, recorrido y controles de costo indicados en la [auditoría](README.md). Dejar para la validación con PE el color final, los máximos especulares y el balance con cielo cubierto. La acumulación de agua y los reflejos de lluvia corresponden a fase 3.
