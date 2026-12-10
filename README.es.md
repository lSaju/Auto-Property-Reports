[English](README.md) · **Español**

# Auto Property Reports · informes de mercado automáticos para cada inmueble

Cada mañana este sistema decide qué inmuebles necesitan un informe de mercado, estudia cada uno frente a las viviendas comparables de su zona,
genera un **informe HTML interactivo** (en español o inglés, imprimible a PDF) y lo envía por correo al agente y a su responsable de equipo.
Los agentes también pueden pedir un informe en un formulario y lo reciben a la mañana siguiente.

Funciona con **Google Apps Script**, **BigQuery** y **n8n**: sin servidores que mantener, una sola carga del almacén de datos al día y correos enviados desde Gmail.

> **Nota:** basado en un sistema que diseñé y construí para una inmobiliaria en España, en producción desde febrero de 2026.
> Este repositorio es una reimplementación con datos ficticios: «Brisa Homes», sus municipios, agentes, inmuebles y cifras son inventados.

**Demo en línea:** [lsaju.github.io/Auto-Property-Reports/demo](https://lsaju.github.io/Auto-Property-Reports/demo/) · o abre [`demo/index.html`](demo/index.html) en local (no necesita servidor). La página de inicio indica qué mirar y en qué orden:
**1.** un informe tal como lo ve el propietario, **2.** el correo que recibe el agente, **3.** la ejecución diaria que hay detrás (formulario, salida, registro). Para asistentes de IA: [`llms.txt`](llms.txt).

![Informe para el propietario: resumen con tres puntos clave y una recomendación](assets/screenshots/02-report-overview.png)

Más capturas en [Cómo se ve](#cómo-se-ve).

---

## Impacto

El sistema se puso en marcha en **febrero de 2026**. Qué cambió para el negocio:

| | Antes | Con el sistema |
|---|---|---|
| Quién recibe un informe | Solo los inmuebles por los que preguntaba un agente | Todo inmueble que se estanca, automáticamente, y cada petición del formulario |
| Cuándo | Cuando alguien tenía tiempo de prepararlo | A la mañana siguiente, todos los días |
| Criterio | Los comparables y el criterio de cada persona | Un motor y unas reglas para toda la empresa |
| Formato | Documentos estáticos | Informe interactivo: el agente ajusta comparables y simula precios delante del propietario |
| Idioma | Uno | Español o inglés, según el agente, y cambiable en el propio informe |

![Bajadas de precio acordadas con propietarios por semana, 2026 frente a 2025, en índice](assets/impact-price-reductions.svg)

*Gráfico en índice (100 = semana media de 2025), digitalizado del panel interno; no se publican volúmenes absolutos.*

**Ajustes de precio.** En 2026 el número de bajadas de precio acordadas con propietarios creció un **+33,5 %** respecto al mismo periodo de 2025.
El sobreprecio es la principal causa de que un inmueble se estanque, y el informe da al agente evidencia objetiva de mercado para tener esa conversación con el propietario.
La subida es una correlación, no un efecto aislado: también influyen otros factores (mercado, equipo, estacionalidad).

**Atención al cliente.** El propietario deja de esperar a que el agente «mire el mercado»: recibe la misma evidencia que usa la agencia,
con las viviendas comparables una a una y una recomendación clara. El agente recibe un aviso el día 20, 31, 61… sin contactos,
antes de que el anuncio se queme, en lugar de enterarse en la revisión mensual.

---

## Cómo funciona

```
 Formulario ───┐                                          ┌─► Drive: una carpeta por día, un informe HTML por inmueble
               ├─► Apps Script (diario, 09:00) ─► motor ──┤
 Barrido ──────┘        │ una carga de BigQuery al día    └─► Hoja de salida ─► n8n ─► Gmail (informe adjunto)
                        ▼                                                        │
                  cartera · contactos · estadísticas de portal ·                 └─► marca ENVIADO y cierra la petición
                  feed de mercado · cierres
```

1. **Qué informar.** Peticiones del formulario en *Pending* (pasan a *In queue*) y un **barrido proactivo**: anuncios publicados que llegan
   al **día 20, 31, 61, 91…** sin un contacto nuevo.
2. **Datos, una vez al día.** Seis consultas (cartera, contactos, posicionamiento en portal, estadísticas semanales, feed de mercado, cierres) se ejecutan una vez,
   se guardan como JSON en la carpeta del día y las reutilizan todos los lotes. El registro anota los bytes procesados y el coste.
3. **Estudio.** El [motor de comparables](#el-motor-de-comparables) estima el precio de mercado por m² y cuánto fiarse de él.
4. **Informe.** Un HTML autocontenido por inmueble (sin CDN, funciona sin conexión como adjunto) con ocho secciones.
5. **Correo.** Apps Script nunca envía correos: escribe el correo (destinatarios, asunto, cuerpo, archivo de Drive) en una hoja de **salida** y llama
   a un webhook de n8n. n8n lo envía con Gmail, marca la fila como *SENT* y cierra la petición. Una ejecución horaria en n8n hace de red de seguridad.
6. **Mantenimiento.** Los lotes se detienen antes del límite de 6 minutos de Apps Script y se reprograman solos; un bloqueo evita ejecuciones solapadas;
   las carpetas de más de 7 días se borran; el **modo prueba** envía todo a un único buzón con los destinatarios reales en un aviso.

### El informe, sección a sección

| # | Sección | Qué muestra | Criterio |
|---|---|---|---|
| 1 | La propiedad | Tipo, superficie, precio, días publicada, contactos | |
| 2 | Visibilidad en portales | Cuántas agencias anuncian la misma vivienda en el portal principal y nuestra posición | Exclusiva / primera / detrás de otra agencia |
| 3 | Contactos | Donut por origen, días desde el último | Aviso desde el día 20 |
| 4 | Posicionamiento de precio | Referencia de mercado, rango P25–P75, confianza, escala de 9 tramos, **simulador de precio** | No se publica si la confianza es baja |
| 5 | Mercado comparable | Cada vivienda comparable con distancia, superficie, precio, €/m² ajustado y peso; **desmarca viviendas y la referencia se recalcula** | Duplicados entre portales fusionados |
| 6 | Absorción y cierres | Cuánto tiempo estuvieron publicadas las comparables; margen de negociación de los cierres recientes del barrio | Margen solo con 3 o más cierres |
| 7 | Rendimiento online | Visitas semanales y contactos por e-mail (26 semanas), últimas 4 semanas frente a las 4 anteriores | |
| 8 | Actividad del agente | Visitas presenciales, dosieres, contactos atendidos | |

El agente puede cambiar de idioma, editar cualquier párrafo antes de compartirlo (modo edición, guardado en su navegador) y guardarlo como PDF.

### El motor de comparables

[`src/Comparables.gs`](src/Comparables.gs), unas 350 líneas sin dependencias:

1. **Duplicados.** El feed de mercado agrega todos los portales, así que una misma vivienda aparece varias veces. Se fusionan los registros con el mismo tipo,
   superficie a menos del 3 % y mismas habitaciones cuando se republicaron en el mismo punto (≤ 40 m, poco solape en el tiempo) o comparten precio (≤ 150 m).
2. **Pesos.** Cada candidata recibe *similitud de atributos* (distancia de Gower ponderada sobre superficie, habitaciones, baños, subtipo, estado y extras)
   × *proximidad* (núcleo gaussiano cuyo ancho se adapta a la densidad de la zona) × *frescura* (las retiradas pierden peso con el tiempo).
   La cola larga y la propia vivienda pesan cero. Si hay pocas viviendas suficientemente parecidas, el umbral de similitud se relaja paso a paso
   y la confianza baja.
3. **Atípicos.** Puntuación z robusta (MAD) del logaritmo del precio por m² dentro del vecindario ponderado.
4. **Elasticidad a la superficie.** Las viviendas grandes cuestan menos por m². Una regresión ponderada de log(€/m²) sobre log(superficie) ajusta cada comparable
   a la superficie del inmueble, amortiguada cuando este queda muy fuera de las superficies de la muestra.
5. **Referencia.** Mediana ponderada de los precios ajustados, con P25–P75 como rango de mercado.
6. **Confianza.** Tamaño efectivo de la muestra, dispersión y distancia → alta / media / baja. Baja significa que las secciones de precio **no se publican**
   y el correo explica por qué: un número equivocado delante de un propietario cuesta más que ningún número.

---

## Cómo se ve

| | |
|---|---|
| ![Página de inicio de la demo](assets/screenshots/01-demo-start.png) **Inicio de la demo**: qué es y por dónde empezar | ![Precio frente al mercado](assets/screenshots/03-price-and-simulator.png) **Precio frente al mercado**, con simulador |
| ![Galería de informes](assets/screenshots/11-demo-reports.png) **Todos los informes** de la ejecución, cada uno en una situación distinta | ![Ejecución diaria](assets/screenshots/12-demo-daily-run.png) **Ejecución diaria**: formulario, salida, registro |
| ![Tabla de comparables](assets/screenshots/04-comparables.png) **Comparables**: desmarca una vivienda y la referencia se recalcula | ![Donut de contactos](assets/screenshots/05-enquiries-and-activity.png) **Contactos** por origen |
| ![Actividad semanal en portal](assets/screenshots/06-portal-activity.png) **Actividad en portal** y del agente | ![Informe en español](assets/screenshots/07-spanish.png) Versión en **español** |
| ![Precio no publicado](assets/screenshots/08-price-not-published.png) **Confianza baja**: precio retenido, con el motivo | ![Correo del barrido](assets/screenshots/10-email-sweep.png) **Correo** enviado el día 31 sin contactos |

<img src="assets/screenshots/09-mobile.png" alt="Informe en el móvil" width="260">

---

## Repositorio

```
src/                 Proyecto de Apps Script (lo que se despliega)
  Pipeline.gs        ejecución diaria, lotes, salida, webhook, registro, retención
  Data.gs            capa de datos (muestra o BigQuery) y selección de candidatas
  Queries.gs         las seis consultas de BigQuery (esquema genérico)
  Comparables.gs     motor de comparables
  Analysis.gs        inmueble -> modelo del informe, criterio de cada párrafo
  Texts.gs           todos los textos en inglés y español, los 9 tramos de precio
  Report.gs          genera el informe HTML autocontenido
  ReportStyles.html  CSS del informe (incluye estilos de impresión)
  ReportClient.html  script del informe: gráficos en SVG, simulador, recálculo, modo edición, cambio de idioma
  Email.gs           destinatarios y cuerpo del correo
  Config.gs          configuración con valores seguros (se sobrescribe con src/config.js, fuera de git)
  SampleData.gs      datos ficticios generados
n8n/                 plantillas de flujos: envío de informes, importación semanal del posicionamiento
tools/               generador de datos, simulador de Apps Script para Node, demo, capturas
tests/run.mjs        42 pruebas: motor, criterios, correos, ejecución completa, informe
docs/                arquitectura (inglés y español)
```

```bash
npm test             # 42 pruebas, sin dependencias
npm run build        # regenera datos + demo + pruebas
npm run screenshots  # necesita Edge o Chrome
```

Las pruebas y la demo ejecutan **los mismos archivos `.gs`** que se despliegan, dentro de Node con una pequeña simulación de los servicios de Google
([`tools/gas-shim.js`](tools/gas-shim.js)).

Para desplegar tu propia copia, consulta [docs/es/ARQUITECTURA.md](docs/es/ARQUITECTURA.md#despliegue).

## Tecnología

Google Apps Script (V8) · BigQuery · Google Sheets y Drive · n8n · Gmail · HTML, CSS y SVG · Node.js para pruebas y herramientas.

## Licencia

Código visible solo para evaluación; no es código abierto. Consulta [LICENSE](LICENSE).
© 2026 Jon Ander Iglesias · hello@jiglesias.es
