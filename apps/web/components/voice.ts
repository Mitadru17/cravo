"use client";

import { useEffect, useRef, useState } from "react";

type Recognition = {
  lang: string; interimResults: boolean; start: () => void; stop: () => void;
  onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onerror: () => void; onend: () => void;
};
type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition;
};

export function useDictation(onTranscript: (text: string) => void, language = "en-IN") {
  const [listening, setListening] = useState(false);
  const [message, setMessage] = useState("");
  const voice = useRef<Recognition | null>(null);
  useEffect(() => () => {
    const input = voice.current;
    if (input) {
      input.onresult = input.onerror = input.onend = () => {};
      input.stop();
    }
  }, []);

  function listen() {
    if (listening) { voice.current?.stop(); return; }
    const browser = window as SpeechWindow;
    const Engine = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    if (!Engine) { setMessage("Voice input is unavailable here. You can type your request."); return; }
    try {
      const input = new Engine();
      voice.current = input; input.lang = language; input.interimResults = false;
      input.onresult = event => {
        onTranscript(event.results[0][0].transcript);
        setMessage("Review the transcript before submitting.");
      };
      input.onerror = () => {
        setListening(false);
        setMessage("No transcript received. Check microphone permission or type your request.");
      };
      input.onend = () => setListening(false);
      input.start(); setListening(true); setMessage("Listening…");
    } catch { setListening(false); setMessage("The microphone could not start. You can type your request."); }
  }
  return { listening, message, setMessage, listen };
}
