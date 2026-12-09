"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import DOMPurify from "dompurify";
import { Bold, Italic, Link2, Underline } from "lucide-react";

const SANITIZE_CONFIG = {
  ALLOWED_TAGS: ["b", "strong", "i", "em", "u", "a", "p", "br", "ul", "ol", "li", "span"],
  ALLOWED_ATTR: ["href", "target", "rel"],
};

type FormatKind = "bold" | "italic" | "underline";

const FORMAT_TAG: Record<FormatKind, { tag: "strong" | "em" | "u"; selector: string }> = {
  bold: { tag: "strong", selector: "strong, b" },
  italic: { tag: "em", selector: "em, i" },
  underline: { tag: "u", selector: "u" },
};

function sanitizeHtml(raw: string): string {
  if (typeof window === "undefined") return raw;
  return DOMPurify.sanitize(raw, SANITIZE_CONFIG);
}

function findAncestor(node: Node | null, selector: string, root: HTMLElement): HTMLElement | null {
  let curr: Node | null = node;
  while (curr && curr !== root) {
    if (curr.nodeType === Node.ELEMENT_NODE && (curr as HTMLElement).matches(selector)) {
      return curr as HTMLElement;
    }
    curr = curr.parentNode;
  }
  return null;
}

function unwrapElement(el: HTMLElement) {
  const parent = el.parentNode;
  if (!parent) return;
  while (el.firstChild) {
    parent.insertBefore(el.firstChild, el);
  }
  parent.removeChild(el);
}

const RichTextEditor = ({
  message,
  setMessage,
}: {
  message: string;
  setMessage: (v: string) => void;
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const linkInputRef = useRef<HTMLInputElement>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const lastEmittedRef = useRef<string>("");

  const [showLinkInput, setShowLinkInput] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [activeFormats, setActiveFormats] = useState<Record<FormatKind, boolean>>({
    bold: false,
    italic: false,
    underline: false,
  });

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (message !== lastEmittedRef.current) {
      const clean = sanitizeHtml(message);
      el.innerHTML = clean;
      lastEmittedRef.current = clean;
    }
  }, [message]);

  const updateToolbarState = useCallback(() => {
    const root = editorRef.current;
    const sel = typeof window !== "undefined" ? window.getSelection() : null;
    if (!root || !sel || sel.rangeCount === 0) {
      setActiveFormats({ bold: false, italic: false, underline: false });
      return;
    }
    const anchor = sel.anchorNode;
    if (!anchor || !root.contains(anchor)) return;
    setActiveFormats({
      bold: Boolean(findAncestor(anchor, FORMAT_TAG.bold.selector, root)),
      italic: Boolean(findAncestor(anchor, FORMAT_TAG.italic.selector, root)),
      underline: Boolean(findAncestor(anchor, FORMAT_TAG.underline.selector, root)),
    });
  }, []);

  const emitChange = useCallback(() => {
    const root = editorRef.current;
    if (!root) return;
    const clean = sanitizeHtml(root.innerHTML);
    lastEmittedRef.current = clean;
    setMessage(clean);
    updateToolbarState();
  }, [setMessage, updateToolbarState]);

  const getActiveRange = useCallback((): Range | null => {
    const root = editorRef.current;
    if (!root) return null;
    const sel = window.getSelection();
    if (!sel) return null;

    if (sel.rangeCount > 0) {
      const current = sel.getRangeAt(0);
      if (root.contains(current.commonAncestorContainer)) {
        return current;
      }
    }
    const fallback = document.createRange();
    fallback.selectNodeContents(root);
    fallback.collapse(false);
    sel.removeAllRanges();
    sel.addRange(fallback);
    return fallback;
  }, []);

  const toggleInlineFormat = (kind: FormatKind) => {
    const root = editorRef.current;
    if (!root) return;
    root.focus();
    const range = getActiveRange();
    const sel = window.getSelection();
    if (!range || !sel) return;

    const { tag, selector } = FORMAT_TAG[kind];
    const existing = findAncestor(range.commonAncestorContainer, selector, root);

    if (existing) {
      const nextRange = document.createRange();
      nextRange.selectNodeContents(existing);
      unwrapElement(existing);
      sel.removeAllRanges();
      sel.addRange(nextRange);
      emitChange();
      return;
    }

    const wrapper = document.createElement(tag);
    if (range.collapsed) {
      const marker = document.createTextNode("\u200B");
      wrapper.appendChild(marker);
      range.insertNode(wrapper);
      const caret = document.createRange();
      caret.setStart(marker, 1);
      caret.collapse(true);
      sel.removeAllRanges();
      sel.addRange(caret);
    } else {
      const contents = range.extractContents();
      wrapper.appendChild(contents);
      range.insertNode(wrapper);
      const nextRange = document.createRange();
      nextRange.selectNodeContents(wrapper);
      sel.removeAllRanges();
      sel.addRange(nextRange);
    }
    emitChange();
  };

  const openLinkPopover = () => {
    const root = editorRef.current;
    const sel = window.getSelection();
    if (root && sel && sel.rangeCount > 0) {
      const current = sel.getRangeAt(0);
      if (root.contains(current.commonAncestorContainer)) {
        savedRangeRef.current = current.cloneRange();
      }
    }
    setShowLinkInput((prev) => !prev);
  };

  useEffect(() => {
    if (showLinkInput) {
      linkInputRef.current?.focus();
    }
  }, [showLinkInput]);

  const applyLink = () => {
    const root = editorRef.current;
    const trimmed = linkUrl.trim();
    if (root && trimmed) {
      const safeUrl = /^https?:\/\//i.test(trimmed) || trimmed.startsWith("/") ? trimmed : `https://${trimmed}`;
      root.focus();
      const sel = window.getSelection();
      if (savedRangeRef.current && sel) {
        sel.removeAllRanges();
        sel.addRange(savedRangeRef.current);
      }
      const range = getActiveRange();
      if (range && sel) {
        const anchor = document.createElement("a");
        anchor.href = safeUrl;
        if (/^https?:\/\//i.test(safeUrl)) {
          anchor.target = "_blank";
          anchor.rel = "noopener noreferrer";
        }
        if (range.collapsed) {
          anchor.textContent = safeUrl;
          range.insertNode(anchor);
        } else {
          anchor.appendChild(range.extractContents());
          range.insertNode(anchor);
        }
        const after = document.createRange();
        after.setStartAfter(anchor);
        after.collapse(true);
        sel.removeAllRanges();
        sel.addRange(after);
        emitChange();
      }
    }
    savedRangeRef.current = null;
    setLinkUrl("");
    setShowLinkInput(false);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const root = editorRef.current;
    if (!root) return;
    const html = e.clipboardData.getData("text/html");
    const plain = e.clipboardData.getData("text/plain");
    const range = getActiveRange();
    const sel = window.getSelection();
    if (!range || !sel) return;

    range.deleteContents();
    const fragment = document.createDocumentFragment();
    if (html) {
      const tpl = document.createElement("template");
      tpl.innerHTML = sanitizeHtml(html);
      while (tpl.content.firstChild) {
        fragment.appendChild(tpl.content.firstChild);
      }
    } else {
      fragment.appendChild(document.createTextNode(plain));
    }
    const lastNode = fragment.lastChild;
    range.insertNode(fragment);
    if (lastNode) {
      const after = document.createRange();
      after.setStartAfter(lastNode);
      after.collapse(true);
      sel.removeAllRanges();
      sel.addRange(after);
    }
    emitChange();
  };

  return (
    <div className="w-full space-y-2">
      <div className="flex flex-wrap items-center gap-1.5 border border-border p-1.5 rounded-lg bg-muted/40">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => toggleInlineFormat("bold")}
          aria-label="Bold"
          aria-pressed={activeFormats.bold}
          className={`inline-flex items-center justify-center min-h-[36px] min-w-[36px] px-2.5 py-1 text-sm border rounded-md transition ${
            activeFormats.bold
              ? "border-primary bg-primary/15 text-primary"
              : "border-border bg-card hover:bg-accent"
          }`}
        >
          <Bold className="w-4 h-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => toggleInlineFormat("italic")}
          aria-label="Italic"
          aria-pressed={activeFormats.italic}
          className={`inline-flex items-center justify-center min-h-[36px] min-w-[36px] px-2.5 py-1 text-sm border rounded-md transition ${
            activeFormats.italic
              ? "border-primary bg-primary/15 text-primary"
              : "border-border bg-card hover:bg-accent"
          }`}
        >
          <Italic className="w-4 h-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => toggleInlineFormat("underline")}
          aria-label="Underline"
          aria-pressed={activeFormats.underline}
          className={`inline-flex items-center justify-center min-h-[36px] min-w-[36px] px-2.5 py-1 text-sm border rounded-md transition ${
            activeFormats.underline
              ? "border-primary bg-primary/15 text-primary"
              : "border-border bg-card hover:bg-accent"
          }`}
        >
          <Underline className="w-4 h-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={openLinkPopover}
          aria-label="Insert link"
          aria-expanded={showLinkInput}
          className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1 text-xs font-medium border border-border bg-card rounded-md hover:bg-accent text-primary"
        >
          <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Link</span>
        </button>
      </div>

      {showLinkInput && (
        <div
          className="flex flex-col sm:flex-row gap-2 p-2.5 rounded-lg border border-border bg-muted/30"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              savedRangeRef.current = null;
              setShowLinkInput(false);
              setLinkUrl("");
            }
          }}
        >
          <input
            ref={linkInputRef}
            type="url"
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                applyLink();
              }
            }}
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
                savedRangeRef.current = null;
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
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label="Notification message editor"
        onInput={emitChange}
        onPaste={handlePaste}
        onKeyUp={updateToolbarState}
        onMouseUp={updateToolbarState}
        className="w-full p-3 text-sm text-foreground bg-card border border-input rounded-lg min-h-[160px] max-h-72 resize-y overflow-auto focus:outline-none focus:ring-2 focus:ring-ring/30 focus:border-primary [&_a]:text-primary [&_a]:underline"
      />
    </div>
  );
};

export default RichTextEditor;
