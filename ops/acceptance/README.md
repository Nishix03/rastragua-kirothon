# Verificación pública de solo lectura

Encargo de Kiro IDE del plan de Álvaro. `verify-public-release.ps1` comprueba el despliegue publicado con peticiones GET y sin credenciales. Las escrituras y la correlación completa en CloudWatch las prueba `ops/smoke.ps1`.

## Uso

Requiere PowerShell 7.0 o superior. Álvaro entrega la URL de Amplify y el output `ApiBaseUrl` del stack.

```powershell
pwsh -NoProfile -File ops/acceptance/verify-public-release.ps1 -AmplifyUrl $amplifyUrl -ApiBaseUrl $apiBaseUrl
```

`-TimeoutSeconds` fija el límite de cada petición (15 s por defecto).

## Comprobaciones

| Comprobación | Criterio |
| --- | --- |
| Página HTTPS | La URL de Amplify responde 200 sin redirecciones. |
| `GET /health` | 200 y `{"status":"ok"}`. |
| `GET /v1/scenario` | 200, enviando `Origin` con el origen de Amplify (esquema, host y puerto). |
| `X-Request-Id` | Presente en la respuesta del escenario. |
| CORS Allow-Origin | Igual al origen de Amplify. No se acepta `*` ni otro origen. |
| CORS Expose-Headers | Contiene `X-Request-Id` como nombre completo. `Not-X-Request-Id` no cuenta. El nombre se compara sin distinguir mayúsculas, como define HTTP para los encabezados. |
| Escenario simulado | `simulated` es el booleano `true`. |
| Parcelas | Lista no vacía; cada parcela tiene `id`, `name`, `crop`, `observations`, `priority` y `reasons`. |

Códigos de salida: `0` si todo pasa, `1` si falla alguna comprobación y `2` si los parámetros no son válidos (URL sin HTTPS o `ApiBaseUrl` con `/v1`).

Al terminar se imprime el `X-Request-Id` del escenario con una consulta de CloudWatch Logs Insights para buscarlo en los grupos de API Gateway y de Lambda.

## Prueba sin entorno publicado

Para probar el script se admite `http` solo en `localhost`, con un aviso. Se probó con un servidor local simulado. Resultados:

| Respuesta simulada | Código | Resultado |
| --- | ---: | --- |
| Origen exacto y `Content-Type, X-Request-Id` | 0 | 8 de 8 correctas |
| `Access-Control-Allow-Origin: *` | 1 | Falla CORS Allow-Origin |
| Otro origen | 1 | Falla CORS Allow-Origin |
| Sin `Access-Control-Allow-Origin` | 1 | Falla CORS Allow-Origin |
| `Access-Control-Expose-Headers: Not-X-Request-Id` | 1 | Falla CORS Expose-Headers |
| `Access-Control-Expose-Headers: x-request-id` | 0 | Correcto |
| `"simulated":"true"` (cadena) | 1 | Falla Escenario simulado |
| Servidor apagado | 1 | Fallan página, health y escenario |
| URL `http` pública o `ApiBaseUrl` con `/v1` | 2 | Parámetros rechazados |

Pendiente: ejecutar el comando contra la URL de Amplify y la API publicadas y anotar el resultado.
