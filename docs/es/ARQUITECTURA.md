[English](../ARCHITECTURE.md) · **Español**

# Arquitectura

## Componentes

| Componente | Papel | Archivos |
|---|---|---|
| Formulario de Google + hoja | Los agentes piden un informe (inmueble, idioma, motivo). Una respuesta nueva tiene *Status* vacío, que se lee como *Pending*; después *In queue → Done* (o *Not found*, *Duplicate*, *Error*) | (los tuyos) |
| Apps Script | Ejecución diaria: elige el trabajo, carga datos, estudia cada inmueble, genera el informe y deja el correo en cola | `src/*` |
| BigQuery | Cartera, contactos, posicionamiento y estadísticas semanales del portal, feed de mercado, cierres | `src/Queries.gs` |
| Google Drive | Una carpeta por día (`AAAA-MM-DD`) con los informes y la caché de datos del día; a los 7 días va a la papelera de Drive (que Drive vacía a los 30 días aproximadamente) o, con `DELETE_PERMANENTLY`, se borra definitivamente | |
| Hoja de salida | Una fila por correo (pestaña `Outbox`) y una por ejecución (pestaña `Run log`) | |
| n8n | Envía los correos con Gmail, marca las filas *SENT*, cierra las peticiones; importa el archivo semanal de posicionamiento | `n8n/*.json` |

## Ejecución diaria

`dailyRun()` es un activador por tiempo (`installTriggers()` lo crea a la hora `RUN_HOUR` en `TIMEZONE`, Europe/Madrid por defecto; Apps Script lanza un activador diario en algún momento de la hora indicada, así que la ejecución empieza entre las 9 y las 10). Toma un bloqueo del script y:

0. **Recuperación.** Si una ejecución de un día anterior quedó sin terminar (Apps Script la detuvo), se cierra: sus peticiones del formulario aún *In queue* vuelven a *Pending* y se atienden hoy.
   El barrido de un día sin ninguna ejecución no se recupera: un anuncio que llegó ese día al día 20 se recoge en su siguiente marca (el día 31).

1. **Prepara** (`prepareRun_`)
   - Carga los datos del día: de la caché `_data.json` de Drive si existe; si no, de BigQuery (seis consultas), y guarda la caché.
   - Lee la hoja del formulario. Cada fila *Pending* se convierte en un trabajo y pasa a *In queue*; una fila que quedó en *In queue* sin correo en la salida
     (una ejecución que se detuvo justo después de marcarla) se reintenta. Los inmuebles desconocidos quedan como *Not found*; el mismo inmueble pedido otra vez
     por la misma persona ese día queda como *Duplicate*, también en una segunda ejecución del día; por encima de `MAX_FORM_REPORTS_PER_DAY` (o `MAX_FORM_REPORTS_PER_REQUESTER`) las filas siguen en *Pending* para el día siguiente.
     Una petición desde una dirección fuera de `ALLOWED_REQUESTER_DOMAINS` se procesa, pero el informe va al agente del inmueble, nunca a esa dirección.
     El solicitante es la dirección que verifica Google Forms (columna *Dirección de correo electrónico* o *Email address*) cuando la hoja la tiene; un
     *Agent email* escrito a mano solo se usa si no, y los límites diarios cuentan la dirección verificada. Una petición se identifica por su *Marca temporal*
     (tal como la muestra la hoja), así que ordenar o borrar filas no hace que se reintente ni que se pierda; el número de fila queda solo para las personas.
     Una petición cuyo correo no se pudo enviar (el envío la marcó `ERROR` con el informe ya escrito) queda como *Error* y no vuelve sola a la cola: mira la carpeta
     *Enviados* de Gmail y ponla otra vez en *Pending* para reintentarla. Un informe que no se pudo escribir (una fila `ERROR` sin archivo) se reintenta en la siguiente ejecución.
   - Barrido: cada anuncio activo en el portal cuyos días sin contactos son 20, 31, 61, 91… (`sweepDue_`) se convierte en un trabajo,
     salvo que ya tenga uno del formulario ese día o un correo creado hoy (una segunda ejecución el mismo día no repite ningún informe del barrido).
   - Guarda la lista de trabajos como `_jobs_<runId>.json` y el estado (cursor, contadores) en las propiedades del script, y solo después cambia los estados
     del formulario, así que una ejecución detenida entre medias nunca pierde una petición.
2. **Lotes** (`processBatch_`)
   - Para cada trabajo: `buildReportModel_` → `renderReport_` → archivo HTML en la carpeta del día → `buildEmail_` → fila en la salida (estado `PENDING`).
   - La fila de salida y el cursor se guardan tras cada trabajo, y mientras el lote trabaja existe un activador de vigilancia `continueRun` (8 minutos),
     así que un lote detenido por Apps Script continúa en el siguiente trabajo. Si se detuvo entre la fila de salida y el cursor, reconoce la fila ya escrita y no pone el
     correo dos veces en cola; como mucho se vuelve a escribir el informe que se estaba generando al detenerse.
   - Las filas se añaden debajo de la última y la hoja crece cuando se llena (una hoja de Google nueva tiene 1.000 filas).
   - Pasados `BATCH_SECONDS` (270 s por defecto, contados desde el inicio de la ejecución, carga de datos incluida) programa `continueRun` un minuto después.
     Cada lote procesa al menos un trabajo, así que la ejecución no puede quedarse en bucle.
   - Un error en un inmueble se anota en la salida (`ERROR` + mensaje) y no detiene los demás.
3. **Cierra** (`finaliseRun_`)
   - Llama al webhook de n8n (solo `https`) con `{batch_id, reports}` y la cabecera `X-Webhook-Token`; cualquier respuesta que no sea 2xx se anota como aviso.
     Si falla, la ejecución horaria de n8n envía el lote igualmente.
   - Añade el registro en hora de la oficina (`yyyy-MM-dd HH:mm:ss`): trabajos, informes, errores, análisis de precio retenidos, lotes, bytes de BigQuery y coste (`USD_PER_TB`).
   - Borra primero el estado y después (cada paso protegido, para que un fallo no deje la ejecución abierta) manda a la papelera las carpetas
     de día de más de `RETENTION_DAYS` días creadas por el sistema (contienen `_data.json`; el resto de carpetas nunca se toca), o las borra definitivamente
     con `DELETE_PERMANENTLY` mediante el servicio avanzado de Drive (v3, declarado en `appsscript.json`; si no está activado van a la papelera y el
     registro lo dice), y vacía destinatarios, asunto y cuerpo de las filas `SENT`, `ERROR` y `SENDING` abandonadas de la salida con más de
     `OUTBOX_KEEP_DAYS` días (30), conservando las columnas de auditoría. Las filas `PENDING` nunca se tocan.
   - Sin `N8N_WEBHOOK_TOKEN` no se llama al webhook (queda un aviso en el registro): la ejecución horaria envía el lote.
   - BigQuery: cada consulta está limitada por `BQ_MAX_BYTES_BILLED` y por lo que quede de `BQ_MAX_BYTES_PER_RUN` para las seis juntas;
     la ejecución se detiene antes de pasarse.

## Columnas de la salida

`batch_id, created_at, status, kind, property_id, lang, to, cc, bcc, subject, body_html, file_id, file_name, file_url, price_published, request_row, sent_at, error, claimed_by, request_ts, claimed_at, attempts, requester`

`status`: `PENDING` (lo escribe Apps Script) → `SENDING` (lo reserva n8n: id de ejecución en `claimed_by`, hora en `claimed_at`, `attempts` + 1) → `SENT` o `ERROR` (lo escribe n8n).
`request_ts` es la marca temporal del formulario con la que n8n cierra la petición como *Done*; `request_row` es para las personas (y para filas de versiones anteriores).
`requester` es la dirección de la empresa que pidió el informe (`-` si no era una); con ella se cuentan los duplicados y el límite diario por persona, vaya a quien vaya el correo.
Una salida creada por una versión anterior recibe al final las columnas que le falten en la siguiente ejecución.

## Destinatarios

| | Para | Cc | Cco |
|---|---|---|---|
| Petición del formulario | quien lo pidió (si está permitido; si no, el agente del inmueble) | agente del inmueble (si es otra persona) + responsable de equipo | `BCC_BY_RECIPIENT[to]` |
| Barrido | agente del inmueble | responsable de equipo | `BCC_BY_RECIPIENT[to]` |

`CC_EXCLUDED` quita direcciones de Cc. `TEST_MODE` lo sustituye todo por `TEST_EMAIL`, antepone `[TEST]` y muestra los destinatarios reales en un aviso;
`TEST_MAX_PROPERTIES` limita el barrido, y solo mientras `TEST_MODE` está activo.

## Modelo del informe

`buildReportModel_` calcula cada cifra una vez y los textos en todos los idiomas (`sectionTexts_`). La página HTML incrusta el modelo como JSON
y se dibuja sola (`ReportClient.html`), así que el cambio de idioma, el simulador y la selección de comparables funcionan sin servidor.
El correo lee el mismo modelo, de modo que informe y correo nunca pueden contradecirse.

Criterios de cada párrafo (en `Analysis.gs` y `Texts.gs`):

- **Visibilidad:** no publicado / solo nuestra agencia / somos los primeros / estamos en la posición *n* de *m* agencias.
- **Contactos:** ninguno / *n* contactos, origen principal y su peso (redondeo simple); desde el día 20 sin contactos, una llamada a la acción.
- **Recomendación:** sin publicar en el portal → publicar (y, desde «por encima», también revisar el precio); precio retenido → valoración; desde «claramente por encima» → revisar el precio (ajustarlo, si no hay contactos),
  con el tamaño del paso en € y %, y dos etapas acordadas a partir de una rebaja del 15 %; «por encima» → vigilarlo (ajustarlo, si no hay contactos); por debajo del mercado → confirmar que es intencionado o,
  con poco interés (sin contactos, o tras dos meses como mucho un contacto al mes y ninguno en las dos últimas semanas), revisar antes presentación, visibilidad y las propias comparables; después visibilidad, presentación (sin contactos) y «mantener».
  El tramo sigue a la desviación tal como se muestra (redondeada a 0,1 %).
- **Precio:** desviación del €/m² pedido respecto a la referencia → uno de 9 tramos (de «muy por debajo del mercado» a «fuera de mercado»),
  cada uno con su recomendación; desde «por encima» (tramo 6) el informe lleva un precio propuesto: el menor entre P75 y el precio de mercado + 6,5 %, × superficie,
  redondeado a la baja a 5.000 €; tras `LONG_SILENCE_DAYS` (90) días sin contactos, el propio precio de mercado. El precio de mercado de la vivienda se muestra siempre
  a los 5.000 € más cercanos. La propuesta debe quedar al menos un 3 % (y 5.000 €) por debajo del precio actual: si no, se propone la rebaja mínima del 3 % siempre que no baje del
  precio de mercado; si tampoco, el precio de mercado; si tampoco, no hay precio propuesto. Una propuesta justo por encima de un filtro de búsqueda habitual (405.000 € cuando
  los compradores filtran «hasta 400.000 €») baja al filtro cuando está como mucho un 2 % por debajo y sigue a menos de un 2 % del precio de mercado. Por encima del precio de
  mercado pero aún dentro del rango P25–P75, los textos dicen las dos cosas.
- **Sin precio pedido, o precio retenido:** sin veredicto, sin gráfico de posición, y sin precio de mercado, rango, desviación, tramo ni precio propuesto en los datos de la página.
- **Escenarios:** precio actual, el **precio propuesto** cuando lo hay (la misma cifra que en la recomendación y en el correo), precio de mercado, precio alto de mercado
  (cuando no hay propuesta, y solo cuando supera el de mercado en al menos un 2 % y queda por debajo del precio pedido), un precio competitivo
  (alrededor de un 3 % por debajo del de mercado, nunca por encima de P25 + 3 %, entre un 2 y un 7 % por debajo del de mercado en múltiplos de 5.000 €, y solo por debajo del precio pedido)
  y la simulación del propietario, marcada en la fila con la que coincide cuando coincide con una.
- **Menos viviendas seleccionadas que el mínimo:** la página conserva las cifras de la selección, pero no propone ningún precio y avisa de que la muestra es demasiado pequeña.
- **Tiempo de venta:** cuánto estuvieron publicadas las viviendas similares ya retiradas (mediana, desde 3 viviendas); y la mediana de días publicados de las ya retiradas (normalmente vendidas)
  a precio de mercado (entre un 5 % por debajo y un 5 % por encima) frente a las de más de un 10 % por encima, en la misma búsqueda; solo con 8 o más retiradas en cada grupo y cuando las sobrevaloradas tardaron al menos un 15 % más.
  Un precio entre los dos grupos, o por debajo de ellos, recibe una estimación marcada con «≈».
- **Puntos fuertes:** hasta tres cosas que funcionan (exclusiva, primera posición, contactos, tendencia de visitas, visitas presenciales…).
- **Próximos pasos:** revisar / ajustar / vigilar / mantener / confirmar el precio o tasar, publicar o visibilidad, presentación (solo en anuncios publicados sin contactos o que pierden visitas), seguimiento y fecha de la próxima revisión (`NEXT_REVIEW_DAYS`, que pasa al siguiente día laborable si cae en fin de semana o en uno de los `HOLIDAYS`), cada uno con quién se encarga.
- **Búsquedas de compradores:** con `SEARCH_PRICE_STEPS` el informe muestra el tramo de búsqueda del portal en que cae el precio y el umbral justo por debajo.
- **Precio no publicado:** no se pudo analizar, o confianza baja (pocas comparables, lejanas o distintas, o viviendas de más de 500 m²).
- **Cierres:** margen de negociación (mediana de 1 − precio de escritura / último precio publicado) solo con 3 o más cierres en el distrito.
- **Actividad en portal:** visitas de las últimas 4 semanas frente a las 4 anteriores; los contactos por e-mail son los contactos del portal de cada semana.

## Motor de comparables

Ver el resumen en el [README](../../README.es.md#el-motor-de-comparables). Las constantes están en `ENGINE`, al principio de `src/Comparables.gs`:
pesos de los atributos, escalas de distancia por tipo de inmueble, banda de superficie (0,5–1,7 × la del inmueble), límites de la elasticidad,
umbrales de similitud, tamaños mínimos de muestra, corte de cola, puntuación z de atípicos, la banda fija (`MAX_LOG_DEV`), el tope de peso (`MAX_WEIGHT_SHARE`, 15 %) y la tabla de estado (`CONDITION_FACTOR`).

Candidatas (`candidatesFor_`): misma operación y tipo, dentro de `CANDIDATE_RADIUS_M` (3 km pisos, 6 km casas, 8 km rústicas),
activas o retiradas en los últimos `MARKET_WITHDRAWN_MONTHS` meses, como máximo `MAX_COMPARABLES_PER_PROPERTY`.

## Esquema de datos

Las consultas de `src/Queries.gs` esperan estas tablas en `BQ_DATASET` (se pueden renombrar en las consultas: el resto del código solo lee los alias de columna; la importación
semanal de n8n usa `real_estate`, `properties`, `agents` y `portal_positioning` por su nombre):

| Tabla | Columnas clave |
|---|---|
| `properties` | property_id, address, town, district, neighbourhood, type, subtype, condition, area, rooms, baths, parking, terrace, garden, pool, lift, asking_price, lat, lon, portal_ad_id, portal_state, published_at, agent_id, status, operation, mandate, lang, viewings, exposes |
| `agents`, `teams` | agent_id, full_name, email, phone, team, office · team, lead_email |
| `leads` | property_id, source, created_at |
| `portal_positioning` | property_id, rank, package, agencies, file_date (lo carga cada semana la importación de n8n) |
| `portal_weekly_stats` | property_id, week_start, views, favourites, email_contacts |
| `market_listings` | market_id, town, district, type, subtype, condition, total_area, plot_area, terrace_area, bedrooms, bathrooms, price, lat, lon, status, end_date, days_on_market, listings, sources, operation, portal_ad_id, portal_state, listing_url |
| `closings` | town, district, listing_price, deed_price, deed_date |

Tipos y valores de los que depende el código:

| Columna | Tipo | Valores |
|---|---|---|
| `properties.status`, `operation` | STRING | solo se leen `available` y `sale` |
| `type` | STRING | `flat` (piso), `house` (casa), `country` (rústica); los mismos valores en `market_listings` |
| `subtype` | STRING | libre, pero con las mismas palabras en las dos tablas (`apartment`, `penthouse`, `duplex`, `detached`…) |
| `condition` | STRING | `new` (nueva), `good` (buen estado), `renovate` (a reformar) |
| `parking`, `terrace`, `garden`, `pool`, `lift` | INT64 | 1 = sí, 0 = no |
| `portal_ad_id`, `portal_state` | STRING | id del anuncio en el portal principal; `active` = publicado ahora. Sin los dos, la vivienda cuenta como no publicada |
| `published_at`, `file_date`, `week_start`, `end_date`, `deed_date` | DATE | |
| `leads.created_at` | TIMESTAMP | |
| `leads.source` | STRING | `PORTAL_A`, `PORTAL_B`, `PORTAL_C`, `WEBSITE`, `OTHER` (los nombres que ve el propietario: `LEAD_SOURCES` en `src/Texts.gs`) |
| `mandate`, `lang` | STRING | `exclusive` u `open` · `en` o `es` |
| `portal_positioning.rank` | INT64 | nuestro puesto entre las agencias que anuncian la vivienda, **0 = primero** |
| `portal_positioning.package`, `agencies` | STRING, INT64 | `regular`, `featured`, `top`, `top_plus` · cuántas agencias anuncian la vivienda, la nuestra incluida |
| `market_listings.status` | STRING | `active`; cualquier otro valor se lee como retirada y necesita su `end_date` |
| `area`, `total_area`, precios, `lat`, `lon` | NUMERIC o FLOAT64 | m², €, grados decimales |

## Flujos de n8n

- **`report-mailer.workflow.json`**: webhook (autenticación por cabecera) + ejecución horaria → lee la salida → filas a enviar (`PENDING`, más las `SENDING`
  abandonadas hace 30 minutos) → de una en una → busca el archivo del informe en Drive (existe, no está en la papelera, su carpeta es una carpeta de día de la de informes) →
  comprueba la fila (cada destinatario en `ALLOWED_DOMAINS`, un nombre de archivo de informe, las comprobaciones de Drive) → la vuelve a leer y solo la reserva si nadie la ha
  cambiado (`SENDING`, `claimed_by` = id de ejecución, `claimed_at`, `attempts`) → espera 5 segundos → la lee otra vez y sigue solo si la reserva sigue siendo suya →
  descarga el informe → Gmail con adjunto → marca `SENT` → si venía del formulario, pone la petición en *Done* (localizada por `Timestamp`).
  Una comprobación, descarga o envío fallido va a una rama que marca la fila como `ERROR` y el bucle continúa. Los nodos que anotan el resultado (fila y petición) se intentan tres veces, para que
  un error momentáneo de Google no deje sin marcar un correo ya enviado. Una fila abandonada se reintenta una vez; tras dos
  intentos se marca `ERROR` («stuck») para que una persona mire la carpeta *Enviados* de Gmail antes de reenviarla. Sheets no tiene transacciones: un doble envío exigiría
  que dos ejecuciones reservaran la misma fila con más de 5 segundos de diferencia después de leerla ambas sin cambios; para descartarlo por completo, limita n8n a una
  ejecución de producción a la vez (`N8N_CONCURRENCY_PRODUCTION_LIMIT=1`).
  Las ejecuciones correctas no se guardan (contienen los correos); las fallidas sí, para diagnosticar. En n8n autoalojado, púrgalas con
  `EXECUTIONS_DATA_PRUNE=true` y `EXECUTIONS_DATA_MAX_AGE=168` (horas).
- **`mailer-alerts.workflow.json`**: flujo de errores. Elígelo en *Settings → Error workflow* del envío: cuando una ejecución del envío falla, manda por correo al
  equipo de datos el flujo, el nodo, el error y un enlace a la ejecución (sin contenido de los informes).
- **`weekly-positioning-import.workflow.json`**: subida por formulario (autenticación básica) del archivo semanal de posicionamiento del portal, CSV o XLSX → normaliza columnas →
  cruza con nuestra cartera (BigQuery) → borra las filas de esa semana (una vez por subida) → carga en `portal_positioning` (volver a subir una semana la sustituye) → añade a una hoja de histórico → resumen por equipo.
  Una fecha de archivo futura o de hace más de 120 días se rechaza antes de cargar nada.
  Las filas insertadas por streaming quedan en el búfer de streaming de BigQuery hasta unos 90 minutos y mientras tanto no se pueden borrar: vuelve a subir una semana corregida pasado ese tiempo.

Los tres son plantillas: impórtalos, conecta tus credenciales de Google y sustituye los valores `REPLACE_WITH_...` (el [paso 6](#despliegue) los enumera). Da a la credencial de Google Drive
acceso solo a la carpeta de informes (por ejemplo, una cuenta dedicada con la que se comparte la carpeta), no a todo un Drive. El manifiesto de Apps Script pide el permiso `drive` completo,
porque el sistema crea, lee y manda a la papelera carpetas de día dentro de una carpeta que ya existe: un motivo más para que el proyecto sea de una cuenta dedicada.

## Despliegue

Desplegar el sistema requiere permiso escrito del autor ([LICENSE](../../LICENSE), apartado 2c). Estos son los pasos de un despliegue con licencia.

1. **Formulario y hoja de peticiones.** Con la cuenta de Google dedicada de la agencia que será dueña del sistema (no la de una persona), crea el formulario en Google Forms con las preguntas *Property ID*, *Language* y *Reason* (*Agent email* es opcional).
   En *Configuración → Respuestas* recopila direcciones de correo **verificadas** y acepta respuestas solo de tu organización. Vincúlalo a una hoja de Google nueva:
   la pestaña de respuestas queda con `Timestamp, Email address, Property ID, Language, Reason`. Cambia el nombre de esa pestaña a `Requests` (o ajusta `REQUESTS_TAB`) y añade
   a mano una columna **`Status`** al final. Un formulario en español también funciona: Apps Script acepta *Marca temporal*, *Dirección de correo electrónico* (o *Correo electrónico*),
   *Referencia* o *Inmueble*, *Idioma* y *Estado*. El envío de n8n escribe en las columnas por su nombre exacto: deja `Timestamp` y `Status` como cabeceras, o cámbialas en sus nodos
   **Request -> Done** y **Request -> Done (by row)** (ver la primera nota del flujo).
   Las respuestas se quedan en esa hoja: el sistema nunca las borra, así que elimina las filas antiguas cuando ya no las necesites.
   Crea una hoja de Google vacía para la salida (sus pestañas se crean en la primera ejecución) y una carpeta de Drive para los informes.
2. **Apps Script.** Crea el proyecto desde la hoja de peticiones (*Extensiones → Apps Script*): el menú *Property reports* (`onOpen`) solo aparece en un proyecto vinculado
   a una hoja (usa el permiso `script.container.ui`); un proyecto independiente funciona igual, sin él. La misma cuenta dedicada es dueña del proyecto, de sus activadores y de la carpeta de informes.
   El manifiesto `src/appsscript.json` declara la zona horaria, los permisos y los servicios avanzados de BigQuery y Drive, así que tiene que llegar al proyecto tal cual.
   Copia los archivos a mano (muestra antes el manifiesto en *Configuración del proyecto*) o con [clasp](https://github.com/google/clasp) desde la raíz del repositorio:
   ```bash
   npm install -g @google/clasp
   clasp login          # con la cuenta dedicada; antes, activa la API de Apps Script en script.google.com/home/usersettings
   echo '{"scriptId":"ID_DE_TU_SCRIPT","rootDir":"src"}' > .clasp.json    # el id está en Configuración del proyecto; git ignora el archivo
   clasp push           # responde que sí cuando pregunte si sobrescribe el manifiesto
   ```
   No uses `clasp clone` aquí: descarga el proyecto vacío encima de `src/appsscript.json` y añade un archivo `Code`. Si ya lo hiciste, ejecuta `git checkout -- src/appsscript.json`
   y borra el archivo añadido. En un proyecto nuevo, borra el `Code.gs` vacío que crea Google (`clasp push` lo hace por ti).
   `SampleData.gs` (1,3 MB de datos ficticios) solo se lee con `DATA_SOURCE: 'sample'`: `.claspignore` lo deja fuera del proyecto; si copias a mano, no lo incluyas.
3. **BigQuery.** En el proyecto de Google Cloud de `BQ_PROJECT`: activa la API de BigQuery y vincula una cuenta de facturación (la importación semanal carga filas por streaming,
   que el entorno de pruebas gratuito no permite; una carga diaria de 2–3 GB queda dentro del 1 TB gratuito de consultas al mes; el almacenamiento por encima de 10 GB y las filas por streaming también se facturan, céntimos con tablas de este tamaño). Carga las tablas del [esquema de datos](#esquema-de-datos).
   Da a la cuenta de Apps Script *BigQuery Job User* en el proyecto y *BigQuery Data Viewer* en el conjunto de datos; da a la credencial de Google de n8n *BigQuery Job User*
   y *BigQuery Data Editor* en el conjunto de datos (escribe `portal_positioning`). Deja `BQ_MAX_BYTES_BILLED` y `BQ_MAX_BYTES_PER_RUN` como están salvo que el
   registro de ejecuciones muestre que hace falta. Limitan cada ejecución, no cada día: una segunda ejecución el mismo día reutiliza la caché del día y no consulta nada.
4. **Configuración.** Copia `config.example.js` a `src/config.js` y rellénalo, incluido `LISTING_URL_PATTERN` (la dirección de los anuncios de tu portal, `{id}` = id del anuncio), y cópialo al
   proyecto como los demás archivos (otro `clasp push`). Guarda `N8N_WEBHOOK_TOKEN` y `EDIT_KEY` en las Propiedades del script
   (*Configuración del proyecto → Propiedades del script*) en lugar de en el archivo: tienen prioridad sobre él. `EDIT_KEY` es una comodidad, no una contraseña: nunca reutilices una real
   (cada informe lleva un hash de ella, así que quien tenga un informe puede probar claves sin conexión).
   Empieza con `TEST_MODE: true`: todos los correos van a `TEST_EMAIL`, pero las peticiones del formulario se procesan igual y su estado cambia en la hoja real.
   Para probar sin tocar las peticiones de los agentes, pon también `RUN_FORM_REQUESTS: false` (solo barrido) o apunta `REQUESTS_SHEET_ID` a una copia de la hoja.
5. **Primera ejecución.** Ejecuta `dailyRun` una vez desde el editor para autorizar los permisos y después `installTriggers` (desde el editor, o desde el menú en un proyecto vinculado).
   Mira las pestañas *Outbox* y *Run log* y abre un informe de la carpeta del día.
6. **n8n.** Importa los tres flujos y crea las credenciales:

   | Credencial | Dónde se usa | Notas |
   |---|---|---|
   | Header Auth | envío, nodo del webhook | nombre `X-Webhook-Token`, valor = `N8N_WEBHOOK_TOKEN` |
   | Google Sheets | envío (hojas de salida y de peticiones), importación (hoja de histórico) | permiso de edición en esas hojas |
   | Google Drive | envío | solo la carpeta de informes |
   | Gmail | envío, avisos | la cuenta desde la que salen los correos |
   | Google BigQuery | importación | roles del paso 3 |
   | Basic Auth | importación, formulario de subida | usuario y contraseña de quien sube el archivo |

   En el nodo **Check row** del envío pon `ALLOWED_DOMAINS` (tiene que incluir el dominio de `TEST_EMAIL`, o las pruebas acaban en `ERROR`) y `REPORTS_FOLDER_ID`; sustituye los ids de las hojas de
   salida y de peticiones, y la dirección de avisos en el flujo de avisos. En la importación, sustituye el id del proyecto y, si tu conjunto de datos no es `real_estate`, cámbialo en sus tres nodos de
   BigQuery; crea una hoja con una pestaña vacía `Positioning` para el histórico semanal. Los flujos usan los nombres de pestaña `Outbox` y `Requests`: si cambias `QUEUE_TAB` o `REQUESTS_TAB`,
   cámbialos también ahí. En n8n autoalojado arráncalo con
   `N8N_CONCURRENCY_PRODUCTION_LIMIT=1` (una ejecución de producción a la vez; en n8n Cloud la concurrencia depende del plan). Elige el flujo de avisos en
   *Settings → Error workflow* del envío: un flujo de errores se ejecuta cuando se le llama y no hace falta activarlo. Activa el envío y la importación semanal.
7. **Puesta en marcha.** Déjalo unos días en modo prueba y lee los informes que llegan a `TEST_EMAIL`. Después, en `src/config.js`: `TEST_MODE: false`, `TEST_MAX_PROPERTIES: 0` y
   `RUN_FORM_REQUESTS: true` (con `REQUESTS_SHEET_ID` otra vez en la hoja real si probaste con una copia), y cópialo de nuevo al proyecto. Los correos puestos en cola en modo prueba siguen yendo a
   `TEST_EMAIL`; los anuncios barridos durante las pruebas cuentan como informados ese día. Los primeros correos reales salen con la siguiente ejecución diaria.

`EDIT_KEY` es cosmética: evita que un propietario edite un informe por descuido, no es un control de acceso (la página es un archivo que tiene quien la recibe).
El modo edición se abre añadiendo `#edit` o `?edit` a la dirección del informe; con `EDIT_KEY` vacía está desactivado.

## Pruebas y demo

`tools/load-gas.mjs` carga todos los `.gs` en una VM de Node junto con `tools/gas-shim.js`, una simulación en memoria de
SpreadsheetApp, DriveApp, PropertiesService, LockService, ScriptApp, UrlFetchApp, HtmlService y Utilities. `runDaily()` llama a
`dailyRun` y después a cada activador `continueRun` que programa, como haría Apps Script. `FIXED_NOW` fija «hoy» para que los resultados sean reproducibles.
`tests/run.mjs` (176 pruebas) también ejecuta el propio script del informe sobre un DOM simulado mínimo para comprobar lo que dibuja la página. Node 22 o posterior.
`tools/check-demo.mjs` abre todas las páginas de la demo en un navegador sin interfaz, usa sus controles y mide etiquetas y tablas a 320, 390, 768, 834, 1024 y 1440 px y tal como se imprimen en A4, en los dos idiomas.
