import type { ReactNode } from "react";

// Minimal safe Markdown for assistant replies (2026-12-14): headings,
// lists, links (http/https only), inline code, code blocks, bold.
// Portal jump buttons: [label](#portal=<view>) renders as a button
// only when <view> is in the 12-view whitelist below (mirrors
// portal-browser-session VIEWS); any other hash target stays text,
// so model output can never fabricate an arbitrary URL.
// Built purely from React nodes — no dangerouslySetInnerHTML, no new
// dependency, raw HTML in model output renders as plain text.

const PORTAL_JUMP_VIEWS = new Set([
  "start", "setup", "dashboard", "usage", "marketplace", "orders",
  "wallet", "redeem", "referrals", "profile", "settings", "support",
]);

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\((?:https?:\/\/[^)\s]+|#portal=[a-z]+)\))/gu;
  let last = 0;
  let seq = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > last) nodes.push(text.slice(last, index));
    const token = match[0];
    const key = `${keyPrefix}-${seq}`;
    seq += 1;
    if (token.startsWith("**")) {
      nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("`")) {
      nodes.push(<code key={key}>{token.slice(1, -1)}</code>);
    } else {
      const jump = /^\[([^\]]+)\]\(#portal=([a-z]+)\)$/u.exec(token);
      const link = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/u.exec(token);
      if (jump && PORTAL_JUMP_VIEWS.has(jump[2])) {
        nodes.push(
          <a
            key={key}
            className="portal-assistant-jump"
            href={`#portal=${jump[2]}`}
          >
            {jump[1]}
          </a>,
        );
      } else if (link) {
        nodes.push(
          <a key={key} href={link[2]} target="_blank" rel="noreferrer noopener">
            {link[1]}
          </a>,
        );
      } else {
        nodes.push(token);
      }
    }
    last = index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

export function AssistantMarkdown({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  const lines = text.split("\n");
  let listItems: string[] = [];
  let listOrdered = false;
  let codeLines: string[] | null = null;
  let seq = 0;
  const nextKey = () => `md-${seq++}`;

  const flushList = () => {
    if (listItems.length === 0) return;
    const items = listItems.map((item, index) => (
      <li key={index}>{renderInline(item, `${nextKey()}-li`)}</li>
    ));
    blocks.push(listOrdered
      ? <ol key={nextKey()}>{items}</ol>
      : <ul key={nextKey()}>{items}</ul>);
    listItems = [];
  };

  for (const line of lines) {
    if (line.trim().startsWith("```")) {
      if (codeLines === null) {
        flushList();
        codeLines = [];
      } else {
        blocks.push(
          <pre key={nextKey()}><code>{codeLines.join("\n")}</code></pre>,
        );
        codeLines = null;
      }
      continue;
    }
    if (codeLines !== null) {
      codeLines.push(line);
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/u.exec(line);
    const unordered = /^\s*[-*]\s+(.*)$/u.exec(line);
    const ordered = /^\s*\d+[.)]\s+(.*)$/u.exec(line);
    if (heading) {
      flushList();
      blocks.push(
        <p key={nextKey()} className="portal-assistant-md__heading">
          {renderInline(heading[2], nextKey())}
        </p>,
      );
    } else if (unordered || ordered) {
      const isOrdered = Boolean(ordered);
      if (listItems.length > 0 && listOrdered !== isOrdered) flushList();
      listOrdered = isOrdered;
      listItems.push((unordered ?? ordered)![1]);
    } else if (line.trim() === "") {
      flushList();
    } else {
      flushList();
      blocks.push(
        <p key={nextKey()}>{renderInline(line, nextKey())}</p>,
      );
    }
  }
  flushList();
  if (codeLines !== null && codeLines.length > 0) {
    blocks.push(
      <pre key={nextKey()}><code>{codeLines.join("\n")}</code></pre>,
    );
  }
  return <div className="portal-assistant-md">{blocks}</div>;
}
