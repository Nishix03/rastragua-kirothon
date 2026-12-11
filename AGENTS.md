# Acuerdos de edición

Cada tarea tiene un único responsable. Leer el resto del repositorio para entender las dependencias. Pedir al propietario cualquier cambio que toque otro ámbito.

| Responsable | Rutas de escritura | Entrega |
| --- | --- | --- |
| Iván | `apps/web/**`, `.kiro/**`, `docs/demo/**`, `docs/mvp.md`, `README.md`, `AGENTS.md`, `.gitignore` | Producto, experiencia web, evidencia de Kiro, guion e integración de PR |
| Piero | `services/api/**`, `contracts/**` | Contrato HTTP, reglas, persistencia y pruebas de API |
| Álvaro | `infra/**`, `ops/**`, `amplify.yml`, `.github/workflows/**` | Despliegue CDK, Amplify Hosting, CloudWatch y operación AWS |

## Ramas e integración

- Empezar en la rama asignada a cada persona, `ivan/frontend`, `piero/api` o `alvaro/infra`. Mantener carpetas de trabajo independientes al paralelizar.
- Declarar antes de editar el ticket, las rutas que se van a tocar y la comprobación de salida. Una ruta, un escritor. Preparar en la rama los cambios y consultar al responsable si el trabajo invade su alcance.
- Piero publica el contrato antes de la primera implementación. Los cambios que afecten a consumidores se acuerdan entre los tres y se fusionan antes del código que los usa. Favorecer cambios aditivos tras el primer corte.
- Revisar `git diff --cached --name-only` y `git diff --cached` antes de cada commit. El historial usa mensajes del producto o de la tarea, sin atribución automática a asistentes. Usar identidades reales del equipo y documentar en la evidencia el uso verificable de Kiro.
- Iván integra PR pequeños a `main` después de comprobar alcance y pruebas. Piero revisa contratos y reglas. Álvaro revisa configuración, despliegue y cambios que afecten a los recursos. Una sola persona despliega cambios de infraestructura al entorno de demo.
- Versionar únicamente configuración pública, código y ejemplos sintéticos. Los perfiles y credenciales de la hackathon se gestionan fuera del repositorio.

## Encargos de Kiro IDE

- **Iván.** Spec en `.kiro/specs/rastragua-mvp/`, prueba en `apps/web/tests/kiro/` y evidencia en `docs/demo/acceptance.md`.
- **Piero.** Pruebas de aceptación del contrato en `services/api/test/acceptance/`. Piero prepara el punto de entrada local y revisa el resultado.
- **Álvaro.** Verificación pública de solo lectura en `ops/acceptance/`. Álvaro proporciona las URL de prueba y revisa el resultado.

El resto de la implementación usa las rutas de la tabla. Cada responsable incorpora el encargo de Kiro a su rama cuando lo haya revisado.
