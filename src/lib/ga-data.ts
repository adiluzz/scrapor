import { createSign } from "crypto";
import { readFileSync } from "fs";

export const GA_SITES = {
  pisster: { id: "543955199", label: "Pisster" },
  fbbtube: { id: "545124128", label: "Fbbtube" },
} as const;

export type GaSiteKey = keyof typeof GA_SITES;

type ServiceAccount = { client_email: string; private_key: string };

type ReportBody = {
  dateRanges: { startDate: string; endDate: string }[];
  dimensions?: { name: string }[];
  metrics: { name: string }[];
  dimensionFilter?: unknown;
  orderBys?: unknown[];
  limit?: number;
};

export type GaRow = Record<string, string>;

let tokenCache: { token: string; exp: number } | null = null;

function loadServiceAccount(): ServiceAccount {
  const raw = process.env.GA_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) throw new Error("GA_SERVICE_ACCOUNT_JSON is not set");
  let parsed: ServiceAccount;
  if (raw.startsWith("{")) {
    parsed = JSON.parse(raw) as ServiceAccount;
  } else if (raw.startsWith("/") || raw.endsWith(".json")) {
    parsed = JSON.parse(readFileSync(raw, "utf8")) as ServiceAccount;
  } else {
    parsed = JSON.parse(Buffer.from(raw, "base64").toString("utf8")) as ServiceAccount;
  }
  if (!parsed.client_email || !parsed.private_key) {
    throw new Error("GA_SERVICE_ACCOUNT_JSON is missing client_email or private_key");
  }
  return parsed;
}

async function accessToken(): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (tokenCache && tokenCache.exp > now + 60) return tokenCache.token;
  const key = loadServiceAccount();
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({
      iss: key.client_email,
      scope: "https://www.googleapis.com/auth/analytics.readonly",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    })
  ).toString("base64url");
  const unsigned = `${header}.${payload}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(key.private_key).toString("base64url");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${signature}`,
    }),
  });
  const json = (await res.json()) as { access_token?: string; error?: string; error_description?: string };
  if (!res.ok || !json.access_token) {
    throw new Error(json.error_description || json.error || "GA token request failed");
  }
  tokenCache = { token: json.access_token, exp: now + 3500 };
  return json.access_token;
}

/** GA4 Data API report. Returns an empty list when a custom dimension is not registered yet. */
export async function runGaReport(propertyId: string, body: ReportBody): Promise<GaRow[]> {
  const token = await accessToken();
  const res = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${propertyId}:runReport`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as {
    error?: { message?: string };
    dimensionHeaders?: { name: string }[];
    metricHeaders?: { name: string }[];
    rows?: { dimensionValues?: { value: string }[]; metricValues?: { value: string }[] }[];
  };
  if (!res.ok) {
    const message = json.error?.message || "";
    if (message.includes("not a valid dimension") || message.includes("not a valid metric")) return [];
    throw new Error(message || "GA report failed");
  }
  const headers = [
    ...(json.dimensionHeaders || []).map((d) => d.name),
    ...(json.metricHeaders || []).map((m) => m.name),
  ];
  return (json.rows || []).map((row) => {
    const values = [...(row.dimensionValues || []), ...(row.metricValues || [])];
    return Object.fromEntries(headers.map((name, i) => [name, values[i]?.value || ""]));
  });
}
