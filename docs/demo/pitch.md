# Pitch de Rastragua · 2 minutos

Cada bloque funciona por separado. Si el tiempo se acorta, se recortan primero los bloques marcados como opcionales. En pantalla, la URL de Amplify ya está abierta y se tiene a mano una captura de respaldo.

| Tiempo | Bloque | Qué se dice | Qué se muestra |
| --- | --- | --- | --- |
| 0:00–0:20 | Problema | «El ENFEN mantiene la alerta de El Niño Costero. Cuando llueve fuerte en Lambayeque, un coordinador de campo tiene que decidir qué parcela revisar primero, y las señales le llegan dispersas.» | Portada con los surcos tras la lluvia. |
| 0:20–0:35 | Propuesta | «Rastragua ordena las parcelas según tres señales explícitas y explica por qué una va primero. Es un escenario simulado y lo decimos en pantalla.» | Clic en «Abrir escenario». Rótulo «Escenario simulado». |
| 0:35–1:05 | Demo · entender | «La Parcela 01 tiene prioridad alta: agua acumulada, lluvia fuerte reciente y drenaje limitado. La prioridad la calcula el backend con reglas deterministas.» | Selección en el plano y en la lista, y el detalle con sus razones. |
| 1:05–1:30 | Demo · actuar | «Programo la inspección. La confirmación aparece solo cuando responde la API. Recargo y sigue en la cola. Si repito la acción, no se duplica.» | «Programar inspección» → «Programada» → recarga. |
| 1:30–1:45 | Kiro *(opcional)* | «Partimos de una spec en Kiro con criterios de aceptación y ejecutamos con Kiro la prueba del recorrido.» | `.kiro/specs/rastragua-mvp/` y el resultado de `acceptance.md`. |
| 1:45–1:55 | AWS *(opcional)* | «Amplify sirve la web. API Gateway, Lambda y DynamoDB guardan la cola de cada sesión, y CloudWatch registra cada solicitud por su identificador.» | Búsqueda del request ID en CloudWatch, con Álvaro. |
| 1:55–2:00 | Cierre | «Es un prototipo con datos ficticios. Para usarlo de verdad habría que validar las reglas con especialistas agrarios y añadir control de acceso.» | Cola con la parcela programada. |

## Frases que no se dicen

- Cifras de hectáreas, de ahorro o de impacto que no se hayan medido.
- Cualquier alianza con USAT, INIA, SENAMHI u otra institución.
- Que la prioridad procede de datos reales o de sensores.

## Plan B

- **La API no responde:** se dice en voz alta y se cambia al build en modo fixture («simulación local»). La captura de respaldo muestra el recorrido live.
- **La red del recinto falla:** se presenta la captura de respaldo y el vídeo corto del recorrido.
