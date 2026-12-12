// Compartido con la consola. Fuentes: README, reglas de prioridad e infra/lib/surco-api.ts.
const topics = {
  team: 'Me creó KiroLab USAT para la Kirothon 2026. Iván Gabriel Rodas Nishio diseñó la experiencia web e integró el producto, Piero André Vélez Suárez desarrolló la API y las reglas de prioridad, y Álvaro Mendoza Marín se encargó de la infraestructura y el despliegue en AWS.',
  purpose: 'Soy Surco, el asistente de Rastragua. Después de una lluvia en Lambayeque, ayudo al coordinador a decidir qué parcela visitar primero. El agricultor reporta por QR, la consola ordena las parcelas y yo explico el motivo. Cada inspección requiere tu aprobación.',
  aws: 'AWS Amplify aloja la web. API Gateway recibe las solicitudes, Lambda valida los reportes y calcula prioridades, y DynamoDB conserva los registros. Para conversar uso Amazon Bedrock AgentCore y Amazon Nova Lite en Bedrock. CloudWatch registra la operación y AWS CDK define la infraestructura.',
  ai: 'Uso Amazon Nova Lite en Amazon Bedrock a través de AgentCore para conversar y explicar las señales. ElevenLabs procesa la voz. La API calcula la prioridad con reglas y la consola valida las acciones. Si me pides tres inspecciones, debes aprobar cada una por separado.',
  kiro: 'El equipo usó Kiro IDE para especificar requisitos y criterios de aceptación, preparar pruebas de la consola y del contrato HTTP y comprobar la demo publicada con verificaciones de solo lectura.',
  rules: 'La prioridad es alta si hay agua acumulada o si coinciden lluvia fuerte y drenaje limitado. Es media si solo se reporta una de estas dos últimas señales y baja si no hay ninguna. En un empate se compara la gravedad y después el identificador de la parcela.',
  weather: 'Para el pronóstico consulto Open-Meteo y resumo la probabilidad de lluvia por hora en la zona elegida. El pronóstico no demuestra que una parcela esté inundada. La prioridad se calcula con observaciones de campo.',
  demo: 'Prueba con dos dispositivos. Abre el QR de la parcela 03 en el celular, completa el nombre y reporta agua acumulada. En la consola de esa sesión comprueba el cambio a prioridad alta. Pídeme programar la inspección y revisa la propuesta antes de confirmar.',
  limits: 'El prototipo usa tres parcelas de ejemplo. Una prioridad baja no garantiza que el terreno esté seco. Los reportes pueden estar incompletos y el pronóstico es una estimación. Falta validar en campo si el orden recomendado reduce el tiempo hasta la primera inspección.',
  privacy: 'El reporte pide nombre completo y asigna un UUID al trabajador. Las consultas de la demo se organizan por sesión. El UUID identifica el registro del trabajador, pero no acredita su identidad. Para las pruebas conviene usar nombres ficticios.',
  cost: 'No tenemos un costo por parcela validado. Para un piloto mediríamos las solicitudes a la API, el almacenamiento, los tokens del modelo y los minutos de voz. La demo limita las consultas y las reglas de prioridad funcionan sin invocar el modelo.',
  scale: 'Para ampliar el piloto habría que separar los datos por organización, asignar permisos, ampliar el catálogo de parcelas y probar la carga de reportes simultáneos. Hoy la demo trabaja por sesión con tres parcelas.',
  stack: 'La web está hecha con Astro, React y TypeScript. La API también usa TypeScript y se ejecuta en AWS Lambda. El equipo define la infraestructura con AWS CDK y publica la web con GitHub Actions en Amplify.',
  impact: 'Una alerta de lluvia describe una zona. Rastragua añade lo observado en cada parcela y lo convierte en una cola de visitas explicable. Para medir el impacto compararíamos el tiempo hasta atender los casos urgentes y cuántos se confirman en campo. Aún no tenemos métricas de un piloto real.',
};

export function projectInfo(message: string, now: number): string | undefined {
  const q = message.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim();
  if (/\b(programa|agenda|confirma|cancela|omite|selecciona|abre|oculta|activa|desactiva|enciende|apaga|compara|muestrame|p0?[123]|parcela (0?[123]|uno|dos|tres)|quien (hizo|creo|programo) (el|la|ese|esta|una?) (visita|inspeccion|reporte|registro))\b/.test(q)) return;

  const answers: string[] = [];
  if (/\b(que hora es|cual es la hora|que hora tienes|me das la hora|me dices la hora|hora y fecha|que horas son|que hora son|hora actual|hora en peru|hora peruana|dime la hora|tienes la hora|que fecha es|que fecha tenemos|en que fecha estamos|fecha actual|fecha de hoy|que dia es|a que fecha estamos|en que dia estamos|que dia estamos|fecha y hora)\b/.test(q)
      && !/\b(lluvia|llover|llovera|inspeccion|reporte|visita|parcela|registro)\b/.test(q)) {
    const date = new Intl.DateTimeFormat('es-PE', {
      timeZone: 'America/Lima', dateStyle: 'full', timeStyle: 'short', hourCycle: 'h23',
    }).format(now);
    answers.push(`En Perú es ${date} (hora de Lima).`);
  }
  if (/\b(quien(es)? (te |los )?(creo|crearon|crea|desarrollo|desarrollaron|hizo|hicieron|programo|programaron|diseno|disenaron|construyo|construyeron)|creador(es)?|fundadores|integrantes|autores|desarrolladores|tu equipo|equipo de rastragua|kirolab|tu creacion|quien te invento|quien esta detras|tu origen|fuiste (creado|desarrollado) por quien|quienes (son|conforman) el equipo|como te desarrollaron|como (naciste|fuiste creado|te crearon|se creo rastragua)|quienes estan detras)\b/.test(q)) answers.push(topics.team);
  if (/\b(aws|amazon web services|arquitectura|infraestructura|servicios de nube|servicios en la nube|donde se (aloja|despliega)|servicios de amazon|base de datos)\b/.test(q)) answers.push(topics.aws);
  if (/\b(stack|tecnologias|lenguajes de programacion|frameworks|frontend|backend|como (te |se )?desarrollaron|como fuiste (creado|desarrollado)|como te crearon)\b/.test(q)) answers.push(topics.stack);
  if (/\b(kiro)\b/.test(q)) answers.push(topics.kiro);
  if (/\b(que modelo de ia|que modelo (usas|usa|utilizas)|que llm|que ia|inteligencia artificial|bedrock|agentcore|elevenlabs|como funciona tu voz|que voz|que tan autonomo|puedes actuar sin permiso)\b/.test(q)) answers.push(topics.ai);
  if (/\b(como (se )?(calculan?|calculas|determinan?|determinas|asignan?|asignas|deciden?|decides|funciona) (el orden|las? prioridades|la prioridad|la cola)|como prioriza[ns]?|como se priorizan|como ordenas las parcelas|reglas de prioridad|criterios de prioridad)\b/.test(q)) answers.push(topics.rules);
  if (/\b(como (haces|hacen|funciona[n]?|generas|calculas|obtienes|predices)|de donde (vienen|salen|sacas|obtienes|provienen)|que fuente|que es|que datos usas para|para que (usas|sirve))\b/.test(q)
      && /pronostic|predic|clima|meteorolog|lluvia|open meteo/.test(q)) answers.push(topics.weather);
  if (/\b(como (pruebo|probar|demuestro|usar el qr|funciona el qr)|mostrar la demo|como funciona la demo)\b/.test(q)) answers.push(topics.demo);
  if (/\b(limitaciones|limites del (mvp|prototipo)|que (te )?falta para|datos (son )?reales|que riesgos tiene)\b/.test(q)) answers.push(topics.limits);
  if (/\b(privacidad|datos personales|identidad del trabajador|protegen los datos)\b/.test(q)) answers.push(topics.privacy);
  if (/\b(cuanto (cuesta|costaria)|costos? (de|del|por)|modelo de negocio)\b/.test(q)) answers.push(topics.cost);
  if (/\b(escalabilidad|como (escalaria|escalan|escalarias|escalar)|es escalable)\b/.test(q)) answers.push(topics.scale);
  if (/\b(impacto|propuesta de valor|valor agregado|que (los |te )?diferencia|que (los |te )?hace (diferente|unico)|innovacion|como miden|ventaja competitiva)\b/.test(q)) answers.push(topics.impact);
  if (/\b(quien eres|hablame de ti|cuentame de ti|por que (te crearon|fuiste creado|nacio rastragua)|presentate|que es rastragua|que haces|que puedes hacer|para que (sirve (surco|rastragua)|sirves|fuiste creado|te crearon)|que problema (resuelve|soluciona|aborda|ataca)|como funciona rastragua|que es surco|a quien ayuda|quienes son los usuarios)\b/.test(q)) answers.push(topics.purpose);
  return answers.length ? answers.slice(0, 4).join(' ') : undefined;
}
