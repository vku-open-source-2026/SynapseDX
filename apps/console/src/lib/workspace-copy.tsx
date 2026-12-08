// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useContext } from 'react';
import { I18nContext, type Lang } from './i18n-context';
import { formatEnumLabel, formatFieldLabel } from './lcdpFormat';
import catalog from './workspace-copy.catalog.json';
import type { InstalledPlugin } from './workspaces';

const copyByLanguage: Record<Lang, Record<string, string>> = catalog;
const caseInsensitive = {
  vi: new Map(Object.entries(catalog.vi).map(([key, text]) => [key.toLowerCase(), text])),
  en: new Map(Object.entries(catalog.en).map(([key, text]) => [key.toLowerCase(), text])),
};

export function workspaceText(source: string, lang: Lang): string {
  const key = source.replace(/\s+/g, ' ').trim();
  const copy = copyByLanguage[lang];
  return Object.hasOwn(copy, key) ? copy[key] : caseInsensitive[lang].get(key.toLowerCase()) ?? source;
}

export function useWorkspaceText() {
  const locale = useContext(I18nContext);
  return (source: string) => locale ? workspaceText(source, locale.lang) : source;
}

export function workspaceFieldLabel(field: string, lang: Lang): string {
  return workspaceText(formatFieldLabel(field), lang);
}

export function workspaceOptionLabel(value: string, lang: Lang): string {
  const label = formatEnumLabel(value);
  return workspaceText(label, lang);
}

/** Localize display copy on the client. Action IDs, permissions, values and records keep their server semantics. */
export function localizeProductWorkspace(plugin: InstalledPlugin, lang: Lang): InstalledPlugin {
  if (plugin.product !== 'city' && plugin.product !== 'sos') return plugin;
  const display = (s: string) => workspaceText(s, lang);
  return {
    ...plugin,
    name: display(plugin.name),
    widgets: plugin.widgets.map(widget => ({
      ...widget,
      title: display(widget.title),
      sourceTitle: widget.sourceTitle ?? widget.title,
      ...(widget.text !== undefined ? { text: display(widget.text) } : {}),
      ...(widget.fields ? { fields: widget.fields.map(field => ({ ...field, label: display(field.label) })) } : {}),
      ...(widget.links ? { links: widget.links.map(link => ({ ...link, label: display(link.label) })) } : {}),
    })),
  };
}
