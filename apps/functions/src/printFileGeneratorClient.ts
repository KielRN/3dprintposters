// Builds JSON request headers for calls to services/print-file-generator.
// Locally (emulator/tests, or non-HTTPS URLs), returns plain Content-Type.
// In deployed Cloud Functions 2nd gen (K_SERVICE set + HTTPS Cloud Run URL),
// attaches a Google-signed OIDC identity token from the GCE metadata server so
// print-file-generator remains private (--no-allow-unauthenticated).
export async function printFileGeneratorHeaders(
  serviceUrl: string,
  options: {
    isCloudRuntime?: boolean;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  const isCloudRuntime =
    options.isCloudRuntime ?? Boolean(process.env.K_SERVICE);
  if (!isCloudRuntime) {
    return headers;
  }

  let audience: string;
  try {
    const parsed = new URL(serviceUrl);
    if (parsed.protocol !== "https:") {
      return headers;
    }
    audience = parsed.origin;
  } catch {
    return headers;
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const metadataUrl =
    "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=" +
    encodeURIComponent(audience);
  const tokenResponse = await fetchFn(metadataUrl, {
    headers: { "Metadata-Flavor": "Google" },
    signal: AbortSignal.timeout(5_000),
  });
  if (!tokenResponse.ok) {
    throw new Error(
      `Failed to fetch Cloud Run identity token for print-file-generator (HTTP ${tokenResponse.status}).`,
    );
  }
  const idToken = (await tokenResponse.text()).trim();
  if (idToken) {
    headers.Authorization = `Bearer ${idToken}`;
  }
  return headers;
}
