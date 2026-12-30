import React from 'react';
import katex from 'katex';
import 'katex/dist/katex.min.css';

/**
 * Renders plain text with inline $...$ LaTeX math segments cleanly via KaTeX,
 * and safely formats **...** bold/underlined spans in non-LaTeX segments only.
 * Single * and _ are intentionally left untouched so math expressions stay intact.
 */
function renderEmphasis(text, keyPrefix, underlineEmphasis) {
  const segments = text.split(/(\*\*[^*]+\*\*)/g);
  return segments.map((seg, idx) => {
    if (seg.startsWith('**') && seg.endsWith('**') && seg.length > 4) {
      const inner = seg.slice(2, -2);
      if (underlineEmphasis) {
        return (
          <u key={`${keyPrefix}-${idx}`} className="phoneme-underline">
            {inner}
          </u>
        );
      }
      return <strong key={`${keyPrefix}-${idx}`}>{inner}</strong>;
    }
    return <React.Fragment key={`${keyPrefix}-${idx}`}>{seg}</React.Fragment>;
  });
}

export default function MathText({ text, underlineEmphasis = false }) {
  if (!text) return null;
  const parts = String(text).split(/(\$[^$]+\$)/g);

  return (
    <>
      {parts.map((part, idx) => {
        if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
          const expr = part.slice(1, -1);
          try {
            const html = katex.renderToString(expr, { throwOnError: false });
            return <span key={idx} dangerouslySetInnerHTML={{ __html: html }} />;
          } catch {
            return <span key={idx}>{part}</span>;
          }
        }
        return (
          <React.Fragment key={idx}>
            {renderEmphasis(part, `t-${idx}`, underlineEmphasis)}
          </React.Fragment>
        );
      })}
    </>
  );
}
