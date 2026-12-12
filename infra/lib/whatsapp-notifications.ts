import { CfnOutput, Duration, Stack } from 'aws-cdk-lib';
import { AttributeType, BillingMode, Table, type ITable } from 'aws-cdk-lib/aws-dynamodb';
import { PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { Code, FilterCriteria, Function, Runtime, StartingPosition } from 'aws-cdk-lib/aws-lambda';
import { DynamoEventSource } from 'aws-cdk-lib/aws-lambda-event-sources';
import { LogGroup, RetentionDays } from 'aws-cdk-lib/aws-logs';
import { Secret } from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';

export interface WhatsAppConfig {
  readonly targetSecretArn: string;
  readonly templateName: string;
  readonly templateLanguage: string;
  readonly sender:
    | { readonly provider: 'aws'; readonly phoneNumberArn: string; readonly apiVersion?: string }
    | { readonly provider: 'meta'; readonly credentialsSecretArn: string; readonly apiVersion: string };
}

interface WhatsAppNotificationsProps extends WhatsAppConfig {
  readonly apiAssetPath: string;
  readonly inspections: ITable;
}

export class WhatsAppNotifications extends Construct {
  constructor(scope: Construct, id: string, props: WhatsAppNotificationsProps) {
    super(scope, id);

    const target = Secret.fromSecretCompleteArn(this, 'Target', props.targetSecretArn);
    const { sender } = props;
    const metaCredentials = sender.provider === 'meta'
      ? Secret.fromSecretCompleteArn(this, 'MetaCredentials', sender.credentialsSecretArn)
      : undefined;
    const deliveries = new Table(this, 'Deliveries', {
      partitionKey: { name: 'pk', type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'expiresAt',
    });
    const handler = new Function(this, 'InspectionNotifier', {
      runtime: Runtime.NODEJS_24_X,
      handler: 'whatsapp.handler',
      code: Code.fromAsset(props.apiAssetPath, { exclude: ['index.cjs', 'surco.cjs'] }),
      logGroup: new LogGroup(this, 'Logs', { retention: RetentionDays.ONE_WEEK }),
      timeout: Duration.seconds(90),
      environment: {
        WHATSAPP_TARGET_SECRET_ARN: target.secretArn,
        WHATSAPP_PROVIDER: sender.provider,
        ...(sender.provider === 'aws' && { WHATSAPP_ORIGINATION_PHONE_NUMBER_ID: sender.phoneNumberArn }),
        ...(metaCredentials && { WHATSAPP_META_CREDENTIALS_SECRET_ARN: metaCredentials.secretArn }),
        WHATSAPP_TEMPLATE_NAME: props.templateName,
        WHATSAPP_TEMPLATE_LANGUAGE: props.templateLanguage,
        WHATSAPP_DELIVERIES_TABLE_NAME: deliveries.tableName,
        ...(sender.apiVersion && { WHATSAPP_META_API_VERSION: sender.apiVersion }),
      },
    });
    target.grantRead(handler);
    handler.addToRolePolicy(new PolicyStatement({
      actions: ['dynamodb:PutItem', 'dynamodb:UpdateItem', 'dynamodb:DeleteItem'],
      resources: [deliveries.tableArn],
    }));
    if (sender.provider === 'aws') {
      handler.addToRolePolicy(new PolicyStatement({
        actions: ['social-messaging:SendWhatsAppMessage'],
        resources: [sender.phoneNumberArn],
      }));
    }
    metaCredentials?.grantRead(handler);
    handler.addEventSource(new DynamoEventSource(props.inspections, {
      startingPosition: StartingPosition.LATEST,
      batchSize: 1,
      retryAttempts: 2,
      maxRecordAge: Duration.minutes(15),
      reportBatchItemFailures: true,
      filters: [
        FilterCriteria.filter({ dynamodb: { NewImage: { status: { S: ['PROGRAMADA'] } } } }),
        FilterCriteria.filter({ dynamodb: { NewImage: { sk: { S: [{ prefix: 'REPORT#' }] } } } }),
      ],
    }));

    const stack = Stack.of(this);
    new CfnOutput(stack, 'WhatsAppTargetSecretArn', { value: target.secretArn });
    new CfnOutput(stack, 'WhatsAppProvider', { value: sender.provider });
    if (sender.provider === 'aws') {
      new CfnOutput(stack, 'WhatsAppPhoneNumberArn', { value: sender.phoneNumberArn });
    } else {
      new CfnOutput(stack, 'WhatsAppMetaCredentialsSecretArn', { value: sender.credentialsSecretArn });
    }
    new CfnOutput(stack, 'WhatsAppTemplateName', { value: props.templateName });
    new CfnOutput(stack, 'WhatsAppTemplateLanguage', { value: props.templateLanguage });
    if (sender.apiVersion) {
      new CfnOutput(stack, 'WhatsAppMetaApiVersion', { value: sender.apiVersion });
    }
  }
}
