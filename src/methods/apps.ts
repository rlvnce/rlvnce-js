import type { HttpTransport } from "../client.js";
import type { ListAppsOptions, App, AppsPage, RequestOptions } from "../types.js";
import { apiPath } from "../path.js";

export async function listApps(
  http: HttpTransport,
  options?: ListAppsOptions,
): Promise<AppsPage> {
  const params: Record<string, string | undefined> = {};
  if (options?.type) params.type = options.type;
  if (options?.search) params.search = options.search;
  if (options?.limit !== undefined) params.limit = String(options.limit);
  if (options?.offset !== undefined) params.offset = String(options.offset);
  return http.get<AppsPage>("/v1/apps", params, options);
}

export async function getApp(
  http: HttpTransport,
  appId: string,
  options?: RequestOptions,
): Promise<App> {
  return http.get<App>(apiPath`/v1/apps/${appId}`, undefined, options);
}
