import { CfnOutput, Stack, type StackProps } from 'aws-cdk-lib';
import { CorsHttpMethod, HttpApi, HttpStage } from 'aws-cdk-lib/aws-apigatewayv2';
import { Table } from 'aws-cdk-lib/aws-dynamodb';
import type { Construct } from 'constructs';
import { CfnMemory } from 'aws-cdk-lib/aws-bedrockagentcore';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { Function as LambdaFunction } from 'aws-cdk-lib/aws-lambda';
import { rainAlerts } from './rain-alerts';
import { SurcoApi, type SurcoConfig } from './surco-api';

interface SurcoWebStackProps extends StackProps {
  readonly apiAssetPath: string;
  readonly allowedOrigins: string[];
  readonly inspectionsTableName: string;
  readonly surco: SurcoConfig;
}

export class SurcoWebStack extends Stack {
  constructor(scope: Construct, id: string, props: SurcoWebStackProps) {
    super(scope, id, props);

    const api = new HttpApi(this, 'HttpApi', {
      createDefaultStage: false,
      corsPreflight: {
        allowOrigins: props.allowedOrigins,
        allowMethods: [CorsHttpMethod.POST],
        allowHeaders: ['Content-Type', 'Authorization', 'X-Surco-Client'],
        exposeHeaders: ['X-Request-Id', 'Retry-After'],
      },
    });
    const stage = new HttpStage(this, 'DefaultStage', {
      httpApi: api,
      stageName: '$default',
      autoDeploy: true,
      throttle: { rateLimit: 6, burstLimit: 10 },
    });
    const inspections = Table.fromTableName(this, 'Inspections', props.inspectionsTableName);
    const surco = new SurcoApi(this, 'Surco', {
      ...props.surco, api, stage, inspections, apiAssetPath: props.apiAssetPath, runtimeName: 'Rastragua_Surco_Web',
    });
    rainAlerts(this, api, props.apiAssetPath, props.allowedOrigins[0]);
    const memory = new CfnMemory(this, 'ConversationMemory', {
      name: 'RastraguaSurcoMemory', eventExpiryDuration: 7,
    });
    const handler = surco.node.findChild('Handler') as LambdaFunction;
    handler.addEnvironment('SURCO_GREETING_MODEL', 'amazon.nova-lite-v1:0');
    handler.addToRolePolicy(new PolicyStatement({
      actions: ['bedrock:InvokeModel'],
      resources: [this.formatArn({service:'bedrock',account:'',resource:'foundation-model/amazon.nova-lite-v1:0'})],
    }));
    handler.addEnvironment('SURCO_MEMORY_ID', memory.attrMemoryId);
    handler.addToRolePolicy(new PolicyStatement({
      actions: ['bedrock-agentcore:CreateEvent', 'bedrock-agentcore:ListEvents'],
      resources: [memory.attrMemoryArn],
    }));
    new CfnOutput(this, 'SurcoApiBaseUrl', { value: api.apiEndpoint });
  }
}
