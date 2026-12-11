# Cambios de verify-public-release.ps1

## 1.2

- Requiere PowerShell 7.0, como `ops/smoke.ps1`. La versión anterior no se podía analizar en Windows PowerShell 5.1 porque el archivo UTF-8 sin BOM contenía símbolos que esa versión interpreta como comillas.
- El origen CORS se deriva de la URL de Amplify (`GetLeftPart(Authority)`). Una barra final en la URL ya no rompe la comparación.
- La barra final de `ApiBaseUrl` se elimina y se rechaza el sufijo `/v1`.
- `simulated` debe ser el booleano `true`; la cadena `"true"` falla.
- Se valida que todas las parcelas tengan los campos del contrato, no solo la primera.
- Sin redirecciones y con `OperationTimeoutSeconds` cuando la versión de PowerShell lo admite.
- Corrección de la entrada 1.1: `x-request-id` en minúsculas siempre pasó, porque `-contains` no distingue mayúsculas. Es el comportamiento correcto, ya que los nombres de encabezados HTTP no distinguen mayúsculas.

## 1.1 · revisión de Álvaro en Kiro IDE

- `Access-Control-Allow-Origin` debe ser el origen exacto de Amplify. Se dejó de aceptar `*`.
- `X-Request-Id` debe aparecer como nombre completo en `Access-Control-Expose-Headers`. La versión 1.0 usaba `-match` y aceptaba `Not-X-Request-Id`.

## 1.0 · entrega inicial de Kiro IDE

- Comprobación de la página HTTPS, `GET /health`, `GET /v1/scenario`, CORS y `X-Request-Id`.
