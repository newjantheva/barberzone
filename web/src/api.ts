import type { Api } from "../shared/api";

/** True in the clickable demo, which runs in the browser on example data. */
export const isDemo = import.meta.env.MODE === "preview";

export class RequestError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

async function overHttp(name: string, input: unknown): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`/api/${name}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
  } catch {
    throw new RequestError("Der er ikke forbindelse. Tjek dit internet, og prøv igen.", 0);
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new RequestError(body?.error ?? "Noget gik galt hos os. Prøv igen om lidt.", response.status);
  return body;
}

/** Filled by the demo, which has no server to fetch pictures from. */
export const demoPhotos = new Map<string, string>();

export const photoUrl = (id: string) => (isDemo ? demoPhotos.get(id) ?? "" : `/foto/${id}`);

const send = isDemo ? async (name: string, input: unknown) => (await import("./demoApi")).inBrowser(name, input) : overHttp;

/** Every action from shared/api.ts, typed: `api.book({...})`. */
export const api = new Proxy({} as Api, {
  get: (_, name: string) => (input: unknown) => send(name, input),
});
