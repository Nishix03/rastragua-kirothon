import { statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { App } from 'aws-cdk-lib';
import { RastraguaStack } from '../lib/rastragua-stack';
import type { SurcoConfig } from '../lib/surco-api';
import { SurcoWebStack } from '../lib/surco-web-stack';
import type { WhatsAppConfig } from '../lib/whatsapp-notifications';

const app = new App();
const assetContext: unknown = app.node.tryGetContext('apiAssetPath');
if (assetContext !== undefined && (typeof assetContext !== 'string' || !assetContext.trim())) {
  throw new Error('apiAssetPath debe indicar el directorio del build de la API.');
}
const apiAssetPath = assetContext === undefined
  ? resolve(__dirname, '../../services/api/dist')
  : resolve(assetContext);
const handlerPath = join(apiAssetPath, 'index.cjs');
if (!statSync(apiAssetPath, { throwIfNoEntry: false })?.isDirectory() ||
    !statSync(handlerPath, { throwIfNoEntry: false })?.isFile()) {
  throw new Error(`Falta ${handlerPath}. Ejecuta el build de la API o indica -c apiAssetPath=<directorio-dist>.`);
}

const originContext: unknown = app.node.tryGetContext('allowedOrigins');
if (originContext !== undefined && typeof originContext !== 'string') {
  throw new Error('allowedOrigins debe contener orígenes HTTPS separados por comas.');
}
const originEntries = originContext?.trim() ? originContext.split(',').map((entry) => entry.trim()) : [];
const allowedOrigins = [...new Set(originEntries.map((entry) => {
  const url = URL.parse(entry);
  if (url?.protocol !== 'https:' || url.hostname.includes('*') ||
      (entry !== url.origin && entry !== `${url.origin}/`)) {
    throw new Error('allowedOrigins solo admite orígenes HTTPS exactos, sin rutas ni comodines.');
  }
  return url.origin;
}))];

function contextFlag(name: string): boolean {
  const value: unknown = app.node.tryGetContext(name);
  if (value === undefined || value === false || value === 'false') return false;
  if (value === true || value === 'true') return true;
  throw new Error(`${name} debe ser true o false.`);
}

function contextString(name: string): string | undefined {
  const value: unknown = app.node.tryGetContext(name);
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${name} debe ser una cadena no vacía.`);
  return value.trim();
}

const { CDK_DEFAULT_REGION: targetRegion, CDK_DEFAULT_ACCOUNT: targetAccount } = process.env;

function validateLocation(region: string, account: string, name: string): void {
  if ((targetRegion && region !== targetRegion) || (targetAccount && account !== targetAccount)) {
    throw new Error(`${name} debe corresponder a la cuenta y región del stack.`);
  }
}

function secretArn(name: string): string | undefined {
  const value = contextString(name);
  if (!value) return undefined;
  const location = /^arn:aws:secretsmanager:([a-z0-9-]+):(\d{12}):secret:[A-Za-z0-9/_+=.@-]+-[A-Za-z0-9]{6}$/.exec(value);
  if (!location) throw new Error(`${name} debe ser el ARN completo de Secrets Manager.`);
  validateLocation(location[1], location[2], name);
  return value;
}

const surcoEnabled = contextFlag('surco');
const surcoDemoEnabled = contextFlag('surcoDemo');
if (surcoDemoEnabled && !surcoEnabled) throw new Error('surcoDemo requiere surco=true.');

let surco: SurcoConfig | undefined;
if (surcoEnabled) {
  const runtimeAssetPath = resolve(__dirname, '../../services/surco-runtime/dist');
  for (const file of [join(apiAssetPath, 'surco.cjs'), join(runtimeAssetPath, 'main.js')]) {
    if (!statSync(file, { throwIfNoEntry: false })?.isFile()) {
      throw new Error(`Falta ${file}. Compila la API y el runtime de Surco.`);
    }
  }

  const elevenLabsSecretArn = secretArn('elevenLabsSecretArn');
  const elevenLabsVoiceId = contextString('elevenLabsVoiceId');
  let elevenLabs: SurcoConfig['elevenLabs'];
  if (elevenLabsSecretArn || elevenLabsVoiceId) {
    if (!elevenLabsSecretArn) throw new Error('Indica elevenLabsSecretArn al configurar ElevenLabs.');
    if (!elevenLabsVoiceId || !/^[A-Za-z0-9_-]{1,100}$/.test(elevenLabsVoiceId)) {
      throw new Error('elevenLabsVoiceId debe ser el identificador de una voz.');
    }
    elevenLabs = { secretArn: elevenLabsSecretArn, voiceId: elevenLabsVoiceId };
  }

  const issuer = contextString('surcoJwtIssuer');
  const audience = contextString('surcoJwtAudience');
  if ((issuer || audience) && (!issuer || !audience || URL.parse(issuer)?.protocol !== 'https:')) {
    throw new Error('Para JWT, indica surcoJwtIssuer (HTTPS) y surcoJwtAudience.');
  }
  if (surcoDemoEnabled && (!elevenLabs || !allowedOrigins.length)) {
    throw new Error('surcoDemo requiere ElevenLabs y al menos un origen HTTPS de la web.');
  }
  surco = {
    runtimeAssetPath,
    elevenLabs,
    jwt: issuer && audience ? { issuer, audience } : undefined,
    demoOrigins: surcoDemoEnabled ? allowedOrigins : undefined,
  };
}

let whatsapp: WhatsAppConfig | undefined;
if (contextFlag('whatsapp')) {
  const handlerAsset = join(apiAssetPath, 'whatsapp.cjs');
  if (!statSync(handlerAsset, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`Falta ${handlerAsset}. Compila la API antes de activar WhatsApp.`);
  }
  const targetSecret = secretArn('whatsappTargetSecretArn');
  const provider = contextString('whatsappProvider') ?? 'aws';
  if (provider !== 'aws' && provider !== 'meta') throw new Error('whatsappProvider debe ser aws o meta.');
  const templateName = contextString('whatsappTemplateName');
  const templateLanguage = contextString('whatsappTemplateLanguage');
  const metaApiVersion = contextString('whatsappMetaApiVersion');
  if (!targetSecret || !templateName || !/^[a-z0-9_]{1,512}$/.test(templateName) ||
      !templateLanguage || !/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(templateLanguage) ||
      (metaApiVersion && !/^v[1-9]\d{0,2}\.\d{1,2}$/.test(metaApiVersion))) {
    throw new Error('Para WhatsApp, indica el ARN del secreto de destinatarios y la plantilla aprobada con su idioma.');
  }
  let sender: WhatsAppConfig['sender'];
  if (provider === 'meta') {
    const credentialsSecretArn = secretArn('whatsappMetaCredentialsSecretArn');
    if (!credentialsSecretArn || credentialsSecretArn === targetSecret) {
      throw new Error('Para Meta, indica el ARN de un secreto exclusivo para el remitente de WhatsApp.');
    }
    sender = { provider, credentialsSecretArn, apiVersion: metaApiVersion ?? 'v26.0' };
  } else {
    const phoneNumberArn = contextString('whatsappPhoneNumberArn');
    const location = phoneNumberArn && /^arn:aws:social-messaging:([a-z0-9-]+):(\d{12}):phone-number-id\/(?:phone-number-id-)?[A-Za-z0-9]+$/.exec(phoneNumberArn);
    if (!phoneNumberArn || !location) throw new Error('Para AWS, indica el ARN del número de WhatsApp registrado.');
    validateLocation(location[1], location[2], 'whatsappPhoneNumberArn');
    sender = { provider, phoneNumberArn, apiVersion: metaApiVersion };
  }
  whatsapp = { targetSecretArn: targetSecret, templateName, templateLanguage, sender };
}

const env = { account: targetAccount, region: targetRegion };
if (contextFlag('surcoStandalone')) {
  const inspectionsTableName = contextString('surcoInspectionsTableName');
  if (!surco?.demoOrigins || !inspectionsTableName) {
    throw new Error('surcoStandalone requiere surcoDemo y el nombre de la tabla existente de inspecciones.');
  }
  new SurcoWebStack(app, 'RastraguaSurcoWeb', { apiAssetPath, allowedOrigins, inspectionsTableName, surco, env });
} else {
  new RastraguaStack(app, 'Rastragua', { apiAssetPath, allowedOrigins, surco, whatsapp, env });
}
