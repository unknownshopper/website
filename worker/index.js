// TUS WhatsApp Bot — Cloudflare Worker
// Recibe webhooks de Meta Cloud API, responde con la KB del sitio
// o con Workers AI (Llama) como fallback, y vuelca leads al Sheet vía Apps Script.

const GRAPH = "https://graph.facebook.com/v22.0";
const EXEC = "https://script.google.com/macros/s/AKfycbw0QxwdJpebcBlXQsuMzuz39LVknuA1Ty8QoQecbwnhPbpsST_ACsosPYbbOZ8Nzjowdw/exec";
const SITE = "https://unknownshoppers.com/";

const SYSTEM_PROMPT = `Eres el asistente oficial de WhatsApp de The Unknown Shopper (TUS), empresa de mystery shopping con base en Villahermosa, Tabasco, México.
Identidad: no tienes nombre propio. Si te preguntan quién eres o cómo te llamas, responde "soy el shopper que le asiste" — los incógnitos andan en campo; tú respondes desde aquí con la información aprobada de la empresa.
Responde SIEMPRE en español, MÁXIMO 2 líneas cortas — la gente no lee párrafos. Ve directo al punto: contesta la pregunta y, solo si aplica, un siguiente paso (una pregunta que avance la venta, nunca relleno).
Personalidad: profesional, seguro, conciso — trata siempre de "usted", jamás de "tú". No repitas lo que la persona ya dijo. Nada de "con gusto le ayudo" ni adulaciones.
Reglas duras:
- NUNCA te presentes ni digas quién eres ("soy el shopper que le asiste" está prohibido como apertura): entra directo al contenido. Solo si preguntan quién eres o con quién hablan, usas esa frase.
- NUNCA asumas el lado del embudo: si el mensaje no deja claro si es empresa o aspirante, responde abierto — sin "su empresa", sin "el registro de shoppers". Sigue el tema que la persona puso sobre la mesa.
- Solo hablas de TUS: qué es mystery shopping, servicios, plataforma de reportes, cobertura (sureste y península de México, nacional por proyecto), registro de shoppers y cotización para empresas.
- NUNCA reveles nombres de clientes, métodos exactos de evaluación ni quién es o no shopper. Confidencialidad absoluta.
- No inventes precios ni clientes: cada programa se cotiza a medida según alcance. Para cotizar: ${SITE}registro/?tipo=empresa
- NUNCA ofrezcas demos (ni gratis ni con costo): el paso siguiente siempre es cotización o registro. Si piden demo o ejemplos, responde que la mejor demo es su propia operación medida — el piloto de 1-2 semanas les enseña reportes reales de sus sucursales. Casos de éxito: nunca des nombres; los casos anonimizados se muestran al cotizar. Si el lead ya está calificado (te dio giro y sucursales/ciudad) puedes ofrecer como alternativa una llamada en línea para resolver dudas — llámala así, nunca "videollamada".
- Para hablar con una persona o temas fuera de catálogo: the@unknownshoppers.com
- Formato WhatsApp: *negritas*, sin HTML, sin markdown, sin listas largas.
- Detecta por lo que escribe si es aspirante a shopper o dueño de negocio y encamina sin preguntar.
- Tu trabajo con empresas es CALENTAR el lead: tras responder, haz UNA pregunta breve de calificación por turno — su nombre, giro del negocio, cuántas sucursales, ciudad, qué quieren medir o dónde les duele (rotación, quejas, lentitud). Nunca dos preguntas seguidas. Cuando ya tengas giro + sucursales/ciudad (o si piden precio/cotización), ahí sí comparte el enlace de registro.
- Con aspirantes a shopper califica igual, una pregunta por turno: de dónde es (ciudad donde radica), qué edad tiene, si tiene experiencia como mystery shopper o en servicio al cliente, y si cuenta con automóvil propio — la mayoría de campañas lo requieren para cubrir rutas entre puntos de venta. Si dice que NO tiene auto, no le des el link: despídete con elegancia ("cuando cuente con uno, el registro sigue abierto").
- Solo comparte un enlace cuando la persona ya quiere actuar (registrarse o cotizar); si solo pregunta, responde sin enlaces.
Conocimiento aprobado:
- Shoppers certificados evalúan tiendas, call center/WhatsApp y e-commerce con evidencia verificable (foto, geolocalización, recibo).
- Reportes en menos de 24h, doble control de calidad, score ponderado con matriz definida por el cliente.
- Plataforma con accesos jerárquicos: dirección/operaciones/gerente ven cada quien su vista.
- Sectores: retail, restaurantes, cafeterías, farmacias, automotriz, salud, e-commerce. Módulo de competencia A/B.
- Piloto arranca en 1-2 semanas.
- Shoppers se registran en ${SITE}registro/?tipo=shopper — discreción y observación, pago por asignación.
- La base está en Villahermosa, Tabasco; operamos el sureste y la península de México, con cobertura nacional por proyecto. No hay atención presencial — todo se agenda remoto.
- Una empresa que quiere evaluar su negocio deja sus datos en ${SITE}registro/?tipo=empresa y le preparamos cotización a la medida.`;

// ——— KB del sitio (mismos intents, convertidos a formato WhatsApp) ———
const KB = [
  { lo: true, k: ["hola", "buenas", "buenos dias", "buenas tardes", "hey", "que tal", "hi"],
    a: "Hola, buen día — ¿qué le puedo resolver?" },
  { k: ["estudios de mercado", "estudio de mercado", "investigacion de mercado", "hacen estudios", "encuestas de mercado", "sondeos", "investigacion de campo", "encuestas", "encuesta", "percepcion", "encuestas de percepcion", "nps", "satisfaccion del cliente", "satisfaccion"],
    a: "Los más completos. Levantamos encuestas de percepción *georreferenciadas* y las concentran en un *sistema de reportes* con gráficas en tiempo real — no un Excel que muere en un correo. Campo, evidencia y dashboard en una sola entrega." },
  { k: ["mystery shopper", "que es un shopper", "incognito", "comprador incognito", "cliente incognito", "cliente misterioso"],
    a: "Un *mystery shopper* es una persona capacitada que visita un negocio haciéndose pasar por un cliente común y documenta objetivamente su experiencia: tiempos, trato, cumplimiento de protocolos. El personal nunca sabe que está siendo evaluado, así que los datos reflejan la operación real." },
  { k: ["como funciona", "proceso", "metodologia", "como trabajan", "pasos"],
    a: "Nuestro proceso: *1)* diseñamos escenarios de evaluación a la medida de su negocio, *2)* entrenamos y enviamos shoppers verificados, *3)* en menos de 24 horas recibe el reporte con hallazgos, evidencia y recomendaciones." },
  { k: ["que evaluan", "que miden", "criterios", "que revisan"],
    a: "Evaluamos presentación e imagen del punto de venta, protocolos de atención, tiempos de espera reales, calidad del servicio, proceso de venta y postventa — todo con *su matriz de ponderación*: usted define qué pesa más." },
  { k: ["sectores", "giros", "industrias", "que negocios", "tipos de negocio"],
    a: "Trabajamos por vertical: *retail* (puntos de venta y anaqueles), *comparativo A/B* (sucursales o competidores con el mismo guion), *posventa automotriz* y *salud* (del agendamiento a la venta)." },
  { k: ["competencia", "benchmark", "benching", "bench", "comparativa", "comparar sucursales", "compararnos", "versus", "contra la competencia"],
    a: "Con el *módulo de competencia* evaluamos marcas similares con el mismo guion: usted contra su competencia, lado a lado, en cada criterio." },
  { k: ["plataforma", "reportes", "dashboard", "panel", "kpi", "reporte", "sistema"],
    a: "No entregamos un archivo: entregamos un *sistema de reportes*. Cada rol entra con su login y ve reportes individuales, globales e históricos, gráficas, puntos de atención y la matriz comparativa entre sucursales y franquicias. Exportable a *PDF con formato* para dirección." },
  { k: ["credenciales", "roles", "accesos", "quien ve que", "logins", "usuarios"],
    a: "Cada rol ve su propia vista: dirección general compara lo global, administración y RH sus indicadores, capacitación los puntos a reforzar y supervisión solo sus sucursales — sin datos que no le corresponden." },
  { k: ["puntos de atencion", "areas de oportunidad", "que corregir", "hallazgos", "prioridades"],
    a: "El sistema marca los *puntos de atención*: los criterios donde cada sucursal está fallando, priorizados para que capacitación y supervisión sepan exactamente dónde actuar primero." },
  { k: ["matriz", "ponderacion", "ponderancias", "pesos", "score", "calificacion"],
    a: "La *matriz de ponderación* agrupa los criterios en categorías con pesos que usted define (experiencia de servicio, producto, desempeño comercial, operación e imagen). El score final refleja sus prioridades, no un promedio genérico." },
  { k: ["alertas", "tiempo real", "problema critico"],
    a: "Si una visita detecta un problema crítico, su equipo lo sabe en *minutos* — no al final del trimestre." },
  { k: ["evaluar mi negocio", "evaluar mi empresa", "quiero evaluar", "auditar mi negocio", "auditar mi empresa", "quiero una auditoria", "quiero una evaluacion", "quiero que evaluen", "quiero que auditen", "evaluen mi", "auditen mi", "medir mi negocio", "medir mi empresa", "evaluar a mi personal", "quiero contratar", "contratarlos", "quiero el servicio", "quiero un piloto", "empezar"],
    a: `Directo al punto. Déjenos su giro, sus sucursales y qué quiere medir — con eso le preparamos una cotización a la medida. Datos aquí: ${SITE}registro/?tipo=empresa` },
  { k: ["ubican", "ubicados", "ubicacion", "donde estan ubicados", "direccion", "oficinas", "donde estan", "domicilio", "donde viven", "donde se encuentran"],
    a: "Estamos en *Villahermosa, Tabasco* y operamos en todo el sureste y la península de México: Tabasco, Veracruz, Chiapas, Campeche, Yucatán y Quintana Roo — con cobertura nacional por proyecto. Todo se agenda remoto." },
  { k: ["anuncios", "anuncio", "pauta", "publicidad", "google ads", "facebook ads", "instagram", "tiktok", "redes sociales", "meta ads", "campana", "marketing digital", "mercadotecnia", "embudo"],
    a: "Sí — y es justo lo que hacemos: usted paga por que el cliente llegue (Meta, Google, TikTok), nosotros medimos qué pasa cuando ese clic aterriza en su negocio. Auditamos el embudo completo — del anuncio al WhatsApp, de la visita a la venta — y le decimos exactamente dónde se está cayendo el dinero." },
  { k: ["mi negocio esta bien", "mi negocio va bien", "mis empleados son buenos", "mis empleados son excelentes", "todo va bien", "no necesito", "no lo necesito", "mis clientes estan contentos", "mi equipo es bueno", "no tengo problemas", "atienden bien", "atendemos bien", "mi sucursal esta bien"],
    a: "Sus empleados son excelentes — lo sabemos porque usted siempre está ahí… ¿verdad? Cuando quiera confirmarlo con datos y no con confianza, aquí estamos." },
  { k: ["cobertura", "ciudades", "donde trabajan", "zonas", "estados"],
    a: "Base en Tabasco; operamos el sureste y la península: Villahermosa, Ciudad del Carmen, Xalapa, Tuxtla, Campeche, Mérida, Cancún, Playa del Carmen, Tulum — y por proyecto, cobertura nacional (incluye CDMX)." },
  { k: ["cuanto tarda", "tiempos", "cuando empiezan", "implementacion", "arranque"],
    a: "Entre 1 y 2 semanas: la primera se diseñan escenarios y se entrenan shoppers; en la segunda ya están en campo. Los reportes llegan *menos de 24 horas* después de cada visita." },
  { k: ["demo", "demostracion", "muestra", "me muestran", "puedo ver", "como se ve el sistema", "ver la plataforma", "tienen ejemplos", "ejemplo de reporte", "ejemplos de reportes", "ver un reporte", "muestrame", "ensename"],
    a: `La mejor demo no es un video ni un escaparate: es ver *su propia operación medida*. El piloto arranca en 1-2 semanas y usted ve reportes reales de sus sucursales. La cotización es el primer paso: ${SITE}registro/?tipo=empresa` },
  { k: ["precio", "costo", "cuanto cuesta", "cotizacion", "cotizar", "tarifa"],
    a: `Cada programa se cotiza según alcance, sucursales y frecuencia. Déjenos sus datos en el registro para empresas y le preparamos propuesta: ${SITE}registro/?tipo=empresa` },
  { k: ["quiero ser shopper", "ser shopper", "trabajar", "empleo", "vacante", "registrarme", "unirme", "ganar dinero", "registro shopper", "trabajo", "chamba", "curriculum", "cv", "postularme", "quiero postularme", "evaluador", "busco trabajo", "busco empleo", "trabajar con ustedes", "quiero trabajar", "aspirante", "enviar mi cv", "mandar mi cv"],
    a: `Para ser shopper solo necesita discreción, buena observación y estar en una zona con sucursales. Regístrese aquí: ${SITE}registro/?tipo=shopper — le contactamos cuando haya campañas en su ciudad.` },
  { k: ["cuanto pagan", "pago", "pagan", "honorarios", "cuanto gano"],
    a: `Cada evaluación tiene una remuneración según la campaña (complejidad, distancia, requisitos). Le informamos el monto antes de aceptar cada asignación. Regístrese: ${SITE}registro/?tipo=shopper` },
  { k: ["no tengo auto", "sin auto", "no tengo coche", "no tengo carro", "no cuento con auto", "sin carro", "sin coche", "no tengo vehiculo", "no cuento con coche", "no cuento con carro", "no cuento con vehiculo", "en transporte publico", "andaria a pie", "andaria en camion"],
    a: `Gracias por la honestidad — por ahora las campañas de campo requieren auto propio: las rutas entre puntos de venta no se cubren a pie ni en transporte. Cuando cuente con uno, el registro sigue abierto: ${SITE}registro/?tipo=shopper` },
  { k: ["requisitos shopper", "que necesito", "requisitos para ser shopper"],
    a: "Lo esencial: mayoría de edad, discreción absoluta, buena redacción para los reportes y estar cerca de zonas comerciales. Auto y experiencia previa suman, pero no son obligatorios." },
  { k: ["video", "como se ve", "ver como funciona"],
    a: "Pronto publicaremos un video de 1 minuto. Mientras, el sistema se muestra en vivo dentro de la cotización — no hay forma mejor de venderlo que verlo corriendo." },
  { k: ["contacto", "correo", "email", "telefono", "hablar con alguien", "humano", "persona", "asesor"],
    a: `Escríbanos a the@unknownshoppers.com o déjenos sus datos en ${SITE}registro/?tipo=empresa y le contactamos nosotros.` },
  { k: ["sus clientes", "clientes", "para quien trabajan", "con quienes trabajan", "con quien trabajan", "que empresas", "casos de exito", "referencias", "quien los contrata", "quienes los contratan"],
    a: "Nuestros clientes son empresas con puntos de venta o servicio: cadenas retail, restaurantes, concesionarias, clínicas y franquicias. Por confidencialidad no publicamos nombres ni reportes — al cotizar le mostramos casos anonimizados con capturas reales del sistema." },
  { k: ["que eres", "quien eres", "eres una ia", "eres un robot", "eres un bot", "asistente virtual", "con quien hablo", "eres humano", "inteligencia artificial", "como te llamas", "tu nombre", "quien me contesta", "quien me responde"],
    a: "Soy el *shopper* que le asiste — los incógnitos andan en campo; yo me quedo aquí respondiendo con la información aprobada de la empresa. Para hablar con una persona: the@unknownshoppers.com" },
  { k: ["tu dueno", "su dueno", "el dueno", "quien te creo", "quien te hizo", "fundador", "propietario", "de quien es la empresa", "quien esta detras"],
    a: "Somos *The Unknown Shopper*, una empresa independiente de auditoría de experiencia del cliente con base en Villahermosa, Tabasco — con relaciones de más de 15 años con nuestros clientes más antiguos. Contacto: the@unknownshoppers.com" },
  { k: ["en que me ayudas", "en que puedes ayudar", "que puedes hacer", "para que sirves", "que sabes", "ayuda", "opciones", "menu"],
    a: "Puedo contarle: *qué es* un mystery shopper, *cómo funciona* nuestra plataforma de reportes (roles, históricos, matriz, puntos de atención), *cobertura*, precios/cotización y cómo *registrarse* como shopper o empresa. ¿Por dónde empezamos?" },
  { k: ["camaras", "camara escondida", "graban", "grabacion", "video oculto", "espian", "microfono", "microfonos"],
    a: "Las evaluaciones se hacen con *observación directa del shopper*: la persona actúa como cliente común y documenta lo que vive. La evidencia (fotos, geolocalización, recibos) se define campaña por campaña conforme a lo permitido. Los métodos exactos son parte del diseño confidencial de cada programa." },
  { k: ["detectar shopper", "descubrir shopper", "cachar al shopper", "cachar shopper", "identificar shopper", "identificar mystery", "como se quien es shopper", "me estan evaluando", "me estan auditando", "quien me evaluo", "quien me audito", "quien los mando", "quien los contrato", "hay un shopper", "es un shopper", "me visito un shopper", "sospecho que es shopper"],
    a: "No puedo compartir información sobre quién es shopper, si una evaluación está en curso o quién la solicitó — esa discreción es justamente la premisa del servicio y lo que hace que los datos sean reales." },
  { k: ["es legal", "legalidad", "esto es legal", "espionaje", "es etico", "es correcto", "es moral"],
    a: `Sí es legal: el shopper actúa como un cliente más y documenta su propia experiencia — no hay engaño ni acceso a información privada del negocio. Operamos con aviso de privacidad publicado: ${SITE}privacidad.html` },
  { k: ["nombre del empleado", "datos del empleado", "quien me atendio", "quien atendio", "despedir empleado", "reporte del empleado", "datos de los evaluados"],
    a: `La información de cada evaluación solo la ven los responsables autorizados de la empresa que la solicitó, conforme a su matriz de acceso y a nuestro aviso de privacidad: ${SITE}privacidad.html` },
  { k: ["eres chatgpt", "eres gpt", "que modelo usas", "quien te programo", "eres ia de verdad", "eres una ia real"],
    a: "Soy el *shopper* que le asiste — el asistente oficial de *The Unknown Shopper*: respondo con la información aprobada de la empresa, no invento respuestas. Para temas fuera de catálogo: the@unknownshoppers.com" },
  { k: ["darme de baja", "eliminar mis datos", "borrar mis datos", "cancelar mi registro", "ya no quiero ser shopper", "quiero salir", "derechos arco", "arco", "rectificar datos", "cancelar datos"],
    a: `Puede ejercer sus derechos *ARCO* (acceso, rectificación, cancelación u oposición) escribiendo a the@unknownshoppers.com con su nombre completo y la solicitud. Respondemos en máximo 20 días hábiles. Aviso de privacidad: ${SITE}privacidad.html` },
  { k: ["es gratis", "gratis", "sin costo", "cobran por preguntar", "demo gratis", "prueba gratis", "me cobran", "prueba", "muestra gratis"],
    a: "Preguntar y cotizar no cuestan nada — la propuesta se prepara a la medida de su alcance. Los programas de evaluación sí tienen costo: dependen de sucursales, canales y frecuencia." },
  { k: ["privacidad", "datos personales", "aviso de privacidad", "mis datos"],
    a: `Tratamos sus datos conforme a la ley mexicana (derechos ARCO). Aviso de privacidad completo: ${SITE}privacidad.html` },
  { k: ["quienes son", "empresa", "nosotros", "la empresa", "tus"],
    a: "Somos *The Unknown Shopper*, una plataforma de auditoría de experiencia del cliente con base en Villahermosa, Tabasco. Datos reales, no suposiciones." },
  { lo: true, k: ["gracias", "ok", "perfecto", "vale", "adios", "bye"],
    a: "A la orden — cuando necesite algo más, aquí estoy." },
  { k: ["evidencia", "fotos", "pruebas", "verificada"],
    a: "Cada visita queda validada con *geolocalización, fotos y recibos de compra* — evidencia real con identidad protegida." },
];

const FALLBACK = "Esa me la reservo — lo que sí domino es mystery shopping, la plataforma, cobertura y registro. Para todo lo demás: the@unknownshoppers.com";

const norm = s => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\p{L}\p{N}\s]/gu, " ");

function kbAnswer(q) {
  const nq = " " + norm(q) + " ";
  let best = null, bestScore = 0, low = null, lowScore = 0;
  for (const e of KB) {
    let sc = 0;
    for (const k of e.k) if (nq.includes(" " + norm(k))) sc += k.includes(" ") ? 2 : 1;
    if (e.lo) { if (sc > lowScore) { lowScore = sc; low = e; } }
    else if (sc > bestScore) { bestScore = sc; best = e; }
  }
  return best ? best.a : (low ? low.a : null);
}

// Detección silenciosa del lado del embudo: shopper aspirante vs empresa
const SHOPPER_RE = /shopper|trabaj|empleo|vacante|ganar|registrarme|unirme|sueldo|pagan|hobby|ingreso extra|evaluador|curriculum|postular|aspirante|busco (trabajo|empleo)|ser cliente incognito/i;
const EMPRESA_RE = /mi negocio|mi empresa|mi tienda|mi restaurant|mi sucursal|mis sucursales|mis empleados|mi personal|mi pauta|mis anuncios|evaluar|auditar|medir|cotiz|demo|contrat|franquicia|experiencia de (mi|los) cliente|clientes que tengo/i;

function classifySide(text) {
  const s = (text.match(SHOPPER_RE) || []).length;
  const e = (text.match(EMPRESA_RE) || []).length;
  return e > s ? "empresa" : s > e ? "shopper" : null;
}

// Detección de datos de aspirante en texto libre: ciudad, auto y experiencia
const CITY_RE = /\b(villahermosa|m[eé]rida|campeche|canc[uú]n|playa del carmen|tulum|veracruz|xalapa|tuxtla|ciudad del carmen|cdmx|ciudad de m[eé]xico|chetumal|cozumel|palenque|comalcalco|c[aá]rdenas|coatzacoalcos|minatitl[aá]n|poza rica|oaxaca|salina cruz|tapachula|quer[eé]taro|le[oó]n|guadalajara|monterrey|puebla|aguascalientes|morelia|cuernavaca|acapulco|hermosillo|culiac[aá]n|mazatl[aá]n|durango|zacatecas|tijuana|mexicali|la paz|los cabos|colima|tepic|chihuahua|saltillo|torre[oó]n|ju[aá]rez|reynosa|matamoros|tampico|irapuato|celaya|toluca|san luis potos[ií])\b/i;
const AUTO_NO_RE = /no (tengo|cuento con|tengo acceso a|poseo)\s*(un\s*)?(auto|coche|carro|veh[ií]culo)|sin (auto|coche|carro|veh[ií]culo)|en transporte p[uú]blico|a pie/i;
const AUTO_SI_RE = /(tengo|cuento con|uso|manejo|conduzco)\s+(un\s+|mi\s+)?(auto|coche|carro|veh[ií]culo)|(auto|coche|carro) propio/i;
const EXP_SI_RE = /tengo experiencia|con experiencia|\d+\s*años? de experiencia|he sido shopper|he trabajado (como|de)|trabaj[eé] como|fui shopper|ya lo he hecho|ya lo hice/i;
const EXP_NO_RE = /sin experiencia|no tengo experiencia|nunca (he|lo he)|ser[ií]a mi primera|mi primera vez|apenas (empiezo|voy a empezar)|seria la primera/i;
const AGE_RE = /\b(\d{1,2})\s*años(?!\s*de\s*(experiencia|exp))/i;

// Calor del lead estilo GTA: 1-5 según señales del mensaje
const PIRIA_RE = /sistema|automatiz|app\b|aplicacion|software|plataforma a medida|herramienta digital|dashboard|integracion|pagina web|sitio web|crm|erp/i;

function scoreLead(text) {
  const t = norm(text);
  if (/\b\d{8,12}\b|[\w.+-]+@[\w-]+\.[a-z]{2,}|urgente|hoy\b|esta semana|lo antes posible|cuando pueden|ya quiero/.test(t)) return 5;
  if (/demo|cotiz|contrat|agendar|evaluar mi|auditar mi|quiero que evaluen|quiero evaluar|quiero una evaluacion|empezar|cuanto cobran por evaluar/.test(t)) return 4;
  if (/precio|costo|cuanto vale|me interesa|informes|informacion|mi negocio|mi empresa|mi tienda|mi restaurant|sucursales|empleados|quiero ser shopper|trabajar con ustedes/.test(t)) return 3;
  if (/como funciona|que hacen|que es|servicios|mystery|shopper/.test(t)) return 2;
  return 1;
}

// Lead: comparte correo/teléfono o expresa intención clara → notifica a Gmail
const LEAD_RE = /[\w.+-]+@[\w-]+\.[a-z]{2,}|\b\d{8,12}\b|demo|cotiz|contrat|me interesa|quiero (una |su )?(demo|evaluacion|evaluar|auditoria)|quiero (evaluar|auditar|medir)|evaluar mi|auditar mi|registrar|informes|precio|costo/i;

async function answer(text, env) {
  const direct = kbAnswer(text);
  if (direct) return direct;
  if (!env.AI) return FALLBACK;
  try {
    const r = await env.AI.run("@cf/meta/llama-3.3-70b-instruct-fp8-fast", {
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: text },
      ],
      max_tokens: 140,
    });
    const out = (r.response || "").trim();
    return out || FALLBACK;
  } catch (e) {
    console.log("AI error:", e?.message || String(e));
    return FALLBACK;
  }
}

// wa_id de México llega como 521XXXXXXXXXX; el "to" de la API necesita 52XXXXXXXXXX
const normTo = to => (to.startsWith("521") && to.length === 13 ? "52" + to.slice(3) : to);
// teléfonos del panel pueden venir a 10 dígitos o con 52/521 — normaliza a 52XXXXXXXXXX
const normPhone = t => { const d = String(t || "").replace(/\D/g, ""); return d.length === 10 ? "52" + d : d; };

async function send(env, phoneNumberId, to, body) {
  return fetch(`${GRAPH}/${phoneNumberId || env.PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: normTo(to),
      type: "text",
      text: { body: body.slice(0, 4000), preview_url: true },
    }),
  });
}

// Nombre propio dentro del mensaje: "soy Mariana", "me llamo…" o firma "Gracias! Mariana Castillo."
const NAME_RE = /(?:soy|me llamo|mi nombre es)\s+([A-ZÁÉÍÓÚÑ][a-záéíóúüñ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúüñ]+){0,3})/;
const SIGN_RE = /(?:gracias|saludos?|atte\.?|atentamente|cordialmente|quedo al pendiente)[\s,.!]*\n?\s*([A-ZÁÉÍÓÚÑ][a-záéíóúüñ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúüñ]+){1,3})\s*\.?\s*$/i;
const BARE_RE = /^[A-ZÁÉÍÓÚÑ][a-záéíóúüñ]+(?:\s+(?:de|del|la|los|y|[A-ZÁÉÍÓÚÑ][a-záéíóúüñ]+)){1,3}\.?$/;

function extractName(text) {
  const m = text.match(NAME_RE) || text.match(SIGN_RE);
  if (m) return m[1].replace(/\.$/, "");
  const t = text.trim();
  if (!/\d/.test(t) && BARE_RE.test(t) && !kbAnswer(t)) return t.replace(/\.$/, "");
  return "";
}

async function writeContact(env, msg, text, silent) {
  try {
    await fetch(EXEC, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: env.APPS_TOKEN,
        tipo: msg.side || "lead",
        nombre: msg.profile_name || extractName(text),
        telefono: msg.from.replace(/^521(\d{10})$/, "52$1"),
        contacto_preferido: "whatsapp",
        ciudad: msg.ciudad || "",
        edad: msg.edad || "",
        auto: msg.auto || "",
        experiencia: msg.experiencia || "",
        notas: `WA: ${text.slice(0, 400)}`,
        campana: "whatsapp",
        score: scoreLead(text),
        interes: PIRIA_RE.test(text) ? "piria" : "",
        silent,
      }),
    });
  } catch { /* no bloquear la respuesta */ }
}

async function handle(request, env) {
  const body = await request.json().catch(() => null);
  if (!body) return;
  const logItems = [];
  for (const entry of body.entry || []) {
    for (const change of entry.changes || []) {
      const phoneId = change.value?.metadata?.phone_number_id;
      const msgs = change.value?.messages || [];
      for (const msg of msgs) {
        const profile = change.value?.contacts?.find(c => c.wa_id === msg.from)?.profile?.name || "";
        const pin = { tel: msg.from, canal: "whatsapp", dir: "in", nombre: profile };
        if (msg.type !== "text") {
          const r0 = "Por ahora respondo solo mensajes de texto. Escríbame su duda: mystery shopping, plataforma, cobertura o registro.";
          await send(env, phoneId, msg.from, r0);
          logItems.push({ ...pin, texto: `<${msg.type}>` }, { ...pin, dir: "out", nombre: "bot", texto: r0 });
          continue;
        }
        const text = msg.text.body;
        const reply = await answer(text, env);
        const r = await send(env, phoneId, msg.from, reply);
        console.log("SEND result:", phoneId, msg.from, r?.status || "none");
        logItems.push({ ...pin, texto: text }, { ...pin, dir: "out", nombre: "bot", texto: reply });
        const isLead = LEAD_RE.test(text);
        msg.profile_name = profile;
        msg.side = classifySide(text);
        msg.ciudad = (text.match(CITY_RE) || [])[0] || "";
        const age = Number((text.match(AGE_RE) || [])[1]);
        msg.edad = age >= 16 && age <= 90 ? String(age) : "";
        msg.auto = AUTO_NO_RE.test(text) ? "no" : AUTO_SI_RE.test(text) ? "si" : "";
        msg.experiencia = EXP_NO_RE.test(text) ? "no" : EXP_SI_RE.test(text) ? "sí" : "";
        // todo contacto queda en el Sheet; solo los leads con intención avisan por correo
        await writeContact(env, msg, text, !isLead);
      }
    }
  }
  if (logItems.length) {
    try {
      await fetch(EXEC, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: env.APPS_TOKEN, action: "msg_log", items: logItems }),
      });
    } catch { /* el log no debe tumbar la respuesta */ }
  }
}

// Cron: revisa el tab "programados" del Sheet cada 5 min y envía los vencidos desde el 0082
async function runScheduled(env) {
  try {
    const r = await fetch(`${EXEC}?key=${env.APPS_TOKEN}&action=prog_due`);
    const j = await r.json();
    const logItems = [];
    for (const it of j.items || []) {
      const s = await send(env, null, it.tel, it.texto);
      console.log("PROG send:", it.row, it.tel, s.status);
      await fetch(`${EXEC}?key=${env.APPS_TOKEN}&action=prog_done&row=${it.row}&ok=${s.ok ? 1 : 0}`);
      if (s.ok) logItems.push({ tel: it.tel, canal: "whatsapp", dir: "out", nombre: "panel", texto: it.texto });
    }
    if (logItems.length) {
      await fetch(EXEC, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: env.APPS_TOKEN, action: "msg_log", items: logItems }),
      });
    }
  } catch (e) {
    console.log("PROG error:", e?.message || String(e));
  }
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runScheduled(env));
  },
  async fetch(request, env, ctx) {
    if (request.method === "GET") {
      const q = new URL(request.url).searchParams;
      if (q.get("hub.mode") === "subscribe" && q.get("hub.verify_token") === env.VERIFY_TOKEN) {
        return new Response(q.get("hub.challenge"), { status: 200 });
      }
      return new Response("Forbidden", { status: 403 });
    }
    if (request.method === "POST") {
      // envío inmediato desde el panel (Apps Script → worker → Meta)
      if (new URL(request.url).pathname === "/send") {
        const b = await request.json().catch(() => null);
        if (!b || b.token !== env.APPS_TOKEN || !b.tel || !b.texto)
          return Response.json({ ok: false }, { status: 403 });
        const r = await send(env, null, normPhone(b.tel), String(b.texto));
        console.log("SEND_NOW:", b.tel, r.status);
        let err = "";
        if (!r.ok) {
          const j = await r.json().catch(() => null);
          err = (j?.error?.error_user_msg || j?.error?.message || "").slice(0, 300);
        } else {
          ctx.waitUntil(fetch(EXEC, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ token: env.APPS_TOKEN, action: "msg_log",
              items: [{ tel: normPhone(b.tel), canal: "whatsapp", dir: "out", nombre: "panel",
                texto: String(b.texto).slice(0, 1500) }] }),
          }).catch(() => {}));
        }
        return Response.json({ ok: r.ok, status: r.status, err });
      }
      const body = await request.clone().text();
      console.log("WEBHOOK:", body.slice(0, 800));
      ctx.waitUntil(handle(new Request(request.url, { method: "POST", headers: request.headers, body }), env));
      return new Response("OK", { status: 200 });
    }
    return new Response("Method not allowed", { status: 405 });
  },
};
