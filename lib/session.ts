export type Profile = {
  id: string;
  displayName: string;
  role: "ADMIN" | "INSTRUCTOR" | "TRAINEE";
};

export function auth(path: string, body?: Record<string, string>) {
  return fetch("/api/v1/auth/" + path, {
    method: body ? "POST" : "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: body ? { "Content-Type": "application/json", "X-Command-X": "1" } : {},
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  });
}

let restoring: Promise<Response> | undefined;
export function restore(): Promise<Response> {
  // Another tab may already have rotated the cookie while this tab waited.
  const check = async () => {
    const me = await auth("me");
    return me.status === 401 ? auth("refresh", {}) : me;
  };
  if (restoring) return restoring;
  const locked = async () => navigator.locks ? await navigator.locks.request("cx-refresh", check) : check();
  const next = locked()
    .finally(() => { restoring = undefined; });
  restoring = next;
  return next;
}

export function destination() {
  const next = new URLSearchParams(location.search).get("next");
  return next && ["/dashboard", "/instructor", "/training", "/team", "/aar"].includes(next)
    ? next : "/dashboard";
}
