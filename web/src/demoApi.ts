import { ApiError, perform } from "../shared/api";
import { addDemoData } from "../shared/demo";
import { memoryStore } from "../shared/memoryStore";
import { RequestError } from "./api";

const base = {
  store: memoryStore(),
  now: Date.now,
  // Nothing leaves the page, so there is nothing to protect here.
  hashPassword: async (p: string) => p,
  checkPassword: async (p: string, hash: string) => p === hash,
  siteUrl: "",
};
const ready = addDemoData(base);
let session: string | null = null;

export async function inBrowser(name: string, input: unknown): Promise<unknown> {
  await ready;
  try {
    return await perform(name, { ...base, session, setSession: (t) => (session = t), sendMail: () => {} }, input);
  } catch (e) {
    throw e instanceof ApiError ? new RequestError(e.message, e.status) : e;
  }
}
