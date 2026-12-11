# MVP · Ronda de Parcelas

## Decisión en los primeros 30 minutos

Revisar el reto completo, condiciones de entrega, recursos AWS asignados, reglas sobre herramientas y duración real del pitch. Las diapositivas disponibles eligen un eje asociado a El Niño, prohíben plagio y reutilización de soluciones previas, y describen los proyectos como prototipos. Partimos de un diseño original y usamos las ponencias como referencias técnicas. La captura sobre USAT e INIA es una pista de contexto pendiente de verificación y el MVP no implica una alianza con esas instituciones.

**Hipótesis de usuario.** Tras lluvias fuertes, un coordinador de campo debe decidir qué parcela revisar primero con información dispersa. Mostramos una cola priorizada y tres señales explícitas por parcela para que pueda programar una inspección y confirmar que quedó registrada.

## Alcance y aceptación

1. Abrir la URL de Amplify desde móvil o escritorio y entrar al escenario de demo. El escenario se identifica como simulado y presenta al menos una parcela en cada nivel de prioridad.
2. Elegir la parcela de mayor prioridad y ver sus observaciones y la explicación de la regla. El orden y el detalle usan la respuesta de la API.
3. Programar una inspección. La acción permanece al recargar en el mismo navegador, no se duplica al repetirla y otra sesión de demo tiene su propia cola.
4. El equipo puede desplegar el backend con CDK y encontrar los eventos de una solicitud mediante su identificador en CloudWatch.

El corte inicial usa un escenario, una acción que escribe y una vista de confirmación. Si sobra tiempo tras probarlo, una comparación de escenarios puede mostrar cómo una observación distinta cambia la prioridad. La visualización de parcelas es esquemática y los datos son ficticios.

## Arquitectura de referencia

**Navegador → Amplify Hosting** sirve Astro estático con un componente React para la consola de parcelas. **Navegador → API Gateway HTTP API → Lambda → DynamoDB** consulta el escenario y conserva la cola de cada sesión de demo. CDK define el backend y CloudWatch concentra los registros y el indicador de 5xx si hay margen. Amplify Hosting se administra desde un único responsable, con `amplify.yml` en la raíz y el artefacto de frontend en `apps/web/dist`.

Las sesiones son UUID v4 aleatorios del navegador y delimitan datos sintéticos de la demo. Se aplican validación, límites de solicitudes, expiración lógica y TTL para la tabla. Usar únicamente datos sintéticos. Un uso operativo requeriría controles de acceso y validación de las reglas con especialistas.

## Orden de integración

| Momento relativo | Salida |
| --- | --- |
| Inicio a +30 min | Alcance confirmado, contrato aprobado y cuenta/región comprobadas. Iván abre la spec de Kiro. |
| Hasta +90 min | Iván navega el flujo con el fixture compartido. Piero prueba el handler. Álvaro sintetiza CDK y deja una app o rama de Amplify identificada. |
| Objetivo +3 h | API y URL de Amplify conectadas. Alta persistente, recarga, doble envío y aislamiento probados. |
| 90 min antes de entregar | Cortar mejoras si la demo integrada todavía falla. Avanzar con un solo escenario y una sola interacción visual. |
| 45 min antes de entregar | Congelar `main`, anotar SHA y última versión estable, capturar demo real y ensayar. |

Si el acceso de Amplify al repositorio se demora, Álvaro publica el mismo build estático mediante despliegue manual de Amplify Hosting. Si la API queda inaccesible en el ensayo, la variante local con fixtures se anuncia como simulación. La evidencia del despliegue y de la persistencia se muestra solo cuando existan y hayan sido comprobadas.

## Rúbrica y evidencia para el jurado

| Criterio de las bases | Puntos | Qué mostrar |
| --- | ---: | --- |
| Funcionalidad | 25 | Seleccionar, programar y recargar en la URL de Amplify. |
| Comprensión del problema | 20 | Explicar quién prioriza, qué decisión toma tras las lluvias y qué señales le faltan. Presentar esa hipótesis con contexto local verificable. |
| Innovación y creatividad | 15 | Mostrar cómo la selección en el terreno esquemático conecta tres observaciones con una prioridad explicable y una acción. |
| Uso de Kiro | 15 | Mostrar spec, criterios de aceptación, una tarea ejecutada y una revisión concreta hecha en Kiro durante el evento. |
| Calidad técnica | 15 | Mostrar CDK, contrato probado, escritura idempotente y evidencia de CloudWatch. |
| Presentación y demo | 10 | Contar una historia completa y ensayada con el enlace, una captura de respaldo y un cierre sobre impacto y límites. |

Referencias de trabajo: [Kiro Specs](https://kiro.dev/docs/specs/), [build de Amplify Hosting](https://docs.aws.amazon.com/amplify/hosting/userguide/build-settings.html) y [acceso a GitHub para Amplify](https://docs.aws.amazon.com/amplify/hosting/userguide/setting-up-GitHub-access.html).
