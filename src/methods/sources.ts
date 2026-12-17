import type { HttpTransport } from "../client.js";
import type {
  SourceInput,
  Source,
  SourcesListResponse,
  SourceStats,
  ListSourceUrlsOptions,
  SourceUrlsPage,
  UpdateSourceParams,
  RequestOptions,
} from "../types.js";
import { apiPath } from "../path.js";

/** Body for POST .../sources: the API requires source_config with the connector's url field. */
export function sourcePayload(source: SourceInput): { url: string; source_config: Record<string, unknown> } {
  return { url: source.url, source_config: { url: source.url, ...(source.source_config ?? {}) } };
}

export async function addSources(
  http: HttpTransport,
  corpusId: string,
  sources: SourceInput[],
  options?: RequestOptions,
): Promise<Array<{ url: string; source?: unknown; error?: string }>> {
  const results: Array<{ url: string; source?: unknown; error?: string }> = [];
  for (const source of sources) {
    const payload = sourcePayload(source);
    try {
      const created = await http.post(apiPath`/v1/corpora/${corpusId}/sources`, payload, options);
      results.push({ url: source.url, source: created });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      results.push({ url: source.url, error: msg });
    }
  }
  return results;
}

export async function removeSource(
  http: HttpTransport,
  corpusId: string,
  sourceId: string,
  options?: RequestOptions,
): Promise<void> {
  await http.delete(apiPath`/v1/corpora/${corpusId}/sources/${sourceId}`, options);
}

export async function listSources(
  http: HttpTransport,
  corpusId: string,
  options?: RequestOptions,
): Promise<Source[]> {
  const resp = await http.get<Source[] | SourcesListResponse>(apiPath`/v1/corpora/${corpusId}/sources`, undefined, options);
  if (Array.isArray(resp)) return resp;
  return resp?.sources ?? [];
}

export async function getSourceStats(
  http: HttpTransport,
  corpusId: string,
  sourceId: string,
  options?: RequestOptions,
): Promise<SourceStats> {
  return http.get<SourceStats>(apiPath`/v1/corpora/${corpusId}/sources/${sourceId}`, undefined, options);
}

export async function listSourceUrls(
  http: HttpTransport,
  corpusId: string,
  sourceId: string,
  options?: ListSourceUrlsOptions,
): Promise<SourceUrlsPage> {
  const params: Record<string, string | undefined> = {};
  if (options?.limit !== undefined) params.limit = String(options.limit);
  if (options?.cursor) params.cursor = options.cursor;
  return http.get<SourceUrlsPage>(apiPath`/v1/corpora/${corpusId}/sources/${sourceId}/urls`, params, options);
}

export async function resetSource(
  http: HttpTransport,
  corpusId: string,
  sourceId: string,
  options?: RequestOptions,
): Promise<SourceStats> {
  // Reset sets the failure counters to zero: safe to repeat.
  return http.post<SourceStats>(apiPath`/v1/corpora/${corpusId}/sources/${sourceId}/reset`, undefined, {
    signal: options?.signal,
    idempotent: true,
  });
}

const UPDATE_SOURCE_KEYS = new Set([
  "source_config",
  "config_override_enabled",
  "connector_config_override",
  "crawl_defense_override",
  "auto_configure",
]);

/**
 * True when `update` is an UpdateSourceParams object rather than a bare
 * source_config (the 1.1 call form): non-empty, and every key is a PATCH field.
 */
export function isUpdateSourceParams(update: object): update is UpdateSourceParams {
  const keys = Object.keys(update);
  return keys.length > 0 && keys.every((k) => UPDATE_SOURCE_KEYS.has(k));
}

export async function updateSource(
  http: HttpTransport,
  corpusId: string,
  sourceId: string,
  update: UpdateSourceParams | Record<string, unknown>,
  options?: RequestOptions,
): Promise<Source> {
  const path = apiPath`/v1/corpora/${corpusId}/sources/${sourceId}`;
  const params: UpdateSourceParams = isUpdateSourceParams(update)
    ? update
    : { source_config: update }; // 1.1 form: a bare source_config

  const body: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) body[key] = value;
  }

  if (params.source_config !== undefined) {
    // The API replaces source_config: merge into the current one so callers
    // can change a single key without dropping the rest (e.g. the url).
    const current = await http.get<Source>(path, undefined, options);
    body.source_config = { ...(current.source_config ?? {}), ...params.source_config };
  }

  return http.patch<Source>(path, body, options);
}
