import * as vscode from 'vscode';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

function findWorkspaceRoot(): string | undefined {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

function executablePath(root: string): string {
  const binary = process.platform === 'win32' ? 'hertz.exe' : 'hertz';
  return vscode.workspace.getConfiguration('hertz').get<string>('executable')
    || vscode.Uri.joinPath(vscode.Uri.file(root), 'target', 'release', binary).fsPath;
}

function runHertz(context: vscode.ExtensionContext, command: 'run' | 'check'): void {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.languageId !== 'hertz') {
    void vscode.window.showWarningMessage('Open a .hz file before running Hertz.');
    return;
  }
  const root = findWorkspaceRoot();
  if (!root) {
    void vscode.window.showErrorMessage('Open the Hertz project folder in VS Code.');
    return;
  }
  const executable = executablePath(root);
  if (!existsSync(executable)) {
    void vscode.window.showErrorMessage(`Hertz CLI not found at ${executable}. Build it with: cargo build --release`);
    return;
  }
  const output = vscode.window.createOutputChannel('Hertz');
  context.subscriptions.push(output);
  output.clear();
  output.show(true);
  const child = spawn(executable, [command, editor.document.uri.fsPath], { cwd: root, windowsHide: true });
  child.stdout.on('data', (data: Buffer) => output.append(data.toString()));
  child.stderr.on('data', (data: Buffer) => output.append(data.toString()));
  child.on('error', (error: Error) => output.appendLine(`Unable to start Hertz: ${error.message}`));
  child.on('close', (code: number | null) => {
    output.appendLine(`\nHertz ${command} finished with exit code ${String(code)}.`);
    if (code === 0 && command === 'run') void vscode.window.showInformationMessage('Hertz program completed successfully.');
  });
}

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('hertz.showStatus', () => {
      void vscode.window.showInformationMessage('Hertz prototype: interpreter execution is available. Native compilation and LSP are not implemented.');
    }),
    vscode.commands.registerCommand('hertz.runFile', () => runHertz(context, 'run')),
    vscode.commands.registerCommand('hertz.checkFile', () => runHertz(context, 'check')),
  );
}

export function deactivate(): void {}
