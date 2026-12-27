import {
  createConnection, ProposedFeatures, TextDocuments, TextDocumentSyncKind,
  Diagnostic, DiagnosticSeverity, CompletionItem, CompletionItemKind, Hover,
  MarkupKind, SymbolKind, DocumentSymbol, Position, Range, Location, FoldingRange,
  FoldingRangeKind, DocumentHighlight, DocumentHighlightKind, SelectionRange,
  SignatureHelp, ParameterInformation, SignatureInformation, InitializeParams,
  InitializeResult, WorkspaceEdit, CodeActionKind, TextEdit
} from 'vscode-languageserver/node';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const connection = createConnection(ProposedFeatures.all);
const documents = new TextDocuments(TextDocument);

interface ServerSettings {
  executable: string;
  checkOnChange: boolean;
  workspaceRoot: string;
}

let settings: ServerSettings = {executable: 'hertz', checkOnChange: true, workspaceRoot: process.cwd()};
const diagnosticTimers = new Map<string, ReturnType<typeof setTimeout>>();
const validationProcesses = new Map<string, ReturnType<typeof spawn>>();
const latestVersion = new Map<string, number>();

function wordAt(text: string, position: Position): string | undefined {
  const line = text.split(/\r?\n/)[position.line] ?? '';
  const index = Math.min(position.character, line.length);
  let quote = '';
  let escaped = false;
  for (let offset = 0; offset < index; offset++) {
    const character = line[offset];
    if (quote) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === quote) quote = '';
    } else if (character === '#' ) {
      return undefined;
    } else if (character === '"' || character === "'") {
      quote = character;
    }
  }
  if (quote) return undefined;
  for (const found of line.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) {
    const start = found.index ?? 0;
    if (index >= start && index <= start + found[0].length) return found[0];
  }
  return undefined;
}

interface SourceSymbol {
  name: string; line: number; start: number; end: number; detail: string; kind: SymbolKind;
}

function symbolIndex(text: string): SourceSymbol[] {
  const result: SourceSymbol[] = [];
  text.split(/\r?\n/).forEach((line, index) => {
    const fn = /^\s*def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\((.*)\)\s*(?:->\s*([^:]+))?:/.exec(line);
    if (fn) {
      result.push({name: fn[1], line: index, start: line.indexOf(fn[1]), end: line.indexOf(fn[1]) + fn[1].length,
        detail: 'def ' + fn[1] + '(' + fn[2] + ') -> ' + (fn[3] ?? 'unknown').trim(), kind: SymbolKind.Function});
      return;
    }
    const variable = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:\s*([A-Za-z_][A-Za-z0-9_]*)(?:\s*=.*)?$/.exec(line);
    if (variable) result.push({name: variable[1], line: index, start: line.indexOf(variable[1]),
      end: line.indexOf(variable[1]) + variable[1].length, detail: 'annotated variable: ' + variable[2], kind: SymbolKind.Variable});
  });
  return result;
}

function allOccurrences(text: string, word: string): Range[] {
  const ranges: Range[] = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((line, lineNumber) => {
    let quote = '';
    let escaped = false;
    for (let index = 0; index < line.length;) {
      const character = line[index];
      if (quote) {
        if (escaped) escaped = false;
        else if (character === '\\') escaped = true;
        else if (character === quote) quote = '';
        index++;
        continue;
      }
      if (character === '#') break;
      if (character === '"' || character === "'") {
        quote = character;
        index++;
        continue;
      }
      if (/[A-Za-z_]/.test(character)) {
        let end = index + 1;
        while (end < line.length && /[A-Za-z0-9_]/.test(line[end])) end++;
        if (line.slice(index, end) === word) ranges.push(Range.create(lineNumber, index, lineNumber, end));
        index = end;
        continue;
      }
      index++;
    }
  });
  return ranges;
}

async function compilerOutput(command: 'parse' | 'check', source: string, uri: string): Promise<{code: number; output: string}> {
  let directory: string | undefined;
  try {
    directory = await mkdtemp(join(tmpdir(), 'hertz-lsp-'));
    const base = basename(fileURLToPath(uri)).replace(/[^A-Za-z0-9_.-]/g, '_').replace(/\.(?:hz|py)$/i, '');
    const file = join(directory, base + '.hz');
    await writeFile(file, source, 'utf8');
    return await new Promise(resolve => {
      const child = spawn(settings.executable, [command, file], {cwd: settings.workspaceRoot, windowsHide: true, shell: false, stdio: 'pipe'});
      let output = '';
      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');
      child.stdout.on('data', chunk => output += String(chunk));
      child.stderr.on('data', chunk => output += String(chunk));
      validationProcesses.set(uri, child);
      child.once('error', error => {
        if (validationProcesses.get(uri) === child) validationProcesses.delete(uri);
        resolve({code: 127, output: error.message});
      });
      child.once('close', code => {
        if (validationProcesses.get(uri) === child) validationProcesses.delete(uri);
        resolve({code: code ?? 1, output: output.trim()});
      });
    });
  } finally {
    if (directory) await rm(directory, {recursive: true, force: true});
  }
}

function diagnosticFromOutput(output: string, stage: 'parse' | 'check'): Diagnostic {
  const match = /(?:line|at)\s+(\d+)(?:[:,]\s*(?:column\s*)?(\d+))?/i.exec(output);
  const line = match ? Math.max(0, Number(match[1]) - 1) : 0;
  const column = match?.[2] ? Math.max(0, Number(match[2]) - 1) : 0;
  return {range: Range.create(line, column, line, column + 1), severity: DiagnosticSeverity.Error,
    code: /ENOENT|not found|cannot find/i.test(output) ? 'hertz/compiler-missing' : stage === 'parse' ? 'hertz/parse' : 'hertz/type-check',
    source: /ENOENT|not found|cannot find/i.test(output) ? 'Hertz Toolchain' : 'Hertz compiler',
    message: /ENOENT|not found|cannot find/i.test(output)
      ? output + '\nConfigure hertz.executable or add the Hertz compiler to PATH.'
      : match ? output : output + '\n\nThe current Hertz compiler does not provide source spans; this diagnostic is attached to the start of the file.'};
}

async function validateDocument(document: TextDocument): Promise<void> {
  const version = document.version;
  latestVersion.set(document.uri, version);
  const parsed = await compilerOutput('parse', document.getText(), document.uri);
  if (latestVersion.get(document.uri) !== version) return;
  if (parsed.code !== 0) {
    connection.sendDiagnostics({uri: document.uri, version, diagnostics: [diagnosticFromOutput(parsed.output || 'Hertz parser failed.', 'parse')]});
    return;
  }
  const checked = await compilerOutput('check', document.getText(), document.uri);
  if (latestVersion.get(document.uri) !== version) return;
  connection.sendDiagnostics({uri: document.uri, version, diagnostics: checked.code === 0 ? [] : [diagnosticFromOutput(checked.output || 'Hertz semantic check failed.', 'check')]});
}

function scheduleValidation(document: TextDocument): void {
  if (!settings.checkOnChange) return;
  const previousTimer = diagnosticTimers.get(document.uri);
  if (previousTimer) clearTimeout(previousTimer);
  validationProcesses.get(document.uri)?.kill();
  diagnosticTimers.set(document.uri, setTimeout(() => {
    diagnosticTimers.delete(document.uri);
    void validateDocument(document);
  }, 350));
}

connection.onInitialize((params: InitializeParams): InitializeResult => {
  const options = (params.initializationOptions ?? {}) as Partial<ServerSettings>;
  settings = {...settings, ...options};
  if (params.rootUri?.startsWith('file:')) settings.workspaceRoot = fileURLToPath(params.rootUri);
  return {capabilities: {
    textDocumentSync: TextDocumentSyncKind.Incremental,
    completionProvider: {triggerCharacters: ['.', ':']}, hoverProvider: true,
    signatureHelpProvider: {triggerCharacters: ['(', ',']}, definitionProvider: true,
    referencesProvider: true, renameProvider: {prepareProvider: true}, documentSymbolProvider: true,
    foldingRangeProvider: true, documentHighlightProvider: true, selectionRangeProvider: true,
    codeActionProvider: {codeActionKinds: [CodeActionKind.QuickFix]},
  }, serverInfo: {name: 'Hertz Language Server', version: '0.1.0'}};
});

connection.onInitialized(() => connection.console.info('Hertz Language Server initialized. Compiler diagnostics use the installed Hertz CLI.'));
documents.onDidOpen(({document}) => scheduleValidation(document));
documents.onDidChangeContent(({document}) => scheduleValidation(document));
documents.onDidSave(({document}) => void validateDocument(document));
documents.onDidClose(({document}) => {
  latestVersion.delete(document.uri);
  const timer = diagnosticTimers.get(document.uri);
  if (timer) clearTimeout(timer);
  diagnosticTimers.delete(document.uri);
  validationProcesses.get(document.uri)?.kill();
  validationProcesses.delete(document.uri);
  connection.sendDiagnostics({uri: document.uri, diagnostics: []});
});

connection.onCompletion(({textDocument}) => {
  const document = documents.get(textDocument.uri);
  if (!document) return [];
  const symbols = symbolIndex(document.getText());
  const items: CompletionItem[] = [
    ...['def', 'return', 'if', 'else', 'while', 'pass', 'True', 'False', 'None'].map(label => ({label, kind: CompletionItemKind.Keyword, detail: 'Python-compatible Hertz syntax'})),
    ...['int', 'bool'].map(label => ({label, kind: CompletionItemKind.TypeParameter, detail: 'Native scalar type supported by Hertz v0.0.3'})),
    ...symbols.map(symbol => ({label: symbol.name, kind: symbol.kind === SymbolKind.Function ? CompletionItemKind.Function : CompletionItemKind.Variable, detail: symbol.detail})),
  ];
  return items.filter((item, index, all) => all.findIndex(candidate => candidate.label === item.label) === index);
});

connection.onHover(({textDocument, position}): Hover | null => {
  const document = documents.get(textDocument.uri);
  if (!document) return null;
  const word = wordAt(document.getText(), position);
  if (!word) return null;
  const symbol = symbolIndex(document.getText()).find(item => item.name === word);
  if (symbol) return {contents: {kind: MarkupKind.Markdown, value: '**' + symbol.name + '**\n\n' + symbol.detail + '\n\n*Source-level lookup; compiler-resolved type information is not yet available.*'}};
  if (word === 'int' || word === 'bool') return {contents: {kind: MarkupKind.Markdown, value: '**' + word + '** — Hertz v0.0.3 native scalar type.'}};
  if (word === 'float' || word === 'str' || word === 'bytes') return {contents: {kind: MarkupKind.Markdown, value: '**' + word + '** — type-system foundation only; native lowering is not available in Hertz v0.0.3.'}};
  return null;
});

connection.onSignatureHelp(({textDocument, position}): SignatureHelp | null => {
  const document = documents.get(textDocument.uri);
  if (!document) return null;
  const before = document.getText(Range.create(0, 0, position.line, position.character));
  const call = /([A-Za-z_][A-Za-z0-9_]*)\s*\(([^()]*)$/.exec(before);
  if (!call) return null;
  const fn = symbolIndex(document.getText()).find(symbol => symbol.name === call[1] && symbol.kind === SymbolKind.Function);
  if (!fn) return null;
  const line = document.getText().split(/\r?\n/)[fn.line];
  const match = /^\s*def\s+[A-Za-z_][A-Za-z0-9_]*\s*\((.*)\)\s*(?:->\s*([^:]+))?:/.exec(line);
  if (!match) return null;
  const parameters = match[1].split(',').map(value => value.trim()).filter(Boolean).map(value => ParameterInformation.create(value));
  const signature = SignatureInformation.create('def ' + fn.name + '(' + match[1] + ') -> ' + (match[2] ?? 'unknown').trim(), undefined, ...parameters);
  return {signatures: [signature], activeSignature: 0, activeParameter: Math.max(0, call[2].split(',').length - 1)};
});

connection.onDefinition(({textDocument, position}): Location[] => {
  const document = documents.get(textDocument.uri);
  if (!document) return [];
  const word = wordAt(document.getText(), position);
  if (!word) return [];
  return symbolIndex(document.getText()).filter(symbol => symbol.name === word).map(symbol => ({uri: document.uri, range: Range.create(symbol.line, symbol.start, symbol.line, symbol.end)}));
});

connection.onReferences((params): Location[] => {
  const document = documents.get(params.textDocument.uri);
  if (!document) return [];
  const word = wordAt(document.getText(), params.position);
  if (!word) return [];
  const locations: Location[] = [];
  for (const item of documents.all()) for (const range of allOccurrences(item.getText(), word)) locations.push({uri: item.uri, range});
  return locations;
});

connection.onPrepareRename(({textDocument, position}) => {
  const document = documents.get(textDocument.uri);
  if (!document) return null;
  const word = wordAt(document.getText(), position);
  if (!word) return null;
  const line = document.getText().split(/\r?\n/)[position.line] ?? '';
  const start = line.indexOf(word, Math.max(0, position.character - word.length));
  return start < 0 ? null : Range.create(position.line, start, position.line, start + word.length);
});

connection.onRenameRequest((params): WorkspaceEdit | null => {
  const document = documents.get(params.textDocument.uri);
  if (!document) return null;
  const word = wordAt(document.getText(), params.position);
  if (!word || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(params.newName)) return null;
  const changes: Record<string, Array<{range: Range; newText: string}>> = {};
  for (const item of documents.all()) changes[item.uri] = allOccurrences(item.getText(), word).map(range => ({range, newText: params.newName}));
  return {changes};
});

connection.onDocumentSymbol(({textDocument}) => {
  const document = documents.get(textDocument.uri);
  if (!document) return [];
  const text = document.getText();
  const lines = text.split(/\r?\n/);
  return symbolIndex(text).map(symbol => {
    let endLine = symbol.line + 1;
    while (endLine < lines.length && (!lines[endLine].trim() || /^\s/.test(lines[endLine]))) endLine++;
    const finalLine = Math.max(symbol.line, endLine - 1);
    return DocumentSymbol.create(symbol.name, symbol.detail, symbol.kind,
      Range.create(symbol.line, 0, finalLine, (lines[finalLine] ?? '').length),
      Range.create(symbol.line, symbol.start, symbol.line, symbol.end));
  });
});

connection.onFoldingRanges(({textDocument}) => {
  const document = documents.get(textDocument.uri);
  if (!document) return [];
  const lines = document.getText().split(/\r?\n/);
  const ranges: FoldingRange[] = [];
  for (let index = 0; index < lines.length - 1; index++) {
    if (!/:\s*(?:#.*)?$/.test(lines[index])) continue;
    const baseIndent = /^\s*/.exec(lines[index])?.[0].length ?? 0;
    let end = index + 1;
    while (end < lines.length) {
      if (lines[end].trim() && (/^\s*/.exec(lines[end])?.[0].length ?? 0) <= baseIndent) break;
      end++;
    }
    if (end - 1 > index) ranges.push({startLine: index, endLine: end - 1, kind: FoldingRangeKind.Region});
  }
  return ranges;
});

connection.onCodeAction(({textDocument, context}) => {
  const document = documents.get(textDocument.uri);
  if (!document || !context.diagnostics.some(item => String(item.code) === 'hertz/type-check')) return [];
  const lines = document.getText().split(/\r?\n/);
  const entrypointLine = lines.findIndex(line => /^(\s*def\s+main\s*\(\s*\)\s*):\s*(?:#.*)?$/.test(line));
  if (entrypointLine < 0) return [];
  const line = lines[entrypointLine];
  const entrypoint = /^(\s*def\s+main\s*\(\s*\)\s*):\s*(?:#.*)?$/.exec(line);
  if (!entrypoint) return [];
  const edit = TextEdit.replace(Range.create(entrypointLine, 0, entrypointLine, line.length), entrypoint[1] + ' -> int:');
  return [{title: 'Add required Hertz main() -> int annotation', kind: CodeActionKind.QuickFix, edit: {changes: {[document.uri]: [edit]}}}];
});

connection.onDocumentHighlight(({textDocument, position}): DocumentHighlight[] => {
  const document = documents.get(textDocument.uri);
  if (!document) return [];
  const word = wordAt(document.getText(), position);
  if (!word) return [];
  return allOccurrences(document.getText(), word).map(range => ({range, kind: DocumentHighlightKind.Text}));
});

connection.onSelectionRanges(({textDocument, positions}) => {
  const document = documents.get(textDocument.uri);
  if (!document) return [];
  const lines = document.getText().split(/\r?\n/);
  return positions.map(position => {
    const line = lines[position.line] ?? '';
    const token = wordAt(document.getText(), position);
    const start = token ? line.indexOf(token, Math.max(0, position.character - token.length)) : -1;
    const parent = SelectionRange.create(Range.create(position.line, 0, position.line, line.length));
    return SelectionRange.create(start >= 0 ? Range.create(position.line, start, position.line, start + (token?.length ?? 0)) : Range.create(position.line, position.character, position.line, position.character), parent);
  });
});

connection.onShutdown(() => {
  for (const timer of diagnosticTimers.values()) clearTimeout(timer);
  diagnosticTimers.clear();
  for (const child of validationProcesses.values()) child.kill();
  validationProcesses.clear();
  latestVersion.clear();
});

documents.listen(connection);
connection.listen();
