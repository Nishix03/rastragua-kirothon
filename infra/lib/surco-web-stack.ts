import { CfnOutput, Stack, type StackProps } from 'aws-cdk-lib';
import { CorsHttpMethod, HttpApi, HttpStage } from 'aws-cdk-lib/aws-apigatewayv2';
import { Table } from 'aws-cdk-lib/aws-dynamodb';
import type { Construct } from 'constructs';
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
    new SurcoApi(this, 'Surco', {
      ...props.surco, api, stage, inspections, apiAssetPath: props.apiAssetPath, runtimeName: 'Rastragua_Surco_Web',
    });
    new CfnOutput(this, 'SurcoApiBaseUrl', { value: api.apiEndpoint });
  }
}
