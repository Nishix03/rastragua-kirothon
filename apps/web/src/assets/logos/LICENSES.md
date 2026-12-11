# Logos de Créditos · fuentes y licencias

Todos los archivos son SVG monocromos con `fill="currentColor"`, viewBox cuadrado y sin tamaño fijo ni `<title>`. Se muestran con `aria-hidden` junto al nombre en texto. Cada archivo repite su procedencia en un comentario al inicio. Las marcas pertenecen a sus titulares y se usan solo para nombrar las herramientas empleadas en la demo.

| Archivo | Marca | Fuente | Licencia o pauta | Cambios |
| --- | --- | --- | --- | --- |
| `amplify.svg` | AWS Amplify | [AWS Architecture Icons 01/30/2026](https://aws.amazon.com/architecture/icons/), `Arch_AWS-Amplify_48`, vía el paquete npm `aws-icons` 3.3.0 | Pauta de AWS para los Architecture Icons | Sin fondo de color, pictograma en `currentColor` |
| `api-gateway.svg` | Amazon API Gateway | Ídem, `Arch_Amazon-API-Gateway_48` | Ídem | Ídem |
| `lambda.svg` | AWS Lambda | Ídem, `Arch_AWS-Lambda_48` | Ídem | Ídem |
| `dynamodb.svg` | Amazon DynamoDB | Ídem, `Arch_Amazon-DynamoDB_48` | Ídem | Ídem |
| `cloudwatch.svg` | Amazon CloudWatch | Ídem, `Arch_Amazon-CloudWatch_48` | Ídem | Ídem |
| `cdk.svg` | AWS Cloud Development Kit | Ídem, `Arch_AWS-Cloud-Development-Kit_48` | Ídem | Ídem |
| `bedrock.svg` | Amazon Bedrock | Ídem, `Arch_Amazon-Bedrock_48` | Ídem | Ídem |
| `astro.svg` | Astro | [Simple Icons](https://simpleicons.org/) 16.40.0 | CC0 1.0 | Sin `role` ni título, `currentColor` |
| `react.svg` | React | Simple Icons 16.40.0 | CC0 1.0 | Ídem |
| `typescript.svg` | TypeScript | Simple Icons 16.40.0 | CC0 1.0 | Ídem |
| `vite.svg` | Vite | Simple Icons 16.40.0 | CC0 1.0 | Ídem |
| `vitest.svg` | Vitest | Simple Icons 16.40.0 | CC0 1.0 | Ídem |
| `playwright.svg` | Playwright | [microsoft/playwright.dev](https://github.com/microsoft/playwright.dev/blob/main/static/img/playwright-logo.svg) | Apache-2.0; marca de Microsoft | Monocromo: dos máscaras con rasgos calados y una franja de separación en lugar del cambio de color; viewBox recortado |
| `kiro.svg` | Kiro | [kiro.dev/icon.svg](https://kiro.dev/icon.svg), icono oficial | Marca de Amazon; uso nominativo | Sin la placa morada, silueta en `currentColor` con los ojos calados; viewBox recortado |

## Notas

- Simple Icons retiró de su catálogo actual los iconos de AWS y nunca incluyó Playwright ni Kiro. Por eso los servicios de AWS salen del juego oficial de Architecture Icons y Playwright y Kiro de sus fuentes oficiales.
- La pauta de AWS pide no alterar los iconos fuera de los usos previstos. La versión monocroma es una adaptación. Si la revisión de marca no la acepta, el diseño prevé mostrar el icono en su color original sobre una placa neutra (design.md, «Configuración, tema y créditos»).
- No se ha localizado un kit de prensa público de Kiro con pautas de uso. Conviene confirmarlo antes de usar el logo fuera de la demo.
- El ID del `<mask>` de Playwright es `logo-playwright-gap`, para no chocar con otros SVG inline de la página.
