import * as vscode from 'vscode';

export function activate(context: vscode.ExtensionContext): void {
  const command = vscode.commands.registerCommand('hertz.showStatus', () => {
    vscode.window.showInformationMessage(
      'Hertz language support is experimental. Syntax highlighting is provided; compiler and language-server integration are not implemented.'
    );
  });
  context.subscriptions.push(command);
}

export function deactivate(): void {}
