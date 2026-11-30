// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/**
 * Workspace Studio manager: explicit cards for every saved page with open,
 * duplicate and delete actions, plus a small create dialog. The BuilderPanel
 * remains the editor; this surface makes workspace lifecycle discoverable.
 */
import { useEffect, useMemo, useState } from "react";
import { Copy, LayoutTemplate, Plus, Trash2 } from "lucide-react";
import { Button, Card, EmptyState, Field, inputClassName, selectClassName } from '../../../components/ui';
import { Modal, ModalError } from '../../../components/Modal';
import { useToastStore } from '../../../stores/toastStore';
import {
  createPlugin,
  deletePlugin,
  duplicatePlugin,
} from '../../../lib/workspacesApi';
import type { WorkspacePlugin, WorkspaceProduct } from '../../../lib/workspaces';

interface WorkspaceManagerProps {
  product: WorkspaceProduct;
  plugins: WorkspacePlugin[];
  roles: string[];
  selectedId?: string;
  onOpen: (id: string) => void;
  onChanged: () => void;
}

function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function WorkspaceManager({ product, plugins, roles, selectedId, onOpen, onChanged }: WorkspaceManagerProps) {
  const push = useToastStore((state) => state.push);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [audience, setAudience] = useState<'admin' | 'member'>('member');
  const [selectedRoles, setSelectedRoles] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const availableRoles = useMemo(() => roles.length ? roles : ['admin'], [roles]);

  useEffect(() => {
    if (!createOpen) return;
    setName('');
    setSlug('');
    setAudience('member');
    const memberRoles = availableRoles.filter((role) => role !== 'admin').slice(0, 1);
    setSelectedRoles(memberRoles.length ? memberRoles : availableRoles.slice(0, 1));
    setError(null);
  }, [createOpen, availableRoles]);

  const create = async () => {
    if (!name.trim() || !slug.trim()) {
      setError('Name and slug are required.');
      return;
    }
    if (!selectedRoles.length) {
      setError('Select at least one audience role.');
      return;
    }
    setBusy('create');
    setError(null);
    try {
      const plugin = await createPlugin({
        product,
        name: name.trim(),
        slug: slug.trim(),
        audience,
        roles: selectedRoles,
        widgets: [],
      });
      push('Workspace created as a draft.');
      setCreateOpen(false);
      onChanged();
      onOpen(plugin.id);
    } catch (failure) {
      setError((failure as Error)?.message || 'The workspace could not be created.');
    } finally {
      setBusy(null);
    }
  };

  const duplicate = async (plugin: WorkspacePlugin) => {
    if (busy) return;
    setBusy(`duplicate:${plugin.id}`);
    try {
      const copy = await duplicatePlugin(plugin.id);
      push(`Duplicated ${plugin.name} as a new draft.`);
      onChanged();
      onOpen(copy.id);
    } catch (failure) {
      push((failure as Error)?.message || 'The workspace could not be duplicated.', 'bad');
    } finally {
      setBusy(null);
    }
  };

  const remove = async (plugin: WorkspacePlugin) => {
    if (busy) return;
    if (plugin.installed) {
      push('Uninstall this workspace before deleting it.', 'warn');
      return;
    }
    if (!window.confirm(`Delete workspace "${plugin.name}" and its revision history? This cannot be undone.`)) return;
    setBusy(`delete:${plugin.id}`);
    try {
      await deletePlugin(plugin.id, plugin.version);
      push('Workspace deleted.');
      onChanged();
    } catch (failure) {
      push((failure as Error)?.message || 'The workspace could not be deleted.', 'bad');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold text-dx-fg">
            <LayoutTemplate size={15} className="text-indigo-500" /> Workspaces
          </p>
          <p className="mt-1 text-xs text-dx-muted">
            Mỗi workspace là một page plugin độc lập. Tạo, mở, nhân bản hoặc xóa ngay tại đây; editor nằm bên dưới.
          </p>
        </div>
        <Button className="ml-auto" variant="primary" onClick={() => setCreateOpen(true)}>
          <Plus size={14} /> New workspace
        </Button>
      </div>

      {plugins.length === 0 ? (
        <div className="mt-4">
          <EmptyState
            icon={<LayoutTemplate size={20} />}
            title="Chưa có workspace nào"
            message="Tạo workspace đầu tiên, hoặc dùng MCP để AI dựng bản thảo từ mô tả nghiệp vụ."
            action={<Button variant="primary" onClick={() => setCreateOpen(true)}><Plus size={14} /> New workspace</Button>}
          />
        </div>
      ) : (
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {plugins.map((plugin) => (
            <div
              key={plugin.id}
              className={`rounded-xl border p-4 transition ${selectedId === plugin.id ? 'border-indigo-400 bg-indigo-50/60 dark:bg-indigo-950/20' : 'border-dx-line bg-dx-surface hover:border-indigo-300'}`}
            >
              <button type="button" onClick={() => onOpen(plugin.id)} className="block w-full text-left">
                <div className="flex items-start justify-between gap-2">
                  <span className="truncate text-sm font-semibold text-dx-fg">{plugin.name}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${plugin.status === 'published' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300' : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'}`}>
                    {plugin.status}
                  </span>
                </div>
                <p className="mt-1 truncate font-mono text-[10px] text-dx-muted">{plugin.slug}</p>
                <p className="mt-2 text-[11px] text-dx-muted">
                  {plugin.widgets.length} components · v{plugin.version}{plugin.installed ? ' · installed' : ''}
                </p>
              </button>
              <div className="mt-3 flex items-center gap-2 border-t border-dx-line pt-2">
                <Button variant="ghost" onClick={() => onOpen(plugin.id)}>Open</Button>
                <Button variant="ghost" onClick={() => void duplicate(plugin)} disabled={Boolean(busy)}>
                  <Copy size={13} /> Duplicate
                </Button>
                <Button
                  variant="ghost"
                  className="ml-auto"
                  onClick={() => void remove(plugin)}
                  disabled={Boolean(busy) || plugin.installed}
                  title={plugin.installed ? 'Uninstall before deleting' : 'Delete this workspace'}
                >
                  <Trash2 size={13} className="text-red-500" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={() => !busy && setCreateOpen(false)}
        title="New workspace"
        eyebrow="Workspace Studio"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)} disabled={Boolean(busy)}>Cancel</Button>
            <Button variant="primary" onClick={() => void create()} disabled={Boolean(busy)}>
              {busy === 'create' ? 'Creating…' : 'Create draft'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Name" required>
            <input
              className={inputClassName}
              value={name}
              maxLength={160}
              onChange={(event) => {
                const next = event.target.value;
                setName(next);
                if (!slug || slug === slugify(name)) setSlug(slugify(next));
              }}
              placeholder="Điều phối sự cố"
              autoFocus
            />
          </Field>
          <Field label="Slug" required help="Lowercase letters, digits and dashes; used in the installed page URL.">
            <input className={inputClassName} value={slug} onChange={(event) => setSlug(slugify(event.target.value))} placeholder="incident-dispatch" />
          </Field>
          <Field label="Audience">
            <select className={selectClassName} value={audience} onChange={(event) => setAudience(event.target.value as 'admin' | 'member')}>
              <option value="member">Member workspace</option>
              <option value="admin">Admin console</option>
            </select>
          </Field>
          <Field label="Roles" help="At least one role. The server verifies these against the product catalog.">
            <div className="flex flex-wrap gap-3">
              {availableRoles.map((role) => (
                <label key={role} className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={selectedRoles.includes(role)}
                    onChange={(event) => setSelectedRoles((current) => event.target.checked ? [...current, role] : current.filter((value) => value !== role))}
                  />
                  {role}
                </label>
              ))}
            </div>
          </Field>
          <ModalError message={error} />
        </div>
      </Modal>
    </Card>
  );
}
