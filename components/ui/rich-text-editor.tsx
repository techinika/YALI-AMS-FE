"use client";

import { useEffect, useRef, useState } from "react";
import DOMPurify from "dompurify";
import { Bold, Italic, Link2, Underline } from "lucide-react";

const RichTextEditor = ({
  message,
  setMessage,
}: {
  message: string;
  setMessage: (v: string) => void;
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const lastEmittedRef = useRef<string>("");

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (message !== lastEmittedRef.current) {
      const clean = DOMPurify.sanitize(message);
      el.innerHTML = clean;
      lastEmittedRef.current = clean;
    }
  }, [message]);

  const emitChange = () => {
    if (!editorRef.current) return;
    const html = editorRef.current.innerHTML;
    lastEmittedRef.current = html;
    setMessage(html);
  };

  const format = (command: string, value: string | undefined = undefined) => {
    editorRef.current?.focus();
    document.execCommand(command, false, value);
    emitChange();
  };

  const applyLink = () => {
    const trimmed = linkUrl.trim();
    if (trimmed) {
      const safeUrl = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
      format("createLink", safeUrl);
    }
    setLinkUrl("");
    setShowLinkInput(false);
  };

  return (
    <div className="w-full space-y-2">
      <div className="flex flex-wrap items-center gap-1.5 border border-border p-1.5 rounded-lg bg-muted/40">
        <button
          type="button"
          onClick={() => format("bold")}
          aria-label="Bold"
          className="inline-flex items-center justify-center min-h-[36px] min-w-[36px] px-2.5 py-1 text-sm border border-border bg-card rounded-md hover:bg-accent"
        >
          <Bold className="w-4 h-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => format("italic")}
          aria-label="Italic"
          className="inline-flex items-center justify-center min-h-[36px] min-w-[36px] px-2.5 py-1 text-sm border border-border bg-card rounded-md hover:bg-accent"
        >
          <Italic className="w-4 h-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => format("underline")}
          aria-label="Underline"
          className="inline-flex items-center justify-center min-h-[36px] min-w-[36px] px-2.5 py-1 text-sm border border-border bg-card rounded-md hover:bg-accent"
        >
          <Underline className="w-4 h-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => setShowLinkInput((prev) => !prev)}
          aria-label="Insert link"
          aria-expanded={showLinkInput}
          className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1 text-xs font-medium border border-border bg-card rounded-md hover:bg-accent text-primary"
        >
          <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Link</span>
        </button>
      </div>

      {showLinkInput && (
        <div className="flex flex-col sm:flex-row gap-2 p-2.5 rounded-lg border border-border bg-muted/30">
          <input
            type="url"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            placeholder="https://example.com"
            aria-label="Link URL"
            className="flex-1 min-h-[40px] px-3 py-1.5 text-sm bg-card border border-input rounded-md focus:outline-none focus:ring-2 focus:ring-ring/30"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={applyLink}
              className="min-h-[40px] px-3 py-1.5 text-xs font-semibold rounded-md bg-primary text-primary-foreground hover:bg-primary/90"
            >
              Add Link
            </button>
            <button
              type="button"
              onClick={() => {
                setShowLinkInput(false);
                setLinkUrl("");
              }}
              className="min-h-[40px] px-3 py-1.5 text-xs font-medium rounded-md border border-border bg-card text-foreground hover:bg-accent"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div
        ref={editorRef}
        contentEditable
        role="textbox"
        aria-multiline="true"
        aria-label="Notification message editor"
        onInput={emitChange}
        className="w-full p-3 text-sm text-foreground bg-card border border-input rounded-lg min-h-[160px] max-h-72 resize-y overflow-auto focus:outline-none focus:ring-2 focus:ring-ring/30 focus:border-primary"
      />
    </div>
  );
};

export default RichTextEditor;
