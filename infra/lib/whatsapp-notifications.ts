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
  readonly phoneNumberArn: string;
  readonly templateName: string;
  readonly templateLanguage: string;
  readonly metaApiVersion?: string;
}

interface WhatsAppNotificationsProps extends WhatsAppConfig {
  readonly apiAssetPath: string;
  readonly inspections: ITable;
}

export class WhatsAppNotifications extends Construct {
  constructor(scope: Construct, id: string, props: WhatsAppNotificationsProps) {
    super(scope, id);

    const target = Secret.fromSecretCompleteArn(this, 'Target', props.targetSecretArn);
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
        WHATSAPP_ORIGINATION_PHONE_NUMBER_ID: props.phoneNumberArn,
        WHATSAPP_TEMPLATE_NAME: props.templateName,
        WHATSAPP_TEMPLATE_LANGUAGE: props.templateLanguage,
        WHATSAPP_DELIVERIES_TABLE_NAME: deliveries.tableName,
        ...(props.metaApiVersion && { WHATSAPP_META_API_VERSION: props.metaApiVersion }),
      },
    });
    target.grantRead(handler);
    handler.addToRolePolicy(new PolicyStatement({
      actions: ['dynamodb:PutItem', 'dynamodb:UpdateItem', 'dynamodb:DeleteItem'],
      resources: [deliveries.tableArn],
    }));
    handler.addToRolePolicy(new PolicyStatement({
      actions: ['social-messaging:SendWhatsAppMessage'],
      resources: [props.phoneNumberArn],
    }));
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
    new CfnOutput(stack, 'WhatsAppPhoneNumberArn', { value: props.phoneNumberArn });
    new CfnOutput(stack, 'WhatsAppTemplateName', { value: props.templateName });
    new CfnOutput(stack, 'WhatsAppTemplateLanguage', { value: props.templateLanguage });
    if (props.metaApiVersion) {
      new CfnOutput(stack, 'WhatsAppMetaApiVersion', { value: props.metaApiVersion });
    }
  }
}
