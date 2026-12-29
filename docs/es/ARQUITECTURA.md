[English](../ARCHITECTURE.md) · **Español**

# Arquitectura

## Componentes

| Componente | Papel | Archivos |
|---|---|---|
| Formulario de Google + hoja | Los agentes piden un informe (inmueble, idioma, motivo). Columna de estado: *Pending → In queue → Done* (o *Not found*, *Duplicate*) | (los tuyos) |
| Apps Script | Ejecución diaria: elige el trabajo, carga datos, estudia cada inmueble, genera el informe y deja el correo en cola | `src/*` |
| BigQuery | Cartera, contactos, posicionamiento y estadísticas semanales del portal, feed de mercado, cierres | `src/Queries.gs` |
| Google Drive | Una carpeta por día (`AAAA-MM-DD`) con los informes y la caché de datos del día; a los 7 días va a la papelera de Drive (que Drive vacía a los 30 días aproximadamente) o, con `DELETE_PERMANENTLY`, se borra definitivamente | |
| Hoja de salida | Una fila por correo (pestaña `Outbox`) y una por ejecución (pestaña `Run log`) | |
| n8n | Envía los correos con Gmail, marca las filas *SENT*, cierra las peticiones; importa el archivo semanal de posicionamiento | `n8n/*.json` |

## Ejecución diaria

`dailyRun()` es un activador por tiempo (`installTriggers()` lo crea a la hora `RUN_HOUR` en `TIMEZONE`, Europe/Madrid por defecto; Apps Script lanza un activador horario en algún momento de esa hora, así que la ejecución empieza entre las 9 y las 10). Toma un bloqueo del script y:

0. **Recuperación.** Si una ejecución de un día anterior quedó sin terminar (Apps Script la detuvo), se cierra: sus peticiones del formulario aún *In queue* vuelven a *Pending* y se atienden hoy.

1. **Prepara** (`prepareRun_`)
   - Carga los datos del día: de la caché `_data.json` de Drive si existe; si no, de BigQuery (seis consultas), y guarda la caché.
   - Lee la hoja del formulario. Cada fila *Pending* se convierte en un trabajo y pasa a *In queue*; una fila que quedó en *In queue* sin correo en la salida
     (una ejecución que se detuvo justo después de marcarla) se reintenta. Los inmuebles desconocidos quedan como *Not found*; el mismo inmueble pedido otra vez
     por la misma persona ese día queda como *Duplicate*; por encima de `MAX_FORM_REPORTS_PER_DAY` (o `MAX_FORM_REPORTS_PER_REQUESTER`) las filas siguen en *Pending* para el día siguiente.
     Una petición desde una dirección fuera de `ALLOWED_REQUESTER_DOMAINS` se procesa, pero el informe va al agente del inmueble, nunca a esa dirección.
     El solicitante es la dirección que verifica Google Forms (columna *Dirección de correo electrónico* o *Email address*) cuando la hoja la tiene; un
     *Agent email* escrito a mano solo se usa si no, y los límites diarios cuentan la dirección verificada. Una petición se identifica por su *Marca temporal*
     (tal como la muestra la hoja), así que ordenar o borrar filas no hace que se reintente ni que se pierda; el número de fila queda solo para las personas.
   - Barrido: cada anuncio activo en el portal cuyos días sin contactos son 20, 31, 61, 91… (`sweepDue_`) se convierte en un trabajo,
     salvo que ya tenga uno del formulario ese día o un correo creado hoy (una segunda ejecución el mismo día no repite ningún informe del barrido).
   - Guarda la lista de trabajos como `_jobs_<runId>.json` y el estado (cursor, contadores) en las propiedades del script, y solo después cambia los estados
     del formulario, así que una ejecución detenida entre medias nunca pierde una petición.
2. **Lotes** (`processBatch_`)
   - Para cada trabajo: `buildReportModel_` → `renderReport_` → archivo HTML en la carpeta del día → `buildEmail_` → fila en la salida (estado `PENDING`).
   - La fila de salida y el cursor se guardan tras cada trabajo, y mientras el lote trabaja existe un activador de vigilancia `continueRun` (8 minutos),
     así que un lote detenido por Apps Script continúa en el siguiente trabajo; como mucho se vuelve a escribir el informe que se estaba generando al detenerse.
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

`batch_id, created_at, status, kind, property_id, lang, to, cc, bcc, subject, body_html, file_id, file_name, file_url, price_published, request_row, sent_at, error, claimed_by, request_ts, claimed_at, attempts`

`status`: `PENDING` (lo escribe Apps Script) → `SENDING` (lo reserva n8n: id de ejecución en `claimed_by`, hora en `claimed_at`, `attempts` + 1) → `SENT` o `ERROR` (lo escribe n8n).
`request_ts` es la marca temporal del formulario con la que n8n cierra la petición como *Done*; `request_row` es para las personas (y para filas de versiones anteriores).
Una salida creada por una versión anterior recibe las tres columnas nuevas al final en la siguiente ejecución.

## Destinatarios

| | Para | Cc | Cco |
|---|---|---|---|
| Petición del formulario | quien lo pidió (si está permitido; si no, el agente del inmueble) | agente del inmueble (si es otra persona) + responsable de equipo | `BCC_BY_RECIPIENT[to]` |
| Barrido | agente del inmueble | responsable de equipo | `BCC_BY_RECIPIENT[to]` |

`CC_EXCLUDED` quita direcciones de Cc. `TEST_MODE` lo sustituye todo por `TEST_EMAIL`, antepone `[TEST]` y muestra los destinatarios reales en un aviso;
`TEST_MAX_PROPERTIES` limita el barrido durante las pruebas.

## Modelo del informe

`buildReportModel_` calcula cada cifra una vez y los textos en todos los idiomas (`sectionTexts_`). La página HTML incrusta el modelo como JSON
y se dibuja sola (`ReportClient.html`), así que el cambio de idioma, el simulador y la selección de comparables funcionan sin servidor.
El correo lee el mismo modelo, de modo que informe y correo nunca pueden contradecirse.

Criterios de cada párrafo (en `Analysis.gs` y `Texts.gs`):

- **Visibilidad:** no publicado / solo nuestra agencia / somos los primeros / estamos en la posición *n* de *m* agencias.
- **Contactos:** ninguno / *n* contactos, origen principal y su peso (redondeo simple); desde el día 20 sin contactos, una llamada a la acción.
- **Recomendación:** sin publicar en el portal → publicar; precio retenido → valoración; desde «claramente por encima» → revisar el precio (ajustarlo, si no hay contactos);
  «por encima» → vigilarlo (ajustarlo, si no hay contactos); por debajo del mercado → confirmar que es intencionado; después visibilidad, presentación (sin contactos) y «mantener».
  El tramo sigue a la desviación tal como se muestra (redondeada a 0,1 %).
- **Precio:** desviación del €/m² pedido respecto a la referencia → uno de 9 tramos (de «muy por debajo del mercado» a «fuera de mercado»),
  cada uno con su recomendación; desde «claramente por encima» incluye un precio propuesto: el menor entre P75 y el precio de mercado + 6,5 %, × superficie,
  redondeado a la baja a 5.000 y siempre al menos 5.000 por debajo del precio actual (si no, no se muestra precio propuesto).
- **Sin precio pedido, o precio retenido:** sin veredicto, sin gráfico de posición, y sin precio de mercado, rango, desviación, tramo ni precio propuesto en los datos de la página.
- **Escenarios:** precio actual, precio de mercado, precio alto de mercado (solo cuando supera el de mercado en al menos un 2 % y queda por debajo del precio pedido), un precio competitivo
  (alrededor de un 3 % por debajo del de mercado, nunca por encima de P25 + 3 %, entre un 2 y un 7 % por debajo del de mercado en múltiplos de 5.000 €, y solo por debajo del precio pedido)
  y la simulación del propietario, marcada en la fila con la que coincide cuando coincide con una.
- **Tiempo de venta:** cuánto estuvieron publicadas las viviendas similares ya retiradas (mediana, desde 3 viviendas); y la mediana de días publicados de las ya retiradas (normalmente vendidas)
  a precio de mercado (≤ 5 % por encima) frente a las de más de un 10 % por encima, en la misma búsqueda; solo con 8 o más retiradas en cada grupo y cuando las sobrevaloradas tardaron al menos un 15 % más.
- **Puntos fuertes:** hasta tres cosas que funcionan (exclusiva, primera posición, contactos, tendencia de visitas, visitas presenciales…).
- **Próximos pasos:** revisar / ajustar / vigilar / mantener / confirmar el precio o tasar, publicar o visibilidad, presentación (solo en anuncios publicados sin contactos o que pierden visitas), seguimiento y fecha de la próxima revisión (`NEXT_REVIEW_DAYS`), cada uno con quién se encarga.
- **Búsquedas de compradores:** con `SEARCH_PRICE_STEPS` el informe muestra el tramo de búsqueda del portal en que cae el precio y el umbral justo por debajo.
- **Precio no publicado:** no se pudo analizar, o confianza baja (pocas comparables, lejanas o distintas, o viviendas de más de 500 m²).
- **Cierres:** margen de negociación (mediana de 1 − precio de escritura / último precio publicado) solo con 3 o más cierres en el barrio.
- **Actividad en portal:** visitas de las últimas 4 semanas frente a las 4 anteriores; los contactos por e-mail son los contactos del portal de cada semana.

## Motor de comparables

Ver el resumen en el [README](../../README.es.md#el-motor-de-comparables). Las constantes están en `ENGINE`, al principio de `src/Comparables.gs`:
pesos de los atributos, escalas de distancia por tipo de inmueble, banda de superficie (0,5–1,7 × la del inmueble), límites de la elasticidad,
umbrales de similitud, tamaños mínimos de muestra, corte de cola, puntuación z de atípicos, la banda fija (`MAX_LOG_DEV`), el tope de peso (`MAX_WEIGHT_SHARE`, 15 %) y la tabla de estado (`CONDITION_FACTOR`).

Candidatas (`candidatesFor_`): misma operación y tipo, dentro de `CANDIDATE_RADIUS_M` (3 km pisos, 6 km casas, 8 km rústicas),
activas o retiradas en los últimos `MARKET_WITHDRAWN_MONTHS` meses, como máximo `MAX_COMPARABLES_PER_PROPERTY`.

## Esquema de datos

Las consultas de `src/Queries.gs` esperan estas tablas en `BQ_DATASET` (se pueden renombrar: el resto del código solo lee los alias de columna):

| Tabla | Columnas clave |
|---|---|
| `properties` | property_id, address, town, district, neighbourhood, type, subtype, condition, area, rooms, baths, parking, terrace, garden, pool, lift, asking_price, lat, lon, portal_ad_id, portal_state, published_at, agent_id, status, operation, mandate, lang, viewings, exposes |
| `agents`, `teams` | agent_id, full_name, email, phone, team, office · team, lead_email |
| `leads` | property_id, source, created_at |
| `portal_positioning` | property_id, rank, package, agencies, file_date (lo carga cada semana la importación de n8n) |
| `portal_weekly_stats` | property_id, week_start, views, favourites, email_contacts |
| `market_listings` | market_id, town, district, type, subtype, condition, total_area, plot_area, terrace_area, bedrooms, bathrooms, price, lat, lon, status, end_date, days_on_market, listings, sources, operation, portal_ad_id, portal_state, listing_url |
| `closings` | town, district, listing_price, deed_price, deed_date |

## Flujos de n8n

- **`report-mailer.workflow.json`**: webhook (autenticación por cabecera) + ejecución horaria → lee la salida → filas a enviar (`PENDING`, más las `SENDING`
  abandonadas hace 30 minutos) → de una en una → busca el archivo del informe en Drive (existe, no está en la papelera, su carpeta es una carpeta de día de la de informes) →
  comprueba la fila (cada destinatario en `ALLOWED_DOMAINS`, un nombre de archivo de informe, las comprobaciones de Drive) → la vuelve a leer y solo la reserva si nadie la ha
  cambiado (`SENDING`, `claimed_by` = id de ejecución, `claimed_at`, `attempts`) → espera 5 segundos → la lee otra vez y sigue solo si la reserva sigue siendo suya →
  descarga el informe → Gmail con adjunto → marca `SENT` → si venía del formulario, pone la petición en *Done* (localizada por `Timestamp`).
  Una comprobación, descarga o envío fallido va a una rama que marca la fila como `ERROR` y el bucle continúa. Una fila abandonada se reintenta una vez; tras dos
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

Los tres son plantillas: impórtalos, conecta tus credenciales de Google y sustituye los valores `REPLACE_WITH_...`. Da a la credencial de Google Drive
acceso solo a la carpeta de informes (por ejemplo, una cuenta dedicada con la que se comparte la carpeta), no a todo un Drive.

## Despliegue

Desplegar el sistema requiere permiso escrito del autor ([LICENSE](../../LICENSE), apartado 2c). Estos son los pasos de un despliegue con licencia.

1. Crea una hoja de Google para las respuestas del formulario (pestaña `Requests`, columnas `Timestamp, Status, Agent email, Office, Team, Property ID, Language, Reason`)
   y otra vacía para la salida (las pestañas se crean en la primera ejecución). Crea una carpeta de Drive para los informes.
2. Crea un proyecto de Apps Script, activa el servicio avanzado de BigQuery (y Drive v3 si usas `DELETE_PERMANENTLY`; el manifiesto declara los dos) y copia los archivos de `src/` (con [clasp](https://github.com/google/clasp) o a mano).
   Haz que el formulario de peticiones acepte solo cuentas de la empresa y registre el e-mail verificado de quien responde (Google Forms: restringir al dominio, recopilar e-mails verificados).
3. Copia `config.example.js` a `src/config.js` y rellénalo. Empieza con `TEST_MODE: true`. Guarda `N8N_WEBHOOK_TOKEN` y `EDIT_KEY` en las
   Propiedades del script (Configuración del proyecto → Propiedades del script) en lugar de en el archivo: tienen prioridad sobre él.
4. Ejecuta `dailyRun` una vez desde el editor para autorizar los permisos y después `installTriggers`.
5. Importa los flujos de n8n, crea la credencial Header Auth (`X-Webhook-Token` = `N8N_WEBHOOK_TOKEN`), pon `ALLOWED_DOMAINS` y `REPORTS_FOLDER_ID` en el nodo de comprobación del envío,
   elige el flujo de avisos como flujo de errores del envío y actívalos. Pon en `LISTING_URL_PATTERN` la dirección de los anuncios de tu portal (`{id}` = id del anuncio).

`EDIT_KEY` es cosmética: evita que un propietario edite un informe por descuido, no es un control de acceso (la página es un archivo que tiene quien la recibe).
El modo edición se abre añadiendo `#edit` o `?edit` a la dirección del informe; con `EDIT_KEY` vacía está desactivado.

## Pruebas y demo

`tools/load-gas.mjs` carga todos los `.gs` en una VM de Node junto con `tools/gas-shim.js`, una simulación en memoria de
SpreadsheetApp, DriveApp, PropertiesService, LockService, ScriptApp, UrlFetchApp, HtmlService y Utilities. `runDaily()` llama a
`dailyRun` y después a cada activador `continueRun` que programa, como haría Apps Script. `FIXED_NOW` fija «hoy» para que los resultados sean reproducibles.
`tests/run.mjs` (114 pruebas) también ejecuta el propio script del informe sobre un DOM simulado mínimo para comprobar lo que dibuja la página. Node 22 o posterior.
