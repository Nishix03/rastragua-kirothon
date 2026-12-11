# Ronda de Parcelas

Propuesta de MVP para el eje 03, Seguridad en la agricultura, de Kirothon 2026. Un coordinador de campo revisa parcelas de un escenario de lluvias asociadas a El Niño, entiende por qué una requiere atención primero y la añade a su cola de inspecciones.

La demo utiliza un escenario ficticio en Lambayeque. Las parcelas, observaciones y prioridades son simuladas. El producto es un prototipo demostrativo para organizar inspecciones. Para el contexto regional, consultar el [monitoreo de El Niño de SENAMHI Lambayeque](https://www.senamhi.gob.pe/main.php?dp=lambayeque&p=fenomeno-el-nino).

## Arranque del equipo

1. Confirmar con el reto completo y las bases que este alcance encaja. Ajustar el flujo antes de congelar el contrato.
2. Leer [el brief común](docs/mvp.md) y [las reglas de edición](AGENTS.md). Cada persona recibe por separado su plan de ejecución.
3. Acordar [el contrato HTTP](contracts/api-v1.md) y usar [el escenario de ejemplo](contracts/scenario.example.json) para avanzar en paralelo.
4. Publicar un primer corte funcional en Amplify y comprobar el registro de una inspección en CloudWatch.

Este repositorio empieza con los acuerdos y el contrato propuesto. El desarrollo, el entorno AWS y la URL de demo se incorporarán a medida que el equipo los valide.
