import * as vscode from 'vscode';
import type { ChatContext } from '@debug-duck/contract';

const MAX_FILE_BYTES = 8192;
const MAX_DIAGNOSTICS = 50;

export class ContextBuilder {
  build(): ChatContext | undefined {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return undefined;

    const doc = editor.document;
    if (doc.uri.scheme !== 'file' && doc.uri.scheme !== 'untitled') return undefined;

    const ctx: ChatContext = {};
    const fileText = doc.getText();
    const relPath = vscode.workspace.asRelativePath(doc.uri);

    if (fileText.length <= MAX_FILE_BYTES) {
      ctx.file = { path: relPath, languageId: doc.languageId, text: fileText };
    } else {
      ctx.file = {
        path: relPath,
        languageId: doc.languageId,
        text: fileText.slice(0, MAX_FILE_BYTES) + '\n// ... (truncated)',
      };
    }

    if (!editor.selection.isEmpty) {
      ctx.selection = {
        text: doc.getText(editor.selection),
        startLine: editor.selection.start.line + 1,
        endLine: editor.selection.end.line + 1,
      };
    }

    const includeDiag = vscode.workspace
      .getConfiguration('debugDuck')
      .get<boolean>('includeDiagnostics', true);
    if (includeDiag) {
      const diags = vscode.languages.getDiagnostics(doc.uri);
      if (diags.length > 0) {
        ctx.diagnostics = diags.slice(0, MAX_DIAGNOSTICS).map((d) => ({
          severity: severityToString(d.severity),
          message: d.message,
          line: d.range.start.line + 1,
        }));
      }
    }

    return ctx;
  }
}

function severityToString(s: vscode.DiagnosticSeverity): 'error' | 'warning' | 'info' | 'hint' {
  switch (s) {
    case vscode.DiagnosticSeverity.Error:
      return 'error';
    case vscode.DiagnosticSeverity.Warning:
      return 'warning';
    case vscode.DiagnosticSeverity.Information:
      return 'info';
    case vscode.DiagnosticSeverity.Hint:
      return 'hint';
  }
}
