# Handoff de API v1 · Rastragua

Usar la revisión de la rama piero/api que contenga la suite de Kiro y las correcciones de producto. Registrar el SHA cuando la revisión quede publicada. [Contrato y rutas](api-v1.md) · [Fixture canónico](scenario.example.json).

## Para Iván

- Campos propuestos para congelar: escenario (scenarioId, name, simulated, parcels), parcela (id, name, crop, observations, priority, reasons), inspección (parcelId, status, createdAt) y error (code, message, requestId).
- Genera un UUID v4 de demo y reutilízalo al recargar. Envía el PUT literal sin cuerpo. El primer intento devuelve HTTP 201 y el reintento HTTP 200 con el mismo createdAt. El GET devuelve una sola fila y una segunda sesión empieza vacía.
- El handler devuelve INVALID_SESSION o UNEXPECTED_BODY con HTTP 400, PARCEL_NOT_FOUND o NOT_FOUND con HTTP 404 e INTERNAL_ERROR con HTTP 500. Conserva X-Request-Id al investigar un fallo.

## Para Álvaro

- Desde services/api, ejecutar npm ci, npm test y npm run build. El artefacto autónomo es services/api/dist/index.cjs. Lambda usa index.handler y Node.js 24. La suite de Kiro se puede repetir con npm run test:acceptance.
- Conecta las cuatro rutas del contrato. La variable INSPECTIONS_TABLE_NAME apunta a la tabla con pk y sk de tipo String y TTL numérico en expiresAt, en segundos Unix. El rol necesita dynamodb:Query, dynamodb:GetItem y dynamodb:PutItem sobre esa tabla.
- Autoriza el origen exacto de Amplify en CORS y expón X-Request-Id. Configura PUBLIC_DATA_MODE=live y PUBLIC_API_BASE_URL con el ApiBaseUrl sin /v1 en el build del frontend.
- Al integrar, registra el SHA, la URL de la API, la URL de Amplify y un requestId correlacionado en CloudWatch. Las pruebas locales verifican el comportamiento del handler y la emisión de comandos de DynamoDB. La escritura real y la recarga desde Amplify se comprueban en el sandbox desplegado.
