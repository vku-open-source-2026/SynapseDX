// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * "AI builder via MCP" connect card for Workspace Studio.
 *
 * Shows how to plug an AI coding assistant (opencode, Claude Code, Cursor)
 * into the LCDP builder through the local `synapsedx-mcp-builder` stdio
 * server. Display-only: no credential is read or stored here. The operator
 * mints a runtime token in the Tokens tab and pastes it into their own local
 * `opencode.json` (never committed).
 */
import { useState } from "react";
import { Bot, Copy } from "lucide-react";
import { Card, SmallButton } from "../../../components/ui";

const DOCS_URL =
  "https://github.com/vku-open-source-2026/SynapseDX/blob/main/docs/MCP_BUILDER.md";

function snippet(): string {
  return `{
  "mcp": {
    "synapsedx-builder": {
      "type": "local",
      "command": ["node", "/absolute/path/to/SynapseDX/sdks/mcp-builder/dist/index.js"],
      "environment": {
        "SYNAPSEDX_BASE_URL": "https://synapsedx.sbs",
        "SYNAPSEDX_TOKEN": "__PASTE_ORG_ADMIN_TOKEN__"
      },
      "enabled": true
    }
  }
}`;
}

export function McpConnectCard() {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(snippet());
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2_000);
    } catch {
      // Clipboard unavailable (permissions); the <pre> block stays selectable.
      setCopied(false);
    }
  };

  return (
    <Card className="p-4">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 text-left"
      >
        <Bot size={16} className="shrink-0 text-indigo-500" />
        <span className="text-sm font-semibold text-dx-fg">
          AI builder via MCP (opencode / Claude / Cursor)
        </span>
        <span className="ml-auto text-xs font-medium text-indigo-500">
          {open ? "Hide" : "Connect"}
        </span>
      </button>
      <p className="mt-1 text-xs leading-5 text-dx-muted">
        Mô tả nghiệp vụ → AI dựng bản thảo plugin (32 MCP tools: pages, bulk
        import, dataset provisioning, member roles &amp; workflow artifacts; tối
        đa 192 widgets/actions) → bạn duyệt, publish, install và build. Describe
        the business, let the AI draft, keep every Tier-2 gate.
      </p>
      {open ? (
        <div className="mt-3 space-y-3">
          <ol className="list-decimal space-y-1 pl-5 text-xs leading-5 text-dx-muted">
            <li>
              Build the local server once:{" "}
              <code className="font-mono">npm run build</code> in{" "}
              <code className="font-mono">SynapseDX/sdks/mcp-builder</code>.
            </li>
            <li>
              Use your <strong>org-admin session JWT</strong> as{" "}
              <code className="font-mono">SYNAPSEDX_TOKEN</code> in your local{" "}
              <code className="font-mono">opencode.json</code> — never commit
              it. Runtime tokens from the Tokens tab are read-only and do not
              work for the builder.
            </li>
            <li>
              Restart the AI client, then ask it to call{" "}
              <code className="font-mono">builder_guide</code> first.
            </li>
          </ol>
          <div className="relative">
            <pre className="overflow-x-auto rounded-xl bg-slate-950 p-3 font-mono text-[11px] leading-5 text-slate-100 dark:bg-black">
              {snippet()}
            </pre>
            <SmallButton
              type="button"
              onClick={copy}
              aria-label="Copy opencode.json snippet"
              className="absolute right-2 top-2"
            >
              <Copy size={13} /> {copied ? "Copied" : "Copy"}
            </SmallButton>
          </div>
          <p className="text-xs leading-5 text-dx-muted">
            Server chính sách biên tầng: MCP chỉ gọi Tier-2 công khai, không
            chạm Tier-1/Tier-3. Full guide:{" "}
            <a
              href={DOCS_URL}
              target="_blank"
              rel="noreferrer"
              className="font-medium text-indigo-500 underline underline-offset-2"
            >
              docs/MCP_BUILDER.md
            </a>
            .
          </p>
        </div>
      ) : null}
    </Card>
  );
}
