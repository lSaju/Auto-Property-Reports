/**
 * BIGQUERY
 * ---------------------------------------------------------------------------
 * One load per day: six queries, run once by the first batch, saved as JSON in the day's Drive
 * folder and reused by every later batch. The schema is generic (see docs/ARCHITECTURE.md):
 * adapt the table and column names to your warehouse, the rest of the code reads the aliases.
 *
 * Requires the BigQuery advanced service (appsscript.json) and a project with billing.
 */

var QUERIES = {
  // Our portfolio: properties for sale with their agent and team
  properties:
    'SELECT p.property_id, p.address, p.town, p.district, p.neighbourhood, p.type, p.subtype, p.condition,\n' +
    '       p.area, p.rooms, p.baths, p.parking, p.terrace, p.garden, p.pool, p.lift,\n' +
    '       p.asking_price, SAFE_DIVIDE(p.asking_price, p.area) AS unit_price, p.lat, p.lon,\n' +
    '       p.portal_ad_id, p.portal_state, CAST(p.published_at AS STRING) AS published_at, p.operation, p.mandate, p.lang,\n' +
    '       a.full_name AS agent_name, a.email AS agent_email, a.phone AS agent_phone, a.team, a.office, t.lead_email AS team_lead_email,\n' +
    '       p.viewings, p.exposes\n' +
    'FROM `{project}.{dataset}.properties` p\n' +
    'JOIN `{project}.{dataset}.agents` a USING (agent_id)\n' +
    'LEFT JOIN `{project}.{dataset}.teams` t ON t.team = a.team\n' +
    "WHERE p.status = 'available' AND p.operation = 'sale'",

  // Enquiries per property and source
  leads:
    'SELECT l.property_id, l.source, FORMAT_TIMESTAMP("%F %R", l.created_at) AS created_at\n' +
    'FROM `{project}.{dataset}.leads` l\n' +
    'JOIN `{project}.{dataset}.properties` p USING (property_id)\n' +
    "WHERE p.status = 'available'",

  // Latest weekly positioning file of the main portal: how many agencies advertise the same home, our rank
  positioning:
    'SELECT property_id, rank, package, agencies, CAST(file_date AS STRING) AS file_date\n' +
    'FROM `{project}.{dataset}.portal_positioning`\n' +
    'WHERE file_date = (SELECT MAX(file_date) FROM `{project}.{dataset}.portal_positioning`)',

  // Weekly statistics of each listing on the main portal (last 26 weeks)
  weekly:
    'SELECT property_id, CAST(week_start AS STRING) AS week_start, views, favourites, email_contacts\n' +
    'FROM `{project}.{dataset}.portal_weekly_stats`\n' +
    'WHERE week_start >= DATE_SUB(CURRENT_DATE(), INTERVAL 26 WEEK)',

  // Market feed: every agency's listings in the towns where we have properties
  market:
    'SELECT m.market_id, m.town, m.district, m.type, m.subtype, m.condition, m.total_area, m.plot_area, m.terrace_area,\n' +
    '       m.bedrooms, m.bathrooms, m.price, SAFE_DIVIDE(m.price, m.total_area) AS price_per_sqm, m.lat, m.lon,\n' +
    '       m.status, CAST(m.end_date AS STRING) AS end_date, m.days_on_market, m.listings, m.sources,\n' +
    '       m.operation, m.portal_ad_id, m.portal_state, m.listing_url\n' +
    'FROM `{project}.{dataset}.market_listings` m\n' +
    "WHERE m.operation = 'sale' AND m.price > 0 AND m.total_area > 0\n" +
    "  AND (m.status = 'active' OR m.end_date >= DATE_SUB(CURRENT_DATE(), INTERVAL {withdrawnMonths} MONTH))\n" +
    "  AND m.town IN (SELECT DISTINCT town FROM `{project}.{dataset}.properties` WHERE status = 'available')",

  // Closings of the last 12 months: last asking price vs deed price, per zone
  closings:
    'SELECT town, district, listing_price, deed_price\n' +
    'FROM `{project}.{dataset}.closings`\n' +
    'WHERE deed_date >= DATE_SUB(CURRENT_DATE(), INTERVAL 12 MONTH) AND listing_price > 0 AND deed_price > 0'
};

function sql_(name) {
  var c = getConfig_();
  return fill_(QUERIES[name], { project: c.BQ_PROJECT, dataset: c.BQ_DATASET, withdrawnMonths: c.MARKET_WITHDRAWN_MONTHS });
}

/** Runs a query and returns {rows: [{col: value}], bytes}. Numbers and booleans are typed from the schema. */
function bqQuery_(sql, maxBytes) {
  var c = getConfig_(), project = c.BQ_PROJECT;
  // maximumBytesBilled: a wrong query (a missing filter, a table that grew) fails at no cost instead of billing a full scan
  var limit = maxBytes > 0 ? Math.floor(maxBytes) : Number(c.BQ_MAX_BYTES_BILLED);
  var res = BigQuery.Jobs.query({ query: sql, useLegacySql: false, timeoutMs: 120000, maximumBytesBilled: String(limit) }, project);
  var jobId = res.jobReference.jobId, location = res.jobReference.location;
  while (!res.jobComplete) {
    Utilities.sleep(1000);
    res = BigQuery.Jobs.getQueryResults(project, jobId, { location: location });
  }
  var fields = res.schema.fields, rows = [], page = res;
  for (;;) {
    (page.rows || []).forEach(function (r) {
      var o = {};
      fields.forEach(function (f, i) {
        var v = r.f[i].v;
        if (v === null || v === undefined) o[f.name] = null;
        else if (/INT|FLOAT|NUMERIC/.test(f.type)) o[f.name] = Number(v);
        else if (f.type === 'BOOLEAN') o[f.name] = v === 'true';
        else o[f.name] = v;
      });
      rows.push(o);
    });
    if (!page.pageToken) break;
    page = BigQuery.Jobs.getQueryResults(project, jobId, { pageToken: page.pageToken, location: location });
  }
  // Billed bytes (BigQuery rounds each query up to 10 MB) are what the budget counts; processed bytes when not reported
  return { rows: rows, bytes: Number(res.totalBytesBilled || res.totalBytesProcessed || 0) };
}
