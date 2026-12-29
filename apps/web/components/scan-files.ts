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
    // Small phone screenshots often have tiny 6px receipt text. Upscale
    // before recognition; the bounded area keeps memory use predictable.
    const resize = photo ? Math.min(1, 1200 / Math.max(width,height))
      : Math.min(Math.max(1, 1150 / width), 3000 / Math.max(width,height), Math.sqrt(5_000_000 / (width * height)));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * resize);
    canvas.height = Math.round(height * resize);
    const drawing = canvas.getContext("2d");
    if (!drawing) throw new Error("Image processing is unavailable here.");
    drawing.fillStyle = "white";
    drawing.fillRect(0, 0, canvas.width, canvas.height);
    drawing.imageSmoothingEnabled = true;
    drawing.imageSmoothingQuality = "high";
    if (!photo) drawing.filter = "grayscale(1) contrast(1.18)";
    drawing.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error("Could not prepare this file."));
    }, photo ? "image/jpeg" : "image/png", photo ? 0.8 : undefined));
  } finally { bitmap.close(); }
}

export async function readReceipts(files: File[], hindi: boolean, progress: (value: number) => void, order = false) {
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
      const result = await worker.recognize(image, {}, {blocks: order});
      let text = result.data.text;
      // For app order layouts, remove only the item thumbnails between the
      // detected item heading and bill summary. This gives the recognizer a
      // clean second look at the name/pack/count/price columns. Keep all
      // original bill lines, and skip this refinement on printed receipts.
      if (order && result.data.blocks) {
        const lines = result.data.blocks.flatMap(block => block.paragraphs.flatMap(part => part.lines));
        const heading = lines.find(line => /\d+\s+items?\s+in\s+order/i.test(line.text));
        const bill = lines.find(line => /bill summary/i.test(line.text));
        if (heading && bill && bill.bbox.y0 > heading.bbox.y1 + 30) {
          try {
            const bitmap = await createImageBitmap(image);
            const left = Math.round(bitmap.width * .18);
            const top = Math.round(heading.bbox.y1 + 4);
            const bottom = Math.round(bill.bbox.y0 - 4);
            const width = bitmap.width - left;
            bitmap.close();
            const cropped = await worker.recognize(image, {rectangle:{left,top,width,height:bottom-top}});
            const goodPacks = (value:string) => (value.match(/\d+(?:[.,]\d+)?\s*(?:kg|g|ml|l|pcs?|pieces?)\b/gi) || []).length
              + (value.match(/\d+\s*units?\b/gi) || []).length;
            const boundary = /(\d+\s+items?\s+in\s+order[^\r\n]*[\r\n]+)([\s\S]*?)([^\r\n]*bill summary)/i;
            const first = boundary.exec(text);
            // Only use the refinement when it preserves useful item lines and
            // makes pack recognition no worse. Missing candidates stay reviewable.
            if (first && cropped.data.text.trim().split(/\n+/).length >= 2 &&
                goodPacks(cropped.data.text) >= goodPacks(first[2])) {
              text = text.replace(boundary, (_all, head, _rows, footer) => head + cropped.data.text.trim() + "\n" + footer);
            }
          } catch { /* The initial recognition still produces a manual review. */ }
        }
      }
      pages.push(text.slice(0, 9_000));
      page += 1;
      progress(page / files.length);
    }
    return pages;
  } finally { await worker.terminate(); }
}
