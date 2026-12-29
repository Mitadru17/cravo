"use client";

import { OFFLINE } from "./offline";

import { useCallback, useEffect, useRef, useState } from "react";

type RecognitionResult = ArrayLike<{ transcript: string }> & {isFinal?: boolean};
type Recognition = {
  lang: string; continuous: boolean; interimResults: boolean; start: () => void; stop: () => void;
  abort?: () => void;
  onresult: (event: { results: ArrayLike<RecognitionResult> }) => void;
  onerror: (event: {error?: string}) => void;
  onend: () => void;
};
type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition;
};
type Dictation = {
  engine: Recognition | null;
  timer: number;
  complete: string;
  segment: string;
  instantEnds: number;
};
const joinText = (...parts:string[]) => parts.map(part => part.trim()).filter(Boolean).join(" ");

function detach(input: Recognition | null) {
  if (!input) return;
  input.onresult = input.onerror = input.onend = () => {};
  try {input.stop();} catch { /* browser already stopped */ }
}

export function useDictation(onTranscript: (text: string) => void, language = "en-IN") {
  const [listening, setListening] = useState(false);
  const [message, setMessage] = useState("");
  const session = useRef<Dictation | null>(null);
  const callback = useRef(onTranscript);
  useEffect(() => {callback.current = onTranscript;}, [onTranscript]);

  const stop = useCallback((notice?:string) => {
    const current = session.current;
    session.current = null;
    if (current) {
      window.clearTimeout(current.timer);
      detach(current.engine);
      setMessage(notice ?? (joinText(current.complete,current.segment)
        ? "Review the transcript before submitting." : "Microphone stopped."));
    }
    setListening(false);
  }, []);

  useEffect(() => () => {
    const current = session.current;
    session.current = null;
    if (current) {
      window.clearTimeout(current.timer);
      detach(current.engine);
    }
  }, []);

  function listen() {
    if (OFFLINE) {setMessage("Voice recognition is unavailable offline. Type your message instead.");return;}
    if (session.current) {stop();return;}
    const browser = window as SpeechWindow;
    const Engine = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    if (!Engine) {setMessage("Voice input is unavailable here. You can type your request.");return;}
    const current:Dictation = {engine:null,timer:0,complete:"",segment:"",instantEnds:0};
    session.current = current;
    setListening(true);
    setMessage("Listening… tap Stop when you're finished.");

    function start() {
      if (session.current !== current || !Engine) return;
      try {
        const input = new Engine();
        current.engine = input;
        input.lang = language;
        input.continuous = true;
        input.interimResults = true;
        const started = Date.now();
        const isCurrent = () => session.current === current && current.engine === input;
        input.onresult = event => {
          if (!isCurrent()) return;
          // Recognition events contain the complete result list for this engine,
          // including any revised interim segment. Replace it, never append it twice.
          current.segment = Array.from(event.results, result => result[0]?.transcript ?? "").map(text => text.trim()).filter(Boolean).join(" ");
          const transcript = joinText(current.complete,current.segment);
          if (transcript) callback.current(transcript);
        };
        input.onerror = event => {
          if (!isCurrent() || event.error === "no-speech") return; // normal silence: onend can retry
          const permission = event.error === "not-allowed" || event.error === "service-not-allowed";
          stop(permission ? "Microphone permission is off. Allow access or type your request."
            : "Voice input stopped. Try again or type your request.");
        };
        input.onend = () => {
          if (!isCurrent()) return;
          current.engine = null;
          current.complete = joinText(current.complete,current.segment);
          current.segment = "";
          current.instantEnds = Date.now() - started < 750 ? current.instantEnds + 1 : 0;
          // Some browsers end after an ordinary pause even in continuous mode.
          // Restart only while this user-started session is active; guard rapid failures.
          if (current.instantEnds >= 5) {stop("The microphone could not keep listening. Tap to try again.");return;}
          current.timer = window.setTimeout(start, 300);
        };
        input.start();
      } catch {
        stop("The microphone could not start. You can type your request.");
      }
    }
    start();
  }
  return {listening,message,setMessage,listen,stop};
}
