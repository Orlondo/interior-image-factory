"use client";

import { SECONDARY_BUTTON_CLASS } from "@/components/streamline/fields";
import type { DictationTarget, useDictation } from "@/lib/useDictation";

type Props = {
  label: string;
  target: DictationTarget;
  dictation: ReturnType<typeof useDictation>;
  disabled?: boolean;
};

export function DictationButton({ label, target, dictation, disabled }: Props) {
  const active = dictation.target === target;
  const listening = active && dictation.phase === "listening";
  const unavailable = disabled || (dictation.busy && !listening);
  return (
    <div className="space-y-2">
      <button
        type="button"
        className={`${SECONDARY_BUTTON_CLASS} inline-flex items-center gap-2 ${listening ? "border-red-400 text-red-200" : ""}`}
        aria-label={`${listening ? "Stop recording" : "Record"} ${label}`}
        aria-pressed={listening}
        disabled={unavailable}
        onClick={() => void dictation.toggle(target)}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="9" y="2" width="6" height="13" rx="3" />
          <path d="M5 11a7 7 0 0 0 14 0M12 18v4m-4 0h8" />
        </svg>
        {listening ? "Listening — press to stop" : "Use microphone"}
      </button>
      {active && dictation.message ? <p role="status" className="text-sm text-[#98A2B3]">{dictation.message}</p> : null}
    </div>
  );
}
