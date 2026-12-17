import { RlvnceApiError } from "./error.js";
import { VERSION } from "./version.js";
import { paginateOffset, paginateCursor } from "./pagination.js";
import type {
  RlvnceClientOptions, RequestOptions, RequestInfo, ResponseInfo,
  // Corpora
  Corpus, CorpusDetail, CorpusMetrics, ListCorporaOptions,
  CreateCorpusParams, CreateCorpusResult,
  UpdateCorpusParams, UpdateCorpusResult,
  DeleteCorpusResult, CloneCorpusParams, CloneCorpusResult,
  // Search & Documents
  SearchOptions, SearchResponse, Document, DocumentSummary,
  ListDocumentsOptions, ListDocumentVersionsOptions, SampleDocumentsOptions,
  ListChangesOptions, Change, DocumentsPage, ChangesPage,
  // Sources
  SourceInput, Source, SourceStats, UpdateSourceParams,
  ListSourceUrlsOptions, SourceUrl, SourceUrlsPage,
  // Crawls
  TriggerCrawlOptions, CrawlJob, ListCrawlsOptions,
  ListCrawlResultsOptions, CrawlResult,
  ListCrawlErrorsOptions, CrawlError, CrawlSchedule, CrawlJobsPage, CrawlErrorsPage,
  // Policies
  SearchPolicy, Policy,
  // Subscriptions
  CreateSubscriptionParams, Subscription, SubscriptionList, ListSubscriptionsOptions,
  // Catalog
  ListCatalogOptions, CatalogEntry, CatalogPage,
  // Apps
  ListAppsOptions, App, AppsPage,
  // Usage
  GetUsageOptions, UsageCounter, Limits,
  // Messages
  SendMessageParams, SendMessageResult,
} from "./types.js";

// Method implementations
import * as searchMethods from "./methods/search.js";
import * as corporaMethods from "./methods/corpora.js";
import * as sourcesMethods from "./methods/sources.js";
import * as crawlsMethods from "./methods/crawls.js";
import * as policiesMethods from "./methods/policies.js";
import * as subscriptionsMethods from "./methods/subscriptions.js";
import * as catalogMethods from "./methods/catalog.js";
import * as appsMethods from "./methods/apps.js";
import * as usageMethods from "./methods/usage.js";
import * as messagesMethods from "./methods/messages.js";

// ---------------------------------------------------------------------------
// Internal HTTP transport — not exported
// ---------------------------------------------------------------------------

const RETRYABLE_STATUS_CODES = new Set([429, 500, 502, 503, 504]);

/** HTTP methods that are safe to repeat after a failure the server may have seen. */
const IDEMPOTENT_METHODS = new Set(["GET", "HEAD", "OPTIONS", "PUT", "DELETE", "PATCH"]);

/**
 * Connection-level error codes that mean the request never reached the server
 * (refused, DNS failure, no route, connect timeout). Safe to retry for any method.
 */
const NOT_SENT_ERROR_CODES = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "UND_ERR_CONNECT_TIMEOUT",
]);

/** Longest Retry-After the client will wait for; a longer one ends the retries. */
const MAX_RETRY_AFTER_MS = 60_000;

/**
 * Per-request transport options.
 * @internal
 */
export interface TransportRequestOptions extends RequestOptions {
  /**
   * Treat this request as safe to repeat (e.g. a search sent as POST), so it is
   * retried on 5xx and timeouts like a GET. Defaults to true for GET, HEAD,
   * OPTIONS, PUT, DELETE and PATCH, false for POST.
   */
  idempotent?: boolean;
}

/** Collect `code` values along an error's cause chain (and AggregateError members). */
function errorCodes(err: unknown, depth = 0): string[] {
  if (!err || typeof err !== "object" || depth > 5) return [];
  const e = err as { code?: unknown; cause?: unknown; errors?: unknown };
  const codes: string[] = [];
  if (typeof e.code === "string") codes.push(e.code);
  if (Array.isArray(e.errors)) {
    for (const inner of e.errors) codes.push(...errorCodes(inner, depth + 1));
  }
  codes.push(...errorCodes(e.cause, depth + 1));
  return codes;
}

/** True when a fetch error shows the connection was never made. */
function isNotSentError(err: unknown): boolean {
  const codes = errorCodes(err);
  return codes.length > 0 && codes.every((c) => NOT_SENT_ERROR_CODES.has(c));
}

/** Parse a Retry-After header (seconds or HTTP date) into milliseconds. */
function parseRetryAfter(value: string | null | undefined): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed) * 1000;
  const date = Date.parse(trimmed);
  if (Number.isNaN(date)) return undefined;
  return Math.max(0, date - Date.now());
}

interface ErrorBody {
  code?: string;
  http_status?: number;
  message?: string;
  error?: string;
  details?: unknown;
  trace_id?: string;
  retryable?: boolean;
}

/** @internal */
export class HttpTransport {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly timeout: number;
  private readonly maxRetries: number;
  private readonly retryDelay: number;
  private readonly _fetch: typeof globalThis.fetch;
  private readonly onRequest?: (info: RequestInfo) => void;
  private readonly onResponse?: (info: ResponseInfo) => void;

  constructor(options: RlvnceClientOptions) {
    this.baseUrl = (options.baseUrl ?? "https://api.rlvnce.com").replace(/\/+$/, "");
    this.apiKey = options.apiKey;
    this.timeout = options.timeout ?? 30_000;
    this.maxRetries = options.maxRetries ?? 2;
    this.retryDelay = options.retryDelay ?? 500;
    this._fetch = options.fetch ?? globalThis.fetch;
    this.onRequest = options.onRequest;
    this.onResponse = options.onResponse;
  }

  async get<T>(path: string, params?: Record<string, string | undefined>, options?: TransportRequestOptions): Promise<T> {
    const url = this.buildUrl(path, params);
    return this.requestWithRetry<T>(url, { method: "GET" }, options);
  }

  async post<T>(path: string, body?: unknown, options?: TransportRequestOptions): Promise<T> {
    const url = this.buildUrl(path);
    return this.requestWithRetry<T>(url, {
      method: "POST",
      body: body != null ? JSON.stringify(body) : undefined,
    }, options);
  }

  async patch<T>(path: string, body?: unknown, options?: TransportRequestOptions): Promise<T> {
    const url = this.buildUrl(path);
    return this.requestWithRetry<T>(url, {
      method: "PATCH",
      body: body != null ? JSON.stringify(body) : undefined,
    }, options);
  }

  async put<T>(path: string, body?: unknown, options?: TransportRequestOptions): Promise<T> {
    const url = this.buildUrl(path);
    return this.requestWithRetry<T>(url, {
      method: "PUT",
      body: body != null ? JSON.stringify(body) : undefined,
    }, options);
  }

  async delete(path: string, options?: TransportRequestOptions): Promise<void> {
    const url = this.buildUrl(path);
    await this.requestWithRetry<undefined>(url, { method: "DELETE" }, options);
  }

  private buildUrl(path: string, params?: Record<string, string | undefined>): string {
    const cleanPath = path.startsWith("/") ? path : `/${path}`;
    const url = new URL(`${this.baseUrl}${cleanPath}`);
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined) url.searchParams.set(k, v);
      }
    }
    return url.toString();
  }

  private async requestWithRetry<T>(url: string, init: RequestInit, options?: TransportRequestOptions): Promise<T> {
    const method = init.method ?? "GET";
    const userSignal = options?.signal;
    const idempotent = options?.idempotent ?? IDEMPOTENT_METHODS.has(method);
    let lastError: Error | undefined;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      // Wait before retry (not on first attempt)
      if (attempt > 0) {
        const delay = this.computeRetryDelay(attempt, lastError);
        await this.sleep(delay, userSignal);
      }

      try {
        return await this.request<T>(url, init, method, attempt, userSignal);
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));

        // Don't retry if user cancelled
        if (userSignal?.aborted) throw lastError;

        // Don't retry non-retryable errors
        if (!this.isRetryable(lastError, idempotent)) throw lastError;

        // Last attempt — don't retry, throw
        if (attempt === this.maxRetries) throw lastError;
      }
    }

    // Unreachable, but TypeScript needs it
    throw lastError;
  }

  private async request<T>(
    url: string,
    init: RequestInit,
    method: string,
    attempt: number,
    userSignal?: AbortSignal,
  ): Promise<T> {
    // Combine user signal with timeout
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeout);

    const abortOnUserCancel = () => controller.abort();
    userSignal?.addEventListener("abort", abortOnUserCancel, { once: true });

    this.onRequest?.({ method, url, attempt });
    const start = Date.now();

    try {
      const res = await this._fetch(url, {
        ...init,
        signal: controller.signal,
        headers: {
          apikey: this.apiKey,
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
          "User-Agent": `@rlvnce/client/${VERSION}`,
        },
      });

      const durationMs = Date.now() - start;

      if (!res.ok) {
        let errBody: ErrorBody | undefined;
        let rawText: string | undefined;
        try {
          rawText = await res.text();
          errBody = JSON.parse(rawText) as ErrorBody;
        } catch {
          // response wasn't JSON
        }
        const message = errBody?.message ?? errBody?.error ?? rawText ?? `HTTP ${res.status}`;
        const retryable = errBody?.retryable ?? RETRYABLE_STATUS_CODES.has(res.status);
        const retryAfterMs = parseRetryAfter(res.headers?.get?.("retry-after"));

        this.onResponse?.({ method, url, status: res.status, durationMs, attempt, retryable });

        throw new RlvnceApiError(
          res.status,
          errBody?.code ?? "UNKNOWN",
          message,
          retryable,
          errBody?.details,
          errBody?.trace_id,
          retryAfterMs,
        );
      }

      this.onResponse?.({ method, url, status: res.status, durationMs, attempt, retryable: false });

      if (res.status === 204) return undefined as T;
      return (await res.json()) as T;
    } catch (err) {
      // If it's already an RlvnceApiError, re-throw as-is (hooks already called)
      if (err instanceof RlvnceApiError) throw err;

      // Network/timeout errors — fire hook with status 0
      const durationMs = Date.now() - start;
      this.onResponse?.({ method, url, status: 0, durationMs, attempt, retryable: true });
      throw err;
    } finally {
      clearTimeout(timeout);
      userSignal?.removeEventListener("abort", abortOnUserCancel);
    }
  }

  /**
   * Retry policy.
   * - Idempotent requests (GET, HEAD, OPTIONS, PUT, DELETE, PATCH, or marked
   *   `idempotent`): retried on 429, 500, 502, 503, 504, a body with
   *   `retryable: true`, network errors and timeouts.
   * - Other requests (POST): retried only when the server surely did not act on
   *   them: a 429, or a connection that was never made (refused, DNS failure,
   *   no route, connect timeout). Never on 5xx, resets or timeouts, which may
   *   come after the server has done the work.
   * - Any request: a Retry-After longer than 60 s ends the retries.
   */
  private isRetryable(err: Error, idempotent: boolean): boolean {
    if (err instanceof RlvnceApiError) {
      if (err.retryAfterMs !== undefined && err.retryAfterMs > MAX_RETRY_AFTER_MS) return false;
      if (!idempotent) return err.status === 429;
      return err.retryable || RETRYABLE_STATUS_CODES.has(err.status);
    }
    if (!idempotent) return isNotSentError(err);
    // Network errors and timeouts are retryable
    return true;
  }

  private computeRetryDelay(attempt: number, lastError?: Error): number {
    // Exponential backoff with jitter
    const base = this.retryDelay * Math.pow(2, attempt - 1);
    const jitter = base * 0.2 * Math.random();
    const backoff = base + jitter;
    // Respect Retry-After (429/503) when the server sends it
    if (lastError instanceof RlvnceApiError && lastError.retryAfterMs !== undefined) {
      return Math.max(backoff, lastError.retryAfterMs);
    }
    return backoff;
  }

  private sleep(ms: number, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(signal.reason ?? new Error("Aborted"));
        return;
      }
      const timer = setTimeout(resolve, ms);
      signal?.addEventListener("abort", () => {
        clearTimeout(timer);
        reject(signal.reason ?? new Error("Aborted"));
      }, { once: true });
    });
  }
}

// ---------------------------------------------------------------------------
// Public client
// ---------------------------------------------------------------------------

export class RlvnceClient {
  /** @internal */
  readonly http: HttpTransport;

  constructor(options: RlvnceClientOptions) {
    this.http = new HttpTransport(options);
  }

  // ---- Search & Cache ----

  /** Full-text search over a corpus. */
  async search(corpusId: string, query: string, options?: SearchOptions): Promise<SearchResponse> {
    return searchMethods.search(this.http, corpusId, query, options);
  }

  /** View the cached version of a page by document ID. */
  async viewCache(corpusId: string, documentId: string, options?: RequestOptions): Promise<Document> {
    return searchMethods.viewCache(this.http, corpusId, documentId, options);
  }

  /**
   * @deprecated Use `viewCache()` instead.
   */
  async getDocument(corpusId: string, documentId: string, options?: RequestOptions): Promise<Document> {
    return searchMethods.viewCache(this.http, corpusId, documentId, options);
  }

  /** List documents in a corpus with optional filtering (single page). */
  async listDocuments(corpusId: string, options?: ListDocumentsOptions): Promise<DocumentsPage> {
    return searchMethods.listDocuments(this.http, corpusId, options);
  }

  /** Auto-paginate all documents in a corpus. */
  async *listAllDocuments(corpusId: string, options?: Omit<ListDocumentsOptions, "cursor">): AsyncGenerator<DocumentSummary> {
    yield* paginateCursor<DocumentSummary>(
      (opts) => searchMethods.listDocuments(this.http, corpusId, opts),
      options,
      "documents",
    );
  }

  /** Fetch N random documents for quality spot-checks (full body, no truncation). */
  async sampleDocuments(corpusId: string, options?: SampleDocumentsOptions): Promise<Record<string, unknown>> {
    return searchMethods.sampleDocuments(this.http, corpusId, options);
  }

  /** Fetch provenance metadata for a document. */
  async getDocumentProvenance(corpusId: string, documentId: string, options?: RequestOptions): Promise<Record<string, unknown>> {
    return searchMethods.getDocumentProvenance(this.http, corpusId, documentId, options);
  }

  /** List versions of a document (paginated). */
  async listDocumentVersions(corpusId: string, documentId: string, options?: ListDocumentVersionsOptions): Promise<Record<string, unknown>> {
    return searchMethods.listDocumentVersions(this.http, corpusId, documentId, options);
  }

  /** Fetch a specific version of a document. */
  async getDocumentVersion(corpusId: string, documentId: string, versionId: string, options?: RequestOptions): Promise<Document> {
    return searchMethods.getDocumentVersion(this.http, corpusId, documentId, versionId, options);
  }

  /** List document changes since a timestamp (single page). */
  async listChanges(corpusId: string, options?: ListChangesOptions): Promise<ChangesPage> {
    return searchMethods.listChanges(this.http, corpusId, options);
  }

  /** Auto-paginate all changes. */
  async *listAllChanges(corpusId: string, options?: Omit<ListChangesOptions, "cursor">): AsyncGenerator<Change> {
    yield* paginateCursor<Change>(
      (opts) => searchMethods.listChanges(this.http, corpusId, opts),
      options,
      "changes",
    );
  }

  // ---- Corpora ----

  /** List available corpora (single page). */
  async listCorpora(options?: ListCorporaOptions): Promise<Corpus[]> {
    return corporaMethods.listCorpora(this.http, options);
  }

  /** List every corpus (one request; the endpoint returns them all). */
  async *listAllCorpora(options?: Omit<ListCorporaOptions, "offset">): AsyncGenerator<Corpus> {
    // GET /v1/corpora without limit/offset returns every corpus as one array,
    // so one request is enough (`limit` is not needed as a page size here).
    const page = await corporaMethods.listCorpora(this.http, {
      status: options?.status,
      signal: options?.signal,
    });
    const items = (Array.isArray(page) ? page : []) as Corpus[];
    for (const item of items) {
      yield item;
    }
  }

  /** Get full corpus detail including sources and policy. */
  async getCorpus(corpusId: string): Promise<CorpusDetail> {
    return corporaMethods.getCorpus(this.http, corpusId);
  }

  /** Create a corpus with optional sources and policies in a single call. */
  async createCorpus(params: CreateCorpusParams): Promise<CreateCorpusResult> {
    return corporaMethods.createCorpus(this.http, params);
  }

  /** Update corpus metadata and/or policies (merge semantics). */
  async updateCorpus(corpusId: string, params: UpdateCorpusParams): Promise<UpdateCorpusResult> {
    return corporaMethods.updateCorpus(this.http, corpusId, params);
  }

  /** Delete a corpus (name must match for safety). */
  async deleteCorpus(corpusId: string, corpusName: string): Promise<DeleteCorpusResult> {
    return corporaMethods.deleteCorpus(this.http, corpusId, corpusName);
  }

  /** Clone a corpus with optional source filtering. */
  async cloneCorpus(sourceCorpusId: string, params: CloneCorpusParams): Promise<CloneCorpusResult> {
    return corporaMethods.cloneCorpus(this.http, sourceCorpusId, params);
  }

  /** Get computed corpus health metrics. */
  async getCorpusMetrics(corpusId: string): Promise<CorpusMetrics> {
    return corporaMethods.getCorpusMetrics(this.http, corpusId);
  }

  // ---- Sources ----

  /** Add source URLs to a corpus. */
  async addSources(corpusId: string, sources: SourceInput[]): Promise<Array<{ url: string; source?: unknown; error?: string }>> {
    return sourcesMethods.addSources(this.http, corpusId, sources);
  }

  /** Remove a source from a corpus. */
  async removeSource(corpusId: string, sourceId: string): Promise<void> {
    return sourcesMethods.removeSource(this.http, corpusId, sourceId);
  }

  /** List all sources for a corpus. */
  async listSources(corpusId: string): Promise<Source[]> {
    return sourcesMethods.listSources(this.http, corpusId);
  }

  /** Get detailed per-source crawl stats. */
  async getSourceStats(corpusId: string, sourceId: string): Promise<SourceStats> {
    return sourcesMethods.getSourceStats(this.http, corpusId, sourceId);
  }

  /** List indexed URLs for a source (single page). */
  async listSourceUrls(corpusId: string, sourceId: string, options?: ListSourceUrlsOptions): Promise<SourceUrlsPage> {
    return sourcesMethods.listSourceUrls(this.http, corpusId, sourceId, options);
  }

  /** Auto-paginate all source URLs. */
  async *listAllSourceUrls(corpusId: string, sourceId: string, options?: Omit<ListSourceUrlsOptions, "cursor">): AsyncGenerator<SourceUrl> {
    yield* paginateCursor<SourceUrl>(
      (opts) => sourcesMethods.listSourceUrls(this.http, corpusId, sourceId, opts),
      options,
      "urls",
    );
  }

  /**
   * Update a source. Pass any of the PATCH fields: `source_config` (merged into
   * the current one), `config_override_enabled`, `connector_config_override`,
   * `crawl_defense_override` (each override replaces the whole object; pass `{}`
   * to clear, `null` is ignored by the API) and `auto_configure`.
   *
   * @example client.updateSource(corpusId, sourceId, { crawl_defense_override: { prefix_depth: 3 } })
   */
  async updateSource(corpusId: string, sourceId: string, update: UpdateSourceParams): Promise<Source>;
  /**
   * Update a source's source_config (merge semantics). The 1.1 call form: an
   * object whose keys are not all PATCH field names is taken as source_config.
   * @deprecated Pass `{ source_config: {...} }` instead.
   */
  async updateSource(corpusId: string, sourceId: string, sourceConfig: Record<string, unknown>): Promise<Source>;
  async updateSource(corpusId: string, sourceId: string, update: UpdateSourceParams | Record<string, unknown>): Promise<Source> {
    return sourcesMethods.updateSource(this.http, corpusId, sourceId, update);
  }

  /** Reset the circuit breaker for a source (clears consecutive failures). */
  async resetSource(corpusId: string, sourceId: string): Promise<SourceStats> {
    return sourcesMethods.resetSource(this.http, corpusId, sourceId);
  }

  // ---- Crawls ----

  /** Trigger a crawl for a corpus. */
  async triggerCrawl(corpusId: string, options?: TriggerCrawlOptions): Promise<CrawlJob> {
    return crawlsMethods.triggerCrawl(this.http, corpusId, options);
  }

  /** Cancel a running crawl job. */
  async cancelCrawl(corpusId: string, jobId: string): Promise<Record<string, unknown>> {
    return crawlsMethods.cancelCrawl(this.http, corpusId, jobId);
  }

  /** Get crawl job status and progress counters. */
  async getCrawlStatus(corpusId: string, jobId: string): Promise<CrawlJob> {
    return crawlsMethods.getCrawlStatus(this.http, corpusId, jobId);
  }

  /** List crawl history for a corpus (single page). */
  async listCrawls(corpusId: string, options?: ListCrawlsOptions): Promise<CrawlJobsPage> {
    return crawlsMethods.listCrawls(this.http, corpusId, options);
  }

  /** Auto-paginate all crawl jobs. */
  async *listAllCrawls(corpusId: string, options?: Omit<ListCrawlsOptions, "offset">): AsyncGenerator<CrawlJob> {
    yield* paginateOffset<CrawlJob>(
      (opts) => crawlsMethods.listCrawls(this.http, corpusId, opts),
      options,
      "jobs",
    );
  }

  /**
   * List per-URL crawl results (single page).
   * @deprecated The server removed this endpoint: it answers 410 Gone. Use the
   * job counters from `getCrawlStatus` and `listCrawlErrors` instead.
   */
  async listCrawlResults(corpusId: string, jobId: string, options?: ListCrawlResultsOptions): Promise<Record<string, unknown>> {
    return crawlsMethods.listCrawlResults(this.http, corpusId, jobId, options);
  }

  /**
   * Auto-paginate all crawl results.
   * @deprecated The server removed this endpoint: it answers 410 Gone. Use the
   * job counters from `getCrawlStatus` and `listAllCrawlErrors` instead.
   */
  async *listAllCrawlResults(corpusId: string, jobId: string, options?: Omit<ListCrawlResultsOptions, "cursor">): AsyncGenerator<CrawlResult> {
    yield* paginateCursor<CrawlResult>(
      (opts) => crawlsMethods.listCrawlResults(this.http, corpusId, jobId, opts),
      options,
    );
  }

  /** List crawl errors (single page). */
  async listCrawlErrors(corpusId: string, jobId: string, options?: ListCrawlErrorsOptions): Promise<CrawlErrorsPage> {
    return crawlsMethods.listCrawlErrors(this.http, corpusId, jobId, options);
  }

  /** Auto-paginate all crawl errors. */
  async *listAllCrawlErrors(corpusId: string, jobId: string, options?: Omit<ListCrawlErrorsOptions, "cursor">): AsyncGenerator<CrawlError> {
    yield* paginateCursor<CrawlError>(
      (opts) => crawlsMethods.listCrawlErrors(this.http, corpusId, jobId, opts),
      options,
      "errors",
      "next_cursor",
    );
  }

  /** Get crawl schedule configuration. */
  async getCrawlSchedule(corpusId: string): Promise<CrawlSchedule> {
    return crawlsMethods.getCrawlSchedule(this.http, corpusId);
  }

  // ---- Policies ----

  /** Update search policy fields (merge semantics). */
  async updateSearchPolicy(corpusId: string, policy: SearchPolicy): Promise<Policy> {
    return policiesMethods.updateSearchPolicy(this.http, corpusId, policy);
  }

  // ---- Subscriptions ----

  /** Create a webhook subscription for change events. */
  async createSubscription(corpusId: string, params: CreateSubscriptionParams): Promise<Subscription> {
    return subscriptionsMethods.createSubscription(this.http, corpusId, params);
  }

  /** List active webhooks for a corpus. */
  async listSubscriptions(corpusId: string, options?: ListSubscriptionsOptions): Promise<SubscriptionList> {
    return subscriptionsMethods.listSubscriptions(this.http, corpusId, options);
  }

  // ---- Catalog ----

  /** Browse the published corpus catalog. */
  async listCatalog(options?: ListCatalogOptions): Promise<CatalogPage> {
    return catalogMethods.listCatalog(this.http, options);
  }

  /** Auto-paginate all catalog entries. */
  async *listAllCatalog(options?: Omit<ListCatalogOptions, "offset">): AsyncGenerator<CatalogEntry> {
    yield* paginateOffset<CatalogEntry>(
      (opts) => catalogMethods.listCatalog(this.http, opts),
      options,
      "entries",
    );
  }

  /** Subscribe to a published corpus. */
  async subscribeCorpus(corpusId: string): Promise<Record<string, unknown>> {
    return catalogMethods.subscribeCorpus(this.http, corpusId);
  }

  /** Unsubscribe from a published corpus. */
  async unsubscribeCorpus(corpusId: string): Promise<void> {
    return catalogMethods.unsubscribeCorpus(this.http, corpusId);
  }

  // ---- Apps ----

  /** List available connector/ranker apps. */
  async listApps(options?: ListAppsOptions): Promise<AppsPage> {
    return appsMethods.listApps(this.http, options);
  }

  /** Auto-paginate all apps. */
  async *listAllApps(options?: Omit<ListAppsOptions, "offset">): AsyncGenerator<App> {
    yield* paginateOffset<App>(
      (opts) => appsMethods.listApps(this.http, opts),
      options,
      "apps",
    );
  }

  /** Get a specific app's details. */
  async getApp(appId: string): Promise<App> {
    return appsMethods.getApp(this.http, appId);
  }

  // ---- Usage ----

  /** Get current metered usage counters. */
  async getUsage(options?: GetUsageOptions): Promise<UsageCounter[]> {
    return usageMethods.getUsage(this.http, options);
  }

  /** Get plan limits and remaining quota. */
  async getLimits(): Promise<Limits> {
    return usageMethods.getLimits(this.http);
  }

  // ---- Messages ----

  /**
   * Send a message to the RLVNCE team (feedback, a question, a problem).
   * Subject 1-200 characters, message 1-5000. The API caps messages per day
   * and answers 429 past the cap.
   */
  async sendMessage(params: SendMessageParams): Promise<SendMessageResult> {
    return messagesMethods.sendMessage(this.http, params);
  }
}
