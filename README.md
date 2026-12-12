# Rastragua

**Después de la lluvia, ¿qué parcela revisamos primero?** En Lambayeque, un cosechador puede avisar desde su celular que el agua sigue en su parcela. El coordinador ve cómo cambia la prioridad, revisa las señales y confirma la visita con Surco.

[**Abrir Rastragua**](https://main.d1w78scu5l2kjd.amplifyapp.com/) · [Probar el flujo con QR](#del-qr-a-la-primera-visita) · [Conversar con Surco](#surco-en-la-consola) · [Ejecutar en local](#ejecución-local) · [Evidencia de Kiro](#kiro-y-pruebas)

![Rastragua en los campos de Lambayeque](apps/web/public/og/rastragua-og.jpg)

**KiroLab USAT · Kirothon 2026 · Enfoque 03 · Seguridad en la agricultura**

## Una mañana de lluvia en Lambayeque

El técnico tiene tiempo para una visita. La parcela de maíz encabeza la lista y la de camote aparece al final. María, que trabaja en el camote, lleva más de dos días viendo agua en casi toda la parcela. El canal se desbordó. ¿Cómo hacer que esa observación llegue antes de que salga el técnico?

Con el reporte de María, **la parcela 03 pasa del tercer al primer lugar**. El coordinador puede contrastar el aviso con el plano, explicar su elección y dejar registrada la inspección. Así se conectan el estado del cultivo, la acumulación de agua y el funcionamiento del drenaje en un escenario de lluvias asociadas a El Niño.

> **Alcance.** La demostración usa parcelas y reportes ficticios. El plano es ilustrativo. El pronóstico puede consultar datos meteorológicos actuales. Las reglas requieren validación agronómica y el prototipo carece de certificación para emergencias. [Contexto regional de SENAMHI Lambayeque](https://www.senamhi.gob.pe/main.php?dp=lambayeque&p=fenomeno-el-nino).

## Del QR a la primera visita

Usa una computadora y un teléfono con conexión a internet. Todas las [consolas públicas](https://main.d1w78scu5l2kjd.amplifyapp.com/#consola) comparten una cola. El ejemplo supone que nadie ha reportado ni programado aún. Comprueba el estado antes de empezar.

| Paso | Quién y qué hace | Qué se ve |
| --- | --- | --- |
| 1 | El coordinador abre la [demo](https://main.d1w78scu5l2kjd.amplifyapp.com/) y pulsa **Abrir escenario**. | La consola muestra el plano y la cola en el orden **01, 02, 03**. |
| 2 | En **Reporte desde el campo**, comparte el QR o pulsa **Copiar enlace**. En pantalla pequeña, despliega **Reporte del agricultor** y pulsa **Ver QR** si hace falta. | El teléfono abre el formulario de esa misma sesión. |
| 3 | El cosechador elige **Parcela 03 · Camote**. Indica agua desde hace **más de 2 días**, **casi toda** la parcela afectada, lluvia fuerte y canal desbordado o roto. Escribe **María León** y pulsa **Enviar reporte**. | El teléfono muestra **Reporte recibido** y prioridad alta. |
| 4 | El coordinador mantiene visible la consola y abre la 03 cuando aparece **Reportada**. | La cola cambia a **03, 01, 02**. La ficha muestra quién reportó, la hora y el detalle de las observaciones. |
| 5 | Abre Surco y escribe «Programa una inspección para la Parcela 03». Revisa la propuesta y pulsa **Confirmar y programar**. | Surco confirma el registro. La cola muestra **Programada** y una inspección en la sesión. |
| 6 | Recarga la consola en el mismo navegador y espera a que termine de cargar. | La inspección sigue registrada. Para fijar fecha y hora, abre **Mi agenda** con la 03 seleccionada. |

**Para presentar en equipo**, Iván cuenta el caso, Álvaro acerca el QR de esa sesión y Piero mantiene la cola visible en la pantalla grande. Si nadie escanea, Álvaro puede enviar el mismo ejemplo. Reserva la 03 para un solo envío. El último reporte de cada parcela sustituye al anterior.

**Si el aviso no aparece**, comprueba que el teléfono confirmó el envío y que usó el enlace de la consola. Recarga las pestañas abiertas antes de la actualización. En el teléfono pulsa **Ver la consola de parcelas** al terminar el reporte. La consola visible consulta los cambios cada cuatro segundos. Tras dos ciclos, pulsa **Actualizar la cola**. Si el reporte sigue pendiente en el teléfono, revisa la conexión antes de repetirlo.

Desde la consola puedes **Descargar padrón preliminar (CSV)** para revisar las parcelas reportadas con la Agencia Agraria. El archivo requiere validación antes de cualquier uso oficial.

## Surco en la consola

<img align="right" width="116" src="apps/web/public/assistant/surco-saludo-256.webp" alt="Surco, asistente de Rastragua">

Surco guía el primer recorrido por la consola. En escritorio se abre en una ventana flotante que puedes redimensionar, ampliar o **Fijar a la derecha** para mantener el plano a la vista. Usa **Ayuda** para repetir la guía. Con el foco fuera de un campo de texto, `/` abre el chat y `Esc` lo cierra.

| Prueba a decir o escribir | Qué puedes comprobar |
| --- | --- |
| «¿Por qué la parcela 03 tiene prioridad alta?» | Contrasta la explicación con las señales de la ficha y abre las parcelas citadas. |
| «Compara la 01 y la 03» | Revisa las diferencias entre cultivos y señales antes de elegir. |
| «Muéstrame la parcela 02» | Localiza la ficha desde la conversación. |
| «Muestra la capa de agua y oculta la de lluvia» | Comprueba qué capas del plano están visibles. También puedes consultar el drenaje. |
| «¿Lloverá hoy?» | Consulta el pronóstico de la zona y revisa el lugar y la hora de los datos cuando estén disponibles. |
| «Organiza las visitas de campo» | Revisa el procedimiento y las propuestas por parcela. Puedes confirmar una, omitir otra o cancelar las restantes. |

**El coordinador conserva la decisión.** Surco puede proponer varias inspecciones. Cada parcela requiere aprobación individual. El servidor valida las [acciones permitidas](contracts/surco-actions-v1.md) y excluye inspecciones activas. La [API de parcelas](services/api/src/domain/priority.ts) calcula la prioridad mediante reglas independientes del modelo.

**Texto y voz.** Puedes escribir, grabar una pregunta, escuchar una respuesta o usar **Conversar por voz** cuando esté disponible. La voz requiere permiso de micrófono para hablar y depende de los servicios configurados. El chat identifica las respuestas de Bedrock y la guía local. Si el asistente no responde, abre la ficha y usa **Programar inspección**.

## Mi agenda y avisos de lluvia

| Acción | Resultado |
| --- | --- |
| **Confirmar y programar** en Surco | Registra la decisión en la cola compartida durante 24 horas. La fecha queda por definir. |
| **Programar inspección** desde la ficha con agenda habilitada | Abre el selector de día y hora. **Guardar en agenda** guarda las fechas e intenta registrar la inspección en la cola si falta. Si aparece un aviso de sincronización, pulsa **Reintentar** en la ficha. |
| **Mi agenda** | Permite consultar y editar hasta cinco fechas por parcela en hora local, desde dos minutos en el futuro hasta 90 días. Quitar fechas y avisos conserva el registro de la cola. |
| **Añadir al calendario** | Descarga un archivo `.ics`. Si cambias la agenda, actualiza también la copia importada en tu calendario. |

La agenda se asocia al navegador que la creó. Si el dispositivo lo admite, activa **Avisarme a la hora de la visita** al guardar. Para los avisos de lluvia, abre el parte por horas, elige si quieres compartir tu ubicación aproximada y usa **Activar avisos** y **Probar aviso**. El navegador puede requerir instalar la aplicación y conceder permisos.

El parte usa Open-Meteo. El servicio revisa la lluvia cada 30 minutos. La aplicación clasifica probabilidades inferiores al 50 % sin aviso, del 50 al 79 % como aviso leve y desde el 80 % como alto. El pronóstico y las señales reportadas en una parcela se consultan por separado.

## Cómo se decide la prioridad

El [escenario inicial](contracts/scenario.example.json) permite comparar las tres reglas.

| Parcela | Cultivo | Agua acumulada | Lluvia fuerte | Drenaje limitado | Prioridad inicial |
| --- | --- | --- | --- | --- | --- |
| 01 | Maíz | Sí | Sí | Sí | Alta |
| 02 | Hortalizas | No | Sí | No | Media |
| 03 | Camote | No | No | No | Baja |

- **Alta** si hay agua acumulada o si coinciden lluvia fuerte y drenaje limitado.
- **Media** si solo hay lluvia fuerte o solo hay drenaje limitado, sin agua acumulada.
- **Baja** cuando las tres señales son negativas. Una parcela sin reporte reciente aún puede requerir verificación.

Dentro del mismo nivel, la [regla de desempate](services/api/src/domain/catalog.ts) pondera el tiempo con agua, la superficie afectada, el estado del drenaje y la lluvia reciente. Si persiste el empate, ordena por identificador. En el ejemplo, **la 03 obtiene 18 puntos y la 01 obtiene 9**. Ambas siguen en alta. Los puntos solo sirven para ordenar dentro del nivel y no representan una probabilidad de daño.

## Datos de la demostración

- **Sesión compartida.** Usa nombres ficticios. Cualquier visitante puede consultar o modificar la demo pública. El nombre ficticio y el ID del reporte son visibles. Los reportes y las inspecciones duran 24 horas. Cambiar de navegador no reinicia la cola. El formulario publicado usa la sala común incluso con enlaces de reporte antiguos. La agenda y el historial de Surco siguen asociados al cliente.
- **Agenda.** Las fechas se conservan hasta 24 horas después de la última visita. El QR del reporte no transfiere la agenda personal.
- **Conversación.** Cuando la memoria de Surco está activa, el chat indica una retención de texto de siete días. Evita incluir información personal o credenciales.
- **Avisos de lluvia.** Si los activas, el servicio guarda la zona aproximada con precisión de 0,01° y la suscripción por 90 días renovables.

## Arquitectura

```mermaid
flowchart LR
    F["Teléfono del cosechador"] -->|QR de sesión| W["Astro y React en Amplify Hosting"]
    C["Consola del coordinador"] --> W
    W --> P["API Gateway y Lambda de parcelas"]
    P --> D["DynamoDB · reportes e inspecciones"]
    W --> S["API Gateway y Lambda de Surco"]
    S --> R["Bedrock AgentCore Runtime"]
    R --> B["Amazon Bedrock · Nova Lite"]
    S --> M["AgentCore Memory"]
    S --> A["Agenda y avisos"]
    E["EventBridge"] --> A
    A --> O["Open-Meteo"]
```

| Componente | Responsabilidad |
| --- | --- |
| [Web](apps/web/) | Formulario, plano por capas, cola, ficha, CSV, [agenda](apps/web/src/features/parcels/VisitAgenda.tsx) y [asistente](apps/web/src/features/assistant/). |
| [API de parcelas](services/api/) | Valida reportes, calcula prioridades y conserva una inspección activa por sesión y parcela. [Contrato HTTP](contracts/api-v1.md). |
| [Motor de Surco](services/surco-runtime/) | Consulta Nova Lite y procesa herramientas estructuradas para proponer inspecciones, mostrar fichas y cambiar capas. ElevenLabs proporciona servicios de voz cuando están habilitados. |
| [Infraestructura](infra/lib/) | AWS CDK y CloudFormation definen los recursos. IAM limita permisos, Secrets Manager protege claves y CloudWatch reúne registros y alarmas. [Agenda y avisos](infra/lib/rain-alerts.ts). |
| [Operación](ops/README.md) | [GitHub Actions](.github/workflows/amplify-main.yml) publica la web de `main` en Amplify con credenciales temporales de AWS STS. Las funciones Lambda se despliegan por separado. [Versión publicada](https://main.d1w78scu5l2kjd.amplifyapp.com/version.txt). |

## Ejecución local

Usa **Node.js 24.15 o posterior de la serie 24** y npm. Ejecuta los comandos desde la raíz. Cada paquete conserva su propio archivo de bloqueo.

### Escenario local sin credenciales

```sh
npm --prefix apps/web ci
```

Crea `apps/web/.env.local` con estas variables públicas de desarrollo.

```dotenv
PUBLIC_DATA_MODE=fixture
PUBLIC_API_BASE_URL=
PUBLIC_SURCO_API_BASE_URL=
```

```sh
npm --prefix apps/web run dev
```

Abre la URL que muestra Astro. En modo `fixture`, abre el formulario desde la propia consola en otra pestaña del mismo navegador. El almacenamiento es local. Para vincular un teléfono y una computadora, usa la demo desplegada o configura el modo `live` con una API compartida que autorice el origen de la web.

En modo `live`, define `PUBLIC_API_BASE_URL` con la URL HTTPS base de la API de parcelas, sin `/v1`. Configura `PUBLIC_SURCO_API_BASE_URL` para los servicios de Surco, agenda y avisos. La agenda requiere modo `live` y esta segunda URL. Las variables `PUBLIC_*` son visibles en el navegador. Mantén credenciales y perfiles AWS fuera del repositorio.

### Comprobaciones

```sh
npm --prefix apps/web run check
npm --prefix apps/web test
npm --prefix apps/web run build

npm --prefix services/api ci
npm --prefix services/api run typecheck
npm --prefix services/api test
npm --prefix services/api run build

npm --prefix services/surco-runtime ci
node --test services/surco-runtime/test/tools.test.mjs
npm --prefix services/surco-runtime run build

npm --prefix infra ci
npm --prefix infra run typecheck
npm --prefix infra run synth
```

Para las pruebas de navegador, ejecuta desde la raíz el siguiente bloque. Playwright compila y sirve el escenario local por defecto. Algunas pruebas requieren un entorno conectado.

```sh
cd apps/web
npx playwright install chromium
npm run test:e2e
```

## Kiro y pruebas

| Evidencia | Qué permite comprobar |
| --- | --- |
| [Especificación de Kiro, requisito 1.10](.kiro/specs/rastragua-mvp/requirements.md) y [prueba de consola](apps/web/tests/e2e/parcel-console.spec.ts) | Al recargar la misma sesión se conserva la inspección. En modo local cada perfil conserva su propia sesión. En modo conectado, la [prueba entre navegadores](apps/web/tests/e2e/farmer-report.spec.ts) comprueba la cola compartida. |
| [Verificador público preparado con Kiro IDE](ops/acceptance/verify-public-release.ps1) y [entrega de operaciones](ops/acceptance/ENTREGA.md) | Ocho controles de lectura sobre la web, la salud de la API, el origen permitido, el identificador de solicitud y el escenario simulado. |
| [Formulario](apps/web/tests/field-report.test.tsx) y [aceptación de API](services/api/test/acceptance/) | Validación del reporte y comportamiento del escenario. |
| [Herramientas de Surco](services/surco-runtime/test/tools.test.mjs), [chat y aprobación](apps/web/tests/e2e/live-inline.spec.ts) y [voz](apps/web/tests/e2e/voice-mode.spec.ts) | Acciones estructuradas, confirmación por parcela y controles de conversación. |
| [Agenda](apps/web/tests/e2e/agenda.spec.ts) y [lluvia](apps/web/tests/e2e/rain.spec.ts) | Gestión de fechas, recordatorios y parte meteorológico en pruebas de navegador. |

**Ensayo con dos navegadores del 12 de diciembre de 2026.** En la [versión 1db84f5](https://github.com/Nishix03/rastragua-kirothon/commit/1db84f5d6b39ecacf069fa61552948e6f0db9b5e), el formulario del QR envió el reporte completo de María (HTTP 200). La 03 subió al primer lugar sin recargar la consola. Tras confirmar la propuesta de Surco, la API registró la inspección (HTTP 201) y la cola la conservó al recargar. La agenda con fechas se incorporó después de ese ensayo.

## Próximo paso en campo

Proponemos comparar dos casos equivalentes con una junta de riego de Lambayeque. Cada coordinador usaría su método habitual y Rastragua en orden alternado. Mediríamos el tiempo hasta registrar la primera visita y la coincidencia con el criterio de un técnico independiente. Aún falta validar las reglas y medir el impacto en campo.

## Equipo KiroLab USAT

| Integrante | Área |
| --- | --- |
| Iván Gabriel Rodas Nishio | Producto, experiencia web e integración |
| Piero André Vélez Suárez | API, reglas de prioridad y persistencia |
| Álvaro Mendoza Marín | Infraestructura, despliegue y operación en AWS |

[Acuerdos de colaboración](AGENTS.md) · [Diseño del MVP](.kiro/specs/rastragua-mvp/design.md) · [Contrato y escenarios](contracts/)
