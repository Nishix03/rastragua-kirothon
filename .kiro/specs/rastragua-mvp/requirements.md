# Requirements Document

## Introduction

Rastragua es una consola web para coordinadores de campo que necesitan decidir qué parcela revisar primero tras lluvias fuertes en Lambayeque. El sistema muestra parcelas priorizadas con observaciones explícitas, permite programar inspecciones y confirma que la acción quedó registrada.

**User Goal:** Un coordinador de campo puede abrir la consola desde móvil o escritorio, entender por qué una parcela tiene alta prioridad basándose en tres señales (acumulación de agua, lluvias recientes y drenaje limitado), programar una inspección y verificar que quedó registrada al recargar.

**Success Criteria:** El flujo completo desde "Abrir escenario" hasta confirmar la inspección tras recargar debe completarse sin ayuda externa. La interfaz debe ser accesible por teclado, táctil y con movimiento reducido.

### Context

- **Backend:** API HTTP v1 con API Gateway + Lambda + DynamoDB
- **Frontend:** Astro estático con React para la consola de parcelas
- **Despliegue:** Amplify Hosting con `apps/web/dist`
- **Modos de datos:** `fixture` (simulación local) y `live` (API real)
- **Sesiones:** UUID v4 generado en el navegador, conservado para recargar
- **Escenario:** Simulado, con al menos una parcela en cada nivel de prioridad (ALTA, MEDIA, BAJA)

## Requirements

### Functional Requirements

#### 1.1 Landing y entrada al escenario

**Given** el usuario accede a la URL de Amplify  
**When** lee la página de entrada  
**Then** debe entender que Rastragua prioriza parcelas tras lluvias fuertes  
**And** debe ver un CTA visible "Abrir escenario"  
**And** al pulsar el CTA debe entrar a la consola

**Observable:** El botón "Abrir escenario" lleva a la vista de consola. La página de entrada explica el propósito sin mencionar detalles técnicos.

#### 1.2 Identificación del escenario simulado

**Given** el usuario está en la consola  
**When** la consola se carga por primera vez  
**Then** debe mostrar claramente que es un "Escenario simulado"  
**And** debe indicar que las parcelas y observaciones son ficticias

**Observable:** Hay un indicador visible que distingue el escenario simulado del modo de conexión. En modo `fixture`, la UI rotula la simulación y explica que las acciones se conservan solo localmente.

#### 1.3 Carga del escenario y generación de sesión

**Given** el usuario abre la consola por primera vez  
**When** la consola se inicializa  
**Then** debe generar un UUID v4 de sesión y conservarlo en localStorage  
**And** debe llamar a `GET /v1/scenario` para obtener las parcelas  
**And** debe llamar a `GET /v1/sessions/{sessionId}/inspections` para recuperar inspecciones previas

**Observable:** La sesión se conserva en el navegador. Al recargar desde el mismo navegador, se reutiliza el mismo UUID. Una sesión nueva (nuevo navegador o localStorage limpiado) empieza con la cola vacía.

#### 1.4 Visualización de parcelas priorizadas

**Given** la consola recibió la respuesta de `/v1/scenario`  
**When** renderiza la lista de parcelas  
**Then** debe ordenar las parcelas por prioridad descendente (ALTA → MEDIA → BAJA) y luego por `id` ascendente  
**And** cada parcela debe indicar su prioridad con texto y color distintivo  
**And** debe mostrar el nombre, cultivo y nivel de prioridad de cada parcela

**Observable:** Hay al menos una parcela en cada nivel de prioridad. El orden es consistente con las reglas del backend. El color ayuda a distinguir prioridades, pero no es el único indicador (cumple con accesibilidad).

#### 1.5 Vista de lista y plano esquemático

**Given** la consola muestra las parcelas  
**When** el usuario navega la interfaz  
**Then** debe ver las parcelas en una lista ordenada  
**And** debe ver un plano esquemático con selección sincronizada  
**And** la selección en uno debe reflejarse en el otro

**Observable:** La lista y el plano están sincronizados. Al seleccionar una parcela en la lista, se resalta en el plano, y viceversa.

#### 1.6 Detalle de parcela con observaciones explicadas

**Given** el usuario selecciona una parcela  
**When** abre el detalle  
**Then** debe ver el cultivo, la prioridad y las observaciones  
**And** debe ver las razones que explican por qué tiene esa prioridad  
**And** las razones deben corresponder a los códigos en `reasons` del backend

**Observable:** Una parcela de prioridad ALTA muestra observaciones como "Acumulación de agua" y "Lluvias fuertes recientes" con explicación. Las razones se presentan en lenguaje comprensible, no como códigos técnicos (`STANDING_WATER` → "Acumulación de agua").

#### 1.7 Programar inspección con confirmación

**Given** el usuario está en el detalle de una parcela no programada  
**When** pulsa "Programar inspección"  
**Then** la interfaz debe deshabilitar el botón y mostrar un indicador de envío en curso  
**And** debe llamar a `PUT /v1/sessions/{sessionId}/inspections/{parcelId}`  
**And** al recibir 201 o 200, debe mostrar "Programada" y marcar la parcela en la cola  
**And** no debe permitir un segundo clic mientras el envío está en curso

**Observable:** El botón se deshabilita durante el envío. La confirmación aparece solo tras la respuesta exitosa. La parcela queda marcada visualmente como programada.

#### 1.8 Reintento tras error de red

**Given** el usuario intentó programar una inspección  
**When** la llamada a la API falla (error de red, 500, 429, timeout)  
**Then** la interfaz debe mostrar un mensaje de error accionable  
**And** debe permitir reintentar la misma operación  
**And** debe conservar la selección de la parcela  
**And** si está disponible, debe permitir copiar el `X-Request-Id`

**Observable:** Un fallo muestra un mensaje claro ("No se pudo conectar con el servidor. Intentar de nuevo") con botón de reintento. El error no cierra el detalle ni pierde la selección.

#### 1.9 Idempotencia en segundo intento

**Given** el usuario programó una inspección exitosamente  
**When** pulsa "Programar inspección" nuevamente sobre la misma parcela  
**Then** la API debe devolver 200 con la inspección existente  
**And** la interfaz debe mostrar "Programada" sin duplicar el registro  
**And** `createdAt` debe conservarse del primer intento

**Observable:** Un segundo intento no crea un registro duplicado. La fecha de creación no cambia.

#### 1.10 Persistencia dentro de la sesión

**Given** el usuario programó una inspección y recargó la página  
**When** la consola vuelve a consultar `GET /v1/sessions/{sessionId}/inspections`  
**Then** debe recuperar la inspección programada  
**And** la parcela debe aparecer marcada como programada en la cola  
**And** el detalle debe mostrar "Programada" en lugar del botón

**Observable:** Al recargar desde el mismo navegador (misma sesión), la inspección sigue programada. Una sesión nueva (nuevo UUID) empieza con la cola vacía y no ve las inspecciones de otras sesiones.

#### 1.11 Modo fixture vs live

**Given** la consola está configurada con `PUBLIC_DATA_MODE=fixture`  
**When** el usuario programa una inspección  
**Then** la acción debe guardarse solo en localStorage o memoria del navegador  
**And** debe rotularse como simulación  

**Given** la consola está configurada con `PUBLIC_DATA_MODE=live`  
**When** el usuario programa una inspección  
**Then** la acción debe enviarse a la API real en AWS  
**And** los fallos de red deben mostrar error y reintento

**Observable:** El modo `fixture` no hace llamadas HTTP reales. El modo `live` consume `PUBLIC_API_BASE_URL` y maneja errores del gateway (429, 500, timeout).

#### 1.12 Accesibilidad y navegación

**Given** el usuario interactúa con la consola  
**When** usa teclado, táctil o movimiento reducido  
**Then** debe poder completar el flujo sin mouse  
**And** el foco debe ser visible en todos los elementos interactivos  
**And** el contraste debe cumplir con WCAG AA  
**And** las prioridades deben distinguirse por texto además de color  
**And** los movimientos deben respetar `prefers-reduced-motion`

**Observable:** Se puede seleccionar una parcela, abrir el detalle y programar usando solo Tab y Enter. El foco es visible. Los colores tienen suficiente contraste. Las transiciones respetan la preferencia de movimiento reducido.

#### 1.13 Rendimiento y carga

**Given** la URL de Amplify está desplegada  
**When** se mide en laboratorio con limitación móvil (3G lento)  
**Then** el LCP debe ser ≤ 2,5 s (mediana de tres cargas frías)  
**And** el CLS debe ser ≤ 0,1

**Observable:** Las métricas se registran con Chrome DevTools en modo móvil. La imagen protagonista está optimizada. La consola React se carga de forma progresiva.

### Non-Functional Requirements

#### 1.14 Accesibilidad

- Navegación completa por teclado (Tab, Enter, Escape)
- Foco visible en todos los elementos interactivos
- Contraste WCAG AA en texto y controles
- Prioridades distinguibles por texto además de color
- Respeto a `prefers-reduced-motion`

#### 1.15 Rendimiento

- LCP ≤ 2,5 s (mediana de tres cargas frías en móvil 3G)
- CLS ≤ 0,1
- Imagen protagonista optimizada para escritorio y móvil

#### 1.16 Compatibilidad

- Navegadores modernos (Chrome, Firefox, Safari, Edge últimas 2 versiones)
- Móvil (iOS Safari, Android Chrome)
- Escritorio (1920×1080 y 1366×768)
- Móvil (375×667 y 390×844)

## Out of Scope

- Autenticación de usuarios reales
- Comparación de múltiples escenarios (fase 2 si sobra tiempo)
- Visualización geográfica real (el plano es esquemático)
- Edición o creación de parcelas por el usuario
- Notificaciones o recordatorios de inspección
- Integración con sistemas reales de USAT o INIA

## Assumptions

- El contrato de API v1 está congelado y aprobado por Piero
- Las reglas de prioridad son deterministas y vienen calculadas del backend
- Las sesiones de demo son UUID v4 sin autenticación
- Los datos son sintéticos y ficticios
- La URL de Amplify estará disponible antes del pitch
- El build de Astro produce `apps/web/dist` con `npm run build`
- El runtime Node.js acordado con Álvaro está disponible

## Dependencies

- Piero provee la API desplegada y probada con `/health`, `/v1/scenario` y las rutas de sesiones
- Álvaro provisiona la app de Amplify Hosting y configura `amplify.yml`
- El fixture compartido (`contracts/scenario.example.json` o equivalente) está disponible para desarrollo local
- La configuración de pruebas de frontend existe o se acuerda con Iván

## Glossary

- **Parcela:** Unidad de terreno agrícola que el sistema monitorea
- **Prioridad:** Nivel de urgencia (ALTA, MEDIA, BAJA) calculado por el backend basándose en observaciones
- **Observaciones:** Señales del terreno (acumulación de agua, lluvias recientes, drenaje limitado)
- **Inspección:** Acción programada por el coordinador para revisar una parcela
- **Sesión:** UUID v4 generado en el navegador que delimita la cola de inspecciones
- **Fixture:** Modo de simulación local sin llamadas HTTP reales
- **Live:** Modo de producción que consume la API real en AWS
- **Escenario:** Conjunto de parcelas sintéticas con observaciones simuladas

## Risks

- **API no disponible antes de la integración:** Mitigar con modo `fixture` completamente funcional y rotulado.
- **Acceso de Amplify al repositorio demorado:** Álvaro puede desplegar manualmente el mismo build.
- **LCP > 2,5 s por imagen pesada:** Optimizar la imagen protagonista para escritorio y móvil, considerar lazy loading para el plano esquemático.
- **Fallo de red en la demo:** Mostrar el modo `fixture` como simulación válida.
