import { readFile } from "node:fs/promises";
import { join } from "node:path";

const assets: Record<string, [string, string]> = {
  "worker.min.js": ["tesseract.js/dist/worker.min.js", "text/javascript"],
  "tesseract-core-lstm.wasm.js": ["tesseract.js-core/tesseract-core-lstm.wasm.js", "text/javascript"],
  "eng.traineddata.gz": ["@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", "application/gzip"],
  "hin.traineddata.gz": ["@tesseract.js-data/hin/4.0.0_best_int/hin.traineddata.gz", "application/gzip"],
};

export async function GET(_: Request, { params }: { params: Promise<{ asset: string }> }) {
  const { asset } = await params;
  const found = Object.hasOwn(assets, asset) ? assets[asset] : undefined;
  if (!found) return new Response(null, { status: 404 });
  const data = await readFile(join(process.cwd(), "node_modules", found[0]));
  return new Response(new Uint8Array(data), {
    headers: { "Content-Type": found[1], "Cache-Control": "public, max-age=86400" },
  });
}
