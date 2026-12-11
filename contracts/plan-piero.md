# Plan de Piero · Contrato, reglas y aceptación

Este plan actualiza `piero-velez.md` según el estado de GitHub. La base comprobada es `main` en `b50e5aa`. La API v1 ya incluye reportes de campo, escenario filtrado por sesión e inspecciones idempotentes. Surco funciona como motor local en el navegador. Las integraciones de chat, voz y WhatsApp quedan sujetas al acuerdo del equipo y a la entrega de los proveedores.

## 1. Encargo inmediato para Kiro

Trabaja en `piero/api` sobre el `main` remoto más reciente. Escribe dentro de `contracts/` y `services/api/`. Mantén la API v1 compatible y conserva los destinos de las ramas del equipo. Si el checkout de Kiro tiene cambios anteriores, usa una copia limpia del remoto y conserva ese trabajo aparte.

### A. Ampliar la aceptación de reportes en el backend

- Revisa `services/api/test/unit/field-reports.test.ts` y `services/api/test/acceptance/api-contract.test.ts`. Conserva las comprobaciones que ya cubren el router. Añade la cobertura faltante al nivel del handler Lambda real con `setRepoForTesting` e `InMemoryRepo`, siguiendo la suite actual.
- Con una sesión A, envía dos reportes válidos de la misma parcela. Lee `GET /v1/sessions/{sessionId}/scenario` después de ambos y comprueba que se aplican las observaciones del último, se recalculan prioridad y razones, y cambia el orden según el contrato. Verifica que un reporte inválido posterior devuelve `400 INVALID_REPORT` y mantiene el último reporte válido.
- En una sesión B independiente, comprueba que el escenario conserva sus valores iniciales. En la sesión A, verifica el flujo de inspección tras el reporte: primera programación `201`, reintento `200`, mismo `createdAt` y una sola inspección. Confirma que B tiene la cola vacía. Comprueba `X-Request-Id` y su correspondencia con el cuerpo en respuestas de error.
- Usa dos sesiones sintéticas y el repositorio en memoria. Esta es una prueba del contrato del backend. El navegador, DynamoDB, CORS y API Gateway desplegado se comprueban en otra fase.

### B. Redactar el contrato propuesto de Surco

- Publica una propuesta separada en `contracts/`, con ejemplos JSON sintéticos. Conserva el contrato v1 vigente. Define rutas tentativas de chat, transcripción y audio, formatos, códigos de error, `X-Request-Id`, límites y timeouts propuestos. Marca como pendientes los límites o decisiones que dependan de los proveedores, la autenticación o la infraestructura.
- Incluye los cuatro ejemplos del plan: pregunta sobre una parcela autorizada, falta de contexto, fallo de proveedor y límite de uso. Delimita el contexto por sesión y escenario autorizado. Una respuesta de Surco puede sugerir una inspección. La programación sigue pasando por la confirmación y el endpoint de inspecciones existente.
- Deja documentados los casos de grabación inválida, fallo de transcripción, cuota agotada y continuidad por texto. Para WhatsApp, propón los casos de inspección nueva, repetición sin aviso duplicado y fallo de entrega que conserva la inspección. Señala que el evento disparador, los estados y las políticas de reintento requieren acuerdo con Álvaro.
- El documento queda como propuesta pendiente de revisión de Piero, Iván y Álvaro. La propuesta y los ejemplos se pueden publicar ahora. La implementación de rutas, adaptadores y pruebas de proveedores empezará cuando se acuerde el contrato y exista una integración que ejercitar.

### C. Evidencia y entrega en GitHub

Ejecuta desde la raíz con PowerShell:

```powershell
npm.cmd --prefix services/api ci
npm.cmd --prefix services/api run typecheck
npm.cmd --prefix services/api run test:acceptance
npm.cmd --prefix services/api test
```

Registra en `services/api/test/acceptance/REPORTE.md` qué casos son nuevos, los comandos, los resultados reales y el SHA tomado como base o comprobado. Identifica el modo como handler con repositorio en memoria. La línea base `b50e5aa` tiene 72 pruebas de API aprobadas y `typecheck` exitoso. Distingue esa línea base de las pruebas que agregues.

Publica en la rama remota `piero/api`, con la cuenta de GitHub `pierovelezzz` y commits pequeños de contrato y aceptación. Abre un PR hacia `main` para revisión del equipo, con el enlace al reporte y sin un merge automático. El checkout solo sirve para editar y probar. La entrega queda versionada en GitHub. Excluye credenciales, datos reales y archivos ajenos a la tarea.

## 2. Trabajo que queda en espera

| Entrega | Cuándo retomarla |
| --- | --- |
| Prueba de reportes en dos navegadores y conexión de Surco a la interfaz | Cuando Piero avise que el frontend está listo. Entonces se acuerdan los selectores y el recorrido con Iván. |
| Pruebas reales de AgentCore, ElevenLabs y WhatsApp | Tras la revisión del contrato y cuando Álvaro entregue rutas, configuración y un entorno autorizado. |
| Prueba de reportes con escrituras reales en AWS | Con URL de API del entorno autorizado y permiso explícito para datos sintéticos. Para el flujo del navegador también hace falta el visto bueno sobre el frontend. |

La fase 1 se puede completar de principio a fin sin frontend, servicios externos ni operaciones AWS. Publicar en GitHub deja el trabajo listo para revisión e integración.
