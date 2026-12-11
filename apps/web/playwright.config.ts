import { defineConfig, devices } from '@playwright/test';

// Sin PLAYWRIGHT_BASE_URL se compila y sirve el build local en modo fixture.
// Con PLAYWRIGHT_BASE_URL (por ejemplo, la URL de Amplify) se prueba el despliegue en modo live.
const externalBaseUrl = process.env.PLAYWRIGHT_BASE_URL;
const port = 4321;

export default defineConfig({
  testDir: './tests',
  testMatch: ['e2e/**/*.spec.ts', 'kiro/**/*.spec.ts'],
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: externalBaseUrl ?? `http://localhost:${port}`,
    trace: 'retain-on-failure',
    locale: 'es-PE',
  },
  projects: [
    { name: 'escritorio', use: { ...devices['Desktop Chrome'] } },
    { name: 'movil', use: { ...devices['Pixel 7'] } },
  ],
  webServer: externalBaseUrl
    ? undefined
    : {
        command: `npm run build && npm run preview -- --port ${port}`,
        url: `http://localhost:${port}`,
        reuseExistingServer: !process.env.CI,
        timeout: 180_000,
        env: { PUBLIC_DATA_MODE: 'fixture', PUBLIC_API_BASE_URL: '' },
      },
});
