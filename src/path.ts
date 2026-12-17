/**
 * Build an API path with every interpolated value percent-encoded as one path
 * segment: apiPath`/v1/corpora/${corpusId}/sources`.
 *
 * encodeURIComponent leaves "." and "..", which a URL parser would resolve
 * (as it would "%2e%2e"), so empty, "." and ".." values are refused.
 */
export function apiPath(strings: TemplateStringsArray, ...values: Array<string | number>): string {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) {
    const value = String(values[i]);
    if (value === "" || value === "." || value === "..") {
      throw new RangeError(`Invalid path parameter: ${JSON.stringify(value)}`);
    }
    out += encodeURIComponent(value) + strings[i + 1];
  }
  return out;
}
