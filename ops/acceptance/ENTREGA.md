# Entrega del Script de Verificación - Álvaro

## Resumen

He creado el script de verificación de aceptación `verify-public-release.ps1` según las especificaciones acordadas.

## Archivos Entregados

### 1. `verify-public-release.ps1`
Script de PowerShell que realiza verificación de solo lectura del despliegue público.

**Características**:
- ✅ Parametrizado con URL de Amplify y URL base de API
- ✅ Verifica que Amplify responde por HTTPS (200 OK)
- ✅ Verifica `GET /health` devuelve 200 y `status=ok`
- ✅ Verifica `GET /v1/scenario` devuelve:
  - `simulated=true`
  - Array de `parcels` con datos
  - Header `X-Request-Id` presente
- ✅ Envía origen de Amplify en header `Origin`
- ✅ Verifica CORS:
  - `Access-Control-Allow-Origin` **debe ser el origen exacto** (no acepta `*`)
  - `Access-Control-Expose-Headers` **debe incluir** `X-Request-Id` (nombre completo exacto)
- ✅ Aplica timeouts configurables
- ✅ Exit code distinto de cero ante fallos
- ✅ Captura `X-Request-Id` para búsqueda en CloudWatch
- ✅ Genera query de CloudWatch Logs Insights
- ✅ **Solo operaciones GET sin credenciales**

### 2. `README.md`
Documentación completa del script con ejemplos de uso y troubleshooting.

## Estado Actual

### ✅ Completado
- Script implementado según especificación
- Documentación completa
- Verificaciones de solo lectura
- Output detallado con colores
- Captura de X-Request-Id
- Generación de query CloudWatch

### ⏳ Pendiente (requiere URLs del despliegue)
- **Ejecución contra entorno publicado**
- URLs de Amplify y API Gateway aún no disponibles
- Álvaro debe proporcionar las URLs reales para ejecutar

## Comando Exacto para Ejecución

Una vez que Álvaro proporcione las URLs:

```powershell
# Desde el directorio ops/acceptance/
.\verify-public-release.ps1 `
  -AmplifyUrl "https://main.<APP_ID>.amplifyapp.com" `
  -ApiBaseUrl "https://<API_ID>.execute-api.us-east-2.amazonaws.com"
```

## Resultado Esperado

El script devolverá:

1. **Output detallado** de cada verificación
2. **X-Request-Id** capturado
3. **Query de CloudWatch** lista para copiar
4. **Exit code 0** si todo está OK
5. **Exit code 1** si hay fallos

## Próximos Pasos para Álvaro

1. ⏳ Completar despliegue de CDK stack
2. ⏳ Configurar Amplify Hosting
3. ⏳ Obtener URLs públicas de:
   - Amplify Hosting
   - API Gateway (HTTP API)
4. ⏳ Ejecutar este script con las URLs reales
5. ⏳ Revisar output y verificar X-Request-Id en CloudWatch
6. ⏳ Guardar evidencia de la ejecución exitosa
7. ⏳ Probar operaciones de escritura (PUT) por separado

## Integración con el Equipo

### Para Iván
- El script verifica que el frontend desplegado en Amplify está accesible
- Verifica que CORS está configurado correctamente para consumir la API
- Confirma que `X-Request-Id` está disponible para debugging

### Para Piero
- El script valida que el contrato API v1 se cumple
- Verifica estructura de datos según `contracts/api-v1.md`
- Confirma que `simulated=true` está presente
- Valida campos requeridos de parcelas

### Para Álvaro
- Responsable de ejecutar el script una vez que las URLs estén disponibles
- Responsable de verificar logs en CloudWatch usando el Request-Id
- Responsable de probar operaciones de escritura por separado
- Responsable de guardar evidencia en `ops/acceptance/`

## Verificaciones Implementadas

| Test | Verifica | Exit Code en Fallo |
|------|----------|-------------------|
| 1. Amplify HTTPS | - URL es HTTPS<br>- Responde 200 OK<br>- Content disponible | 1 |
| 2. API Health | - GET /health responde 200<br>- Body contiene `{"status":"ok"}` | 1 |
| 3. API Scenario | - GET /v1/scenario responde 200<br>- simulated=true<br>- Parcelas presentes<br>- X-Request-Id presente<br>- CORS correcto (origen exacto, no `*`)<br>- X-Request-Id expuesto (nombre completo exacto) | 1 |

## Ejemplo de Output (simulado)

```
╔════════════════════════════════════════════════════════════════╗
║           VERIFICACIÓN DE DESPLIEGUE PÚBLICO                   ║
║              Rastragua MVP - Reto 3                            ║
╚════════════════════════════════════════════════════════════════╝

✓ Amplify responde correctamente (200 OK)
✓ Health endpoint responde con 200
✓ Health status es 'ok'
✓ Scenario endpoint responde con 200
✓ X-Request-Id presente: abc123-def456-...
✓ CORS Access-Control-Allow-Origin correcto (origen exacto de Amplify)
✓ X-Request-Id está expuesto en CORS (nombre completo exacto)
✓ Campo 'simulated' es true
✓ Escenario contiene 5 parcela(s)

RESUMEN:
Tests ejecutados: 3
Tests exitosos: 3
Tests fallidos: 0

X-Request-Id: abc123-def456-...

Query para CloudWatch:
  fields @timestamp, @message, requestId
  | filter requestId = "abc123-def456-..."
  | sort @timestamp desc

✓ VERIFICACIÓN EXITOSA
El despliegue público está listo para demo.
```

## Notas Importantes

- ⚠️ Este script **NO** realiza operaciones de escritura (PUT/POST)
- ⚠️ **NO** requiere credenciales AWS
- ⚠️ Es seguro ejecutarlo contra producción (solo lectura)
- ⚠️ Álvaro probará escrituras por separado con herramientas apropiadas
- ✅ El script está listo para uso inmediato una vez que las URLs estén disponibles

## Referencias

- [Contrato API v1](../../contracts/api-v1.md) - Especificación de endpoints
- [Documentación MVP](../../docs/mvp.md) - Requisitos del MVP
- [Acuerdos de Edición](../../AGENTS.md) - Responsabilidades del equipo

---

**Entregado por**: Sistema de IA con verificación del contrato  
**Revisado por**: [Pendiente - Álvaro]  
**Fecha**: 2026-12-11  
**Estado**: ✅ Script listo - ⏳ Pendiente ejecución con URLs reales
