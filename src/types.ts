// ---------------------------------------------------------------------------
// Client configuration
// ---------------------------------------------------------------------------

export interface RlvnceClientOptions {
  /** API key (starts with "rlv_"). */
  apiKey: string;
  /** Base URL of the RLVNCE API. Defaults to "https://api.rlvnce.com". */
  baseUrl?: string;
  /** Request timeout in milliseconds. Defaults to 30000. */
  timeout?: number;
  /** Custom fetch implementation. Defaults to globalThis.fetch. */
  fetch?: typeof globalThis.fetch;
  /** Maximum number of retries on retryable errors (429, 500, 502, 503, 504, network). Defaults to 2. Set to 0 to disable. */
  maxRetries?: number;
  /** Initial retry delay in milliseconds. Doubles on each attempt. Defaults to 500. */
  retryDelay?: number;
  /** Called before each HTTP request. Use for logging or telemetry. */
  onRequest?: (request: RequestInfo) => void;
  /** Called after each HTTP response (including errors). Use for logging or telemetry. */
  onResponse?: (response: ResponseInfo) => void;
}

/** Info passed to the onRequest hook. */
export interface RequestInfo {
  method: string;
  url: string;
  attempt: number;
}

/** Info passed to the onResponse hook. */
export interface ResponseInfo {
  method: string;
  url: string;
  status: number;
  durationMs: number;
  attempt: number;
  retryable: boolean;
}

/** Options that can be passed to individual method calls. */
export interface RequestOptions {
  /** AbortSignal for user-initiated cancellation. */
  signal?: AbortSignal;
}

// ---------------------------------------------------------------------------
// Common
// ---------------------------------------------------------------------------

export interface PaginatedOffset<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface PaginatedCursor<T> {
  items: T[];
  cursor: string | null;
}

// ---------------------------------------------------------------------------
// Corpora
// ---------------------------------------------------------------------------

export interface Corpus {
  id: string;
  name: string;
  description?: string;
  /** "creating", "active" or "deleting". */
  status?: CorpusStatus;
  tenant_id?: string;
  version_retention?: number;
  created_by?: string;
  /** "owned" for your corpora, "subscribed" for catalog corpora you subscribe to. */
  ownership?: string;
  document_count?: number;
  connector_app_id?: string;
  ranker_app_id?: string;
  created_at?: string;
  updated_at?: string;
  [key: string]: unknown;
}

/** Corpus lifecycle status. Other strings are allowed for forward compatibility. */
export type CorpusStatus = "creating" | "active" | "deleting" | (string & {});

export interface ListCorporaOptions extends RequestOptions {
  /** Max corpora to return (1-100). Without it, all corpora are returned. */
  limit?: number;
  /** Corpora to skip (>= 0). */
  offset?: number;
  /** Return only corpora with this exact status. */
  status?: CorpusStatus;
}

export interface CreateCorpusParams extends RequestOptions {
  name: string;
  description?: string;
  sources?: SourceInput[];
  crawl_policy?: CrawlPolicy;
  search_policy?: SearchPolicy;
  connector_app_id?: string;
  ranker_app_id?: string;
  connector_config?: Record<string, unknown>;
}

export interface CreateCorpusResult {
  corpus: Corpus;
  sources?: Array<{ url: string; source?: unknown; error?: string }>;
  policy?: Policy;
}

export interface UpdateCorpusParams extends RequestOptions {
  name?: string;
  description?: string;
  crawl_policy?: CrawlPolicy;
  search_policy?: SearchPolicy;
}

export interface UpdateCorpusResult {
  corpus?: Corpus;
  policy?: Policy;
}

export interface DeleteCorpusResult {
  deleted: true;
  corpus_id: string;
  corpus_name: string;
}

export interface CloneCorpusParams extends RequestOptions {
  name: string;
  description?: string;
  source_filter?: {
    source_ids?: string[];
    source_urls?: string[];
  };
  copy_policy?: boolean;
}

export interface CloneCorpusResult {
  source_corpus: { id: string; name?: string };
  corpus: Corpus;
  sources: Array<{ url: string; source?: unknown; error?: string }>;
  policy?: Policy;
}

export interface CorpusDetail extends Corpus {
  policy?: Policy | null;
  /** The corpus's sources, or null if they could not be read. */
  sources?: Source[] | null;
}

export interface CorpusMetrics {
  document_count?: number;
  storage_bytes?: number;
  source_count?: number;
  freshness_lag_hours?: number;
  crawl_success_rate?: number;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Policies
// ---------------------------------------------------------------------------

export interface CrawlPolicy {
  schedule?: "manual" | "hourly" | "daily" | "weekly";
  max_documents?: number;
  max_bytes_per_day?: number;
  connector_config?: Record<string, unknown>;
}

export interface SearchPolicy {
  title_weight?: number;
  headings_weight?: number;
  body_weight?: number;
  url_weight?: number;
  meta_description_weight?: number;
  recency_boost?: number;
  recency_decay_rate?: number;
  domain_boosts?: Record<string, number>;
  path_boosts?: Record<string, number>;
}

export interface Policy {
  crawl?: CrawlPolicy;
  search?: SearchPolicy;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------------

export interface SourceInput {
  url: string;
  /** Connector input. `url` is filled in from `SourceInput.url` unless given here. */
  source_config?: Record<string, unknown>;
}

/** Per-source crawl defense limits. Unknown keys are rejected by the API. */
export interface CrawlDefenseOverride {
  max_urls_per_host?: number;
  max_urls_per_prefix?: number;
  max_urls_per_template?: number;
  max_duplicate_content_pages?: number;
  prefix_depth?: number;
  /** 1-1000. */
  circuit_breaker_threshold?: number;
}

export interface Source {
  id: string;
  url: string;
  corpus_id?: string;
  source_config?: Record<string, unknown> | null;
  config_override_enabled?: boolean;
  connector_config_override?: Record<string, unknown>;
  crawl_defense_override?: CrawlDefenseOverride;
  auto_configure?: boolean;
  created_at?: string;
  doc_count?: number;
  error_count?: number;
  last_crawled_at?: string;
  last_error_type?: string;
  consecutive_failures?: number;
  /** @deprecated Not returned by the API. */
  status?: string;
  /** @deprecated Not returned by the API; use `doc_count`. */
  document_count?: number;
  [key: string]: unknown;
}

/**
 * Fields of PATCH /v1/corpora/{id}/sources/{sourceId}. At least one is required.
 */
export interface UpdateSourceParams {
  /** Merged into the current source_config (keys you pass win). */
  source_config?: Record<string, unknown>;
  /** Whether the overrides below apply. */
  config_override_enabled?: boolean;
  /**
   * Replaces the whole connector config override. `null` does not clear it
   * (the API ignores null); pass `{}` for no overrides.
   */
  connector_config_override?: Record<string, unknown>;
  /**
   * Replaces the whole crawl defense override. `null` does not clear it
   * (the API ignores null); pass `{}` for no overrides.
   */
  crawl_defense_override?: CrawlDefenseOverride;
  auto_configure?: boolean;
}

/** @deprecated GET /v1/corpora/{id}/sources returns a plain array; `listSources` returns `Source[]`. */
export interface SourcesListResponse {
  sources: Source[];
  [key: string]: unknown;
}

/** GET /v1/corpora/{id}/sources/{sourceId}: the source with its counters. */
export interface SourceStats extends Source {}

export interface ListSourceUrlsOptions extends RequestOptions {
  limit?: number;
  cursor?: string;
}

export interface SourceUrl {
  url: string;
  document_id?: string;
  [key: string]: unknown;
}

/** GET /v1/corpora/{id}/sources/{sourceId}/urls */
export interface SourceUrlsPage {
  source_id: string;
  source_url: string;
  urls: SourceUrl[];
  cursor?: string;
  has_more: boolean;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

export interface SearchOptions extends RequestOptions {
  limit?: number;
  offset?: number;
  filters?: SearchFilters;
  attribute_filters?: AttributeFilter[];
  attribute_boosts?: AttributeBoost[];
}

export interface SearchFilters {
  url_prefix?: string;
  source_id?: string;
  content_type?: string;
  lang?: string;
  changed_after?: string;
  published_after?: string;
  created_after?: string;
  created_before?: string;
  updated_after?: string;
  updated_before?: string;
}

export interface AttributeFilter {
  field: string;
  op: string;
  value: string | number | boolean;
}

export interface AttributeBoost {
  field: string;
  multiplier: number;
  value?: string | number | boolean;
}

export interface SearchResponse {
  results: SearchResult[];
  /** Number of matching documents. */
  total_count: number;
  query_time_ms: number;
  timing?: { plan_ms: number; retrieve_ms: number; rank_ms: number; snippet_ms: number };
  /** @deprecated Not returned by the API; use `total_count`. */
  total?: number;
  /** @deprecated Not returned by the API; use `query_time_ms`. */
  query_ms?: number;
  [key: string]: unknown;
}

export interface SearchResult {
  doc_id: string;
  url: string;
  title?: string;
  snippet?: string;
  score: number;
  attributes?: Record<string, unknown> | null;
  content_type?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  /** @deprecated Not returned by the API; use `doc_id`. */
  document_id?: string;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------

export interface Document {
  id?: string;
  doc_id?: string;
  url: string;
  title?: string;
  body?: string;
  headings?: string[];
  language?: string;
  content_type?: string;
  created_at?: string;
  updated_at?: string;
  [key: string]: unknown;
}

export interface DocumentSummary {
  document_id: string;
  [key: string]: unknown;
}

export interface ListDocumentsOptions extends RequestOptions {
  /** @deprecated Ignored by the API. */
  source_id?: string;
  /** @deprecated Ignored by the API. */
  content_type?: string;
  /** @deprecated Ignored by the API. */
  url_prefix?: string;
  /** @deprecated Ignored by the API. */
  indexed_after?: string;
  /** @deprecated Ignored by the API. */
  indexed_before?: string;
  /** 1-200, default 50. */
  limit?: number;
  cursor?: string;
}

/** GET /v1/corpora/{id}/documents */
export interface DocumentsPage {
  corpus_id: string;
  documents: DocumentSummary[];
  returned: number;
  cursor?: string;
  has_more: boolean;
  [key: string]: unknown;
}

export interface ListDocumentVersionsOptions extends RequestOptions {
  limit?: number;
  cursor?: string;
}

export interface SampleDocumentsOptions extends RequestOptions {
  n?: number;
}

// ---------------------------------------------------------------------------
// Changes
// ---------------------------------------------------------------------------

export interface ListChangesOptions extends RequestOptions {
  since?: string;
  /** Default 50, max 1000. */
  limit?: number;
  cursor?: string;
  /** Comma-separated event types to keep, e.g. "created,deleted". */
  event_types?: string;
  /** @deprecated Use `event_types` (sent as `event_types`). */
  types?: string;
}

export interface Change {
  event_id: string;
  corpus_id: string;
  document_id: string;
  /** "created", "updated" or "deleted". */
  event_type: string;
  url?: string;
  title?: string;
  occurred_at: string;
  /** @deprecated Not returned by the API; use `event_type`. */
  type?: string;
  /** @deprecated Not returned by the API; use `occurred_at`. */
  timestamp?: string;
  [key: string]: unknown;
}

/** GET /v1/corpora/{id}/changes */
export interface ChangesPage {
  changes: Change[];
  cursor?: string;
  has_more: boolean;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Crawls
// ---------------------------------------------------------------------------

export interface TriggerCrawlOptions extends RequestOptions {
  force?: boolean;
  source_id?: string;
  source_url?: string;
}

export interface CrawlJob {
  id: string;
  corpus_id?: string;
  status: string;
  /** What started the job (e.g. "manual", "scheduled"). */
  trigger?: string;
  pages_discovered?: number;
  pages_crawled?: number;
  pages_failed?: number;
  pages_unchanged?: number;
  started_at?: string;
  completed_at?: string;
  created_at?: string;
  force_recrawl?: boolean;
  source_id?: string;
  /** @deprecated Not returned by the API; use `trigger`. */
  trigger_type?: string;
  /** @deprecated Not returned by the API. */
  updated_at?: string;
  [key: string]: unknown;
}

/** GET /v1/corpora/{id}/crawls */
export interface CrawlJobsPage {
  jobs: CrawlJob[];
  total: number;
  [key: string]: unknown;
}

export interface ListCrawlsOptions extends RequestOptions {
  /** Default 20, max 100. */
  limit?: number;
  offset?: number;
}

export interface ListCrawlResultsOptions extends RequestOptions {
  status?: string;
  limit?: number;
  cursor?: string;
}

export interface CrawlResult {
  url: string;
  status?: string;
  depth?: number;
  [key: string]: unknown;
}

export interface ListCrawlErrorsOptions extends RequestOptions {
  /** Default 100, max 500. */
  limit?: number;
  /** The `next_cursor` of the previous page. */
  cursor?: string;
}

/** GET /v1/corpora/{id}/crawls/{jobId}/errors */
export interface CrawlErrorsPage {
  errors: CrawlError[];
  /** null on the last page. */
  next_cursor: string | null;
  [key: string]: unknown;
}

export interface CrawlError {
  url: string;
  error_type?: string;
  http_status?: number;
  message?: string;
  [key: string]: unknown;
}

export interface CrawlSchedule {
  corpus_id: string;
  schedule: string;
  auto_crawl_active: boolean;
  last_completed_at?: string;
  next_crawl_at?: string;
  is_overdue: boolean;
  crawl_active?: boolean;
  /** @deprecated Not returned by the API; use `schedule`. */
  schedule_type?: string;
  /** @deprecated Not returned by the API; use `auto_crawl_active`. */
  auto_crawl?: boolean;
  /** @deprecated Not returned by the API; use `last_completed_at`. */
  last_crawl_at?: string;
  /** @deprecated Not returned by the API; use `is_overdue`. */
  overdue?: boolean;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Subscriptions
// ---------------------------------------------------------------------------

export interface CreateSubscriptionParams extends RequestOptions {
  event_types: Array<"created" | "updated" | "deleted">;
  webhook_url: string;
  batch_size?: number;
  batch_interval_seconds?: number;
}

export interface Subscription {
  id: string;
  corpus_id?: string;
  tenant_id?: string;
  event_types: string[];
  webhook_url: string;
  batch_size?: number;
  batch_interval_seconds?: number;
  status?: string;
  /** Returned when the subscription is created: keep it to verify webhook signatures. */
  signing_secret?: string;
  created_at?: string;
  updated_at?: string;
  [key: string]: unknown;
}

/** GET /v1/corpora/{id}/subscriptions */
export interface SubscriptionList {
  subscriptions: Subscription[];
  [key: string]: unknown;
}

export interface ListSubscriptionsOptions extends RequestOptions {
  status?: "active" | "paused" | "disabled";
}

// ---------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------

export interface ListCatalogOptions extends RequestOptions {
  category?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

/** GET /v1/catalog */
export interface CatalogPage {
  entries: CatalogEntry[];
  total: number;
  [key: string]: unknown;
}

export interface CatalogEntry {
  id: string;
  title?: string;
  description?: string;
  category?: string;
  tags?: string[];
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Apps
// ---------------------------------------------------------------------------

export interface ListAppsOptions extends RequestOptions {
  type?: "connector" | "ranker";
  search?: string;
  limit?: number;
  offset?: number;
}

/** GET /v1/apps */
export interface AppsPage {
  apps: App[];
  total: number;
  [key: string]: unknown;
}

export interface App {
  id: string;
  name: string;
  type?: string;
  description?: string;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Usage
// ---------------------------------------------------------------------------

export interface GetUsageOptions extends RequestOptions {
  /** Billing period, "YYYY-MM". */
  period?: string;
}

/** One metered counter from GET /v1/usage. */
export interface UsageCounter {
  id: string;
  tenant_id: string;
  corpus_id?: string;
  /** "queries", "crawl_pages", "document_fetches", "storage_bytes" or "crawl_bytes". */
  meter: string;
  /** "YYYY-MM". */
  period: string;
  count: number;
  updated_at: string;
  [key: string]: unknown;
}

/**
 * @deprecated GET /v1/usage returns `UsageCounter[]`, which `getUsage` now
 * returns. This object shape was never sent by the API.
 */
export interface Usage {
  queries?: number;
  crawl_pages?: number;
  crawl_bytes?: number;
  document_fetches?: number;
  storage_bytes?: number;
  [key: string]: unknown;
}

/** Current use against a plan limit. `limit` is null when unlimited. */
export interface LimitUsage {
  current: number;
  limit: number | null;
}

export interface Plan {
  tier: string;
  name: string;
  max_corpora: number | null;
  max_indexed_docs: number | null;
  max_storage_gb: number | null;
  max_api_keys: number | null;
  included_ingestions: number | null;
  included_searches: number | null;
  included_extracts: number | null;
  base_price: number;
  overages_enabled: boolean;
  [key: string]: unknown;
}

/** GET /v1/limits */
export interface Limits {
  plan: Plan;
  usage: {
    corpora: LimitUsage;
    api_keys: LimitUsage;
    searches_this_month: LimitUsage;
    ingestions_this_month: LimitUsage;
    extracts_this_month: LimitUsage;
    indexed_docs: LimitUsage;
    [key: string]: LimitUsage;
  };
  /** @deprecated Not returned at the top level; use `plan.tier`. */
  tier?: string;
  /** @deprecated Not returned at the top level; use `plan.max_corpora`. */
  max_corpora?: number;
  /** @deprecated Not returned at the top level; use `plan.included_searches`. */
  included_searches?: number;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

export interface SendMessageParams extends RequestOptions {
  /** 1-200 characters. */
  subject: string;
  /** 1-5000 characters. */
  message: string;
}

/** Response of POST /v1/messages (201). */
export interface SendMessageResult {
  id: string;
  subject: string;
  created_at: string;
}
