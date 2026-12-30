import { ApiError, perform } from "../shared/api";
import { addDemoData } from "../shared/demo";
import { demoGoogle } from "../shared/demoGoogle";
import { memoryStore } from "../shared/memoryStore";
import { RequestError, demoPhotos } from "./api";
import cover from "./demo/cover.jpg?inline";
import work1 from "./demo/work1.jpg?inline";
import work2 from "./demo/work2.jpg?inline";
import work3 from "./demo/work3.jpg?inline";

const store = memoryStore();
const { addPhoto } = store;
store.addPhoto = async (photo, data, type) => {
  demoPhotos.set(photo.id, URL.createObjectURL(new Blob([new Uint8Array(data)], { type })));
  return addPhoto(photo, data, type);
};

const base64 = (dataUrl: string) => dataUrl.slice(dataUrl.indexOf(",") + 1);

const base = {
  store,
  now: Date.now,
  // Nothing leaves the page, so there is nothing to protect here.
  hashPassword: async (p: string) => p,
  checkPassword: async (p: string, hash: string) => p === hash,
  siteUrl: "",
  google: demoGoogle(Date.now),
};
const ready = addDemoData(base, { cover: base64(cover), work: [work1, work2, work3].map(base64) });
let session: string | null = null;

export async function inBrowser(name: string, input: unknown): Promise<unknown> {
  await ready;
  try {
    return await perform(name, { ...base, session, setSession: (t) => (session = t), sendMail: () => {}, sendSms: () => {} }, input);
  } catch (e) {
    throw e instanceof ApiError ? new RequestError(e.message, e.status) : e;
  }
}
