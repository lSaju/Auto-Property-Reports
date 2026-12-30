[English](README.md) · **Español**

# Auto Property Reports · informes de mercado automáticos para cada inmueble

Cada mañana este sistema decide qué inmuebles necesitan un informe de mercado, estudia cada uno frente a las viviendas comparables de su zona,
genera un **informe HTML interactivo** (en español o inglés, imprimible a PDF) y lo envía por correo al agente y a su responsable de equipo.
Los agentes también pueden pedir un informe en un formulario y lo reciben a la mañana siguiente.

Funciona con **Google Apps Script**, **BigQuery** y **n8n**: sin servidores propios aparte de n8n, una sola carga del almacén de datos al día (seis consultas) y correos enviados desde Gmail. Consulta [Coste de funcionamiento](#coste-de-funcionamiento).

> **Nota:** basado en un sistema que diseñé y construí para una inmobiliaria en España, en producción desde febrero de 2026.
> Este repositorio es una reimplementación con datos ficticios: «Brisa Homes», sus municipios, agentes, inmuebles y cifras son inventados.

**Demo en línea:** [lsaju.github.io/Auto-Property-Reports/demo](https://lsaju.github.io/Auto-Property-Reports/demo/) · o abre [`demo/index.html`](demo/index.html) en local (no necesita servidor). La página de inicio indica qué mirar y en qué orden:
**1.** un informe tal como lo ve el propietario, **2.** el correo que recibe el agente, **3.** la ejecución diaria que hay detrás (formulario, salida, registro). Para asistentes de IA: [`llms.txt`](llms.txt).

![Informe para el propietario de un piso en Puerto Lirio: precio, interés de compradores y visibilidad de un vistazo, y lo que está funcionando bien (versión en inglés)](assets/screenshots/02-report-overview.png)

Más capturas en [Cómo se ve](#cómo-se-ve).

---

## Impacto

El sistema se puso en marcha en **febrero de 2026**. Qué cambió para el negocio:

| | Antes | Con el sistema |
|---|---|---|
| Quién recibe un informe | Solo los inmuebles por los que preguntaba un agente | Todo inmueble que se estanca, automáticamente, y cada petición del formulario |
| Cuándo | Cuando alguien tenía tiempo de prepararlo | A la mañana siguiente, todos los días |
| Criterio | Los comparables y el criterio de cada persona | Un motor y unas reglas para toda la empresa |
| Formato | Documentos estáticos | Informe interactivo: escenarios de precio con la evidencia de la zona, mapa de comparables, simulador de precio y próximos pasos, todo ajustable delante del propietario |
| Idioma | Uno | Español o inglés, según el agente, y cambiable en el propio informe |

![Bajadas de precio acordadas con propietarios por semana, 2026 frente a 2025, en índice](assets/impact-price-reductions.svg)

*Bajadas de precio por semana, en índice (100 = semana media de 2025; textos del gráfico en inglés), digitalizado del panel interno; no se publican volúmenes absolutos.*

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
               ├─► Apps Script (diario, 9-10) ─► motor ───┤
 Barrido ──────┘        │ una carga de BigQuery al día    └─► Hoja de salida ─► n8n ─► Gmail (informe adjunto)
                        ▼                                                        │
                  cartera · contactos · estadísticas de portal ·                 └─► marca SENT y cierra la petición
                  feed de mercado · cierres
```

1. **Qué informar.** Peticiones del formulario en *Pending* (pasan a *In queue*) y un **barrido proactivo**: anuncios publicados que llegan
   al **día 20, 31, 61, 91…** sin un contacto nuevo.
2. **Datos, una vez al día.** Una carga del almacén (seis consultas: cartera, contactos, posicionamiento en portal, estadísticas semanales, feed de mercado, cierres) se ejecuta una vez,
   limitada por consulta (`BQ_MAX_BYTES_BILLED`) y por ejecución (`BQ_MAX_BYTES_PER_RUN`), se guarda como JSON en la carpeta del día y la reutilizan todos los lotes. El registro anota los bytes procesados y el coste.
3. **Estudio.** El [motor de comparables](#el-motor-de-comparables) estima el precio de mercado por m² y cuánto fiarse de él.
4. **Informe.** Un HTML autocontenido por inmueble (sin CDN, funciona sin conexión como adjunto) con diez secciones, resumen, preguntas frecuentes y glosario.
5. **Correo.** Apps Script nunca envía correos: escribe el correo (destinatarios, asunto, cuerpo, archivo de Drive) en una hoja de **salida** y llama
   a un webhook de n8n. n8n lo envía con Gmail, marca la fila como *SENT* y cierra la petición (la localiza por la marca temporal del formulario, así que ordenar la hoja no afecta). Una ejecución horaria en n8n hace de red de seguridad.
6. **Mantenimiento.**
   - **Ejecuciones largas:** los lotes se detienen antes del límite de 6 minutos de Apps Script (carga de datos incluida) y se reprograman solos. El progreso se guarda tras cada informe, y un activador de vigilancia reanuda donde se quedó una ejecución que Apps Script haya detenido.
   - **Ejecuciones sin terminar:** la que quedó abierta un día anterior se cierra y sus peticiones del formulario vuelven a *Pending*; una petición que quedó en *In queue* sin correo se reintenta.
   - **Sin repeticiones:** un bloqueo evita ejecuciones solapadas, una segunda ejecución el mismo día no pone dos veces en cola ningún informe, la misma petición dos veces en un día se marca *Duplicate* y unos límites diarios acotan los informes del formulario.
   - **Correos fallidos:** la petición se marca *Error* y espera a que la revise una persona, en lugar de enviarse otra vez sola.
   - **Limpieza:** las carpetas de día de más de 7 días creadas por el sistema van a la papelera de Drive (o se borran definitivamente con `DELETE_PERMANENTLY`), nunca una carpeta hecha a mano; las filas de la salida de más de 30 días conservan solo las columnas de auditoría.
   - El **modo prueba** envía todo a un único buzón con los destinatarios reales en un aviso.

### El informe, sección a sección

Escrito para el **propietario**: palabras sencillas, cada cifra explicada y la evidencia de su propia zona, para que una revisión de precio
sea una decisión que entiende y no una petición que rechaza.

| # | Sección | Qué muestra | Criterio |
|---|---|---|---|
| | En resumen | Precio, interés de compradores y visibilidad en tres puntos; **lo que está funcionando bien**; la recomendación | La recomendación sigue a las comparables seleccionadas |
| 1 | La propiedad | Tipo, superficie, precio, días publicada, contactos | |
| 2 | ¿Qué visibilidad tiene el anuncio? | Cuántas agencias anuncian la misma vivienda en el portal principal y nuestra posición | Exclusiva / primera / detrás de otra agencia |
| 3 | ¿Quién está interesado? | Contactos por origen, días desde el último | Aviso desde el día 20 |
| 4 | ¿Cómo está el precio frente al mercado? | Precio de mercado, rango P25–P75, fiabilidad, escala de 9 tramos, **gráfico de la vivienda entre todas las similares**, “pide más que N de cada 10”, **simulador de precio** (tramo, tiempo de venta, búsquedas de compradores alcanzadas) | No se publica si la fiabilidad es baja |
| 5 | ¿Qué pasaría con otros precios? | **Escenarios**: precio actual, el precio propuesto (o la parte alta del mercado cuando no lo hay), precio de mercado, un precio competitivo y la simulación del propietario, cada uno con su posición, tiempo típico de venta (≈ cuando es una estimación) y las búsquedas de compradores en que aparece | El precio propuesto es la misma cifra en la recomendación, la tabla y el correo: desde «por encima del mercado», al menos un 3 % por debajo del precio pedido y como mucho un 6,5 % por encima del de mercado, o el propio precio de mercado tras 90 días sin contactos; el precio competitivo, entre un 2 y un 7 % por debajo del de mercado y por debajo del precio pedido |
| 6 | ¿Con qué viviendas se ha comparado? | **Mapa** de las comparables alrededor de la vivienda y la tabla (ordenable, filtrable); **pulsa una vivienda en el mapa (en pantalla táctil: un toque para verla y otro para quitarla) o desmárcala y todas las cifras se recalculan**, recomendación y próximos pasos incluidos | Duplicados entre portales fusionados |
| 7 | ¿Cuánto tardan en venderse las viviendas? | Cuánto estuvieron publicadas las viviendas similares ya retiradas, margen de negociación de las ventas recientes y **cuánto tardaron en retirarse las viviendas a precio de mercado frente a las de más de un 10 % por encima** en la zona | Evidencia solo con 8 o más retiradas por grupo y una diferencia clara |
| 8 | ¿Cómo funciona el anuncio en internet? | Visitas semanales y contactos por e-mail (hasta 26 semanas), últimas 4 semanas frente a las 4 anteriores | |
| 9 | ¿Qué ha hecho su agente? | Visitas presenciales, dosieres, contactos atendidos | Valores a cero ocultos |
| 10 | Próximos pasos | Lo que proponemos, **quién se encarga** (decisión del propietario, trabajo nuestro, juntos) y la fecha de la próxima revisión | |
| | Preguntas frecuentes y glosario | De dónde salen las cifras, por qué bajar el precio no es perder dinero, cómo leer el informe | |

El agente puede cambiar de idioma, editar cualquier párrafo antes de compartirlo y guardarlo como PDF. El modo edición aparece al añadir `#edit` (o `?edit`) a la dirección del informe y pide `EDIT_KEY`; con `EDIT_KEY` vacía el modo edición está desactivado. La clave es cosmética (evita que un propietario cambie el texto por descuido; no es un control de acceso), y las ediciones se guardan como texto plano en el navegador del agente y en el PDF que genere, nunca en el archivo HTML.
El correo al agente es un **briefing** de una pantalla: cifras clave, diagnóstico con el precio propuesto y la diferencia en € y %, **argumentos** numerados para el propietario (rango de mercado, evidencia de tiempo de venta, margen de negociación, el umbral de búsqueda justo por debajo del precio), próximos pasos con quién hace cada uno y cómo usar el adjunto.

### El motor de comparables

[`src/Comparables.gs`](src/Comparables.gs), unas 400 líneas sin dependencias:

1. **Duplicados.** El feed de mercado agrega todos los portales, así que una misma vivienda aparece varias veces. Se fusionan los registros con el mismo tipo,
   superficie a menos del 3 % y mismas habitaciones cuando se republicaron en el mismo punto (≤ 40 m, poco solape en el tiempo) o comparten precio (≤ 150 m).
2. **Pesos.** Cada candidata recibe *similitud de atributos* (distancia de Gower ponderada sobre superficie, habitaciones, baños, subtipo, estado, garaje, terraza, jardín, piscina y ascensor)
   × *proximidad* (núcleo gaussiano cuyo ancho se adapta a la densidad de la zona) × *frescura* (las retiradas pierden peso con el tiempo).
   La cola larga y la propia vivienda pesan cero. Si hay pocas viviendas suficientemente parecidas, el umbral de similitud se relaja paso a paso
   y la confianza baja. Ninguna vivienda pesa más del 15 % del total, así que dejar fuera una sola nunca dispara el resultado.
3. **Atípicos.** Puntuación z robusta (MAD) del logaritmo del precio por m² dentro del vecindario ponderado, más una banda fija alrededor del precio de mercado, revisada hasta que se estabiliza.
4. **Superficie y estado.** Las viviendas grandes cuestan menos por m². Cada comparable se ajusta a la superficie del inmueble con una elasticidad de −0,18 por defecto
   (una vivienda el doble de grande pide alrededor de un 12 % menos por m²); con 25 o más comparables ponderadas se estima con ellas (una regresión ponderada de log(€/m²)
   sobre log(superficie), acotada entre −0,35 y +0,05), y se amortigua cuando el inmueble queda muy fuera de las superficies de la muestra; una tabla de estado (a reformar −15 %, nueva +10 %) lleva cada una al estado del inmueble.
5. **Referencia.** Mediana ponderada de los precios ajustados, con el P25–P75 ponderado (la mitad central de las viviendas similares) como rango de mercado.
6. **Confianza.** Tamaño efectivo de la muestra, dispersión y distancia → alta / media / baja. Baja significa que las secciones de precio **no se publican**
   y el correo explica por qué: un número equivocado delante de un propietario cuesta más que ningún número.

---

## Cómo se ve

| | |
|---|---|
| ![Página de inicio de la demo](assets/screenshots/01-demo-start.png) **Inicio de la demo**: qué es y por dónde empezar | ![Precio frente al mercado](assets/screenshots/03-price-and-simulator.png) **Precio frente al mercado**: la vivienda entre todas las similares |
| ![Escenarios de precio](assets/screenshots/13-price-scenarios.png) **Escenarios de precio** con la simulación del propietario | ![Tiempo de venta](assets/screenshots/14-time-to-sell.png) **Tiempo de venta**: a precio de mercado frente a sobrevaloradas, en la misma zona |
| ![Próximos pasos](assets/screenshots/15-next-steps.png) **Próximos pasos** y preguntas frecuentes | ![Mapa y tabla de comparables](assets/screenshots/04-comparables.png) **Comparables**: pulsa una vivienda en el mapa y todo se recalcula |
| ![Galería de informes](assets/screenshots/11-demo-reports.png) **Todos los informes** de la ejecución, cada uno en una situación distinta | ![Ejecución diaria](assets/screenshots/12-demo-daily-run.png) **Ejecución diaria**: formulario, salida, registro |
| ![Contactos por origen](assets/screenshots/05-enquiries-and-activity.png) **Contactos** por origen | ![Informe en español](assets/screenshots/07-spanish.png) Versión en **español** |
| ![Actividad semanal en portal](assets/screenshots/06-portal-activity.png) **Actividad en portal** | ![Precio no publicado](assets/screenshots/08-price-not-published.png) **Sin precio automático**: una vivienda demasiado grande para un precio por m², con el motivo |
| ![Correo al agente](assets/screenshots/10-email-sweep.png) **Correo** al agente, con argumentos para la reunión | |

<img src="assets/screenshots/09-mobile.png" alt="Informe en el móvil" width="260">

---

## Seguridad y fiabilidad

- **Informes:** una Content-Security-Policy solo deja ejecutar el script propio del informe (fijado por su hash SHA-256): ningún recurso externo, ningún script inyectado, ningún formulario, ningún `<base>`. Los datos van incrustados como JSON con `<` escapado, cada valor se escapa al mostrarse y solo se conservan enlaces `http(s)` a los anuncios. La página lleva solo lo que necesita el propietario: sin datos internos del equipo, sin diagnósticos del motor, las viviendas retiradas situadas a los 100 m más cercanos y, cuando el precio se retiene, ni precio de mercado, ni rango, desviación, tramo, precio propuesto o pesos de las comparables (las viviendas similares siguen listadas, con su propio precio pedido). Las ediciones se guardan como texto plano, por informe. El archivo también se lee sin JavaScript (las vistas previas de correo y Drive muestran las cifras clave).
- **Quién recibe qué:** las peticiones del formulario desde direcciones fuera de `ALLOWED_REQUESTER_DOMAINS` nunca reciben un informe (va al agente del inmueble); antes de Gmail, n8n vuelve a comprobar que cada destinatario es de un dominio permitido; el solicitante es la dirección que verifica Google Forms, cuando el formulario recopila direcciones verificadas ([paso 1 del despliegue](docs/es/ARQUITECTURA.md#despliegue)), y una escrita a mano solo se usa si no la hay; el webhook debe ser `https` y exige un token (sin él, Apps Script no lo llama), que puede guardarse en las Propiedades del script en lugar de en un archivo; el formulario de subida de posicionamiento exige autenticación básica.
- **Envío:** antes de Gmail, n8n comprueba el archivo del informe en Drive (existe, no está en la papelera y está en una carpeta de día de la carpeta de informes). Después vuelve a leer la fila y solo la reserva si nadie la ha cambiado (*SENDING*, con su id de ejecución, hora e intento), espera unos segundos, la lee otra vez y solo la envía si la reserva sigue siendo suya, así que la ejecución por webhook y la red de seguridad horaria no envían el mismo correo dos veces. Sheets no tiene transacciones: dos reservas tendrían que llegar con más de esos segundos de diferencia tras leer la misma fila, algo que no ocurre cuando leer y reservar tarda menos de un segundo; para tener la certeza completa, configura n8n con una sola ejecución de producción a la vez. Una fila que se queda 30 minutos en *SENDING* se reintenta una vez y después se marca *ERROR* para que la revise una persona; una comprobación, descarga o envío fallido marca la fila como *ERROR* y el bucle continúa; un flujo de errores avisa por correo al equipo de datos cuando una ejecución falla.
- **Cifras honestas:** sin precio pedido no hay veredicto; el precio propuesto siempre es inferior al actual; la evidencia solo se muestra cuando la muestra la respalda; informe, simulador y correo usan las mismas cifras sin redondear. Las comparables que piden más de un 35 % por encima o un 26 % por debajo del precio de mercado por m² se apartan, como haría un tasador; los datos de ejemplo imitan un mercado costero (la mayoría de propietarios por encima del precio de mercado, márgenes de negociación típicos en torno al 4–8 % por distrito, la mayor parte de los anuncios entre unos 1.900 y 4.400 €/m²) y las pruebas lo comprueban.
- **Comprobado automáticamente:** en cada pull request y en cada push a `main`, GitHub Actions ejecuta `npm test` (177 pruebas, solo Node), regenera los datos de ejemplo y la demo y comprueba que coinciden con la copia del repositorio, y lanza `npm run check`, que abre cada página de la demo en Chrome sin interfaz en escritorio, y cada informe también en un móvil de 390 px, mide etiquetas y tablas a seis anchos (de 320 a 1440 px) y tal como se imprimen en A4, prueba las interacciones principales (mapa con ratón y táctil, casillas, ordenación, filtros, simulador, quitar y marcar todas, idioma, modo edición) y falla ante cualquier error, violación de CSP, marcador sin sustituir, desbordamiento o texto demasiado pequeño para leerse.

---

## Coste de funcionamiento

| Pieza | Qué cuesta |
|---|---|
| Apps Script, Sheets, Drive, Gmail | Incluidos en el Google Workspace que la agencia ya paga |
| BigQuery | Una carga al día (seis consultas); una cartera de unos cientos de inmuebles procesa 2–3 GB al día (menos de 100 GB al mes): uno o dos céntimos al día a precio bajo demanda, y **0 $** mientras el mes quede dentro del nivel gratuito de 1 TB de consultas (el almacenamiento por encima de 10 GB y las filas por streaming van aparte: céntimos con este tamaño); un límite por consulta y otro por ejecución frenan una consulta desbocada antes de facturarla |
| n8n | La única pieza que necesita alojamiento: **0 €** con la Community Edition gratuita en un servidor que ya tengas (o un VPS pequeño de pocos euros al mes), o un plan de pago de n8n Cloud (desde unos 20 € al mes) |

---

## Repositorio

```
src/                 Proyecto de Apps Script (lo que se despliega)
  Pipeline.gs        ejecución diaria, lotes, recuperación, salida, webhook, registro, retención
  Data.gs            capa de datos (muestra o BigQuery) y selección de candidatas
  Queries.gs         las seis consultas de BigQuery (esquema genérico)
  Comparables.gs     motor de comparables
  Analysis.gs        inmueble -> modelo del informe: criterio de cada párrafo, evidencia de tiempo de venta, puntos fuertes, próximos pasos
  Texts.gs           todos los textos en inglés y español, los 9 tramos de precio
  Report.gs          genera el informe HTML autocontenido
  ReportStyles.html  CSS del informe (incluye estilos de impresión)
  ReportClient.html  script del informe: gráficos y mapa en SVG, escenarios, simulador, recálculo, modo edición, cambio de idioma
  Email.gs           destinatarios, cuerpo del correo y argumentos
  Util.gs            utilidades: fechas, cuantiles ponderados, formatos numéricos, plantillas, enlaces seguros
  Config.gs          configuración con valores seguros (se sobrescribe con src/config.js, fuera de git; secretos en las Propiedades del script)
  SampleData.gs      datos ficticios generados: 120 inmuebles, más de 1.900 anuncios de mercado, 5 municipios
  appsscript.json    manifiesto de Apps Script: zona horaria, servicios avanzados de BigQuery y Drive, permisos OAuth
n8n/                 plantillas de flujos: envío de informes, avisos de errores del envío, importación semanal del posicionamiento
demo/                la demo generada con los datos de ejemplo: index.html y reports/ (publicada en GitHub Pages)
assets/              capturas, imagen de vista previa de enlaces, gráfico de impacto
.github/workflows/   CI: pruebas, demo reproducible, comprobación en navegador
tools/               generador de datos, simulador de Apps Script para Node, demo, comprobación en navegador, capturas, gráfico de impacto
tests/run.mjs        177 pruebas: motor, criterios, evidencia para el propietario, correos, ejecución completa y recuperación, seguridad del informe, arreglos de la beta
docs/                arquitectura (inglés y español), CHANGELOG.md (registro de cambios)
config.example.js    plantilla de src/config.js
.claspignore         deja los datos ficticios fuera del proyecto desplegado
llms.txt             mapa en texto plano del repositorio para asistentes de IA
package.json         scripts de npm (sin dependencias)
LICENSE              licencia de código visible: solo evaluación
```

```bash
npm test             # 177 pruebas, sin dependencias (Node 22 o posterior)
npm run data         # regenera los datos ficticios
npm run demo         # genera la demo en demo/
npm run build        # regenera datos + demo + pruebas
npm run check        # genera la demo y comprueba cada página en un navegador sin interfaz (Edge o Chrome)
npm run screenshots  # necesita Edge o Chrome
npm run impact       # vuelve a dibujar el gráfico de impacto
```

Las pruebas y la demo ejecutan **los mismos archivos `.gs`** que se despliegan, dentro de Node con una pequeña simulación de los servicios de Google
([`tools/gas-shim.js`](tools/gas-shim.js)).

Desplegar el sistema requiere permiso escrito del autor (consulta [LICENSE](LICENSE)); [docs/es/ARQUITECTURA.md](docs/es/ARQUITECTURA.md#despliegue) describe cómo se monta un despliegue con licencia.

## Tecnología

Google Apps Script (V8) · BigQuery · Google Sheets y Drive · n8n · Gmail · HTML, CSS y SVG · Node.js para pruebas y herramientas.

## Licencia

Código visible solo para evaluación; no es código abierto. Consulta [LICENSE](LICENSE). [`llms.txt`](llms.txt) ayuda a los asistentes de IA a leer y explicar el repositorio; no concede ningún derecho a usarlo para entrenar modelos ni crear conjuntos de datos (LICENSE, apartado 2e).
© 2026 Jon Ander Iglesias · hello@jiglesias.es
