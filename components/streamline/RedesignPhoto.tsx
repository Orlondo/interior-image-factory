"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { SectionCard } from "@/components/streamline/SectionCard";
import { SECONDARY_BUTTON_CLASS, SELECT_CLASS } from "@/components/streamline/fields";
import { styles } from "@/lib/combinations";
import { MAX_NOTES_LENGTH, MAX_PHOTO_BYTES, MAX_STYLE_LENGTH } from "@/lib/redesignLimits";
import { defaultRedesignOptions, FINISHES, type FinishKey, type FinishChoice } from "@/lib/redesignOptions";
import { parseRedesignPresets, REDESIGN_PRESETS_KEY, type RedesignPreset } from "@/lib/redesignPresets";
import { cleanName, makeId, MAX_NAME_LENGTH, validateName } from "@/lib/savedItems";
import { useSavedItems } from "@/lib/useSavedItems";
import { useDictation } from "@/lib/useDictation";
import { DictationButton } from "@/components/streamline/DictationButton";
import { MarkupEditor } from "@/components/streamline/MarkupEditor";
import { MAX_PIN_NOTE, type MarkupPin } from "@/lib/markup";

type RedesignPhotoProps = {
  isOpen: boolean;
  onToggle: () => void;
};

const FILE_CLASS = "block w-full text-sm text-[#F5F7FA] file:mr-3 file:rounded-[10px] file:border file:border-[#3A4252] file:bg-[#262B36] file:px-3 file:py-2 file:text-[#F5F7FA]";
const LABEL_CLASS = "flex flex-col gap-2 text-sm font-medium text-[#98A2B3]";

export function RedesignPhoto({ isOpen, onToggle }: RedesignPhotoProps) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [inspiration, setInspiration] = useState<File | null>(null);
  const [inspirationPreview, setInspirationPreview] = useState("");
  const [style, setStyle] = useState("");
  const [notes, setNotes] = useState("");
  const [options, setOptions] = useState(defaultRedesignOptions);
  const [result, setResult] = useState("");
  const [resultModel, setResultModel] = useState("");
  const [tweak, setTweak] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [presetName, setPresetName] = useState("");
  const [selectedPreset, setSelectedPreset] = useState("");
  const [presetMessage, setPresetMessage] = useState("");
  const [unplacedTranscript, setUnplacedTranscript] = useState("");
  const [pins, setPins] = useState<MarkupPin[]>([]);
  const [markupBefore, setMarkupBefore] = useState("");
  const [revision, setRevision] = useState(0);
  const submitting = useRef(false);
  const presets = useSavedItems<RedesignPreset>(REDESIGN_PRESETS_KEY, parseRedesignPresets);
  const dictation = useDictation(isOpen, (target, text) => {
    if (target.startsWith("pin:")) {
      const id = target.slice(4);
      const pin = pins.find((item) => item.id === id);
      if (!pin) { setUnplacedTranscript(text); return; }
      const combined = pin.note.trim() ? `${pin.note.trimEnd()}\n${text}` : text;
      if (combined.length > MAX_PIN_NOTE) { setUnplacedTranscript(text); return; }
      setPins(pins.map((item) => item.id === id ? { ...item, note: combined } : item));
      setUnplacedTranscript("");
      return;
    }
    const current = target === "notes" ? notes : tweak;
    const combined = current.trim() ? `${current.trimEnd()}\n${text}` : text;
    if (combined.length > MAX_NOTES_LENGTH) {
      setUnplacedTranscript(text);
      return;
    }
    if (target === "notes") setNotes(combined);
    else setTweak(combined);
    setUnplacedTranscript("");
  });

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  useEffect(() => () => { if (inspirationPreview) URL.revokeObjectURL(inspirationPreview); }, [inspirationPreview]);

  function chooseFile(next: File | null, kind: "room" | "inspiration") {
    if (!next) return;
    if (!["image/jpeg", "image/png"].includes(next.type) || next.size === 0 || next.size > MAX_PHOTO_BYTES) {
      setError("Choose a JPG or PNG photo up to 10 MB.");
      return;
    }
    setError("");
    if (kind === "room") {
      setFile(next);
      setPreview(URL.createObjectURL(next));
      setResult("");
      setResultModel("");
      setPins([]);
      setMarkupBefore("");
      setRevision((value) => value + 1);
      setTweak("");
    } else {
      setInspiration(next);
      setInspirationPreview(URL.createObjectURL(next));
    }
  }

  function updateFinish(key: FinishKey, patch: Partial<FinishChoice>) {
    setOptions((previous) => ({
      ...previous,
      finishes: { ...previous.finishes, [key]: { ...previous.finishes[key], ...patch } },
    }));
  }

  function savePreset() {
    const validation = validateName(presetName, presets.items.map((item) => item.name));
    if (validation) { setPresetMessage(validation); return; }
    const preset = { id: makeId(), name: cleanName(presetName), style, notes, options };
    const saved = presets.save([...presets.items, preset]);
    if (!saved.ok) { setPresetMessage(saved.message); return; }
    setSelectedPreset(preset.id);
    setPresetName("");
    setPresetMessage("Preset saved on this browser.");
  }

  function applyPreset(id: string) {
    setSelectedPreset(id);
    setPresetMessage("");
    const preset = presets.items.find((item) => item.id === id);
    if (!preset) return;
    setStyle(preset.style);
    setNotes(preset.notes);
    setOptions(preset.options);
    setPresetMessage(`Applied ${preset.name}. Photos are not included in presets.`);
  }

  function deletePreset() {
    const saved = presets.save(presets.items.filter((item) => item.id !== selectedPreset));
    if (!saved.ok) { setPresetMessage(saved.message); return; }
    setSelectedPreset("");
    setPresetMessage("Preset deleted.");
  }

  async function edit(mode: "redesign" | "tweak") {
    if (submitting.current || dictation.busy) return;
    if (!file || (mode === "redesign" && !style.trim()) || (mode === "tweak" && (!result || !tweak.trim()))) {
      setError(mode === "tweak" ? "Enter the change you want to make." : "Choose a photo and enter a design style.");
      return;
    }
    setError("");
    submitting.current = true;
    setLoading(true);
    try {
      const body = new FormData();
      body.append("mode", mode);
      if (mode === "tweak") {
        const blob = await (await fetch(result)).blob();
        body.append("image", new File([blob], "redesign.png", { type: "image/png" }));
        body.append("original", file);
        body.append("tweak", tweak.trim());
      } else {
        body.append("image", file);
        body.append("style", style.trim());
        body.append("notes", notes.trim());
        body.append("options", JSON.stringify(options));
        if (inspiration) body.append("inspiration", inspiration);
      }
      const response = await fetch("/redesign", { method: "POST", body });
      const data: { image?: string; model?: string; error?: string } = await response.json();
      if (!response.ok || !data.image) throw new Error(data.error || "The redesign could not be completed.");
      setResult(`data:image/png;base64,${data.image}`);
      setResultModel(data.model ?? "");
      setPins([]);
      setMarkupBefore("");
      setRevision((value) => value + 1);
      if (mode === "tweak") setTweak("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The redesign could not be completed.");
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  }

  async function applyMarkup(mask: Blob, selectedPins: MarkupPin[]) {
    if (submitting.current || dictation.busy) return;
    submitting.current = true;
    setLoading(true);
    try {
      const imageBlob = await (await fetch(result)).blob();
      const form = new FormData();
      form.append("image", new File([imageBlob], "redesign.png", { type: "image/png" }));
      form.append("mask", new File([mask], "mask.png", { type: "image/png" }));
      form.append("pins", JSON.stringify(selectedPins));
      const response = await fetch("/redesign/markup", { method: "POST", body: form });
      const data: { image?: string; model?: string; error?: string } = await response.json();
      if (!response.ok || !data.image) throw new Error(data.error || "Could not apply the marked changes.");
      setMarkupBefore(result);
      setResult(`data:image/png;base64,${data.image}`);
      setResultModel(data.model ?? "");
      setPins([]);
      setRevision((value) => value + 1);
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void edit("redesign");
  }

  return (
    <SectionCard id="redesign-photo" title="Redesign My Photo" icon="look" isOpen={isOpen} onToggle={onToggle}>
      <p className="mb-4 text-sm text-[#98A2B3]">
        Each request creates one redesign next to the original. Photos and instructions are sent to OpenAI. The room&apos;s structure and viewpoint are meant to stay the same, but results may vary.
      </p>
      <form onSubmit={submit} className="space-y-4">
        <fieldset disabled={loading} className="space-y-4 disabled:opacity-70">
          <label className={LABEL_CLASS}>
            Room photo (JPG or PNG, up to 10 MB)
            <input type="file" disabled={dictation.busy} accept="image/jpeg,image/png" className={FILE_CLASS} onChange={(event) => {
              chooseFile(event.target.files?.[0] ?? null, "room");
              event.target.value = "";
            }} />
          </label>
          {file ? <p className="text-xs text-[#98A2B3]">Selected room photo: {file.name}</p> : null}
          <label className={LABEL_CLASS}>
            Inspiration photo (optional, JPG or PNG, up to 10 MB)
            <input type="file" accept="image/jpeg,image/png" className={FILE_CLASS} onChange={(event) => {
              chooseFile(event.target.files?.[0] ?? null, "inspiration");
              event.target.value = "";
            }} />
          </label>
          {inspiration ? (
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={inspirationPreview} alt="Inspiration photo" className="h-20 w-20 rounded-[10px] object-cover" />
              <span className="text-sm">{inspiration.name}</span>
              <button type="button" className={SECONDARY_BUTTON_CLASS} onClick={() => { setInspiration(null); setInspirationPreview(""); }}>Remove inspiration</button>
            </div>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={LABEL_CLASS}>
              Room type
              <input className={SELECT_CLASS} list="redesign-rooms" value={options.roomType} onChange={(event) => setOptions((old) => ({ ...old, roomType: event.target.value }))} maxLength={MAX_STYLE_LENGTH} placeholder="Choose, type, or leave automatic" />
              <datalist id="redesign-rooms">{["Kitchen", "Bathroom", "Living room", "Bedroom", "Dining room", "Home office", "Entryway", "Laundry room"].map((item) => <option key={item} value={item} />)}</datalist>
            </label>
            <label className={LABEL_CLASS}>
              Design style
              <input className={SELECT_CLASS} list="redesign-styles" value={style} onChange={(event) => setStyle(event.target.value)} maxLength={MAX_STYLE_LENGTH} placeholder="Type or choose a style" required />
              <datalist id="redesign-styles">{styles.map((item) => <option key={item} value={item} />)}</datalist>
            </label>
          </div>
          <div>
            <h3 className="mb-1 text-sm font-semibold">Finish options</h3>
            <p className="mb-3 text-xs text-[#98A2B3]">Leave a choice automatic, pick an option, or add your own description. Check Keep as is to leave that item unchanged.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {FINISHES.map(({ key, label, choices }) => {
                const item = options.finishes[key];
                return (
                  <div key={key} className="space-y-2 rounded-[10px] border border-[#3A4252] p-3">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor={`finish-${key}`} className="text-sm font-medium">{label}</label>
                      <label className="flex items-center gap-2 text-sm text-[#98A2B3]">
                        <input type="checkbox" className="accent-[#4F8CFF]" checked={item.keep} onChange={(event) => updateFinish(key, { keep: event.target.checked })} />
                        Keep as is
                        <span className="sr-only"> {label}</span>
                      </label>
                    </div>
                    <select id={`finish-${key}`} className={SELECT_CLASS} disabled={item.keep} value={item.choice} onChange={(event) => updateFinish(key, { choice: event.target.value })}>
                      <option value="">Automatic</option>
                      {choices.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
                    </select>
                    <input aria-label={`Custom ${label}`} className={SELECT_CLASS} disabled={item.keep} value={item.custom} onChange={(event) => updateFinish(key, { custom: event.target.value })} maxLength={MAX_NOTES_LENGTH} placeholder={`Custom ${label.toLowerCase()} (optional)`} />
                  </div>
                );
              })}
            </div>
          </div>
          <div className="space-y-2">
            <label className={LABEL_CLASS}>
              Anything else?
              <textarea className={`${SELECT_CLASS} h-36 resize-y`} value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={MAX_NOTES_LENGTH} placeholder="Describe anything else you want in the photo" />
            </label>
            <DictationButton label="Anything else" target="notes" dictation={dictation} />
            <p className="text-xs text-[#98A2B3]">Audio is sent to OpenAI for transcription. Recordings stop after two minutes.</p>
          </div>
          <div className="space-y-2 rounded-[10px] border border-[#3A4252] p-3">
            <h3 className="text-sm font-semibold">Saved presets</h3>
            <p className="text-xs text-[#98A2B3]">Saved in this browser; photos are not included.</p>
            <div className="flex flex-wrap gap-2">
              <label className="min-w-[180px] flex-1">
                <span className="sr-only">Choose a preset</span>
                <select className={SELECT_CLASS} disabled={dictation.busy} value={selectedPreset} onChange={(event) => applyPreset(event.target.value)}>
                  <option value="">Choose a preset</option>
                  {presets.items.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
                </select>
              </label>
              <button type="button" className={SECONDARY_BUTTON_CLASS} disabled={!selectedPreset} onClick={deletePreset}>Delete preset</button>
            </div>
            <div className="flex flex-wrap gap-2">
              <input aria-label="Preset name" className={`${SELECT_CLASS} min-w-[180px] flex-1`} value={presetName} maxLength={MAX_NAME_LENGTH} onChange={(event) => setPresetName(event.target.value)} placeholder="Name this preset" />
              <button type="button" className={SECONDARY_BUTTON_CLASS} onClick={savePreset}>Save preset</button>
            </div>
            {presetMessage ? <p role="status" className="text-sm text-[#98A2B3]">{presetMessage}</p> : null}
          </div>
        </fieldset>
        <button type="submit" className={SECONDARY_BUTTON_CLASS} disabled={loading || dictation.busy}>{loading ? "Working..." : "Redesign my photo"}</button>
        {loading ? <p role="status" className="text-sm text-[#98A2B3]">Creating your image. This may take a few minutes.</p> : null}
        {error ? <p role="alert" className="text-sm text-red-300">{error}</p> : null}
      </form>

      {preview ? (
        <div className="mt-5 grid grid-cols-2 gap-3">
          <figure className="min-w-0">
            <figcaption className="mb-2 text-sm font-medium">Original</figcaption>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={preview} alt="Original room" className="h-auto w-full rounded-[10px]" />
          </figure>
          <figure className="min-w-0">
            <figcaption className="mb-2 text-sm font-medium">Redesign</figcaption>
            {result ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={result} alt="Redesigned room" className="h-auto w-full rounded-[10px]" />
                {resultModel ? <p className="mt-2 text-xs text-[#98A2B3]">Created with {resultModel}{resultModel === "gpt-image-2" ? " (fallback; pricing may differ)" : ""}.</p> : null}
                <a href={result} download="room-redesign.png" className={`${SECONDARY_BUTTON_CLASS} mt-3 inline-flex items-center`}>Download redesign</a>
              </>
            ) : <p className="text-sm text-[#98A2B3]">Your redesign will appear here.</p>}
          </figure>
        </div>
      ) : null}
      {markupBefore && result ? (
        <div className="mt-5 grid grid-cols-2 gap-3">
          <figure><figcaption className="mb-2 text-sm font-medium">Before mark up</figcaption>{/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={markupBefore} alt="Before marked changes" className="h-auto w-full rounded-[10px]" /></figure>
          <figure><figcaption className="mb-2 text-sm font-medium">After mark up</figcaption>{/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={result} alt="After marked changes" className="h-auto w-full rounded-[10px]" /></figure>
        </div>
      ) : null}
      {result ? <MarkupEditor key={revision} image={result} pins={pins} setPins={setPins} dictation={dictation} busy={loading} onApply={applyMarkup} /> : null}
      {result ? (
        <form className="mt-5 space-y-3" onSubmit={(event) => { event.preventDefault(); void edit("tweak"); }}>
          <label className={LABEL_CLASS}>
            Tweak this
            <textarea className={`${SELECT_CLASS} h-24 resize-y`} disabled={loading} required maxLength={MAX_NOTES_LENGTH} value={tweak} onChange={(event) => setTweak(event.target.value)} placeholder="For example: make the floor darker" />
          </label>
          <DictationButton label="Tweak this" target="tweak" dictation={dictation} disabled={loading} />
          <p className="text-xs text-[#98A2B3]">Changes apply to the latest redesign, even if a finish was previously marked Keep as is.</p>
          <button type="submit" className={SECONDARY_BUTTON_CLASS} disabled={loading || dictation.busy}>{loading ? "Working..." : "Apply tweak"}</button>
        </form>
      ) : null}
      {!dictation.busy && dictation.message && !unplacedTranscript ? <p role="status" className="mt-3 text-sm text-[#98A2B3]">{dictation.message}</p> : null}
      {dictation.error ? <p role="alert" className="mt-3 text-sm text-red-300">{dictation.error}</p> : null}
      {unplacedTranscript ? (
        <div className="mt-3 space-y-2">
          <p role="alert" className="text-sm text-red-300">The transcription didn&apos;t fit in the box. Copy the text below and shorten it to fit.</p>
          <textarea aria-label="Transcription to copy" readOnly className={`${SELECT_CLASS} h-24 resize-y`} value={unplacedTranscript} />
          <button type="button" className={SECONDARY_BUTTON_CLASS} onClick={() => setUnplacedTranscript("")}>Dismiss transcription</button>
        </div>
      ) : null}
    </SectionCard>
  );
}
