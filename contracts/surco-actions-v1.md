# Surco · Extensión compatible de chat v1

Aplica a `POST /v1/surco/demo/chat` y `POST /v1/surco/chat`. Conserva autenticación, cuota y campos existentes. La respuesta incluye `text` y puede incluir `speechToken` para ese texto exacto y cliente. La API de voz recibe únicamente ambos campos.

`suggestedActions` es opcional. Contiene un solo tipo por respuesta y mantiene el orden del pedido. La Lambda valida el conjunto completo, elimina duplicados y excluye inspecciones activas. Una referencia desconocida invalida toda la propuesta. Nunca se ejecutan instrucciones extraídas del texto.

| Tipo | Parámetros obligatorios | Efecto en la web |
| --- | --- | --- |
| `SCHEDULE_INSPECTION` | `parcelId` de la sesión y `requiresConfirmation: true` | Una tarjeta por parcela. Solo con permiso individual se usa el PUT de inspecciones. |
| `SHOW_PARCEL` | `parcelId` de la sesión | Abrir una ficha. Máximo una parcela. |
| `SET_LAYER` | `layer` entre `water`, `rain` y `drainage` y `visible` booleano | Aplicar cambios de visibilidad en el plano. |

Ejemplo de respuesta

```json
{"text":"Revisemos cada parcela por separado.","suggestedActions":[{"type":"SCHEDULE_INSPECTION","parcelId":"p03","requiresConfirmation":true},{"type":"SCHEDULE_INSPECTION","parcelId":"p01","requiresConfirmation":true}]}
```

Si hay una sola inspección se puede devolver también `suggestedAction`. El cliente prefiere la lista cuando está presente. Ningún permiso se deduce del historial ni de la respuesta del modelo. Las acciones de interfaz sugeridas por el modelo se ofrecen como opciones de la consola.

`forecast: true` en la petición indica una solicitud explícita de pronóstico de lluvia con `message` y `point` opcional. Solo se acepta si el mensaje pide una predicción. La respuesta incluye `forecast: true` y, si hay datos, `weatherAt` en hora de Lima y `weatherPlace`. El servidor genera y firma el parte con Open-Meteo. Esta ruta no genera acciones. La ausencia de la marca en la respuesta permite detectar versiones anteriores.
