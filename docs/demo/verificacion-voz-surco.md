# Surco · Verificación de voz para Iván

El 12 de diciembre de 2026 se ejecutó el [procedimiento de despliegue](./paso%20a%20paso.md) en Ohio. La [demo](https://main.d1w78scu5l2kjd.amplifyapp.com/#consola) usa la función de Surco del commit [8ff97dc](https://github.com/Nishix03/rastragua-kirothon/commit/8ff97dcae3c9e6ef51e69e1ca40b2df8555d53b9), que incluye el PR 24.

## Despliegue

- Pasaron las 71 pruebas de la API de Surco, la comprobación de tipos y la prueba de herramientas del runtime de AgentCore.
- El diff de CDK cambió únicamente el paquete de código de SurcoHandler. Se conservó la configuración de voz de ElevenLabs.
- CloudFormation terminó en **UPDATE_COMPLETE** para **RastraguaSurcoWeb** y cambió el hash del código de la función.
- La prueba directa de «¿Quién te creó?» devolvió una respuesta del proyecto con firma. Se escuchó el MP3 de 93 744 bytes, recibido con HTTP 200 y tipo audio/mpeg. La voz masculina menciona a KiroLab USAT y explica los tres roles.

## Conversaciones en la demo

Se inyectaron preguntas grabadas en español en el flujo del micrófono de Chromium en sesiones privadas. La transcripción, el chat y la síntesis se hicieron contra los servicios publicados. Los tres pasos respondieron con HTTP 200 en cada turno. Se comprobó la coincidencia del texto y la firma y se esperó el final de la reproducción antes de continuar.

| Pregunta | PC | Vista móvil de 390 × 844 |
| --- | --- | --- |
| ¿Quién te creó? | Equipo y roles de Iván, Piero y Álvaro | Mismo equipo y voz |
| ¿Qué hora es? | Fecha y hora de Lima | Fecha y hora de Lima |
| ¿Qué servicios de Amazon Web Services usan? | Amplify, API Gateway, Lambda, DynamoDB, AgentCore y Bedrock con sus funciones | Sin repetir |
| ¿Cómo hacen las predicciones de lluvia? | Explicó Open-Meteo sin pedir un pronóstico | Sin repetir |
| ¿Lloverá mañana? | Consultó el pronóstico por separado | Sin repetir |

El navegador estaba configurado en la zona horaria de Tokio para validar la hora de Perú. Al volver al chat se cerraron las pistas del micrófono. La lista de inspecciones siguió vacía y se mantuvo la parcela seleccionada.

La vista móvil fue emulada. Queda por comprobar el micrófono y el altavoz de un teléfono físico. Para repetir la prueba, abre **Conversar por voz**, permite el micrófono y pregunta «¿Qué hora es?». Comprueba que la hora corresponde a Lima, escucha el final y pulsa **Volver al chat**.

Las preguntas escritas sobre el proyecto se resuelven localmente. En esta actualización, **Escuchar** solicita la firma al pulsar el botón y solo reproduce una respuesta que coincida con el texto mostrado. Si la hora ya cambió, vuelve a preguntar para leer la hora actualizada.
