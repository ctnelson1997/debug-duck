import * as vscode from 'vscode';
import type { AuthRedeemRequest, AuthRedeemResponse } from '@debug-duck/contract';

const TOKEN_SECRET = 'debugDuck.token';
const CLASS_ID_KEY = 'debugDuck.classId';
const DISPLAY_NAME_KEY = 'debugDuck.displayName';

export class Auth {
  constructor(private readonly context: vscode.ExtensionContext) {}

  getToken(): Thenable<string | undefined> {
    return this.context.secrets.get(TOKEN_SECRET);
  }

  getDisplayName(): string | undefined {
    return this.context.globalState.get<string>(DISPLAY_NAME_KEY);
  }

  async signIn(): Promise<boolean> {
    const apiUrl = vscode.workspace.getConfiguration('debugDuck').get<string>('apiUrl') ?? '';
    if (!apiUrl) {
      vscode.window.showErrorMessage('Debug Duck: apiUrl is not configured.');
      return false;
    }

    const classCode = await vscode.window.showInputBox({
      prompt: 'Enter the class code your instructor provided',
      placeHolder: 'e.g. CS101-FA26',
      ignoreFocusOut: true,
    });
    if (!classCode) return false;

    const studentName = await vscode.window.showInputBox({
      prompt: 'What name should the duck call you? (optional)',
      ignoreFocusOut: true,
    });

    const body: AuthRedeemRequest = {
      classCode,
      studentName: studentName && studentName.trim().length > 0 ? studentName.trim() : undefined,
    };

    try {
      const res = await fetch(`${apiUrl.replace(/\/+$/, '')}/v1/auth/redeem`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const text = await safeText(res);
        vscode.window.showErrorMessage(`Debug Duck sign-in failed (${res.status}): ${text || res.statusText}`);
        return false;
      }
      const data = (await res.json()) as AuthRedeemResponse;
      await this.context.secrets.store(TOKEN_SECRET, data.token);
      await this.context.globalState.update(CLASS_ID_KEY, data.classId);
      await this.context.globalState.update(DISPLAY_NAME_KEY, data.displayName);
      vscode.window.showInformationMessage(`Debug Duck: signed in to ${data.classId} as ${data.displayName}.`);
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      vscode.window.showErrorMessage(`Debug Duck sign-in error: ${message}`);
      return false;
    }
  }

  async signOut(): Promise<void> {
    await this.context.secrets.delete(TOKEN_SECRET);
    await this.context.globalState.update(CLASS_ID_KEY, undefined);
    await this.context.globalState.update(DISPLAY_NAME_KEY, undefined);
    vscode.window.showInformationMessage('Debug Duck: signed out.');
  }
}

async function safeText(res: Response): Promise<string> {
  try {
    return await res.text();
  } catch {
    return '';
  }
}
