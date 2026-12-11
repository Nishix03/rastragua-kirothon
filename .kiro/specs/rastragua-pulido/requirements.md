# Requirements Document

## Introduction

Ronda de pulido de la web de Rastragua: intro de marca, apariciones con el scroll, cierre animado, Surco con arte nuevo, rendimiento, guía de bienvenida, voz, configuración con tema claro y oscuro, créditos del equipo con las tecnologías usadas, agua realista en el plano y una consola reorganizada para pantallas pequeñas. Las reglas del contrato `contracts/api-v1.md` se conservan en los modos `fixture` y `live`. Solo se escribe en `apps/web/**`, `.kiro/**` y `docs/demo/**`. Álvaro conecta el chat con AWS Bedrock; esta spec cubre solo la interfaz.

Origen de cada bloque: R1 a R7, diseño aprobado por Iván; R8 a R10, plan de trabajo de Iván; R8 revisado y R11 a R17, peticiones de Iván del 11-12-2026. El Modo voz habla con ElevenLabs mediante la ruta que conecta Álvaro.

## Glossary

- **Web**: la aplicación Astro y React de `apps/web`, incluida la portada.
- **Portada**: la página de inicio con hero, cuaderno, despedida y pie.
- **Consola**: la isla React `ParcelConsole` con cola, plano y ficha de parcela.
- **Surco**: el asistente de la consola (`AssistantDock`), con su avatar, panel y lanzador.
- **Guía**: el recorrido de bienvenida en el que Surco explica la consola.
- **Velo**: capa oscura sobre la interfaz con un hueco que deja ver solo la región explicada.
- **Intro**: la capa de apertura de marca de `BaseLayout`.
- **Configuración**: el panel de ajustes que se abre desde el botón de engranaje.
- **Créditos**: el panel con el equipo y las tecnologías del proyecto.
- **Pantalla pequeña**: ancho de vista menor que 48rem.
- **Adaptador de voz**: el módulo `voice.ts` con los modos `fixture` y `api`.
- **Movimiento reducido**: la preferencia `prefers-reduced-motion: reduce`.
- **Modo voz**: la vista del panel de Surco para conversar por voz en tiempo real.
- **Agente de voz**: el agente conversacional de ElevenLabs que configura Álvaro.
- **Sesión de voz**: el token de conversación o la URL firmada de un solo uso que entrega la ruta de Álvaro.
- **ConsoleActions**: las acciones que Surco puede pedir a la Consola (`selectParcel`, `reveal`, `setLayer`, `scheduleInspection`).

## Requirements

### Requirement 1: Intro de apertura

**User Story:** Como visitante, quiero una entrada de marca breve, para reconocer Rastragua sin esperar a la página.

#### Acceptance Criteria

1. WHEN la Portada carga por primera vez en la sesión sin Movimiento reducido, THE Intro SHALL dibujar el símbolo, dejar caer el pin y abrirse desde el pin en 1,2 s como máximo.
2. WHEN el usuario hace clic, pulsa una tecla, usa la rueda o toca la pantalla durante la Intro, THE Intro SHALL terminar de inmediato.
3. WHILE la sesión ya mostró la Intro o el Movimiento reducido está activo, THE Intro SHALL no pintarse.
4. THE Intro SHALL retirarse del DOM al terminar o a los 2 s, con `aria-hidden`, sin ocultar la foto del hero.

### Requirement 2: Apariciones con el scroll

**User Story:** Como visitante, quiero que las secciones aparezcan con gestos del campo al hacer scroll, para seguir la historia de la página.

#### Acceptance Criteria

1. WHEN un elemento `[data-reveal]` entra en la vista, THE Web SHALL animarlo con su gesto del catálogo (`furrow`, `seep`, `deal`, `page`, `trace`, `drop`, `sprout`).
2. IF el navegador no admite `animation-timeline`, THEN THE Web SHALL reproducir los gestos por umbral con `IntersectionObserver`.
3. WHILE el Movimiento reducido está activo o JavaScript no se ejecuta, THE Web SHALL mostrar todo el contenido en su estado final.
4. THE Web SHALL animar solo `transform`, `opacity`, `clip-path`, `mask-position` y `stroke-dashoffset`.

### Requirement 3: Cierre animado

**User Story:** Como visitante, quiero un cierre llamativo al final de la página, para recordar el mensaje del proyecto.

#### Acceptance Criteria

1. WHEN el usuario se desplaza hasta la despedida y el pie, THE Portada SHALL mostrar la marea que baja, el símbolo con tres ondas, el titular con los sellos 01 a 03, los surcos, las notas colgadas y la marca gigante.
2. THE Portada SHALL exponer el titular de la despedida como un único encabezado y marcar como decorativos la marca gigante y los sellos.
3. WHILE el Movimiento reducido está activo, THE Portada SHALL mostrar el cierre en su estado final.

### Requirement 4: Surco con arte nuevo

**User Story:** Como coordinador, quiero que Surco tenga el arte nuevo y un panel coherente con él, para reconocerlo como parte del producto.

#### Acceptance Criteria

1. THE Surco SHALL usar los siete estados del arte nuevo, incluido `greeting`, sin la capa de agua del arte anterior.
2. THE Surco SHALL usar la paleta papel, tinta, oliva y agua con contraste WCAG AA y sin infracciones de axe.
3. THE Surco SHALL conservar el motor local, los procedimientos y la confirmación previa a programar.

### Requirement 5: Rendimiento

**User Story:** Como coordinador con un móvil modesto, quiero que la página cargue rápido, para empezar a revisar sin esperas.

#### Acceptance Criteria

1. THE Web SHALL cargar Surco y su CSS en un chunk aparte, en inactividad o al primer uso del lanzador o de los atajos.
2. THE Web SHALL obtener en Lighthouse móvil, mediana de tres cargas frías, un LCP ≤ 2,5 s, un CLS ≤ 0,1 y un TBT ≤ 200 ms.

### Requirement 6: Móvil (sustituido)

**User Story:** Como coordinador en el móvil, quería ver solo la consola. Lo sustituye la reorganización del Requirement 16.

#### Acceptance Criteria

1. WHERE el ancho de vista es una Pantalla pequeña, THE Web SHALL aplicar los criterios del Requirement 16.

### Requirement 7: Texturas del plano

**User Story:** Como coordinador, quiero que el plano se parezca al campo, para reconocer cada cultivo de un vistazo.

#### Acceptance Criteria

1. THE Consola SHALL texturizar cada parcela según su cultivo y usar la variante anegada solo con la capa de agua activa.
2. WHERE el ancho de vista es una Pantalla pequeña, THE Consola SHALL pedir las texturas de 256 px, y en otro caso las de 512 px.

### Requirement 8: Guía de bienvenida con velo

**User Story:** Como coordinador que entra por primera vez, quiero que Surco me explique cada parte de la consola, para saber dónde mirar y qué hacer.

#### Acceptance Criteria

1. WHEN la Consola entra en vista por primera vez en un navegador sin la clave `rastragua.surco.tour`, THE Guía SHALL empezar después de la Intro.
2. WHILE la Guía está activa, THE Guía SHALL cubrir la interfaz con el Velo y dejar visible e interactiva solo la región del paso.
3. WHILE la Guía está activa, THE Guía SHALL mostrar el avatar de Surco junto a la región, con un bocadillo con el título, la explicación y «Paso n de N».
4. THE Guía SHALL recorrer en orden la cabecera del escenario, la Cola de parcelas, el Plano y sus capas, la Ficha de parcela, «Programar inspección» y el lanzador de Surco, y explicar que programar desde Surco requiere confirmación.
5. WHEN el usuario cambia de paso, THE Guía SHALL llevar la región a la vista, mover el hueco del Velo y el avatar hasta ella y cambiar el estado del avatar (`greeting`, `explaining`, `success`).
6. THE Guía SHALL ofrecer **Saltar**, **Atrás**, **Siguiente** y **Terminar** con objetivos de 44 px o más, y Escape SHALL saltarla.
7. WHEN el usuario salta o termina la Guía, THE Guía SHALL guardar `done` en `localStorage`, retirar el Velo y devolver el foco al lanzador de Surco en su posición habitual.
8. WHEN el usuario pulsa **Ayuda** en el panel de Surco o en la Configuración, THE Guía SHALL empezar de nuevo, también después de recargar.
9. WHILE la Guía está activa, THE Guía SHALL atrapar el foco entre sus controles y la región resaltada y anunciar cada paso en una región `aria-live`.
10. WHILE el Movimiento reducido está activo, THE Guía SHALL cambiar de paso sin animar el Velo ni el avatar.

### Requirement 9: Voz por turnos

**User Story:** Como coordinador en el campo, quiero hablarle a Surco y escuchar sus respuestas, para usarlo sin escribir.

#### Acceptance Criteria

1. WHEN el usuario activa el micrófono, THE Surco SHALL grabar hasta que lo detenga o pasen 60 s.
2. WHEN termina la grabación, THE Surco SHALL poner la transcripción en el campo de texto, editable y sin enviarla.
3. WHEN el usuario pulsa **Escuchar** en una respuesta, THE Surco SHALL leerla en voz alta y permitir detenerla, con una sola lectura a la vez.
4. THE Surco SHALL mostrar y anunciar en una región `aria-live` los estados de grabación, transcripción y reproducción.
5. IF el permiso del micrófono se deniega, el navegador no lo admite o falla la conexión, THEN THE Surco SHALL mostrar un mensaje con la causa y una forma de reintentar o de escribir.
6. WHERE `PUBLIC_VOICE_MODE` es `api`, THE Adaptador de voz SHALL usar las rutas provisionales `/v1/assistant/transcribe` y `/v1/assistant/speech`, pendientes de confirmar por Álvaro y Piero.

### Requirement 10: Fichas del equipo

**User Story:** Como jurado, quiero ver quién hizo cada parte, para entender el reparto del equipo.

#### Acceptance Criteria

1. THE Créditos SHALL mostrar una ficha por integrante con nombre, título de rol en texto, un icono propio del rol y su enlace: Álvaro, backend e integraciones AWS; Iván, frontend y experiencia de Surco; Piero, reglas, contratos y pruebas.
2. THE Créditos SHALL dar a cada enlace un nombre accesible con la persona y el aviso de que se abre en otra pestaña.

### Requirement 11: Configuración

**User Story:** Como usuario, quiero un botón de configuración, para cambiar el tema y abrir la ayuda y los créditos.

#### Acceptance Criteria

1. THE Web SHALL mostrar un botón de Configuración en la barra de marca y en la cabecera de la Consola, visible en cualquier ancho de vista.
2. WHEN el usuario pulsa el botón de Configuración, THE Configuración SHALL abrirse como `<dialog>` con las opciones **Tema**, **Ver la guía otra vez** y **Créditos**.
3. WHEN el usuario cierra la Configuración con Escape, con el botón de cerrar o al pulsar fuera, THE Configuración SHALL devolver el foco al botón que la abrió.

### Requirement 12: Tema claro y oscuro

**User Story:** Como usuario, quiero elegir entre tema claro y oscuro, para leer cómodo según la luz.

#### Acceptance Criteria

1. THE Configuración SHALL ofrecer **Claro**, **Oscuro** y **Según el sistema**, con «Según el sistema» por defecto.
2. WHEN el usuario elige un tema, THE Web SHALL aplicarlo a la Portada, la Consola, Surco y los paneles, y guardarlo en `localStorage`.
3. THE Web SHALL aplicar el tema guardado antes del primer pintado, sin parpadeo.
4. THE Web SHALL cumplir WCAG AA en los dos temas, también en las prioridades, el plano y los estados de foco.
5. THE Web SHALL actualizar `color-scheme` y `theme-color` según el tema activo.

### Requirement 13: Créditos y tecnologías

**User Story:** Como jurado, quiero ver el equipo y las tecnologías del proyecto en un panel, para conocerlos sin salir de la demo.

#### Acceptance Criteria

1. WHEN el usuario elige **Créditos** en la Configuración, THE Créditos SHALL abrirse como panel modal con el equipo KiroLab USAT, las fichas del Requirement 10 y el saludo de Surco.
2. THE Créditos SHALL listar los servicios de AWS usados (Amplify Hosting, API Gateway, Lambda, DynamoDB, CloudWatch, CDK y Bedrock), cada uno con su logo y una línea sobre para qué se usó.
3. THE Créditos SHALL listar las tecnologías de desarrollo (Astro, React, TypeScript, Vite, Vitest, Playwright y Kiro), cada una con su logo y su uso.
4. THE Créditos SHALL integrar los logos en la paleta y en el tema activo y usar solo logos cuya licencia o pauta de marca lo permita, con la fuente anotada en el código.
5. THE Créditos SHALL marcar los logos como decorativos y dar el nombre de cada servicio o tecnología en texto.
6. THE Portada SHALL retirar la sección Equipo y dejar en el pie un enlace **Créditos** que abre el mismo panel.

### Requirement 14: Agua realista

**User Story:** Como coordinador, quiero que el agua del plano parezca agua, para leer de un vistazo dónde se acumula.

#### Acceptance Criteria

1. THE Consola SHALL pintar el canal de riego, el reservorio y el agua acumulada con una textura de agua realista con reflejos, profundidad y orilla húmeda.
2. WHILE el Movimiento reducido no está activo, THE Consola SHALL animar el agua con un movimiento lento de reflejos y corriente en el canal.
3. WHILE el Movimiento reducido está activo, THE Consola SHALL mostrar el agua quieta con la misma textura.
4. THE Consola SHALL mantener el agua acumulada distinguible en los dos temas y con la capa de agua apagada atenuarla como las demás señales.
5. THE Consola SHALL limitar el coste del agua a imágenes de 40 KB o menos por textura y a animaciones de `transform`, `opacity` o `background-position`.

### Requirement 15: Surco discreto en pantalla pequeña

**User Story:** Como coordinador en el móvil, quiero que Surco no me tape la consola, para trabajar con la parcela a la vista.

#### Acceptance Criteria

1. WHERE el ancho de vista es una Pantalla pequeña, THE Surco SHALL mostrarse como un botón compacto de 48 px junto a la barra de acción, sin etiqueta flotante.
2. WHERE el ancho de vista es una Pantalla pequeña, WHEN el usuario abre Surco, THE Surco SHALL abrirse como hoja inferior a media altura, ampliable al arrastrarla y con la consola visible encima.
3. WHERE el ancho de vista es una Pantalla pequeña, WHEN Surco ejecuta una acción en la consola, THE Surco SHALL bajar a una franja de una línea y dejar visible el resultado.
4. WHERE el ancho de vista es una Pantalla pequeña, WHILE el usuario se desplaza hacia abajo, THE Surco SHALL ocultar su botón y mostrarlo de nuevo al subir o al detenerse.
5. WHERE el ancho de vista es una Pantalla pequeña, THE Surco SHALL no abrirse solo, salvo durante la Guía.

### Requirement 16: Consola para pantalla pequeña

**User Story:** Como coordinador en el móvil, quiero una consola ordenada para pantallas pequeñas, para elegir, entender y programar con el pulgar.

#### Acceptance Criteria

1. WHERE el ancho de vista es una Pantalla pequeña, THE Consola SHALL mostrar arriba una cabecera fija y compacta con el escenario, «Escenario simulado», el recuento de programadas y el botón de Configuración.
2. WHERE el ancho de vista es una Pantalla pequeña, THE Consola SHALL ofrecer un selector segmentado **Cola** y **Plano** que alterna las dos vistas y conserva la parcela elegida.
3. WHERE el ancho de vista es una Pantalla pequeña, WHEN el usuario elige una parcela, THE Consola SHALL abrir su ficha como hoja inferior con las señales, las razones y «Programar inspección» a la vista.
4. WHERE el ancho de vista es una Pantalla pequeña, THE Consola SHALL mantener «Programar inspección» en una barra inferior fija sobre `safe-area-inset-bottom`.
5. WHERE el ancho de vista es una Pantalla pequeña, THE Consola SHALL dar a cada control 44 px o más, sin scroll horizontal, a 320, 375 y 412 px de ancho.
6. WHERE el ancho de vista es una Pantalla pequeña, THE Web SHALL abrir directamente en la Consola, sin la Portada.
7. WHERE el ancho de vista es una Pantalla pequeña, THE Web SHALL no descargar las imágenes de la Portada.
8. WHERE el ancho de vista es una Pantalla pequeña, THE Consola SHALL conservar el flujo completo: elegir una parcela, ver sus razones, programar la inspección y recuperarla al recargar.

### Requirement 17: Modo voz con ElevenLabs

**User Story:** Como coordinador en el campo, quiero pasar del chat a una conversación por voz con Surco, para preguntarle y oír sus respuestas sin escribir ni tocar la pantalla.

#### Acceptance Criteria

1. THE Surco SHALL mostrar en el panel un botón **Hablar con Surco** que cambia del modo chat al Modo voz y un botón **Volver al chat** que hace lo contrario.
2. WHEN el usuario activa el Modo voz, THE Surco SHALL pedir una Sesión de voz a la ruta de Álvaro y, con el permiso del micrófono concedido, iniciar la conversación con el Agente de voz.
3. WHILE el Modo voz está activo, THE Surco SHALL mostrar el avatar grande en el centro del panel con un estado visible y anunciado de **Conectando**, **Escuchando**, **Surco habla** o **Pensando**, y una onda ligada al volumen de entrada y de salida.
4. WHILE el Modo voz está activo, THE Surco SHALL mostrar la transcripción en vivo de los dos lados y añadirla al mismo historial del chat al terminar.
5. WHILE el Modo voz está activo, THE Surco SHALL ofrecer **Silenciar micrófono**, **Interrumpir** y **Terminar**, con objetivos de 44 px o más y Escape para terminar.
6. WHEN el Agente de voz pide una acción de consola (seleccionar parcela, mostrar plano, ficha o cola, cambiar una capa), THE Surco SHALL ejecutarla con las ConsoleActions y mostrarla con el haz que señala la región.
7. WHEN el Agente de voz pide programar una inspección, THE Surco SHALL mostrar la tarjeta de confirmación existente y programar solo tras la confirmación de la persona, por toque o por un «sí» explícito.
8. IF la Sesión de voz falla, se deniega el micrófono, se corta la conexión o se agota la cuota, THEN THE Surco SHALL terminar el Modo voz, explicar la causa y volver al chat sin perder el historial.
9. WHEN el usuario termina el Modo voz, cierra el panel o abandona la página, THE Surco SHALL cerrar la conversación y liberar el micrófono.
10. WHERE `PUBLIC_VOICE_AGENT` no está configurado, THE Surco SHALL ofrecer un Modo voz de demostración rotulado como simulado, que usa el reconocimiento y la síntesis del navegador con el motor local.
11. THE Surco SHALL no incluir ninguna clave de ElevenLabs en el navegador: solo usa el token o la URL firmada que devuelve la ruta de Álvaro.
12. WHILE el Movimiento reducido está activo, THE Surco SHALL sustituir la onda animada por un indicador de nivel estático.
