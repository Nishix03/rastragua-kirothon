# Prueba de la demo

1. Abrir Rastragua desde Amplify y entrar al escenario simulado.
2. Seleccionar la parcela de mayor prioridad y explicar las observaciones que la elevan.
3. Programar una inspección y recargar en la misma sesión para comprobar que sigue en la cola.
4. Mostrar la evidencia de Kiro y buscar en CloudWatch el identificador de una solicitud de la demo.

Iván registra la URL probada, el SHA y el resultado. Kiro IDE registra la prueba de aceptación en `acceptance.md`. El guion hablado está en [pitch.md](pitch.md) y el contexto regional en [contexto.md](contexto.md).

## Comandos del frontend

Desde `apps/web`:

| Comando | Qué comprueba |
| --- | --- |
| `npm run check` | Tipos de Astro, React y TypeScript. |
| `npm test` | Componentes y adaptadores con Vitest. |
| `npm run build` | Build estático en `dist/`, el mismo que publica Amplify. |
| `npm run test:e2e` | Recorridos en Chromium de escritorio y móvil, en modo fixture. |
| `npm run test:kiro` | Prueba de aceptación de Kiro. |

Para probar el despliegue en lugar del build local: `PLAYWRIGHT_BASE_URL=<url de Amplify> npm run test:e2e`.

## Registro de verificación

| Comprobación | Resultado | Fecha, SHA y condiciones |
| --- | --- | --- |
| URL de Amplify por acceso directo, con el CTA hasta la consola | Pendiente | |
| Móvil estrecho (360 px) y habitual (412 px), y escritorio (1440 px) | Pendiente | |
| Teclado, foco visible y prioridad con texto además de color | Pendiente | |
| Movimiento reducido | Pendiente | |
| Estados de carga, vacío, error con reintento y confirmación | Pendiente | |
| Recarga en la misma sesión y cola vacía en una sesión nueva | Pendiente | |
| LCP y CLS: mediana de 3 cargas en frío con limitación móvil (metas ≤ 2,5 s y ≤ 0,1) | Pendiente | |
| Prueba de Kiro (`npm run test:kiro`) en fixture y en live | Pendiente | |
| Request ID localizado en CloudWatch | Pendiente | |

## Para la presentación

- SHA mostrado: pendiente.
- Captura de respaldo: pendiente. Se guarda fuera del repositorio.
