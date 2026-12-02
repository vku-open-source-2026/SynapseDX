// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Assistant lane: grounded Q&A with numbered citations, RAG source explorer & quick indexing. */
import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Sparkles, Loader2, Database, Plus, FileText } from 'lucide-react';
import { api } from '../../../lib/api';
import { useToastStore } from '../../../stores/toastStore';
import { Button, Card, Chip, Field, Pill, inputClassName } from '../../../components/ui';

interface RagUsage {
  queries?: number;
  costUsd?: number;
  noAnswer?: number;
}
interface RagAnswer {
  answer?: string;
  noAnswer?: boolean;
  confidence?: number;
  citations?: Array<{ index: number; title: string }>;
  generator?: 'llm' | 'extractive';
  retrieval?: string;
  model?: string;
}
interface RagDocumentMeta {
  id: string;
  title: string;
  sourceType?: string;
  chars?: number;
  createdAt?: string;
}

const SUGGESTED_PROMPTS = [
  'Quy trình trực chiến ứng phó bão số 6 gồm những đầu việc gì?',
  'Chi tiết sửa chữa trạm bơm An Cựu và tổng giá trị hóa đơn là bao nhiêu?',
  'Các thiết bị chống ngập vừa bàn giao gồm những mã tài sản nào?',
  'Sự cố sụt lún đường Hùng Vương được báo cáo ở đâu?',
];

function retrievalLabel(retrieval?: string): string {
  if (!retrieval) return '';
  return retrieval.startsWith('tier1/') ? `semantic · ${retrieval.slice(6)}` : 'keyword + hash';
}

export function AssistantModule() {
  const queryClient = useQueryClient();
  const push = useToastStore((state) => state.push);

  const usage = useQuery({
    queryKey: ['rag-usage'],
    queryFn: () => api.get<RagUsage>('/v1/capabilities/rag/usage'),
    retry: false,
  });
  const docsQuery = useQuery({
    queryKey: ['rag-documents'],
    queryFn: () => api.get<{ items?: RagDocumentMeta[] }>('/v1/capabilities/rag/documents'),
    retry: false,
  });

  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<RagAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [indexOpen, setIndexOpen] = useState(false);
  const [docTitle, setDocTitle] = useState('');
  const [docText, setDocText] = useState('');
  const [indexBusy, setIndexBusy] = useState(false);

  const runQuery = async (q: string) => {
    const clean = q.trim();
    if (!clean || busy) return;
    setBusy(true);
    setError(null);
    setAnswer(null);
    try {
      const result = await api.post<RagAnswer>('/v1/capabilities/rag/query', { question: clean });
      setAnswer(result);
      void queryClient.invalidateQueries({ queryKey: ['rag-usage'] });
    } catch (failure) {
      setError((failure as Error)?.message || 'The assistant is unavailable.');
    } finally {
      setBusy(false);
    }
  };

  const ask = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await runQuery(question);
  };

  const handleIndexDoc = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!docTitle.trim() || !docText.trim() || indexBusy) return;
    setIndexBusy(true);
    try {
      const res = await api.post<{ chunks?: number }>('/v1/capabilities/rag/documents', {
        title: docTitle.trim(),
        sourceType: 'manual',
        text: docText.trim(),
      });
      void queryClient.invalidateQueries({ queryKey: ['rag-documents'] });
      push(`Đã nạp tài liệu "${docTitle.trim()}" (${res.chunks ?? 1} đoạn vector).`);
      setDocTitle('');
      setDocText('');
      setIndexOpen(false);
    } catch (failure) {
      push((failure as Error)?.message || 'Không thể nạp tài liệu vào kho tri thức.', 'bad');
    } finally {
      setIndexBusy(false);
    }
  };

  const stats = usage.data ?? { queries: 0, costUsd: 0, noAnswer: 0 };
  const docs = (docsQuery.data?.items ?? []).slice(0, 30);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">CAPABILITY MODULE</p>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-dx-fg">
            Grounded assistant
          </h2>
          <p className="text-sm text-slate-500 dark:text-dx-muted">
            Answers cite only sources the caller can open; prompt-injection patterns are refused.
          </p>
        </div>
        <Button variant="ghost" onClick={() => setIndexOpen((prev) => !prev)}>
          <Plus size={14} /> Nạp tài liệu vào RAG
        </Button>
      </div>

      {indexOpen ? (
        <Card className="p-4">
          <form onSubmit={handleIndexDoc} className="grid gap-3">
            <Field label="Tiêu đề tài liệu / Quy trình SOP" required>
              <input
                className={inputClassName}
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder="vd: Quy trình vận hành trạm bơm khi mực nước sông Hương vượt BĐ2"
                required
              />
            </Field>
            <Field label="Nội dung kiến thức" required>
              <textarea
                rows={4}
                className={inputClassName}
                value={docText}
                onChange={(e) => setDocText(e.target.value)}
                placeholder="Dán nội dung SOP, công điện hoặc quy định nội bộ..."
                required
              />
            </Field>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setIndexOpen(false)}>
                Đóng
              </Button>
              <Button variant="primary" type="submit" disabled={indexBusy || !docTitle.trim() || !docText.trim()}>
                {indexBusy ? <Loader2 size={14} className="animate-spin" /> : <Database size={14} />}
                Lập chỉ mục RAG
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      <form onSubmit={ask} className="flex flex-wrap items-center gap-2" id="rag-form">
        <input
          id="rag-question"
          className={`${inputClassName} min-w-0 flex-1`}
          placeholder="Ask a question about accessible workspace, datasets or files…"
          aria-label="Question"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
        />
        <Button variant="primary" type="submit" disabled={busy || !question.trim()}>
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />} Ask
        </Button>
      </form>

      {/* Suggested quick prompts */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-medium text-dx-muted">Gợi ý nhanh:</span>
        {SUGGESTED_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            onClick={() => {
              setQuestion(prompt);
              void runQuery(prompt);
            }}
            className="rounded-full border border-dx-line bg-dx-surface px-2.5 py-1 text-[11px] text-dx-muted hover:border-indigo-300 hover:text-indigo-700"
          >
            {prompt}
          </button>
        ))}
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-dx-line dark:bg-dx-surface" aria-live="polite">
        {error ? (
          <p role="alert" className="text-sm font-medium text-red-700">{error}</p>
        ) : busy ? (
          <p className="text-sm text-slate-500">Retrieving accessible sources…</p>
        ) : answer ? (
          <>
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-400">Answer</p>
            <h3 className="mt-0.5 text-lg font-semibold tracking-tight text-slate-900 dark:text-dx-fg">
              {answer.noAnswer ? 'No grounded answer' : `Confidence ${Math.round((answer.confidence || 0) * 100)}%`}
            </h3>
            <p className="mt-2 leading-7 text-slate-700 dark:text-dx-fg">{answer.answer}</p>
            {!answer.noAnswer && answer.generator ? (
              <p className="mt-2 text-xs text-slate-500" data-testid="rag-provenance">
                {answer.generator === 'llm' ? `Written by ${answer.model || 'the Tier-1 LLM'} from the cited sources` : 'Quoted from the cited sources'}
                {answer.retrieval ? ` · retrieval: ${retrievalLabel(answer.retrieval)}` : ''}
              </p>
            ) : null}
            {answer.citations?.length ? (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {answer.citations.map((citation) => (
                  <Chip key={citation.index}>[{citation.index}] {citation.title}</Chip>
                ))}
              </div>
            ) : null}
          </>
        ) : (
          <p className="text-sm text-slate-500">Answers will appear here with numbered citations.</p>
        )}
      </div>

      {/* Indexed Knowledge Sources */}
      <Card className="p-4">
        <div className="flex items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-dx-fg">
            <Database size={14} className="text-indigo-600" />
            Kho tài liệu đã lập chỉ mục RAG ({docs.length})
          </p>
          <a href="#ocr" className="text-xs font-semibold text-indigo-600 hover:underline">
            Nạp thêm từ OCR →
          </a>
        </div>
        {docs.length === 0 ? (
          <p className="mt-2 text-xs text-dx-muted">
            Chưa có tài liệu nào trong chỉ mục RAG của không gian hiện tại. Nạp từ tab OCR hoặc bấm “Nạp tài liệu vào RAG”.
          </p>
        ) : (
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {docs.map((doc) => (
              <li
                key={doc.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-dx-line bg-dx-subtle/40 px-3 py-2 text-xs"
              >
                <span className="flex min-w-0 items-center gap-1.5 font-medium text-dx-fg">
                  <FileText size={13} className="shrink-0 text-indigo-500" />
                  <span className="truncate">{doc.title}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  <Pill tone="neutral">{doc.sourceType || 'manual'}</Pill>
                  <span className="font-mono text-[11px] text-dx-muted">{doc.chars ?? 0}c</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {usage.isError ? (
        <p role="alert" className="text-xs text-red-700">
          Usage could not be loaded: {(usage.error as Error)?.message}{' '}
          <button type="button" className="font-semibold underline" onClick={() => void usage.refetch()}>Retry</button>
        </p>
      ) : (
        <p className="text-xs text-slate-500">
          {stats.queries || 0} queries · ${Number(stats.costUsd || 0).toFixed(6)} metered · {stats.noAnswer || 0} no-answer paths
        </p>
      )}
    </section>
  );
}
