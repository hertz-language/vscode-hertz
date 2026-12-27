import * as vscode from 'vscode';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, isAbsolute, join, resolve, basename } from 'node:path';
import { LanguageClient, TransportKind, type LanguageClientOptions, type ServerOptions } from 'vscode-languageclient/node';

type HertzCommand = 'version' | 'status' | 'doctor' | 'parse' | 'check' | 'object' | 'compile' | 'link' | 'run';

let output: vscode.OutputChannel | undefined;
let client: LanguageClient | undefined;
const activeProcesses = new Set<ChildProcessWithoutNullStreams>();
const activeTerminals = new Set<vscode.Terminal>();

function getOutput(): vscode.OutputChannel {
  output ??= vscode.window.createOutputChannel('Hertz');
  return output;
}

function workspaceRoot(): string | undefined {
  const activeUri = vscode.window.activeTextEditor?.document.uri;
  const activeFolder = activeUri ? vscode.workspace.getWorkspaceFolder(activeUri) : undefined;
  return activeFolder?.uri.fsPath ?? vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

function configuredExecutable(): string {
  return vscode.workspace.getConfiguration('hertz').get<string>('executable', '').trim();
}

function candidateExecutables(root?: string): string[] {
  const configured = configuredExecutable();
  const binary = process.platform === 'win32' ? 'hertz.exe' : 'hertz';
  const candidates = [
    configured ? (isAbsolute(configured) || configured.includes('/') || configured.includes('\\') ? resolve(configured) : configured) : '',
    root ? join(root, 'target', 'release', binary) : '',
    root ? join(root, 'target', 'debug', binary) : '',
    root ? join(root, 'bin', binary) : '',
    ...((process.env.PATH ?? '').split(delimiter).filter(Boolean).map(entry => join(entry, binary))),
  ].filter(Boolean);
  return [...new Set(candidates)];
}

function findExecutable(): string | undefined {
  return candidateExecutables(workspaceRoot()).find(path => existsSync(path));
}

function sourceFile(): vscode.TextDocument | undefined {
  const document = vscode.window.activeTextEditor?.document;
  if (!document || document.languageId !== 'hertz') {
    void vscode.window.showWarningMessage('Open a .hz file before running this Hertz command.');
    return undefined;
  }
  return document;
}

function runCli(command: HertzCommand, args: string[] = [], cwd = workspaceRoot(), token?: vscode.CancellationToken): Promise<number> {
  const executable = findExecutable();
  if (!executable) {
    void vscode.window.showErrorMessage('Hertz compiler was not found. Set hertz.executable or add hertz to PATH.', 'Open Settings')
      .then(choice => { if (choice) void vscode.commands.executeCommand('workbench.action.openSettings', 'hertz.executable'); });
    return Promise.resolve(127);
  }

  const channel = getOutput();
  channel.appendLine('> hertz ' + command + ' ' + args.map(arg => JSON.stringify(arg)).join(' '));
  channel.appendLine('Compiler: ' + executable);
  channel.show(true);

  return new Promise(resolveExit => {
    const child = spawn(executable, [command, ...args], {cwd: cwd ?? process.cwd(), windowsHide: true, shell: false, stdio: 'pipe'});
    activeProcesses.add(child);
    let settled = false;
    const finish = (code: number): void => {
      if (settled) return;
      settled = true;
      activeProcesses.delete(child);
      resolveExit(code);
    };
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => channel.append(String(chunk)));
    child.stderr.on('data', chunk => channel.append(String(chunk)));
    child.once('error', error => {
      channel.appendLine('Unable to start Hertz: ' + error.message);
      finish(127);
    });
    child.once('close', code => {
      channel.appendLine('Hertz ' + command + ' finished with exit code ' + String(code) + '.');
      finish(code ?? 1);
    });
    const cancel = token?.onCancellationRequested(() => {
      channel.appendLine('Cancelling Hertz ' + command + '...');
      child.kill();
      finish(130);
    });
    child.once('close', () => cancel?.dispose());
    void vscode.commands.executeCommand('setContext', 'hertz.commandRunning', true);
    child.once('close', () => void vscode.commands.executeCommand('setContext', 'hertz.commandRunning', false));
  });
}

async function withCliProgress(title: string, command: HertzCommand, args: string[], cwd?: string): Promise<number> {
  return vscode.window.withProgress({location: vscode.ProgressLocation.Notification, title, cancellable: true},
    async (_progress, token) => runCli(command, args, cwd, token));
}

async function runFile(command: 'run' | 'check' | 'parse' | 'compile' | 'object'): Promise<void> {
  const document = sourceFile();
  if (!document) return;
  await document.save();
  const code = await withCliProgress('Hertz: ' + command, command, [document.uri.fsPath], workspaceRoot() ?? document.uri.fsPath);
  if (code !== 0 && code !== 130) {
    void vscode.window.showErrorMessage('Hertz ' + command + ' failed (exit code ' + code + '). See the Hertz output channel.');
  } else if (code === 0 && command === 'run') {
    void vscode.window.showInformationMessage('Hertz program finished successfully.');
  }
}

function compiledExecutable(file: string): string {
  const outputPath = file.replace(/\.(?:hz|py)$/i, '');
  return outputPath + (process.platform === 'win32' ? '.hertz-bin.exe' : '.hertz-bin');
}

async function runCompiledFile(): Promise<void> {
  const document = sourceFile();
  if (!document) return;
  const executable = compiledExecutable(document.uri.fsPath);
  if (!existsSync(executable)) {
    void vscode.window.showWarningMessage('No compiled executable found. Build the current Hertz file first.');
    return;
  }
  const terminal = vscode.window.createTerminal({name: 'Hertz: ' + basename(executable), cwd: workspaceRoot()});
  activeTerminals.add(terminal);
  terminal.show();
  terminal.sendText(process.platform === 'win32' ? '& "' + executable.replace(/"/g, '""') + '"' : "'" + executable.replace(/'/g, "'\\''") + "'");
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
  const code = await withCliProgress('Hertz: checking native toolchain', 'doctor', []);
  if (code === 0) void vscode.window.showInformationMessage('Hertz toolchain doctor completed successfully.');
  else if (code !== 130) void vscode.window.showErrorMessage('Hertz toolchain doctor reported an issue. See Hertz output.');
}

async function refreshStatus(statusBar: vscode.StatusBarItem): Promise<void> {
  const executable = findExecutable();
  if (!executable) {
    statusBar.text = '$(warning) Hertz: compiler missing';
    statusBar.tooltip = 'Set hertz.executable or add hertz to PATH.';
    return;
  }
  const version = await new Promise<string>(resolveVersion => {
    const child = spawn(executable, ['version'], {windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'ignore']});
    let value = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => value += String(chunk));
    child.once('error', () => resolveVersion('version unavailable'));
    child.once('close', () => resolveVersion(value.trim() || 'version unavailable'));
  });
  const match = /hertz\s+(\d+)\.(\d+)\.(\d+)/i.exec(version);
  const supported = Boolean(match && (
    Number(match[1]) > 0 ||
    (Number(match[1]) === 0 && Number(match[2]) > 0) ||
    (Number(match[1]) === 0 && Number(match[2]) === 0 && Number(match[3]) >= 3)
  ));
  statusBar.text = supported ? '$(check) Hertz ' + match?.[1] + '.' + match?.[2] + '.' + match?.[3] : '$(warning) Hertz: update compiler';
  statusBar.tooltip = version + '\n' + executable + (supported ? '' : '\nRequires Hertz compiler v0.0.3 or later.');
}

class HertzTaskProvider implements vscode.TaskProvider {
  provideTasks(): vscode.Task[] {
    const document = sourceFileWithoutWarning();
    const compiler = findExecutable();
    if (!document || !compiler) return [];
    const file = document.uri.fsPath;
    const root = workspaceRoot() ?? document.uri.fsPath;
    const definition = {type: 'hertz', file};
    const build = new vscode.Task(
      {...definition, task: 'build'},
      vscode.TaskScope.Workspace,
      'Build ' + basename(file),
      'Hertz',
      new vscode.ProcessExecution(compiler, ['compile', file], {cwd: root}),
      '$hertz'
    );
    build.group = vscode.TaskGroup.Build;
    build.presentationOptions = {reveal: vscode.TaskRevealKind.Always, panel: vscode.TaskPanelKind.Shared, clear: true};
    const run = new vscode.Task(
      {...definition, task: 'run'},
      vscode.TaskScope.Workspace,
      'Run ' + basename(file),
      'Hertz',
      new vscode.ProcessExecution(compiler, ['run', file], {cwd: root})
    );
    run.presentationOptions = {reveal: vscode.TaskRevealKind.Always, panel: vscode.TaskPanelKind.Shared};
    return [build, run];
  }

  resolveTask(task: vscode.Task): vscode.Task | undefined {
    return task;
  }
}

function sourceFileWithoutWarning(): vscode.TextDocument | undefined {
  const document = vscode.window.activeTextEditor?.document;
  return document?.languageId === 'hertz' ? document : undefined;
}

async function startLanguageServer(context: vscode.ExtensionContext): Promise<void> {
  const config = vscode.workspace.getConfiguration('hertz');
  if (!config.get<boolean>('languageServer.enabled', true)) return;
  const serverModule = context.asAbsolutePath(join('out', 'server.js'));
  const serverOptions: ServerOptions = {
    run: {module: serverModule, transport: TransportKind.stdio},
    debug: {module: serverModule, transport: TransportKind.stdio, options: {execArgv: ['--nolazy', '--inspect=6009']}},
  };
  const clientOptions: LanguageClientOptions = {
    documentSelector: [{scheme: 'file', language: 'hertz'}],
    synchronize: {configurationSection: 'hertz'},
    initializationOptions: {
      executable: findExecutable() ?? (configuredExecutable() || 'hertz'),
      checkOnChange: config.get<boolean>('checkOnChange', true),
      workspaceRoot: workspaceRoot() ?? process.cwd(),
    },
  };
  client = new LanguageClient('hertzLanguageServer', 'Hertz Language Server', serverOptions, clientOptions);
  context.subscriptions.push(client);
  await client.start();
}

async function restartLanguageServer(context: vscode.ExtensionContext): Promise<void> {
  if (client) {
    const previous = client;
    client = undefined;
    const index = context.subscriptions.indexOf(previous);
    if (index >= 0) context.subscriptions.splice(index, 1);
    await previous.stop();
  }
  await startLanguageServer(context);
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusBar.command = 'hertz.showStatus';
  statusBar.show();
  context.subscriptions.push(statusBar);
  await refreshStatus(statusBar);

  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(event => {
    if (event.affectsConfiguration('hertz.executable')) void refreshStatus(statusBar);
    if (event.affectsConfiguration('hertz.executable') ||
        event.affectsConfiguration('hertz.languageServer.enabled') ||
        event.affectsConfiguration('hertz.checkOnChange')) {
      void restartLanguageServer(context);
    }
  }));

  context.subscriptions.push(
    vscode.commands.registerCommand('hertz.showStatus', showStatus),
    vscode.commands.registerCommand('hertz.doctor', doctor),
    vscode.commands.registerCommand('hertz.parseFile', () => runFile('parse')),
    vscode.commands.registerCommand('hertz.checkFile', () => runFile('check')),
    vscode.commands.registerCommand('hertz.buildFile', () => runFile('compile')),
    vscode.commands.registerCommand('hertz.objectFile', () => runFile('object')),
    vscode.commands.registerCommand('hertz.runFile', () => runFile('run')),
    vscode.commands.registerCommand('hertz.runCompiledFile', runCompiledFile),
    vscode.commands.registerCommand('hertz.showOutput', () => getOutput().show(true)),
    vscode.commands.registerCommand('hertz.cancelProcesses', () => {
      for (const child of activeProcesses) child.kill();
      activeProcesses.clear();
    }),
    vscode.tasks.registerTaskProvider('hertz', new HertzTaskProvider()),
    vscode.window.onDidCloseTerminal(terminal => activeTerminals.delete(terminal)),
  );

  await startLanguageServer(context);
}

export async function deactivate(): Promise<void> {
  for (const child of activeProcesses) child.kill();
  activeProcesses.clear();
  for (const terminal of activeTerminals) terminal.dispose();
  activeTerminals.clear();
  output?.dispose();
  output = undefined;
  if (client) {
    await client.stop();
    client = undefined;
  }
}
