# Coordinación de sesiones de Codex

## Antes de asignar

1. Dot consulta la hoja de ruta del equipo (Tareas, Cómo trabajar, Mensajes
   y Validación gráfica). La hoja conserva prioridades, responsables y estados.
   Revisá los mensajes del equipo y de Todos al abrir y cerrar el turno.
   Los cambios en la hoja requieren autorización. Si falta una fila o issue,
   pedí su registro y enlace por el canal autorizado.
2. Buscá el ID y el alcance en issues, ramas, PR abiertos y cerrados y sesiones
   anteriores. Si hay trabajo activo, enlazalo y consultá al dueño. Si coinciden
   archivos, acordá quién los toca antes de avanzar. Un cambio de sesión
   no libera la reserva.
3. Contrastá `git status --short --branch`, `git rev-parse HEAD` y
   `git ls-remote origin refs/heads/main`. Para trabajo nuevo, partí de ese
   main verificado. Si aparece Three.js en lugar de Babylon.js, revisá la
   base. Si hay cambios ajenos, preservalos en su checkout y trabajá aparte.
4. Contrastá cada dependencia con su criterio. Si requiere merge, verificá
   el PR integrado y el SHA resultante en main. CI verde es insuficiente.
   Dejá las bloqueadas sin asignar y anotá en el issue qué falta.
5. Dot registra una única reserva por ID de tarea y turno antes de despachar.
   Serializa las asignaciones y comprueba también reservas de turnos anteriores.
   Ante un evento repetido o una respuesta incierta, consultá la reserva y el
   trabajo existente antes de actuar. Mantené un dueño y una rama por tarea.

## Aceptación y entrega

Dot usa mensajes directos para asignar, preguntar y hacer relevos entre
[roles](roles.md). El destinatario confirma por el mismo canal. Hasta esa
aceptación, la reserva sigue pendiente. Usá este resumen para el relevo.

> ID e issue · responsable · rama · SHA base y último SHA verificado · contrato
> de entradas y salidas · archivos reservados · dependencias · criterios de
> aceptación · evidencia · bloqueo o próximo paso reproducible.

El [issue](../../.github/ISSUE_TEMPLATE/task.md) conserva el estado, decisiones,
dependencias y checkpoint. Documentá acuerdos reutilizables en el repo.
El [PR](../../.github/pull_request_template.md) contra main contiene los cambios
y las pruebas. Registrá qué se midió, qué falta y cómo repetirlo. Usá solo
información pública en issues, commits, adjuntos y PR. Excluí credenciales,
guiones inéditos y fotos originales de Mapillary.

Seguí los estados de la hoja. Pasá de Pendiente a En curso al aceptar y a
En revisión con el PR enlazado. Solo tras el merge de Joaquín corresponde
Hecho. Si se abandona por decisión del equipo, documentá el motivo de Descartado.
Solo quien esté autorizado sincroniza la hoja. Sin auto-merge ni cambios de
permisos, protección de ramas o workflows. Incluso documentación en main
activa [Pages](../../.github/workflows/pages.yml).

## Evidencia según el alcance

- **Gráficos.** Probá Babylon.js en la entrada real afectada. Registrá SHA,
  ruta, navegador, hardware, backend, calidad, resolución, cámara, hora,
  vehículo, población y recorrido. Repetí las condiciones antes y después,
  adjuntá tomas y mediciones y pedí revisión a otra persona o sesión.
  Etiquetá las capturas por software. Los FPS en M2 requieren medir en M2.
  Una prueba de laboratorio certificada deja pendiente la validación en Play.
- **Territorio.** Seguí el [runbook de expansión](../architecture/regional-continuous.md).
  Verificá el objetivo, run ID, certificado y último checkpoint restaurable.
  Revisá ejecuciones activas, en cola y recuperaciones posteriores incluso
  si una falló. No dupliques dispatch ni uses Re-run jobs para la cadena.
  Ante respuesta ambigua comprobá Actions y los inputs antes de decidir.
  El protocolo por sí solo no autoriza iniciar campañas.

## Turno y cuota

Usá America/Montevideo e identificá el turno por su fecha de inicio. De
20:00 a 04:00 del día siguiente, Dot admite hasta tres agentes activos en
total durante el piloto. A las 04:00 cierra las asignaciones y registra los
checkpoints. No inicia trabajos nuevos fuera de la ventana.

Si la cuota está por agotarse, guardá los avances en commits remotos
autorizados de la misma rama. Verificá el SHA remoto, las pruebas realizadas
y el paso para retomar. Si el push falla, registrá el SHA local y la falta
de respaldo remoto. Esperá la recuperación sin comprar créditos. Para retomar,
revisá ventana, reserva, cupo y dependencias.

A las 18:00 del día siguiente al inicio, Dot envía a Joaquín un único informe
privado con PR, SHA, evidencia, bloqueos, cuota y decisiones pendientes.
Comprobá el registro privado del turno antes de enviar y guardá la confirmación.
Si el resultado es incierto, verificá la entrega antes de repetir.
