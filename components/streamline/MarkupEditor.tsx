"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { DictationButton } from "@/components/streamline/DictationButton";
import { SECONDARY_BUTTON_CLASS, SELECT_CLASS } from "@/components/streamline/fields";
import { MAX_MARKUP_PINS, MAX_PIN_NOTE, pinLocation, type MarkupPin } from "@/lib/markup";
import { makeId } from "@/lib/savedItems";
import type { useDictation } from "@/lib/useDictation";

type Point = { x: number; y: number };
type Stroke = { points: Point[]; size: number; erase: boolean };
type Snapshot = { strokes: Stroke[]; pins: MarkupPin[] };
type Props = {
  image: string;
  pins: MarkupPin[];
  setPins: (pins: MarkupPin[]) => void;
  dictation: ReturnType<typeof useDictation>;
  busy: boolean;
  onApply: (mask: Blob, pins: MarkupPin[]) => Promise<void>;
};

function renderStrokes(canvas: HTMLCanvasElement, strokes: Stroke[]) {
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Your browser could not draw the mask.");
  context.clearRect(0, 0, canvas.width, canvas.height);
  for (const stroke of strokes) {
    context.globalCompositeOperation = stroke.erase ? "destination-out" : "source-over";
    context.strokeStyle = stroke.erase ? "#000" : "rgba(255,60,60,0.65)";
    context.fillStyle = stroke.erase ? "#000" : "rgba(255,60,60,0.65)";
    context.lineWidth = stroke.size * canvas.width;
    context.lineCap = "round";
    context.lineJoin = "round";
    const first = stroke.points[0];
    if (!first) continue;
    context.beginPath();
    context.arc(first.x * canvas.width, first.y * canvas.height, context.lineWidth / 2, 0, Math.PI * 2);
    context.fill();
    context.beginPath();
    context.moveTo(first.x * canvas.width, first.y * canvas.height);
    for (const point of stroke.points.slice(1)) context.lineTo(point.x * canvas.width, point.y * canvas.height);
    context.stroke();
  }
  context.globalCompositeOperation = "source-over";
}

export function MarkupEditor({ image, pins, setPins, dictation, busy, onApply }: Props) {
  const [tool, setTool] = useState<"brush" | "erase" | "pin">("brush");
  const [brushSize, setBrushSize] = useState(4);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [history, setHistory] = useState<Snapshot[]>([]);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [error, setError] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const active = useRef<Stroke | null>(null);
  const locked = busy || dictation.busy;

  useEffect(() => {
    if (canvas.current && dimensions.width && dimensions.height) renderStrokes(canvas.current, strokes);
  }, [strokes, dimensions]);

  function remember() {
    setHistory((previous) => [...previous.slice(-49), { strokes, pins }]);
  }

  function position(event: PointerEvent<HTMLCanvasElement>): Point {
    const bounds = event.currentTarget.getBoundingClientRect();
    return { x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)), y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height)) };
  }

  function start(event: PointerEvent<HTMLCanvasElement>) {
    if (locked || event.button !== 0 || !dimensions.width) return;
    event.preventDefault();
    const point = position(event);
    if (tool === "pin") {
      if (pins.length >= MAX_MARKUP_PINS) { setError(`You can add up to ${MAX_MARKUP_PINS} pins.`); return; }
      remember();
      setPins([...pins, { id: makeId(), ...point, note: "" }]);
      setError("");
      return;
    }
    remember();
    const stroke = { points: [point], size: brushSize / 100, erase: tool === "erase" };
    active.current = stroke;
    event.currentTarget.setPointerCapture(event.pointerId);
    setStrokes((old) => [...old, stroke]);
  }

  function move(event: PointerEvent<HTMLCanvasElement>) {
    if (!active.current) return;
    const stroke = { ...active.current, points: [...active.current.points, position(event)] };
    active.current = stroke;
    setStrokes((old) => [...old.slice(0, -1), stroke]);
  }

  async function apply() {
    setError("");
    if (!pins.length || pins.some((pin) => !pin.note.trim())) {
      setError("Add at least one pin and write a note for every pin.");
      return;
    }
    try {
      const overlay = canvas.current;
      if (!overlay || !overlay.width || !overlay.height) throw new Error("The image is not ready yet.");
      const context = overlay.getContext("2d");
      if (!context) throw new Error("Your browser could not read the highlighted areas.");
      const pixels = context.getImageData(0, 0, overlay.width, overlay.height);
      for (const pin of pins) {
        const x = Math.min(overlay.width - 1, Math.floor(pin.x * overlay.width));
        const y = Math.min(overlay.height - 1, Math.floor(pin.y * overlay.height));
        if (pixels.data[(y * overlay.width + x) * 4 + 3] === 0) throw new Error("Paint over each pin's location before applying changes.");
      }
      for (let i = 0; i < pixels.data.length; i += 4) {
        pixels.data[i] = 0;
        pixels.data[i + 1] = 0;
        pixels.data[i + 2] = 0;
        pixels.data[i + 3] = pixels.data[i + 3] > 0 ? 0 : 255;
      }
      const mask = document.createElement("canvas");
      mask.width = overlay.width;
      mask.height = overlay.height;
      const maskContext = mask.getContext("2d");
      if (!maskContext) throw new Error("Your browser could not create the mask.");
      maskContext.putImageData(pixels, 0, 0);
      const blob = await new Promise<Blob | null>((resolve) => mask.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("Your browser could not create the mask.");
      await onApply(blob, pins);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not apply the marked changes.");
    }
  }

  return (
    <section aria-labelledby="markup-heading" className="mt-6 space-y-3 rounded-[10px] border border-[#3A4252] p-3">
      <h3 id="markup-heading" className="font-semibold">Mark Up</h3>
      <p className="text-sm text-[#98A2B3]">Paint the areas to change, then place a numbered pin inside each painted area and describe the change. Unpainted pixels will be kept exactly as they are.</p>
      <div className="flex flex-wrap items-center gap-2">
        {(["brush", "erase", "pin"] as const).map((value) => (
          <button key={value} type="button" className={SECONDARY_BUTTON_CLASS} disabled={locked} aria-pressed={tool === value} onClick={() => setTool(value)}>
            {value === "brush" ? "Brush" : value === "erase" ? "Eraser" : "Add pin"}
          </button>
        ))}
        <label className="flex items-center gap-2 text-sm">Brush size <input aria-label="Brush size" type="range" min="1" max="20" value={brushSize} disabled={locked} onChange={(event) => setBrushSize(Number(event.target.value))} /> {brushSize}%</label>
        <button type="button" className={SECONDARY_BUTTON_CLASS} disabled={locked || history.length === 0} onClick={() => {
          const previous = history[history.length - 1];
          setStrokes(previous.strokes); setPins(previous.pins); setHistory(history.slice(0, -1));
        }}>Undo</button>
        <button type="button" className={SECONDARY_BUTTON_CLASS} disabled={locked || (!strokes.length && !pins.length)} onClick={() => { remember(); setStrokes([]); setPins([]); }}>Clear</button>
      </div>
      <div className="relative w-full overflow-hidden rounded-[10px]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={image} alt="Redesign to mark up" className="block h-auto w-full" onLoad={(event) => setDimensions({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} />
        <canvas
          ref={canvas} width={dimensions.width} height={dimensions.height}
          aria-label="Mark up image" className="absolute inset-0 h-full w-full touch-none cursor-crosshair"
          onPointerDown={start} onPointerMove={move} onPointerUp={() => { active.current = null; }} onPointerCancel={() => { active.current = null; }}
        />
        {pins.map((pin, index) => <span key={pin.id} aria-hidden="true" className="pointer-events-none absolute flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-[#4F8CFF] text-xs font-bold text-white" style={{ left: `${pin.x * 100}%`, top: `${pin.y * 100}%` }}>{index + 1}</span>)}
      </div>
      {pins.map((pin, index) => (
        <div key={pin.id} className="space-y-2 rounded-[10px] border border-[#3A4252] p-3">
          <label className="flex flex-col gap-2 text-sm font-medium">
            {index + 1}. Note for {pinLocation(pin.x, pin.y)}
            <textarea className={`${SELECT_CLASS} h-20 resize-y`} maxLength={MAX_PIN_NOTE} value={pin.note} disabled={busy} onChange={(event) => setPins(pins.map((item) => item.id === pin.id ? { ...item, note: event.target.value } : item))} />
          </label>
          <div className="flex flex-wrap items-start gap-2">
            <DictationButton label={`pin ${index + 1}`} target={`pin:${pin.id}`} dictation={dictation} disabled={busy} />
            <button type="button" className={SECONDARY_BUTTON_CLASS} disabled={locked} onClick={() => { remember(); setPins(pins.filter((item) => item.id !== pin.id)); }}>Remove pin {index + 1}</button>
          </div>
        </div>
      ))}
      <button type="button" className={SECONDARY_BUTTON_CLASS} disabled={locked} onClick={() => void apply()}>{busy ? "Applying changes..." : "Apply changes"}</button>
      {error ? <p role="alert" className="text-sm text-red-300">{error}</p> : null}
    </section>
  );
}
