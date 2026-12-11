import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import { AccessLogFormat } from 'aws-cdk-lib/aws-apigateway';
import {
  CorsHttpMethod,
  HttpApi,
  HttpMethod,
  HttpStage,
  LogGroupLogDestination,
} from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { AttributeType, BillingMode, Table } from 'aws-cdk-lib/aws-dynamodb';
import { PolicyStatement, Role, ServicePrincipal } from 'aws-cdk-lib/aws-iam';
import { Code, Function, Runtime } from 'aws-cdk-lib/aws-lambda';
import { LogGroup, QueryDefinition, QueryString, RetentionDays } from 'aws-cdk-lib/aws-logs';
import { Alarm, ComparisonOperator, TreatMissingData } from 'aws-cdk-lib/aws-cloudwatch';
import type { Construct } from 'constructs';

interface RastraguaStackProps extends StackProps {
  apiAssetPath: string;
  allowedOrigins: string[];
}

export class RastraguaStack extends Stack {
  constructor(scope: Construct, id: string, props: RastraguaStackProps) {
    super(scope, id, props);

    const inspections = new Table(this, 'Inspections', {
      partitionKey: { name: 'pk', type: AttributeType.STRING },
      sortKey: { name: 'sk', type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'expiresAt',
      removalPolicy: RemovalPolicy.RETAIN,
    });
    const lambdaLogs = new LogGroup(this, 'LambdaLogs', {
      retention: RetentionDays.ONE_WEEK,
    });
    const handlerRole = new Role(this, 'ApiHandlerRole', {
      assumedBy: new ServicePrincipal('lambda.amazonaws.com'),
    });
    handlerRole.addToPolicy(new PolicyStatement({
      actions: ['dynamodb:GetItem', 'dynamodb:PutItem', 'dynamodb:Query'],
      resources: [inspections.tableArn],
    }));
    lambdaLogs.grantWrite(handlerRole);

    const handler = new Function(this, 'ApiHandler', {
      runtime: Runtime.NODEJS_24_X,
      handler: 'index.handler',
      code: Code.fromAsset(props.apiAssetPath),
      logGroup: lambdaLogs,
      timeout: Duration.seconds(5),
      role: handlerRole,
      environment: { INSPECTIONS_TABLE_NAME: inspections.tableName },
    });

    const api = new HttpApi(this, 'HttpApi', {
      createDefaultStage: false,
      corsPreflight: props.allowedOrigins.length > 0 ? {
        allowOrigins: props.allowedOrigins,
        allowMethods: [CorsHttpMethod.GET, CorsHttpMethod.PUT],
        allowHeaders: ['Content-Type'],
        exposeHeaders: ['X-Request-Id'],
      } : undefined,
    });
    const integration = new HttpLambdaIntegration('HealthIntegration', handler);
    api.addRoutes({
      path: '/health',
      methods: [HttpMethod.GET],
      integration,
    });
    api.addRoutes({ path: '/v1/scenario', methods: [HttpMethod.GET], integration });
    api.addRoutes({
      path: '/v1/sessions/{sessionId}/inspections',
      methods: [HttpMethod.GET],
      integration,
    });
    api.addRoutes({
      path: '/v1/sessions/{sessionId}/inspections/{parcelId}',
      methods: [HttpMethod.PUT],
      integration,
    });
    // Reportes de campo del agricultor y escenario de la sesión con esos reportes aplicados.
    api.addRoutes({ path: '/v1/sessions/{sessionId}/scenario', methods: [HttpMethod.GET], integration });
    api.addRoutes({
      path: '/v1/sessions/{sessionId}/reports/{parcelId}',
      methods: [HttpMethod.PUT],
      integration,
    });

    const gatewayLogs = new LogGroup(this, 'GatewayLogs', {
      retention: RetentionDays.ONE_WEEK,
    });
    new HttpStage(this, 'DefaultStage', {
      httpApi: api,
      stageName: '$default',
      autoDeploy: true,
      throttle: { rateLimit: 10, burstLimit: 20 },
      accessLogSettings: {
        destination: new LogGroupLogDestination(gatewayLogs),
        format: AccessLogFormat.custom(JSON.stringify({
          requestId: '$context.requestId',
          routeKey: '$context.routeKey',
          status: '$context.status',
        })),
      },
    });

    // Traza por X-Request-Id en API Gateway (JSON) y Lambda (texto con JSON).
    // Añade `| filter traceId = "<id>"` en la consola para una solicitud concreta.
    const traceQuery = new QueryDefinition(this, 'RequestTraceQuery', {
      queryDefinitionName: 'Rastragua/trazas-por-requestId',
      queryString: new QueryString({
        parseStatements: [`@message '"requestId":"*"' as traceId`],
        filterStatements: ['ispresent(traceId)'],
        sort: '@timestamp desc',
        limit: 200,
        display: '@timestamp, @log, traceId, @message',
      }),
      logGroups: [gatewayLogs, lambdaLogs],
    });

    // Alarmas tras validar los registros. Sin SNS: requiere una suscripción confirmada por una persona.
    new Alarm(this, 'Api5xxAlarm', {
      alarmName: 'Rastragua-API-5xx',
      alarmDescription: 'La HTTP API devolvió al menos un 5xx en 5 minutos.',
      metric: api.metricServerError({ period: Duration.minutes(5), statistic: 'Sum' }),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: TreatMissingData.NOT_BREACHING,
    });
    new Alarm(this, 'HandlerErrorsAlarm', {
      alarmName: 'Rastragua-Lambda-errores',
      alarmDescription: 'La Lambda de la API falló al menos una vez en 5 minutos.',
      metric: handler.metricErrors({ period: Duration.minutes(5), statistic: 'Sum' }),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: TreatMissingData.NOT_BREACHING,
    });

    new CfnOutput(this, 'ApiBaseUrl', { value: api.apiEndpoint });
    new CfnOutput(this, 'TraceQueryId', { value: traceQuery.queryDefinitionId });
    new CfnOutput(this, 'LambdaLogGroup', { value: lambdaLogs.logGroupName });
    new CfnOutput(this, 'GatewayLogGroup', { value: gatewayLogs.logGroupName });
  }
}
