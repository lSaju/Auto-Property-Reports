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
  { max: -0.15, key: 'well_below', color: '#2f80ed',
    label: { en: 'Well below market', es: 'Muy por debajo del mercado' },
    advice: { en: 'The asking price is {pct}% below comparable homes. It should sell fast: check that the owner is not leaving money on the table.',
              es: 'El precio está un {pct}% por debajo de viviendas comparables. Debería venderse rápido: conviene confirmar que el propietario no está perdiendo dinero.' } },
  { max: -0.07, key: 'below', color: '#56a3f0',
    label: { en: 'Below market', es: 'Por debajo del mercado' },
    advice: { en: 'The asking price is {pct}% below comparable homes: a strong argument for buyers.',
              es: 'El precio está un {pct}% por debajo de viviendas comparables: un argumento fuerte para los compradores.' } },
  { max: -0.02, key: 'slightly_below', color: '#27ae60',
    label: { en: 'Slightly below market', es: 'Ligeramente por debajo' },
    advice: { en: 'The asking price is {pct}% below the reference: competitive pricing.',
              es: 'El precio está un {pct}% por debajo de la referencia: un precio competitivo.' } },
  { max: 0.02, key: 'in_line', color: '#219653',
    label: { en: 'In line with the market', es: 'En línea con el mercado' },
    advice: { en: 'The asking price matches what comparable homes are asking. Visibility and presentation now make the difference.',
              es: 'El precio coincide con el de viviendas comparables. Ahora marcan la diferencia la visibilidad y la presentación.' } },
  { max: 0.07, key: 'slightly_above', color: '#9bbf3a',
    label: { en: 'Slightly above market', es: 'Ligeramente por encima' },
    advice: { en: 'The asking price is {pct}% above the reference: still within the usual negotiation margin.',
              es: 'El precio está un {pct}% por encima de la referencia: dentro del margen habitual de negociación.' } },
  { max: 0.12, key: 'above', color: '#f2c94c',
    label: { en: 'Above market', es: 'Por encima del mercado' },
    advice: { en: 'The asking price is {pct}% above the reference. Buyers compare: expect fewer enquiries than similar homes.',
              es: 'El precio está un {pct}% por encima de la referencia. Los compradores comparan: es de esperar menos contactos que en viviendas similares.' } },
  { max: 0.20, key: 'clearly_above', color: '#f2994a',
    label: { en: 'Clearly above market', es: 'Claramente por encima' },
    advice: { en: 'The asking price is {pct}% above the reference. A price review to {target} would place it inside the market range.',
              es: 'El precio está un {pct}% por encima de la referencia. Revisarlo a {target} lo situaría dentro del rango de mercado.' } },
  { max: 0.30, key: 'far_above', color: '#eb5757',
    label: { en: 'Far above market', es: 'Muy por encima' },
    advice: { en: 'The asking price is {pct}% above the reference. At this level most buyers filter it out: we recommend reviewing it to around {target}.',
              es: 'El precio está un {pct}% por encima de la referencia. A este nivel la mayoría de compradores lo descartan en sus filtros: recomendamos revisarlo a unos {target}.' } },
  { max: Infinity, key: 'out_of_market', color: '#b83232',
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
    title: 'Property report', generated: 'Generated on {date}', print: 'Save as PDF', edit: 'Edit', editDone: 'Done', editPrompt: 'Edit key',
    editOn: 'Edit mode: click any paragraph to change it. Changes stay in this browser.', reset: 'Undo my edits',
    s1: 'The property', s2: 'Visibility on the main portal', s3: 'Enquiries', s4: 'Price per m²', s5: 'Comparable homes',
    s6: 'Withdrawn homes and closings', s7: 'Portal activity', s8: 'Agent activity',
    kAsking: 'Asking price', kUnit: 'Price per m²', kDays: 'Days on market', kLeads: 'Enquiries', kLastLead: 'Days since last enquiry',
    kReference: 'Market reference', kRange: 'Market range (P25 – P75)', kConfidence: 'Confidence',
    conf_high: 'high', conf_medium: 'medium', conf_low: 'low',
    simTitle: 'Price simulator', simHelp: 'Move the slider to see where a different asking price would sit.', simPrice: 'Asking price',
    cSel: 'Use', cDist: 'Distance', cArea: 'm²', cRooms: 'Bed.', cPrice: 'Price', cUnit: '€/m²', cAdj: 'Adjusted €/m²', cStatus: 'Status', cWeight: 'Weight',
    active: 'active', withdrawn: 'withdrawn', open: 'view', recalc: '{n} homes selected · reference {ref} €/m²',
    selectAll: 'Select all', selectNone: 'Clear',
    wViews: 'Views', wFav: 'Saved as favourite', wContacts: 'E-mail contacts', weekOf: 'Week of {date}',
    aViewings: 'Viewings', aExposes: 'Brochures sent', aLeads: 'Enquiries handled',
    notPublished: 'Not enough reliable comparables to publish a price analysis ({reason}). The agent can share a manual valuation.',
    footer: 'Prepared automatically by the {team} of {company} from market data available on {date}. Figures are indicative and do not constitute a formal valuation.'
  },
  es: {
    title: 'Informe de la propiedad', generated: 'Generado el {date}', print: 'Guardar como PDF', edit: 'Editar', editDone: 'Hecho', editPrompt: 'Clave de edición',
    editOn: 'Modo edición: pulsa cualquier párrafo para cambiarlo. Los cambios se guardan en este navegador.', reset: 'Deshacer mis cambios',
    s1: 'La propiedad', s2: 'Visibilidad en el portal principal', s3: 'Contactos', s4: 'Precio por m²', s5: 'Viviendas comparables',
    s6: 'Retiradas y cierres', s7: 'Actividad en portales', s8: 'Actividad del agente',
    kAsking: 'Precio de venta', kUnit: 'Precio por m²', kDays: 'Días publicada', kLeads: 'Contactos', kLastLead: 'Días sin contactos',
    kReference: 'Referencia de mercado', kRange: 'Rango de mercado (P25 – P75)', kConfidence: 'Confianza',
    conf_high: 'alta', conf_medium: 'media', conf_low: 'baja',
    simTitle: 'Simulador de precio', simHelp: 'Mueve el control para ver dónde quedaría otro precio.', simPrice: 'Precio de venta',
    cSel: 'Usar', cDist: 'Distancia', cArea: 'm²', cRooms: 'Hab.', cPrice: 'Precio', cUnit: '€/m²', cAdj: '€/m² ajustado', cStatus: 'Estado', cWeight: 'Peso',
    active: 'activa', withdrawn: 'retirada', open: 'ver', recalc: '{n} viviendas seleccionadas · referencia {ref} €/m²',
    selectAll: 'Todas', selectNone: 'Ninguna',
    wViews: 'Visitas', wFav: 'Guardada en favoritos', wContacts: 'Contactos por e-mail', weekOf: 'Semana del {date}',
    aViewings: 'Visitas presenciales', aExposes: 'Dosieres enviados', aLeads: 'Contactos atendidos',
    notPublished: 'No hay suficientes comparables fiables para publicar el análisis de precio ({reason}). El agente puede compartir una valoración manual.',
    footer: 'Elaborado automáticamente por el {team} de {company} con los datos de mercado disponibles el {date}. Las cifras son orientativas y no constituyen una tasación.'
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
    first: { en: '{agencies} agencies advertise this home and ours is shown first ({package}).',
             es: '{agencies} agencias anuncian esta vivienda y la nuestra aparece en primer lugar ({package}).' },
    behind: { en: '{agencies} agencies advertise this home and ours is in position {rank} ({package}): the enquiries of buyers who click the first listing go to another agency.',
              es: '{agencies} agencias anuncian esta vivienda y la nuestra está en la posición {rank} ({package}): los contactos de quien pulsa el primer anuncio van a otra agencia.' }
  },
  leads: {
    none: { en: 'No enquiries yet.', es: 'Todavía no hay contactos.' },
    some: { en: '{leads} enquiries, {top}% from {source}. The last one arrived {last} days ago.',
            es: '{leads} contactos, el {top}% desde {source}. El último llegó hace {last} días.' },
    silent: { en: ' {last} days without enquiries is a signal to act: price, photos or visibility.',
              es: ' {last} días sin contactos es una señal para actuar: precio, fotos o visibilidad.' }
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
    form: { en: 'Property report {id} · {address}', es: 'Informe de propiedad {id} · {address}' },
    sweep: { en: '{days} days without enquiries · report {id} · {address}', es: '{days} días sin contactos · informe {id} · {address}' }
  },
  greeting: { en: 'Hi {name},', es: 'Hola, {name}:' },
  intro: {
    form: { en: 'Here is the report you requested for <b>{id}</b> ({address}). It is attached as an interactive HTML file: open it in any browser and save it as PDF to share it with the owner.',
            es: 'Te enviamos el informe que solicitaste de <b>{id}</b> ({address}). Va adjunto como HTML interactivo: ábrelo en cualquier navegador y guárdalo como PDF para compartirlo con el propietario.' },
    sweep: { en: '<b>{id}</b> ({address}) has gone <b>{days} days without a new enquiry</b>. We have prepared a report so you can review the situation with the owner before it goes stale.',
             es: '<b>{id}</b> ({address}) lleva <b>{days} días sin un contacto nuevo</b>. Hemos preparado un informe para que puedas revisar la situación con el propietario antes de que se estanque.' }
  },
  priceLine: { en: 'Price: <b>{tier}</b> ({sign}{pct}% vs a market reference of {ref} €/m², confidence {conf}).',
               es: 'Precio: <b>{tier}</b> ({sign}{pct}% frente a una referencia de mercado de {ref} €/m², confianza {conf}).' },
  notPublished: { en: 'The price analysis is not included this time: {reason}. Everything else in the report is up to date.',
                  es: 'Esta vez el informe no incluye el análisis de precio: {reason}. El resto del informe está actualizado.' },
  closing: { en: 'Questions or something that looks wrong? Reply to this e-mail or write to {support}.<br>{team}',
             es: '¿Dudas o algo que no cuadra? Responde a este correo o escribe a {support}.<br>{team}' },
  testBanner: { en: 'TEST MODE · original recipients: {to} · cc: {cc}', es: 'MODO PRUEBA · destinatarios originales: {to} · cc: {cc}' }
};
