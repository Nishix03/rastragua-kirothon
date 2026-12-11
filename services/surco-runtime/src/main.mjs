import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
import { createSurcoServer } from './server.mjs';

const modelId = process.env.SURCO_MODEL_ID?.trim();
const region = process.env.SURCO_MODEL_REGION || process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION;
const bedrock = new BedrockRuntimeClient({ region, maxAttempts: 1 });

createSurcoServer({ bedrock, modelId }).listen(8080, '0.0.0.0');
