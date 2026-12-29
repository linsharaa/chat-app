import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    });
  };

  return (
    <div className="nc-codeblock">
      <div className="nc-codeblock-head">
        <span>{lang || 'code'}</span>
        <button type="button" className="nc-codeblock-copy" onClick={handleCopy}>
          {copied ? <Check size={13} /> : <Copy size={13} />}
          <span>{copied ? '已复制' : '复制'}</span>
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  );
}

function renderInlineTokens(text: string, keyPrefix: string): React.ReactNode[] {
  const tokenRegex =
    /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|~~[^~\n]+~~|https?:\/\/[^\s<>"']+)/g;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${idx++}`;

    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code key={key} className="nc-inline-code">
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(<em key={key}>{token.slice(1, -1)}</em>);
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      nodes.push(<del key={key}>{token.slice(2, -2)}</del>);
    } else if (/^https?:\/\//i.test(token)) {
      nodes.push(
        <a
          key={key}
          href={token}
          target="_blank"
          rel="noopener noreferrer"
          className="nc-link"
          onClick={(e) => e.stopPropagation()}
        >
          {token}
        </a>
      );
    } else {
      nodes.push(token);
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

export function RichMessageText({
  text,
  highlightQuery,
}: {
  text: string;
  highlightQuery?: string;
}) {
  const parts = text.split(/(```[\w-]*\n[\s\S]*?```)/g);

  return (
    <>
      {parts.map((part, i) => {
        const fence = part.match(/^```([\w-]*)\n([\s\S]*?)```$/);
        if (fence) {
          return <CodeBlock key={`cb-${i}`} lang={fence[1]} code={fence[2].replace(/\n$/, '')} />;
        }

        if (highlightQuery && highlightQuery.trim().length > 0) {
          const q = highlightQuery.trim();
          const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const split = part.split(new RegExp(`(${escaped})`, 'gi'));
          return (
            <React.Fragment key={`hl-${i}`}>
              {split.map((seg, j) =>
                seg.toLowerCase() === q.toLowerCase() ? (
                  <mark key={`m-${i}-${j}`} className="nc-search-mark">
                    {seg}
                  </mark>
                ) : (
                  <React.Fragment key={`t-${i}-${j}`}>
                    {renderInlineTokens(seg, `p-${i}-${j}`)}
                  </React.Fragment>
                )
              )}
            </React.Fragment>
          );
        }

        return <React.Fragment key={`tx-${i}`}>{renderInlineTokens(part, `p-${i}`)}</React.Fragment>;
      })}
    </>
  );
}
