import { ArnFormat, CfnOutput, CfnParameter, Duration, Stack } from 'aws-cdk-lib';
import { CfnStage, type HttpApi, HttpMethod, type HttpStage } from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpIamAuthorizer, HttpJwtAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import {
  AgentCoreRuntime,
  AgentRuntimeArtifact,
  PlatformVersion,
  Runtime as AgentRuntime,
} from 'aws-cdk-lib/aws-bedrockagentcore';
import { AttributeType, BillingMode, Table, type ITable } from 'aws-cdk-lib/aws-dynamodb';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { Code, Function, Runtime } from 'aws-cdk-lib/aws-lambda';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import { Secret } from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';

export interface SurcoConfig {
  readonly runtimeAssetPath: string;
  readonly elevenLabs?: { readonly secretArn: string; readonly voiceId: string };
  readonly jwt?: { readonly issuer: string; readonly audience: string };
  readonly demoOrigins?: readonly string[];
}

interface SurcoApiProps extends SurcoConfig {
  readonly api: HttpApi;
  readonly stage: HttpStage;
  readonly apiAssetPath: string;
  readonly inspections: ITable;
  readonly runtimeName?: string;
}

const modelId = 'amazon.nova-lite-v1:0';
const routes = ['/v1/surco/chat', '/v1/surco/transcribe', '/v1/surco/speech'];

export class SurcoApi extends Construct {
  constructor(scope: Construct, id: string, props: SurcoApiProps) {
    super(scope, id);

    const agent = new AgentRuntime(this, 'Agent', {
      runtimeName: props.runtimeName ?? 'Rastragua_Surco',
      platformVersion: PlatformVersion.V2,
      agentRuntimeArtifact: AgentRuntimeArtifact.fromCodeAsset({
        path: props.runtimeAssetPath,
        runtime: AgentCoreRuntime.NODE_22,
        entrypoint: ['main.js'],
      }),
      environmentVariables: { SURCO_MODEL_ID: modelId, SURCO_MODEL_REGION: Stack.of(this).region },
      lifecycleConfiguration: {
        idleRuntimeSessionTimeout: Duration.minutes(2),
        maxLifetime: Duration.minutes(10),
      },
    });
    agent.addToRolePolicy(new PolicyStatement({
      actions: ['bedrock:InvokeModel'],
      resources: [Stack.of(this).formatArn({
        service: 'bedrock',
        account: '',
        resource: 'foundation-model',
        resourceName: modelId,
        arnFormat: ArnFormat.SLASH_RESOURCE_NAME,
      })],
    }));

    const secret = props.elevenLabs && Secret.fromSecretCompleteArn(this, 'ElevenLabs', props.elevenLabs.secretArn);
    const demoQuota = props.demoOrigins && new Table(this, 'DemoQuota', {
      partitionKey: { name: 'pk', type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'expiresAt',
    });
    const logs = new LogGroup(this, 'Logs', { retention: RetentionDays.ONE_WEEK });
    const handler = new Function(this, 'Handler', {
      runtime: Runtime.NODEJS_24_X,
      handler: 'surco.handler',
      code: Code.fromAsset(props.apiAssetPath, { exclude: ['index.cjs', 'whatsapp.cjs'] }),
      logGroup: logs,
      timeout: Duration.seconds(27),
      memorySize: 256,
      environment: {
        INSPECTIONS_TABLE_NAME: props.inspections.tableName,
        SURCO_RUNTIME_ARN: agent.agentRuntimeArn,
        ...(props.elevenLabs && {
          ELEVENLABS_SECRET_ARN: props.elevenLabs.secretArn,
          ELEVENLABS_VOICE_ID: props.elevenLabs.voiceId,
        }),
        ...(demoQuota && props.demoOrigins && {
          SURCO_DEMO_QUOTA_TABLE: demoQuota.tableName,
          SURCO_DEMO_ORIGINS: props.demoOrigins.join(','),
        }),
      },
    });
    agent.grantInvokeRuntime(handler);
    secret?.grantRead(handler);
    handler.addToRolePolicy(new PolicyStatement({
      actions: ['dynamodb:Query'],
      resources: [props.inspections.tableArn],
    }));
    if (demoQuota) {
      if (props.runtimeName === 'Rastragua_Surco_Web') {
        const start = new CfnParameter(Stack.of(this), 'PresentationStart', {
          type: 'String', default: '0', allowedPattern: '0|[0-9]{13}', description: 'Inicio UTC en milisegundos, 0 desactiva el evento',
        });
        const end = new CfnParameter(Stack.of(this), 'PresentationEnd', {
          type: 'String', default: '0', allowedPattern: '0|[0-9]{13}', description: 'Fin UTC exclusivo en milisegundos',
        });
        const credential = new Secret(this, 'Presenter', {
          generateSecretString: { passwordLength: 36, excludePunctuation: true },
        });
        credential.grantRead(handler);
        handler.addEnvironment('SURCO_PRESENTATION_START', start.valueAsString);
        handler.addEnvironment('SURCO_PRESENTATION_END', end.valueAsString);
        handler.addEnvironment('SURCO_PRESENTATION_SECRET_ARN', credential.secretArn);
        handler.addToRolePolicy(new PolicyStatement({ actions: ['dynamodb:BatchGetItem'], resources: [demoQuota.tableArn] }));
        new CfnOutput(Stack.of(this), 'PresenterSecretArn', { value: credential.secretArn });
      }
      handler.addToRolePolicy(new PolicyStatement({
        actions: ['dynamodb:UpdateItem'],
        resources: [demoQuota.tableArn],
        conditions: { 'ForAnyValue:StringEquals': { 'dynamodb:EnclosingOperation': ['TransactWriteItems'] } },
      }));
    }

    const authorizer = props.jwt
      ? new HttpJwtAuthorizer('SurcoJwt', props.jwt.issuer, { jwtAudience: [props.jwt.audience] })
      : new HttpIamAuthorizer();
    const integration = new HttpLambdaIntegration('SurcoIntegration', handler, {
      timeout: Duration.seconds(28),
    });
    const apiRoutes = routes.flatMap(path =>
      props.api.addRoutes({ path, methods: [HttpMethod.POST], integration, authorizer }));
    const demoRoutes = demoQuota ? routes.map(path => path.replace('/surco/', '/surco/demo/')) : [];
    if (demoQuota && props.runtimeName === 'Rastragua_Surco_Web') demoRoutes.push('/v1/surco/demo/quota');
    for (const path of demoRoutes) {
      apiRoutes.push(...props.api.addRoutes({ path, methods: [HttpMethod.POST], integration }));
    }
    const stage = props.stage.node.defaultChild as CfnStage;
    // CloudFormation treats the route map as raw JSON and expects its property casing.
    stage.addPropertyOverride('RouteSettings', Object.fromEntries([...routes, ...demoRoutes].map(path => [
      `POST ${path}`, { ThrottlingRateLimit: path.endsWith('/quota') ? 4 : 1, ThrottlingBurstLimit: path.endsWith('/quota') ? 8 : 3 },
    ])));
    props.stage.node.addDependency(...apiRoutes);

    new CfnOutput(Stack.of(this), 'SurcoRuntimeArn', { value: agent.agentRuntimeArn });
    new CfnOutput(Stack.of(this), 'SurcoLogGroup', { value: logs.logGroupName });
    if (demoQuota) new CfnOutput(Stack.of(this), 'SurcoDemoEnabled', { value: 'true' });
    if (props.elevenLabs) {
      new CfnOutput(Stack.of(this), 'SurcoElevenLabsSecretArn', { value: props.elevenLabs.secretArn });
      new CfnOutput(Stack.of(this), 'SurcoElevenLabsVoiceId', { value: props.elevenLabs.voiceId });
    }
    if (props.jwt) {
      new CfnOutput(Stack.of(this), 'SurcoJwtIssuer', { value: props.jwt.issuer });
      new CfnOutput(Stack.of(this), 'SurcoJwtAudience', { value: props.jwt.audience });
    }
  }
}
