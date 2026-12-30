import { z } from "zod";

/** Accepts @name, name or the whole address, and keeps the name. */
const handle = (host: RegExp, valid: RegExp, message: string) =>
  z
    .string()
    .trim()
    .max(200)
    .transform((v) => {
      const bare = v.replace(/^https?:\/\//i, "").replace(/^(www|m)\./i, "");
      const name = host.test(bare) ? bare.replace(host, "") : bare;
      return (name.startsWith("profile.php") ? name.replace(/&.*$/, "") : name.replace(/[/?#].*$/, "")).replace(/^@/, "");
    })
    .pipe(z.string().regex(valid, message));

export const instagramName = handle(/^instagram\.com\//i, /^[\w.]{0,30}$/, "Skriv dit Instagram-navn, fx minbarber.");
export const tiktokName = handle(/^tiktok\.com\//i, /^[\w.]{0,24}$/, "Skriv dit TikTok-navn, fx minbarber.");
export const facebookName = handle(/^(facebook|fb)\.com\//i, /^([\w.-]{0,80}|profile\.php\?id=\d+)$/, "Skriv navnet på din Facebook-side, eller indsæt linket til den.");
