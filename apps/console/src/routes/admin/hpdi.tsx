// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { createFileRoute } from '@tanstack/react-router';
import { HpdiAdminPage } from '../../pages/admin/HpdiAdminPage';

export const Route = createFileRoute('/admin/hpdi')({
  component: HpdiAdminPage,
});
