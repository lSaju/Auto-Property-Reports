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
    advice: { en: 'The asking price is {pct}% below comparable homes. It should sell fast: check that the owner is not leaving money on the table.',
              es: 'El precio está un {pct}% por debajo de viviendas comparables. Debería venderse rápido: conviene confirmar que el propietario no está perdiendo dinero.' } },
  { max: -0.07, key: 'below', color: '#56728f',
    label: { en: 'Below market', es: 'Por debajo del mercado' },
    advice: { en: 'The asking price is {pct}% below comparable homes: a strong argument for buyers.',
              es: 'El precio está un {pct}% por debajo de viviendas comparables: un argumento fuerte para los compradores.' } },
  { max: -0.02, key: 'slightly_below', color: '#8ea3b8',
    label: { en: 'Slightly below market', es: 'Ligeramente por debajo' },
    advice: { en: 'The asking price is {pct}% below the reference: competitive pricing.',
              es: 'El precio está un {pct}% por debajo de la referencia: un precio competitivo.' } },
  { max: 0.02, key: 'in_line', color: '#bdb6aa',
    label: { en: 'In line with the market', es: 'En línea con el mercado' },
    advice: { en: 'The asking price matches what comparable homes are asking. Visibility and presentation now make the difference.',
              es: 'El precio coincide con el de viviendas comparables. Ahora marcan la diferencia la visibilidad y la presentación.' } },
  { max: 0.07, key: 'slightly_above', color: '#d6c19c',
    label: { en: 'Slightly above market', es: 'Ligeramente por encima' },
    advice: { en: 'The asking price is {pct}% above the reference: still within the usual negotiation margin.',
              es: 'El precio está un {pct}% por encima de la referencia: dentro del margen habitual de negociación.' } },
  { max: 0.12, key: 'above', color: '#c39d68',
    label: { en: 'Above market', es: 'Por encima del mercado' },
    advice: { en: 'The asking price is {pct}% above the reference. Buyers comparing similar homes tend to prioritise better-priced alternatives, so fewer enquiries are to be expected.',
              es: 'El precio está un {pct}% por encima de la referencia. Los compradores que comparan viviendas similares suelen priorizar alternativas mejor posicionadas, por lo que cabe esperar menos contactos.' } },
  { max: 0.20, key: 'clearly_above', color: '#a8763f',
    label: { en: 'Clearly above market', es: 'Claramente por encima' },
    advice: { en: 'The asking price is {pct}% above the reference. A price review to {target} would place it inside the market range.',
              es: 'El precio está un {pct}% por encima de la referencia. Revisarlo a {target} lo situaría dentro del rango de mercado.' } },
  { max: 0.30, key: 'far_above', color: '#8a4f33',
    label: { en: 'Far above market', es: 'Muy por encima' },
    advice: { en: 'The asking price is {pct}% above the reference. At this level most buyers filter it out: we recommend reviewing it to around {target}.',
              es: 'El precio está un {pct}% por encima de la referencia. A este nivel la mayoría de compradores lo descartan en sus filtros: recomendamos revisarlo a unos {target}.' } },
  { max: Infinity, key: 'out_of_market', color: '#6a2d24',
    label: { en: 'Out of market', es: 'Fuera de mercado' },
    advice: { en: 'The asking price is {pct}% above the reference: the home is out of the market range and will hardly receive offers until the price is reviewed (reference around {target}).',
              es: 'El precio está un {pct}% por encima de la referencia: la vivienda está fuera de mercado y difícilmente recibirá ofertas hasta revisar el precio (referencia en torno a {target}).' } }
];

function priceTier_(deviation) {
  for (var i = 0; i < PRICE_TIERS.length; i++) if (deviation < PRICE_TIERS[i].max) return { index: i + 1, tier: PRICE_TIERS[i] };
  return { index: PRICE_TIERS.length, tier: PRICE_TIERS[PRICE_TIERS.length - 1] };
}

/** Labels of the HTML report (also embedded in the page for the language switch). */
var REPORT_UI = {
  en: {
    title: 'Market report', reportDate: 'Report date', agentLabel: 'Prepared for', bedrooms: 'bedrooms',
    print: 'Save as PDF', edit: 'Edit', editDone: 'Done', editPrompt: 'Edit key',
    editOn: 'Edit mode: select any paragraph to amend it before sharing. Changes are kept in this browser only.', reset: 'Restore original text',
    s1: 'The property', s2: 'Portal visibility', s3: 'Enquiries', s4: 'Price positioning', s5: 'Comparable market',
    s6: 'Absorption and closings', s7: 'Online performance', s8: 'Agent activity',
    d2: 'Position of our listing among the agencies advertising the same home on the main portal.',
    d3: 'Enquiries received since publication, by source.',
    d4: 'Asking price per m² against a reference built from comparable homes, adjusted to this property’s size.',
    d5: 'Homes used for the reference, weighted by similarity, distance and recency. Deselect any home to recalculate.',
    d6: 'Time on market of comparable homes and negotiation margin of recent sales in the district.',
    d7: 'Weekly views and e-mail contacts on the main portal over the last six months.',
    d8: 'Commercial activity recorded for this property.',
    kAsking: 'Asking price', kUnit: 'Price per m²', kDays: 'Days on market', kLeads: 'Enquiries', kLastLead: 'Days since last enquiry',
    kReference: 'Market reference', kRange: 'Market range (P25–P75)', kConfidence: 'Confidence', basedOn: 'Based on {n} comparable homes',
    conf_high: 'high', conf_medium: 'medium', conf_low: 'low',
    ofAgencies: 'position among {n} agencies', soleAgency: 'sole agency advertising this home', scaleLow: 'Below market', scaleMid: 'In line', scaleHigh: 'Above market',
    simTitle: 'Price simulator', simHelp: 'Move the slider to see how a different asking price would be positioned.', simPrice: 'Asking price',
    cSel: 'Use', cDist: 'Distance', cArea: 'm²', cRooms: 'Bed.', cPrice: 'Price €', cUnit: '€/m²', cAdj: 'Adjusted €/m²', cStatus: 'Status', cWeight: 'Weight',
    active: 'Active', withdrawn: 'Withdrawn', open: 'View', recalc: '{n} homes selected · reference {ref} €/m²',
    selectAll: 'Select all', selectNone: 'Clear selection',
    wViews: 'Views', wFav: 'Saved as favourite', wContacts: 'E-mail contacts', weekOf: 'Week of {date}',
    aViewings: 'Viewings', aExposes: 'Brochures sent', aLeads: 'Enquiries handled',
    notPublished: 'There are not enough reliable comparables to publish a price analysis for this property ({reason}). Your agent can prepare a personalised valuation.',
    footer: 'Prepared by the {team} of {company} with market data available on {date}. Figures are indicative and do not constitute a formal valuation.'
  },
  es: {
    title: 'Informe de mercado', reportDate: 'Fecha del informe', agentLabel: 'Preparado para', bedrooms: 'dormitorios',
    print: 'Guardar en PDF', edit: 'Editar', editDone: 'Hecho', editPrompt: 'Clave de edición',
    editOn: 'Modo edición: selecciona cualquier párrafo para ajustarlo antes de compartirlo. Los cambios solo se guardan en este navegador.', reset: 'Restaurar el texto original',
    s1: 'La propiedad', s2: 'Visibilidad en portales', s3: 'Contactos', s4: 'Posicionamiento de precio', s5: 'Mercado comparable',
    s6: 'Absorción y cierres', s7: 'Rendimiento online', s8: 'Actividad del agente',
    d2: 'Posición de nuestro anuncio entre las agencias que anuncian la misma vivienda en el portal principal.',
    d3: 'Contactos recibidos desde la publicación, por origen.',
    d4: 'Precio por m² frente a una referencia construida con viviendas comparables, ajustada a la superficie de esta propiedad.',
    d5: 'Viviendas usadas para la referencia, ponderadas por parecido, distancia y actualidad. Desmarca cualquiera para recalcular.',
    d6: 'Tiempo de comercialización de las comparables y margen de negociación de las ventas recientes en el barrio.',
    d7: 'Visitas semanales y contactos por e-mail en el portal principal durante los últimos seis meses.',
    d8: 'Actividad comercial registrada para esta propiedad.',
    kAsking: 'Precio de venta', kUnit: 'Precio por m²', kDays: 'Días en el mercado', kLeads: 'Contactos', kLastLead: 'Días sin contactos',
    kReference: 'Referencia de mercado', kRange: 'Rango de mercado (P25–P75)', kConfidence: 'Confianza', basedOn: 'Basada en {n} viviendas comparables',
    conf_high: 'alta', conf_medium: 'media', conf_low: 'baja',
    ofAgencies: 'posición entre {n} agencias', soleAgency: 'única agencia que anuncia esta vivienda', scaleLow: 'Bajo mercado', scaleMid: 'En línea', scaleHigh: 'Sobre mercado',
    simTitle: 'Simulador de precio', simHelp: 'Mueve el control para ver cómo quedaría posicionado otro precio de venta.', simPrice: 'Precio de venta',
    cSel: 'Usar', cDist: 'Distancia', cArea: 'm²', cRooms: 'Dorm.', cPrice: 'Precio €', cUnit: '€/m²', cAdj: '€/m² ajustado', cStatus: 'Estado', cWeight: 'Peso',
    active: 'Activa', withdrawn: 'Retirada', open: 'Ver', recalc: '{n} viviendas seleccionadas · referencia {ref} €/m²',
    selectAll: 'Seleccionar todas', selectNone: 'Quitar selección',
    wViews: 'Visitas', wFav: 'Guardada en favoritos', wContacts: 'Contactos por e-mail', weekOf: 'Semana del {date}',
    aViewings: 'Visitas presenciales', aExposes: 'Dosieres enviados', aLeads: 'Contactos atendidos',
    notPublished: 'No hay suficientes comparables fiables para publicar un análisis de precio de esta propiedad ({reason}). Tu agente puede preparar una valoración personalizada.',
    footer: 'Elaborado por el {team} de {company} con los datos de mercado disponibles el {date}. Las cifras son orientativas y no constituyen una tasación.'
  }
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
    en: '{n} comparable homes within {radius} weigh in the estimate ({active} active, {withdrawn} recently withdrawn). {dup} duplicate listings across portals were merged so each home counts once.',
    es: '{n} viviendas comparables en un radio de {radius} intervienen en la estimación ({active} activas, {withdrawn} retiradas recientemente). Se han fusionado {dup} anuncios duplicados entre portales para que cada vivienda cuente una vez.'
  },
  withdrawn: {
    en: 'Comparable homes stayed on the market a median of {days} days. In {district}, homes closed on average {margin}% below their last asking price ({closings} closings).',
    es: 'Las viviendas comparables estuvieron publicadas una mediana de {days} días. En {district}, las operaciones se cerraron de media un {margin}% por debajo del último precio publicado ({closings} cierres).',
    noClosings: { en: 'Comparable homes stayed on the market a median of {days} days. There are not enough recent closings in {district} to show a negotiation margin.',
                  es: 'Las viviendas comparables estuvieron publicadas una mediana de {days} días. No hay suficientes cierres recientes en {district} para mostrar un margen de negociación.' }
  },
  portal: {
    unpublished: { en: 'No portal activity: the property is not published.', es: 'Sin actividad en portales: la propiedad no está publicada.' },
    trend: { en: 'Over the last four weeks the listing had {views} views ({trend}% vs the previous four) and {contacts} e-mail contacts.',
             es: 'En las últimas cuatro semanas el anuncio tuvo {views} visitas ({trend}% frente a las cuatro anteriores) y {contacts} contactos por e-mail.' }
  },
  agent: {
    en: 'Activity of {agent} on this property: viewings organised, {viewings}; brochures sent, {exposes}; enquiries handled, {leads}.',
    es: 'Actividad de {agent} en esta propiedad: visitas organizadas, {viewings}; dosieres enviados, {exposes}; contactos atendidos, {leads}.'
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
