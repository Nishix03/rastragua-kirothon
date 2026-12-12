# Surco · Verificación de voz para Iván

## Preguntas abiertas y lectura de reportes

El 12 de diciembre de 2026 se revisó el commit [28723db](https://github.com/Nishix03/rastragua-kirothon/commit/28723db55a7c52706c7b41ab7fdd2e4e2ddecc3c) en una copia limpia. El cambio de CDK se limitó al código de SurcoHandler y al paquete del runtime de AgentCore. La plantilla conservó los permisos y la configuración de ElevenLabs. No se modificó el stack de los reportes QR.

En la primera compilación pasaron 73 pruebas de la API de Surco, dos del runtime de AgentCore y 373 unitarias de la web. La comprobación de tipos no encontró errores. En las pruebas de navegador de asistente, voz y créditos pasaron 34 casos y se omitieron cuatro por las condiciones de la suite.

### Lo que se comprobó en la demo

CloudFormation completó la actualización de **RastraguaSurcoWeb** en Ohio con estado **UPDATE_COMPLETE**. El endpoint de AgentCore pasó de la versión 6 a la 7 y quedó en **READY**. La comparación posterior de la plantilla con el stack desplegado no mostró diferencias.

- **Guía de voz.** La pregunta «¿Cómo uso la página?» produjo un MP3 firmado de 67 204 bytes. Se escuchó la voz masculina habitual de ElevenLabs explicar la cola, la ficha, el plano y el QR. La autoría del equipo se comprobó con una pregunta independiente.
- **PC.** En la web pública se reprodujeron las respuestas sobre el equipo, la hora de Perú, los servicios de AWS, la fuente meteorológica y el pronóstico de mañana. La explicación de Open-Meteo y la consulta del pronóstico siguieron rutas distintas.
- **Reporte de prueba.** Se decodificó el QR de una sesión nueva y se completó el formulario móvil para la Parcela 03. El reporte figuró en la ficha. Surco dijo «Ana Ejemplo reportó en Parcela 03» sin leer el identificador. La siguiente consulta al modelo no incluyó el nombre en el historial.
- **Otra sesión en vista móvil.** La misma pregunta indicó que no había reportes vigentes. Se reprodujeron la hora de Perú y la guía. La zona horaria del navegador era Tokio.
- **Alcance.** Las grabaciones en español entraron por un micrófono simulado en Chromium. La transcripción, el chat y la síntesis respondieron con HTTP 200. Se comparó el texto firmado con el enviado a síntesis. Al terminar cada conversación se liberaron las pistas de audio y se verificó que no se crearon inspecciones ni se cambió la selección. Falta comprobar el hardware de un teléfono físico.

### Seguimiento de las preguntas abiertas

En la prueba inicial el modelo repitió la comparación de servicios y reconoció la falta de mediciones sin explicar qué datos reunir. La corrección [b5ade78](https://github.com/Nishix03/rastragua-kirothon/commit/b5ade786d6eea47d6209fa26cd30ee24493313e0) añade comprobaciones antes de firmar y guardar la respuesta. El backend sigue consultando al modelo. Para preguntas hipotéticas distingue confirmar una inspección de guardar una fecha en la agenda.

La segunda prueba identificó una atribución incorrecta de la voz. El commit [a0a38a7](https://github.com/Nishix03/rastragua-kirothon/commit/a0a38a7f20c2eeeb7bebc20569f0a22c59742051) corrige la comparación cuando el modelo confunde las funciones de Lambda, Bedrock y ElevenLabs. Las pruebas de regresión también cubren la firma del texto corregido.

### Resultado final en Ohio

Quedaron activos Lambda de **a0a38a7** y AgentCore **7** de **28723db**. Las dos actualizaciones posteriores solo cambiaron el código de Lambda. CloudFormation terminó en **UPDATE_COMPLETE** y la plantilla publicada coincide con la revisada. La suite final de la API pasó los 209 casos, incluidos los 78 de Surco. El MP3 de la guía volvió a escucharse con la voz configurada.

Las cuatro preguntas seguidas en la web pública obtuvieron respuestas firmadas con HTTP 200 y memoria activa. La primera distinguió la validación y el cálculo de prioridades de Lambda de la conversación con Bedrock. La segunda explicó por qué separar las reglas de la conversación. La hipótesis de la parcela 01 se probó también por voz y no generó propuestas, visitas ni cambios de parcela. Para evaluar el piloto, Surco indicó que faltan las horas de reporte y primera visita y la urgencia confirmada en campo.

## Verificación anterior del PR 24

El 12 de diciembre de 2026 se ejecutó el [procedimiento de despliegue](./paso%20a%20paso.md) en Ohio. La [demo](https://main.d1w78scu5l2kjd.amplifyapp.com/#consola) usaba entonces la función de Surco del commit [8ff97dc](https://github.com/Nishix03/rastragua-kirothon/commit/8ff97dcae3c9e6ef51e69e1ca40b2df8555d53b9), que incluye el PR 24.

### Despliegue

- Pasaron las 71 pruebas de la API de Surco, la comprobación de tipos y la prueba de herramientas del runtime de AgentCore.
- El diff de CDK cambió únicamente el paquete de código de SurcoHandler. Se conservó la configuración de voz de ElevenLabs.
- CloudFormation terminó en **UPDATE_COMPLETE** para **RastraguaSurcoWeb** y cambió el hash del código de la función.
- La prueba directa de «¿Quién te creó?» devolvió una respuesta del proyecto con firma. Se escuchó el MP3 de 93 744 bytes, recibido con HTTP 200 y tipo audio/mpeg. La voz masculina menciona a KiroLab USAT y explica los tres roles.

### Conversaciones en la demo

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
