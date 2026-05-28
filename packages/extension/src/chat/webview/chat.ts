interface VsCodeApi {
  postMessage(message: unknown): void;
}
declare function acquireVsCodeApi(): VsCodeApi;

const vscode = acquireVsCodeApi();

const log = document.getElementById('log') as HTMLDivElement;
const input = document.getElementById('input') as HTMLTextAreaElement;
const sendBtn = document.getElementById('send') as HTMLButtonElement;
const assignmentBar = document.getElementById('assignment-bar') as HTMLDivElement;
const assignmentSelect = document.getElementById('assignment-select') as HTMLSelectElement;

interface AssignmentOption {
  id: number;
  name: string;
  description: string;
}

function renderAssignments(options: AssignmentOption[], selectedId: number | null): void {
  // Clear all but the placeholder option
  while (assignmentSelect.options.length > 1) assignmentSelect.remove(1);
  for (const a of options) {
    const opt = document.createElement('option');
    opt.value = String(a.id);
    opt.textContent = a.name;
    if (a.description) opt.title = a.description;
    assignmentSelect.appendChild(opt);
  }
  assignmentSelect.value = selectedId !== null ? String(selectedId) : '';
  assignmentBar.classList.toggle('empty', options.length === 0);
}

assignmentSelect.addEventListener('change', () => {
  const raw = assignmentSelect.value;
  const id = raw === '' ? null : Number(raw);
  vscode.postMessage({ type: 'selectAssignment', assignmentId: id });
});

let currentDuckBubble: HTMLDivElement | undefined;

function startDuckBubble(initialText = ''): HTMLDivElement {
  const row = document.createElement('div');
  row.className = 'msg-row duck';

  const avatar = document.createElement('div');
  avatar.className = 'avatar';
  avatar.textContent = '\u{1F986}';
  row.appendChild(avatar);

  const bubble = document.createElement('div');
  bubble.className = 'bubble streaming';
  bubble.textContent = initialText;
  row.appendChild(bubble);

  log.appendChild(row);
  log.scrollTop = log.scrollHeight;
  return bubble;
}

function appendStudent(text: string): void {
  const row = document.createElement('div');
  row.className = 'msg-row student';
  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  bubble.textContent = text;
  row.appendChild(bubble);
  log.appendChild(row);
  log.scrollTop = log.scrollHeight;
}

function appendError(text: string): void {
  const row = document.createElement('div');
  row.className = 'msg-row duck';
  const avatar = document.createElement('div');
  avatar.className = 'avatar';
  avatar.textContent = '⚠';
  row.appendChild(avatar);
  const bubble = document.createElement('div');
  bubble.className = 'bubble error';
  bubble.textContent = text;
  row.appendChild(bubble);
  log.appendChild(row);
  log.scrollTop = log.scrollHeight;
}

function finalizeDuckBubble(): void {
  if (currentDuckBubble) currentDuckBubble.classList.remove('streaming');
  currentDuckBubble = undefined;
}

function send(): void {
  const text = input.value.trim();
  if (!text) return;
  appendStudent(text);
  input.value = '';
  sendBtn.disabled = true;
  vscode.postMessage({ type: 'send', text });
}

input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    send();
  }
});
sendBtn.addEventListener('click', send);

window.addEventListener('message', (event) => {
  const m = event.data as {
    type?: string;
    text?: string;
    assignments?: AssignmentOption[];
    selectedId?: number | null;
  };
  switch (m.type) {
    case 'assignments':
      renderAssignments(m.assignments ?? [], m.selectedId ?? null);
      break;
    case 'hello':
      if (m.text) {
        const b = startDuckBubble(m.text);
        b.classList.remove('streaming');
      }
      break;
    case 'clear':
      log.innerHTML = '';
      currentDuckBubble = undefined;
      sendBtn.disabled = false;
      break;
    case 'duckStart':
      currentDuckBubble = startDuckBubble();
      break;
    case 'duckToken':
      if (!currentDuckBubble) currentDuckBubble = startDuckBubble();
      if (m.text) currentDuckBubble.textContent = (currentDuckBubble.textContent ?? '') + m.text;
      log.scrollTop = log.scrollHeight;
      break;
    case 'duckEnd':
      finalizeDuckBubble();
      sendBtn.disabled = false;
      break;
    case 'duckError':
      finalizeDuckBubble();
      appendError(m.text ?? 'Something went wrong.');
      sendBtn.disabled = false;
      break;
  }
});

vscode.postMessage({ type: 'ready' });
