import { createWorker, OEM } from "tesseract.js";
import coreUrl from "tesseract.js-core/tesseract-core-lstm.wasm.js?url";
import engineUrl from "tesseract.js/dist/worker.min.js?url";
import languageUrl from "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url";

// This outer worker owns the OCR worker so an unmount/timeout also stops
// initialization. All engine and language assets are served from this origin.
self.onmessage = async ({ data: image }: MessageEvent<Blob>) => {
  let worker: Awaited<ReturnType<typeof createWorker>> | undefined;
  try {
    worker = await createWorker("eng", OEM.LSTM_ONLY, {
      langPath: new URL(".", new URL(languageUrl, self.location.origin)).href,
      workerPath: new URL(engineUrl, self.location.origin).href,
      corePath: new URL(coreUrl, self.location.origin).href,
      workerBlobURL: false,
      cacheMethod: "none",
      errorHandler: () => self.postMessage({ ok: false }),
    });
    const { data } = await worker.recognize(image);
    self.postMessage({ ok: true, text: data.text.slice(0, 1200) });
  } catch {
    self.postMessage({ ok: false });
  } finally {
    try {
      await worker?.terminate();
    } catch {
      /* The parent can already have closed. */
    }
  }
};
