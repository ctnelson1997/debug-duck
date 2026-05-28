import * as vscode from 'vscode';
import { Auth } from './api/auth';
import { DuckClient } from './api/DuckClient';
import { ChatViewProvider } from './chat/ChatViewProvider';

export function activate(context: vscode.ExtensionContext): void {
  const auth = new Auth(context);
  const client = new DuckClient(auth);
  const chatProvider = new ChatViewProvider(context, client, auth);

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      ChatViewProvider.viewType,
      chatProvider,
      { webviewOptions: { retainContextWhenHidden: true } },
    ),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('debugDuck.newConversation', () => {
      chatProvider.newConversation();
    }),
    vscode.commands.registerCommand('debugDuck.askAboutSelection', () => {
      vscode.window.showInformationMessage('Debug Duck: askAboutSelection — not wired yet.');
    }),
    vscode.commands.registerCommand('debugDuck.signIn', async () => {
      const ok = await auth.signIn();
      if (ok) await chatProvider.refreshAssignments();
    }),
    vscode.commands.registerCommand('debugDuck.signOut', async () => {
      await auth.signOut();
      await chatProvider.refreshAssignments();
    }),
  );
}

export function deactivate(): void {}
