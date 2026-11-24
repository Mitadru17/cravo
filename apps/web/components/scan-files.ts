export const formats = "image/jpeg,image/png,image/webp";
export const maxFiles = 5;

export function accepted(files: File[]) {
  if (!files.length || files.length > maxFiles) throw new Error("Choose one to five images.");
  if (files.some(file => file.size === 0 || file.size > 15_000_000 || !formats.split(",").includes(file.type))) {
    throw new Error("Choose JPEG, PNG or WebP images under 15 MB.");
  }
  return files;
}

export async function hashImage(file: File) {
  const bytes = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function prepareScan(file: File, photo: boolean) {
  const bitmap = await createImageBitmap(file);
  try {
    const {width, height} = bitmap;
    if (width * height > 35_000_000 || Math.min(width, height) < 80) {
      throw new Error("Retake this image with a readable crop.");
    }
    const resize = Math.min(1, (photo ? 1200 : 2600) / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * resize);
    canvas.height = Math.round(height * resize);
    const drawing = canvas.getContext("2d");
    if (!drawing) throw new Error("Image processing is unavailable here.");
    drawing.fillStyle = "white";
    drawing.fillRect(0, 0, canvas.width, canvas.height);
    if (!photo) drawing.filter = "grayscale(1) contrast(1.18)";
    drawing.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error("Could not prepare this file."));
    }, "image/jpeg", photo ? 0.8 : 0.94));
  } finally { bitmap.close(); }
}

export async function readReceipts(files: File[], hindi: boolean, progress: (value: number) => void) {
  const { createWorker, OEM, PSM } = await import("tesseract.js");
  let page = 0;
  const base = window.location.origin + "/ocr";
  const worker = await createWorker(hindi ? ["eng", "hin"] : "eng", OEM.LSTM_ONLY, {
    workerPath: base + "/worker.min.js", corePath: base + "/tesseract-core-lstm.wasm.js",
    langPath: base, workerBlobURL: false,
    logger: ({ status, progress: amount }) => progress((page + (status === "recognizing text" ? amount * 0.9 + 0.08 : 0.04)) / files.length),
  });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: "1" });
    const pages = [];
    for (const file of files) {
      const image = await prepareScan(file, false);
      const result = await worker.recognize(image);
      pages.push(result.data.text.slice(0, 9_000));
      page += 1;
      progress(page / files.length);
    }
    return pages;
  } finally { await worker.terminate(); }
}
