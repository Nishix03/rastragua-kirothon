/**
 * Catálogo de logos de Créditos (Requirement 13.4).
 * Cada SVG es monocromo con `currentColor`, sin tamaño fijo ni <title>: se pinta con
 * `aria-hidden` junto al nombre en texto. Fuentes y licencias en LICENSES.md.
 */
import amplify from './amplify.svg?raw';
import apiGateway from './api-gateway.svg?raw';
import astro from './astro.svg?raw';
import bedrock from './bedrock.svg?raw';
import cdk from './cdk.svg?raw';
import cloudwatch from './cloudwatch.svg?raw';
import dynamodb from './dynamodb.svg?raw';
import kiro from './kiro.svg?raw';
import lambda from './lambda.svg?raw';
import playwright from './playwright.svg?raw';
import react from './react.svg?raw';
import typescript from './typescript.svg?raw';
import vite from './vite.svg?raw';
import vitest from './vitest.svg?raw';

export type LogoGroup = 'aws' | 'dev';

export interface LogoEntry {
  id: string;
  name: string;
  group: LogoGroup;
  /** Una línea: para qué se usó en Rastragua. */
  use: string;
  /** Marcado SVG en crudo, con el comentario de procedencia al inicio. */
  svg: string;
  source: string;
  license: string;
}

const AWS_ICONS = 'https://aws.amazon.com/architecture/icons/';
const AWS_LICENSE = 'Pauta de AWS Architecture Icons; adaptado a monocromo';
const SIMPLE_ICONS = 'https://simpleicons.org/';
const CC0 = 'CC0 1.0 (Simple Icons)';

export const logos: readonly LogoEntry[] = [
  { id: 'amplify', name: 'AWS Amplify Hosting', group: 'aws', use: 'Sirve la web estática desde apps/web/dist', svg: amplify, source: AWS_ICONS, license: AWS_LICENSE },
  { id: 'api-gateway', name: 'Amazon API Gateway', group: 'aws', use: 'Expone la API HTTP v1', svg: apiGateway, source: AWS_ICONS, license: AWS_LICENSE },
  { id: 'lambda', name: 'AWS Lambda', group: 'aws', use: 'Ejecuta las reglas y la persistencia', svg: lambda, source: AWS_ICONS, license: AWS_LICENSE },
  { id: 'dynamodb', name: 'Amazon DynamoDB', group: 'aws', use: 'Guarda la cola de inspecciones por sesión', svg: dynamodb, source: AWS_ICONS, license: AWS_LICENSE },
  { id: 'cloudwatch', name: 'Amazon CloudWatch', group: 'aws', use: 'Registros, trazas por X-Request-Id y alarmas de 5xx', svg: cloudwatch, source: AWS_ICONS, license: AWS_LICENSE },
  { id: 'cdk', name: 'AWS CDK', group: 'aws', use: 'Define la infraestructura como código', svg: cdk, source: AWS_ICONS, license: AWS_LICENSE },
  { id: 'bedrock', name: 'Amazon Bedrock', group: 'aws', use: 'Da a Surco sus respuestas en lenguaje natural', svg: bedrock, source: AWS_ICONS, license: AWS_LICENSE },
  { id: 'astro', name: 'Astro', group: 'dev', use: 'Genera la portada estática', svg: astro, source: SIMPLE_ICONS, license: CC0 },
  { id: 'react', name: 'React', group: 'dev', use: 'La consola y Surco', svg: react, source: SIMPLE_ICONS, license: CC0 },
  { id: 'typescript', name: 'TypeScript', group: 'dev', use: 'Tipos de la web y de la API', svg: typescript, source: SIMPLE_ICONS, license: CC0 },
  { id: 'vite', name: 'Vite', group: 'dev', use: 'Compila y sirve en desarrollo', svg: vite, source: SIMPLE_ICONS, license: CC0 },
  { id: 'vitest', name: 'Vitest', group: 'dev', use: 'Pruebas de componentes', svg: vitest, source: SIMPLE_ICONS, license: CC0 },
  { id: 'playwright', name: 'Playwright', group: 'dev', use: 'Pruebas de extremo a extremo', svg: playwright, source: 'https://github.com/microsoft/playwright.dev', license: 'Apache-2.0; adaptado a monocromo' },
  { id: 'kiro', name: 'Kiro', group: 'dev', use: 'Specs, tareas y revisión del proyecto', svg: kiro, source: 'https://kiro.dev/icon.svg', license: 'Marca de Amazon; icono oficial adaptado a monocromo' },
];

export const awsLogos = logos.filter((logo) => logo.group === 'aws');
export const devLogos = logos.filter((logo) => logo.group === 'dev');
