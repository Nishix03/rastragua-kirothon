import type {
  APIGatewayProxyEventV2,
  APIGatewayProxyStructuredResultV2,
} from 'aws-lambda';

export function handler(event: APIGatewayProxyEventV2): APIGatewayProxyStructuredResultV2 {
  const startedAt = Date.now();
  const { requestId } = event.requestContext;
  const isHealth = event.routeKey === 'GET /health';
  const statusCode = isHealth ? 200 : 404;
  const body = isHealth
    ? { status: 'ok' }
    : { code: 'NOT_FOUND', message: 'Ruta desconocida', requestId };

  console.info(JSON.stringify({
    requestId,
    route: isHealth ? 'GET /health' : 'unmatched',
    statusCode,
    durationMs: Date.now() - startedAt,
  }));

  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Request-Id': requestId,
    },
    body: JSON.stringify(body),
  };
}
