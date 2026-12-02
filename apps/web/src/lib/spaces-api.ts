import type { Space, SpaceSummary } from "@panel/core/spaces/store";
import type { WidgetData } from "@panel/core/spaces/widgets";
import type { LayoutBlock } from "@panel/core/spaces/grid";

// Browser-side calls to the spaces API (contract: tag `spaces`).

export type { Space, SpaceSummary, WidgetData };

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: string; status: number };

async function call<T>(method: string, url: string, body?: unknown): Promise<ApiResult<T>> {
  try {
    const response = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.status === 204) return { ok: true, data: undefined as T };
    const json = (await response.json().catch(() => null)) as { error?: string } | null;
    if (!response.ok) return { ok: false, error: json?.error ?? "failed", status: response.status };
    return { ok: true, data: json as T };
  } catch {
    return { ok: false, error: "network", status: 0 };
  }
}

export const listSpaces = () => call<{ spaces: SpaceSummary[] }>("GET", "/api/v1/spaces");
export const createSpace = (name: string) => call<Space>("POST", "/api/v1/spaces", { name });
export const getSpace = (id: string, version?: number) => call<Space>("GET", `/api/v1/spaces/${id}${version ? `?version=${version}` : ""}`);
export const saveSpace = (id: string, body: { baseVersion: number; layout: unknown; name?: string; sortOrder?: number }) => call<Space>("PUT", `/api/v1/spaces/${id}`, body);
export const deleteSpace = (id: string) => call<void>("DELETE", `/api/v1/spaces/${id}`);
export const listVersions = (id: string) => call<{ versions: { version: number; createdAt: string }[] }>("GET", `/api/v1/spaces/${id}/versions`);
export const getWidgetData = (blocks: LayoutBlock[]) => call<{ data: Record<string, WidgetData> }>("POST", "/api/v1/widgets/data", { blocks });
