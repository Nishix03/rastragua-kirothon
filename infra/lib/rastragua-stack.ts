import { join } from 'node:path';
import { CfnOutput, Duration, Stack, type StackProps } from 'aws-cdk-lib';
import { AccessLogFormat } from 'aws-cdk-lib/aws-apigateway';
import {
  HttpApi,
  HttpMethod,
  HttpStage,
  LogGroupLogDestination,
} from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { Code, Function, Runtime } from 'aws-cdk-lib/aws-lambda';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import type { Construct } from 'constructs';

export class RastraguaStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const lambdaLogs = new LogGroup(this, 'LambdaLogs', {
      retention: RetentionDays.ONE_WEEK,
    });
    const handler = new Function(this, 'ApiHandler', {
      runtime: Runtime.NODEJS_24_X,
      handler: 'index.handler',
      code: Code.fromAsset(join(__dirname, '../../services/api/dist')),
      logGroup: lambdaLogs,
      timeout: Duration.seconds(5),
    });

    const api = new HttpApi(this, 'HttpApi', { createDefaultStage: false });
    api.addRoutes({
      path: '/health',
      methods: [HttpMethod.GET],
      integration: new HttpLambdaIntegration('HealthIntegration', handler),
    });

    const gatewayLogs = new LogGroup(this, 'GatewayLogs', {
      retention: RetentionDays.ONE_WEEK,
    });
    new HttpStage(this, 'DefaultStage', {
      httpApi: api,
      stageName: '$default',
      autoDeploy: true,
      accessLogSettings: {
        destination: new LogGroupLogDestination(gatewayLogs),
        format: AccessLogFormat.custom(JSON.stringify({
          requestId: '$context.requestId',
          routeKey: '$context.routeKey',
          status: '$context.status',
        })),
      },
    });

    new CfnOutput(this, 'ApiBaseUrl', { value: api.apiEndpoint });
    new CfnOutput(this, 'LambdaLogGroup', { value: lambdaLogs.logGroupName });
    new CfnOutput(this, 'GatewayLogGroup', { value: gatewayLogs.logGroupName });
  }
}
