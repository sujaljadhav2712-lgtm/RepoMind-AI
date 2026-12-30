import path from 'node:path';
import { createRequire } from 'node:module';
import Parser from 'web-tree-sitter';
import { logger } from '../config/logger.js';

const require = createRequire(import.meta.url);

const LANGUAGE_WASM_MAP = Object.freeze({
  javascript: 'tree-sitter-javascript.wasm',
  typescript: 'tree-sitter-typescript.wasm',
  tsx: 'tree-sitter-tsx.wasm',
  python: 'tree-sitter-python.wasm',
  go: 'tree-sitter-go.wasm',
  java: 'tree-sitter-java.wasm',
  rust: 'tree-sitter-rust.wasm',
});

let parserInitPromise = null;
const loadedLanguages = new Map();

async function ensureParserInitialized() {
  if (!parserInitPromise) {
    parserInitPromise = Parser.init();
  }
  await parserInitPromise;
}

function resolveWasmPath(wasmFileName) {
  const pkgPath = require.resolve('tree-sitter-wasms/package.json');
  return path.join(path.dirname(pkgPath), 'out', wasmFileName);
}

async function getLanguageInstance(language) {
  const wasmName = LANGUAGE_WASM_MAP[language];
  if (!wasmName) {
    return null;
  }

  if (loadedLanguages.has(language)) {
    return loadedLanguages.get(language);
  }

  await ensureParserInitialized();
  const wasmPath = resolveWasmPath(wasmName);
  const lang = await Parser.Language.load(wasmPath);
  loadedLanguages.set(language, lang);
  return lang;
}

function getIdentifierText(node) {
  if (!node) return null;
  const nameNode =
    node.childForFieldName?.('name') ||
    node.namedChildren?.find((c) =>
      ['identifier', 'type_identifier', 'property_identifier'].includes(c.type)
    );
  return nameNode ? nameNode.text : null;
}

function extractJsTsSymbolsAndImports(rootNode) {
  const symbols = [];
  const imports = new Set();
  const exports = new Set();

  function visitTopLevel(node, isExported = false) {
    if (!node) return;

    if (node.type === 'import_statement') {
      const sourceNode = node.childForFieldName?.('source') ||
        node.namedChildren?.find((c) => c.type === 'string');
      if (sourceNode) {
        imports.add(sourceNode.text.replace(/^['"]|['"]$/g, ''));
      }
      return;
    }

    if (node.type === 'export_statement') {
      const decl = node.childForFieldName?.('declaration') ||
        node.namedChildren?.find((c) => c.type !== 'export_clause');
      if (decl) {
        visitTopLevel(decl, true);
      } else {
        for (const child of node.namedChildren || []) {
          if (child.type === 'export_clause') {
            for (const spec of child.namedChildren || []) {
              const name = spec.childForFieldName?.('name')?.text || spec.text;
              if (name) exports.add(name);
            }
          }
        }
      }
      return;
    }

    if (
      node.type === 'function_declaration' ||
      node.type === 'generator_function_declaration'
    ) {
      const name = getIdentifierText(node) || 'anonymousFunction';
      if (isExported) exports.add(name);
      symbols.push({
        name,
        type: 'function',
        startLine: node.startPosition.row + 1,
        endLine: node.endPosition.row + 1,
      });
      return;
    }

    if (node.type === 'class_declaration') {
      const className = getIdentifierText(node) || 'AnonymousClass';
      if (isExported) exports.add(className);
      symbols.push({
        name: className,
        type: 'class',
        startLine: node.startPosition.row + 1,
        endLine: node.endPosition.row + 1,
      });

      const body = node.childForFieldName?.('body');
      for (const member of body?.namedChildren || []) {
        if (member.type === 'method_definition') {
          const methodName = getIdentifierText(member) || 'method';
          symbols.push({
            name: `${className}.${methodName}`,
            type: 'method',
            startLine: member.startPosition.row + 1,
            endLine: member.endPosition.row + 1,
          });
        }
      }
      return;
    }

    if (node.type === 'lexical_declaration' || node.type === 'variable_declaration') {
      for (const declarator of node.namedChildren || []) {
        if (declarator.type !== 'variable_declarator') continue;
        const varName = declarator.childForFieldName?.('name')?.text;
        const valueNode = declarator.childForFieldName?.('value');
        if (!varName || !valueNode) continue;

        if (isExported) exports.add(varName);

        // Detect CommonJS require('...')
        if (valueNode.type === 'call_expression') {
          const fnNode = valueNode.childForFieldName?.('function');
          if (fnNode?.text === 'require') {
            const arg = valueNode.childForFieldName?.('arguments')?.namedChildren?.[0];
            if (arg?.type === 'string') {
              imports.add(arg.text.replace(/^['"]|['"]$/g, ''));
            }
          }
        }

        if (
          valueNode.type === 'arrow_function' ||
          valueNode.type === 'function_expression' ||
          valueNode.type === 'function'
        ) {
          symbols.push({
            name: varName,
            type: 'function',
            startLine: node.startPosition.row + 1,
            endLine: node.endPosition.row + 1,
          });
        }
      }
    }

    if (node.type === 'interface_declaration' || node.type === 'type_alias_declaration') {
      const typeName = getIdentifierText(node);
      if (typeName) {
        if (isExported) exports.add(typeName);
        symbols.push({
          name: typeName,
          type: 'type',
          startLine: node.startPosition.row + 1,
          endLine: node.endPosition.row + 1,
        });
      }
    }
  }

  for (const child of rootNode.namedChildren || []) {
    visitTopLevel(child, false);
  }

  return {
    symbols,
    imports: Array.from(imports),
    exports: Array.from(exports),
  };
}

function extractPythonSymbolsAndImports(rootNode) {
  const symbols = [];
  const imports = new Set();

  for (const node of rootNode.namedChildren || []) {
    if (node.type === 'import_statement' || node.type === 'import_from_statement') {
      imports.add(node.text.trim());
    } else if (node.type === 'function_definition' || node.type === 'decorated_definition') {
      const target =
        node.type === 'decorated_definition'
          ? node.namedChildren?.find((c) =>
              ['function_definition', 'class_definition'].includes(c.type)
            )
          : node;
      if (target) {
        const name = getIdentifierText(target) || 'symbol';
        symbols.push({
          name,
          type: target.type === 'class_definition' ? 'class' : 'function',
          startLine: node.startPosition.row + 1,
          endLine: node.endPosition.row + 1,
        });
      }
    } else if (node.type === 'class_definition') {
      const name = getIdentifierText(node) || 'Class';
      symbols.push({
        name,
        type: 'class',
        startLine: node.startPosition.row + 1,
        endLine: node.endPosition.row + 1,
      });
    }
  }

  return { symbols, imports: Array.from(imports), exports: [] };
}

function extractGenericSymbols(rootNode) {
  const symbols = [];
  const imports = new Set();

  for (const node of rootNode.namedChildren || []) {
    if (node.type.includes('import')) {
      imports.add(node.text.trim());
    } else if (
      node.type.includes('function') ||
      node.type.includes('method') ||
      node.type.includes('class') ||
      node.type.includes('struct') ||
      node.type.includes('interface')
    ) {
      const name = getIdentifierText(node) || node.type;
      symbols.push({
        name,
        type: node.type.includes('class') || node.type.includes('struct') ? 'class' : 'function',
        startLine: node.startPosition.row + 1,
        endLine: node.endPosition.row + 1,
      });
    }
  }

  return { symbols, imports: Array.from(imports), exports: [] };
}

/**
 * Parses source code safely in-memory via Tree-sitter WASM (never executes code).
 */
export async function parseSourceCodeWithAst(content, language) {
  if (!content || typeof content !== 'string') {
    return { astUsed: false, symbols: [], imports: [], exports: [] };
  }

  try {
    const langInstance = await getLanguageInstance(language);
    if (!langInstance) {
      return { astUsed: false, symbols: [], imports: [], exports: [] };
    }

    const parser = new Parser();
    parser.setLanguage(langInstance);
    const tree = parser.parse(content);
    const rootNode = tree.rootNode;

    let extracted;
    if (language === 'javascript' || language === 'typescript' || language === 'tsx') {
      extracted = extractJsTsSymbolsAndImports(rootNode);
    } else if (language === 'python') {
      extracted = extractPythonSymbolsAndImports(rootNode);
    } else {
      extracted = extractGenericSymbols(rootNode);
    }

    tree.delete();
    parser.delete();

    return {
      astUsed: true,
      ...extracted,
    };
  } catch (error) {
    logger.warn('Tree-sitter AST parse fallback triggered', {
      language,
      error: error.message,
    });
    return { astUsed: false, symbols: [], imports: [], exports: [] };
  }
}
