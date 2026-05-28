import * as vscode from 'vscode';
import type { Auth } from '../api/auth';
import { DuckClient, NOT_SIGNED_IN } from '../api/DuckClient';
import { ContextBuilder } from '../context/ContextBuilder';
import type { ChatMessage, StudentAssignment } from '@debug-duck/contract';

const MAX_HISTORY = 40;

export class ChatViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = 'debugDuck.chat';

  private view?: vscode.WebviewView;
  private conversationId = newConversationId();
  private history: ChatMessage[] = [];
  private readonly contextBuilder = new ContextBuilder();
  private currentStream: AbortController | undefined;
  private selectedAssignmentId: number | null = null;
  private assignments: StudentAssignment[] = [];

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly client: DuckClient,
    private readonly auth: Auth,
  ) {}

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    const webview = webviewView.webview;

    webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.joinPath(this.context.extensionUri, 'dist')],
    };

    webview.html = this.renderHtml(webview);

    webview.onDidReceiveMessage((msg: unknown) => {
      if (!msg || typeof msg !== 'object') return;
      const m = msg as { type?: string; text?: string; assignmentId?: number | null };
      if (m.type === 'ready') {
        void this.sendGreeting();
        void this.refreshAssignments();
      } else if (m.type === 'send' && typeof m.text === 'string') {
        void this.handleSend(m.text);
      } else if (m.type === 'selectAssignment') {
        this.handleSelectAssignment(m.assignmentId ?? null);
      } else if (m.type === 'refreshAssignments') {
        void this.refreshAssignments();
      }
    });

    webviewView.onDidDispose(() => {
      this.currentStream?.abort();
    });
  }

  newConversation(): void {
    this.currentStream?.abort();
    this.currentStream = undefined;
    this.conversationId = newConversationId();
    this.history = [];
    this.view?.webview.postMessage({ type: 'clear' });
    void this.sendGreeting();
  }

  async refreshAssignments(): Promise<void> {
    await this.doRefreshAssignments();
  }

  private async doRefreshAssignments(): Promise<void> {
    if (!this.view) return;
    const result = await this.client.listAssignments();
    if ('error' in result) {
      this.assignments = [];
    } else {
      this.assignments = result;
    }
    if (
      this.selectedAssignmentId !== null &&
      !this.assignments.some((a) => a.id === this.selectedAssignmentId)
    ) {
      this.selectedAssignmentId = null;
    }
    this.view.webview.postMessage({
      type: 'assignments',
      assignments: this.assignments,
      selectedId: this.selectedAssignmentId,
    });
  }

  private handleSelectAssignment(assignmentId: number | null): void {
    if (this.selectedAssignmentId === assignmentId) return;
    this.selectedAssignmentId = assignmentId;
    // Picking a different assignment starts a fresh conversation so the
    // teacher's per-assignment analytics aren't muddied by an old client_id.
    this.currentStream?.abort();
    this.currentStream = undefined;
    this.conversationId = newConversationId();
    this.history = [];
    this.view?.webview.postMessage({ type: 'clear' });
    const label = assignmentId === null
      ? 'Cleared assignment focus. Conversation reset.'
      : `Switched assignment focus to "${this.assignments.find((a) => a.id === assignmentId)?.name ?? `#${assignmentId}`}". Conversation reset.`;
    this.view?.webview.postMessage({ type: 'hello', text: label });
  }

  private async sendGreeting(): Promise<void> {
    if (!this.view) return;
    const token = await this.auth.getToken();
    if (!token) {
      this.view.webview.postMessage({
        type: 'hello',
        text: 'Welcome! Run "Debug Duck: Sign In with Class Code" from the command palette to get started.',
      });
      return;
    }
    const name = this.auth.getDisplayName();
    this.view.webview.postMessage({
      type: 'hello',
      text: `Hi${name ? ' ' + name : ''}! Tell me what you are working on — share a snippet, paste an error, or describe what is going wrong.`,
    });
  }

  private async handleSend(text: string): Promise<void> {
    if (!this.view) return;
    const webview = this.view.webview;

    this.currentStream?.abort();
    this.currentStream = new AbortController();

    this.history.push({ role: 'student', content: text });
    if (this.history.length > MAX_HISTORY) {
      this.history = this.history.slice(this.history.length - MAX_HISTORY);
    }

    const context = this.contextBuilder.build();

    webview.postMessage({ type: 'duckStart' });

    let assistantText = '';
    let gotError = false;

    await this.client.streamChat(
      {
        conversationId: this.conversationId,
        messages: this.history,
        context,
        assignmentId: this.selectedAssignmentId,
      },
      {
        onToken: (t) => {
          assistantText += t;
          webview.postMessage({ type: 'duckToken', text: t });
        },
        onDone: (cid) => {
          if (cid) this.conversationId = cid;
        },
        onError: (msg) => {
          gotError = true;
          if (msg === NOT_SIGNED_IN) {
            webview.postMessage({
              type: 'duckError',
              text: 'You need to sign in with a class code first. Run "Debug Duck: Sign In with Class Code" from the command palette.',
            });
            void vscode.window
              .showWarningMessage('Debug Duck needs you to sign in with a class code.', 'Sign in')
              .then((choice) => {
                if (choice === 'Sign in') void this.auth.signIn();
              });
          } else {
            webview.postMessage({ type: 'duckError', text: msg });
          }
        },
      },
      this.currentStream.signal,
    );

    if (gotError) {
      this.history.pop();
      return;
    }

    if (assistantText.length > 0) {
      this.history.push({ role: 'duck', content: assistantText });
    }
    webview.postMessage({ type: 'duckEnd' });
  }

  private renderHtml(webview: vscode.Webview): string {
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview', 'chat.js'),
    );
    const nonce = makeNonce();
    const csp = [
      `default-src 'none'`,
      `script-src 'nonce-${nonce}'`,
      `style-src ${webview.cspSource} 'unsafe-inline'`,
      `font-src ${webview.cspSource}`,
    ].join('; ');

    return /* html */ `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <style>
    * { box-sizing: border-box; }
    html, body { height: 100%; margin: 0; }
    body {
      font-family: var(--vscode-font-family);
      font-size: var(--vscode-font-size);
      color: var(--vscode-foreground);
      display: flex;
      flex-direction: column;
    }
    header {
      padding: 10px 12px;
      border-bottom: 1px solid var(--vscode-panel-border, transparent);
      flex-shrink: 0;
    }
    .title-row { display: flex; align-items: center; gap: 8px; }
    .title-row .duck { font-size: 22px; line-height: 1; }
    h1 { font-size: 14px; font-weight: 600; margin: 0; }
    .tagline { font-size: 11px; opacity: 0.75; margin: 0; }
    .tips {
      list-style: disc;
      padding-left: 18px;
      margin: 8px 0 0;
      font-size: 11px;
      opacity: 0.85;
      line-height: 1.45;
    }
    .tips em {
      font-style: normal;
      background: var(--vscode-textBlockQuote-background, var(--vscode-editor-inactiveSelectionBackground));
      padding: 0 4px;
      border-radius: 3px;
    }

    #log {
      flex: 1 1 auto;
      overflow-y: auto;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .msg-row { display: flex; gap: 6px; align-items: flex-start; }
    .msg-row.student { justify-content: flex-end; }
    .avatar {
      font-size: 16px;
      line-height: 1;
      flex-shrink: 0;
      padding-top: 4px;
    }
    .bubble {
      padding: 7px 10px;
      border-radius: 10px;
      max-width: 82%;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      line-height: 1.45;
      font-size: 12px;
    }
    .msg-row.duck .bubble {
      background: var(--vscode-editorWidget-background, var(--vscode-editor-inactiveSelectionBackground));
      border: 1px solid var(--vscode-panel-border, transparent);
      border-top-left-radius: 2px;
    }
    .msg-row.student .bubble {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      border-top-right-radius: 2px;
    }
    .bubble.error {
      background: var(--vscode-inputValidation-warningBackground, #5a3a1a);
      border: 1px solid var(--vscode-inputValidation-warningBorder, transparent);
      color: var(--vscode-foreground);
    }
    .bubble.streaming::after {
      content: '▋';
      opacity: 0.6;
      animation: blink 1s steps(2, start) infinite;
      margin-left: 2px;
    }
    @keyframes blink { to { visibility: hidden; } }

    footer {
      border-top: 1px solid var(--vscode-panel-border, transparent);
      padding: 8px 10px;
      display: flex;
      gap: 6px;
      align-items: flex-end;
      flex-shrink: 0;
    }
    #input {
      flex: 1 1 auto;
      resize: vertical;
      background: var(--vscode-input-background);
      color: var(--vscode-input-foreground);
      border: 1px solid var(--vscode-input-border, transparent);
      padding: 6px 8px;
      font-family: inherit;
      font-size: 12px;
      border-radius: 4px;
      min-height: 30px;
      line-height: 1.4;
    }
    #input:focus {
      outline: 1px solid var(--vscode-focusBorder);
      outline-offset: -1px;
    }
    #send {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      border: none;
      padding: 0 12px;
      border-radius: 4px;
      cursor: pointer;
      font-size: 12px;
      height: 30px;
      flex-shrink: 0;
    }
    #send:hover { background: var(--vscode-button-hoverBackground); }
    #send:disabled { opacity: 0.5; cursor: not-allowed; }

    .assignment-bar {
      border-top: 1px solid var(--vscode-panel-border, transparent);
      padding: 6px 10px;
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
      font-size: 11px;
    }
    .assignment-bar label {
      color: var(--vscode-descriptionForeground, var(--vscode-foreground));
      opacity: 0.85;
    }
    .assignment-bar select {
      flex: 1 1 auto;
      background: var(--vscode-input-background);
      color: var(--vscode-input-foreground);
      border: 1px solid var(--vscode-input-border, transparent);
      padding: 3px 4px;
      border-radius: 3px;
      font-size: 11px;
    }
    .assignment-bar.empty { display: none; }
  </style>
</head>
<body>
  <header>
    <div class="title-row">
      <span class="duck">&#x1F986;</span>
      <div>
        <h1>Debug Duck</h1>
        <p class="tagline">Your Socratic coding tutor</p>
      </div>
    </div>
    <ul class="tips">
      <li>I won&rsquo;t give you the answer &mdash; I&rsquo;ll ask questions so you find it yourself.</li>
      <li>Ask me anything below, or right-click code in the editor &rarr; <em>Ask the duck about this</em>.</li>
    </ul>
  </header>
  <main id="log"></main>
  <div id="assignment-bar" class="assignment-bar empty">
    <label for="assignment-select">Working on:</label>
    <select id="assignment-select">
      <option value="">(no assignment)</option>
    </select>
  </div>
  <footer>
    <textarea id="input" rows="1" placeholder="Ask the duck a question&hellip; (Enter to send, Shift+Enter for newline)"></textarea>
    <button id="send" type="button">Send</button>
  </footer>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}

function newConversationId(): string {
  return 'conv-' + Math.random().toString(36).slice(2, 12);
}

function makeNonce(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < 32; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}
