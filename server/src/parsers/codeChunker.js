import { sha256 } from '../utils/crypto.js';

const DEFAULT_MAX_LINES_PER_CHUNK = 90;
const DEFAULT_OVERLAP_LINES = 10;

function estimateTokens(text) {
  return Math.ceil((text || '').length / 4);
}

function sliceLineRange(lines, startLine, endLine) {
  return lines.slice(startLine - 1, endLine).join('\n');
}

function splitLargeRange({
  lines,
  startLine,
  endLine,
  symbolName,
  symbolType,
  maxLines,
  overlapLines,
}) {
  const parts = [];
  let cursor = startLine;

  while (cursor <= endLine) {
    const chunkEnd = Math.min(endLine, cursor + maxLines - 1);
    const content = sliceLineRange(lines, cursor, chunkEnd);
    if (content.trim().length > 0) {
      parts.push({
        startLine: cursor,
        endLine: chunkEnd,
        symbolName,
        symbolType,
        content,
      });
    }
    if (chunkEnd >= endLine) {
      break;
    }
    cursor = Math.max(cursor + 1, chunkEnd - overlapLines + 1);
  }

  return parts;
}

/**
 * Splits source code into AST-aligned chunks preserving exact 1-based line numbers and symbol metadata.
 */
export function buildCodeChunks({
  filePath,
  branch,
  language,
  content,
  astResult = { symbols: [], imports: [] },
  maxLines = DEFAULT_MAX_LINES_PER_CHUNK,
  overlapLines = DEFAULT_OVERLAP_LINES,
}) {
  if (!content || typeof content !== 'string') {
    return [];
  }

  const lines = content.split(/\r?\n/);
  const totalLines = lines.length;
  if (totalLines === 0) {
    return [];
  }

  const topSymbols = (astResult.symbols || [])
    .filter((s) => s.type !== 'method')
    .sort((a, b) => a.startLine - b.startLine);

  const rawChunks = [];

  if (topSymbols.length === 0) {
    rawChunks.push(
      ...splitLargeRange({
        lines,
        startLine: 1,
        endLine: totalLines,
        symbolName: null,
        symbolType: 'module',
        maxLines,
        overlapLines,
      })
    );
  } else {
    let currentLine = 1;

    for (const sym of topSymbols) {
      const symStart = Math.max(1, sym.startLine);
      const symEnd = Math.min(totalLines, sym.endLine);

      // Capture module-level code / imports preceding this symbol
      if (symStart > currentLine) {
        const gapText = sliceLineRange(lines, currentLine, symStart - 1);
        if (gapText.trim().length > 0) {
          rawChunks.push(
            ...splitLargeRange({
              lines,
              startLine: currentLine,
              endLine: symStart - 1,
              symbolName: currentLine === 1 ? 'module_header' : null,
              symbolType: 'module',
              maxLines,
              overlapLines,
            })
          );
        }
      }

      rawChunks.push(
        ...splitLargeRange({
          lines,
          startLine: symStart,
          endLine: symEnd,
          symbolName: sym.name,
          symbolType: sym.type,
          maxLines,
          overlapLines,
        })
      );

      currentLine = Math.max(currentLine, symEnd + 1);
    }

    if (currentLine <= totalLines) {
      const tailText = sliceLineRange(lines, currentLine, totalLines);
      if (tailText.trim().length > 0) {
        rawChunks.push(
          ...splitLargeRange({
            lines,
            startLine: currentLine,
            endLine: totalLines,
            symbolName: null,
            symbolType: 'module',
            maxLines,
            overlapLines,
          })
        );
      }
    }
  }

  return rawChunks.map((chunk, index) => ({
    filePath,
    branch,
    language,
    chunkIndex: index,
    startLine: chunk.startLine,
    endLine: chunk.endLine,
    symbolName: chunk.symbolName,
    symbolType: chunk.symbolType,
    imports: astResult.imports || [],
    content: chunk.content,
    contentHash: sha256(`${filePath}:${chunk.startLine}:${chunk.endLine}:${chunk.content}`),
    tokenEstimate: estimateTokens(chunk.content),
  }));
}
