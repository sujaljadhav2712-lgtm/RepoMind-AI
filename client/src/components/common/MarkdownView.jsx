function renderInlineCode(text) {
  const parts = String(text || '').split(/(`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={idx}
          className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-indigo-300"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

/**
 * Safely renders Markdown without dangerouslySetInnerHTML to prevent XSS from repository content.
 */
export function MarkdownView({ content = '' }) {
  const blocks = [];
  const lines = String(content || '').split(/\r?\n/);

  let inCodeBlock = false;
  let codeLang = '';
  let codeLines = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    if (line.trim().startsWith('```')) {
      if (!inCodeBlock) {
        inCodeBlock = true;
        codeLang = line.trim().slice(3).trim();
        codeLines = [];
      } else {
        blocks.push({ type: 'code', lang: codeLang, text: codeLines.join('\n') });
        inCodeBlock = false;
        codeLang = '';
        codeLines = [];
      }
      continue;
    }

    if (inCodeBlock) {
      codeLines.push(line);
      continue;
    }

    if (line.startsWith('### ')) {
      blocks.push({ type: 'h3', text: line.slice(4) });
    } else if (line.startsWith('## ')) {
      blocks.push({ type: 'h2', text: line.slice(3) });
    } else if (line.startsWith('# ')) {
      blocks.push({ type: 'h1', text: line.slice(2) });
    } else if (/^\s*[-*]\s+/.test(line)) {
      const text = line.replace(/^\s*[-*]\s+/, '');
      const prev = blocks[blocks.length - 1];
      if (prev && prev.type === 'list') {
        prev.items.push(text);
      } else {
        blocks.push({ type: 'list', items: [text] });
      }
    } else if (line.trim() === '') {
      blocks.push({ type: 'spacer' });
    } else {
      blocks.push({ type: 'p', text: line });
    }
  }

  if (inCodeBlock && codeLines.length > 0) {
    blocks.push({ type: 'code', lang: codeLang, text: codeLines.join('\n') });
  }

  return (
    <div className="space-y-2 text-sm text-slate-200 leading-relaxed">
      {blocks.map((block, idx) => {
        if (block.type === 'h1') {
          return (
            <h2 key={idx} className="text-lg font-bold text-white pt-2">
              {renderInlineCode(block.text)}
            </h2>
          );
        }
        if (block.type === 'h2') {
          return (
            <h3 key={idx} className="text-base font-semibold text-slate-100 pt-2">
              {renderInlineCode(block.text)}
            </h3>
          );
        }
        if (block.type === 'h3') {
          return (
            <h4 key={idx} className="text-sm font-semibold text-indigo-300 pt-1">
              {renderInlineCode(block.text)}
            </h4>
          );
        }
        if (block.type === 'list') {
          return (
            <ul key={idx} className="list-disc pl-5 space-y-1 text-slate-300">
              {block.items.map((item, itemIdx) => (
                <li key={itemIdx}>{renderInlineCode(item)}</li>
              ))}
            </ul>
          );
        }
        if (block.type === 'code') {
          return (
            <pre
              key={idx}
              className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-slate-200"
            >
              {block.lang && (
                <div className="mb-1.5 text-[10px] uppercase tracking-wider text-slate-500">
                  {block.lang}
                </div>
              )}
              <code>{block.text}</code>
            </pre>
          );
        }
        if (block.type === 'spacer') {
          return <div key={idx} className="h-1" />;
        }
        return <p key={idx}>{renderInlineCode(block.text)}</p>;
      })}
    </div>
  );
}
