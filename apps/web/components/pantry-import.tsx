"use client";

import { OFFLINE } from "./offline";

import { dadiCue } from "./dadi-settings";
import { ArrowLeft, ArrowRight, Barcode, Camera, ClipboardList, FileScan, ImagePlus, PackageCheck, Plus, ScanLine, Search, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Alert, AsyncForm } from "./common";
import { StepLine } from "./comparison";
import { api, cash, dateLabel, indiaToday, paise, type Expense } from "./data";
import { FoodImage } from "./food-image";
import { ProductFacts, ProductSearch, type GraphItem } from "./food-picker";
import { accepted, formats, hashImage, prepareScan, readReceipts } from "./scan-files";

type Method = "order" | "receipt" | "photo" | "barcode" | "manual";
type Unit = "g" | "ml" | "each";
type Item = {
  name: string; classification: "food" | "nonfood" | "unknown"; included: boolean;
  ingredient_id?: string | null; barcode?: string | null; quantity?: number | null; unit?: Unit | null;
  amount?: number | null; expires_on?: string | null; image?: string | null; match?: string | null;
  confidence?: "matched" | "review" | "unmatched"; category?: string; costInput?: string;
  amount_candidates?: number[]; review_quantity?: boolean;
};
type Preview = {
  items: Item[]; retailer: string; order_id: string; purchased_on: string | null;
  totals: Record<string, number>; total_candidates?: Record<string,number[]>; warnings?: string[];
  existing_import: boolean; unconfirmed_status: boolean;
};

const methods = [
  { id: "order", title: "Order screenshots", hint: "Zepto, Blinkit, Instamart and other orders", icon: ClipboardList },
  { id: "receipt", title: "Printed receipt", hint: "Kirana, supermarket or market bills", icon: FileScan },
  { id: "photo", title: "Grocery photo", hint: "Identify visible food and packs", icon: Camera },
  { id: "barcode", title: "Barcode", hint: "Find an exact packaged product", icon: Barcode },
  { id: "manual", title: "Search and add", hint: "Look up ingredients or enter your own", icon: Search },
] as const;

function graphItem(item: GraphItem): Item {
  return {
    name: item.name, classification: "food", included: true, image: item.image, category: item.category,
    ingredient_id: item.kind === "ingredient" ? item.id : item.ingredient_id,
    barcode: item.barcode, quantity: item.quantity, unit: item.quantity ? item.unit : null,
    match: item.kind === "ingredient" ? item.name : [item.brand, item.pack].filter(Boolean).join(" · "),
    confidence: "matched",
  };
}
const custom = (name = ""): Item => ({ name, included: true, classification: "food", confidence: "review", unit: "g" });

function CameraBarcode({ onCode }: { onCode: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const stop = useRef<(() => void) | null>(null);
  const active = useRef(true);
  const scanning = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; scanning.current = false; stop.current?.(); };
  }, []);

  async function start() {
    const target = video.current;
    if (!target || !navigator.mediaDevices?.getUserMedia) {
      setError("Camera access is unavailable. Type the digits under the barcode."); return;
    }
    scanning.current = true; setRunning(true); setError("");
    try {
      const { BrowserMultiFormatReader } = await import("@zxing/browser");
      if (!active.current || !scanning.current) return;
      let found = false;
      const reader = new BrowserMultiFormatReader();
      const controls = await reader.decodeFromConstraints({ video: { facingMode: { ideal: "environment" } }, audio: false }, target,
        (result, _, control) => {
          if (!result || found || !scanning.current) return;
          const code = result.getText();
          if (!/^\d{8,14}$/.test(code)) return;
          found = true; scanning.current = false; control.stop(); setRunning(false); onCode(code);
        });
      if (active.current && scanning.current && !found) stop.current = () => controls.stop();
      else controls.stop();
    } catch {
      if (active.current) { setRunning(false); setError("Camera could not start. Check browser permissions or enter the barcode manually."); }
    }
  }
  return <div className="barcode-camera">
    <video ref={video} muted playsInline hidden={!running} aria-label="Live barcode camera" />
    {error && <Alert>{error}</Alert>}
    <button type="button" className="button secondary" onClick={() => {
      if (running) { scanning.current = false; stop.current?.(); setRunning(false); } else void start();
    }}><ScanLine size={17} /> {running ? "Stop camera" : "Scan with camera"}</button>
  </div>;
}

function ScanInput({ method, onPreview, onManual }: {
  method: "order" | "receipt" | "photo"; onPreview: (draft: Preview, images: string[], originals?: File[]) => void; onManual: () => void;
}) {
  const photo = method === "photo";
  const [files, setFiles] = useState<File[]>([]);
  const [thumbnails, setThumbnails] = useState<string[]>([]);
  const [progress, setProgress] = useState(0);
  const [fallback, setFallback] = useState("");
  const [error, setError] = useState("");
  useEffect(() => () => thumbnails.forEach(url => URL.revokeObjectURL(url)), [thumbnails]);
  function replaceFiles(values: File[]) {
    setFiles(values); setThumbnails(values.map(file => URL.createObjectURL(file)));
  }
  function select(list: FileList | null) {
    if (!list?.length) return;
    try { replaceFiles(accepted([...files, ...Array.from(list)])); setError(""); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "This image could not be selected."); }
  }
  if (photo && OFFLINE) return <div className="surface">
    <p>Grocery photo recognition requires a model download. Offline receipt OCR, barcode scanning and manual entry remain available.</p>
    <button className="button secondary" type="button" onClick={onManual}>Search and add manually</button>
  </div>;
  return <AsyncForm action={async form => {
    const pasted = String(form.get("receipt_text") ?? "").trim();
    if (!pasted && !files.length) throw new Error("Add at least one image or paste the receipt text.");
    setProgress(0);
    setFallback("");
    const scan = pasted ? [] : accepted(files);
    const hashes = Array.from(new Set(await Promise.all(scan.map(hashImage))));
    if (photo) {
      let items: Item[] = [];
      let providerUnavailable = false;
      if (form.has("allow_photo")) {
        for (const [index, file] of scan.entries()) {
          const image = await prepareScan(file, true);
          try {
            const response = await fetch("/api/food/inventory/photo", {
              method: "POST", headers: { "Content-Type": "image/jpeg" }, body: image, credentials: "same-origin",
            });
            const data = await response.json();
            if (response.ok) items.push(...data.items);
            else providerUnavailable = true;
          } catch { providerUnavailable = true; }
          setProgress((index + 1) / scan.length);
        }
      }
      if (!items.length) {
        try {
          if (providerUnavailable) setFallback("Cloud recognition is unavailable. Trying the on-device produce detector…");
          const { detectProduce } = await import("./produce-detector");
          items = await detectProduce(scan, setProgress);
        } catch { throw new Error("Photo recognition is unavailable. Search for the foods or scan a barcode."); }
      }
      onPreview({ items, retailer: "", order_id: "", purchased_on: null, totals: {},
        existing_import: false, unconfirmed_status: false }, hashes);
    } else {
      const pages = pasted ? [pasted] : await readReceipts(scan, form.has("hindi"), setProgress, method === "order");
      dadiCue("", "thinking", false);
      const draft = await api<Preview>("food/inventory/preview", "POST", { method, pages, images: hashes });
      onPreview(draft, hashes, scan);
    }
  }}>{busy => <>
    <div className="import-drop"
      onDragOver={event => event.preventDefault()} onDrop={event => {
        event.preventDefault(); if (!busy) select(event.dataTransfer.files);
      }}>
      <ImagePlus size={34} strokeWidth={1.5} />
      <strong>{photo ? "Choose clear photos of your groceries" : "Drop your receipt or order images here"}</strong>
      <small>JPEG, PNG or WebP · up to five images</small>
      <div className="form-actions">
        <label className="button secondary file-action">Choose files
          <input type="file" accept={formats} multiple className="sr-only" disabled={busy} onChange={event => {
            select(event.target.files); event.target.value = "";
          }} /></label>
        <label className="button secondary file-action"><Camera size={16} /> Take a photo
          <input type="file" accept={formats} capture="environment" className="sr-only" disabled={busy} onChange={event => {
            select(event.target.files); event.target.value = "";
          }} /></label>
      </div>
    </div>
    {error && <Alert>{error}</Alert>}
    {files.length > 0 && <ul className="import-images">{files.map((file, index) =>
      <li key={file.name + index}>
        {thumbnails[index] && <Image src={thumbnails[index]} width={86} height={74} unoptimized alt="" />}
        <span>{file.name}</span>
        <button type="button" className="icon-button" aria-label={"Remove file " + file.name} disabled={busy}
          onClick={() => replaceFiles(files.filter((_, position) => position !== index))}><X size={17} /></button>
      </li>)}</ul>}
    {photo ? <><p className="muted">On-device recognition can suggest a few common fruits and vegetables. The first use downloads the detector. Confirm every quantity yourself.</p>
      <label className="toggle-row"><input type="checkbox" name="allow_photo" disabled={busy} />
        Allow Google’s vision service to inspect these photos for more foods and packs. Keep private labels and people out of the image.
      </label></> : <>
      <p className="muted">Cravo reads receipt images on this device. It sends recognized text for review and discards the images when you leave.</p>
      <label className="toggle-row"><input name="hindi" type="checkbox" disabled={busy} /> Read Hindi and English</label>
      <details><summary>Paste receipt text instead</summary>
        <label><span className="sr-only">Receipt text</span><textarea name="receipt_text" rows={5} maxLength={9000} disabled={busy} /></label>
      </details>
    </>}
    {busy && <div role="status" className="scan-progress"><progress value={progress} max={1} aria-label="Image reading progress" />
      <span>{fallback || (photo ? "Looking for visible groceries…" : "Reading receipt text…")}</span></div>}
    <div className="form-actions">
      <button className="button primary" disabled={busy}>{busy ? "Preparing review…" : photo ? "Identify groceries" : "Read receipt"} <ArrowRight size={16} /></button>
      {photo && <button type="button" className="text-button" disabled={busy} onClick={onManual}>Search instead</button>}
    </div>
  </>}</AsyncForm>;
}

function ReviewRow({ item, index, onChange, onRemove }: {
  item: Item; index: number; onChange: (row: Item) => void; onRemove: () => void;
}) {
  const [matching, setMatching] = useState(false);
  const number = index + 1;
  const label = item.name || "New item";
  return <article className="review-row">
    <header>
      <FoodImage food={{ ...item, category: item.category }} ingredient />
      <div><strong>{label}</strong><small>{item.match || (item.classification === "nonfood" ? "Household item" : "Check the name and quantity")}
        {item.confidence === "review" && item.match ? " · suggested match" : ""}</small>
        {item.review_quantity && <small role="status">Pack size or number of packs needs review.</small>}</div>
      <label className="toggle-row"><input checked={item.included} type="checkbox"
        aria-label={"Include " + label} onChange={event => onChange({ ...item, included: event.target.checked })} /> Include</label>
    </header>
    <div className="review-fields">
      <label>Item {number} name<input maxLength={150} value={item.name} onChange={event => onChange({ ...item, name: event.target.value })} /></label>
      <label>Category<select value={item.classification} onChange={event => {
        const classification = event.target.value as Item["classification"];
        onChange({ ...item, classification, included: classification === "food" });
      }}><option value="food">Food</option><option value="nonfood">Non-food</option><option value="unknown">Needs review</option></select></label>
      <label>Quantity<input type="number" min={1} max={100000} step={1} value={item.quantity ?? ""}
        onChange={event => onChange({ ...item, quantity: event.target.value ? Number(event.target.value) : null, review_quantity:false })} /></label>
      <label>Unit<select value={item.unit ?? "g"} onChange={event => onChange({ ...item, unit: event.target.value as Unit })}>
        <option value="g">g</option><option value="ml">ml</option><option value="each">items</option>
      </select></label>
      <label>Line total (₹)<input type="number" inputMode="decimal" min={0} max={100000} step=".01"
        value={item.costInput ?? (item.amount == null ? "" : item.amount / 100)}
        onChange={event => onChange({ ...item, costInput: event.target.value, amount_candidates: [] })} /></label>
      <label>Expiry date<input type="date" value={item.expires_on ?? ""} onChange={event => onChange({ ...item, expires_on: event.target.value })} /></label>
    </div>
    {!!item.amount_candidates?.length && <div className="provider-note">
      <strong>Check scanned line price</strong><p className="muted">The currency symbol was unclear. Choose the exact amount from the receipt, or enter it above.</p>
      <div className="form-actions">{item.amount_candidates.map(value => <button key={value} type="button" className="button secondary"
        onClick={() => onChange({...item, costInput:String(value/100), amount_candidates:[]})}>Use {cash(value)}</button>)}</div>
    </div>}
    <div className="form-actions">
      <button type="button" className="text-button" onClick={() => setMatching(!matching)}>{matching ? "Close search" : item.ingredient_id || item.barcode ? "Change match" : "Match a food"}</button>
      <button type="button" className="text-button danger" onClick={onRemove}>Remove row</button>
    </div>
    {matching && <ProductSearch initial={item.name} onPick={choice => {
      const chosen = graphItem(choice);
      onChange({ ...item, ...chosen, amount: item.amount, costInput: item.costInput,
        quantity: item.quantity ?? chosen.quantity, unit: item.unit ?? chosen.unit, expires_on: item.expires_on });
      setMatching(false);
    }} />}
  </article>;
}

export function PantryImportPage({ onSaved }: { onSaved: () => void }) {
  const router = useRouter();
  const params = useSearchParams();
  const proposed = methods.find(row => row.id === params.get("method"))?.id;
  const [method, setMethod] = useState<Method>(proposed ?? "manual");
  const [phase, setPhase] = useState(proposed ? 1 : 0);
  const [items, setItems] = useState<Item[]>([]);
  const [hashes, setHashes] = useState<string[]>([]);
  const [draft, setDraft] = useState<Preview>();
  const [originals,setOriginals] = useState<File[]>([]);
  const [sourceUrls,setSourceUrls] = useState<string[]>([]);
  const [retailer, setRetailer] = useState("");
  const [order, setOrder] = useState("");
  const [date, setDate] = useState("");
  const [barcode, setBarcode] = useState(params.get("code") ?? "");
  const [product, setProduct] = useState<GraphItem>();
  const [expense, setExpense] = useState("pantry");
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const key = useRef("");
  const purchase = method === "receipt" || method === "order";
  const chosen = items.filter(item => item.included && item.classification === "food");
  const foodTotal = chosen.reduce((total, item) => {
    try { return total + (lineAmount(item) ?? 0); } catch { return total; }
  }, 0);

  useEffect(() => { heading.current?.focus(); }, [phase]);
  useEffect(() => {
    const urls = originals.map(file => URL.createObjectURL(file));
    // Source images remain local to this page and are released on leaving.
    const id = requestAnimationFrame(() => setSourceUrls(urls));
    return () => {cancelAnimationFrame(id); urls.forEach(url => URL.revokeObjectURL(url));};
  }, [originals]);
  useEffect(() => {
    if (phase !== 3) return;
    const stop = new AbortController();
    api<Expense[]>("expenses", "GET", undefined, stop.signal).then(setExpenses).catch(() => {});
    return () => stop.abort();
  }, [phase]);

  function lineAmount(item: Item) {
    return item.costInput !== undefined ? paise(item.costInput) : item.amount ?? null;
  }
  function add(item: Item) {
    setItems(rows => rows.length >= 50 ? rows : [...rows, item]);
  }
  function selectMethod(next: Method) {
    if (next !== method) { setItems([]); setDraft(undefined); setHashes([]); setOriginals([]); setBarcode(""); setProduct(undefined); }
    setMethod(next); setPhase(1); setError("");
  }
  function inspect(result: Preview, images: string[], sources: File[] = []) {
    setDraft(result); setOriginals(sources); setHashes(images); setItems(result.items);
    setRetailer(result.retailer); setOrder(result.order_id); setDate(result.purchased_on ?? ""); setPhase(2);
  }
  async function lookup(code: string) {
    setError(""); setBusy(true); setProduct(undefined);
    try { setProduct(await api<GraphItem>("food/graph/barcode/" + encodeURIComponent(code.trim()))); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Could not look up that barcode."); }
    finally { setBusy(false); }
  }
  const reviewedLineAmounts = items.map(item => {
    try {return lineAmount(item);} catch {return null;}
  });
  const completeLineTotal = items.length && reviewedLineAmounts.every(value => value != null)
    ? reviewedLineAmounts.reduce<number>((total,value) => total+(value ?? 0),0) : null;
  const itemTotal = draft?.totals["item total"] ?? draft?.totals["items total"] ?? draft?.totals.subtotal ?? draft?.totals["sub total"];
  const mismatched = completeLineTotal !== null && itemTotal !== undefined && completeLineTotal !== itemTotal;

  function review() {
    try {
      if (!chosen.length) throw new Error("Include at least one food item.");
      if (items.some(item => item.included && item.classification === "unknown")) throw new Error("Classify or exclude each uncertain item.");
      for (const item of chosen) {
        if (!item.name.trim()) throw new Error("Give each included item a name.");
        lineAmount(item);
      }
      setError(""); setPhase(3);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Review the marked items."); }
  }

  return <div className="pantry-import">
    <Link href="/pantry" className="text-button"><ArrowLeft size={16} /> Back to pantry</Link>
    <StepLine titles={["Method", "Collect", "Review", "Save"]} step={phase} />
    <section className="surface import-surface">
      <h2 ref={heading} tabIndex={-1}>{["How are you adding groceries?", "Add your groceries", "Review each item", "Confirm your changes"][phase]}</h2>
      {error && phase !== 1 && <Alert>{error}</Alert>}
      {phase === 0 && <div className="import-methods">{methods.map(({ id, title, icon: Icon, hint }) =>
        <button type="button" key={id} onClick={() => selectMethod(id)}><Icon size={25} strokeWidth={1.65} />
          <span><strong>{title}</strong><small>{hint}</small></span><ArrowRight size={17} /></button>)}</div>}
      {phase === 1 && <>
        {method === "order" || method === "receipt" || method === "photo" ?
          <ScanInput key={method} method={method} onPreview={inspect} onManual={() => selectMethod("manual")} /> : method === "barcode" ? <>
            <CameraBarcode onCode={code => { setBarcode(code); void lookup(code); }} />
            <AsyncForm action={async () => lookup(barcode)}>{() => <>
              <label>Barcode digits<input inputMode="numeric" value={barcode} onChange={event => setBarcode(event.target.value)}
                pattern="[0-9]{8,14}" maxLength={14} required /></label>
              <button className="button primary" disabled={busy}>{busy ? "Looking up…" : "Look up barcode"}</button>
            </>}</AsyncForm>
            {error && <><Alert>{error}</Alert><button type="button" className="text-button" onClick={() => selectMethod("manual")}>Search or add a custom item</button></>}
            {product && <><ProductFacts item={product} /><button className="button primary" type="button"
              onClick={() => { add(graphItem(product)); setPhase(2); }}><Plus size={17} /> Review product</button></>}
          </> : <>
            <ProductSearch initial={params.get("q") ?? ""} onPick={item => add(graphItem(item))} onCustom={name => add(custom(name))} />
            {items.length > 0 && <div className="import-selection" aria-live="polite">
              {items.map((row, index) => <button key={index} className="chip" type="button" aria-label={"Remove " + row.name}
                onClick={() => setItems(items.filter((_, position) => index !== position))}>{row.name} <X size={14} /></button>)}
            </div>}
            <button className="button primary" type="button" onClick={() => setPhase(2)} disabled={!items.length}>Review {items.length || ""} items <ArrowRight size={17} /></button>
          </>}
        <button className="text-button import-back" type="button" onClick={() => { setPhase(0); setError(""); }}><ArrowLeft size={16} /> Choose another method</button>
      </>}
      {phase === 2 && <>
        {draft?.existing_import && <Alert>This receipt or order has already been imported.</Alert>}
        {draft?.unconfirmed_status && <Alert>The scan may include a cart, return or cancellation. Include only food you purchased and kept.</Alert>}
        {!!sourceUrls.length && <details><summary>View receipt while reviewing</summary>
          <div className="form-actions">{sourceUrls.map((url,index) => <a key={url} href={url} target="_blank" rel="noreferrer" className="button secondary">Open original image {index+1}</a>)}</div>
        </details>}
        {(draft?.warnings ?? []).filter(warning => {
          if (warning.includes("does not match the sum")) return false;
          if (warning.includes("currency symbols")) return items.some(item => item.included && item.amount_candidates?.length && item.costInput === undefined && item.amount == null) || Object.values(draft?.total_candidates ?? {}).some(values => values.length);
          if (warning.includes("pack sizes")) return items.some(item => item.included && item.review_quantity);
          return true;
        }).map(warning => <Alert key={warning}>{warning}</Alert>)}
        {!!draft && Object.keys(draft.totals).length > 0 && <dl className="receipt-totals">
          {Object.entries(draft.totals).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{cash(value)}</dd></div>)}
        </dl>}
        {!!draft?.total_candidates && Object.entries(draft.total_candidates).map(([name, candidates]) => <div className="provider-note" key={name}>
          <strong>Check scanned {name}</strong>
          <div className="form-actions">{candidates.map(value => <button type="button" key={value} className="button secondary" onClick={() => {
            setDraft(current => {
              if (!current) return current;
              const remaining = {...current.total_candidates};
              delete remaining[name];
              return {...current, totals:{...current.totals,[name]:value}, total_candidates:remaining};
            });
          }}>Use {cash(value)}</button>)}</div>
        </div>)}
        {mismatched && <Alert>Reviewed item amounts {cash(completeLineTotal!)} do not match the scanned item total {cash(itemTotal!)}. Check the original; no difference is added automatically.</Alert>}
        <p className="muted">Check suggested matches and confirm the amount you actually own. Excluded items stay off the pantry and grocery expense.</p>
        {!items.length && <p role="status">No usable lines were recognized. Add items below or try a clearer image.</p>}
        <div className="review-rows">{items.map((item, index) => <ReviewRow key={index} index={index} item={item}
          onChange={row => setItems(rows => rows.map((item, position) => position === index ? row : item))}
          onRemove={() => setItems(rows => rows.filter((_, position) => position !== index))} />)}</div>
        <div className="form-actions"><button type="button" className="button secondary" onClick={() => setPhase(1)}><ArrowLeft size={16} /> Back</button>
          <button type="button" className="button secondary" onClick={() => add(custom())} disabled={items.length >= 50}><Plus size={16} /> Add item</button>
          <button type="button" className="button primary" onClick={review} disabled={draft?.existing_import}>Continue <ArrowRight size={16} /></button>
        </div>
      </>}
      {phase === 3 && <AsyncForm action={async form => {
        const amount = expense === "both" || expense === "expense" ? paise(form.get("amount")) : null;
        const addStock = expense !== "expense";
        if (addStock && chosen.some(item => !Number.isInteger(item.quantity) || (item.quantity ?? 0) < 1)) {
          throw new Error("Go back and confirm positive quantities for all foods added to your pantry.");
        }
        if ((expense === "both" || expense === "expense") && chosen.some(item => lineAmount(item) === null)) {
          throw new Error("Go back and confirm a price for every included food (enter zero only if it really was free).");
        }
        key.current ||= crypto.randomUUID();
        await api("food/inventory/confirm", "POST", {
          request_key: key.current, method, retailer, order_id: order, purchased_on: date || null,
          confirmed_purchase: !purchase || form.has("confirmed"),
          images: hashes,
          items: items.map(item => ({
            name: item.name.trim() || "Excluded item", classification: item.classification, included: item.included,
            ingredient_id: item.ingredient_id, barcode: item.barcode,
            quantity: item.quantity || null, unit: item.quantity ? (item.unit ?? "g") : null,
            expires_on: item.expires_on || null, amount: lineAmount(item),
          })),
          update_pantry: addStock, record_expense: expense === "both" || expense === "expense",
          expense_amount: amount, existing_expense_id: expense === "link" ? Number(form.get("existing")) : null,
          separate_payment: form.has("separate_payment"),
          use_pack_prices: form.has("pack_prices"),
        });
        onSaved(); router.push("/pantry");
      }}>{saving => <>
        <div className="import-summary"><PackageCheck size={28} strokeWidth={1.6} />
          <div><strong>{chosen.length} reviewed {chosen.length === 1 ? "food" : "foods"}</strong>
            <p>Food line totals · {cash(foodTotal)}</p></div></div>
        {purchase && mismatched && <Alert>Reviewed line amounts and scanned item total differ. Only your reviewed food lines are used for an expense.</Alert>}
        {purchase && <><details><summary>Purchase details (optional)</summary><div className="fields">
          <label>Retailer or shop<input value={retailer} onChange={event => setRetailer(event.target.value)} maxLength={80} /></label>
          <label>Invoice or order ID<input value={order} onChange={event => setOrder(event.target.value)} maxLength={80} /></label>
          <label>Purchase date<input type="date" value={date} max={indiaToday()} onChange={event => setDate(event.target.value)} /></label>
        </div></details><label className="toggle-row"><input type="checkbox" name="confirmed" required /> I purchased and kept the included items.</label>
          <label className="toggle-row"><input type="checkbox" name="pack_prices" /> Save reviewed gram-based line prices for my comparisons</label></>}
        <label>What should Cravo update?<select value={expense} onChange={event => setExpense(event.target.value)}>
          <option value="pantry">Pantry only</option><option value="both">Pantry and grocery expense</option>
          <option value="expense">Grocery expense only</option><option value="link">Pantry and link a recorded expense</option>
        </select></label>
        {(expense === "both" || expense === "expense") && <>
          <label>Confirmed food expense (₹)<input key={foodTotal} name="amount" type="number" min=".01" max={foodTotal / 100}
            step=".01" inputMode="decimal" defaultValue={foodTotal ? foodTotal / 100 : ""} required /></label>
          <p className="muted">Starts with included food line totals. Subtract shared discounts manually. Review line totals to allocate food-related fees. Household items are excluded.</p>
          <label className="toggle-row"><input type="checkbox" name="separate_payment" /> Treat a matching date and amount as a different purchase</label>
        </>}
        {expense === "link" && <label>Recorded groceries<select name="existing" required><option value="">Choose an expense</option>
          {expenses.filter(row => row.day === (date || indiaToday()) && row.category === "Groceries").map(row =>
            <option key={row.id} value={row.id}>{row.label} · {cash(row.amount)} · {dateLabel(row.day)}</option>)}
        </select></label>}
        <div className="form-actions">
          <button type="button" className="button secondary" onClick={() => setPhase(2)} disabled={saving}><ArrowLeft size={16} /> Back</button>
          <button className="button primary" disabled={saving}>{saving ? "Saving…" : "Confirm import"} <ArrowRight size={16} /></button>
        </div>
      </>}</AsyncForm>}
    </section>
  </div>;
}
