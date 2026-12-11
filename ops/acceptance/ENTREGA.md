# Entrega del encargo de Kiro IDE

Encargo: `ops/acceptance/verify-public-release.ps1`, comprobación pública de solo lectura con GET y sin credenciales.

## Estado

- Script revisado por Álvaro (versión 1.1: origen exacto y `X-Request-Id` completo) y endurecido en la versión 1.2.
- Probado contra un servidor local simulado. Los resultados están en [README.md](README.md#prueba-sin-entorno-publicado).
- Ejecutado contra el entorno publicado con resultado correcto.

## Ejecución contra el entorno publicado

Comando exacto. `$amplifyUrl` es el dominio de la rama `main` de Amplify (`.local/aws/amplify-app.json`) y `$apiBaseUrl` es el output `ApiBaseUrl` (`.local/aws/outputs.json`). Las URL completas se quedan en `.local/`.

```powershell
pwsh -NoProfile -File ops/acceptance/verify-public-release.ps1 -AmplifyUrl $amplifyUrl -ApiBaseUrl $apiBaseUrl
```

Resultado observado el 2026-12-11 a las 17:58 UTC, con la publicación del SHA `5ac471847806f0668189bc2feabe1b7e97e9cb95` (job 3 de Amplify en `SUCCEED`). Se repitió a las 18:11 UTC tras publicar el SHA `26815921ecfd058507338a04848bee9456d13dba` (API de Piero `c99f712`, job 4) con el mismo resultado 8 de 8 y el `X-Request-Id` `IO5sNi5PCYcEMdg=`.

| Comprobación | Resultado |
| --- | --- |
| Página HTTPS | HTTP 200 |
| `GET /health` | HTTP 200, `status=ok` |
| `GET /v1/scenario` | HTTP 200 |
| `X-Request-Id` | `IO35Bi0jCYcEMiQ=` |
| CORS Allow-Origin | Origen exacto de Amplify |
| CORS Expose-Headers | `x-request-id` (API Gateway lo devuelve en minúsculas) |
| Escenario simulado | `simulated=true` |
| Parcelas | 3 parcelas con los campos del contrato |

Código de salida `0`: 8 de 8 comprobaciones correctas. El `X-Request-Id` se busca en CloudWatch con la consulta guardada `Rastragua/trazas-por-requestId` añadiendo `| filter traceId = "IO35Bi0jCYcEMiQ="`.
