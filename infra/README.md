# Stack de demo de Rastragua

Usa Node.js 24. Instala las dependencias de `services/api` e `infra` mediante `npm ci` en cada directorio del checkout acordado. Desde `infra/`, `npm run synth` compila la API y sintetiza el stack `Rastragua`. Para un origen de Amplify ya asignado, pásalo como `-c "allowedOrigins=$origenAmplify"`. Se admiten orígenes HTTPS exactos separados por comas. Para el primer despliegue de la API, puedes omitir el origen hasta conocer el dominio de Hosting.

Para sintetizar con un paquete de API ya compilado, ejecuta `npm exec -- cdk synth Rastragua --no-lookups` desde `infra/`. El directorio predeterminado del paquete es `services/api/dist` desde la raíz del repositorio. Puedes usar `-c "apiAssetPath=$directorioDist"` para indicar otro directorio que contenga el `index.cjs` del SHA acordado.

Para `cdk diff` y `cdk deploy`, usa el perfil y la región del entorno asignado. Ejecuta ambos desde `infra/` con el mismo artefacto y origen. El stack publica `ApiBaseUrl`, `LambdaLogGroup` y `GatewayLogGroup`. Los grupos conservan los eventos siete días. La tabla se retiene al eliminar el stack y DynamoDB elimina los registros vencidos mediante TTL.
