"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AUDIO_EXTENSIONS, MAX_RECORDING_BYTES, MAX_RECORDING_MS } from "@/lib/transcriptionLimits";

export type DictationTarget = "notes" | "tweak" | `pin:${string}`;
type Phase = "idle" | "requesting" | "listening" | "transcribing";

export function useDictation(isOpen: boolean, onText: (target: DictationTarget, text: string) => void) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [target, setTarget] = useState<DictationTarget | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const session = useRef(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abort = useRef<AbortController | null>(null);
  const busy = useRef(false);
  const onTextRef = useRef(onText);
  useEffect(() => { onTextRef.current = onText; }, [onText]);

  const release = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    recorder.current = null;
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const currentSession = session;
    return () => {
      currentSession.current++;
      abort.current?.abort();
      const active = recorder.current;
      if (active && active.state !== "inactive") active.stop();
      release();
      busy.current = false;
      setPhase("idle");
      setTarget(null);
      setMessage("");
      setError("");
    };
  }, [isOpen, release]);

  async function toggle(nextTarget: DictationTarget) {
    if (recorder.current && phase === "listening" && target === nextTarget) {
      recorder.current.stop();
      setPhase("transcribing");
      setMessage("Processing your recording...");
      return;
    }
    if (busy.current) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("Microphone recording is not supported here. Use a supported browser on localhost or HTTPS.");
      return;
    }
    const mimeType = ["audio/webm", "audio/mp4", "audio/ogg"].find((type) => MediaRecorder.isTypeSupported(type));
    if (!mimeType) {
      setError("This browser cannot record a supported audio format. Try a different browser.");
      return;
    }

    busy.current = true;
    const id = ++session.current;
    setTarget(nextTarget);
    setError("");
    setMessage("Waiting for microphone permission...");
    setPhase("requesting");
    try {
      const input = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (session.current !== id) {
        input.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = input;
      const active = new MediaRecorder(input, { mimeType });
      recorder.current = active;
      const chunks: Blob[] = [];
      let bytes = 0;
      let recordingError = "";
      active.ondataavailable = (event) => {
        if (event.data.size) {
          chunks.push(event.data);
          bytes += event.data.size;
          if (bytes > MAX_RECORDING_BYTES && active.state !== "inactive") {
            recordingError = "Recording was too large. Please record a shorter message.";
            active.stop();
          }
        }
      };
      active.onerror = () => {
        recordingError = "The microphone recording failed. Please try again.";
        if (active.state !== "inactive") active.stop();
      };
      input.getAudioTracks().forEach((track) => {
        track.onended = () => {
          if (active.state !== "inactive") {
            recordingError = "The microphone stopped unexpectedly. Please try again.";
            active.stop();
          }
        };
      });
      active.onstop = async () => {
        release();
        if (session.current !== id) return;
        if (recordingError || bytes > MAX_RECORDING_BYTES || bytes === 0) {
          setError(recordingError || "No audio was recorded. Please try again.");
          setMessage("");
          setPhase("idle");
          setTarget(null);
          busy.current = false;
          return;
        }
        setPhase("transcribing");
        setMessage("Sending audio to OpenAI for transcription...");
        const controller = new AbortController();
        abort.current = controller;
        try {
          const form = new FormData();
          form.append("audio", new File(chunks, `recording.${AUDIO_EXTENSIONS[mimeType]}`, { type: mimeType }));
          const response = await fetch("/redesign/transcribe", { method: "POST", body: form, signal: controller.signal });
          const data: { text?: string; error?: string } = await response.json();
          if (!response.ok || !data.text) throw new Error(data.error || "Could not transcribe the recording.");
          if (session.current === id) {
            onTextRef.current(nextTarget, data.text);
            setMessage("Transcription added. Please review it before generating.");
          }
        } catch (caught) {
          if (session.current === id) {
            setError(caught instanceof Error ? caught.message : "Could not transcribe the recording.");
            setMessage("");
          }
        } finally {
          if (session.current === id) {
            abort.current = null;
            busy.current = false;
            setPhase("idle");
            setTarget(null);
          }
        }
      };
      active.start(1000);
      setPhase("listening");
      setMessage("Listening... Press the microphone again to stop.");
      timer.current = setTimeout(() => {
        if (active.state !== "inactive") {
          active.stop();
          setPhase("transcribing");
          setMessage("Two-minute limit reached. Transcribing your recording...");
        }
      }, MAX_RECORDING_MS);
    } catch (caught) {
      release();
      if (session.current !== id) return;
      setError(caught instanceof DOMException && (caught.name === "NotAllowedError" || caught.name === "SecurityError")
        ? "Microphone permission was denied. Allow microphone access in your browser and try again."
        : "Could not start the microphone. Check your microphone and try again.");
      setMessage("");
      setPhase("idle");
      setTarget(null);
      busy.current = false;
    }
  }

  return { phase, target, message, error, toggle, busy: phase !== "idle" };
}
