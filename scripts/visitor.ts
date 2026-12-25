/** Visits a deployed PAPILLON the way a browser does: one cookie jar, and plans read line by line. */
import type { PlanLine } from "@/app/api/runs/route";
import type { Run } from "@/lib/domain";

export const post = (body: unknown = {}): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export class Visitor {
  private readonly cookies = new Map<string, string>();

  /** The address can be a Vercel share link, for a deployment that is not public. */
  constructor(readonly site: URL) {}

  /** A share link sets its cookie on a redirect, which `fetch` would follow without keeping it. */
  async enter(): Promise<void> {
    if (!this.site.search) return;
    this.keepCookies(await fetch(this.site, { redirect: "manual", signal: AbortSignal.timeout(30_000) }));
  }

  async call(path: string, init: RequestInit = {}): Promise<Response> {
    const response = await fetch(new URL(path, this.site), {
      ...init,
      headers: { ...init.headers, cookie: [...this.cookies].map((pair) => pair.join("=")).join("; ") },
      signal: AbortSignal.timeout(120_000),
    });
    this.keepCookies(response);
    if (!response.ok) throw new Error(`HTTP ${response.status} ${(await response.text()).slice(0, 200)}`);
    return response;
  }

  async json<T>(path: string, init?: RequestInit): Promise<T> {
    return (await (await this.call(path, init)).json()) as T;
  }

  /** Asks for a plan and reports each update that arrives while it is being written. */
  async plan(body: Record<string, unknown>, onUpdate: () => void = () => undefined): Promise<Run> {
    const response = await this.call("/api/runs", post(body));
    const decoder = new TextDecoder();
    let buffer = "";
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      buffer += decoder.decode(chunk, { stream: true });
      const complete = buffer.split("\n");
      buffer = complete.pop() ?? "";
      for (const line of complete.map((raw) => JSON.parse(raw) as PlanLine)) {
        if (line.type === "error") throw new Error(line.error);
        if (line.type === "run") return line.run;
        onUpdate();
      }
    }
    throw new Error("the stream ended without a plan");
  }

  private keepCookies(response: Response): void {
    for (const cookie of response.headers.getSetCookie()) {
      const [name, ...value] = cookie.split(";")[0]!.split("=");
      if (name) this.cookies.set(name, value.join("="));
    }
  }
}
