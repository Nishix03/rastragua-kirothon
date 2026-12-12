# Ensayo de Surco · 12 de diciembre de 2026

**Estado final.** La demo volvió a las cuotas habituales a las 11:43 de Perú. El ensayo no dejó programado otro evento. Para una presentación futura, sigue el [procedimiento de despliegue](../../docs/demo/paso%20a%20paso.md) con el horario confirmado, incluido el ensayo.

## Despliegue en Ohio

- Se revisó y desplegó [3fe74a6](https://github.com/Nishix03/rastragua-kirothon/commit/3fe74a6dfaf21a5bab279e3a978a78d94c75642e) sobre RastraguaSurcoWeb. La referencia anterior estable de Lambda era a0a38a7.
- La terminal no admitía la confirmación interactiva de CDK. Tras comprobar los cambios y el estado del stack se publicó el ensamblado revisado. CloudFormation terminó en **UPDATE_COMPLETE** y la comparación de plantillas quedó sin diferencias. El runtime de AgentCore se mantuvo en la versión 7, **READY**.
- Se conservaron la voz configurada y el stack de reportes QR. El secreto del presentador se generó en Secrets Manager. La salida PresenterSecretArn indica dónde encontrarlo. No compartas el secreto al proyectar la consola.
- Se configuró el intervalo 11:36–11:43 de Perú. La primera comprobación pública tras desplegar terminó a las 11:39. Las pruebas de conversación continuaron con las cuotas normales después del cierre.

## Resultado para el equipo

| Comprobación | Resultado |
| --- | --- |
| Pruebas automáticas | 83 de Surco y 2 del runtime. Pasaron las dos pruebas del panel con respuestas simuladas en escritorio y móvil. |
| Reserva real | El panel mostró 800 consultas de chat por red para el público y 1000 con la reserva. En transcripción y síntesis mostró 400 y 500 respectivamente. Se verificó el saldo global y se cerró el acceso del presentador. |
| Fin del evento | El panel abierto pasó de «Evento activo» a «Cuotas habituales». Otra sesión confirmó límites por red de 120, 45 y 60, y globales de 400, 150 y 200. |
| Alertas | Se observó el aviso real de transcripción al superar el 80 % y la actualización automática a los 30 segundos. El 95 % se probó con datos simulados. |
| Voz y guía | Se escuchó el MP3 firmado de 68 144 bytes con la voz masculina de ElevenLabs. Explicó la cola, la ficha, el plano y el QR. Se comprobó la hora de Perú con el navegador en otra zona horaria. |
| Reportes | Se leyó el QR de una sesión nueva. «Ana Ejemplo» apareció en la ficha y en la respuesta de voz de la parcela 03, sin leer su identificador. Otra sesión vacía no devolvió el nombre. |
| Preguntas abiertas | Las cuatro respuestas llegaron firmadas con memoria activa. Surco explicó los roles de Lambda y Bedrock, distinguió una hipótesis de una orden e indicó qué datos faltan para medir el piloto. |
| Efectos | No se programaron inspecciones ni se cambió de parcela durante las preguntas. La consulta sobre Open-Meteo se probó por separado del pronóstico para mañana. |

Se usaron grabaciones en español y un micrófono simulado en Chromium con la API pública. Transcripción, chat y síntesis devolvieron HTTP 200. La comprobación móvil usó emulación. Falta comprobar el micrófono y el altavoz de un teléfono físico.

## Actualización posterior de Lambda

El commit [296e559](https://github.com/Nishix03/rastragua-kirothon/commit/296e5590f9a6f5dfa3b3e3a8f9f6367fe87d98b3) añadió la consulta del plan de ElevenLabs para el presentador. Se desplegó con `-Desactivar`. CloudFormation confirmó **UPDATE_COMPLETE** y ambos parámetros de horario en cero. El panel público y la ruta de cuotas volvieron a comprobarse sin reserva, sin datos de suscripción y sin credenciales. No quedó un evento programado.

Pasaron las 220 pruebas de la API, incluidas 89 de Surco, las dos del runtime y las dos del panel con respuestas simuladas. La consulta de saldo del proveedor devolvió HTTP 401 por falta de `user_read` en la comprobación inicial. Se revisó el consumo directamente en el panel de ElevenLabs. Los saldos del proveedor se mantienen fuera del repositorio. El chat escrito queda disponible como respaldo.

## Consulta automática de ElevenLabs verificada

Se resolvió el HTTP 401 al habilitar **User → Access** en la clave que ya usaba Lambda. Se conservaron las restricciones de voz y el límite de gasto. La consulta de suscripción devolvió HTTP 200 y las cifras coincidieron con las del proveedor. El cambio fue de configuración y no exigió volver a desplegar Lambda.

- **Panel del presentador.** Se verificó el SHA-256 del paquete descargado de Lambda y se ejecutó ese mismo código en local con un horario aislado. La web de Amplify consultó esa copia para la ruta de cuotas. Secrets Manager, DynamoDB y ElevenLabs respondieron en vivo. El horario en AWS permaneció desactivado.
- **Escritorio y celular emulado.** El panel mostró créditos disponibles, consumidos, límite y renovación. Se comprobó la actualización manual y dos ciclos automáticos de 30 segundos. El primero reutilizó una lectura de menos de 30 segundos y el siguiente obtuvo una nueva. Al salir desapareció el saldo y la respuesta pública omitió tanto los datos del plan como el permiso.
- **Voz publicada.** Tras el cambio se repitió «¿Cómo uso la página?» en la web con micrófono simulado. Las tres rutas públicas devolvieron HTTP 200. Se escuchó el MP3 firmado, se comprobó que coincidía con el texto y se liberó el micrófono sin crear inspecciones ni cambiar la parcela.
- **Aviso real.** El panel público mostró el aviso de transcripción del 95 % y se actualizó sin desbordamiento horizontal. Este aviso corresponde a la cuota de la red, independiente del consumo del plan de ElevenLabs.

## Consultar los saldos sin desplegar

Desde la raíz del repositorio, ejecuta en PowerShell 7.4 o posterior

```powershell
./ops/aws/comprobar-presentacion.ps1 -Esperado Habitual
```

Durante una presentación usa `-Esperado Evento`. Si omites el parámetro, el script contrasta el modo público con el reloj del servidor. Consulta solo la ruta de cuotas, sin clave de presentador ni síntesis de voz. El saldo de red depende de la conexión utilizada. Los contadores diarios cambian a las 19:00 de Perú. Si falta saldo para transcribir, continúa con el chat escrito.

Antes de otra demostración revisa el saldo privado de ElevenLabs y la concurrencia disponible. Las cuotas de la aplicación son independientes de los créditos del proveedor.

## Repetición con la sala pública compartida

El plan (5) coincide con el procedimiento anterior. Desde la publicación de 1411afa, abrir otra ventana privada de la web pública conserva la cola común. El 12 de diciembre se revisó esa versión con `-SoloRevision -Desactivar`. Pasaron 89 pruebas de Surco y dos del runtime. CDK encontró cero diferencias en RastraguaSurcoWeb. Se mantuvieron las cuotas habituales.

Para evitar sobrescribir el reporte del equipo, [sala-ensayo.cjs](./sala-ensayo.cjs) decodifica el QR publicado y cambia la sesión de las solicitudes de parcelas solo en dos navegadores de prueba controlados. Usa la API real con identificadores temporales. El formulario envía un único reporte ficticio de Ana Ejemplo para la parcela 03. El script consulta a Surco en esa sala y en otra vacía, comprueba las firmas y verifica que no se programaron inspecciones. Consume dos consultas de chat y no pide audio. No escanees el QR público con un teléfono externo para este ensayo, porque ese dispositivo escribiría en la cola compartida.

Con Node 24, las dependencias de apps/web y Chromium de Playwright instalados, ejecuta desde la raíz en PowerShell.

```powershell
$deps = Join-Path ([IO.Path]::GetTempPath()) 'rastragua-ensayo'
npm install --prefix $deps --ignore-scripts --no-save jsqr@1.4.0
$anterior = $env:NODE_PATH
try {
  $env:NODE_PATH = Join-Path $deps 'node_modules'
  node ops/acceptance/sala-ensayo.cjs
  if ($LASTEXITCODE) { throw 'Revisar prueba de sala' }
} finally { $env:NODE_PATH = $anterior }
```

La prueba pasó. Por separado, una grabación en español en la consola publicada con la sesión de prueba aislada obtuvo HTTP 200 en transcripción, chat y síntesis. El MP3 masculino dijo «Ana Ejemplo reportó en Parcela 03» sin leer el identificador. La parcela seleccionada se mantuvo, la lista de inspecciones quedó vacía y el navegador liberó el micrófono. La comprobación del teléfono físico sigue pendiente.
