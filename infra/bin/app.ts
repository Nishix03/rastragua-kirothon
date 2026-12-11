import { statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { App } from 'aws-cdk-lib';
import { RastraguaStack } from '../lib/rastragua-stack';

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

new RastraguaStack(app, 'Rastragua', {
  apiAssetPath,
  allowedOrigins,
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: process.env.CDK_DEFAULT_REGION },
});
