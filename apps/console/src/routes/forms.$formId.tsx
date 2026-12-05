// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { createFileRoute } from '@tanstack/react-router';
import { FormPublicPage } from '../pages/FormPublicPage';

export const Route = createFileRoute('/forms/$formId')({
  component: FormPublicPage,
});
