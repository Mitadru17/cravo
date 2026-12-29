import { OFFLINE } from "./offline";
import { prepareScan } from "./scan-files";

const food = { apple: "apple", banana: "banana", carrot: "carrot", orange: null, broccoli: null } as const;
type Produce = keyof typeof food;

export async function detectProduce(files: File[], progress: (value: number) => void) {
  if (OFFLINE) throw new Error("Photo detection needs the online model download. Use receipt OCR or manual entry.");
  const [tf, coco] = await Promise.all([import("@tensorflow/tfjs-core"), import("@tensorflow-models/coco-ssd"),
    import("@tensorflow/tfjs-backend-cpu"), import("@tensorflow/tfjs-backend-webgl")]);
  try { if (!await tf.setBackend("webgl")) await tf.setBackend("cpu"); }
  catch { await tf.setBackend("cpu"); }
  await tf.ready();
  const detector = await coco.load({ base: "lite_mobilenet_v2" });
  const found = new Set<Produce>();
  try {
    for (const [index, file] of files.entries()) {
      const blob = await prepareScan(file, true);
      const bitmap = await createImageBitmap(blob);
      try {
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, 480 / Math.max(bitmap.width, bitmap.height));
        canvas.width = Math.round(bitmap.width * scale);
        canvas.height = Math.round(bitmap.height * scale);
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Could not prepare this image.");
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const detected = await detector.detect(canvas, 20, .45);
        for (const match of detected) {
          if (Object.hasOwn(food, match.class)) found.add(match.class as Produce);
        }
      } finally { bitmap.close(); }
      progress((index + 1) / files.length);
    }
  } finally { detector.dispose(); }
  return [...found].map(name => ({ name: name[0].toUpperCase() + name.slice(1),
    ingredient_id: food[name], image: food[name] ? "/ingredients/" + food[name] + ".webp" : null,
    classification: "food" as const, included: true, confidence: "review" as const, quantity: null, unit: null }));
}
