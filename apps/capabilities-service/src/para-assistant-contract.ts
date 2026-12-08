// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
export interface ParaCitation {
  kind: 'file' | 'wiki' | 'rag';
  id: string;
  folderId: string;
  title: string;
  index: number;
}

export interface ParaAnswer {
  answer: string;
  citations: ParaCitation[];
  generator: 'llm' | 'extractive' | 'none';
  model?: string;
}
