# Implementation Plan: Ronda de pulido de Rastragua

## Overview

Plan de implementación del frontend en `apps/web/**`, con la evidencia en `docs/demo/acceptance.md`. Las tareas 1 a 6 y 11 a 13 ya están hechas y verificadas: 129 pruebas de Vitest y 58 e2e en verde, con 4 omitidas. Las demás cubren la guía con velo, la configuración con tema y créditos, el agua realista, la consola en pantalla pequeña y el Modo voz con ElevenLabs. Las rutas de Bedrock y ElevenLabs las entrega Álvaro. Mientras tanto se usan adaptadores `fixture` con contratos provisionales.

## Tasks

- [x] 1. Integrar las texturas del plano del worktree `rastragua-opus-consola`
  - _Requirements: 7.1_

- [x] 2. Surco con arte nuevo, estado `greeting` y panel rediseñado
  - _Requirements: 4.1, 4.2, 4.3_

- [x] 3. Cargar `AssistantDock` en diferido con un lanzador estático equivalente
  - _Requirements: 5.1_

- [x] 4. Intro de apertura en `BaseLayout`
  - _Requirements: 1.1, 1.2, 1.3, 1.4_

- [x] 5. Motor de apariciones y catálogo de gestos con el scroll
  - _Requirements: 2.1, 2.2, 2.3, 2.4_

- [x] 6. Cierre animado de la despedida y el pie
  - _Requirements: 3.1, 3.2, 3.3_

- [x] 11. Primera versión de la guía dentro del panel, con Saltar, Terminar y Ayuda
  - _Requirements: 8.6, 8.7, 8.8_

- [x] 12. Voz por turnos: micrófono, transcripción editable, Escuchar y adaptador `fixture` y `api`
  - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6_

- [x] 13. Fichas del equipo con rol, icono y enlaces
  - _Requirements: 10.1, 10.2_

- [x] 14. Guía de Surco con velo y región resaltada
  - [x] 14.1 Crear `TourOverlay.tsx`: portal en `body`, velo SVG con máscara y hueco redondeado que sigue la región con `ResizeObserver`, scroll y resize
    - _Requirements: 8.2, 8.10_
  - [x] 14.2 Colocar el avatar de Surco y el bocadillo en el lado con más sitio, con estado por paso y el recorrido de seis pasos (cabecera, Cola, Plano y capas, Ficha, «Programar inspección» y lanzador con el ejemplo de confirmación)
    - _Requirements: 8.3, 8.4, 8.5_
  - [x] 14.3 Atrapar el foco, anunciar cada paso en `aria-live`, Escape para saltar y devolver el foco al lanzador al terminar
    - _Requirements: 8.6, 8.7, 8.9_
  - [x] 14.4 Arrancar la guía desde `AssistantDock` tras la intro y desde **Ayuda** o la Configuración con el evento `rastragua:tour`. Retirar `TourCard` y `[data-tour-active]`
    - _Requirements: 8.1, 8.8_
  - [x] 14.5 Actualizar `assistant-tour-voice.test.tsx` y `surco-welcome.spec.ts`: velo presente, solo la región fuera del velo (`elementFromPoint`), foco atrapado y foco devuelto, en escritorio y móvil
    - _Requirements: 8.2, 8.7, 8.9_

- [x] 15. Configuración y tema claro y oscuro
  - [x] 15.1 Crear `SettingsButton` y el `<dialog>` de Configuración en `BaseLayout` y en la cabecera de la consola, con **Tema**, **Ver la guía otra vez** y **Créditos**, y devolución del foco
    - _Requirements: 11.1, 11.2, 11.3_
  - [x] 15.2 Script inline de tema en el `<head>`, `html[data-theme]`, `localStorage['rastragua.theme']`, `color-scheme` y `theme-color`
    - _Requirements: 12.1, 12.2, 12.3, 12.5_
  - [x] 15.3 Definir los tokens oscuros en `tokens.css` y llevar a variables los colores fijos de `ParcelConsole.css`, `FieldMap.tsx`, `SurcoLauncher.css`, `AssistantDock.css`, `landing.css`, `motion.css` y `finale.css`
    - _Requirements: 12.2, 12.4_
  - [x] 15.4 Escribir `tests/e2e/settings-theme.spec.ts`: tema sin parpadeo, conservado al recargar y axe en claro y oscuro en portada, consola y Surco
    - _Requirements: 12.3, 12.4_

- [x] 16. Panel de créditos con equipo y tecnologías
  - [x] 16.1 Añadir los logos SVG monocromos en `src/assets/logos/` con la fuente y la licencia anotadas: Amplify Hosting, API Gateway, Lambda, DynamoDB, CloudWatch, CDK, Bedrock, Astro, React, TypeScript, Vite, Vitest, Playwright y Kiro
    - _Requirements: 13.4_
  - [x] 16.2 Crear el `<dialog>` `CreditsPanel` con el equipo, las fichas, el saludo de Surco y los bloques **Servicios de AWS** y **Tecnologías**, con el nombre en texto y una línea de uso por logo
    - _Requirements: 13.1, 13.2, 13.3, 13.5, 10.1, 10.2_
  - [x] 16.3 Retirar la sección Equipo de la portada, añadir **Créditos** en el pie y en la Configuración y trasladar su script de saludo al panel
    - _Requirements: 13.6_
  - [x] 16.4 Trasladar `team-cards.spec.ts` al panel y comprobar 7 servicios de AWS, 7 tecnologías y los logos `aria-hidden`
    - _Requirements: 13.2, 13.3, 13.5_

- [x] 17. Agua realista en el plano
  - [x] 17.1 Generar `agua-superficie-512.webp` y `agua-orilla-256.webp`, de 40 KB o menos cada una, en `public/field/`
    - _Requirements: 14.1, 14.5_
  - [x] 17.2 Pintar en `FieldMap` el canal, el reservorio y los charcos con patrón, profundidad, orilla húmeda y brillo, más la corriente con `patternTransform` animado y los reflejos con `opacity`
    - _Requirements: 14.1, 14.2, 14.3_
  - [x] 17.3 Ajustar el agua al tema oscuro y su atenuación con la capa apagada. Prueba en `field-textures.test.ts`
    - _Requirements: 14.4_

- [x] 18. Checkpoint: vitest, `astro check`, build y Playwright en los dos proyectos en verde. Capturas en claro y oscuro en `.local/rondas/r09/`

- [x] 19. Consola reorganizada para pantalla pequeña
  - [x] 19.1 Ocultar la portada por debajo de 48rem sin descargar sus imágenes (fuentes `data:` en los `<picture>` eager, preload condicionada y sin intro en móvil)
    - _Requirements: 16.6, 16.7_
  - [x] 19.2 Cabecera fija y compacta con escenario, «Escenario simulado», recuento y engranaje
    - _Requirements: 16.1_
  - [x] 19.3 Selector segmentado **Cola** y **Plano** (`role="tablist"`) que conserva la parcela elegida
    - _Requirements: 16.2_
  - [x] 19.4 Ficha como hoja inferior con las razones a la vista y barra de acción fija sobre `safe-area-inset-bottom`. Objetivos de 44 px y sin scroll horizontal a 320, 375 y 412 px
    - _Requirements: 16.3, 16.4, 16.5_
  - [x] 19.5 Escribir `tests/e2e/mobile-console.spec.ts` con el flujo completo y la recarga, y ajustar las e2e que dependen de la portada en móvil
    - _Requirements: 16.5, 16.8, 7.2_

- [x] 20. Surco discreto en pantalla pequeña
  - [x] 20.1 Botón de 48 px en la barra inferior, sin etiqueta, que se oculta al desplazarse hacia abajo
    - _Requirements: 15.1, 15.4_
  - [x] 20.2 Hoja a media altura ampliable al arrastrarla, que baja a la franja tras una acción y no se abre sola salvo en la guía
    - _Requirements: 15.2, 15.3, 15.5_
  - [x] 20.3 e2e en móvil: el botón no tapa la CTA, la hoja deja ver la consola y no se abre sola
    - _Requirements: 15.1, 15.2, 15.5_

- [x] 21. Modo voz con ElevenLabs
  - [x] 21.1 Instalar `@elevenlabs/react` y crear `voice-agent.ts` con el contrato provisional `POST /v1/assistant/voice-session`, `PUBLIC_VOICE_AGENT` y los errores 401, 429, 5xx y sin red
    - _Requirements: 17.2, 17.8, 17.11_
  - [x] 21.2 Crear `VoiceModeView.tsx`, cargado en un chunk aparte: avatar a 160 px, onda ligada al volumen, estados anunciados, transcripción en vivo y botones Silenciar, Interrumpir y Terminar
    - _Requirements: 17.1, 17.3, 17.4, 17.5, 17.12_
  - [x] 21.3 Herramientas de cliente `selectParcel`, `reveal`, `setLayer`, `getConsoleState` y `proposeSchedule` sobre las ConsoleActions, con el haz y la tarjeta de confirmación obligatoria
    - _Requirements: 17.6, 17.7_
  - [x] 21.4 Pasar las transcripciones al historial del chat, cerrar la sesión y liberar el micrófono al terminar, al cerrar el panel o en `pagehide`
    - _Requirements: 17.4, 17.9_
  - [x] 21.5 `LocalVoiceSession` de respaldo, rotulado como simulado: reconocimiento del navegador, `respond()` y `speechSynthesis`
    - _Requirements: 17.10_
  - [x] 21.6 Escribir `tests/voice-agent.test.tsx` con un `useConversation` simulado y una e2e del modo simulado con micrófono sintético
    - _Requirements: 17.3, 17.6, 17.7, 17.8, 17.9_

- [ ] 22. Checkpoint final: batería completa en verde, Lighthouse móvil ×3 y evidencia en `docs/demo/acceptance.md` (primer ingreso, voz, Modo voz, tema, créditos y móvil), con los contratos provisionales listados para Álvaro y Piero
  - _Requirements: 5.2_

## Notes

- **Contratos provisionales**, a confirmar con Álvaro (rutas) y Piero (contrato): `POST /v1/assistant/transcribe`, `POST /v1/assistant/speech`, `POST /v1/assistant/voice-session` y los nombres de las herramientas de cliente del Agente de voz.
- **Sin claves en el navegador**: ElevenLabs solo recibe el token o la URL firmada de la ruta de Álvaro.
- **Coordinación**: `main` (0bb1bf6) trae el reporte del agricultor de Álvaro en `ParcelConsole.tsx` y `index.astro`, y la rama `pierovelezzz/tarjetas-equipo` toca las fichas. Hay que fusionar `origin/main` antes de las tareas 16 y 19 y resolver allí los conflictos.
- **Pendiente de decisión**: el gesto `plot` del plano (diseño, sección 2) sigue sin implementarse.
- **Inestabilidad conocida**: dos e2e de movimiento fallaron de forma intermitente con dos workers en paralelo. Hay que confirmarlo con `--repeat-each=3` en la tarea 18.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1", "2", "3", "4", "5", "6", "11", "12", "13"] },
    { "id": 1, "tasks": ["14.1", "15.1", "15.2", "16.1", "17.1", "19.1", "21.1"] },
    { "id": 2, "tasks": ["14.2", "15.3", "16.2", "17.2", "19.2", "21.2"] },
    { "id": 3, "tasks": ["14.3", "16.3", "17.3", "19.3", "21.3"] },
    { "id": 4, "tasks": ["14.4", "15.4", "16.4", "19.4", "21.4"] },
    { "id": 5, "tasks": ["14.5", "19.5", "21.5"] },
    { "id": 6, "tasks": ["18"] },
    { "id": 7, "tasks": ["20.1", "21.6"] },
    { "id": 8, "tasks": ["20.2"] },
    { "id": 9, "tasks": ["20.3"] },
    { "id": 10, "tasks": ["22"] }
  ]
}
```
