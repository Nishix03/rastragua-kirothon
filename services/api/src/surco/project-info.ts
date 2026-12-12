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

// Solo datos públicos del producto. La sesión y el clima se adjuntan por separado.
export function projectReference(now: number) {
  return {
    ...topics,
    horaPeru: new Intl.DateTimeFormat('es-PE', {
      dateStyle: 'full', timeStyle: 'short', timeZone: 'America/Lima', hourCycle: 'h23',
    }).format(now),
    guia: ['la consola', 'la cola', 'el plano', 'el qr', 'la ficha', 'la agenda', 'la voz', 'el padron', 'reiniciar la demo']
      .map(topic => basicHelp('como usar ' + topic)),
    vigencia: 'Cada parcela muestra su último reporte vigente en la sesión. Los reportes y las inspecciones de la demo duran 24 horas. Programar una inspección no fija una fecha de agenda.',
  };
}

const normalized = (message: string) => message.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function asksPilotResults(q: string) {
  return /\bpiloto\b/.test(q) && /\b(rendimiento|resultados?|impacto|mejora|reduccion|eficacia)\b/.test(q)
    && /\b(real\w*|medid\w*|fue|tuv\w*|obtuv\w*|logr\w*)\b/.test(q);
}

export function isExplanation(message: string) {
  const q = normalized(message).replace(/^(hola )?surco /, '');
  return asksPilotResults(q) || /^(?:por favor )?(?:me puedes explicar|puedes explicarme|explica\w*|ayudame a entender|describ\w*|resum\w*|cuentame|analiza|razona|justifica|que pas\w*|que ocurr\w*|que cambi\w*|que har\w*|que es|que son|que diferencia\w*|que relacion|que implic\w*|que signific\w*|que opin\w*|por que|como|de que manera|en que|cual (?:es|fue)|cuales (?:son|fueron)|y si|si tuviera\w*|si solo)\b/.test(q);
}

// El modelo puede repetir una respuesta o inferir resultados que la demo no mide.
// Antes de firmar la lectura, ancla esas explicaciones en hechos verificables de la consola.
export function groundExplanation(message: string, prior: readonly { role: string; text: string }[], answer: string) {
  const q = normalized(message);
  const reply = normalized(answer);
  const previous = prior[prior.length - 1];
  const comparesServices = /\blambda\b/.test(q) && /\bbedrock\b/.test(q)
    && /\b(diferencias?|distingue|funciones|papel|roles|compara\w*)\b/.test(q);
  if (comparesServices && (!/\blambda\b/.test(reply) || !/\bbedrock\b/.test(reply)
      || !/\b(conversa\w*|modelo|lenguaje|respuest\w*|explic\w*)\b/.test(reply)
      || /\b(voz|audio|transcri\w*|habla\w*)\b/.test(reply))) {
    return 'Lambda ejecuta las reglas de la API. Valida los reportes y calcula la prioridad de las parcelas. Bedrock genera las respuestas de la conversación a partir de esos datos. ElevenLabs transcribe tu voz y lee la respuesta.';
  }
  if (previous?.role === 'assistant' && /\b(ambos|los dos|los 2)\b/.test(q)
      && /\b(por que|para que|necesit\w*|hacen falta)\b/.test(q)
      && /\blambda\b/i.test(previous.text) && /\bbedrock\b/i.test(previous.text)
      && (reply === normalized(previous.text) || !/\b(porque|sin|permite|para que|asi)\b/.test(reply))) {
    return 'Los separamos para que la prioridad dependa de reglas comprobables. Lambda valida cada reporte y aplica las mismas reglas aunque cambie la conversación. Bedrock permite preguntar en lenguaje natural y entender el resultado sin modificar esas reglas.';
  }
  if (asksPilotResults(q)) {
    return 'Todavía no medimos el rendimiento de un piloto real de Rastragua. Faltan registros de campo con la hora de cada reporte, la primera visita y la urgencia confirmada. Con esos datos podríamos comparar los tiempos de atención con y sin Rastragua.';
  }
  if (/\bsi (?:yo )?(?:programo|programara|agendo|agendara)\b/.test(q) && /\b(parcela|p0?[123]|inspeccion|visita)\b/.test(q)) {
    const effect = 'Solo al confirmar se marcaría la inspección como programada en esta sesión. La fecha y la hora del aviso se eligen en Mi agenda. Esta consulta no cambió nada.';
    if (/\b(?:parcela (?:cero )?(?:0?[123]|uno|dos|tres)|p0?[123])$/.test(q)) return effect;
    if (/\b(ya|programad[ao]|programe|se programo|te agende|confirmar|agenda|automaticamente)\b/.test(reply)) return effect;
    return effect + ' ' + answer;
  }
  return answer;
}

function needsReasoning(q: string) {
  return /\b(si|hipotesis|pasaria|ocurriria|relacion|diferencias? (hay |existen? )?entre|implicaciones|alternativas|ventajas y|en comun|en vez de|a diferencia de|ejemplos?|en detalle|con tus palabras|resum\w*|justifica|analiza|profundiza|en otras palabras|a que te refieres|lo anterior)\b/.test(q)
    || /\b(y|pero)\s+(como|por que|para que|que pasa|cuando|donde|en que)\b/.test(q)
    || /\b(para que|por que|como|cuanto|que papel|que rol)\b.*\b(lambda|dynamodb|agentcore|bedrock|amplify|cloudwatch|api gateway|elevenlabs)\b/.test(q)
    || /^(que es|para que sirve|donde se usa|explica\w*) (aws|amazon web services|bedrock|agentcore|lambda|dynamodb|kiro|la inteligencia artificial)\b/.test(q)
    || /\b(p0[123]|parcela (?:0?[123]|uno|dos|tres))\b/.test(q);
}

function basicHelp(q: string) {
  if (/\b(primera|urgente|reviso|revisar primero|primero en la cola|quien reporto|quienes reportaron|selecciona|abre|enciende|apaga|compara|muestra|p0[123])\b/.test(q)) return;
  if (!/\b(como|que es|que son|para que|donde|explica\w*|ayuda\w*|guia\w*|ensena\w*|por donde|que significa\w*|que hago|que puedo|puedo|quiero aprender|que sabes|tutorial)\b/.test(q)) return;
  if (/\b(reinicio|reiniciar|reinicia|restablecer|empezar de nuevo)\b/.test(q))
    return 'Abre Ajustes y elige Reiniciar demo. Revisa el aviso antes de confirmar. Cuando comiences la nueva sesión, comparte su nuevo QR.';
  if (/\b(csv|padron|exportar|descargar los reportes)\b/.test(q))
    return 'En la sección de reportes elige Descargar padrón preliminar. Obtendrás un archivo CSV para revisar las parcelas reportadas en una hoja de cálculo. Es una lista de trabajo pendiente de validación.';
  if (/\b(quien puede reportar|reporta un agricultor|qr|reportar|enviar un reporte|hacer un reporte|formulario)\b/.test(q))
    return 'Elige una parcela en la consola y abre su código QR. El agricultor lo escanea con el celular, escribe su nombre completo, responde qué ve en el campo y envía el reporte. Cuando se confirma, la consola actualiza la ficha y la prioridad.';
  if (/\b(cola|lista de parcelas)\b/.test(q) && !/calcul|orden|prioriz/.test(q))
    return 'La cola es la lista de parcelas, de mayor a menor urgencia. Toca la primera para ver qué señales explican su posición. En la ficha puedes revisar el reporte y decidir si hace falta una visita.';
  if (/\b(plano|mapa|capas?)\b/.test(q))
    return 'El plano muestra las parcelas. Toca una para abrir su ficha. Las capas separan las señales. La A muestra agua acumulada, la B lluvia fuerte reciente y la C drenaje limitado. Ocultar una capa solo cambia lo que ves.';
  if (/\b(voz|hablar contigo|microfono|escucharte|hablar con surco)\b/.test(q) && !/que voz|modelo|tecnologia|elevenlabs/.test(q))
    return 'Abre Surco y pulsa Conversar por voz. Permite el micrófono, habla y haz una pausa. Convierto tu voz en texto, preparo la respuesta y la leo. Si prefieres revisar la pregunta antes de enviarla, usa el micrófono del chat.';
  if (/\b(agenda|visitas?|inspecciones|inspeccion|programar)\b/.test(q))
    return 'Elige una parcela y revisa su ficha. Puedes pedirme que proponga una inspección. Revisa y confirma cada parcela por separado. Para ver las fechas de las visitas, abre Mi agenda.';
  if (/\b(ficha|detalle de una parcela)\b/.test(q))
    return 'Toca una parcela en la cola o en el plano. Su ficha reúne el cultivo, la prioridad y las señales que la explican. Si hay un reporte reciente, también aparece allí.';
  if (/\b(como funcionas|como trabajas|como respondes|como te uso|tu funcionamiento|que puedes hacer|como funciona surco|como me ayudas|como funciona el asistente|como funciona el agente|que sabes hacer|para que sirves)\b/.test(q))
    return 'Leo la información de tu consola y te explico qué parcela necesita atención y por qué. Puedes pedirme que muestre una parcela, cambie una capa o consulte la lluvia. Para programar una inspección siempre necesito tu confirmación.';
  if (/\b(pagina|web|aplicacion|app|plataforma|consola|como uso rastragua|usar rastragua|como funciona rastragua|como empiezo|por donde empiezo|que hago primero|como se usa|como funciona|ayuda|tutorial)\b$/.test(q) || /\b(esta pagina|la pagina|esta web|esta aplicacion|esta consola|la plataforma)\b/.test(q))
    return 'Empieza en la cola y toca una parcela. Lee en su ficha por qué tiene esa prioridad. En el plano puedes ubicarla y ver las señales. Si necesitas información nueva, abre el QR para que el agricultor reporte desde el celular.';
}

export function projectInfo(message: string, now: number): string | undefined {
  const q = normalized(message);
  if (needsReasoning(q) || asksPilotResults(q)) return;
  if (!/\b(programa|confirma|cancela|omite|activa|desactiva|oculta|muestrame|llovera|pronostico|prediccion|aws|arquitectura|tecnologias|creadores|creo|hora|impacto|kiro|privacidad|qr de la parcela 0[123])\b/.test(q)) {
    const help = basicHelp(q);
    if (help) return help;
  }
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
  if (/\b(quien eres|hablame de ti|cuentame de ti|por que (te crearon|fuiste creado|nacio rastragua)|presentate|que es rastragua|que haces|que puedes hacer|para que (sirve (surco|rastragua)|sirves|fuiste creado|te crearon)|que problema (resuelves?|solucionas?|abordas?|atacas?)|como funciona rastragua|que es surco|a quien ayuda|quienes son los usuarios)\b/.test(q)) answers.push(topics.purpose);
  return answers.length ? answers.slice(0, 4).join(' ') : undefined;
}
