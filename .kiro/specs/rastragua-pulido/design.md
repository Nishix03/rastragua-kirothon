# Diseño técnico · Ronda de pulido de Rastragua

## Overview

La demo está publicada en `https://main.d1w78scu5l2kjd.amplifyapp.com` desde `origin/main` (7e11c1b), que ya integra la consola de Iván, la API v1 de Piero y la infraestructura de Álvaro. La rama `ivan/frontend` coincide con `origin/ivan/frontend` y va 34 commits por detrás de `origin/main` en rutas de otros responsables (`infra/**`, `ops/**`, `services/api/**`, `contracts/handoff-api.md`, `amplify.yml`). No hay diferencias en `apps/web/**` entre las dos ramas.

Trabajo local sin subir:

| Origen | Contenido |
| --- | --- |
| `ivan/frontend` (sin commit) | 12 webp nuevos de Surco (pin blanco con cara, hojas y surco de tierra), `surco-saludo-256/512.webp`, `team/kirolab-usat.webp`, `.kiro/specs/rastragua-mvp/`, `docs/demo/acceptance.md` |
| Worktree `rastragua-opus-consola` (sin commit) | Texturas del plano en `public/field/` (14 webp), cambios en `FieldMap.tsx`, `ParcelConsole.css`, `tests/e2e/parcel-console.spec.ts` y la prueba nueva `tests/field-textures.test.ts` |

Esta ronda cubre seis frentes acordados con Iván:

1. **Intro de apertura (icon reveal).** El símbolo se dibuja en el centro y la capa se abre desde el pin.
2. **Animaciones de aparición con el scroll.** Cada sección entra con un gesto propio del campo.
3. **Nuevo diseño de Surco.** Arte nuevo en 7 estados y panel rediseñado. El motor local no cambia.
4. **Rendimiento.** Menos JavaScript y CSS en la carga inicial, imágenes ajustadas al dispositivo.
5. **Móvil solo con la consola.** Por debajo de 48rem la página es la consola, sin portada.
6. **Texturas del plano.** Integrar el trabajo pendiente del worktree.

El plan para conectar Surco con OpenRouter quedó descartado. Surco sigue con su motor local.

**Alcance de escritura:** `apps/web/**`, `.kiro/**`, `docs/demo/**`. Nada en `services/**`, `contracts/**`, `infra/**` ni `ops/**`.

## Architecture

```mermaid
graph TD
  subgraph HTML estático · Astro
    A[BaseLayout] --> I[Intro · inline CSS + script mínimo en head]
    A --> B[Barra de marca]
    A --> P[index.astro]
    P --> H[Hero · solo ≥48rem]
    P --> N[Cuaderno · solo ≥48rem]
    P --> C[Sección consola]
    P --> T[Equipo · solo ≥48rem]
    P --> F[Despedida y pie · solo ≥48rem]
    P --> R[reveal.ts · observador de aparición]
  end
  subgraph Isla React · client:load
    C --> PC[ParcelConsole]
    PC --> FM[FieldMap + texturas]
    PC -. React.lazy en inactividad .-> AD[AssistantDock + AssistantDock.css]
    AD --> SA[SurcoAvatar · 7 estados]
    AD --> EN[engine.ts · motor local]
  end
  PC -->|fixture o live| API[API v1 · API Gateway → Lambda → DynamoDB]
```

El único cambio estructural de la isla es que `AssistantDock` deja de importarse de forma estática y pasa a un chunk propio. El contrato `ConsoleSnapshot`/`ConsoleActions` de `features/assistant/types.ts` se conserva.

## Components and Interfaces

### 1. Intro de apertura

**Objetivo:** una entrada de marca de 1,2 s como máximo que no retrase el LCP ni bloquee la interacción.

```mermaid
sequenceDiagram
  participant Head as script inline en head
  participant CSS as intro.css (inline)
  participant U as Usuario
  Head->>Head: ¿sessionStorage 'rastragua.intro' y sin reduced-motion?
  alt primera visita
    Head->>CSS: html.has-intro
    CSS->>CSS: 0–450 ms parcela se dibuja · surcos en cascada
    CSS->>CSS: 450–750 ms pin cae con rebote y se llena de agua
    CSS->>CSS: 750–1150 ms clip-path circle() se abre desde el pin
    U-->>Head: clic, tecla o scroll → salta al final
    CSS->>Head: animationend → quita la capa del DOM
  else visitas siguientes o reduced-motion
    Head->>Head: no añade la clase; la capa nunca se pinta
  end
```

Decisiones:

- La capa es HTML y CSS inline en `BaseLayout`, sin depender de que cargue el bundle. Un script de menos de 400 bytes en el `<head>` decide antes del primer pintado, sin parpadeo.
- La foto del hero se pinta debajo desde el primer fotograma, así que el LCP no espera a la intro. Solo se animan `clip-path`, `opacity`, `transform` y `stroke-dashoffset`.
- La capa es `aria-hidden` y `pointer-events: none` desde los 750 ms. Cualquier clic o tecla la termina. Si a los 2 s sigue en el DOM por un fallo, se retira sola.
- Reutiliza el símbolo de `BrandMark.astro` y los keyframes `mark-draw` y `pin-drop`. La animación del símbolo del hero se recoloca para que empiece cuando termina la intro, o de inmediato si la intro no se muestra.

### 2. Animaciones de aparición con el scroll

**Principio:** cada aparición cuenta algo del campo después de la lluvia. El estado base siempre es visible. La animación solo acompaña la entrada, así que sin JavaScript, en navegadores sin soporte o con movimiento reducido el contenido está ahí.

#### Motor

- **CSS primero.** Con `@supports (animation-timeline: view())` se usan animaciones ligadas al scroll, sin JavaScript y fuera del hilo principal. Ya hay precedentes en `landing.css` (cuaderno y despedida).
- **Respaldo.** Un `reveal.ts` de unas 40 líneas con un único `IntersectionObserver` añade `is-in` a los elementos `[data-reveal]` en Firefox y en navegadores sin soporte. Deja de observar cada elemento tras su entrada. Solo funciona si `html` tiene la clase `can-reveal`, que pone el mismo script, de modo que sin JavaScript nada queda oculto.
- **Movimiento reducido.** Un bloque `@media (prefers-reduced-motion: reduce)` anula todo. El estado final se ve de inmediato.
- **Presupuesto.** Solo `transform`, `opacity`, `clip-path`, `mask-position` y `stroke-dashoffset`. No se anima `filter` sobre áreas grandes. `will-change` solo durante la animación.

#### Catálogo de gestos

| Variante `data-reveal` | Gesto | Dónde |
| --- | --- | --- |
| `furrow` | Barrido de `clip-path: inset()` de izquierda a derecha con un ligero `skewX`, como un arado que abre el surco | Titulares de sección (`notebook__heading`, `team__title`, `farewell__title`), línea por línea |
| `seep` | El elemento sube desde una máscara ondulada, como agua que llega al borde | Kickers y párrafos de entrada |
| `deal` | Las tarjetas se reparten desde el mazo con rotación y retardo escalonado | Pila de urgencia (Alta, Media, Baja) en el paso 01 |
| `page` | Cada ficha de señal gira desde su canto como una hoja de cuaderno (`rotateX` con perspectiva) | Las tres fichas de señal A, B y C |
| `trace` | Los números de ruta se dibujan con trazo y la línea de recorrido se extiende entre paradas | `route__num` y el conector del recorrido |
| `drop` | El pin cae con rebote y la onda de agua se expande | Ficha «La parcela queda marcada» y pin de la despedida |
| `sprout` | Escala desde la base con un rebote corto, como un brote | Fichas del equipo, en cascada; Surco saluda al final |
| `plot` | Las parcelas del plano se trazan una a una por orden de prioridad | Primera entrada de la consola en vista (solo escritorio) |

En la consola de móvil se usa solo `seep` para los elementos de la lista que entran al hacer scroll, con un retardo por posición de 40 ms y un máximo de 6 escalones. Lo que ya está en pantalla al cargar no se anima, para no retrasar la lectura.

#### Cierre: despedida y pie

El cierre cuenta el final de la historia: el agua se retira y la visita queda en orden. Es la secuencia más llamativa de la página. Va ligada al scroll, de modo que el usuario la controla al bajar y al subir.

```mermaid
sequenceDiagram
  participant S as Scroll (view-timeline de .farewell y .footer)
  S->>S: 0–25 % · la marea baja · una ola SVG desciende y deja ver los surcos secos
  S->>S: 15–45 % · el símbolo grande se dibuja · el pin cae y lanza 3 ondas
  S->>S: 30–60 % · el titular entra palabra a palabra con sellos 01, 02, 03 sobre «orden de la visita»
  S->>S: 55–75 % · surcos horizontales cruzan el pie de borde a borde, en paralaje a dos velocidades
  S->>S: 70–90 % · las notas Datos, Reglas y Contexto cuelgan de un surco como etiquetas de campo
  S->>S: 80–100 % · «RASTRAGUA» gigante brota letra a letra desde la línea de tierra
```

| Pieza | Gesto | Mecanismo |
| --- | --- | --- |
| Marea que baja | Una banda de agua (dos olas SVG con `mask` y desfase, como `tide` del cuaderno) cubre la parte alta de la despedida y desciende hasta desaparecer bajo el pie. Debajo aparecen los surcos secos. | `translate` ligado a `view()`, con `mask-position` animado en bucle lento en las olas |
| Símbolo y ondas | Ya se dibuja con el scroll. Se añaden tres anillos que se expanden desde el pin y se desvanecen al caer. | `scale` y `opacity` de 3 `<ellipse>`, escalonados |
| Titular con sellos | Cada palabra sube tras una máscara (`seep`). Sobre «orden de la visita» se estampan tres sellos numerados 01, 02 y 03 con rotación leve y un rebote corto, como las inspecciones programadas en la consola. | `clip-path` por palabra; sellos con `scale` de 1,4 a 1 |
| Surcos del pie | Cinco curvas SVG de borde a borde que se trazan con `stroke-dashoffset`. Las pares se desplazan más despacio que las impares, lo que da profundidad. | `stroke-dashoffset` y `translate` en `view()` |
| Etiquetas de campo | Las tres notas bajan desde el último surco con un balanceo amortiguado (`rotate` de −4° a 0°) y su etiqueta en mono se escribe con un barrido de `clip-path`. | `transform-origin: top`, retardo escalonado |
| Marca gigante | «RASTRAGUA» ocupa el ancho del pie (`clamp(4rem, 16vw, 14rem)`, Fraunces). Las letras emergen desde una línea de tierra con `translateY(100%)` a 0 y retardo por letra, como brotes. Una gota cae sobre la «A» final y deja una onda. | Una `<span>` por letra con `--i`; contenedor con `overflow: clip` |
| Interacción (solo puntero fino) | Al pasar el ratón sobre la marca gigante, la letra bajo el cursor se hunde 6 px y rebota, como si pisara barro. Sin efecto en táctil. | CSS `:hover` por letra, transición con `--ease-spring` |

Reglas del cierre:

- **Estado base completo.** Sin soporte de `animation-timeline`, el respaldo por `IntersectionObserver` reproduce la secuencia por umbrales (marea, símbolo, titular, surcos, etiquetas, marca) en unos 1,6 s. Sin JavaScript o con movimiento reducido, todo se ve en su estado final: sin marea, con el símbolo dibujado y las letras en su sitio.
- **Accesibilidad.** La marca gigante es decorativa (`aria-hidden`), porque «Rastragua» ya se lee en el pie. Los sellos son `aria-hidden`, y el titular conserva su texto como un único nodo legible por lectores de pantalla (las palabras se envuelven sin romper el texto accesible).
- **Coste.** Todo es SVG inline y CSS: no se añade ninguna imagen ni librería. La sección lleva `content-visibility: auto` con `contain-intrinsic-size` para no costar nada hasta acercarse.
- **Móvil.** El cierre se oculta por debajo de 48rem, según la sección 5. Si quieres un cierre también en móvil, la versión reducida sería solo la marca gigante brotando bajo la consola.

### 3. Nuevo diseño de Surco

#### Arte

| Estado (`AvatarMood`) | Archivo | Uso |
| --- | --- | --- |
| `idle` | `surco-reposo` | Lanzador y cabecera |
| `blink` | `surco-parpadeo` | Parpadeo cada 3 a 6 s en reposo |
| `thinking` | `surco-pensando` | Mientras el motor responde |
| `explaining` | `surco-explicando` | Respuesta con traza o regla |
| `success` | `surco-exito` | Inspección programada |
| `warning` | `surco-aviso` | Error o fuera de alcance |
| `greeting` (nuevo) | `surco-saludo` | Primera apertura de la sesión y sección del equipo |

El arte nuevo ya trae su propio suelo (el surco de tierra), por lo que se retiran `WaterLayer` (ondas, gotas y destellos) y la sombra de contacto. Se conservan la flotación, el squash & stretch, el parpadeo y el parallax. La flotación se aplica solo al pin: la base de tierra queda fija mediante un recorte con máscara inferior y la animación se limita a `translateY` de 2 a 3 px. Hay que comprobar en la revisión visual si separar el pin de la base se ve natural. Si no, flota la imagen entera con una amplitud menor.

#### Panel

```mermaid
graph LR
  L[Lanzador · Surco 72px sobre píldora papel] -->|recorte circular desde el pin| P
  subgraph P[Panel]
    H[Cabecera · Surco 56px, nombre en Fraunces, estado en mono, cerrar]
    M[Mensajes · burbujas papel con borde de surco; usuario en tinta]
    S[Sugerencias · chips con hoja a la izquierda, desplazables]
    E[Entrada · campo con borde de tierra y botón pin de envío]
    H --> M --> S --> E
  end
```

- **Paleta.** Se usan solo tokens de `tokens.css`: papel claro para la superficie, tinta para el texto del usuario, oliva (el de las hojas del arte) para los acentos y agua para el foco y los enlaces. Todas las combinaciones deben pasar WCAG AA.
- **Forma.** Esquinas de 20 px, borde de 1 px en tinta al 12 %, textura de grano compartida con `surfaces.css` y un filete ondulado (surco) bajo la cabecera, en SVG inline.
- **Burbujas.** Las de Surco salen de un pico orientado al avatar. Las del usuario van alineadas a la derecha, en tinta. Los bloques `trace`, `plan` y `confirm` se reestilan como fichas de cuaderno con la misma retícula de la ficha de parcela.
- **Movimiento.** Se mantienen el recorte circular de apertura y el FLIP del avatar. Los mensajes nuevos entran con `seep`.
- **Sin cambios de lógica.** `engine.ts`, `run.ts`, `knowledge.ts` y los procedimientos siguen igual. Las pruebas existentes (`assistant-*.test.tsx`, `e2e/assistant.spec.ts`) deben pasar sin modificarse salvo en los selectores de estilo, si cambian.

### 4. Rendimiento

Línea base del build actual (`apps/web/dist/_astro`, sin comprimir): `client.js` 204 KB, `ParcelConsole.js` 103 KB, CSS global 131 KB. La primera tarea medirá los tamaños comprimidos y Lighthouse móvil en la URL publicada para fijar los objetivos con números.

| Medida | Mecanismo |
| --- | --- |
| Asistente diferido | `React.lazy(() => import('../assistant/AssistantDock'))`, montado en `requestIdleCallback` (con un respaldo de `setTimeout`) o al primer `/`, Ctrl+K o toque del lanzador. Mientras tanto se pinta un lanzador estático equivalente. Así salen de la carga inicial unos 85 KB de JS y 52 KB de CSS sin comprimir. |
| CSS por sección | `AssistantDock.css` viaja con su chunk. `landing.css` se queda en la página, pero las reglas solo de escritorio van dentro de `@media (min-width: 48rem)`. |
| Imágenes | La foto de equipo pasa a `kirolab-usat.webp`. Las texturas del plano usan la versión de 256 px en móvil y 512 px en escritorio, con `image-set()` o `srcset`. Ninguna imagen de las secciones ocultas en móvil se descarga allí (ver sección 5). |
| Fuentes | Precarga de Figtree en móvil, porque la consola es lo primero. Fraunces solo en escritorio, como ahora. |
| Trabajo en el hilo principal | Los manejadores de scroll del hero ya usan rAF. El de `AssistantDock.readBar` se limita a cuando el panel está montado. |

**Presupuesto de aceptación** (Lighthouse móvil, mediana de 3 cargas frías): LCP ≤ 2,5 s, CLS ≤ 0,1, TBT ≤ 200 ms. Además, el JS inicial comprimido debe ser menor que la línea base.

### 5. Móvil: solo la consola

**Punto de corte:** `max-width: 47.99rem`, el mismo que ya usan `AssistantDock` (`compact`) y la hoja inferior de la ficha.

```mermaid
graph TD
  V{ancho < 48rem}
  V -->|sí| M1[Barra de marca compacta, siempre visible, con aviso «Escenario simulado»]
  M1 --> M2[Consola a pantalla completa]
  M2 --> M3[Ficha como hoja inferior · Surco como hoja inferior]
  V -->|no| D1[Página completa: hero, cuaderno, consola, equipo, despedida]
```

Decisiones:

- **Un solo HTML.** Astro genera una página estática, así que el corte es de CSS. `hero`, `notebook`, `team`, `farewell` y `footer` llevan `display: none` en móvil.
- **Sin descargas inútiles.** Las imágenes con `loading="lazy"` dentro de `display: none` no se piden. Las del hero son `eager`, así que su `<picture>` recibe una primera `<source media="(max-width: 47.99rem)">` con un GIF transparente de 1×1 en `data:`. También se quita la `<link rel="preload">` del panel móvil y desaparece la variante «móvil vertical» de la escena. Por debajo de 48rem esa variante ya no existe y en tabletas vertical de 48rem o más se mantiene. **Contrapartida:** se pierde el hero vertical en teléfonos, que fue trabajo de rondas anteriores. Es la decisión acordada.
- **Barra de marca.** En móvil se muestra fija desde el inicio, sin el `IntersectionObserver` del hero, con el símbolo, «Rastragua», la etiqueta «Escenario simulado» y un enlace «Acerca de», que abre un `<dialog>` con el propósito y el aviso de datos ficticios. Así se cumple el requisito 1.1 (entender el propósito) sin la portada.
- **Consola.** Ocupa `100dvh` menos la barra. Plano arriba, lista debajo y ficha como hoja inferior, como ahora. Se revisan los objetivos táctiles (44 px como mínimo), `safe-area-inset-bottom` en la hoja y en la barra de acción, y que el lanzador de Surco no tape la acción principal.
- **Enlace de salto.** «Saltar a la consola» se oculta en móvil, porque la consola ya es lo primero.

### 6. Texturas del plano

Se trae el diff del worktree `rastragua-opus-consola` a `ivan/frontend` tal cual (`textureFor` por cultivo, con la variante anegada solo si la capa de agua está activa), se revisa con la prueba `field-textures.test.ts` y la e2e ampliada, y después se aplica la regla de 256 px y 512 px de la sección 4. Primero se hace commit en su rama `ivan/mejora-consola` y luego se fusiona, para conservar la autoría.

## Data Models

No cambia ningún tipo de la API ni del contrato. Cambios locales:

```ts
// features/assistant/SurcoAvatar.tsx
export type AvatarMood = 'idle' | 'thinking' | 'explaining' | 'success' | 'warning' | 'greeting';

// Claves de almacenamiento del navegador (todas en sessionStorage, sin datos personales)
'rastragua.intro'        // '1' tras ver la intro
'rastragua.surco.dropped' // existente
```

## Testing Strategy

| Frente | Comprobación |
| --- | --- |
| Intro | e2e: la capa aparece en la primera visita y no en la segunda; con `reducedMotion: 'reduce'` no aparece; un clic la termina; el CTA es clicable a los 1,2 s. |
| Scroll | e2e: con `reducedMotion: 'reduce'` todo `[data-reveal]` es visible sin desplazarse; sin JS (`javaScriptEnabled: false`) todo es visible. |
| Cierre | e2e: al llegar al pie, las letras de la marca gigante y las tres etiquetas quedan con `opacity: 1` y sin transformación; el titular de la despedida se lee completo con `getByRole('heading')`. Capturas de la secuencia al 25 %, 50 % y 100 % en `.local/rondas/r08/`. |
| Surco | Pruebas existentes en verde. Vitest: `greeting` usa `surco-saludo`; no se renderiza `WaterLayer`. axe sin infracciones con el panel abierto. |
| Rendimiento | El chunk del asistente no se pide antes de la inactividad (e2e con escucha de red). Lighthouse móvil ×3 en la URL publicada, registrado en `docs/demo/acceptance.md`. |
| Móvil | Proyecto `movil` (Pixel 7): hero, cuaderno y equipo no visibles; ninguna petición a `/media/hero-*` ni `/team/*`; el flujo completo (abrir, elegir, programar y recargar) pasa. |
| Accesibilidad | axe en escritorio y móvil; recorrido por teclado de la intro, la consola y Surco. |

Capturas por ronda en `.local/rondas/r08/` (no versionadas), como en las rondas anteriores.

## Error Handling

- **La intro se percibe como espera.** Se mitiga con la duración de 1,2 s, la posibilidad de saltarla, una sola vez por sesión y la foto pintada debajo.
- **`animation-timeline` en Firefox.** Lo cubre el respaldo con `IntersectionObserver`. La experiencia en Firefox es por umbral, no ligada al scroll.
- **Carga diferida del asistente y pruebas e2e.** Las pruebas de Surco deben esperar al lanzador real (`data-ready`) antes de interactuar.
- **Pérdida del hero vertical en teléfonos.** Es una decisión de producto. Se puede revertir con una sola media query si el jurado debe ver la portada en móvil.
- **Divergencia con `main`.** `ivan/frontend` debe fusionar `origin/main` antes de abrir el PR. No hay conflictos esperados, porque no se tocan rutas compartidas.

Errores de la ampliación: las rutas de voz y de Sesión de voz devuelven la forma de api-v1 (`code`, `message`, `requestId`). La interfaz traduce 401 o 403 a «la sesión de voz caducó», 429 a «espera unos segundos», 5xx y sin red a «no se pudo conectar». Siempre ofrece volver al chat o escribir, conserva el historial y libera el micrófono.

## Correctness Properties

No se usan pruebas basadas en propiedades. Casi todo el trabajo es interfaz, movimiento, tema y efectos del navegador (micrófono, audio, WebRTC), y para eso sirven mejor las pruebas de ejemplo con Vitest y Testing Library, las e2e con Playwright, axe y las capturas. Las reglas de prioridad, que sí admiten propiedades, son de Piero y no cambian en esta ronda.

## Fuera de alcance

- Cualquier conexión de Surco con un modelo externo (OpenRouter u otro). Descartada.
- Cambios en la API, el contrato, CDK o `amplify.yml`.

## Ampliación del 11-12-2026 (Requirements 8 revisado y 11 a 17)

El plan de OpenRouter quedó descartado. Álvaro conecta el chat con AWS Bedrock y el Modo voz con ElevenLabs; Iván hace solo la interfaz. Los contratos de las rutas nuevas son provisionales hasta que Piero los publique en `contracts/`.

### Guía con velo (Requirement 8)

```mermaid
graph TD
  G[TourOverlay · portal en body] --> V[Velo SVG a pantalla completa con máscara]
  V --> H[Hueco redondeado sobre la región del paso, recalculado con ResizeObserver y scroll]
  G --> A[Surco grande junto al hueco: estado greeting, explaining o success]
  A --> B[Bocadillo: Paso n de N, título, texto, Saltar · Atrás · Siguiente · Terminar]
```

- La guía sale del panel de Surco y pasa a un `TourOverlay` propio con `role="dialog"` y `aria-modal="true"`. El foco queda atrapado entre el bocadillo y la región resaltada, que sigue siendo interactiva.
- El velo es un SVG con `<mask>`: un rectángulo tinta al 72 % (82 % en oscuro) y un recorte redondeado con 10 px de margen. El hueco y el avatar se mueven con `transform` y una transición de 450 ms; con movimiento reducido cambian sin transición.
- El avatar se coloca al lado con más sitio de la región (derecha, izquierda, abajo o arriba). En pantalla pequeña va siempre abajo, sobre una hoja compacta.
- Pasos: cabecera del escenario, Cola, Plano y capas, Ficha, «Programar inspección» (solo explica y no programa) y el lanzador de Surco, con el ejemplo de confirmación.
- Se quitan `TourCard` del panel y `[data-tour-active]`. Se conservan `TOUR_KEY`, `tourDone` y `markTourDone`.

### Configuración, tema y créditos (Requirements 10 a 13)

- `SettingsButton` (engranaje) en la barra de marca y en la cabecera de la consola. Abre un `<dialog>` nativo con **Tema** (radio Claro, Oscuro, Según el sistema), **Ver la guía otra vez** y **Créditos**.
- El tema vive en `html[data-theme]` y en `localStorage['rastragua.theme']`. Un script inline en el `<head>` lo aplica antes del primer pintado, junto con `color-scheme` y `theme-color`. La comunicación entre el `<dialog>` de Astro y la isla React usa un `CustomEvent('rastragua:tour')`.
- Los tokens oscuros se definen en `tokens.css` bajo `[data-theme='dark']`: tinta y papel invertidos, prioridades con contraste AA sobre fondo oscuro y agua más clara. `ParcelConsole.css`, `SurcoLauncher.css` y `AssistantDock.css` pasan a usar solo variables.
- `CreditsPanel` es un `<dialog>` modal con tres bloques: el equipo (las fichas actuales con avatar y Surco saludando), **Servicios de AWS** y **Tecnologías**. Cada logo es un SVG inline monocromo con `currentColor` en `src/assets/logos/`, `aria-hidden`, con el nombre en texto, una línea de uso y la fuente y licencia en un comentario: Simple Icons (CC0) y los AWS Architecture Icons según la pauta de AWS. Kiro usa el logo de su kit de prensa. Si una pauta no permite la adaptación de color, ese logo se muestra en su color original sobre una placa neutra.
- La sección Equipo sale de la portada. El pie gana un enlace **Créditos** y se conserva el saludo de Surco dentro del panel.

### Agua realista (Requirement 14)

- Dos texturas nuevas en `public/field/`: `agua-superficie-512.webp` (onda y reflejo, enlosable) y `agua-orilla-256.webp` (borde húmedo), de 40 KB o menos cada una.
- En `FieldMap` el canal, el reservorio y los charcos usan `<pattern>` con la textura, un degradado de profundidad (más oscuro en el centro), un filete de orilla húmeda y un brillo especular. La corriente del canal desplaza el patrón con `patternTransform` animado en CSS, y los reflejos usan `opacity`.
- En tema oscuro la textura se mezcla con `mix-blend-mode: screen` para que se siga leyendo. Con la capa de agua apagada se atenúa como hoy.

### Consola y Surco en pantalla pequeña (Requirements 15 y 16)

```mermaid
graph TD
  C[Cabecera fija: escenario · Escenario simulado · 0/3 · engranaje] --> S[Selector segmentado Cola | Plano]
  S --> L[Cola: tarjetas de una columna con prioridad y señales A B C]
  S --> P[Plano a ancho completo con capas en fila desplazable]
  L --> F[Ficha como hoja inferior con señales, razones y CTA]
  F --> B[Barra inferior fija: Programar inspección + botón Surco 48 px]
```

- Por debajo de 48rem, la portada (hero, cuaderno, despedida y pie) no se muestra ni descarga imágenes, como en la sección 5. La página abre en la consola.
- El selector **Cola** y **Plano** es un `role="tablist"` y conserva la parcela elegida. La ficha sigue siendo la hoja inferior actual, con la barra de acción fija sobre `safe-area-inset-bottom`.
- Surco en pantalla pequeña: botón redondo de 48 px en la barra inferior, sin etiqueta. Al abrirse, la hoja aparece a media altura (`52dvh`) con un tirador para ampliarla. Tras una acción en la consola baja a la franja de una línea (el `peek` actual). El botón se oculta al desplazarse hacia abajo. Nunca se abre solo, salvo en la guía.

### Modo voz con ElevenLabs (Requirement 17)

```mermaid
sequenceDiagram
  participant U as Persona
  participant S as Surco (Modo voz)
  participant A as API de Álvaro
  participant E as ElevenLabs Agent
  U->>S: Hablar con Surco
  S->>A: POST /v1/assistant/voice-session {sessionId, scenario}
  A-->>S: {conversationToken | signedUrl, expiresAt}
  S->>U: permiso de micrófono
  S->>E: startSession(token, clientTools, dynamicVariables)
  E-->>S: audio, transcripciones, modo (escuchando / hablando)
  E->>S: clientTool showParcel / setLayer / reveal
  S->>S: ConsoleActions + haz
  E->>S: clientTool proposeSchedule(p01)
  S->>U: tarjeta de confirmación
  U-->>S: Sí (toque o voz)
  S->>S: scheduleInspection → resultado al agente
```

- Dependencia nueva: `@elevenlabs/react` (envuelve `@elevenlabs/client`), en un chunk aparte que solo se carga al pulsar **Hablar con Surco**. Se usa `ConversationProvider` y `useConversation` con `startSession({ conversationToken })` (WebRTC) o `{ signedUrl }` (WebSocket), según devuelva la ruta. [Documentación del SDK de React](https://elevenlabs.io/docs/eleven-agents/libraries/react).
- Contrato provisional, a confirmar con Álvaro y Piero: `POST {base}/v1/assistant/voice-session` con `{"sessionId": "<uuid>"}` y respuesta 200 `{"conversationToken": "...", "expiresAt": "..."}` o `{"signedUrl": "wss://...", "expiresAt": "..."}`. Los errores usan la forma de api-v1. Variable `PUBLIC_VOICE_AGENT=elevenlabs` para activarlo; base en `PUBLIC_VOICE_BASE_URL`.
- Herramientas de cliente que expone el frontend: `selectParcel({parcelId})`, `reveal({target})`, `setLayer({layer, visible})`, `getConsoleState()` (devuelve el `ConsoleSnapshot` resumido) y `proposeSchedule({parcelIds})`, que no programa: abre la tarjeta de confirmación y resuelve con `confirmed`, `cancelled` o el resultado de la API. Los nombres se acuerdan con Álvaro para configurarlos en el agente.
- `VoiceModeView` sustituye el registro y la entrada del panel mientras dura la conversación. Muestra el avatar a 160 px con un anillo de onda ligado a `getInputVolume` y `getOutputVolume`, el estado, las dos últimas líneas de transcripción y los botones Silenciar, Interrumpir y Terminar. En pantalla pequeña ocupa la hoja a media altura.
- Respaldo sin agente configurado: `VoiceModeView` con un `LocalVoiceSession` que encadena el reconocimiento del navegador, `respond()` del motor local y `speechSynthesis`, rotulado como «Modo voz simulado».
- Al terminar, las transcripciones pasan a `messages` como mensajes de usuario y de Surco, de modo que el chat continúa donde quedó.

### Pruebas de la ampliación

| Frente | Comprobación |
| --- | --- |
| Guía | Vitest: posición del hueco según la región, foco atrapado, Escape, `done` en `localStorage`. e2e en escritorio y móvil: el velo cubre la consola, solo la región está fuera del velo (`elementFromPoint`) y el foco vuelve al lanzador. |
| Configuración y tema | e2e: el tema se aplica antes del primer pintado (sin cambio de fondo en la primera captura), se guarda al recargar y pasa axe en claro y oscuro. |
| Créditos | e2e: 7 servicios de AWS y 7 tecnologías con nombre en texto y logo `aria-hidden`; la sección Equipo ya no está en la portada. |
| Agua | Vitest de `FieldMap`: patrones de agua presentes y atenuados con la capa apagada. Capturas en claro y oscuro. |
| Móvil | e2e a 320, 375 y 412 px: selector Cola y Plano, ficha como hoja, CTA fija, sin scroll horizontal, botón de Surco de 48 px que no tapa la CTA y flujo completo con recarga. |
| Modo voz | Vitest con un `useConversation` simulado: estados, transcripciones al historial, herramientas que llaman a ConsoleActions, `proposeSchedule` que exige confirmación, errores 401, 429, 5xx y sin red que devuelven al chat, y micrófono liberado al cerrar. e2e del modo simulado con micrófono sintético. |
