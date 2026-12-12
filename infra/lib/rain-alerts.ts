import { Duration } from 'aws-cdk-lib';
import { Construct } from 'constructs';
import { AttributeType, BillingMode, Table } from 'aws-cdk-lib/aws-dynamodb';
import { Code, Function, Runtime } from 'aws-cdk-lib/aws-lambda';
import { Secret } from 'aws-cdk-lib/aws-secretsmanager';
import { HttpApi, HttpMethod } from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import { Rule, RuleTargetInput, Schedule } from 'aws-cdk-lib/aws-events';
import { LambdaFunction } from 'aws-cdk-lib/aws-events-targets';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';

export function rainAlerts(scope: Construct, api: HttpApi, assets: string, origin: string) {
  const table = new Table(scope, 'RainSubscriptions', {
    partitionKey: { name: 'pk', type: AttributeType.STRING },
    billingMode: BillingMode.PAY_PER_REQUEST, timeToLiveAttribute: 'expires',
  });
  const seed = new Secret(scope, 'RainPushSeed', {
    generateSecretString: { passwordLength: 64, excludePunctuation: true },
  });
  const worker = new Function(scope, 'RainAlerts', {
    runtime: Runtime.NODEJS_24_X, handler: 'rain.handler',
    code: Code.fromAsset(assets, { exclude: ['index.cjs', 'whatsapp.cjs', 'surco.cjs'] }),
    memorySize: 256, timeout: Duration.minutes(4),
    logGroup: new LogGroup(scope, 'RainLogs', { retention: RetentionDays.ONE_WEEK }),
    environment: { APP_ORIGIN: origin, ALERTS_TABLE: table.tableName, VAPID_SECRET: seed.secretArn },
  });
  table.grantReadWriteData(worker);
  seed.grantRead(worker);
  api.addRoutes({ path: '/v1/rain', methods: [HttpMethod.POST],
    integration: new HttpLambdaIntegration('RainEndpoint', worker, {timeout: Duration.seconds(12)}) });
  new Rule(scope, 'RainEveryHalfHour', {
    schedule: Schedule.rate(Duration.minutes(30)),
    targets: [new LambdaFunction(worker, {event: RuleTargetInput.fromObject({source:'surco.schedule'}),retryAttempts:1})],
  });
}
