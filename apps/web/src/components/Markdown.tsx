/**
 * A tiny, safe renderer for the narrator's text: paragraphs, bold, italics, block quotes,
 * and simple lists. It builds React elements only. Model text is never set as raw HTML.
 */
import type { ReactNode } from "react";

function inline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\*\*([^*]+?)\*\*|\*([^*\n]+?)\*|(?<![A-Za-z0-9])_([^_\n]+?)_(?![A-Za-z0-9])/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const key = `${keyBase}-${i++}`;
    if (m[1] !== undefined) out.push(<strong key={key}>{inline(m[1], key)}</strong>);
    else out.push(<em key={key}>{m[2] ?? m[3]}</em>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function blocks(src: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  let i = 0;
  let n = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    const key = `${keyBase}-${n++}`;
    if (line.trim() === "") {
      i++;
      continue;
    }
    if (/^\s*>/.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i] ?? "")) {
        quoted.push((lines[i] ?? "").replace(/^\s*>\s?/, ""));
        i++;
      }
      out.push(<blockquote key={key}>{blocks(quoted.join("\n"), key)}</blockquote>);
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i] ?? "")) {
        items.push((lines[i] ?? "").replace(/^\s*[-*]\s+/, ""));
        i++;
      }
      out.push(<ul key={key}>{items.map((t, j) => <li key={j}>{inline(t, `${key}-${j}`)}</li>)}</ul>);
      continue;
    }
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (heading) {
      out.push(<h4 key={key}>{inline(heading[1] ?? "", key)}</h4>);
      i++;
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && (lines[i] ?? "").trim() !== "" && !/^\s*>/.test(lines[i] ?? "") && !/^#{1,6}\s+/.test(lines[i] ?? "")) {
      para.push((lines[i] ?? "").trim());
      i++;
    }
    out.push(<p key={key}>{inline(para.join(" "), key)}</p>);
  }
  return out;
}

export function Markdown({ text, className }: { text: string; className?: string }) {
  return <div className={`md ${className ?? ""}`}>{blocks(text, "b")}</div>;
}
