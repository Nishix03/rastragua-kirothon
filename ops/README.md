# Operación AWS

Álvaro mantiene los scripts de despliegue y diagnóstico en esta carpeta. El encargo de solo lectura para Kiro IDE escribe en `acceptance/`.

La base CDK se sintetiza desde la raíz con `npm --prefix infra run synth`. Cuando estén listas las rutas del MVP, registra la URL de Amplify, el SHA de lanzamiento y un identificador de solicitud que se pueda buscar en CloudWatch. Usa `ApiBaseUrl`, `LambdaLogGroup` y `GatewayLogGroup` como salidas del stack.
