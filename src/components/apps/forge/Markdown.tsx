import React from "react";

/** The Markdown agents write in a conversation: paragraphs, lists, headings, code, links. No HTML. */
const INLINE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>)]+)/g;

function inline(text: string): React.ReactNode[] {
  return text.split(INLINE).map((part, i) => {
    if (i % 2 === 0) return part;
    if (part.startsWith("`")) return <code key={i}>{part.slice(1, -1)}</code>;
    if (part.startsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
    const link = /^\[([^\]]+)\]\((.+)\)$/.exec(part);
    return (
      <a key={i} href={link ? link[2] : part} target="_blank" rel="noreferrer">
        {link ? link[1] : part}
      </a>
    );
  });
}

export const Markdown = React.memo(function Markdown({ text }: { text: string }) {
  const blocks: React.ReactNode[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; ) {
    const line = lines[i]!;
    const key = blocks.length;
    if (/^\s*```/.test(line)) {
      const code: string[] = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]!); i++) code.push(lines[i]!);
      i++;
      blocks.push(<pre key={key}>{code.join("\n")}</pre>);
    } else if (/^\s*([-*•]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d/.test(line);
      const items: string[] = [];
      for (; i < lines.length && (/^\s*([-*•]|\d+[.)])\s+/.test(lines[i]!) || /^\s{2,}\S/.test(lines[i]!)); i++) {
        const item = lines[i]!.replace(/^\s*([-*•]|\d+[.)])\s+/, "");
        if (item === lines[i]) items[items.length - 1] += ` ${item.trim()}`;
        else items.push(item);
      }
      const list = items.map((item, n) => <li key={n}>{inline(item)}</li>);
      blocks.push(ordered ? <ol key={key}>{list}</ol> : <ul key={key}>{list}</ul>);
    } else if (/^#{1,6}\s/.test(line)) {
      blocks.push(<h4 key={key}>{inline(line.replace(/^#+\s*/, ""))}</h4>);
      i++;
    } else if (!line.trim()) i++;
    else {
      const words: string[] = [];
      for (; i < lines.length && lines[i]!.trim() && !/^\s*(```|#{1,6}\s|([-*•]|\d+[.)])\s)/.test(lines[i]!); i++) words.push(lines[i]!);
      blocks.push(<p key={key}>{inline(words.join("\n"))}</p>);
    }
  }
  return <div className="fg-md">{blocks}</div>;
});
