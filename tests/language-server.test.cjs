const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { join } = require('node:path');

const root = join(__dirname, '..');
const serverPath = join(root, 'out', 'server.js');

function createClient() {
  const child = spawn(process.execPath, [serverPath, '--stdio'], {cwd: root, stdio: ['pipe', 'pipe', 'pipe']});
  let buffer = '';
  const messages = [];
  const waiters = [];
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    buffer += chunk;
    while (true) {
      const boundary = buffer.indexOf('\r\n\r\n');
      if (boundary < 0) break;
      const header = buffer.slice(0, boundary);
      const length = Number(/Content-Length:\s*(\d+)/i.exec(header)?.[1]);
      if (!Number.isFinite(length)) throw new Error('LSP response has no Content-Length header');
      const bodyStart = boundary + 4;
      if (Buffer.byteLength(buffer.slice(bodyStart), 'utf8') < length) break;
      const body = buffer.slice(bodyStart, bodyStart + length);
      buffer = buffer.slice(bodyStart + length);
      const message = JSON.parse(body);
      messages.push(message);
      for (let index = waiters.length - 1; index >= 0; index--) {
        if (waiters[index].predicate(message)) {
          const waiter = waiters.splice(index, 1)[0];
          clearTimeout(waiter.timer);
          waiter.resolve(message);
        }
      }
    }
  });
  child.stderr.setEncoding('utf8');
  let stderr = '';
  child.stderr.on('data', chunk => stderr += chunk);
  function send(message) {
    const body = JSON.stringify(message);
    child.stdin.write('Content-Length: ' + Buffer.byteLength(body, 'utf8') + '\r\n\r\n' + body);
  }
  function waitFor(predicate, timeout = 5000) {
    const existing = messages.find(predicate);
    if (existing) return Promise.resolve(existing);
    return new Promise((resolve, reject) => {
      const waiter = {predicate, resolve, reject, timer: setTimeout(() => {
        const index = waiters.indexOf(waiter);
        if (index >= 0) waiters.splice(index, 1);
        reject(new Error('Timed out waiting for language server response. stderr=' + stderr));
      }, timeout)};
      waiters.push(waiter);
    });
  }
  return {child, send, waitFor};
}

(async () => {
  const lsp = createClient();
  try {
    lsp.send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        processId: process.pid,
        rootUri: 'file://' + root,
        capabilities: {},
        initializationOptions: {executable: process.env.HERTZ_COMPILER || 'hertz', checkOnChange: Boolean(process.env.HERTZ_COMPILER), workspaceRoot: root}
      }
    });
    const initialized = await lsp.waitFor(message => message.id === 1);
    assert.ok(initialized.result?.capabilities?.completionProvider);
    assert.ok(initialized.result?.capabilities?.hoverProvider);
    assert.ok(initialized.result?.capabilities?.definitionProvider);
    assert.ok(initialized.result?.capabilities?.referencesProvider);
    assert.ok(initialized.result?.capabilities?.renameProvider);
    assert.ok(initialized.result?.capabilities?.codeActionProvider);
    assert.ok(initialized.result?.capabilities?.documentSymbolProvider);
    lsp.send({jsonrpc: '2.0', method: 'initialized', params: {}});
    const uri = 'file:///tmp/hertz-lsp-contract-test.hz';
    lsp.send({
      jsonrpc: '2.0',
      method: 'textDocument/didOpen',
      params: {textDocument: {uri, languageId: 'hertz', version: 1, text: 'def identity(value: int) -> int:\n    return value\ndef main() -> int:\n    answer: int = identity(42)\n    return answer\n# answer comment\nlabel = "answer"\n'}}
    });
    lsp.send({jsonrpc: '2.0', id: 2, method: 'textDocument/documentSymbol', params: {textDocument: {uri}}});
    const symbols = await lsp.waitFor(message => message.id === 2);
    assert.ok(symbols.result.some(symbol => symbol.name === 'identity'));
    assert.ok(symbols.result.some(symbol => symbol.name === 'main'));
    assert.ok(symbols.result.some(symbol => symbol.name === 'answer'));
    lsp.send({jsonrpc: '2.0', id: 3, method: 'textDocument/completion', params: {textDocument: {uri}, position: {line: 2, character: 11}}});
    const completions = await lsp.waitFor(message => message.id === 3);
    assert.ok(completions.result.some(item => item.label === 'main'));
    assert.ok(completions.result.some(item => item.label === 'int'));
    lsp.send({jsonrpc: '2.0', id: 6, method: 'textDocument/hover', params: {textDocument: {uri}, position: {line: 3, character: 20}}});
    const hover = await lsp.waitFor(message => message.id === 6);
    assert.ok(JSON.stringify(hover.result).includes('identity'));
    lsp.send({jsonrpc: '2.0', id: 7, method: 'textDocument/signatureHelp', params: {textDocument: {uri}, position: {line: 3, character: 27}}});
    const signature = await lsp.waitFor(message => message.id === 7);
    assert.ok(signature.result.signatures[0].label.includes('identity'));
    lsp.send({jsonrpc: '2.0', id: 8, method: 'textDocument/definition', params: {textDocument: {uri}, position: {line: 3, character: 20}}});
    const definition = await lsp.waitFor(message => message.id === 8);
    assert.equal(definition.result[0].range.start.line, 0);
    lsp.send({jsonrpc: '2.0', id: 9, method: 'textDocument/references', params: {textDocument: {uri}, position: {line: 4, character: 13}, context: {includeDeclaration: true}}});
    const references = await lsp.waitFor(message => message.id === 9);
    assert.equal(references.result.length, 2, 'references should ignore matching words in comments and strings');
    lsp.send({jsonrpc: '2.0', id: 10, method: 'textDocument/rename', params: {textDocument: {uri}, position: {line: 4, character: 13}, newName: 'result'}});
    const renamed = await lsp.waitFor(message => message.id === 10);
    assert.equal(renamed.result.changes[uri].length, 2, 'rename should update code identifiers only');
    if (process.env.HERTZ_COMPILER) {
      const invalidUri = 'file:///tmp/hertz-lsp-invalid-main.hz';
      lsp.send({
        jsonrpc: '2.0',
        method: 'textDocument/didOpen',
        params: {textDocument: {uri: invalidUri, languageId: 'hertz', version: 1, text: 'def main():\n    return 0\n'}}
      });
      const diagnostics = await lsp.waitFor(message => message.method === 'textDocument/publishDiagnostics' && message.params.uri === invalidUri);
      assert.equal(diagnostics.params.diagnostics[0].code, 'hertz/type-check');
      lsp.send({
        jsonrpc: '2.0',
        id: 5,
        method: 'textDocument/codeAction',
        params: {
          textDocument: {uri: invalidUri},
          range: {start: {line: 0, character: 0}, end: {line: 0, character: 10}},
          context: {diagnostics: diagnostics.params.diagnostics}
        }
      });
      const actions = await lsp.waitFor(message => message.id === 5);
      assert.ok(actions.result[0].edit.changes[invalidUri][0].newText.includes('-> int'));
    }
    lsp.send({jsonrpc: '2.0', id: 4, method: 'shutdown', params: null});
    await lsp.waitFor(message => message.id === 4);
    lsp.send({jsonrpc: '2.0', method: 'exit', params: null});
    lsp.child.stdin.end();
    await new Promise(resolve => lsp.child.once('exit', resolve));
    console.log('Hertz Language Server LSP initialize, capabilities, document symbols and completion tests passed.');
  } finally {
    if (!lsp.child.killed && lsp.child.exitCode === null) lsp.child.kill();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
