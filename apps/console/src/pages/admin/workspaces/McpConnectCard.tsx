// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * "AI builder via MCP" connect wizard for Workspace Studio.
 *
 * The browser never stores the workspace-admin key. It is kept in component
 * memory only to generate a local client snippet and to test the key against
 * the public management-context endpoint.
 */
import { useMemo, useState } from 'react';
import { Bot, CheckCircle2, Copy, ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react';
import { Button, Card, inputClassName, selectClassName } from '../../../components/ui';
import { formatApiError } from '../../../lib/httpClient';
import { toast } from '../../../stores/toastStore';

const DOCS_URL =
  'https://github.com/vku-open-source-2026/SynapseDX/blob/main/docs/MCP_BUILDER.md';
const DEFAULT_MCP_ENTRY = '/absolute/path/to/SynapseDX/sdks/mcp-builder/dist/index.js';

type Client = 'opencode' | 'claude' | 'cursor';

const CLIENTS: Array<{ id: Client; label: string; hint: string }> = [
  { id: 'opencode', label: 'opencode', hint: 'opencode.json → mcp' },
  { id: 'claude', label: 'Claude Code', hint: 'claude mcp add' },
  { id: 'cursor', label: 'Cursor', hint: '.cursor/mcp.json' },
];

function opencodeSnippet(baseUrl: string, apiKey: string, mcpEntry: string): string {
  return `{
  "mcp": {
    "synapsedx-builder": {
      "type": "local",
      "command": ["node", "${mcpEntry}"],
      "environment": {
        "SYNAPSEDX_BASE_URL": "${baseUrl}",
        "SYNAPSEDX_API_KEY": "${apiKey || '__PASTE_WORKSPACE_ADMIN_API_KEY__'}"
      },
      "enabled": true
    }
  }
}`;
}

function claudeSnippet(baseUrl: string, apiKey: string, mcpEntry: string): string {
  return `claude mcp add synapsedx-builder \\
  --env SYNAPSEDX_BASE_URL=${baseUrl} \\
  --env SYNAPSEDX_API_KEY=${apiKey || '__PASTE_WORKSPACE_ADMIN_API_KEY__'} \\
  -- node ${mcpEntry}`;
}

function cursorSnippet(baseUrl: string, apiKey: string, mcpEntry: string): string {
  return `{
  "mcpServers": {
    "synapsedx-builder": {
      "command": "node",
      "args": ["${mcpEntry}"],
      "env": {
        "SYNAPSEDX_BASE_URL": "${baseUrl}",
        "SYNAPSEDX_API_KEY": "${apiKey || '__PASTE_WORKSPACE_ADMIN_API_KEY__'}"
      }
    }
  }
}`;
}

const STARTER_PROMPT = `Bạn là AI builder của SynapseDX LCDP.

Hãy gọi builder_guide trước, sau đó builder_access và builder_catalog.
Sản phẩm: SynapseCity (city). Audience: member. Roles: technician.
Nghiệp vụ: "Đội kỹ thuật cần một workspace trực ca gồm:
- metric số sự cố đang mở
- bảng sự cố nhóm theo trạng thái
- form tạo yêu cầu bảo trì cho tổ kỹ thuật
- lối tắt sang danh sách tài sản"

Yêu cầu:
- tạo plugin draft bằng builder_create_plugin, không tự ý publish/install
- form chưa bind workflow thì để draft và ghi rõ gate còn thiếu
- trả về slug, danh sách widget và các bước review còn lại
- không đưa API key vào bundle, URL hay lịch sử chat`;

export function McpConnectCard({
  defaultOpen = false,
  embeddedInModal = false,
}: {
  defaultOpen?: boolean;
  embeddedInModal?: boolean;
} = {}) {
  const [open, setOpen] = useState(defaultOpen || embeddedInModal);
  const [client, setClient] = useState<Client>('opencode');
  const [baseUrl, setBaseUrl] = useState(() => (typeof window !== 'undefined' ? window.location.origin : 'https://synapsedx.sbs'));
  const [mcpEntry, setMcpEntry] = useState(DEFAULT_MCP_ENTRY);
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [testState, setTestState] = useState<'idle' | 'testing' | 'ok' | 'error'>('idle');
  const [testMessage, setTestMessage] = useState('');
  const [prompt, setPrompt] = useState(STARTER_PROMPT);

  const cleanEntry = mcpEntry.trim() || DEFAULT_MCP_ENTRY;
  const snippet = useMemo(() => {
    if (client === 'claude') return claudeSnippet(baseUrl, apiKey, cleanEntry);
    if (client === 'cursor') return cursorSnippet(baseUrl, apiKey, cleanEntry);
    return opencodeSnippet(baseUrl, apiKey, cleanEntry);
  }, [client, baseUrl, apiKey, cleanEntry]);

  const copy = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      toast('Copied to clipboard.');
      window.setTimeout(() => setCopied(null), 2_000);
    } catch {
      setCopied(null);
      toast('Clipboard access was refused. Copy the text manually.', 'warn');
    }
  };

  const testConnection = async () => {
    if (!apiKey.trim()) {
      setTestState('error');
      setTestMessage('Paste a workspace-admin API key first.');
      return;
    }
    setTestState('testing');
    setTestMessage('');
    try {
      const response = await fetch(`${baseUrl.replace(/\/$/, '')}/v1/capabilities/management/context`, {
        headers: { 'X-API-Key': apiKey.trim() },
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(text || `HTTP ${response.status}`);
      }
      setTestState('ok');
      setTestMessage('Key accepted. The MCP process can call the builder tools with this configuration.');
    } catch (failure) {
      setTestState('error');
      setTestMessage(formatApiError(failure, 'The key could not be verified.'));
    }
  };

  const detailsBody = (
    <div className={embeddedInModal ? 'space-y-4' : 'mt-4 space-y-4'}>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="block text-xs font-medium text-dx-fg">
          MCP client
          <select className={`${selectClassName} mt-1`} value={client} onChange={(event) => setClient(event.target.value as Client)}>
            {CLIENTS.map((item) => <option key={item.id} value={item.id}>{item.label} — {item.hint}</option>)}
          </select>
        </label>
        <label className="block text-xs font-medium text-dx-fg">
          Tier-2 base URL
          <input className={`${inputClassName} mt-1`} value={baseUrl} onChange={(event) => setBaseUrl(event.target.value.trim())} placeholder="https://synapsedx.sbs" />
        </label>
      </div>

      <label className="block text-xs font-medium text-dx-fg">
        Local MCP entrypoint path (<code>SynapseDX/sdks/mcp-builder/dist/index.js</code>)
        <input
          className={`${inputClassName} mt-1 font-mono text-xs`}
          value={mcpEntry}
          onChange={(event) => setMcpEntry(event.target.value)}
          placeholder={DEFAULT_MCP_ENTRY}
        />
      </label>

      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
        Dùng <strong>workspace-admin API key</strong> từ Settings → API keys. Runtime token ở tab Tokens là read-only,
        không chạy được builder. Key chỉ nằm trong process MCP local; đừng commit <code>opencode.json</code>.
      </div>

      <div className="grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
        <label className="block text-xs font-medium text-dx-fg">
          Workspace-admin API key (không lưu)
          <div className="mt-1 flex gap-2">
            <input
              type={showKey ? 'text' : 'password'}
              className={inputClassName}
              value={apiKey}
              onChange={(event) => { setApiKey(event.target.value); setTestState('idle'); setTestMessage(''); }}
              placeholder="synapseone_…"
              autoComplete="off"
            />
            <Button variant="ghost" type="button" onClick={() => setShowKey((value) => !value)}>{showKey ? 'Hide' : 'Show'}</Button>
          </div>
        </label>
        <Button variant="ghost" type="button" onClick={() => void testConnection()} disabled={testState === 'testing'}>
          {testState === 'testing' ? <RefreshCw size={14} className="animate-spin" aria-hidden="true" /> : <ShieldCheck size={14} aria-hidden="true" />}
          {testState === 'testing' ? 'Testing…' : 'Test key'}
        </Button>
      </div>
      {testState !== 'idle' ? (
        <p role="status" className={`flex items-start gap-2 text-xs leading-5 ${testState === 'ok' ? 'text-emerald-700 dark:text-emerald-300' : testState === 'error' ? 'text-red-700 dark:text-red-300' : 'text-dx-muted'}`}>
          {testState === 'ok' ? <CheckCircle2 size={14} className="mt-0.5 shrink-0" aria-hidden="true" /> : <ShieldCheck size={14} className="mt-0.5 shrink-0" aria-hidden="true" />}
          {testMessage}
        </p>
      ) : null}

      <div className="relative">
        <pre className="max-h-72 overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-[11px] leading-5 text-slate-100 dark:bg-black">{snippet}</pre>
        <Button
          variant="ghost"
          type="button"
          className="absolute right-2 top-2 !bg-slate-800 !text-slate-100"
          onClick={() => void copy(snippet, 'config')}
        >
          <Copy size={13} aria-hidden="true" /> {copied === 'config' ? 'Copied' : 'Copy config'}
        </Button>
      </div>

      <div className="rounded-xl border border-dx-line bg-dx-subtle/40 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs font-semibold text-dx-fg">Starter prompt để vibe code</p>
          <span className="text-[10px] text-dx-muted">Copy → paste vào AI client đã kết nối MCP</span>
          <Button className="ml-auto" variant="ghost" type="button" onClick={() => void copy(prompt, 'prompt')}>
            <Copy size={13} aria-hidden="true" /> {copied === 'prompt' ? 'Copied' : 'Copy prompt'}
          </Button>
        </div>
        <textarea
          aria-label="Starter prompt"
          className={`${inputClassName} mt-2 min-h-40 font-mono text-[11px]`}
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
        />
      </div>

      <ol className="list-decimal space-y-1 pl-5 text-xs leading-5 text-dx-muted">
        <li>Build server: <code className="font-mono">npm run build</code> trong <code className="font-mono">SynapseDX/sdks/mcp-builder</code>.</li>
        <li>Dán config vào client, restart client, rồi yêu cầu AI gọi <code className="font-mono">builder_guide</code> trước.</li>
        <li>AI draft → bạn mở workspace bên dưới để review/publish/install; mọi gate Tier-2 vẫn do server kiểm tra.</li>
      </ol>
      <p className="text-xs leading-5 text-dx-muted">
        Full guide:{' '}
        <a href={DOCS_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-indigo-500 underline underline-offset-2">
          docs/MCP_BUILDER.md <ExternalLink size={11} aria-hidden="true" />
        </a>
      </p>
    </div>
  );

  if (embeddedInModal) {
    return (
      <div className="space-y-3">
        <p className="text-xs leading-5 text-dx-muted">
          Mô tả nghiệp vụ → AI gọi MCP tools để draft page, kiểm tra dataset/role/workflow → bạn review,
          publish, install. Server chỉ gọi Tier-2 công khai; key nằm trong process MCP local, không lưu ở browser.
        </p>
        {detailsBody}
      </div>
    );
  }

  return (
    <Card className="p-4">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 text-left"
      >
        <Bot size={16} className="shrink-0 text-indigo-500" aria-hidden="true" />
        <span className="text-sm font-semibold text-dx-fg">
          AI builder via MCP — vibe code a workspace
        </span>
        <span className="ml-auto text-xs font-medium text-indigo-500">
          {open ? 'Hide' : 'Connect'}
        </span>
      </button>
      <p className="mt-1 text-xs leading-5 text-dx-muted">
        Mô tả nghiệp vụ → AI gọi MCP tools để draft page, kiểm tra dataset/role/workflow → bạn review,
        publish, install. Server chỉ gọi Tier-2 công khai; key nằm trong process MCP local, không lưu ở browser.
      </p>

      {open ? detailsBody : null}
    </Card>
  );
}
