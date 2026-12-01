// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { createContext, useContext } from "react";
import type { InstalledPlugin } from "../../lib/workspaces";

export const InstalledPluginsContext = createContext<InstalledPlugin[]>([]);

export function useInstalledPlugins(): InstalledPlugin[] {
  return useContext(InstalledPluginsContext);
}
