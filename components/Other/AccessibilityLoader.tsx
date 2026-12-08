"use client";

import { useEffect } from "react";

export default function AccessibilityLoader() {
  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      try {
        const { Accessibility } = await import("accessibility");
        if (cancelled) return;
        // @ts-ignore — package types may be incomplete
        new Accessibility({
          modules: {
            invertColors: true,
            textToSpeech: false,
            increaseText: true,
            decreaseText: true,
            decreaseLineHeight: true,
            decreaseTextSpacing: true,
            disableAnimations: true,
            increaseLineHeight: true,
            increaseTextSpacing: true,
            grayHues: true,
            bigCursor: true,
            readingGuide: true,
            speechToText: true,
            underlineLinks: true,
          },
          textToSpeechLang: "en-US",
          speechToTextLang: "en-US",
        });
      } catch (e) {
        console.warn("Accessibility init failed:", e);
      }
    };

    const idleWindow = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    if (typeof idleWindow.requestIdleCallback === "function") {
      const id = idleWindow.requestIdleCallback(() => void init(), { timeout: 2500 });
      return () => {
        cancelled = true;
        idleWindow.cancelIdleCallback?.(id);
      };
    }

    const timer = window.setTimeout(() => void init(), 800);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  return null;
}
