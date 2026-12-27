import * as vscode from 'vscode';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, isAbsolute, join, resolve } from 'node:path';

type HertzCommand = 'version' | 'status' | 'doctor' | 'parse' | 'check' | 'object' | 'compile' | 'link' | 'run';

let output: vscode.OutputChannel | undefined;
const activeProcesses = new Set<ChildProcessWithoutNullStreams>();

function getOutput(): vscode.OutputChannel {
  output ??= vscode.window.createOutputChannel('Hertz');
  return output;
}

function workspaceRoot(): string | undefined {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

function configuredExecutable(): string {
  return vscode.workspace.getConfiguration('hertz').get<string>('executable', '').trim();
}

function candidateExecutables(root?: string): string[] {
  const configured = configuredExecutable();
  const binary = process.platform === 'win32' ? 'hertz.exe' : 'hertz';
  const candidates = [
    configured,
    root ? join(root, 'target', 'release', binary) : '',
    root ? join(root, 'target', 'debug', binary) : '',
    root ? join(root, 'bin', binary) : '',
  ].filter(Boolean);
  const pathEntries = (process.env.PATH ?? '').split(delimiter).filter(Boolean);
  candidates.push(...pathEntries.map(entry => join(entry, binary)));
  return [...new Set(candidates.map(value => isAbsolute(value) ? value : resolve(value)))];
}

function findExecutable(): string | undefined {
  return candidateExecutables(workspaceRoot()).find(path => existsSync(path));
}

function runCli(command: HertzCommand, args: string[] = [], cwd = workspaceRoot()): Promise<number> {
  const executable = findExecutable();
  if (!executable) {
    void vscode.window.showErrorMessage(
      'Hertz compiler was not found. Set hertz.executable or add hertz to PATH.',
      'Open Settings'
    ).then(choice => {
      if (choice) void vscode.commands.executeCommand('workbench.action.openSettings', 'hertz.executable');
    });
    return Promise.resolve(127);
  }

  const channel = getOutput();
  channel.appendLine(`> hertz ${command} ${args.map(arg => JSON.stringify(arg)).join(' ')}`);
  channel.appendLine(`Compiler: ${executable}`);
  channel.show(true);

  return new Promise(resolveExit => {
    const child = spawn(executable, [command, ...args], {
      cwd: cwd ?? process.cwd(),
      windowsHide: true,
      shell: false,
      stdio: 'pipe',
    });
    activeProcesses.add(child);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => channel.append(String(chunk)));
    child.stderr.on('data', chunk => channel.append(String(chunk)));
    child.once('error', error => {
      channel.appendLine(`Unable to start Hertz: ${error.message}`);
      activeProcesses.delete(child);
      resolveExit(127);
    });
    child.once('close', code => {
      activeProcesses.delete(child);
      channel.appendLine(`Hertz ${command} finished with exit code ${String(code)}.`);
      resolveExit(code ?? 1);
    });
    void vscode.commands.executeCommand('setContext', 'hertz.commandRunning', true);
    child.once('close', () => void vscode.commands.executeCommand('setContext', 'hertz.commandRunning', false));
  });
}

function activeHzFile(): vscode.TextDocument | undefined {
  const document = vscode.window.activeTextEditor?.document;
  if (!document || document.languageId !== 'hertz') {
    void vscode.window.showWarningMessage('Open a .hz file before running this Hertz command.');
    return undefined;
  }
  return document;
}

async function runFile(command: 'run' | 'check' | 'parse' | 'compile' | 'object'): Promise<void> {
  const document = activeHzFile();
  if (!document) return;
  await document.save();
  const code = await runCli(command, [document.uri.fsPath], workspaceRoot() ?? document.uri.fsPath);
  if (code !== 0) {
    void vscode.window.showErrorMessage(`Hertz ${command} failed (exit code ${code}). See the Hertz output channel.`);
  } else if (command === 'run') {
    void vscode.window.showInformationMessage('Hertz program finished successfully.');
  }
}

async function showStatus(): Promise<void> {
  const executable = findExecutable();
  if (!executable) {
    void vscode.window.showWarningMessage('Hertz compiler not found. Configure hertz.executable or add hertz to PATH.');
    return;
  }
  await runCli('status', []);
  await runCli('version', []);
}

async function doctor(): Promise<void> {
  const code = await runCli('doctor');
  if (code === 0) void vscode.window.showInformationMessage('Hertz toolchain doctor completed successfully.');
  else void vscode.window.showErrorMessage('Hertz toolchain doctor reported an issue. See Hertz output.');
}

export function activate(context: vscode.ExtensionContext): void {
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusBar.text = '$(code) Hertz';
  statusBar.tooltip = 'Hertz compiler status and commands';
  statusBar.command = 'hertz.showStatus';
  statusBar.show();
  context.subscriptions.push(statusBar);

  const updateStatus = (): void => {
    statusBar.text = findExecutable() ? '$(check) Hertz' : '$(warning) Hertz: compiler missing';
  };
  updateStatus();
  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(event => {
    if (event.affectsConfiguration('hertz.executable')) updateStatus();
  }));

  context.subscriptions.push(
    vscode.commands.registerCommand('hertz.showStatus', showStatus),
    vscode.commands.registerCommand('hertz.doctor', doctor),
    vscode.commands.registerCommand('hertz.parseFile', () => runFile('parse')),
    vscode.commands.registerCommand('hertz.checkFile', () => runFile('check')),
    vscode.commands.registerCommand('hertz.buildFile', () => runFile('compile')),
    vscode.commands.registerCommand('hertz.objectFile', () => runFile('object')),
    vscode.commands.registerCommand('hertz.runFile', () => runFile('run')),
  );

  context.subscriptions.push({
    dispose: () => {
      for (const child of activeProcesses) child.kill();
      activeProcesses.clear();
      output?.dispose();
      output = undefined;
    },
  });
}

export function deactivate(): void {
  for (const child of activeProcesses) child.kill();
  activeProcesses.clear();
  output?.dispose();
  output = undefined;
}
