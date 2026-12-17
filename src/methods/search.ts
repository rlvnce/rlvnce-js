import type { HttpTransport } from "../client.js";
import type {
  SearchOptions,
  SearchResponse,
  Document,
  ListDocumentsOptions,
  ListDocumentVersionsOptions,
  SampleDocumentsOptions,
  ListChangesOptions,
  DocumentsPage,
  ChangesPage,
  RequestOptions,
} from "../types.js";
import { apiPath } from "../path.js";

export async function search(
  http: HttpTransport,
  corpusId: string,
  query: string,
  options?: SearchOptions,
): Promise<SearchResponse> {
  const body: Record<string, unknown> = { query };
  if (options?.limit !== undefined) body.limit = options.limit;
  if (options?.offset !== undefined) body.offset = options.offset;
  if (options?.filters) body.filters = options.filters;
  if (options?.attribute_filters) body.attribute_filters = options.attribute_filters;
  if (options?.attribute_boosts) body.attribute_boosts = options.attribute_boosts;
  // Search is a read sent as POST: safe to retry like a GET.
  return http.post<SearchResponse>(apiPath`/v1/corpora/${corpusId}/search`, body, {
    signal: options?.signal,
    idempotent: true,
  });
}

export async function viewCache(
  http: HttpTransport,
  corpusId: string,
  documentId: string,
  options?: RequestOptions,
): Promise<Document> {
  return http.get<Document>(apiPath`/v1/corpora/${corpusId}/cache/${documentId}`, undefined, options);
}

/** @deprecated Use `viewCache` instead. */
export const getDocument = viewCache;

export async function listDocuments(
  http: HttpTransport,
  corpusId: string,
  options?: ListDocumentsOptions,
): Promise<DocumentsPage> {
  const params: Record<string, string | undefined> = {};
  if (options?.source_id) params.source_id = options.source_id;
  if (options?.content_type) params.content_type = options.content_type;
  if (options?.url_prefix) params.url_prefix = options.url_prefix;
  if (options?.indexed_after) params.indexed_after = options.indexed_after;
  if (options?.indexed_before) params.indexed_before = options.indexed_before;
  if (options?.limit !== undefined) params.limit = String(options.limit);
  if (options?.cursor) params.cursor = options.cursor;
  return http.get<DocumentsPage>(apiPath`/v1/corpora/${corpusId}/documents`, params, options);
}

export async function sampleDocuments(
  http: HttpTransport,
  corpusId: string,
  options?: SampleDocumentsOptions,
): Promise<Record<string, unknown>> {
  const params: Record<string, string | undefined> = {};
  if (options?.n !== undefined) params.n = String(options.n);
  return http.get<Record<string, unknown>>(apiPath`/v1/corpora/${corpusId}/documents/sample`, params, options);
}

export async function getDocumentProvenance(
  http: HttpTransport,
  corpusId: string,
  documentId: string,
  options?: RequestOptions,
): Promise<Record<string, unknown>> {
  return http.get<Record<string, unknown>>(apiPath`/v1/corpora/${corpusId}/documents/${documentId}/provenance`, undefined, options);
}

export async function listDocumentVersions(
  http: HttpTransport,
  corpusId: string,
  documentId: string,
  options?: ListDocumentVersionsOptions,
): Promise<Record<string, unknown>> {
  const params: Record<string, string> = {};
  if (options?.limit !== undefined) params.limit = String(options.limit);
  if (options?.cursor) params.cursor = options.cursor;
  return http.get<Record<string, unknown>>(apiPath`/v1/corpora/${corpusId}/documents/${documentId}/versions`, Object.keys(params).length ? params : undefined, options);
}

export async function getDocumentVersion(
  http: HttpTransport,
  corpusId: string,
  documentId: string,
  versionId: string,
  options?: RequestOptions,
): Promise<Document> {
  return http.get<Document>(apiPath`/v1/corpora/${corpusId}/documents/${documentId}/versions/${versionId}`, undefined, options);
}

export async function listChanges(
  http: HttpTransport,
  corpusId: string,
  options?: ListChangesOptions,
): Promise<ChangesPage> {
  const params: Record<string, string | undefined> = {};
  if (options?.since) params.since = options.since;
  if (options?.limit !== undefined) params.limit = String(options.limit);
  if (options?.cursor) params.cursor = options.cursor;
  // The API reads `event_types`; `types` is the old option name.
  const eventTypes = options?.event_types ?? options?.types;
  if (eventTypes) params.event_types = eventTypes;
  return http.get<ChangesPage>(apiPath`/v1/corpora/${corpusId}/changes`, params, options);
}
