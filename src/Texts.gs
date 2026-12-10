/**
 * TEXTS (English / Spanish)
 * ---------------------------------------------------------------------------
 * Everything the report and the e-mails say lives here, so wording can be reviewed in one place.
 * {placeholders} are filled with fill_(). Each section of the report has a short headline and a
 * paragraph chosen by rules (criteria) from the property's figures.
 */

var LEAD_SOURCES = {
  PORTAL_A: { en: 'Portal A', es: 'Portal A' },
  PORTAL_B: { en: 'Portal B', es: 'Portal B' },
  PORTAL_C: { en: 'Portal C', es: 'Portal C' },
  WEBSITE: { en: 'Our website', es: 'Nuestra web' },
  OTHER: { en: 'Other', es: 'Otros' }
};

var PACKAGES = {
  regular: { en: 'standard listing', es: 'anuncio estándar' },
  featured: { en: 'featured listing', es: 'anuncio destacado' },
  top: { en: 'top listing', es: 'anuncio top' },
  top_plus: { en: 'top+ listing', es: 'anuncio top+' }
};

var TYPES = {
  flat: { en: 'flat', es: 'piso' }, house: { en: 'house', es: 'casa' }, country: { en: 'country house', es: 'casa de campo' }
};

/**
 * Price tiers: deviation of the asking price per m² from the reference (weighted median of the
 * comparables). The upper bound is exclusive. The same table drives the report, the simulator and
 * the e-mail, so the three always agree.
 */
var PRICE_TIERS = [
  { max: -0.15, key: 'well_below', color: '#2e4a68',
    label: { en: 'Well below market', es: 'Muy por debajo del mercado' },
    advice: { en: 'The asking price is {pct} % below comparable homes. It should sell fast: check that the owner is not leaving money on the table.',
              es: 'El precio está un {pct} % por debajo de viviendas comparables. Debería venderse rápido: conviene confirmar que el propietario no está perdiendo dinero.' } },
  { max: -0.07, key: 'below', color: '#56728f',
    label: { en: 'Below market', es: 'Por debajo del mercado' },
    advice: { en: 'The asking price is {pct} % below comparable homes: a strong argument for buyers.',
              es: 'El precio está un {pct} % por debajo de viviendas comparables: un argumento fuerte para los compradores.' } },
  { max: -0.02, key: 'slightly_below', color: '#8ea3b8',
    label: { en: 'Slightly below market', es: 'Ligeramente por debajo' },
    advice: { en: 'The asking price is {pct} % below the market price: competitive pricing.',
              es: 'El precio está un {pct} % por debajo del precio de mercado: un precio competitivo.' } },
  { max: 0.02, key: 'in_line', color: '#bdb6aa',
    label: { en: 'In line with the market', es: 'En línea con el mercado' },
    advice: { en: 'The asking price matches what comparable homes are asking. Visibility and presentation now make the difference.',
              es: 'El precio coincide con el de viviendas comparables. Ahora marcan la diferencia la visibilidad y la presentación.' } },
  { max: 0.07, key: 'slightly_above', color: '#d6c19c',
    label: { en: 'Slightly above market', es: 'Ligeramente por encima' },
    advice: { en: 'The asking price is {pct} % above the market price: still within the usual negotiation margin.',
              es: 'El precio está un {pct} % por encima del precio de mercado: dentro del margen habitual de negociación.' } },
  { max: 0.12, key: 'above', color: '#c39d68',
    label: { en: 'Above market', es: 'Por encima del mercado' },
    advice: { en: 'The asking price is {pct} % above the market price. Buyers comparing similar homes tend to prioritise better-priced alternatives, so fewer enquiries are to be expected.',
              es: 'El precio está un {pct} % por encima del precio de mercado. Los compradores que comparan viviendas similares suelen priorizar alternativas mejor posicionadas, por lo que cabe esperar menos contactos.' } },
  { max: 0.20, key: 'clearly_above', color: '#a8763f',
    label: { en: 'Clearly above market', es: 'Claramente por encima' },
    advice: { en: 'The asking price is {pct} % above the market price. A price review to {target} would place it inside the market range.',
              es: 'El precio está un {pct} % por encima del precio de mercado. Revisarlo a {target} lo situaría dentro del rango de mercado.' } },
  { max: 0.30, key: 'far_above', color: '#8a4f33',
    label: { en: 'Far above market', es: 'Muy por encima' },
    advice: { en: 'The asking price is {pct} % above the market price. At this level most buyers filter it out: we recommend reviewing it to around {target}.',
              es: 'El precio está un {pct} % por encima del precio de mercado. A este nivel la mayoría de compradores lo descartan en sus filtros: recomendamos revisarlo a unos {target}.' } },
  { max: Infinity, key: 'out_of_market', color: '#6a2d24',
    label: { en: 'Out of market', es: 'Fuera de mercado' },
    advice: { en: 'The asking price is {pct} % above the market price: the home is out of the market range and will hardly receive offers until the price is reviewed (market price around {target}).',
              es: 'El precio está un {pct} % por encima del precio de mercado: la vivienda está fuera de mercado y difícilmente recibirá ofertas hasta revisar el precio (precio de mercado en torno a {target}).' } }
];

function priceTier_(deviation) {
  for (var i = 0; i < PRICE_TIERS.length; i++) if (deviation < PRICE_TIERS[i].max) return { index: i + 1, tier: PRICE_TIERS[i] };
  return { index: PRICE_TIERS.length, tier: PRICE_TIERS[PRICE_TIERS.length - 1] };
}

/** Labels of the HTML report (also embedded in the page for the language switch). */
var REPORT_UI = {
  en: {
    title: 'Market report', reportDate: 'Report date', agentLabel: 'Your agent', bedrooms: 'bedrooms',
    print: 'Save as PDF', edit: 'Edit', editDone: 'Done', editPrompt: 'Edit key',
    editOn: 'Edit mode: select any paragraph to amend it before sharing. Changes are kept in this browser only.', reset: 'Restore original text',
    sumTitle: 'At a glance', sumSub: 'The three things worth knowing about the property today.',
    kpPrice: 'Price', kpInterest: 'Buyer interest', kpVisibility: 'Visibility', recTitle: 'Our recommendation',
    kpNotAssessed: 'Not assessed', kpEnquiries: '{n} enquiries', kpLast: 'The last one arrived {d} days ago.', kpNone: 'No enquiries yet.',
    kpPos: 'Position {rank} of {n}', kpSole: 'Sole agency', kpUnpublished: 'Not published', kpDiff: '{sign}{pct} % compared with the market price of similar homes.',
    s1: 'The property', s2: 'How visible is the listing?', s3: 'Who is interested?', s4: 'How does the price compare with the market?',
    s5: 'Which homes were compared?', s6: 'How long do homes take to sell?', s7: 'How is the listing performing online?', s8: 'What has your agent done?',
    d1: 'Key facts of the listing today.',
    d2: 'On the main property portal, several agencies can advertise the same home. The first listing receives most of the enquiries.',
    d3: 'Enquiries received since the home was published, and where buyers found it.',
    d4: 'We compare the asking price per square metre with similar homes for sale or recently sold nearby.',
    d5: 'The similar homes behind the market price. The closest and most similar count more.',
    d6: 'How long similar homes stayed on the market, and how much below their asking price homes sell in this area.',
    d7: 'Weekly views and e-mail contacts on the main portal over the last six months.',
    d8: 'Commercial work recorded for this property.',
    kAsking: 'Asking price', kUnit: 'Price per m²', kDays: 'Days on the market', kLeads: 'Enquiries', kLastLead: 'Days since last enquiry',
    kYour: 'Asking price per m²', kMarket: 'Market price per m²', kDiff: 'Difference', kTarget: 'Price within market range',
    rangeLine: 'Most similar homes are asking between {lo} and {hi} €/m². This estimate has {conf} reliability: it is based on {n} similar homes nearby.',
    conf_high: 'high', conf_medium: 'medium', conf_low: 'low',
    ladderCap: 'Our listing appears in position {rank} of the {n} agencies advertising this home.', ladderSole: 'Only our agency advertises this home.',
    scaleLow: 'Below market', scaleMid: 'In line', scaleHigh: 'Above market',
    simTitle: 'Price simulator', simHelp: 'Move the slider to see how a different asking price would compare with the market.', simPrice: 'Asking price', simPosition: 'Position',
    cSel: 'Use', cDist: 'Distance', cArea: 'm²', cRooms: 'Bed.', cPrice: 'Price €', cUnit: '€/m²', cAdj: '€/m² for this size', cStatus: 'Status', cWeight: 'Similarity',
    active: 'For sale', withdrawn: 'Withdrawn', open: 'View', recalc: '{n} homes selected · market price {ref} €/m²',
    selectAll: 'Select all', selectNone: 'Clear selection',
    tableHint: 'Untick any home you do not consider comparable: the market price is recalculated instantly. “€/m² for this size” adjusts each home’s price to the size of this property, because larger homes usually cost less per m².',
    wViews: 'Views', wFav: 'Saved as favourite', wContacts: 'E-mail contacts', weekOf: 'Week of {date}',
    aViewings: 'Viewings', aExposes: 'Brochures sent', aLeads: 'Enquiries handled',
    t6Days: 'Typical time on the market', daysUnit: 'days', t6Disc: 'Typical discount when selling', t6DiscSub: 'From {n} recent sales in the area',
    t6Homes: 'Similar homes', t6HomesSub: '{a} for sale · {w} withdrawn',
    gTitle: 'How to read this report', gSub: 'Short definitions of the terms used.',
    g: [['Price per m²', 'The asking price divided by the built area. It lets homes of different sizes be compared.'],
        ['Market price per m²', 'What similar homes nearby are asking, adjusted to the size of this property. The closest and most similar homes count more.'],
        ['Market range', 'The band in which most similar homes are priced (the middle half of them).'],
        ['Reliability', 'How much the estimate can be trusted, depending on how many similar homes there are, how close they are and how similar their prices are. When it is low, we do not publish a price.'],
        ['Enquiry', 'A buyer who has contacted us about the home, by phone, e-mail or through a portal.'],
        ['Withdrawn home', 'A home that was for sale in the last six months and is no longer advertised, usually because it was sold.']],
    notPublished: 'There are not enough reliable comparable homes to publish a price analysis for this property ({reason}). Your agent can prepare a personalised valuation.',
    footer: 'Prepared by the {team} of {company} with market data available on {date}. Figures are indicative and do not constitute a formal valuation.'
  },
  es: {
    title: 'Informe de mercado', reportDate: 'Fecha del informe', agentLabel: 'Su agente', bedrooms: 'dormitorios',
    print: 'Guardar en PDF', edit: 'Editar', editDone: 'Hecho', editPrompt: 'Clave de edición',
    editOn: 'Modo edición: selecciona cualquier párrafo para ajustarlo antes de compartirlo. Los cambios solo se guardan en este navegador.', reset: 'Restaurar el texto original',
    sumTitle: 'En resumen', sumSub: 'Lo más importante de la propiedad hoy, en tres puntos.',
    kpPrice: 'Precio', kpInterest: 'Interés de compradores', kpVisibility: 'Visibilidad', recTitle: 'Nuestra recomendación',
    kpNotAssessed: 'Sin valorar', kpEnquiries: '{n} contactos', kpLast: 'El último llegó hace {d} días.', kpNone: 'Todavía no hay contactos.',
    kpPos: 'Posición {rank} de {n}', kpSole: 'Única agencia', kpUnpublished: 'No publicada', kpDiff: '{sign}{pct} % respecto al precio de mercado de viviendas similares.',
    s1: 'La propiedad', s2: '¿Qué visibilidad tiene el anuncio?', s3: '¿Quién está interesado?', s4: '¿Cómo está el precio frente al mercado?',
    s5: '¿Con qué viviendas se ha comparado?', s6: '¿Cuánto tardan en venderse las viviendas?', s7: '¿Cómo funciona el anuncio en internet?', s8: '¿Qué ha hecho su agente?',
    d1: 'Datos principales del anuncio a día de hoy.',
    d2: 'En el portal inmobiliario principal, varias agencias pueden anunciar la misma vivienda. El primer anuncio recibe la mayoría de los contactos.',
    d3: 'Contactos recibidos desde que se publicó la vivienda y dónde la encontraron los compradores.',
    d4: 'Comparamos el precio por metro cuadrado con viviendas similares en venta o vendidas recientemente en la zona.',
    d5: 'Las viviendas similares con las que se calcula el precio de mercado. Las más cercanas y parecidas cuentan más.',
    d6: 'Cuánto tiempo estuvieron a la venta las viviendas similares y cuánto por debajo del precio pedido se venden en la zona.',
    d7: 'Visitas semanales y contactos por e-mail en el portal principal durante los últimos seis meses.',
    d8: 'Trabajo comercial registrado para esta propiedad.',
    kAsking: 'Precio de venta', kUnit: 'Precio por m²', kDays: 'Días a la venta', kLeads: 'Contactos', kLastLead: 'Días sin contactos',
    kYour: 'Precio pedido por m²', kMarket: 'Precio de mercado por m²', kDiff: 'Diferencia', kTarget: 'Precio dentro del mercado',
    rangeLine: 'La mayoría de viviendas similares piden entre {lo} y {hi} €/m². La fiabilidad de esta estimación es {conf}: se basa en {n} viviendas similares de la zona.',
    conf_high: 'alta', conf_medium: 'media', conf_low: 'baja',
    ladderCap: 'Nuestro anuncio aparece en la posición {rank} de las {n} agencias que anuncian esta vivienda.', ladderSole: 'Solo nuestra agencia anuncia esta vivienda.',
    scaleLow: 'Bajo mercado', scaleMid: 'En línea', scaleHigh: 'Sobre mercado',
    simTitle: 'Simulador de precio', simHelp: 'Mueva el control para ver cómo quedaría otro precio de venta frente al mercado.', simPrice: 'Precio de venta', simPosition: 'Posición',
    cSel: 'Usar', cDist: 'Distancia', cArea: 'm²', cRooms: 'Dorm.', cPrice: 'Precio €', cUnit: '€/m²', cAdj: '€/m² a este tamaño', cStatus: 'Estado', cWeight: 'Parecido',
    active: 'En venta', withdrawn: 'Retirada', open: 'Ver', recalc: '{n} viviendas seleccionadas · precio de mercado {ref} €/m²',
    selectAll: 'Seleccionar todas', selectNone: 'Quitar selección',
    tableHint: 'Desmarque cualquier vivienda que no considere comparable: el precio de mercado se recalcula al instante. «€/m² a este tamaño» ajusta el precio de cada vivienda a la superficie de esta propiedad, porque las viviendas grandes suelen costar menos por m².',
    wViews: 'Visitas', wFav: 'Guardada en favoritos', wContacts: 'Contactos por e-mail', weekOf: 'Semana del {date}',
    aViewings: 'Visitas presenciales', aExposes: 'Dosieres enviados', aLeads: 'Contactos atendidos',
    t6Days: 'Tiempo habitual a la venta', daysUnit: 'días', t6Disc: 'Descuento habitual al vender', t6DiscSub: 'Según {n} ventas recientes en la zona',
    t6Homes: 'Viviendas similares', t6HomesSub: '{a} en venta · {w} retiradas',
    gTitle: 'Cómo leer este informe', gSub: 'Definiciones breves de los términos utilizados.',
    g: [['Precio por m²', 'El precio de venta dividido entre la superficie construida. Permite comparar viviendas de distinto tamaño.'],
        ['Precio de mercado por m²', 'Lo que piden viviendas similares de la zona, ajustado a la superficie de esta propiedad. Las más cercanas y parecidas cuentan más.'],
        ['Rango de mercado', 'La franja en la que se sitúa la mayoría de viviendas similares (la mitad central).'],
        ['Fiabilidad', 'Cuánto podemos confiar en la estimación, según cuántas viviendas similares hay, lo cerca que están y lo parecidos que son sus precios. Si es baja, no publicamos un precio.'],
        ['Contacto', 'Un comprador que se ha interesado por la vivienda, por teléfono, e-mail o a través de un portal.'],
        ['Vivienda retirada', 'Una vivienda que estuvo a la venta en los últimos seis meses y ya no se anuncia, normalmente porque se vendió.']],
    notPublished: 'No hay suficientes viviendas comparables fiables para publicar un análisis de precio de esta propiedad ({reason}). Su agente puede preparar una valoración personalizada.',
    footer: 'Elaborado por el {team} de {company} con los datos de mercado disponibles el {date}. Las cifras son orientativas y no constituyen una tasación.'
  }
};

/** Recommendation shown in the summary: the first rule that applies wins. */
var RECOMMENDATIONS = {
  noPrice: { en: 'We do not have enough comparable homes to assess the price automatically. We suggest a personalised valuation with your agent.',
             es: 'No hay suficientes viviendas comparables para valorar el precio de forma automática. Proponemos una valoración personalizada con su agente.' },
  reviewPrice: { en: 'Review the asking price. Around {target} the home would sit inside the market range, where most buyers search.',
                 es: 'Revisar el precio de venta. En torno a {target} la vivienda quedaría dentro del rango de mercado, donde busca la mayoría de compradores.' },
  watchPrice: { en: 'The price is somewhat above similar homes. Keep it under review: if enquiries slow down, an adjustment towards {target} would help.',
                es: 'El precio está algo por encima de viviendas similares. Conviene vigilarlo: si los contactos se frenan, un ajuste hacia {target} ayudaría.' },
  visibility: { en: 'The price is right. To receive more enquiries, improve the listing’s position on the main portal: today another agency appears first.',
                es: 'El precio es adecuado. Para recibir más contactos, mejorar la posición del anuncio en el portal principal: hoy aparece primero otra agencia.' },
  presentation: { en: 'The price is right, but there have been no enquiries for {days} days. Refresh the presentation: photos, description and the listing package.',
                  es: 'El precio es adecuado, pero no hay contactos desde hace {days} días. Renovar la presentación: fotos, descripción y tipo de anuncio.' },
  keep: { en: 'The home is well positioned on price and visibility. Keep the current strategy and follow up the latest enquiries.',
          es: 'La vivienda está bien posicionada en precio y visibilidad. Mantener la estrategia actual y hacer seguimiento de los últimos contactos.' }
};

/** Section paragraphs. Each function receives the report model and returns {headline, text}. */
var SECTION_TEXTS = {
  intro: {
    en: '{type} of {area} m² in {district}, {town}, listed for {price} € ({unit} €/m²). It has been on the market for {days} days and has received {leads} enquiries.',
    es: '{type} de {area} m² en {district}, {town}, a la venta por {price} € ({unit} €/m²). Lleva {days} días publicada y ha recibido {leads} contactos.'
  },
  visibility: {
    unpublished: { en: 'The property is not published on the main portal yet: it is invisible to most buyers searching online.',
                   es: 'La propiedad aún no está publicada en el portal principal: es invisible para la mayoría de compradores que buscan online.' },
    exclusive: { en: 'Only our agency advertises this home, as a {package}. Buyers find a single, consistent listing.',
                 es: 'Solo nuestra agencia anuncia esta vivienda, como {package}. Los compradores encuentran un único anuncio coherente.' },
    first: { en: '{agencies} agencies advertise this home and our listing appears first ({package}), so it receives the bulk of the enquiries.',
             es: '{agencies} agencias anuncian esta vivienda y nuestro anuncio aparece en primer lugar ({package}), por lo que recibe la mayoría de los contactos.' },
    behind: { en: '{agencies} agencies advertise this home and our listing appears in position {rank} ({package}). Buyers who contact the first listing are served by another agency.',
              es: '{agencies} agencias anuncian esta vivienda y nuestro anuncio aparece en la posición {rank} ({package}). Los compradores que contactan con el primer anuncio los atiende otra agencia.' }
  },
  leads: {
    none: { en: 'No enquiries yet.', es: 'Todavía no hay contactos.' },
    some: { en: '{leads} enquiries, {top}% from {source}. The last one arrived {last} days ago.',
            es: '{leads} contactos, el {top}% desde {source}. El último llegó hace {last} días.' },
    silent: { en: ' After {last} days without new enquiries, we recommend reviewing price, presentation and visibility.',
              es: ' Tras {last} días sin contactos nuevos, recomendamos revisar precio, presentación y visibilidad.' }
  },
  comparables: {
    en: 'The market price is based on {n} similar homes within {radius}: {active} currently for sale and {withdrawn} withdrawn recently. When the same home was advertised on several portals it has been counted only once ({dup} duplicate listings removed).',
    es: 'El precio de mercado se basa en {n} viviendas similares en un radio de {radius}: {active} a la venta actualmente y {withdrawn} retiradas recientemente. Cuando una misma vivienda se anunciaba en varios portales, se ha contado una sola vez ({dup} anuncios duplicados descartados).'
  },
  withdrawn: {
    en: 'Comparable homes stayed on the market a median of {days} days. In {district}, homes closed on average {margin}% below their last asking price ({closings} closings).',
    es: 'Las viviendas comparables estuvieron publicadas una mediana de {days} días. En {district}, las operaciones se cerraron de media un {margin}% por debajo del último precio publicado ({closings} cierres).',
    noClosings: { en: 'Comparable homes stayed on the market a median of {days} days. There are not enough recent closings in {district} to show a negotiation margin.',
                  es: 'Las viviendas comparables estuvieron publicadas una mediana de {days} días. No hay suficientes cierres recientes en {district} para mostrar un margen de negociación.' }
  },
  portal: {
    unpublished: { en: 'No portal activity: the property is not published.', es: 'Sin actividad en portales: la propiedad no está publicada.' },
    trend: { en: 'In the last four weeks the listing was viewed {views} times, {trend} than in the previous four weeks, and received {contacts} e-mail contacts.',
             es: 'En las últimas cuatro semanas el anuncio se vio {views} veces, {trend} que en las cuatro semanas anteriores, y recibió {contacts} contactos por e-mail.' },
    more: { en: '{p} % more', es: 'un {p} % más' }, fewer: { en: '{p} % fewer', es: 'un {p} % menos' }, same: { en: 'about the same', es: 'casi igual' }
  },
  agent: {
    en: '{agent} is in charge of this property. Since it was published, {leads} buyer enquiries have been answered, {exposes} brochures sent and {viewings} viewings organised.',
    es: '{agent} se encarga de esta propiedad. Desde su publicación se han atendido {leads} contactos de compradores, enviado {exposes} dosieres y organizado {viewings} visitas.'
  }
};

/** E-mails (queued for n8n). Three variants: requested from the form, proactive sweep, price not published. */
var EMAIL_TEXTS = {
  subject: {
    form: { en: 'Market report {id} · {address}', es: 'Informe de mercado {id} · {address}' },
    sweep: { en: 'Market report {id} · {days} days without enquiries', es: 'Informe de mercado {id} · {days} días sin contactos' }
  },
  greeting: { en: 'Hi {name},', es: 'Hola, {name}:' },
  intro: {
    form: { en: 'Please find attached the market report you requested for <b>{id}</b>. It opens in any browser; from there you can review the comparables, simulate prices and save it as PDF for the owner.',
            es: 'Adjuntamos el informe de mercado que solicitaste para <b>{id}</b>. Se abre en cualquier navegador; desde ahí puedes revisar las comparables, simular precios y guardarlo en PDF para el propietario.' },
    sweep: { en: '<b>{id}</b> has received no new enquiries in the last <b>{days} days</b>. We have prepared an updated market report so you can review its positioning with the owner.',
             es: '<b>{id}</b> no ha recibido contactos nuevos en los últimos <b>{days} días</b>. Hemos preparado un informe de mercado actualizado para que puedas revisar su posicionamiento con el propietario.' }
  },
  priceLine: { en: 'Price positioning: <b>{tier}</b>, {sign}{pct} % against a market reference of {ref} €/m² (confidence {conf}).',
               es: 'Posicionamiento de precio: <b>{tier}</b>, {sign}{pct} % frente a una referencia de mercado de {ref} €/m² (confianza {conf}).' },
  notPublished: { en: 'The price analysis is not included this time: {reason}. Everything else in the report is up to date.',
                  es: 'Esta vez el informe no incluye el análisis de precio: {reason}. El resto del informe está actualizado.' },
  closing: { en: 'For any question about the figures, reply to this e-mail or contact {support}.<br><br>Kind regards,<br>{team}',
             es: 'Para cualquier duda sobre las cifras, responde a este correo o escribe a {support}.<br><br>Un saludo,<br>{team}' },
  testBanner: { en: 'TEST MODE · original recipients: {to} · cc: {cc}', es: 'MODO PRUEBA · destinatarios originales: {to} · cc: {cc}' }
};
