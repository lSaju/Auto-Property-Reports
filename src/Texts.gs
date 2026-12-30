/**
 * TEXTS (English / Spanish)
 * ---------------------------------------------------------------------------
 * Everything the report and the e-mails say lives here, so wording can be reviewed in one place.
 * {placeholders} are filled with fill_(). Each section of the report has a short headline and a
 * paragraph chosen by rules (criteria) from the property's figures.
 */

var LEAD_SOURCES = {
  PORTAL_A: { en: 'Portal A (main portal)', es: 'Portal A (portal principal)' },
  PORTAL_B: { en: 'Portal B', es: 'Portal B' },
  PORTAL_C: { en: 'Portal C', es: 'Portal C' },
  WEBSITE: { en: 'Our website', es: 'Nuestra web' },
  OTHER: { en: 'Other channels (phone, signage, referrals)', es: 'Otros canales (teléfono, cartel, recomendaciones)' }
};

var PACKAGES = {
  regular: { en: 'standard listing', es: 'anuncio básico' },
  featured: { en: 'featured listing', es: 'anuncio destacado' },
  top: { en: 'premium listing', es: 'anuncio preferente' },
  top_plus: { en: 'premium listing with maximum visibility', es: 'anuncio preferente de máxima visibilidad' }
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
    advice: { en: 'The asking price is {pct} % below comparable homes. It should attract buyers quickly; it is worth confirming together that the price is not leaving money on the table.',
              es: 'El precio está un {pct} % por debajo de viviendas comparables. Debería atraer compradores rápido; conviene confirmar juntos que no se está dejando dinero sobre la mesa.' } },
  { max: -0.07, key: 'below', color: '#56728f',
    label: { en: 'Below market', es: 'Por debajo del mercado' },
    advice: { en: 'The asking price is {pct} % below comparable homes. It should attract buyers, although it may leave some value unused: it is worth confirming together that it is intentional.',
              es: 'El precio está un {pct} % por debajo de viviendas comparables. Debería atraer compradores, aunque puede estar dejando margen sin aprovechar: conviene confirmar juntos que es intencionado.' } },
  { max: -0.02, key: 'slightly_below', color: '#8ea3b8',
    label: { en: 'Slightly below market', es: 'Ligeramente por debajo del mercado' },
    advice: { en: 'The asking price is {pct} % below the market price: competitive pricing.',
              es: 'El precio está un {pct} % por debajo del precio de mercado: un precio competitivo.' } },
  { max: 0.02, key: 'in_line', color: '#bdb6aa',
    label: { en: 'In line with the market', es: 'En línea con el mercado' },
    advice: { en: 'The asking price matches what comparable homes are asking. Visibility and presentation now make the difference.',
              es: 'El precio coincide con el de viviendas comparables. Ahora marcan la diferencia la visibilidad y la presentación.' } },
  { max: 0.07, key: 'slightly_above', color: '#d6c19c',
    label: { en: 'Slightly above market', es: 'Ligeramente por encima del mercado' },
    advice: { en: 'The asking price is {pct} % above the market price: still within the usual negotiation margin in the area.',
              es: 'El precio está un {pct} % por encima del precio de mercado: dentro del margen de negociación habitual de la zona.' } },
  { max: 0.12, key: 'above', color: '#c39d68',
    label: { en: 'Above market', es: 'Por encima del mercado' },
    advice: { en: 'The asking price is {pct} % above the market price. Buyers comparing similar homes tend to prioritise better-priced alternatives, so fewer enquiries are to be expected.',
              es: 'El precio está un {pct} % por encima del precio de mercado. Los compradores que comparan viviendas similares suelen priorizar alternativas mejor posicionadas, por lo que cabe esperar menos contactos.' } },
  { max: 0.20, key: 'clearly_above', color: '#a8763f',
    label: { en: 'Clearly above market', es: 'Claramente por encima del mercado' },
    advice: { en: 'The asking price is {pct} % above the market price. Lowering the price to {target} would place it {where}.',
              es: 'El precio está un {pct} % por encima del precio de mercado. Ajustarlo a {target} lo situaría {where}.' } },
  { max: 0.30, key: 'far_above', color: '#8a4f33',
    label: { en: 'Far above market', es: 'Muy por encima del mercado' },
    advice: { en: 'The asking price is {pct} % above the market price. At this level buyers comparing similar homes find clearly better-priced alternatives: we recommend reviewing it to around {target}, {where}.',
              es: 'El precio está un {pct} % por encima del precio de mercado. A este nivel, quien compara viviendas similares encuentra alternativas claramente mejor posicionadas: recomendamos revisarlo a unos {target}, {where}.' } },
  { max: Infinity, key: 'out_of_market', color: '#6a2d24',
    label: { en: 'Out of market', es: 'Fuera de mercado' },
    advice: { en: 'The asking price is {pct} % above the market price: the home is out of the market range and is unlikely to receive offers until the price is reviewed. A price around {target} would place it {where}.',
              es: 'El precio está un {pct} % por encima del precio de mercado: la vivienda está fuera de mercado y es poco probable que reciba ofertas hasta revisar el precio. Un precio en torno a {target} la situaría {where}.' } }
];

function priceTier_(deviation) {
  for (var i = 0; i < PRICE_TIERS.length; i++) if (deviation < PRICE_TIERS[i].max) return { index: i + 1, tier: PRICE_TIERS[i] };
  return { index: PRICE_TIERS.length, tier: PRICE_TIERS[PRICE_TIERS.length - 1] };
}

/** Labels of the HTML report (also embedded in the page for the language switch). */
var REPORT_UI = {
  en: {
    title: 'Market report', reportDate: 'Report date', agentLabel: 'Your agent', bedrooms: '{n#% bedroom|% bedrooms}', skip: 'Skip to the summary',
    print: 'Save as PDF', edit: 'Edit', editDone: 'Done', editPrompt: 'Edit key', editWrong: 'That key is not correct: the text was not unlocked.', edited: 'This copy includes text edited by the agent.', editedHidden: 'The agent’s edited texts are shown again when every similar home is selected: the price texts below follow the current selection.',
    editOn: 'Edit mode: select any paragraph to amend it before sharing. Changes are kept in this browser only.', reset: 'Restore original text',
    sumTitle: 'At a glance', sumSub: 'The three things worth knowing about the property today.',
    kpPrice: 'Price', kpInterest: 'Buyer interest', kpVisibility: 'Visibility', recTitle: 'Our recommendation',
    kpNotAssessed: 'Not assessed', kpEnquiries: '{n} enquiries', kpEnquiry: '1 enquiry', kpLast: 'The last one arrived {ago}.', agoToday: 'today', agoYesterday: 'yesterday', agoDays: '{d} days ago', kpIndicative: ' Indicative: few homes are selected.', kpNone: 'No enquiries yet.',
    kpPos: 'Position {rank} of {n}', kpSole: 'Sole agency', kpUnpublished: 'Not published', kpDiff: '{sign}{pct} % compared with the market price of similar homes.',
    s1: 'The property', s2: 'How visible is the listing?', s3: 'Who is interested?', s4: 'How does the price compare with the market?',
    s5: 'Which homes were compared?', s6: 'How long do homes take to sell?', s7: 'How is the listing performing online?', s8: 'What has your agent done?',
    d1: 'Key facts of the listing today.',
    d2: 'On the main property portal, several agencies can advertise the same home. The first listing receives most of the enquiries.', d2Sole: 'How the listing appears on the main property portal.', d2Unpublished: 'The home is not on the main property portal yet.',
    d3: 'Enquiries received since the home was published, and where buyers found it.', d3Unpublished: 'Enquiries received since the home joined our portfolio, and where buyers found it.',
    d4: 'We compare the asking price per square metre with similar homes nearby, for sale or recently withdrawn (usually sold).', d4Held: 'Why this report has no automatic price analysis.',
    d5: 'The similar homes behind the market price. The closest and most similar count more.', d5Held: 'Similar homes found nearby. They are not enough for a reliable market price, but they show what is competing with this home.',
    d5HeldLarge: 'Similar homes found nearby. A home this large is priced by its total budget, so they show what it competes with rather than a market price per m².',
    d6: 'How long similar homes stayed on the market, and how much below their asking price homes sell in this area.',
    d7: 'Weekly views and e-mail contacts on the main portal over the last {w#week|% weeks}.',
    d8: 'Commercial work recorded for this property.',
    kAsking: 'Asking price', kUnit: 'Price per m²', kDays: 'Days on the market', kDaysPortfolio: 'Days in our portfolio', kLeads: 'Enquiries', kLastLead: 'Days since last enquiry',
    kYour: 'Asking price per m²', kMarket: 'Market price per m²', kDiff: 'Difference', kTarget: 'Price within market range',
    rangeLine: 'The middle half of the similar homes (weighted by how similar they are) ask between {lo} and {hi} €/m². This estimate has {conf} reliability: it is based on {n#one similar home|% similar homes} nearby.',
    rangeOne: 'Only one similar home is selected ({lo} €/m²): with so few homes the figure is only indicative.',
    fewSelected: 'With fewer than {min} homes selected, the market price is only indicative (the report publishes a price from {min} similar homes).',
    selectSome: 'Select at least one similar home in section {sec} to see how the price compares with the market.',
    customNote: 'Custom selection: the price figures use {n} of the {all} similar homes of the report.', customNone: 'Custom selection: no similar home is selected, so there are no price figures.',
    fewAdvice: 'With {n#only one similar home|only % similar homes} selected the comparison is indicative, so we do not propose a price. Select at least {min} similar homes in section {sec} to see a recommendation.',
    fewPrice: 'Against {n#the only home selected|the % homes selected}, the asking price differs by {sign}{pct} %. It is an indicative figure.',
    fewPlan: 'Choose together at least {min} similar homes before deciding on the price.', customHomes: ' Now {n#one is selected|% are selected}: the market price uses only {n#that one|those}.',
    recalcDiff: ' ({sign}{pct} % against the {all} homes of the report)', recalcSame: ' (unchanged against the {all} homes of the report)',
    conf_high: 'high', conf_medium: 'medium', conf_low: 'low',
    ladderCap: 'Our listing appears in position {rank} of the {n} agencies advertising this home.', ladderFirst: 'Our listing appears first among the {n} agencies advertising this home.', ladderSole: 'Only our agency advertises this home.',
    scaleLow: 'Below market', scaleMid: 'In line', scaleHigh: 'Above market', scaleLowShort: 'Below', scaleHighShort: 'Above',
    simTitle: 'Price simulator', simHelp: 'Move the slider to see how a different asking price would compare with the market.', simPrice: 'Asking price', simPosition: 'Position',
    cSel: 'Use', cDist: 'Distance', cArea: 'm²', cRooms: 'Bed.', cPrice: 'Price €', cUnit: '€/m²', cAdj: '€/m² adjusted', cStatus: 'Status', cCond: 'Condition', cond_new: 'New', cond_good: 'Good', cond_renovate: 'To renovate', cWeight: 'Weight in the calculation', cScen: 'Scenario', fltLabel: 'Show homes',
    active: 'For sale', withdrawn: 'Withdrawn', open: 'View', openLabel: 'View listing: {p} €, {a} m²', recalc: '{n#% home selected|% homes selected} · market price {ref} €/m²',
    selectAll: 'Select all', selectNone: 'Clear selection',
    tableHint: 'Untick any home you do not consider comparable: the market price is recalculated instantly. “€/m² adjusted” brings each home’s price to the size and condition of this property: larger homes usually cost less per m², and homes to renovate less than those in good condition.',
    wViews: 'Views', wFav: 'Saved as favourite', wContacts: 'E-mail contacts', weekOf: 'Week of {date}',
    aViewings: 'Viewings', aExposes: 'Brochures sent', aLeads: 'Enquiries handled',
    t6Days: 'Time on the market (median)', t6DaysSub: '{n#% similar home|% similar homes} no longer advertised', daysUnit: 'days', t6Disc: 'Typical discount when selling', t6DiscSub: 'From {n#% recent sale|% recent sales} in the area',
    t6Homes: 'Similar homes', t6HomesSub: '{a} for sale · {w} withdrawn', t6HomesAll: 'all of them for sale', t6HomesGone: 'all of them withdrawn',
    gTitle: 'How to read this report', gSub: 'Short definitions of the terms used.',
    g: [['Price per m²', 'The asking price divided by the built area. It lets homes of different sizes be compared.'],
        ['Market price per m²', 'What similar homes nearby are asking, adjusted to the size and condition of this property. The closest and most similar homes count more.', 'price'],
        ['Market range', 'The middle half of similar homes by price per m², giving more weight to the most similar ones.', 'price'],
        ['Weight in the calculation', 'How much each home counts in the market price: closer, more similar and more recent homes count more.', 'price'],
        ['Reliability', 'How much the estimate can be trusted, depending on how many similar homes there are, how close they are and how similar their prices are. When it is low, we do not publish a price.'],
        ['Enquiry', 'A buyer who has contacted us about the home, by phone, e-mail or through a portal.'],
        ['Withdrawn home', 'A home that was for sale in the last six months and is no longer advertised, usually because it was sold.']],
    strengthsTitle: 'What is working well',
    posTitle: 'Your home among similar homes', posLine: 'At {price} €/m², your home asks more per m² than {k} of every 10 similar homes nearby (counting the most similar homes more).', posLineAll: 'At {price} €/m², your home asks more per m² than every similar home nearby.', posLineNone: 'At {price} €/m², your home asks less per m² than every similar home nearby.',
    posYou: 'Your home', posSim: 'Simulated price', posRange: 'Market range', posHomes: 'Similar homes', posMarket: 'Market price',
    sScen: 'What would happen at other prices?', dScen: 'Reference prices taken from the market, and what the evidence of the area says about each one.',
    scCurrent: 'Current price', scHigh: 'Upper market price', scTarget: 'Proposed price', scMarket: 'Market price', scQuick: 'Competitive price', scSim: 'Your simulation', scSimToo: ' · your simulation', scrollHint: 'Swipe sideways to see every column.',
    scPrice: 'Asking price', scVs: 'Versus market', scMore: 'Asks more than', scMoreV: '{k} of 10 similar', scMoreAll: 'all similar homes', scMoreNone: '0 of 10 similar', scTime: 'Typical time to sell', scFilter: 'Appears in searches up to', scNet: 'Likely sale price',
    scNoteHigh: '“Upper market price” is the highest price still close to the market: at most {cap} % above the market price, and never above the top of the market range.', scNoteTarget: '“Proposed price” is the one in our recommendation.', scNoteQuick: '“Competitive price” is 2–7 % below the market price.',
    scNote: '“Asks more than” counts the most similar homes more, like the market price.',
    scNoteTime: ' “Typical time to sell” comes from similar homes in the area withdrawn (usually sold) in the last six months, in two groups: asking within 5 % of the market price, and more than 10 % above it.', scNoteApprox: ' “≈” is an estimate for a price outside those two groups.',
    searchLine: 'Most buyers filter portals by maximum price. At {price} € the home only appears to buyers searching up to {band} € or more.',
    searchLower: ' At {below} € it would also appear to everyone searching up to {below} €.',
    abInLine: 'Within 5 % of the market price: days until withdrawn', abAbove: 'More than 10 % above it: days until withdrawn', abStill: 'Overpriced homes still for sale', abDaysSub: 'median of {n} homes no longer advertised, wider area', abStillSub: '{s} of {n#% home|% homes}',
    simFilter: 'Searches up to', simTime: 'Typical time to sell', simMore: 'Asks more than',
    mapTitle: 'Where are the similar homes?', mapNote: 'Your home is at the centre. Larger dots count more; filled dots are for sale, hollow ones were withdrawn (their position is approximate).', mapNoteTap: ' Tap a dot to see it, then tap it again to include or exclude it from the calculation.', mapNoteClick: ' Click a dot (or press Enter) to include or exclude it from the calculation.',
    mapExclude: 'Select again to exclude it', mapInclude: 'Select again to include it',
    mapScale: '{d} from your home', mapNoteView: 'Your home is at the centre. Larger dots count more; filled dots are for sale, hollow ones were withdrawn (their position is approximate).', mapNoteHeld: 'Your home is at the centre. Filled dots are for sale, hollow ones were withdrawn (their position is approximate).',
    cDays: 'Days listed', fltAll: 'All', fltActive: 'For sale', fltWithdrawn: 'Withdrawn', sortHint: 'Select a column heading to sort the table.',
    sPlan: 'Next steps', dPlan: 'What we propose, who takes care of it and when we will review it together.',
    whoOwner: 'Your decision', whoAgency: 'Our work', whoBoth: 'Together', contact: 'Contact',
    faqTitle: 'Frequently asked questions', faqSub: 'What owners usually ask us about this report.',
    faq: [['Where do these figures come from?', 'From the listings of similar homes in the area, for sale or withdrawn in the last six months, across all the main portals (a home advertised several times counts once), and from recent sales in the area. It is a market study, not a formal valuation.'],
          ['Why compare with asking prices and not with what a neighbour sold for?', 'A single sale can be exceptional. We weigh many similar homes, giving more weight to the closest and most similar, and adjust each one to the size and condition of your home. If you do not consider a home comparable, untick it and the market price is recalculated.'],
          ['Does lowering the price mean losing money?', 'What counts is the final sale price. Homes priced above the market take longer to sell and usually close further below their asking price; a price in line with the market brings more viewings and gives a stronger negotiating position (more than one interested buyer).', 'cut'],
          ['Why do the days without enquiries matter?', 'Most enquiries arrive in the first weeks. When a listing goes weeks without new interest, active buyers have already seen it and discarded it: that is the moment to review price, presentation or visibility.', 'days'],
          ['Can I try other prices?', 'Yes. The price simulator in section {sim} shows how any price would compare with the market and which buyer searches it would appear in.{time}', 'sim'],
          ['What happens now?', 'Your agent will go through this report with you, agree the next steps and update it on the next review date.']],
    notPublished: 'This report has no automatic price analysis: {reason}. Your agent can prepare a personalised valuation.', faqTime: ' The scenarios table also shows how long similar homes priced like that took to sell.',
    faqNoPrice: [['Where do these figures come from?', 'From the listings of similar homes in the area, for sale or withdrawn in the last six months, across all the main portals (a home advertised several times counts once), and from recent sales in the area. It is a market study, not a formal valuation.'],
          ['Why is there no price analysis?', 'Because {reason}. Rather than publish a doubtful figure, your agent will prepare a personalised valuation.'],
          ['Why do the days without enquiries matter?', 'Most enquiries arrive in the first weeks. When a listing goes weeks without new interest, active buyers have already seen it: that is the moment to review the presentation and visibility.', 'days'],
          ['What happens now?', 'Your agent will go through this report with you, agree the next steps and update it on the next review date.']],
    footer: 'Prepared by the {team} of {company} with market data available on {date}. Figures are indicative and do not constitute a formal valuation.'
  },
  es: {
    title: 'Informe de mercado', reportDate: 'Fecha del informe', agentLabel: 'Su agente', bedrooms: '{n#% dormitorio|% dormitorios}', skip: 'Ir al resumen',
    print: 'Guardar en PDF', edit: 'Editar', editDone: 'Hecho', editPrompt: 'Clave de edición', editWrong: 'La clave no es correcta: el texto no se ha desbloqueado.', edited: 'Esta copia incluye textos editados por el agente.', editedHidden: 'Los textos editados por el agente vuelven a mostrarse con todas las viviendas similares seleccionadas: los textos de precio siguen ahora la selección actual.',
    editOn: 'Modo edición: seleccione cualquier párrafo para ajustarlo antes de compartirlo. Los cambios solo se guardan en este navegador.', reset: 'Restaurar el texto original',
    sumTitle: 'En resumen', sumSub: 'Lo más importante de la propiedad hoy, en tres puntos.',
    kpPrice: 'Precio', kpInterest: 'Interés de compradores', kpVisibility: 'Visibilidad', recTitle: 'Nuestra recomendación',
    kpNotAssessed: 'Sin valorar', kpEnquiries: '{n} contactos', kpEnquiry: '1 contacto', kpLast: 'El último llegó {ago}.', agoToday: 'hoy', agoYesterday: 'ayer', agoDays: 'hace {d} días', kpIndicative: ' Orientativo: hay pocas viviendas seleccionadas.', kpNone: 'Todavía no hay contactos.',
    kpPos: 'Posición {rank} de {n}', kpSole: 'Única agencia', kpUnpublished: 'No publicada', kpDiff: '{sign}{pct} % respecto al precio de mercado de viviendas similares.',
    s1: 'La propiedad', s2: '¿Qué visibilidad tiene el anuncio?', s3: '¿Quién está interesado?', s4: '¿Cómo está el precio frente al mercado?',
    s5: '¿Con qué viviendas se ha comparado?', s6: '¿Cuánto tardan en venderse las viviendas?', s7: '¿Cómo funciona el anuncio en internet?', s8: '¿Qué ha hecho su agente?',
    d1: 'Datos principales del anuncio a día de hoy.',
    d2: 'En el portal inmobiliario principal, varias agencias pueden anunciar la misma vivienda. El primer anuncio recibe la mayoría de los contactos.', d2Sole: 'Cómo aparece el anuncio en el portal inmobiliario principal.', d2Unpublished: 'La vivienda todavía no está en el portal inmobiliario principal.',
    d3: 'Contactos recibidos desde que se publicó la vivienda y dónde la encontraron los compradores.', d3Unpublished: 'Contactos recibidos desde que la vivienda entró en nuestra cartera y dónde la encontraron los compradores.',
    d4: 'Comparamos el precio por metro cuadrado con viviendas similares de la zona, en venta o retiradas recientemente (normalmente vendidas).', d4Held: 'Por qué este informe no incluye un análisis automático de precio.',
    d5: 'Las viviendas similares con las que se calcula el precio de mercado. Las más cercanas y parecidas cuentan más.', d5Held: 'Viviendas similares encontradas en la zona. No bastan para un precio de mercado fiable, pero muestran con qué compite la vivienda.',
    d5HeldLarge: 'Viviendas similares encontradas en la zona. Una vivienda tan grande se valora por su presupuesto total, así que muestran con qué compite, no un precio de mercado por m².',
    d6: 'Cuánto tiempo estuvieron a la venta las viviendas similares y cuánto por debajo del precio pedido se venden en la zona.',
    d7: 'Visualizaciones semanales del anuncio y contactos por e-mail en el portal principal durante {w#la última semana|las últimas % semanas}.',
    d8: 'Trabajo comercial registrado para esta propiedad.',
    kAsking: 'Precio pedido', kUnit: 'Precio por m²', kDays: 'Días a la venta', kDaysPortfolio: 'Días en nuestra cartera', kLeads: 'Contactos', kLastLead: 'Días sin contactos',
    kYour: 'Precio pedido por m²', kMarket: 'Precio de mercado por m²', kDiff: 'Diferencia', kTarget: 'Precio dentro del mercado',
    rangeLine: 'La mitad central de las viviendas similares (ponderadas por parecido) pide entre {lo} y {hi} €/m². La fiabilidad de esta estimación es {conf}: se basa en {n#una vivienda similar|% viviendas similares} de la zona.',
    rangeOne: 'Solo hay una vivienda similar seleccionada ({lo} €/m²): con tan pocas viviendas la cifra es solo orientativa.',
    fewSelected: 'Con menos de {min} viviendas seleccionadas, el precio de mercado es solo orientativo (el informe publica un precio a partir de {min} viviendas similares).',
    selectSome: 'Seleccione al menos una vivienda similar en la sección {sec} para ver cómo está el precio frente al mercado.',
    customNote: 'Selección personalizada: las cifras de precio usan {n} de las {all} viviendas similares del informe.', customNone: 'Selección personalizada: no hay ninguna vivienda similar seleccionada, así que no hay cifras de precio.',
    fewAdvice: 'Con {n#una sola vivienda similar seleccionada|solo % viviendas similares seleccionadas} la comparación es orientativa, así que no proponemos un precio. Seleccione al menos {min} viviendas similares en la sección {sec} para ver una recomendación.',
    fewPrice: 'Frente a {n#la única vivienda seleccionada|las % viviendas seleccionadas}, el precio pedido se diferencia en un {sign}{pct} %. Es una cifra orientativa.',
    fewPlan: 'Elegir juntos al menos {min} viviendas similares antes de decidir sobre el precio.', customHomes: ' Ahora {n#hay una seleccionada|hay % seleccionadas}: el precio de mercado usa solo {n#esa|esas}.',
    recalcDiff: ' ({sign}{pct} % frente a las {all} viviendas del informe)', recalcSame: ' (sin cambios frente a las {all} viviendas del informe)',
    conf_high: 'alta', conf_medium: 'media', conf_low: 'baja',
    ladderCap: 'Nuestro anuncio aparece en la posición {rank} de las {n} agencias que anuncian esta vivienda.', ladderFirst: 'Nuestro anuncio aparece en primera posición entre las {n} agencias que anuncian esta vivienda.', ladderSole: 'Solo nuestra agencia anuncia esta vivienda.',
    scaleLow: 'Bajo mercado', scaleMid: 'En línea', scaleHigh: 'Sobre mercado', scaleLowShort: 'Debajo', scaleHighShort: 'Encima',
    simTitle: 'Simulador de precio', simHelp: 'Mueva el control para ver cómo quedaría otro precio frente al mercado.', simPrice: 'Precio pedido', simPosition: 'Posición',
    cSel: 'Usar', cDist: 'Distancia', cArea: 'm²', cRooms: 'Dorm.', cPrice: 'Precio €', cUnit: '€/m²', cAdj: '€/m² ajustado', cStatus: 'Situación', cCond: 'Estado', cond_new: 'Nueva', cond_good: 'Bueno', cond_renovate: 'A reformar', cWeight: 'Peso en el cálculo', cScen: 'Escenario', fltLabel: 'Mostrar viviendas',
    active: 'En venta', withdrawn: 'Retirada', open: 'Ver', openLabel: 'Ver anuncio: {p} €, {a} m²', recalc: '{n#% vivienda seleccionada|% viviendas seleccionadas} · precio de mercado {ref} €/m²',
    selectAll: 'Seleccionar todas', selectNone: 'Quitar selección',
    tableHint: 'Desmarque cualquier vivienda que no considere comparable: el precio de mercado se recalcula al instante. «€/m² ajustado» lleva el precio de cada vivienda a la superficie y el estado de esta propiedad: las viviendas grandes suelen costar menos por m², y las que hay que reformar menos que las que están en buen estado.',
    wViews: 'Visualizaciones', wFav: 'Guardada en favoritos', wContacts: 'Contactos por e-mail', weekOf: 'Semana del {date}',
    aViewings: 'Visitas presenciales', aExposes: 'Dosieres enviados', aLeads: 'Contactos atendidos',
    t6Days: 'Días a la venta (mediana)', t6DaysSub: '{n#% vivienda similar que ya no se anuncia|% viviendas similares que ya no se anuncian}', daysUnit: 'días', t6Disc: 'Descuento habitual al vender', t6DiscSub: 'Según {n#% venta reciente|% ventas recientes} en la zona',
    t6Homes: 'Viviendas similares', t6HomesSub: '{a} en venta · {w#% retirada|% retiradas}', t6HomesAll: 'todas en venta', t6HomesGone: 'todas retiradas',
    gTitle: 'Cómo leer este informe', gSub: 'Definiciones breves de los términos utilizados.',
    g: [['Precio por m²', 'El precio pedido dividido entre la superficie construida. Permite comparar viviendas de distinto tamaño.'],
        ['Precio de mercado por m²', 'Lo que piden viviendas similares de la zona, ajustado a la superficie y el estado de esta propiedad. Las más cercanas y parecidas cuentan más.', 'price'],
        ['Rango de mercado', 'La mitad central de las viviendas similares por precio por m², dando más peso a las más parecidas.', 'price'],
        ['Peso en el cálculo', 'Cuánto cuenta cada vivienda en el precio de mercado: las más cercanas, parecidas y recientes cuentan más.', 'price'],
        ['Fiabilidad', 'Cuánto podemos confiar en la estimación, según cuántas viviendas similares hay, lo cerca que están y lo parecidos que son sus precios. Si es baja, no publicamos un precio.'],
        ['Contacto', 'Un comprador que se ha interesado por la vivienda, por teléfono, e-mail o a través de un portal.'],
        ['Vivienda retirada', 'Una vivienda que estuvo a la venta en los últimos seis meses y ya no se anuncia, normalmente porque se vendió.']],
    strengthsTitle: 'Lo que funciona bien',
    posTitle: 'Su vivienda entre las similares', posLine: 'Con {price} €/m², su vivienda pide más por m² que {k} de cada 10 viviendas similares de la zona (las más parecidas cuentan más).', posLineAll: 'Con {price} €/m², su vivienda pide más por m² que todas las viviendas similares de la zona.', posLineNone: 'Con {price} €/m², su vivienda pide menos por m² que todas las viviendas similares de la zona.',
    posYou: 'Su vivienda', posSim: 'Precio simulado', posRange: 'Rango de mercado', posHomes: 'Viviendas similares', posMarket: 'Precio de mercado',
    sScen: '¿Qué pasaría con otros precios?', dScen: 'Precios de referencia obtenidos del mercado y lo que dice la evidencia de la zona sobre cada uno.',
    scCurrent: 'Precio actual', scHigh: 'Parte alta del mercado', scTarget: 'Precio propuesto', scMarket: 'Precio de mercado', scQuick: 'Precio competitivo', scSim: 'Su simulación', scSimToo: ' · su simulación', scrollHint: 'Deslice en horizontal para ver todas las columnas.',
    scPrice: 'Precio pedido', scVs: 'Frente al mercado', scMore: 'Pide más que', scMoreV: '{k} de cada 10', scMoreAll: 'todas las similares', scMoreNone: '0 de cada 10', scTime: 'Tiempo habitual de venta', scFilter: 'Aparece en búsquedas hasta', scNet: 'Precio final probable',
    scNoteHigh: '«Parte alta del mercado» es el precio más alto que sigue cerca del mercado: como mucho un {cap} % por encima del precio de mercado y nunca por encima del límite superior del rango de mercado.', scNoteTarget: '«Precio propuesto» es el de nuestra recomendación.', scNoteQuick: '«Precio competitivo» queda entre un 2 % y un 7 % por debajo del precio de mercado.',
    scNote: '«Pide más que» da más peso a las viviendas más parecidas, igual que el precio de mercado.',
    scNoteTime: ' «Tiempo habitual de venta» sale de las viviendas similares de la zona retiradas (normalmente vendidas) en los últimos seis meses, en dos grupos: las que pedían como mucho un 5 % más o menos que el precio de mercado y las que pedían más de un 10 % por encima.', scNoteApprox: ' «≈» es una estimación para un precio fuera de esos dos grupos.',
    searchLine: 'La mayoría de los compradores filtra los portales por precio máximo. Con {price} € la vivienda solo la ven quienes buscan hasta {band} € o más.',
    searchLower: ' Con {below} € la verían también quienes buscan hasta {below} €.',
    abInLine: 'A menos de un 5 % del precio de mercado: días hasta retirarse', abAbove: 'Más de un 10 % por encima: días hasta retirarse', abStill: 'Sobrevaloradas aún en venta', abDaysSub: 'mediana de {n} viviendas ya retiradas, zona amplia', abStillSub: '{s} de {n#% vivienda|% viviendas}',
    simFilter: 'Búsquedas hasta', simTime: 'Tiempo habitual de venta', simMore: 'Pide más que',
    mapTitle: '¿Dónde están las viviendas similares?', mapNote: 'Su vivienda está en el centro. Los puntos más grandes cuentan más; los rellenos están en venta y los vacíos son viviendas retiradas (su posición es aproximada).', mapNoteTap: ' Toque un punto para verlo y vuelva a tocarlo para incluirlo o excluirlo del cálculo.', mapNoteClick: ' Haga clic en un punto (o pulse Intro) para incluirlo o excluirlo del cálculo.',
    mapExclude: 'Vuelva a seleccionarla para excluirla', mapInclude: 'Vuelva a seleccionarla para incluirla',
    mapScale: '{d} desde su vivienda', mapNoteHeld: 'Su vivienda está en el centro. Los puntos rellenos están en venta y los vacíos son viviendas retiradas (su posición es aproximada).', mapNoteView: 'Su vivienda está en el centro. Los puntos más grandes cuentan más; los rellenos están en venta y los vacíos son viviendas retiradas (su posición es aproximada).',
    cDays: 'Días publicada', fltAll: 'Todas', fltActive: 'En venta', fltWithdrawn: 'Retiradas', sortHint: 'Seleccione el título de una columna para ordenar la tabla.',
    sPlan: 'Próximos pasos', dPlan: 'Lo que proponemos, quién se encarga y cuándo lo revisaremos juntos.',
    whoOwner: 'Decisión suya', whoAgency: 'Lo hacemos nosotros', whoBoth: 'Juntos', contact: 'Contacto',
    faqTitle: 'Preguntas frecuentes', faqSub: 'Lo que suelen preguntarnos los propietarios sobre este informe.',
    faq: [['¿De dónde salen estas cifras?', 'De los anuncios de viviendas similares de la zona, en venta o retirados en los últimos seis meses, en todos los portales principales (una vivienda anunciada varias veces cuenta una sola vez), y de las ventas recientes de la zona. Es un estudio de mercado, no una tasación.'],
          ['¿Por qué se compara con precios de oferta y no con lo que vendió un vecino?', 'Una venta aislada puede ser excepcional. Ponderamos muchas viviendas similares, damos más peso a las más cercanas y parecidas, y ajustamos cada una a la superficie y el estado de su vivienda. Si alguna no le parece comparable, desmárquela y el precio de mercado se recalcula.'],
          ['¿Bajar el precio significa perder dinero?', 'Lo que cuenta es el precio final de venta. Las viviendas que salen por encima del mercado tardan más en venderse y suelen cerrarse con un descuento mayor sobre su precio; un precio en línea con el mercado atrae más visitas presenciales y da una posición negociadora más fuerte (más de un comprador interesado).', 'cut'],
          ['¿Por qué importan los días sin contactos?', 'La mayoría de los contactos llega en las primeras semanas. Cuando un anuncio pasa semanas sin interés nuevo, los compradores activos ya lo han visto y descartado: es el momento de revisar precio, presentación o visibilidad.', 'days'],
          ['¿Puedo probar otros precios?', 'Sí. El simulador de precio de la sección {sim} muestra cómo quedaría cualquier precio frente al mercado y en qué búsquedas de compradores aparecería.{time}', 'sim'],
          ['¿Qué pasa ahora?', 'Su agente revisará este informe con usted, acordarán los próximos pasos y lo actualizaremos en la fecha de la próxima revisión.']],
    notPublished: 'Este informe no incluye un análisis automático de precio: {reason}. Su agente puede preparar una valoración personalizada.', faqTime: ' La tabla de escenarios muestra además cuánto tardaron en venderse viviendas similares con ese precio.',
    faqNoPrice: [['¿De dónde salen estas cifras?', 'De los anuncios de viviendas similares de la zona, en venta o retirados en los últimos seis meses, en todos los portales principales (una vivienda anunciada varias veces cuenta una sola vez), y de las ventas recientes de la zona. Es un estudio de mercado, no una tasación.'],
          ['¿Por qué no hay análisis de precio?', 'Porque {reason}. En lugar de publicar una cifra dudosa, su agente preparará una valoración personalizada.'],
          ['¿Por qué importan los días sin contactos?', 'La mayoría de los contactos llega en las primeras semanas. Cuando un anuncio pasa semanas sin interés nuevo, los compradores activos ya lo han visto: es el momento de revisar la presentación y la visibilidad.', 'days'],
          ['¿Qué pasa ahora?', 'Su agente revisará este informe con usted, acordarán los próximos pasos y lo actualizaremos en la fecha de la próxima revisión.']],
    footer: 'Elaborado por el {team} de {company} con los datos de mercado disponibles el {date}. Las cifras son orientativas y no constituyen una tasación.'
  }
};

/** Recommendation shown in the summary: the first rule that applies wins. */
var RECOMMENDATIONS = {
  noPriceLarge: { en: 'The price of a home this size is not assessed automatically ({reason}). We suggest a personalised valuation with your agent.',
                  es: 'El precio de una vivienda de este tamaño no se valora de forma automática ({reason}). Proponemos una valoración personalizada con su agente.' },
  noPriceUnpublishedLarge: { en: 'We suggest publishing the listing on the main portal so buyers searching online can find it, and preparing a personalised valuation with your agent: the price of a home this size is not assessed automatically ({reason}).',
                             es: 'Proponemos publicar el anuncio en el portal principal para que lo encuentren los compradores que buscan online, y preparar con su agente una valoración personalizada: el precio de una vivienda de este tamaño no se valora de forma automática ({reason}).' },
  noPrice: { en: 'The price cannot be assessed automatically this time ({reason}). We suggest a personalised valuation with your agent.',
             es: 'Esta vez el precio no se puede valorar de forma automática ({reason}). Proponemos una valoración personalizada con su agente.' },
  noPriceUnpublished: { en: 'We suggest publishing the listing on the main portal so buyers searching online can find it, and preparing a personalised valuation with your agent: the price cannot be assessed automatically this time ({reason}).',
                        es: 'Proponemos publicar el anuncio en el portal principal para que lo encuentren los compradores que buscan online, y preparar con su agente una valoración personalizada: esta vez el precio no se puede valorar de forma automática ({reason}).' },
  reviewPrice: { en: 'We suggest lowering the asking price. At around {target}, the home would sit {where}.',
                 es: 'Proponemos bajar el precio de venta. En torno a {target} la vivienda quedaría {where}.' },
  reviewSilent: { en: 'There have been no enquiries for {days} days and the price is {pct} % above similar homes. We recommend adjusting it towards {target}.',
                  es: 'No hay contactos desde hace {days} días y el precio está un {pct} % por encima de viviendas similares. Recomendamos ajustarlo hacia {target}.' },
  watchPrice: { en: 'The price is {pct} % above similar homes, so fewer enquiries are to be expected. If no new enquiries arrive before the next review, an adjustment towards {target} would help.',
                es: 'El precio está un {pct} % por encima de viviendas similares, por lo que cabe esperar menos contactos. Si no llegan contactos nuevos antes de la próxima revisión, un ajuste hacia {target} ayudaría.' },
  slightlyAbove: { en: 'The price is {pct} % above similar homes, within the usual negotiation margin. We suggest keeping it, following up the latest enquiries and reviewing it together on {date}.',
                   es: 'El precio está un {pct} % por encima de viviendas similares, dentro del margen habitual de negociación. Proponemos mantenerlo, hacer seguimiento de los últimos contactos y revisarlo juntos el {date}.' },
  slightlyAboveNoMargin: { en: 'The price is {pct} % above similar homes: a little high, but close to the market. We suggest keeping it, following up the latest enquiries and reviewing it together on {date}.',
                           es: 'El precio está un {pct} % por encima de viviendas similares: algo alto, pero cerca del mercado. Proponemos mantenerlo, hacer seguimiento de los últimos contactos y revisarlo juntos el {date}.' },
  slightlyAboveWide: { en: 'The price is {pct} % above similar homes, a little more than the usual negotiation margin in the area ({margin} %). We suggest keeping it for now and reviewing it together on {date}: if enquiries do not pick up, a move towards the market price will help.',
                       es: 'El precio está un {pct} % por encima de viviendas similares, algo más que el margen de negociación habitual de la zona ({margin} %). Proponemos mantenerlo de momento y revisarlo juntos el {date}: si los contactos no se animan, acercarlo al precio de mercado ayudará.' },
  publishReview: { en: 'We suggest publishing the listing on the main portal: today it is invisible to most buyers searching online. The price is {pct} % above similar homes: at around {target} it would sit {where}.',
                   es: 'Proponemos publicar el anuncio en el portal principal: hoy es invisible para la mayoría de compradores que buscan online. El precio está un {pct} % por encima de viviendas similares: en torno a {target} quedaría {where}.' },
  publish: { en: 'We suggest publishing the listing on the main portal: today it is invisible to most buyers searching online. The price is {pos} similar homes ({sign}{pct} %).',
             es: 'Proponemos publicar el anuncio en el portal principal: hoy es invisible para la mayoría de compradores que buscan online. El precio está {pos} viviendas similares ({sign}{pct} %).' },
  belowMarketQuiet: { en: 'The price is {pct} % below similar homes, and even so interest is low. We suggest reviewing the presentation and visibility first, and checking together that the similar homes really compare with this one.',
                      es: 'El precio está un {pct} % por debajo de viviendas similares y, aun así, el interés es bajo. Proponemos revisar primero la presentación y la visibilidad, y comprobar juntos que las viviendas similares son de verdad comparables.' },
  belowMarketQuietVisOk: { en: 'The price is {pct} % below similar homes, and even so interest is low. We suggest reviewing the presentation first, and checking together that the similar homes really compare with this one.',
                           es: 'El precio está un {pct} % por debajo de viviendas similares y, aun así, el interés es bajo. Proponemos revisar primero la presentación, y comprobar juntos que las viviendas similares son de verdad comparables.' },
  belowMarket: { en: 'The price is {pct} % below similar homes. We suggest confirming together that this is intentional: at around {market} it would still be in line with the market.',
                 es: 'El precio está un {pct} % por debajo de viviendas similares. Conviene confirmar juntos que es intencionado: en torno a {market} seguiría en línea con el mercado.' },
  visibility: { en: 'The price is {near} ({sign}{pct} %). To receive more enquiries, our listing needs to appear above the other agencies’ listings of the same home on the main portal: today another agency appears first.',
                es: 'El precio está {near} ({sign}{pct} %). Para recibir más contactos, proponemos que nuestro anuncio aparezca por delante de los de otras agencias para la misma vivienda en el portal principal: hoy aparece primero otra agencia.' },
  presentation: { en: 'The price is {near} ({sign}{pct} %), but there have been no enquiries for {days} days. We suggest refreshing the presentation: photos, description and how the listing is promoted.',
                  es: 'El precio está {near} ({sign}{pct} %), pero no hay contactos desde hace {days} días. Proponemos renovar la presentación: fotos, descripción y cómo se promociona el anuncio.' },
  presentationTop: { en: 'The price is {near} ({sign}{pct} %), but there have been no enquiries for {days} days. We suggest refreshing the presentation: photos and description (the listing already has a premium package).',
                     es: 'El precio está {near} ({sign}{pct} %), pero no hay contactos desde hace {days} días. Proponemos renovar la presentación: fotos y descripción (el anuncio ya tiene un paquete preferente).' },
  refresh: { en: ' Online views have fallen {p} % in four weeks, so we also suggest refreshing the presentation.', es: ' Las visualizaciones han bajado un {p} % en cuatro semanas, así que proponemos también renovar la presentación.' },
  keepRefresh: { en: 'The home is well positioned on price ({sign}{pct} %) and visibility, but online views have fallen {p} % in four weeks. We suggest keeping the price and refreshing the presentation.',
                 es: 'La vivienda está bien posicionada en precio ({sign}{pct} %) y visibilidad, pero las visualizaciones han bajado un {p} % en cuatro semanas. Proponemos mantener el precio y renovar la presentación.' },
  keep: { en: 'The home is well positioned on price ({sign}{pct} %) and visibility. We suggest keeping the current strategy and following up the latest enquiries.',
          es: 'La vivienda está bien posicionada en precio ({sign}{pct} %) y visibilidad. Proponemos mantener la estrategia actual y hacer seguimiento de los últimos contactos.' },
  staged: { en: ' It is a large step: it can also be taken in two stages that we agree together.', es: ' Es un paso grande: también puede darse en dos fases que acordemos juntos.' },
  cut: { en: '{diff} € less, −{pct} %', es: '{diff} € menos, −{pct} %' },
  where: { upper: { en: 'in the upper part of the market range', es: 'en la parte alta del rango de mercado' },
           closer: { en: 'closer to the market price', es: 'más cerca del precio de mercado' },
           inLine: { en: 'in line with the market price', es: 'en línea con el precio de mercado' } },
  near: { en: ['clearly below the market', 'below the market', 'slightly below the market', 'in line with the market', 'slightly above the market'],
          es: ['claramente por debajo del mercado', 'por debajo del mercado', 'ligeramente por debajo del mercado', 'en línea con el mercado', 'ligeramente por encima del mercado'] },
  posBelow: { en: 'below', es: 'por debajo de' }, posInLine: { en: 'in line with', es: 'en línea con' }, posAbove: { en: 'above', es: 'por encima de' }
};

/** Section paragraphs. Each function receives the report model and returns {headline, text}. */
var SECTION_TEXTS = {
  intro: {
    en: 'A {area} m² {type} in {district}, {town}, listed for {price} € ({unit} €/m²). It has been on the market for {days} days and has received {leads}.',
    es: '{type} de {area} m² en {district}, {town}, con un precio de {price} € ({unit} €/m²). Lleva {days} días a la venta y ha recibido {leads}.'
  },
  introUnpublished: {
    en: 'A {area} m² {type} in {district}, {town}, with an asking price of {price} € ({unit} €/m²). It joined our portfolio {days} days ago and has received {leads} so far.',
    es: '{type} de {area} m² en {district}, {town}, con un precio de {price} € ({unit} €/m²). Entró en nuestra cartera hace {days} días y ha recibido {leads} hasta ahora.'
  },
  visibility: {
    unpublished: { en: 'The property is not published on the main portal yet: it is invisible to most buyers searching online.',
                   es: 'La propiedad aún no está publicada en el portal principal: es invisible para la mayoría de compradores que buscan online.' },
    exclusive: { en: 'Our agency is the only one advertising this home, as a {package}. Buyers find a single, consistent listing.',
                 es: 'Somos la única agencia que anuncia esta vivienda, como {package}. Los compradores encuentran un único anuncio coherente.' },
    first: { en: '{agencies} agencies advertise this home and ours, a {package}, appears first, so it receives the bulk of the enquiries.',
             es: '{agencies} agencias anuncian esta vivienda y la nuestra, un {package}, aparece en primer lugar, por lo que recibe la mayoría de los contactos.' },
    behindMany: { en: '{agencies} agencies advertise this home. Ours is a {package}, but the listings of {ahead} other agencies appear above it: we are in position {rank} of {agencies}. Buyers who contact the first listing are served by another agency.',
                  es: '{agencies} agencias anuncian esta vivienda. La nuestra es un {package}, pero los anuncios de otras {ahead} agencias para la misma vivienda aparecen por delante: estamos en la posición {rank} de {agencies}. A los compradores que contactan con el primer anuncio los atiende otra agencia.' },
    behind: { en: '{agencies} agencies advertise this home. Ours is a {package}, but another agency’s listing of the same home appears above it: we are in position {rank} of {agencies}. Buyers who contact the first listing are served by another agency.',
              es: '{agencies} agencias anuncian esta vivienda. La nuestra es un {package}, pero el anuncio de otra agencia para la misma vivienda aparece por delante: estamos en la posición {rank} de {agencies}. A los compradores que contactan con el primer anuncio los atiende otra agencia.' }
  },
  leads: {
    none: { en: 'No enquiries yet.', es: 'Todavía no hay contactos.' },
    one: { en: '{leads}, from {source}. It arrived {ago}.', es: '{leads}, desde {source}. Llegó {ago}.' },
    tie: { en: '{leads}, mostly from {source} and {source2} ({top} % each). The last one arrived {ago}.',
           es: '{leads}, sobre todo desde {source} y {source2} (un {top} % cada uno). El último llegó {ago}.' },
    spread: { en: '{leads}, spread across {k} channels. The last one arrived {ago}.', es: '{leads}, repartidos entre {k} canales. El último llegó {ago}.' },
    some: { en: '{leads}, {top} % from {source}. The last one arrived {ago}.',
            es: '{leads}, el {top} % desde {source}. El último llegó {ago}.' },
    silentVisOk: { en: ' After {last} days without new enquiries, we recommend reviewing the price and the presentation.',
                   es: ' Tras {last} días sin contactos nuevos, recomendamos revisar el precio y la presentación.' },
    silentNoPriceVisOk: { en: ' After {last} days without new enquiries, we recommend reviewing the presentation.',
                          es: ' Tras {last} días sin contactos nuevos, recomendamos revisar la presentación.' },
    silentPriceOkVisOk: { en: ' After {last} days without new enquiries, and with the price close to the market, we recommend reviewing the presentation first.',
                          es: ' Tras {last} días sin contactos nuevos, y con el precio cerca del mercado, recomendamos revisar primero la presentación.' },
    silentPriceLow: { en: ' After {last} days without new enquiries, and with the price already below the market, we recommend reviewing the presentation and visibility first, and checking the comparables together.',
                      es: ' Tras {last} días sin contactos nuevos, y con el precio ya por debajo del mercado, recomendamos revisar primero la presentación y la visibilidad, y comprobar juntos las viviendas comparables.' },
    silentPriceLowVisOk: { en: ' After {last} days without new enquiries, and with the price already below the market, we recommend reviewing the presentation first, and checking the comparables together.',
                           es: ' Tras {last} días sin contactos nuevos, y con el precio ya por debajo del mercado, recomendamos revisar primero la presentación, y comprobar juntos las viviendas comparables.' },
    silent: { en: ' After {last} days without new enquiries, we recommend reviewing price, presentation and visibility.',
              es: ' Tras {last} días sin contactos nuevos, recomendamos revisar precio, presentación y visibilidad.' },
    silentNoPrice: { en: ' After {last} days without new enquiries, we recommend reviewing the presentation and visibility.',
                     es: ' Tras {last} días sin contactos nuevos, recomendamos revisar la presentación y la visibilidad.' },
    silentPriceOk: { en: ' After {last} days without new enquiries, and with the price close to the market, we recommend reviewing the presentation and visibility first.',
                     es: ' Tras {last} días sin contactos nuevos, y con el precio cerca del mercado, recomendamos revisar primero la presentación y la visibilidad.' }
  },
  priceBelowQuiet: {
    en: 'The asking price is {pct} % below comparable homes, and even so interest is low: before anything else, the presentation, the visibility and the comparables themselves are worth checking together.',
    es: 'El precio está un {pct} % por debajo de viviendas comparables y, aun así, el interés es bajo: antes que nada conviene revisar juntos la presentación, la visibilidad y las propias viviendas comparables.'
  },
  priceBelowQuietVisOk: {
    en: 'The asking price is {pct} % below comparable homes, and even so interest is low: before anything else, the presentation and the comparables themselves are worth checking together.',
    es: 'El precio está un {pct} % por debajo de viviendas comparables y, aun así, el interés es bajo: antes que nada conviene revisar juntos la presentación y las propias viviendas comparables.'
  },
  insideRange: {
    en: ' At {unit} €/m² it is still inside the market range ({lo}–{hi} €/m²), but in its upper part: buyers compare with the market price, the weighted centre of that range.',
    es: ' Con {unit} €/m² sigue dentro del rango de mercado ({lo}–{hi} €/m²), pero en su parte alta: los compradores comparan con el precio de mercado, el centro ponderado de ese rango.'
  },
  priceSlightlyNoMargin: {
    en: 'The asking price is {pct} % above the market price: a little high, but still close to what similar homes ask.',
    es: 'El precio está un {pct} % por encima del precio de mercado: algo alto, pero todavía cerca de lo que piden las viviendas similares.'
  },
  // How the similar homes split between for sale and withdrawn
  split: {
    both: { en: '{active} currently for sale and {withdrawn} withdrawn recently', es: '{active} a la venta actualmente y {withdrawn#% retirada|% retiradas} recientemente' },
    allActive: { en: 'all of them currently for sale', es: 'todas a la venta actualmente' },
    allWithdrawn: { en: 'all of them withdrawn recently', es: 'todas retiradas recientemente' }
  },
  priceSlightlyWide: {
    en: 'The asking price is {pct} % above the market price, a little more than the usual negotiation margin in the area ({margin} %): buyers will notice it when comparing.',
    es: 'El precio está un {pct} % por encima del precio de mercado, algo más que el margen de negociación habitual de la zona ({margin} %): los compradores lo notarán al comparar.'
  },
  comparables: {
    en: 'The market price is based on {n} similar homes within {radius}: {split}. When the same home was advertised on several portals it has been counted only once ({dup#% duplicate listing removed|% duplicate listings removed} among them).',
    es: 'El precio de mercado se basa en {n} viviendas similares en un radio de {radius}: {split}. Cuando una misma vivienda se anunciaba en varios portales, se ha contado una sola vez ({dup#% anuncio duplicado descartado|% anuncios duplicados descartados} entre ellas).'
  },
  comparablesWithheldLarge: {
    en: 'We found {n} similar homes within {radius}: {split} ({dup#% duplicate listing removed|% duplicate listings removed}). A home this large is priced by its total budget rather than per m², so these homes describe the supply in the area, not its price.',
    es: 'Hemos encontrado {n} viviendas similares en un radio de {radius}: {split} ({dup#% anuncio duplicado descartado|% anuncios duplicados descartados}). Una vivienda tan grande se valora por su presupuesto total y no por m²: estas viviendas orientan sobre la oferta de la zona, no sobre su precio.'
  },
  comparablesWithheld: {
    en: 'We found {n} similar homes within {radius}: {split} ({dup#% duplicate listing removed|% duplicate listings removed}). They are too few, too far or too different to publish a reliable market price.',
    es: 'Hemos encontrado {n} viviendas similares en un radio de {radius}: {split} ({dup#% anuncio duplicado descartado|% anuncios duplicados descartados}). Son pocas, están lejos o son demasiado distintas para publicar un precio de mercado fiable.'
  },
  withdrawn: {
    en: 'The similar homes already withdrawn (usually sold) had been listed for a median of {days} days. In {district}, homes typically closed {margin} % below their last asking price (median of {closings#% closing|% closings}).',
    es: 'Las viviendas similares ya retiradas (normalmente vendidas) estuvieron publicadas una mediana de {days} días. En {district}, las operaciones se cerraron normalmente un {margin} % por debajo del último precio publicado (mediana de {closings#% cierre|% cierres}).',
    noClosings: { en: 'The similar homes already withdrawn (usually sold) had been listed for a median of {days} days. There are not enough recent closings in {district} to show a negotiation margin.',
                  es: 'Las viviendas similares ya retiradas (normalmente vendidas) estuvieron publicadas una mediana de {days} días. No hay suficientes cierres recientes en {district} para mostrar un margen de negociación.' },
    noDays: { en: 'In {district}, homes typically closed {margin} % below their last asking price (median of {closings#% closing|% closings}).',
              es: 'En {district}, las operaciones se cerraron normalmente un {margin} % por debajo del último precio publicado (mediana de {closings#% cierre|% cierres}).' },
    nothing: { en: 'There are not enough withdrawn homes or recent closings in {district} to show how long homes take to sell.',
               es: 'No hay suficientes viviendas retiradas ni cierres recientes en {district} para mostrar cuánto tardan en venderse.' }
  },
  portal: {
    unpublished: { en: 'No portal activity: the property is not published.', es: 'Sin actividad en portales: la propiedad no está publicada.' },
    trend: { en: 'In the last four weeks the listing was viewed {views#once|% times}, {trend} the previous four weeks, and received {contacts#% e-mail contact|% e-mail contacts}.',
             es: 'En las últimas cuatro semanas el anuncio se vio {views#% vez|% veces}, {trend} que en las cuatro semanas anteriores, y recibió {contacts#% contacto|% contactos} por e-mail.' },
    trendNone: { en: 'In the last four weeks the listing was viewed {views#once|% times}, {trend} the previous four weeks, and received no e-mail contacts.',
                 es: 'En las últimas cuatro semanas el anuncio se vio {views#% vez|% veces}, {trend} que en las cuatro semanas anteriores, y no recibió ningún contacto por e-mail.' },
    more: { en: '{p} % more than in', es: 'un {p} % más' }, fewer: { en: '{p} % fewer than in', es: 'un {p} % menos' }, same: { en: 'about the same as in', es: 'casi igual' }
  },
  agent: {
    en: '{agent} is in charge of this property.', es: '{agent} se encarga de esta propiedad.',
    since: { en: ' Since it was listed: {items}.', es: ' Desde que se puso a la venta ha {items}.' },
    sinceUnpublished: { en: ' Since it joined our portfolio: {items}.', es: ' Desde que entró en nuestra cartera ha {items}.' },
    and: { en: ' and ', es: ' y ' },
    leads: { en: '{n#% buyer enquiry answered|% buyer enquiries answered}', es: 'atendido {n#% contacto de un comprador|% contactos de compradores}' },
    exposes: { en: '{n#% brochure sent|% brochures sent} to matching buyers', es: 'enviado {n#% dosier|% dosieres} a compradores con ese perfil' },
    viewings: { en: '{n#% viewing organised|% viewings organised}', es: 'organizado {n#% visita|% visitas}' }
  }
};

/** Owner-facing extras: strengths, next steps and the evidence on time to sell. */
var OWNER_TEXTS = {
  strengths: {
    exclusive: { en: 'Buyers find one single, consistent listing of the home.', es: 'Los compradores encuentran un único anuncio coherente de la vivienda.' },
    firstPosition: { en: 'With our listing in first place, most portal enquiries come to us.', es: 'Con nuestro anuncio en primer lugar, la mayoría de los contactos del portal nos llegan a nosotros.' },
    priceCompetitive: { en: 'The price is in line with similar homes or slightly below them, a strong argument for buyers.', es: 'El precio está en línea con el de viviendas similares o ligeramente por debajo, un argumento sólido para los compradores.' },
    recentInterest: { en: 'There is recent interest (the last enquiry arrived {ago}).', es: 'Hay interés reciente (el último contacto llegó {ago}).' },
    viewsUp: { en: 'Online views are up {p} % on the previous four weeks.', es: 'Las visualizaciones del anuncio han subido un {p} % frente a las cuatro semanas anteriores.' },
    viewings: { en: '{n} viewings have been organised so far.', es: 'Se han organizado {n} visitas presenciales hasta ahora.' },
    brochures: { en: '{n} brochures have been sent to buyers whose search matches the home.', es: 'Se han enviado {n} dosieres a compradores cuya búsqueda encaja con la vivienda.' }
  },
  plan: {
    valuation: { en: 'Prepare a personalised valuation: the price cannot be assessed automatically ({reason}).', es: 'Preparar una valoración personalizada: el precio no se puede valorar de forma automática ({reason}).' },
    priceReview: { en: 'Lower the asking price towards {target}, {where}.', es: 'Bajar el precio de venta hacia {target}, {where}.' },
    priceAdjust: { en: 'After {d} days without enquiries, adjust the asking price towards {target}.', es: 'Tras {d} días sin contactos, ajustar el precio de venta hacia {target}.' },
    priceWatch: { en: 'If no new enquiries arrive before {date}, adjust the asking price towards {target}.', es: 'Si no llegan contactos nuevos antes del {date}, ajustar el precio de venta hacia {target}.' },
    priceHold: { en: 'Keep the asking price for now: it is within the usual negotiation margin in the area.', es: 'Mantener el precio de momento: está dentro del margen de negociación habitual de la zona.' },
    priceHoldNoMargin: { en: 'Keep the asking price for now and review it on {date}: it is a little high, but close to the market.', es: 'Mantener el precio de momento y revisarlo el {date}: es algo alto, pero está cerca del mercado.' },
    priceHoldWide: { en: 'Keep the asking price for now and review it on {date}: it is a little above the usual negotiation margin in the area ({margin} %).', es: 'Mantener el precio de momento y revisarlo el {date}: está algo por encima del margen de negociación habitual de la zona ({margin} %).' },
    priceHoldSilent: { en: 'Keep the asking price for now; if there are still no enquiries on {date}, move it towards the market price.', es: 'Mantener el precio de momento; si el {date} sigue sin haber contactos, acercarlo al precio de mercado.' },
    priceConfirmQuiet: { en: 'Check together that the similar homes really compare with this one: even below the market, interest is low.', es: 'Comprobar juntos que las viviendas similares son de verdad comparables: incluso por debajo del mercado, el interés es bajo.' },
    priceConfirm: { en: 'Confirm that the price is intentional: it is below similar homes and could leave money on the table.', es: 'Confirmar que el precio es intencionado: está por debajo de viviendas similares y podría dejar dinero sobre la mesa.' },
    publish: { en: 'Publish the listing on the main portal so buyers searching online can find it.', es: 'Publicar el anuncio en el portal principal para que lo encuentren los compradores que buscan online.' },
    visibility: { en: 'Get our listing above the other agencies’ listings of the same home on the main portal: today another agency’s appears first.', es: 'Conseguir que nuestro anuncio aparezca por delante de los de otras agencias para la misma vivienda en el portal principal: hoy aparece primero el de otra agencia.' },
    presentation: { en: 'Refresh the presentation: new photos, a clearer description and a featured package on the main portal.', es: 'Renovar la presentación: fotos nuevas, una descripción más clara y un paquete destacado en el portal principal.' },
    presentationOnly: { en: 'Refresh the presentation: new photos and a clearer description.', es: 'Renovar la presentación: fotos nuevas y una descripción más clara.' },
    presentationTop: { en: 'Refresh the presentation: new photos and a clearer description (the listing already has a premium package).', es: 'Renovar la presentación: fotos nuevas y una descripción más clara (el anuncio ya tiene un paquete preferente).' },
    followUp: { en: 'Get back to {n#the buyer who has|the % buyers who have} shown interest whenever there is news.', es: 'Volver a contactar {n#al comprador que se ha interesado|a los % compradores que se han interesado} cuando haya novedades.' },
    review: { en: 'Review the results together on {date} with an updated report.', es: 'Revisar juntos los resultados el {date} con un informe actualizado.' }
  },
  absorption: {
    en: 'Looking at a wider group of similar homes in this area (not only the closest comparables), those asking within 5 % of the market price stopped being advertised (usually sold) after a median of {inDays} days; those asking more than 10 % above it took {abDays} days.',
    es: 'Si miramos un grupo más amplio de viviendas similares de esta zona (no solo las comparables más cercanas), las que pedían a menos de un 5 % del precio de mercado dejaron de anunciarse (normalmente vendidas) tras una mediana de {inDays} días; las que pedían más de un 10 % por encima tardaron {abDays} días.'
  },
  absorptionStill: {
    en: ' {still} % of those overpriced homes are still for sale, against {inStill} % of the ones within 5 % of the market price.',
    es: ' El {still} % de esas viviendas sobrevaloradas sigue a la venta, frente al {inStill} % de las que pedían a menos de un 5 % del precio de mercado.'
  }
};

/** E-mails (queued for n8n). Three variants: requested from the form, proactive sweep, price not published. */
var EMAIL_TEXTS = {
  subject: {
    form: { en: 'Market report {id} · {address}', es: 'Informe de mercado {id} · {address}' },
    sweep: { en: 'Market report {id} · {address} · {days} days without enquiries', es: 'Informe de mercado {id} · {address} · {days} días sin contactos' }
  },
  preheader: {
    form: { en: '{tier}: market report and talking points for the owner meeting.', es: '{tier}: informe de mercado y argumentos para la reunión con el propietario.' },
    sweep: { en: '{days} days without enquiries. {tier}: updated report and talking points for the owner.', es: '{days} días sin contactos. {tier}: informe actualizado y argumentos para el propietario.' },
    none: { en: 'Updated market report and next steps for the owner meeting.', es: 'Informe de mercado actualizado y próximos pasos para la reunión con el propietario.' }
  },
  greeting: { en: 'Hi {name},', es: 'Hola, {name}:' },
  greetingAnon: { en: 'Hello,', es: 'Hola:' },
  intro: {
    form: { en: 'Attached is the market report you requested for <b>{id}</b>. Below is a summary of its position and the points we suggest for the conversation with the owner.',
            es: 'Te adjuntamos el informe de mercado que solicitaste para <b>{id}</b>. A continuación tienes un resumen de su posición y los argumentos que te proponemos para la conversación con el propietario.' },
    sweep: { en: '<b>{id}</b> has received no new enquiries in the last <b>{days} days</b>. We have prepared an updated market report so you can review its positioning with the owner; the key points are below.',
             es: '<b>{id}</b> no ha recibido contactos nuevos en los últimos <b>{days} días</b>. Hemos preparado un informe de mercado actualizado para que revises su posicionamiento con el propietario; abajo tienes lo esencial.' }
  },
  facts: { en: '{type} · {area} m² · {rooms#% bedroom|% bedrooms} · on the market for {days} days', es: '{type} · {area} m² · {rooms#% dormitorio|% dormitorios} · {days} días a la venta' },
  factsUnpublished: { en: '{type} · {area} m² · {rooms#% bedroom|% bedrooms} · in our portfolio for {days} days', es: '{type} · {area} m² · {rooms#% dormitorio|% dormitorios} · {days} días en nuestra cartera' },
  kpi: {
    price: { en: 'Asking price', es: 'Precio pedido' }, unit: { en: 'Asking €/m²', es: '€/m² pedido' },
    market: { en: 'Market €/m²', es: '€/m² de mercado' }, leads: { en: 'Enquiries', es: 'Contactos' },
    last: { en: 'last one {ago}', es: 'el último {ago}' }, none: { en: 'none yet', es: 'ninguno aún' }, range: { en: 'range {lo}–{hi}', es: 'rango {lo}–{hi}' }
  },
  diagnosisTitle: { en: 'Diagnosis', es: 'Diagnóstico' },
  diagnosisMeta: { en: '{sign}{pct} % vs market · {n#% comparable|% comparables} within {radius} · {conf} reliability', es: '{sign}{pct} % frente al mercado · {n#% comparable|% comparables} en {radius} · fiabilidad {conf}' },
  proposalTitle: { en: 'Proposed asking price', es: 'Precio de venta propuesto' },
  proposalSub: { en: '{diff} € less than today (−{pct} %) · {where}', es: '{diff} € menos que hoy (−{pct} %) · {where}' },
  notPublishedLarge: { en: 'The report has no automatic price analysis for a home this size: {reason}. Everything else in the report is up to date.',
                       es: 'El informe no incluye análisis automático de precio para una vivienda de este tamaño: {reason}. El resto del informe está actualizado.' },
  notPublished: { en: 'The price analysis is not included this time: {reason}. Everything else in the report is up to date.',
                  es: 'Esta vez el informe no incluye el análisis de precio: {reason}. El resto del informe está actualizado.' },
  pointsTitle: { en: 'Talking points for the owner', es: 'Argumentos para el propietario' },
  points: {
    unpublished: { en: 'The home is not on the main portal yet: publishing it is what will bring the first online enquiries.', es: 'La vivienda todavía no está en el portal principal: publicarla es lo que traerá los primeros contactos por internet.' },
    rangeInside: { en: 'The middle half of similar homes nearby (weighted by similarity) ask between {lo} and {hi} €/m²; this one asks {unit} €/m², inside that range but {pct} % above its weighted centre, the market price: that centre is what buyers compare with.',
                   es: 'La mitad central de las viviendas similares de la zona (ponderadas por parecido) pide entre {lo} y {hi} €/m²; esta pide {unit} €/m², dentro de ese rango pero un {pct} % por encima de su centro ponderado, el precio de mercado: es con ese centro con lo que comparan los compradores.' },
    range: { en: 'The middle half of similar homes nearby (weighted by similarity) ask between {lo} and {hi} €/m²; this one asks {unit} €/m².', es: 'La mitad central de las viviendas similares de la zona (ponderadas por parecido) pide entre {lo} y {hi} €/m²; esta pide {unit} €/m².' },
    target: { en: 'At around {target}, the home would sit {where}.', es: 'En torno a {target} la vivienda quedaría {where}.' },
    targetSearch: { en: 'The proposed price also reaches buyers who filter by “up to {band} €”.', es: 'El precio propuesto llega además a quienes filtran por «hasta {band} €».' },
    absorption: { en: 'In this area, homes asking within 5 % of the market price were withdrawn (usually sold) after a median of {inDays} days; those more than 10 % above took {abDays} days.', es: 'En esta zona, las viviendas que pedían a menos de un 5 % del precio de mercado se retiraron (normalmente vendidas) tras una mediana de {inDays} días; las que pedían más de un 10 % por encima tardaron {abDays} días.' },
    margin: { en: 'Homes in {district} typically closed {margin} % below their last asking price: the asking price is not the selling price.', es: 'En {district} las operaciones se cerraron normalmente un {margin} % por debajo del último precio publicado: el precio publicado no es el precio de venta.' },
    search: { en: 'At {below} € it would also appear to buyers searching “up to {below} €”.', es: 'Con {below} € la verían también los compradores que buscan «hasta {below} €».' },
    silent: { en: '{days} days without new enquiries: buyers actively searching have most likely seen it already.', es: '{days} días sin contactos nuevos: lo más probable es que los compradores que buscan activamente ya la hayan visto.' },
    strength: { en: 'What is working: {s}', es: 'Lo que funciona: {s}' }
  },
  planTitle: { en: 'Proposed next steps', es: 'Próximos pasos propuestos' },
  who: { owner: { en: 'Owner decides', es: 'Decide el propietario' }, agency: { en: 'Agency', es: 'Agencia' }, both: { en: 'Together', es: 'Juntos' } },
  howTitle: { en: 'Using the attached report', es: 'Cómo usar el informe adjunto' },
  how: { en: 'Open the attachment in any browser, also on a phone. Untick comparables you do not agree with and every figure recalculates, next steps included; the simulator shows the effect of any price. Switch language with EN/ES and use “Save as PDF” to send it to the owner.',
         es: 'Abre el adjunto en cualquier navegador, también en el móvil. Si no estás de acuerdo con alguna de las viviendas comparables, desmárcala y todas las cifras se recalculan, también los próximos pasos; el simulador muestra el efecto de cualquier precio. Cambia de idioma con EN/ES y usa «Guardar en PDF» para enviárselo al propietario.' },
  howNoPrice: { en: 'Open the attachment in any browser, also on a phone. This report has no price analysis, so there is no simulator: use it to show the owner the listing’s visibility, interest and the homes it competes with. Switch language with EN/ES and use “Save as PDF” to send it to the owner.',
                es: 'Abre el adjunto en cualquier navegador, también en el móvil. Este informe no incluye análisis de precio, así que no tiene simulador: úsalo para enseñar al propietario la visibilidad, el interés y las viviendas con las que compite. Cambia de idioma con EN/ES y usa «Guardar en PDF» para enviárselo al propietario.' },
  howEdit: { en: ' To adjust the wording first, add #edit to the address and enter the edit key: edits are kept in your browser and in the PDF you save, not in the HTML file.',
             es: ' Para ajustar el texto antes, añade #edit a la dirección e introduce la clave de edición: las ediciones se guardan en tu navegador y en el PDF que generes, no en el archivo HTML.' },
  closing: { en: 'For any question about the figures, reply to this e-mail or write to {support}.', es: 'Para cualquier duda sobre las cifras, responde a este correo o escribe a {support}.' },
  signoff: { en: 'Kind regards,', es: 'Un saludo,' },
  confidential: { en: 'Internal e-mail for {company} staff. The talking points are for your meeting; the attached report is the document to share with the owner. Figures from public listings and our own data on {date}.',
                  es: 'Correo interno para el equipo de {company}. Los argumentos son para tu reunión; el informe adjunto es el documento para compartir con el propietario. Cifras de anuncios públicos y datos propios a {date}.' },
  testBanner: { en: 'TEST MODE · original recipients: {to} · cc: {cc}', es: 'MODO PRUEBA · destinatarios originales: {to} · cc: {cc}' }
};
