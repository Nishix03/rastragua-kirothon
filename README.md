# Rastragua

**¿Qué parcela inspeccionar primero después de la lluvia?** Rastragua ayuda a un coordinador agrícola de Lambayeque a organizar visitas a partir de lo que los agricultores observan en sus parcelas.

[**Abrir la demo en AWS Amplify**](https://main.d1w78scu5l2kjd.amplifyapp.com/) · [Probar en local](#ejecución-local) · [Revisar el contrato HTTP](contracts/api-v1.md) · [Ver la especificación en Kiro](.kiro/specs/rastragua-mvp/requirements.md)

![Rastragua, campos de cultivo en el escenario de lluvias](apps/web/public/og/rastragua-og.jpg)

**KiroLab USAT · Kirothon 2026 · Enfoque 03, Seguridad en la agricultura**

## El problema en Lambayeque

En un escenario de lluvias intensas asociadas a El Niño, saber que llovió en la zona deja una pregunta abierta. ¿Dónde sigue acumulada el agua y qué canal dejó de drenar? Si el equipo solo puede hacer una visita esta mañana, un reporte desde el campo puede cambiar su elección.

Rastragua reúne el estado del cultivo, el agua y la infraestructura de drenaje en una cola de inspecciones. El agricultor responde desde el celular. El coordinador ve el cambio en el plano, revisa las razones y decide qué visita programar.

> **Alcance de la demo.** Las parcelas, los cultivos y los reportes de ejemplo son ficticios. El plano es ilustrativo y las reglas aún requieren validación agronómica. Rastragua es un prototipo demostrativo sin certificación para emergencias. [Contexto regional de El Niño en SENAMHI Lambayeque](https://www.senamhi.gob.pe/main.php?dp=lambayeque&p=fenomeno-el-nino).

## Prueba la demo con dos dispositivos

1. **En la computadora**, abre la [web](https://main.d1w78scu5l2kjd.amplifyapp.com/) y pulsa **Abrir escenario**. Comprueba que la consola indique **API conectada**. En el celular, la consola puede aparecer directamente.
2. **En otro teléfono**, escanea el QR de **Reporte desde el campo** que muestra la consola. También puedes usar **Copiar enlace**. El enlace incluye la sesión de la computadora. Abrir la portada por separado crea otra sesión en un navegador nuevo.
3. Selecciona **Parcela 03, camote**. Indica que hay agua desde hace más de dos días, afecta casi toda la parcela, llovió fuerte y el canal se desbordó o se rompió. Usa el nombre ficticio **María León** y pulsa **Enviar reporte**.
4. **En la computadora**, mantén la consola visible. La consola consulta los cambios cada cuatro segundos. Si hace falta, pulsa **Actualizar la cola**. Busca la marca **Reportada** y comprueba que la 03 pasa a prioridad alta y adelanta a la 02.
5. Abre la ficha de la 03. Pregunta a **Surco** «¿Por qué la Parcela 03 tiene prioridad alta?» y compara la respuesta con las señales. Pulsa **Programar inspección**. Tras ver la confirmación, recarga en el mismo navegador y comprueba que la visita siga **Programada**.

**Privacidad.** Comparte el QR solo con quienes participen en esa demo. Quien tenga el enlace puede enviar reportes a la sesión y consultar los datos que esta admita. Usa información ficticia. El último reporte de cada parcela reemplaza al anterior. Los reportes y las inspecciones de demostración tienen una vigencia de 24 horas. Para volver al inicio usa un perfil de navegador limpio y el QR nuevo.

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

La [regla de prioridad](services/api/src/domain/priority.ts) es determinista. Dentro de un mismo nivel, el [orden de la cola](services/api/src/domain/catalog.ts) considera la gravedad y, si persiste el empate, el identificador. Surco explica las señales por texto o voz. El coordinador confirma la visita desde la ficha incluso si el asistente tarda.

### Por qué puede variar el orden

| Información que acepta la API | Resultado del ejemplo |
| --- | --- |
| Solo las tres señales básicas | La 01 y la 03 empatan en alta. El orden es **01, 03, 02**. |
| Señales y detalle de duración, superficie y drenaje | La gravedad reportada coloca la 03 primero. El orden es **03, 01, 02**. |

El [formulario](apps/web/src/features/parcels/FarmerReport.tsx) intenta enviar todos los campos. Si la API devuelve `400 INVALID_REPORT`, el [cliente](apps/web/src/lib/parcel-api.ts) vuelve a probar sin la identidad y, si también rechaza el detalle, con las tres señales. La confirmación avisa qué campos faltan. Un error de red no activa esa reducción. Si el reporte quedó pendiente en el dispositivo, espera la confirmación antes de darlo por recibido.

## Arquitectura

```mermaid
flowchart LR
    A["Celular del agricultor"] -->|Reporte por QR| W["Web en Amplify"]
    C["Consola del coordinador"] -->|Consulta de la sesión| W
    W --> G["API Gateway"]
    G --> L["Lambda"]
    L -->|Reportes e inspecciones| D["DynamoDB"]
    L -->|Preguntas a Surco| S["AgentCore Runtime"]
    S --> B["Amazon Bedrock"]
    L --> O["CloudWatch"]
```

| Componente | Responsabilidad |
| --- | --- |
| [Web](apps/web/) | Astro y React. Formulario, plano por capas, cola, ficha, parte de lluvia, Surco y descarga del padrón preliminar en CSV. |
| [API](services/api/) | Valida reportes, calcula prioridades y registra una inspección por sesión y parcela. Un reintento de una visita vigente conserva su fecha de creación. |
| [Surco](services/surco-runtime/) | Gestiona las consultas al modelo a través de Amazon Bedrock. La prioridad se calcula en la API. |
| [Infraestructura](infra/) | AWS CDK define recursos y permisos. CloudWatch permite seguir una solicitud mediante su identificador. |
| [Operación](ops/README.md) | Preparación del entorno, publicación y verificación. El [flujo de GitHub Actions](.github/workflows/amplify-main.yml) publica la web de `main` en Amplify. Lambda se despliega por separado. |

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
```

```sh
npm --prefix apps/web run dev
```

Abre la URL que muestra Astro. En modo `fixture`, abre el formulario desde la propia consola en otra pestaña del mismo navegador. El almacenamiento es local. Para vincular un teléfono y una computadora, usa la demo desplegada o configura el modo `live` con una API compartida que autorice el origen de la web.

En modo `live`, define `PUBLIC_API_BASE_URL` con la URL HTTPS base de la API de parcelas, sin `/v1`. Si Surco utiliza otra API, configura también `PUBLIC_SURCO_API_BASE_URL`. Las variables `PUBLIC_*` son visibles en el navegador. Mantén credenciales y perfiles AWS fuera del repositorio.

### Comprobaciones

```sh
npm --prefix apps/web run check
npm --prefix apps/web test
npm --prefix apps/web run build

npm --prefix services/api ci
npm --prefix services/api run typecheck
npm --prefix services/api test
npm --prefix services/api run build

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

## Qué se verificó con Kiro

- El [requisito 1.10](.kiro/specs/rastragua-mvp/requirements.md#110-persistencia-dentro-de-la-sesión) establece que al recargar en la misma sesión debe seguir visible la inspección. La [prueba de consola](apps/web/tests/e2e/parcel-console.spec.ts) cubre la recarga y el aislamiento de otra sesión.
- El [verificador preparado con Kiro IDE](ops/acceptance/verify-public-release.ps1) realiza ocho comprobaciones públicas de lectura. La [entrega de operaciones](ops/acceptance/ENTREGA.md) documenta el encargo y sus primeras ejecuciones.
- Las [pruebas del formulario](apps/web/tests/field-report.test.tsx) y las [pruebas de aceptación de API](services/api/test/acceptance/) permiten repetir los casos de compatibilidad y orden.

**Ensayo del 12 de diciembre de 2026.** Pasaron 308 pruebas web y 178 de API en local. El verificador público superó 8 de 8 controles de lectura. En una prueba independiente de la [versión publicada de la web](https://github.com/Nishix03/rastragua-kirothon/commit/de91890f3fd9fffe1e6921d13b664a48447bc1fe), dos navegadores compartieron el QR, la API aceptó las señales básicas y la 03 siguió programada al recargar. Estos resultados corresponden a esa ejecución.

## Próximo paso en campo

Proponemos comparar dos casos equivalentes con una junta de riego de Lambayeque. Cada coordinador usaría su método habitual y Rastragua en orden alternado. Mediríamos el tiempo hasta registrar la primera visita y la coincidencia con el criterio de un técnico independiente. Aún falta validar las reglas y medir el impacto en campo.

## Equipo KiroLab USAT

| Integrante | Área |
| --- | --- |
| Iván Gabriel Rodas Nishio | Producto, experiencia web e integración |
| Piero André Vélez Suárez | API, reglas de prioridad y persistencia |
| Álvaro Mendoza Marín | Infraestructura, despliegue y operación en AWS |

[Acuerdos de colaboración](AGENTS.md) · [Diseño del MVP](.kiro/specs/rastragua-mvp/design.md) · [Contrato y escenarios](contracts/)
