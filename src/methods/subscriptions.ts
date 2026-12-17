import type { HttpTransport } from "../client.js";
import type {
  CreateSubscriptionParams,
  Subscription,
  SubscriptionList,
  ListSubscriptionsOptions,
} from "../types.js";
import { apiPath } from "../path.js";

export async function createSubscription(
  http: HttpTransport,
  corpusId: string,
  params: CreateSubscriptionParams,
): Promise<Subscription> {
  // Only the API fields go in the JSON body; the signal is a request option.
  const body: Record<string, unknown> = {
    event_types: params.event_types,
    webhook_url: params.webhook_url,
  };
  if (params.batch_size !== undefined) body.batch_size = params.batch_size;
  if (params.batch_interval_seconds !== undefined) body.batch_interval_seconds = params.batch_interval_seconds;
  return http.post<Subscription>(apiPath`/v1/corpora/${corpusId}/subscriptions`, body, { signal: params.signal });
}

export async function listSubscriptions(
  http: HttpTransport,
  corpusId: string,
  options?: ListSubscriptionsOptions,
): Promise<SubscriptionList> {
  const params: Record<string, string | undefined> = {};
  if (options?.status) params.status = options.status;
  return http.get<SubscriptionList>(apiPath`/v1/corpora/${corpusId}/subscriptions`, params, options);
}
