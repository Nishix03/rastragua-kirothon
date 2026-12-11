# Rastragua

Propuesta de MVP para el eje 03, Seguridad en la agricultura, de Kirothon 2026. Un coordinador de campo revisa parcelas de un escenario de lluvias asociadas a El Niño, entiende por qué una requiere atención primero y la añade a su cola de inspecciones.

La demo utiliza un escenario ficticio en Lambayeque. Las parcelas, observaciones y prioridades son simuladas. El producto es un prototipo demostrativo para organizar inspecciones. Para el contexto regional, consultar el [monitoreo de El Niño de SENAMHI Lambayeque](https://www.senamhi.gob.pe/main.php?dp=lambayeque&p=fenomeno-el-nino).

## Arranque del equipo

1. Confirmar con el reto completo y las bases que este alcance encaja. Ajustar el flujo antes de congelar el contrato.
2. Leer [el brief común](docs/mvp.md) y [las reglas de edición](AGENTS.md). Cada persona recibe por separado su plan de ejecución.
3. Acordar [el contrato HTTP](contracts/api-v1.md) y usar [el escenario de ejemplo](contracts/scenario.example.json) para avanzar en paralelo.
4. Publicar un primer corte funcional en Amplify y comprobar el registro de una inspección en CloudWatch.

## Ramas de trabajo

Las tres ramas parten de la misma base de `main`. Cada persona trabaja en su ámbito y lleva a `main` sus entregas por PR.

| Persona | Rama | Primer cambio |
| --- | --- | --- |
| Iván | `ivan/frontend` | Recorrido con el escenario simulado y spec en Kiro. |
| Piero | `piero/api` | Ruta del escenario y reglas de prioridad a partir del contrato. |
| Álvaro | `alvaro/infra` | Stack del entorno de demo, configuración de Amplify y observabilidad. |

Después de clonar, cambia a tu rama con `git switch --track origin/<rama>`. Si trabajas desde un fork, crea tu rama desde la correspondiente del repositorio principal y dirige tu PR a ese mismo destino. Iván integra las entregas en `main`.

## Ejecutar la base local

Usa Node.js 24 y npm. Cada paquete tiene su propio archivo de bloqueo.

```sh
npm --prefix apps/web ci
npm --prefix apps/web run dev
```

Para verificar la compilación estática de Amplify, ejecuta `npm --prefix apps/web run build`. El resultado queda en `apps/web/dist`.

```sh
npm --prefix services/api ci
npm --prefix services/api run typecheck
npm --prefix services/api run build
npm --prefix infra ci
npm --prefix infra run synth
```

La base incluye la página inicial en Astro con React configurado, el handler de `GET /health` y una plantilla CDK con API Gateway, Lambda y grupos de registros de CloudWatch. Las rutas del escenario y las inspecciones se implementan a partir del [contrato](contracts/api-v1.md). El [guion de verificación](docs/demo/README.md) se completa con la demo desplegada.
