// The places a customer can come from, and what a shop shows from them.

export const SOURCES = ["google", "facebook", "instagram", "tiktok"] as const;
export type Source = (typeof SOURCES)[number] | "";
export const SOURCE_NAMES: Record<(typeof SOURCES)[number], string> = { google: "Google", facebook: "Facebook", instagram: "Instagram", tiktok: "TikTok" };

export const isSource = (x: string | null): x is Exclude<Source, ""> => SOURCES.includes(x as never);

export type Post = { network: "instagram" | "tiktok"; id: string };
export const MAX_POSTS = 6;

/** Reads the address of an Instagram post or TikTok video. */
export function parsePost(address: string): Post | null {
  const instagram = /^(?:https?:\/\/)?(?:www\.)?instagram\.com\/(?:[\w.]+\/)?(?:p|reel|reels)\/([\w-]{5,40})/i.exec(address.trim());
  if (instagram) return { network: "instagram", id: instagram[1]! };
  const tiktok = /^(?:https?:\/\/)?(?:www\.|m\.)?tiktok\.com\/@[\w.]+\/video\/(\d{8,25})/i.exec(address.trim());
  return tiktok ? { network: "tiktok", id: tiktok[1]! } : null;
}

/** Built from the id alone, so nothing a barber types ends up in an address. */
export const postLink = (p: Post) => (p.network === "instagram" ? `https://www.instagram.com/p/${p.id}/` : `https://www.tiktok.com/@/video/${p.id}`);
export const postFrame = (p: Post) =>
  p.network === "instagram" ? `https://www.instagram.com/p/${p.id}/embed/` : `https://www.tiktok.com/player/v1/${p.id}?rel=0`;
