# Verificación de Aceptación - Rastragua MVP

Este directorio contiene scripts de verificación de solo lectura para validar el despliegue público del MVP de Rastragua.

## `verify-public-release.ps1`

Script de PowerShell que verifica la disponibilidad y correcta configuración del despliegue público.

### Responsable

**Álvaro** - Proporciona las URLs de Amplify y API, ejecuta el script y revisa los resultados.

### Requisitos Previos

- PowerShell 5.1 o superior (Windows) / PowerShell Core 7+ (Linux/macOS)
- Acceso a internet para consultar las URLs públicas
- URLs de Amplify Hosting y API Gateway disponibles

### Uso

```powershell
# Sintaxis básica
.\verify-public-release.ps1 -AmplifyUrl "<URL_AMPLIFY>" -ApiBaseUrl "<URL_API_BASE>"

# Ejemplo con URLs reales
.\verify-public-release.ps1 `
  -AmplifyUrl "https://main.d1a2b3c4d5e6f7.amplifyapp.com" `
  -ApiBaseUrl "https://abc123xyz.execute-api.us-east-2.amazonaws.com"

# Con timeout personalizado (15 segundos)
.\verify-public-release.ps1 `
  -AmplifyUrl "https://main.d1a2b3c4d5e6f7.amplifyapp.com" `
  -ApiBaseUrl "https://abc123xyz.execute-api.us-east-2.amazonaws.com" `
  -TimeoutSeconds 15
```

### Qué Verifica

El script ejecuta tres tests principales:

#### 1. **Amplify HTTPS Response**
- ✓ La URL usa HTTPS
- ✓ La aplicación responde con 200 OK
- ✓ El contenido HTML está disponible

#### 2. **API Health Endpoint**
- ✓ `GET /health` devuelve 200
- ✓ La respuesta contiene `{"status":"ok"}`
- ✓ El handler de Lambda está operativo

#### 3. **API Scenario Endpoint con CORS**
- ✓ `GET /v1/scenario` devuelve 200
- ✓ La respuesta contiene `simulated=true`
- ✓ Incluye array de `parcels` con datos
- ✓ Header `X-Request-Id` está presente
- ✓ CORS permite el origen **exacto** de Amplify (no acepta `*`)
- ✓ `X-Request-Id` está expuesto en CORS (nombre completo exacto, no subcadenas)
- ✓ Estructura de datos cumple el contrato

### Salida del Script

El script genera:

1. **Output coloreado** con el resultado de cada test
2. **Resumen** de tests exitosos y fallidos
3. **X-Request-Id** capturado para buscar en CloudWatch
4. **Query de CloudWatch Logs Insights** lista para usar
5. **Exit code**: 0 (éxito) o 1 (fallo)

### Ejemplo de Salida Exitosa

```
╔════════════════════════════════════════════════════════════════╗
║                                                                ║
║           VERIFICACIÓN DE DESPLIEGUE PÚBLICO                   ║
║              Rastragua MVP - Reto 3                            ║
║                                                                ║
╚════════════════════════════════════════════════════════════════╝

ℹ Inicio de verificación: 2026-12-11 15:30:00
ℹ Amplify URL: https://main.d1a2b3c4d5e6f7.amplifyapp.com
ℹ API Base URL: https://abc123xyz.execute-api.us-east-2.amazonaws.com
ℹ Timeout: 10 segundos

===================================================
  TEST 1: Verificar que Amplify responde por HTTPS
===================================================

ℹ Consultando: https://main.d1a2b3c4d5e6f7.amplifyapp.com
✓ Amplify responde correctamente (200 OK)
ℹ Content-Length: 2847

===================================================
  TEST 2: Verificar endpoint /health de la API
===================================================

ℹ Consultando: https://abc123xyz.execute-api.us-east-2.amazonaws.com/health
✓ Health endpoint responde con 200
✓ Health status es 'ok'

===================================================
  TEST 3: Verificar endpoint /v1/scenario con CORS
===================================================

ℹ Consultando: https://abc123xyz.execute-api.us-east-2.amazonaws.com/v1/scenario
ℹ Enviando Origin: https://main.d1a2b3c4d5e6f7.amplifyapp.com
✓ Scenario endpoint responde con 200
✓ X-Request-Id presente: 1a2b3c4d-5e6f-7g8h-9i0j-1k2l3m4n5o6p
✓ CORS Access-Control-Allow-Origin correcto: https://main.d1a2b3c4d5e6f7.amplifyapp.com
✓ X-Request-Id está expuesto en CORS
✓ Todos los campos requeridos están presentes
✓ Campo 'simulated' es true
✓ Escenario contiene 5 parcela(s)
✓ Estructura de parcela correcta (id: p01, priority: ALTA)

===================================================
  RESUMEN DE VERIFICACIÓN
===================================================

Tests ejecutados: 3
Tests exitosos: 3
Tests fallidos: 0

Detalle de tests:
─────────────────────────────────────────────────────────────────
  [✓ PASS] Amplify HTTPS
         Status: 200 OK
  [✓ PASS] API Health
         Status: 200, Body: {status:'ok'}
  [✓ PASS] API Scenario
         simulated=true, 5 parcelas, X-Request-Id=1a2b3c4d-5e6f-7g8h-9i0j-1k2l3m4n5o6p
─────────────────────────────────────────────────────────────────

===================================================
  INFORMACIÓN PARA CLOUDWATCH
===================================================

ℹ X-Request-Id capturado: 1a2b3c4d-5e6f-7g8h-9i0j-1k2l3m4n5o6p

Para buscar este request en CloudWatch Logs Insights:

  fields @timestamp, @message, requestId, routeKey, status
  | filter requestId = "1a2b3c4d-5e6f-7g8h-9i0j-1k2l3m4n5o6p"
  | sort @timestamp desc

===================================================
  RESULTADO FINAL
===================================================

✓ VERIFICACIÓN EXITOSA

Todos los endpoints responden correctamente:
  • Amplify HTTPS: OK (200)
  • API Health: OK (200, status=ok)
  • API Scenario: OK (200, simulated=true, parcelas presentes)
  • CORS: Configurado correctamente
  • X-Request-Id: Presente y expuesto

ℹ El despliegue público está listo para demo.
```

### Búsqueda en CloudWatch

Una vez ejecutado el script, puedes buscar el request específico en CloudWatch Logs Insights:

1. Ir a **CloudWatch > Logs > Insights**
2. Seleccionar el log group de la Lambda
3. Usar la query proporcionada en la salida del script
4. Verificar los logs estructurados del request

### Integración en CI/CD

Este script está diseñado para:

- ✓ Ser ejecutado manualmente por Álvaro
- ✓ Integrarse en pipelines de GitHub Actions
- ✓ Validar antes de cada demo
- ✓ Verificar después de cada despliegue

### Notas Importantes

1. **Solo lectura**: Este script solo ejecuta operaciones GET sin credenciales
2. **Sin escrituras**: Álvaro se encarga de probar operaciones PUT/POST por separado
3. **Timeouts**: Ajustar `-TimeoutSeconds` si las URLs tienen latencia alta
4. **CORS**: El script verifica que el origen de Amplify esté autorizado
5. **Exit codes**: Usar `$LASTEXITCODE` para verificar el resultado en scripts

### Troubleshooting

#### Error: "No se pudo conectar al endpoint"
- Verificar que las URLs son correctas
- Comprobar que los servicios están desplegados
- Revisar configuración de red/firewall

#### Error: "CORS Access-Control-Allow-Origin no coincide"
- Verificar que el allowlist de CORS en CDK incluye el dominio **exacto** de Amplify
- El script **no acepta** `*` - debe ser el origen específico
- Comprobar que se envió el header `Origin` en la request
- Ejemplo correcto: `https://main.d1a2b3c4d5e6f7.amplifyapp.com`

#### Error: "X-Request-Id no está en Access-Control-Expose-Headers"
- Verificar configuración de CORS en API Gateway
- Asegurar que `X-Request-Id` está en la lista de headers expuestos (nombre completo exacto)
- El script verifica el nombre completo, no acepta subcadenas como `Not-X-Request-Id`

### Referencias

- [Contrato API v1](../../contracts/api-v1.md)
- [Documentación MVP](../../docs/mvp.md)
- [Acuerdos de Edición](../../AGENTS.md)

---

**Responsable**: Álvaro  
**Última actualización**: 2026-12-11  
**Versión**: 1.0
