export class ApiError extends Error {
  status: number;
  detail: unknown;
  code?: string;
  constructor(status: number, message: string, detail?: unknown) {
    super(message);
    this.status = status;
    this.detail = detail;
    this.code = detail && typeof detail === "object" && "code" in detail ? String(detail.code) : undefined;
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  if (!res.ok) {
    let detail: unknown = res.statusText;
    try {
      detail = (await res.json()).detail ?? detail;
    } catch {
      detail = res.statusText;
    }
    throw new ApiError(
      res.status,
      typeof detail === "string" ? detail : "Request failed",
      detail,
    );
  }
  return res.json() as Promise<T>;
}
