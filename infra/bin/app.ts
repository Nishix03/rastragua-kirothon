import { App } from 'aws-cdk-lib';
import { RastraguaStack } from '../lib/rastragua-stack';

const app = new App();
new RastraguaStack(app, 'Rastragua');
