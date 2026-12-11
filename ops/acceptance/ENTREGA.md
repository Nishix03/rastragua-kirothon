# Entrega del encargo de Kiro IDE

Encargo: `ops/acceptance/verify-public-release.ps1`, comprobación pública de solo lectura con GET y sin credenciales.

## Estado

- Script preparado y revisado por Álvaro (versión 1.1: origen exacto y `X-Request-Id` completo).
- Versión 1.2 probada contra un servidor local simulado. Los resultados están en [README.md](README.md#prueba-sin-entorno-publicado).
- **Pendiente:** la ejecución contra el entorno publicado. En el momento de esta entrega no hay stack desplegado ni app de Amplify, así que faltan las URL.

## Comando para el entorno publicado

```powershell
pwsh -NoProfile -File ops/acceptance/verify-public-release.ps1 -AmplifyUrl $amplifyUrl -ApiBaseUrl $apiBaseUrl
```

`$apiBaseUrl` es el output `ApiBaseUrl` de `.local/aws/outputs.json`. `$amplifyUrl` es el dominio de la rama de Amplify. Anota aquí la fecha, el SHA, el código de salida y el `X-Request-Id` cuando se ejecute. Las URL completas se quedan en `.local/`.
