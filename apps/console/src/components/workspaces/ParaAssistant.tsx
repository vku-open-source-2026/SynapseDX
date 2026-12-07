// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import type { ParaAnswer } from '../../../../capabilities-service/src/para-assistant-contract';
import { api } from '../../lib/api';
import { formatApiError } from '../../lib/httpClient';
import { Button, inputClassName } from '../ui';

export type ParaAssistantScope = { folderId: string } | { kind: 'file' | 'wiki' | 'rag'; assetId: string };
type SourceProps = {
  href: (folder: string, asset: string) => string;
  onOpen?: (folder: string, asset: string) => void;
};

export function ParaAssistantResult({ result, href, onOpen }: SourceProps & { result: ParaAnswer }) {
  return <div className="space-y-2 rounded-lg bg-dx-subtle p-3 text-sm" aria-live="polite">
    {result.generator !== 'none' && <p className="font-semibold">
      {result.generator === 'llm' ? `Trả lời bằng AI${result.model ? ' · ' + result.model : ''}` : 'Trích đoạn liên quan'}
    </p>}
    <p className="whitespace-pre-wrap break-words">{result.answer}</p>
    {result.citations.length > 0 && <ul aria-label="Nguồn trích dẫn PARA" className="space-y-1">
      {result.citations.map(source => {
        const asset = source.kind + ':' + source.id;
        return <li key={source.index}>
          <a className="break-words text-dx-accent underline underline-offset-2" href={href(source.folderId, asset)}
            onClick={event => {
              if (!onOpen || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
              event.preventDefault();
              onOpen(source.folderId, asset);
            }}>[{source.index}] {source.title}</a>
        </li>;
      })}
    </ul>}
  </div>;
}

export function ParaAssistant({ scope, href, onOpen }: SourceProps & { scope: ParaAssistantScope }) {
  const [question, setQuestion] = useState('');
  const ask = useMutation({
    mutationFn: (value: string) => api.post<ParaAnswer>('/v1/capabilities/para/assistant', { ...scope, question: value }),
  });
  return <details className="space-y-3 rounded-lg border border-dx-line p-3">
    <summary className="cursor-pointer text-sm font-semibold text-dx-fg">Hỏi Agent PARA</summary>
    <form className="space-y-2" aria-busy={ask.isPending} onSubmit={event => {
      event.preventDefault();
      if (question.trim().length >= 2 && !ask.isPending) ask.mutate(question.trim());
    }}>
      <label className="block text-sm">
        {'assetId' in scope ? 'Hỏi về tài liệu này' : 'Hỏi trong thư mục này và các thư mục con'}
        <textarea value={question} maxLength={2000} rows={2} disabled={ask.isPending}
          onChange={event => { setQuestion(event.target.value); ask.reset(); }} className={inputClassName + ' mt-1 w-full'} />
      </label>
      <Button type="submit" disabled={question.trim().length < 2 || ask.isPending}>
        {ask.isPending ? 'Đang tìm trong PARA…' : 'Gửi câu hỏi'}
      </Button>
    </form>
    {ask.error && <p role="alert" className="text-sm">{formatApiError(ask.error, 'Không thể đọc nguồn PARA.')}</p>}
    {ask.data && <ParaAssistantResult result={ask.data} href={href} onOpen={onOpen} />}
  </details>;
}
