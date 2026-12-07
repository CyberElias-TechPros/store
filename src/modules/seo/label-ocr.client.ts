export async function extractProductLabel(file: File, signal: AbortSignal): Promise<string> {
  if (!/^(image\/jpeg|image\/png|image\/webp)$/.test(file.type) || file.size > 12 * 1024 * 1024) {
    throw new Error("Choose a JPEG, PNG or WebP photo up to 12 MB.");
  }
  signal.throwIfAborted();
  const bitmap = await createImageBitmap(file);
  let image: Blob | null;
  try {
    signal.throwIfAborted();
    const scale = Math.min(1, 2200 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const drawing = canvas.getContext("2d", { alpha: false });
    if (!drawing) throw new Error("Image decoding is unavailable.");
    drawing.fillStyle = "white";
    drawing.fillRect(0, 0, canvas.width, canvas.height);
    drawing.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    image = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  } finally {
    bitmap.close();
  }
  if (!image) throw new Error("Could not decode the image.");
  signal.throwIfAborted();
  return new Promise<string>((resolve, reject) => {
    const worker = new Worker(new URL("./label-ocr.worker.ts", import.meta.url), {
      type: "module",
    });
    const failure = () => {
      cleanup();
      reject(
        new Error(
          "Could not read this photo on the device. Try a sharper close-up or paste label text.",
        ),
      );
    };
    const cleanup = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", failure);
      worker.terminate();
    };
    const timer = setTimeout(failure, 45_000);
    signal.addEventListener("abort", failure, { once: true });
    worker.onerror = failure;
    worker.onmessage = ({ data }: MessageEvent<{ ok: boolean; text?: string }>) => {
      if (!data.ok) return failure();
      cleanup();
      resolve(data.text ?? "");
    };
    worker.postMessage(image);
  });
}
