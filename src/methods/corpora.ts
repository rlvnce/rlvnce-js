import type { HttpTransport } from "../client.js";
import { RlvnceCompositeError } from "../error.js";
import type {
  Corpus,
  CorpusDetail,
  CorpusMetrics,
  ListCorporaOptions,
  CreateCorpusParams,
  CreateCorpusResult,
  UpdateCorpusParams,
  UpdateCorpusResult,
  DeleteCorpusResult,
  CloneCorpusParams,
  CloneCorpusResult,
  Policy,
  Source,
} from "../types.js";
import { listSources, sourcePayload } from "./sources.js";
import { apiPath } from "../path.js";

export async function listCorpora(
  http: HttpTransport,
  options?: ListCorporaOptions,
): Promise<Corpus[]> {
  const params: Record<string, string | undefined> = {};
  if (options?.limit !== undefined) params.limit = String(options.limit);
  if (options?.offset !== undefined) params.offset = String(options.offset);
  if (options?.status) params.status = options.status;
  return http.get<Corpus[]>("/v1/corpora", params, options);
}

export async function getCorpus(
  http: HttpTransport,
  corpusId: string,
): Promise<CorpusDetail> {
  const [corpus, policy, sources] = await Promise.all([
    http.get<Corpus>(apiPath`/v1/corpora/${corpusId}`),
    http.get<Policy>(apiPath`/v1/corpora/${corpusId}/policy`).catch(() => null),
    listSources(http, corpusId).catch(() => null),
  ]);
  return { ...corpus, policy, sources };
}

export async function createCorpus(
  http: HttpTransport,
  params: CreateCorpusParams,
): Promise<CreateCorpusResult> {
  // Step 1: Create the corpus
  const signal = { signal: params.signal };
  const corpus = await http.post<Corpus>("/v1/corpora", {
    name: params.name,
    connector_app_id: params.connector_app_id ?? "00000000-0000-0000-0000-000000000001",
    ranker_app_id: params.ranker_app_id ?? "00000000-0000-0000-0000-000000000002",
    ...(params.description != null ? { description: params.description } : {}),
    ...(params.connector_config != null ? { connector_config: params.connector_config } : {}),
  }, signal);

  const corpusId = corpus.id;
  const result: CreateCorpusResult = { corpus };
  const errors: Array<{ step: string; error: Error }> = [];

  // Step 2: Add sources
  if (params.sources && params.sources.length > 0) {
    const sourceResults: CreateCorpusResult["sources"] = [];
    for (const source of params.sources) {
      try {
        const created = await http.post(apiPath`/v1/corpora/${corpusId}/sources`, sourcePayload(source), signal);
        sourceResults.push({ url: source.url, source: created });
      } catch (err) {
        const e = err instanceof Error ? err : new Error(String(err));
        sourceResults.push({ url: source.url, error: e.message });
        errors.push({ step: `add source ${source.url}`, error: e });
      }
    }
    result.sources = sourceResults;
  }

  // Step 3: Set policy
  if (params.crawl_policy || params.search_policy) {
    try {
      const policyBody: Record<string, unknown> = {};
      if (params.crawl_policy) policyBody.crawl = params.crawl_policy;
      if (params.search_policy) policyBody.search = params.search_policy;
      result.policy = await http.patch<Policy>(apiPath`/v1/corpora/${corpusId}/policy`, policyBody, signal);
    } catch (err) {
      const e = err instanceof Error ? err : new Error(String(err));
      errors.push({ step: "set policy", error: e });
    }
  }

  if (errors.length > 0) {
    throw new RlvnceCompositeError(
      `Corpus "${params.name}" created (${corpusId}) but ${errors.length} step(s) failed`,
      result as unknown as Record<string, unknown>,
      errors,
    );
  }

  return result;
}

export async function updateCorpus(
  http: HttpTransport,
  corpusId: string,
  params: UpdateCorpusParams,
): Promise<UpdateCorpusResult> {
  const hasMetadata = params.name !== undefined || params.description !== undefined;
  const hasPolicy = params.crawl_policy !== undefined || params.search_policy !== undefined;

  if (!hasMetadata && !hasPolicy) {
    throw new Error("No fields provided to update. Specify at least one of: name, description, crawl_policy, search_policy.");
  }

  const result: UpdateCorpusResult = {};
  const errors: Array<{ step: string; error: Error }> = [];
  const signal = { signal: params.signal };

  if (hasMetadata) {
    try {
      const body: Record<string, unknown> = {};
      if (params.name !== undefined) body.name = params.name;
      if (params.description !== undefined) body.description = params.description;
      result.corpus = await http.patch<Corpus>(apiPath`/v1/corpora/${corpusId}`, body, signal);
    } catch (err) {
      const e = err instanceof Error ? err : new Error(String(err));
      errors.push({ step: "update metadata", error: e });
    }
  }

  if (hasPolicy) {
    try {
      const current = await http.get<Policy>(apiPath`/v1/corpora/${corpusId}/policy`, undefined, signal);
      const currentCrawl = (current.crawl ?? {}) as Record<string, unknown>;
      const currentSearch = (current.search ?? {}) as Record<string, unknown>;
      const merged: Record<string, unknown> = {
        crawl: params.crawl_policy ? { ...currentCrawl, ...params.crawl_policy } : currentCrawl,
        search: params.search_policy ? { ...currentSearch, ...params.search_policy } : currentSearch,
      };
      result.policy = await http.patch<Policy>(apiPath`/v1/corpora/${corpusId}/policy`, merged, signal);
    } catch (err) {
      const e = err instanceof Error ? err : new Error(String(err));
      errors.push({ step: "update policy", error: e });
    }
  }

  if (errors.length > 0) {
    throw new RlvnceCompositeError(
      `Corpus ${corpusId} update partially failed`,
      result as unknown as Record<string, unknown>,
      errors,
    );
  }

  return result;
}

export async function deleteCorpus(
  http: HttpTransport,
  corpusId: string,
  corpusName: string,
): Promise<DeleteCorpusResult> {
  const corpus = await http.get<Corpus>(apiPath`/v1/corpora/${corpusId}`);
  if (corpus.name !== corpusName) {
    throw new Error(
      `Corpus name mismatch. Expected "${corpusName}" but corpus ${corpusId} is named "${corpus.name}". This safety check prevents deleting the wrong corpus.`,
    );
  }
  await http.delete(apiPath`/v1/corpora/${corpusId}`);
  return { deleted: true, corpus_id: corpusId, corpus_name: corpusName };
}

export async function cloneCorpus(
  http: HttpTransport,
  sourceCorpusId: string,
  params: CloneCorpusParams,
): Promise<CloneCorpusResult> {
  const errors: Array<{ step: string; error: Error }> = [];
  const signal = { signal: params.signal };

  // Step 1: Get source corpus
  const sourceCorpus = await http.get<Corpus>(apiPath`/v1/corpora/${sourceCorpusId}`, undefined, signal);

  // Step 2: Get sources and policy in parallel. The policy is always read:
  // its search.ranker_app_id is needed to create the clone.
  const [sources, fetchedPolicy] = await Promise.all([
    listSources(http, sourceCorpusId, signal),
    http.get<Policy>(apiPath`/v1/corpora/${sourceCorpusId}/policy`, undefined, signal).catch(() => null),
  ]);
  const sourcePolicy = params.copy_policy !== false ? fetchedPolicy : null;
  let allSources: Source[] = sources;

  // Step 3: Apply filter
  if (params.source_filter) {
    const { source_ids, source_urls } = params.source_filter;
    if (source_ids && source_ids.length > 0) {
      const idSet = new Set(source_ids);
      allSources = allSources.filter((s) => idSet.has(s.id));
    }
    if (source_urls && source_urls.length > 0) {
      const urlSet = new Set(source_urls);
      allSources = allSources.filter((s) => urlSet.has(s.url));
    }
  }

  if (allSources.length === 0) {
    throw new Error("No sources match the filter.");
  }

  // Step 4: Create new corpus (preserve connector/ranker app IDs)
  const createBody: Record<string, unknown> = {
    name: params.name,
    description: params.description ?? (sourceCorpus as Record<string, unknown>).description ?? "",
  };
  if ((sourceCorpus as Record<string, unknown>).connector_app_id) {
    createBody.connector_app_id = (sourceCorpus as Record<string, unknown>).connector_app_id;
  }
  const rankerAppId = (fetchedPolicy?.search as Record<string, unknown> | undefined)?.ranker_app_id;
  if (rankerAppId) {
    createBody.ranker_app_id = rankerAppId;
  }
  const newCorpus = await http.post<Corpus>("/v1/corpora", createBody, signal);

  const result: CloneCorpusResult = {
    source_corpus: { id: sourceCorpusId, name: sourceCorpus.name },
    corpus: newCorpus,
    sources: [],
  };

  // Step 5: Add sources (preserve per-source config overrides)
  for (const source of allSources) {
    try {
      const body: Record<string, unknown> = sourcePayload({
        url: source.url,
        source_config: source.source_config ?? undefined,
      });
      if (source.config_override_enabled !== undefined) body.config_override_enabled = source.config_override_enabled;
      if (source.connector_config_override) body.connector_config_override = source.connector_config_override;
      if (source.crawl_defense_override) body.crawl_defense_override = source.crawl_defense_override;
      const created = await http.post(apiPath`/v1/corpora/${newCorpus.id}/sources`, body, signal);
      result.sources.push({ url: source.url, source: created });
    } catch (err) {
      const e = err instanceof Error ? err : new Error(String(err));
      result.sources.push({ url: source.url, error: e.message });
      errors.push({ step: `add source ${source.url}`, error: e });
    }
  }

  // Step 6: Copy policy (strip server-managed fields)
  if (sourcePolicy) {
    try {
      const policyBody: Record<string, unknown> = {};
      if (sourcePolicy.crawl) {
        const { corpus_id: _, updated_at: __, ...crawl } = sourcePolicy.crawl as Record<string, unknown>;
        policyBody.crawl = crawl;
      }
      if (sourcePolicy.search) {
        const { corpus_id: _, updated_at: __, ...search } = sourcePolicy.search as Record<string, unknown>;
        policyBody.search = search;
      }
      if (Object.keys(policyBody).length > 0) {
        result.policy = await http.patch<Policy>(apiPath`/v1/corpora/${newCorpus.id}/policy`, policyBody, signal);
      }
    } catch (err) {
      const e = err instanceof Error ? err : new Error(String(err));
      errors.push({ step: "copy policy", error: e });
    }
  }

  if (errors.length > 0) {
    throw new RlvnceCompositeError(
      `Clone partially failed: corpus created (${newCorpus.id}) but ${errors.length} step(s) failed`,
      result as unknown as Record<string, unknown>,
      errors,
    );
  }

  return result;
}

export async function getCorpusMetrics(
  http: HttpTransport,
  corpusId: string,
): Promise<CorpusMetrics> {
  return http.get<CorpusMetrics>(apiPath`/v1/corpora/${corpusId}/metrics`);
}
