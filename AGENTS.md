# Acuerdos de edición

Cada tarea tiene un único responsable. Leer el resto del repositorio para entender las dependencias. Pedir al propietario cualquier cambio que toque otro ámbito.

| Responsable | Rutas de escritura | Entrega |
| --- | --- | --- |
| Iván | `apps/web/**`, `.kiro/**`, `docs/demo/**`, `docs/mvp.md`, `README.md`, `AGENTS.md`, `.gitignore` | Producto, experiencia web, evidencia de Kiro, guion e integración de PR |
| Piero | `services/api/**`, `contracts/**` | Contrato HTTP, reglas, persistencia y pruebas de API |
| Álvaro | `infra/**`, `ops/**`, `amplify.yml`, `.github/workflows/**` | Despliegue CDK, Amplify Hosting, CloudWatch y operación AWS |

## Ramas e integración

- Trabajar en una rama por tarea desde `main`, con nombres como `ivan/web-flujo`, `piero/api-inspecciones` y `alvaro/aws-hosting`. Mantener ramas y carpetas de trabajo independientes al paralelizar.
- Declarar antes de editar el ticket, las rutas que se van a tocar y la comprobación de salida. Una ruta, un escritor. Preparar en la rama los cambios y consultar al responsable si el trabajo invade su alcance.
- Piero publica el contrato antes de la primera implementación. Los cambios que afecten a consumidores se acuerdan entre los tres y se fusionan antes del código que los usa. Favorecer cambios aditivos tras el primer corte.
- Revisar `git diff --cached --name-only` y `git diff --cached` antes de cada commit. El historial usa mensajes del producto o de la tarea, sin atribución automática a asistentes. Usar identidades reales del equipo y documentar en la evidencia el uso verificable de Kiro.
- Iván integra PR pequeños a `main` después de comprobar alcance y pruebas. Piero revisa contratos y reglas. Álvaro revisa configuración, despliegue y cambios que afecten a los recursos. Una sola persona despliega cambios de infraestructura al entorno de demo.
- Versionar únicamente configuración pública, código y ejemplos sintéticos. Los perfiles y credenciales de la hackathon se gestionan fuera del repositorio.
