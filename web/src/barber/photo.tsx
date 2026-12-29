import { type ReactNode, useId } from "react";
import type { PhotoKind } from "../../shared/types";
import { api } from "../api";
import { ErrorText, Icon, useAction } from "../ui";

/** Shrinks a phone photo before it is sent; the original can be ten times too big. */
async function shrink(file: File): Promise<string> {
  const picture = await createImageBitmap(file).catch(() => {
    throw new Error("Billedet kunne ikke læses. Prøv et andet.");
  });
  const scale = Math.min(1, 1400 / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  canvas.getContext("2d")!.drawImage(picture, 0, 0, canvas.width, canvas.height);
  const url = canvas.toDataURL("image/jpeg", 0.82);
  return url.slice(url.indexOf(",") + 1);
}

export function PhotoButton(p: { kind: PhotoKind; chairId?: string; onDone: () => Promise<void>; children: ReactNode }) {
  const { busy, error, run } = useAction();
  const id = useId();
  return (
    <div className="upload">
      <input id={id} type="file" accept="image/*" disabled={busy} onChange={(e) => {
        const input = e.currentTarget;
        const file = input.files?.[0];
        if (!file) return;
        void run(async () => {
          await api.addPhoto({ kind: p.kind, chairId: p.chairId ?? null, data: await shrink(file) });
          await p.onDone();
        }).finally(() => (input.value = ""));
      }} />
      <label htmlFor={id} className="button"><Icon name="camera" />{busy ? "Gemmer" : p.children}</label>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
