import type { HttpTransport } from "../client.js";
import type { SendMessageParams, SendMessageResult } from "../types.js";

/**
 * POST /v1/messages: send a message to the RLVNCE team.
 * Not idempotent: retried only when the request surely did not reach the server.
 */
export async function sendMessage(
  http: HttpTransport,
  params: SendMessageParams,
): Promise<SendMessageResult> {
  return http.post<SendMessageResult>(
    "/v1/messages",
    { subject: params.subject, message: params.message },
    { signal: params.signal },
  );
}
