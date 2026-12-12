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

## Consultar los saldos sin desplegar

Desde la raíz del repositorio, ejecuta en PowerShell 7.4 o posterior

```powershell
./ops/aws/comprobar-presentacion.ps1 -Esperado Habitual
```

Durante una presentación usa `-Esperado Evento`. Si omites el parámetro, el script contrasta el modo público con el reloj del servidor. Consulta solo la ruta de cuotas, sin clave de presentador ni síntesis de voz. El saldo de red depende de la conexión utilizada. Los contadores diarios cambian a las 19:00 de Perú. Si falta saldo para transcribir, continúa con el chat escrito.

Antes de otra demostración revisa el saldo privado de ElevenLabs y la concurrencia disponible. Las cuotas de la aplicación son independientes de los créditos del proveedor.
