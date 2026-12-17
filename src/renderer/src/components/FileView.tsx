import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { FilePreview, Workspace } from "@shared/types";
import type { Parser } from "@lezer/common";
import ReactMarkdown from "react-markdown";
import { FindBar } from "./FindBar";
import { REMARK_PLUGINS } from "./CodeBlock";
import { editKey, setEditing, useStore } from "../store";
import { COMPONENTS, MdViewSwitch } from "./MarkdownDiff";
import { ImageFile } from "./ImageDiff";
import { highlightLines, parserFor, type Tok } from "../syntax";
import { isImageFile, isSvgFile } from "@shared/images";
import {
  getMdView,
  isMarkdownFile,
  saveMdView,
  type MdView,
} from "../mdPreview";

const FileEditor = lazy(() =>
  import("./FileEditor").then((m) => ({ default: m.FileEditor })),
);

export function FileView({
  ws,
  file,
  line,
}: {
  ws: Workspace;
  file: string;
  line?: number;
}) {
  const [f, setF] = useState<FilePreview | null>(null);
  const editing = useStore((s) => !!s.editingFiles[editKey(ws.id, file)]);
  const target = useRef<HTMLTableRowElement>(null);
  const box = useRef<HTMLDivElement>(null);
  // Markdown files read as the rendered document; opened at a line (a finding, a link) they show the source there.
  const markdown = isMarkdownFile(file);
  // PNGs and SVGs show as the picture; an SVG's source is one click away (Code).
  const svg = isSvgFile(file);
  const [svgView, setSvgView] = useState<MdView>(line ? "code" : "preview");
  const image = isImageFile(file) && (!svg || svgView === "preview");
  const [view, setViewState] = useState<MdView>(() =>
    line ? "code" : getMdView(),
  );
  const setView = (v: MdView) => {
    saveMdView(v);
    setViewState(v);
  };
  const preview = markdown && view === "preview";
  useEffect(
    () => target.current?.scrollIntoView({ block: "center" }),
    [f, line],
  );
  useEffect(() => {
    setF(null);
    void window.api
      .readFile(ws.id, file)
      .then(setF, (e) =>
        setF({ path: file, content: null, reason: String(e) }),
      );
    // Reloaded when editing ends, so reading shows what was saved.
  }, [ws.id, file, editing]);

  const [parser, setParser] = useState<Parser | null>(null);
  useEffect(() => {
    let live = true;
    setParser(null);
    if (!image && !preview && !editing) {
      void parserFor(file).then((p) => live && setParser(p));
    }
    return () => {
      live = false;
    };
  }, [file, image, preview, editing]);
  const lines = useMemo(() => {
    if (!f?.content) return [];
    const arr = f.content.split("\n");
    if (arr[arr.length - 1] === "") arr.pop();
    return arr;
  }, [f?.content]);
  const toks = useMemo<Tok[][] | null>(() => {
    if (!parser || !f?.content || preview || image || editing) return null;
    return highlightLines(f.content, parser);
  }, [parser, f?.content, preview, image, editing]);

  if (image)
    return (
      <div className="selectable flex-1 overflow-auto font-mono text-[12px] leading-[20px] [container-type:inline-size]">
        <div className="sticky top-0 left-0 z-10 flex h-[34px] w-[100cqw] items-center gap-3 border-b border-line bg-panel px-4 text-muted">
          <span className="min-w-0 flex-1 truncate">{file}</span>
          {svg && <SvgSwitch image onChange={setSvgView} />}
        </div>
        <ImageFile ws={ws} file={file} />
      </div>
    );
  if (!f) return <div className="flex-1 p-6 text-faint">Loading…</div>;
  if (f.content === null)
    return <div className="flex-1 p-6 text-faint">{f.reason}</div>;
  if (editing)
    return (
      <Suspense fallback={<div className="flex-1 p-6 text-faint">Loading editor…</div>}>
        <FileEditor
          key={`${ws.id}:${file}`}
          ws={ws}
          file={file}
          initial={f.content}
          line={line}
        />
      </Suspense>
    );
  return (
    <div
      ref={box}
      className="selectable flex-1 overflow-auto font-mono text-[12px] leading-[20px] [container-type:inline-size]"
    >
      <div className="sticky top-0 left-0 z-10 flex h-[34px] w-[100cqw] items-center gap-3 border-b border-line bg-panel px-4 text-muted">
        <span className="min-w-0 flex-1 truncate">{file}</span>
        {markdown && <MdViewSwitch preview={preview} onChange={setView} />}
        {svg && <SvgSwitch image={false} onChange={setSvgView} />}
        <FindBar box={box} watch={f} />
        <button
          data-testid="file-edit"
          className="shrink-0 rounded border border-line px-2 py-0.5 font-sans text-[12px] text-fg hover:bg-hover"
          onClick={() => setEditing(ws.id, file, true)}
          title="Edit this file here. Edits save on their own."
        >
          Edit
        </button>
      </div>
      {preview ? (
        <div
          data-find
          className="prose-chat md-preview max-w-3xl px-8 py-4 font-sans text-[13px] leading-normal"
        >
          <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={COMPONENTS}>
            {f.content}
          </ReactMarkdown>
        </div>
      ) : (
        <table className="w-full border-collapse">
          <tbody>
            {lines.map((l, i) => {
              const lineToks = toks?.[i];
              let content: ReactNode = l;
              if (lineToks && lineToks.length > 0) {
                const parts: ReactNode[] = [];
                let at = 0;
                for (const t of lineToks) {
                  if (t.from > at) parts.push(l.slice(at, t.from));
                  parts.push(
                    <span key={t.from} className={t.cls}>
                      {l.slice(t.from, t.to)}
                    </span>,
                  );
                  at = t.to;
                }
                if (at < l.length) parts.push(l.slice(at));
                content = parts;
              }
              return (
                <tr
                  key={i}
                  ref={i + 1 === line ? target : undefined}
                  className={i + 1 === line ? "bg-accent/15" : undefined}
                >
                  <td className="w-12 pr-3 text-right align-top text-faint select-none">
                    {i + 1}
                  </td>
                  <td data-find className="pr-4 whitespace-pre">
                    {content}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

function SvgSwitch({
  image,
  onChange,
}: {
  image: boolean;
  onChange: (v: MdView) => void;
}) {
  return (
    <MdViewSwitch
      preview={image}
      onChange={onChange}
      titles={{
        preview: "The image. Click it to open it full size.",
        code: "The SVG source, line by line",
      }}
    />
  );
}
