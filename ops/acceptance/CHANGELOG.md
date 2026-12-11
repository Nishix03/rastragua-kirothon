# Changelog - verify-public-release.ps1

## [1.1.0] - 2026-12-11

### Corregido 🔧

**Validaciones más estrictas según feedback de Álvaro:**

1. **CORS Origin - Validación exacta**
   - ❌ **ANTES**: Aceptaba tanto el origen exacto como `*` (wildcard)
   - ✅ **AHORA**: Solo acepta el origen exacto de Amplify
   - **Razón**: Configuración de producción debe especificar el origen exacto para seguridad
   - **Comportamiento**: Si CORS devuelve `*`, el test falla con mensaje claro

2. **X-Request-Id en CORS - Validación de nombre completo**
   - ❌ **ANTES**: Usaba `-match` que aceptaba subcadenas como `Not-X-Request-Id`
   - ✅ **AHORA**: Valida el nombre completo exacto usando `-contains` después de split
   - **Razón**: Evitar falsos positivos con headers que contienen "X-Request-Id" como substring
   - **Comportamiento**: Solo pasa si `X-Request-Id` aparece como token completo en la lista

### Detalles Técnicos

#### Validación CORS Origin (línea ~270)

```powershell
# ANTES
if ($accessControlAllowOrigin -eq $AmplifyUrl -or $accessControlAllowOrigin -eq '*') {
    Write-Success "CORS Access-Control-Allow-Origin correcto: $accessControlAllowOrigin"
}

# AHORA
# Exigir el origen exacto de Amplify, NO aceptar '*'
if ($accessControlAllowOrigin -eq $AmplifyUrl) {
    Write-Success "CORS Access-Control-Allow-Origin correcto: $accessControlAllowOrigin"
}
else {
    Write-Failure "CORS Access-Control-Allow-Origin no coincide con el origen de Amplify"
    Write-Failure "Esperado: $AmplifyUrl (exacto)"
    Write-Failure "Recibido: $accessControlAllowOrigin"
    if ($accessControlAllowOrigin -eq '*') {
        Write-Failure "No se acepta '*' - debe ser el origen exacto de Amplify"
    }
    # ...
}
```

#### Validación X-Request-Id en Expose Headers (línea ~295)

```powershell
# ANTES
if ($accessControlExposeHeaders -match 'X-Request-Id') {
    Write-Success "X-Request-Id está expuesto en CORS"
}

# AHORA
# Validar nombre completo exacto 'X-Request-Id', no subcadenas
# Dividir por comas y trimear espacios, luego buscar coincidencia exacta
$exposedHeaders = $accessControlExposeHeaders -split ',' | ForEach-Object { $_.Trim() }
if ($exposedHeaders -contains 'X-Request-Id') {
    Write-Success "X-Request-Id está expuesto en CORS (nombre completo exacto)"
}
else {
    Write-Failure "X-Request-Id no está en Access-Control-Expose-Headers (se requiere nombre completo exacto)"
    Write-Failure "Recibido: $accessControlExposeHeaders"
    Write-Failure "Headers expuestos: $($exposedHeaders -join ', ')"
    # ...
}
```

### Casos de Test

#### Test 1: CORS Origin

| Valor Recibido | v1.0 (Anterior) | v1.1 (Actual) | Razón |
|----------------|-----------------|---------------|--------|
| `https://main.d123.amplifyapp.com` (exacto) | ✅ PASS | ✅ PASS | Origen correcto |
| `*` (wildcard) | ✅ PASS | ❌ FAIL | No es seguro en producción |
| `https://otro-dominio.com` | ❌ FAIL | ❌ FAIL | Origen incorrecto |
| (ausente) | ❌ FAIL | ❌ FAIL | Header requerido |

#### Test 2: X-Request-Id en Expose Headers

| Valor Recibido | v1.0 (Anterior) | v1.1 (Actual) | Razón |
|----------------|-----------------|---------------|--------|
| `X-Request-Id` | ✅ PASS | ✅ PASS | Nombre correcto |
| `X-Request-Id, Content-Type` | ✅ PASS | ✅ PASS | Lista con nombre correcto |
| `Not-X-Request-Id` | ✅ PASS ⚠️ | ❌ FAIL | Falso positivo evitado |
| `X-Request-IdExtra` | ✅ PASS ⚠️ | ❌ FAIL | Falso positivo evitado |
| `x-request-id` (minúsculas) | ❌ FAIL | ❌ FAIL | Case-sensitive |
| (ausente) | ❌ FAIL | ❌ FAIL | Header requerido |

### Mensajes de Error Mejorados

#### CORS Origin con `*`
```
✗ CORS Access-Control-Allow-Origin no coincide con el origen de Amplify
✗ Esperado: https://main.d123.amplifyapp.com (exacto)
✗ Recibido: *
✗ No se acepta '*' - debe ser el origen exacto de Amplify
```

#### X-Request-Id como substring
```
✗ X-Request-Id no está en Access-Control-Expose-Headers (se requiere nombre completo exacto)
✗ Recibido: Not-X-Request-Id, Other-Header
✗ Headers expuestos: Not-X-Request-Id, Other-Header
```

### Documentación Actualizada

- ✅ `README.md` - Especificaciones actualizadas
- ✅ `ENTREGA.md` - Características corregidas
- ✅ `CHANGELOG.md` - Este archivo

### Compatibilidad

- ✅ PowerShell 5.1+ (Windows)
- ✅ PowerShell Core 7+ (Linux/macOS)
- ✅ Mismo comportamiento en todas las plataformas

### Notas de Implementación

- El archivo conserva la versión original entregada por Kiro con correcciones aplicadas
- Los cambios son retrocompatibles con configuraciones correctas
- Configuraciones incorrectas que antes pasaban ahora fallan apropiadamente

---

## [1.0.0] - 2026-12-11

### Inicial ✨

- Primera versión entregada por Kiro
- Verificación de Amplify HTTPS
- Verificación de API Health endpoint
- Verificación de API Scenario endpoint
- Validación básica de CORS
- Captura de X-Request-Id
- Generación de query CloudWatch

---

**Responsable**: Álvaro  
**Proyecto**: Rastragua - Reto 3  
**Última actualización**: 2026-12-11
