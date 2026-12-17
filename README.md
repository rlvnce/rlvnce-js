# @rlvnce/client

[![CI](https://github.com/rlvnce/rlvnce-js/actions/workflows/ci.yml/badge.svg)](https://github.com/rlvnce/rlvnce-js/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@rlvnce/client)](https://www.npmjs.com/package/@rlvnce/client)

TypeScript client for the RLVNCE public API. Zero runtime dependencies — uses Node.js built-in `fetch`.

## Installation

```bash
npm install @rlvnce/client
```

Requires Node.js >= 18.

## Quick Start

```typescript
import { RlvnceClient } from "@rlvnce/client";

const client = new RlvnceClient({ apiKey: "rlv_..." });

// Search a corpus
const results = await client.search("corpus-id", "machine learning", { limit: 10 });
console.log(results.results);

// List your corpora
const corpora = await client.listCorpora();
```

## Search

### Basic search

```typescript
const results = await client.search("corpus-id", "kubernetes deployment");
for (const hit of results.results) {
  console.log(`${hit.title} (${hit.score})`);
  console.log(`  ${hit.url}`);
  console.log(`  ${hit.snippet}`);
}
```

### Filters

Narrow results by URL prefix, content type, language, source, or date ranges:

```typescript
const results = await client.search("corpus-id", "authentication", {
  limit: 20,
  filters: {
    url_prefix: "https://docs.example.com/api/",  // domain/path filtering
    content_type: "text/html",                      // MIME type (prefix match: "text/" matches text/html, text/plain)
    lang: "en",                                     // language code
    source_id: "source-uuid",                       // restrict to one source
    changed_after: "2026-01-01T00:00:00Z",          // only recently changed docs
    created_after: "2025-06-01T00:00:00Z",          // first indexed after
    updated_before: "2026-03-01T00:00:00Z",         // last updated before
  },
});
```

### Attribute filters

Filter on document attributes using typed operators. Two kinds of attributes are available:

**System fields** (available on all corpora):

| Field | Type | Operators | Description |
|---|---|---|---|
| `_url` | string | `prefix` | Full URL including scheme. Use for domain/path filtering. |
| `_source` | string | `eq` | Source UUID. Filters to documents from a specific corpus source. |
| `_content_type` | string | `eq`, `prefix` | MIME type (e.g. `text/html`, `application/pdf`). |
| `_created_at` | datetime | `gt`, `gte`, `lt`, `lte`, `range` | When the document was first indexed. |
| `_updated_at` | datetime | `gt`, `gte`, `lt`, `lte`, `range` | When the document was last updated. |

**Corpus-defined attributes** (set via connector or attribute schema):

Connectors can define custom attributes on documents (e.g. `category`, `priority`, `tags`). These are typed fields with the following types and operators:

| Type | Operators |
|---|---|
| `string` | `eq`, `neq`, `in` |
| `integer`, `float` | `eq`, `neq`, `gt`, `gte`, `lt`, `lte`, `range` |
| `boolean` | `eq`, `neq` |
| `string_array` | `eq` (any element matches), `in` |

```typescript
const results = await client.search("corpus-id", "deploy", {
  attribute_filters: [
    // System field: only docs from a specific source
    { field: "_source", op: "eq", value: "01936f7b-..." },
    // System field: only PDFs
    { field: "_content_type", op: "eq", value: "application/pdf" },
    // System field: updated in the last month
    { field: "_updated_at", op: "gte", value: "2026-03-01T00:00:00Z" },
    // Corpus-defined: category equals "guide"
    { field: "category", op: "eq", value: "guide" },
    // Corpus-defined: priority above 3
    { field: "priority", op: "gte", value: 3 },
  ],
});
```

### Attribute boosts

Boost relevance scores for documents matching attribute criteria without excluding non-matching documents:

```typescript
const results = await client.search("corpus-id", "getting started", {
  attribute_boosts: [
    // Boost docs from the official docs domain
    { field: "_url", multiplier: 2.0, value: "https://docs.example.com/" },
    // Boost guides over reference docs
    { field: "category", multiplier: 1.5, value: "guide" },
    // Boost all high-priority docs regardless of value
    { field: "priority", multiplier: 1.3 },
  ],
});
```

### Combining filters and boosts

```typescript
const results = await client.search("corpus-id", "error handling", {
  limit: 10,
  offset: 0,
  filters: {
    url_prefix: "https://docs.example.com/",
    lang: "en",
    changed_after: "2026-01-01T00:00:00Z",
  },
  attribute_filters: [
    { field: "category", op: "in", value: "guide,tutorial" },
  ],
  attribute_boosts: [
    { field: "priority", multiplier: 2.0, value: 1 },
  ],
});
```

## Configuration

```typescript
const client = new RlvnceClient({
  apiKey: "rlv_...",                          // required
  baseUrl: "https://api.rlvnce.com",         // optional (default)
  timeout: 30_000,                            // optional, ms (default: 30000)
  maxRetries: 2,                              // optional (default: 2, set 0 to disable)
  retryDelay: 500,                            // optional, ms (default: 500, doubles each attempt)
  fetch: customFetch,                         // optional, custom fetch impl
  onRequest: ({ method, url, attempt }) => {  // optional, logging/telemetry hook
    console.log(`${method} ${url} (attempt ${attempt})`);
  },
  onResponse: ({ status, durationMs }) => {   // optional, logging/telemetry hook
    console.log(`${status} in ${durationMs}ms`);
  },
});
```

Retries use exponential backoff with jitter. A `Retry-After` header is respected; if it asks for more than 60 seconds the client stops retrying and throws (`err.retryAfterMs` holds the wait).

- **Reads and idempotent writes** (GET, PUT, PATCH, DELETE, and `search`, `subscribeCorpus`, `resetSource`): retried on 429, 500, 502, 503, 504, network errors and timeouts.
- **Other POSTs** (`createCorpus`, `addSources`, `triggerCrawl`, `createSubscription`, `sendMessage`, ...): retried only when the server surely did not act on the request: a 429, or a connection that was never made (refused, DNS failure, no route, connect timeout). A 5xx, a reset connection or a timeout is thrown at once, because the server may already have done the work and a retry could create a duplicate. Check the state (e.g. `listCrawls`) before you repeat such a call.

## API Reference

All methods accept an optional `signal?: AbortSignal` for cancellation (via `RequestOptions`).

### Search & Documents

#### `search(corpusId, query, options?)`

Full-text search over a corpus. See [Search](#search) section above for detailed filter/boost examples.

| Parameter | Type | Description |
|---|---|---|
| `corpusId` | `string` | UUID of the corpus to search |
| `query` | `string` | Search query (1-1000 characters) |
| `options.limit` | `number` | Max results to return (1-100, default 10) |
| `options.offset` | `number` | Results to skip for pagination |
| `options.filters` | `SearchFilters` | Content filters (see below) |
| `options.attribute_filters` | `AttributeFilter[]` | Attribute-based filters (see [Attribute filters](#attribute-filters)) |
| `options.attribute_boosts` | `AttributeBoost[]` | Attribute-based score boosts (see [Attribute boosts](#attribute-boosts)) |

**SearchFilters:**

| Field | Type | Description |
|---|---|---|
| `url_prefix` | `string` | Filter to URLs starting with this prefix (include scheme) |
| `source_id` | `string` | Filter to documents from a specific source (UUID) |
| `content_type` | `string` | Filter by MIME type (prefix match: `"text/"` matches `text/html`) |
| `lang` | `string` | Filter by language code (e.g. `"en"`) |
| `changed_after` | `string` | ISO 8601 — documents changed after this time |
| `published_after` | `string` | ISO 8601 — documents published after this time |
| `created_after` | `string` | ISO 8601 — documents first crawled after this time |
| `created_before` | `string` | ISO 8601 — documents first crawled before this time |
| `updated_after` | `string` | ISO 8601 — documents last updated after this time |
| `updated_before` | `string` | ISO 8601 — documents last updated before this time |

**Returns:** `SearchResponse` — `{ results: SearchResult[], total_count, query_time_ms, timing? }`; each result is `{ doc_id, url, title, snippet, score, attributes?, content_type?, created_at?, updated_at? }`

#### `viewCache(corpusId, documentId)`

View the cached version of a page by document ID.

| Parameter | Type | Description |
|---|---|---|
| `corpusId` | `string` | UUID of the corpus |
| `documentId` | `string` | Document ID (from search results as `doc_id`) |

#### `getDocument(corpusId, documentId)` *(deprecated — use `viewCache`)*

Fetch a document's full content and metadata.

| Parameter | Type | Description |
|---|---|---|
| `corpusId` | `string` | UUID of the corpus |
| `documentId` | `string` | Document ID (from search results as `doc_id`) |

**Returns:** `Document` — `{ url, title?, body?, headings?, language?, content_type?, created_at?, updated_at? }`

#### `listDocuments(corpusId, options?)`

Paginated document metadata list (no body content). Use `listAllDocuments()` for auto-pagination.

| Parameter | Type | Description |
|---|---|---|
| `corpusId` | `string` | UUID of the corpus |
| `options.limit` | `number` | Max documents per page (1-200, default 50) |
| `options.cursor` | `string` | Pagination cursor from previous response |

**Returns:** `DocumentsPage` — `{ corpus_id, documents: [{ document_id }], returned, cursor?, has_more }`

The filters `source_id`, `content_type`, `url_prefix`, `indexed_after` and `indexed_before` are deprecated: the API ignores them.

#### `listDocumentVersions(corpusId, documentId, options?)`

List historical versions of a document (paginated). Returns version IDs (UUIDv7, time-sorted).

| Parameter | Type | Description |
|---|---|---|
| `corpusId` | `string` | UUID of the corpus |
| `documentId` | `string` | Document ID (from search results as `doc_id`) |
| `options.limit` | `number` | Max versions per page (1-100, default 20) |
| `options.cursor` | `string` | Pagination cursor (version_id from previous page) |

**Returns:** `{ document_id, corpus_id, versions: VersionEntry[], has_more, cursor? }`

#### `getDocumentVersion(corpusId, documentId, versionId)`

Fetch a specific historical version of a document. Returns the full cached content as it was at crawl time. Counts against the document fetch quota.

| Parameter | Type | Description |
|---|---|---|
| `corpusId` | `string` | UUID of the corpus |
| `documentId` | `string` | Document ID (from search results as `doc_id`) |
| `versionId` | `string` | Version ID (UUIDv7, from `listDocumentVersions`) |

**Returns:** `Document` — `{ url, title?, body?, headings?, language?, content_type?, created_at?, updated_at? }`

#### `sampleDocuments(corpusId, options?)`

Fetch N random documents for extraction quality spot-checks.

| Parameter | Type | Description |
|---|---|---|
| `corpusId` | `string` | UUID of the corpus |
| `options.n` | `number` | Number of documents to sample (1-20, default 5) |

#### `listChanges(corpusId, options?)`

Change feed since a timestamp with cursor pagination. Use `listAllChanges()` for auto-pagination.

| Parameter | Type | Description |
|---|---|---|
| `corpusId` | `string` | UUID of the corpus |
| `options.since` | `string` | ISO 8601 — changes after this time |
| `options.limit` | `number` | Max changes to return (default 50, max 1000) |
| `options.cursor` | `string` | Pagination cursor from previous response |
| `options.event_types` | `string` | Comma-separated: `"created"`, `"updated"`, `"deleted"` (`options.types` still works, deprecated) |

**Returns:** `ChangesPage` — `{ changes: [{ event_id, document_id, event_type, url?, title?, occurred_at }], cursor?, has_more }`

---

### Corpora

#### `listCorpora(options?)`

List your corpora and the catalog corpora you subscribe to. Without `limit`, all are returned.

| Parameter | Type | Description |
|---|---|---|
| `options.limit` | `number` | Max corpora to return (1-100). Omit for all |
| `options.offset` | `number` | Number to skip (>= 0) |
| `options.status` | `string` | Exact status: `"creating"`, `"active"` or `"deleting"` |

**Returns:** `Corpus[]` — a plain array (`{ id, name, description?, status, ownership, ... }`)

#### `getCorpus(corpusId)`

Full corpus detail including sources and policy (fetched in parallel).

**Returns:** `CorpusDetail` — corpus fields + `policy?` + `sources?`

#### `createCorpus(params)` (composite)

Create a corpus with optional sources and policies in a single call. Orchestrates up to 3 API calls (create → add sources → set policy). Throws `RlvnceCompositeError` on partial failure.

| Parameter | Type | Description |
|---|---|---|
| `params.name` | `string` | Corpus name (1-200 chars) |
| `params.description` | `string?` | Optional description (max 2000 chars) |
| `params.sources` | `SourceInput[]?` | Source URLs to add after creation |
| `params.crawl_policy` | `CrawlPolicy?` | Crawl policy settings |
| `params.search_policy` | `SearchPolicy?` | Search ranking policy |
| `params.connector_app_id` | `string?` | Connector app UUID (default: web connector) |
| `params.ranker_app_id` | `string?` | Ranker app UUID (default: standard ranker) |
| `params.connector_config` | `Record?` | Opaque connector-specific config |

**Returns:** `CreateCorpusResult` — `{ corpus, sources?, policy? }`

#### `updateCorpus(corpusId, params)` (composite)

Update metadata and/or policies. Policy fields are merged with existing values — only fields you specify change. Throws `RlvnceCompositeError` on partial failure.

| Parameter | Type | Description |
|---|---|---|
| `corpusId` | `string` | UUID of the corpus |
| `params.name` | `string?` | New name |
| `params.description` | `string?` | New description |
| `params.crawl_policy` | `CrawlPolicy?` | Crawl policy fields to update (merged) |
| `params.search_policy` | `SearchPolicy?` | Search policy fields to update (merged) |

**Returns:** `UpdateCorpusResult` — `{ corpus?, policy? }`

#### `deleteCorpus(corpusId, corpusName)`

Delete a corpus. Both ID and name are required — the name is verified against the actual corpus before deletion to prevent accidental deletion.

| Parameter | Type | Description |
|---|---|---|
| `corpusId` | `string` | UUID of the corpus |
| `corpusName` | `string` | Corpus name (must match — safety check) |

#### `cloneCorpus(sourceCorpusId, params)` (composite)

Create a new corpus pre-populated with sources (and optionally policy) from an existing corpus. Throws `RlvnceCompositeError` on partial failure.

| Parameter | Type | Description |
|---|---|---|
| `sourceCorpusId` | `string` | UUID of the corpus to clone from |
| `params.name` | `string` | Name for the new corpus (1-200 chars) |
| `params.description` | `string?` | Optional description |
| `params.source_filter` | `object?` | Filter which sources to copy |
| `params.source_filter.source_ids` | `string[]?` | Only copy these source IDs |
| `params.source_filter.source_urls` | `string[]?` | Only copy sources matching these URLs |
| `params.copy_policy` | `boolean?` | Copy crawl and search policy (default: `true`) |

**Returns:** `CloneCorpusResult` — `{ source_corpus, corpus, sources, policy? }`

#### `getCorpusMetrics(corpusId)`

Computed corpus health snapshot.

**Returns:** `CorpusMetrics` — `{ document_count?, storage_bytes?, source_count?, freshness_lag_hours?, crawl_success_rate? }`

---

### Sources

#### `addSources(corpusId, sources)`

Add source URLs to a corpus. Each source is added individually — partial failures return per-source errors.

| Parameter | Type | Description |
|---|---|---|
| `corpusId` | `string` | UUID of the corpus |
| `sources` | `SourceInput[]` | Array of `{ url, source_config? }`. `source_config.url` is set from `url` unless you give it |

**Returns:** `Array<{ url, source?, error? }>` — per-source results

#### `removeSource(corpusId, sourceId)`

Remove a source and its indexed documents from a corpus.

#### `listSources(corpusId)`

List all sources for a corpus.

**Returns:** `Source[]` — `{ id, url, source_config?, config_override_enabled, connector_config_override?, crawl_defense_override?, auto_configure, doc_count, error_count, consecutive_failures, last_crawled_at?, last_error_type? }`

#### `getSourceStats(corpusId, sourceId)`

Detailed per-source crawl stats.

**Returns:** `SourceStats` — the same fields as a `Source`

#### `listSourceUrls(corpusId, sourceId, options?)`

List indexed URLs for a source. Use `listAllSourceUrls()` for auto-pagination.

| Parameter | Type | Description |
|---|---|---|
| `options.limit` | `number` | Max URLs per page (1-200, default 50) |
| `options.cursor` | `string` | Pagination cursor |

#### `updateSource(corpusId, sourceId, update)`

Update a source. Give at least one field.

| Parameter | Type | Description |
|---|---|---|
| `corpusId` | `string` | UUID of the corpus |
| `sourceId` | `string` | UUID of the source |
| `update.source_config` | `Record<string, unknown>` | Merged with the current config — unmentioned fields are preserved |
| `update.config_override_enabled` | `boolean` | Whether the overrides below apply |
| `update.connector_config_override` | `Record<string, unknown>` | Replaces the whole override. `{}` clears it (`null` is ignored by the API) |
| `update.crawl_defense_override` | `CrawlDefenseOverride` | `max_urls_per_host`, `max_urls_per_prefix`, `max_urls_per_template`, `max_duplicate_content_pages`, `prefix_depth`, `circuit_breaker_threshold` (1-1000). Replaces the whole override |
| `update.auto_configure` | `boolean` | Auto-detect source config before the next crawl |

```typescript
await client.updateSource(corpusId, sourceId, {
  config_override_enabled: true,
  crawl_defense_override: { prefix_depth: 3 },
});
```

The 1.1 form `updateSource(corpusId, sourceId, sourceConfig)` still works and is deprecated: an object whose keys are not all field names above is taken as a `source_config`.

---

### Crawls

#### `triggerCrawl(corpusId, options?)`

Start a crawl for a corpus. Returns 409 if a crawl is already running.

| Parameter | Type | Description |
|---|---|---|
| `corpusId` | `string` | UUID of the corpus |
| `options.force` | `boolean?` | Force recrawl ignoring freshness checks |
| `options.source_id` | `string?` | Crawl only this source (UUID, mutually exclusive with `source_url`) |
| `options.source_url` | `string?` | Crawl source matching this URL (resolved to source_id internally) |

**Returns:** `CrawlJob` — `{ id, status }`

#### `cancelCrawl(corpusId, jobId)`

Cancel a running crawl job.

#### `getCrawlStatus(corpusId, jobId)`

Get crawl job progress.

**Returns:** `CrawlJob` — `{ id, status, pages_discovered?, pages_crawled?, pages_failed?, pages_unchanged? }`

#### `listCrawls(corpusId, options?)`

Crawl history. Use `listAllCrawls()` for auto-pagination.

| Parameter | Type | Description |
|---|---|---|
| `options.limit` | `number` | Max jobs to return (1-100, default 20) |
| `options.offset` | `number` | Number to skip |

#### `listCrawlResults(corpusId, jobId, options?)`

**Deprecated.** The server removed per-URL crawl results and answers `410 Gone`. Use the job counters from `getCrawlStatus()` and `listCrawlErrors()` instead. `listAllCrawlResults()` is deprecated for the same reason.

| Parameter | Type | Description |
|---|---|---|
| `options.status` | `string?` | Filter: comma-separated (`"completed,failed,unchanged,pending,enqueued"`) |
| `options.limit` | `number` | Max results (1-100, default 50) |
| `options.cursor` | `string` | Pagination cursor |

#### `listCrawlErrors(corpusId, jobId, options?)`

Failed URLs from a crawl job. Use `listAllCrawlErrors()` for auto-pagination.

| Parameter | Type | Description |
|---|---|---|
| `options.limit` | `number` | Max errors (1-500, default 100) |
| `options.cursor` | `string` | Pagination cursor |

**Returns items:** `CrawlError` — `{ url, error_type?, http_status?, message? }`

#### `getCrawlSchedule(corpusId)`

Get crawl schedule configuration.

**Returns:** `CrawlSchedule` — `{ corpus_id, schedule, auto_crawl_active, last_completed_at?, next_crawl_at?, is_overdue, crawl_active }`

---

### Policies

#### `updateSearchPolicy(corpusId, policy)` (composite)

Update search ranking policy. Fields are merged with existing policy — only fields you specify change.

| Parameter | Type | Description |
|---|---|---|
| `corpusId` | `string` | UUID of the corpus |
| `policy.title_weight` | `number?` | BM25F weight for title field |
| `policy.headings_weight` | `number?` | BM25F weight for headings |
| `policy.body_weight` | `number?` | BM25F weight for body |
| `policy.url_weight` | `number?` | BM25F weight for URL |
| `policy.meta_description_weight` | `number?` | BM25F weight for meta description |
| `policy.recency_boost` | `number?` | Boost factor for recently updated documents |
| `policy.recency_decay_rate` | `number?` | Decay rate for recency boost (higher = faster decay) |
| `policy.domain_boosts` | `Record<string, number>?` | Per-domain score multipliers (e.g. `{ "docs.example.com": 1.5 }`) |
| `policy.path_boosts` | `Record<string, number>?` | Per-path-prefix score multipliers (e.g. `{ "/api/": 2.0 }`) |

---

### Subscriptions

#### `createSubscription(corpusId, params)`

Create a webhook subscription for change events. Returns `signing_secret` only on creation.

| Parameter | Type | Description |
|---|---|---|
| `corpusId` | `string` | UUID of the corpus |
| `params.event_types` | `Array` | Event types: `"created"`, `"updated"`, `"deleted"` |
| `params.webhook_url` | `string` | HTTPS URL for webhook delivery |
| `params.batch_size` | `number?` | Events per batch (1-100, default 10) |
| `params.batch_interval_seconds` | `number?` | Seconds between batches (10-3600, default 60) |

**Returns:** `Subscription` — includes `signing_secret` (only returned on creation)

#### `listSubscriptions(corpusId, options?)`

List webhooks for a corpus.

| Parameter | Type | Description |
|---|---|---|
| `options.status` | `string?` | Filter: `"active"`, `"paused"`, or `"disabled"` |

**Returns:** `SubscriptionList` — `{ subscriptions: Subscription[] }`

---

### Catalog

#### `listCatalog(options?)`

Browse the published corpus catalog. Use `listAllCatalog()` for auto-pagination.

| Parameter | Type | Description |
|---|---|---|
| `options.category` | `string?` | Filter by category (exact match) |
| `options.search` | `string?` | Search by title or description |
| `options.limit` | `number` | Max entries (1-100, default 20) |
| `options.offset` | `number` | Number to skip |

#### `subscribeCorpus(corpusId)`

Subscribe to a published corpus for read-only search and change feed access.

#### `unsubscribeCorpus(corpusId)`

Remove a corpus subscription.

---

### Apps

#### `listApps(options?)`

List available connector and ranker apps. Use `listAllApps()` for auto-pagination.

| Parameter | Type | Description |
|---|---|---|
| `options.type` | `string?` | Filter: `"connector"` or `"ranker"` |
| `options.search` | `string?` | Search by app name |
| `options.limit` | `number` | Max apps (1-100, default 20) |
| `options.offset` | `number` | Number to skip |

#### `getApp(appId)`

Get a specific app's details including versions and schemas.

---

### Usage

#### `getUsage(options?)`

Current metered usage counters.

| Parameter | Type | Description |
|---|---|---|
| `options.period` | `string?` | Billing period in `YYYY-MM` format (e.g. `"2026-03"`) |

**Returns:** `UsageCounter[]` — one `{ meter, period, count, corpus_id?, updated_at, ... }` per meter (`queries`, `crawl_pages`, `document_fetches`, `storage_bytes`, `crawl_bytes`) and corpus

#### `getLimits()`

Plan limits and remaining quota.

**Returns:** `Limits` — `{ plan: { tier, name, max_corpora, included_searches, ... }, usage: { corpora, api_keys, searches_this_month, ingestions_this_month, extracts_this_month, indexed_docs } }`, each usage entry `{ current, limit }` (`limit` null when unlimited)

### Messages

#### `sendMessage({ subject, message })`

Send a message to the RLVNCE team: feedback, a question, a problem. The API caps messages per day and answers 429 past the cap.

| Parameter | Type | Description |
|---|---|---|
| `subject` | `string` | 1-200 characters |
| `message` | `string` | 1-5000 characters |

**Returns:** `SendMessageResult` — `{ id, subject, created_at }`

---

### Crawl Policy

Used in `createCorpus` and `updateCorpus`:

| Field | Type | Description |
|---|---|---|
| `schedule` | `string?` | `"manual"`, `"hourly"`, `"daily"`, or `"weekly"` |
| `max_documents` | `number?` | Max total documents to crawl per run |
| `max_bytes_per_day` | `number?` | Max bytes to download per day |
| `connector_config` | `Record?` | Connector-specific: `depth_limit`, `rate_limit_per_domain`, `concurrency`, `strip_tracking_params`, `follow_canonical`, `respect_robots_txt`, `ssl_verify`, `custom_user_agent` |

## Pagination

Every paginated endpoint has two variants:

```typescript
// Single page — you manage pagination
const page = await client.listCrawls(corpusId, { limit: 20, offset: 0 });
console.log(page.jobs, page.total);

// Auto-iterate all pages — async generator
for await (const job of client.listAllCrawls(corpusId)) {
  console.log(job.id, job.status);
}
```

| Helper | Reads | Pages by |
|---|---|---|
| `listAllCorpora` | plain array | one request (the endpoint returns every corpus) |
| `listAllCrawls` | `jobs` | `limit`/`offset` until `total` |
| `listAllCatalog` | `entries` | `limit`/`offset` until `total` |
| `listAllApps` | `apps` | `limit`/`offset` until `total` |
| `listAllDocuments` | `documents` | `cursor` while `has_more` |
| `listAllChanges` | `changes` | `cursor` while `has_more` |
| `listAllSourceUrls` | `urls` | `cursor` while `has_more` |
| `listAllCrawlErrors` | `errors` | `next_cursor` until `null` |

`paginateOffset(fn, options, itemsKey)` and `paginateCursor(fn, options, itemsKey, cursorKey)` are exported for custom use; both accept a page that is a plain array.

## Error Handling

```typescript
import { RlvnceApiError, RlvnceCompositeError } from "@rlvnce/client";

try {
  await client.search("bad-id", "query");
} catch (e) {
  if (e instanceof RlvnceApiError) {
    console.log(e.status);    // 404
    console.log(e.code);      // "NOT_FOUND"
    console.log(e.message);   // "Corpus not found"
    console.log(e.retryable); // false
  }
}
```

### Composite operations

`createCorpus`, `updateCorpus`, `cloneCorpus` orchestrate multiple API calls. If an early step succeeds but a later step fails, they throw `RlvnceCompositeError` with partial results:

```typescript
try {
  await client.createCorpus({
    name: "My Corpus",
    sources: [{ url: "https://bad-url" }],
  });
} catch (e) {
  if (e instanceof RlvnceCompositeError) {
    console.log(e.partialResult); // { corpus: { id: "..." }, sources: [...] }
    console.log(e.errors);        // [{ step: "add source ...", error: ... }]
  }
}
```

## Development

```bash
cd clients/rlvnce-js
pnpm install
pnpm run lint       # tsc --noEmit
pnpm test           # vitest
pnpm run build      # tsup → dist/ (ESM + CJS + .d.ts)
```
