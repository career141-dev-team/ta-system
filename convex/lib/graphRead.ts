/** GET from Microsoft Graph, waiting out throttling. Read only. */
export function graphReader(token: string) {
  return async function get(url: string): Promise<any> {
    for (let attempt = 0; attempt < 8; attempt++) {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(45_000) });
      if (res.status === 429 || res.status >= 500) {
        await new Promise((r) => setTimeout(r, 1000 * (Number(res.headers.get("retry-after")) || 3)));
        continue;
      }
      if (!res.ok) throw new Error(`SharePoint answered ${res.status}. The server's Microsoft app may not have file read access.`);
      return res.json();
    }
    throw new Error("SharePoint kept refusing (throttled).");
  };
}

/** The old CV library (see the Master Sheet plan, 30 Nov 2026). */
export const CV_SITE = "careerc141.sharepoint.com:/sites/CVRepository";
