// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
/** Assistant lane: grounded Q&A with numbered citations, RAG source explorer & quick indexing. */
import { useWorkspaceText } from "../../../lib/workspace-copy";
import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Sparkles, Loader2, Database, Plus, FileText } from 'lucide-react';
import { api } from '../../../lib/api';
import { formatApiError } from '../../../lib/httpClient';
import { useAdminLang, useAdminT } from '../../../lib/i18n-context';
import { useToastStore } from '../../../stores/toastStore';
import { Button, Card, Chip, EmptyState, Field, Pill, Skeleton, inputClassName } from '../../../components/ui';

interface RagUsage {
  queries?: number;
  costUsd?: number;
  noAnswer?: number;
}
interface RagAnswer {
  answer?: string;
  noAnswer?: boolean;
  confidence?: number;
  grounded?: boolean;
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

const SUGGESTED_PROMPTS_VI = [
  'Tóm tắt các quy trình vận hành chuẩn (SOP) hiện có trong kho tri thức?',
  'Những tài liệu nào đã được lập chỉ mục từ OCR và Wiki gần đây?',
  'Các bước phê duyệt HITL và điều kiện xuất bản dataset gồm những gì?',
  'Liệt kê các sự cố đang mở và người phụ trách xử lý?',
];
const SUGGESTED_PROMPTS_EN = [
  'Summarize the standard operating procedures currently indexed?',
  'Which documents were recently indexed from OCR and Wiki?',
  'What are the HITL approval and dataset publication rules?',
  'List active incidents and assigned operators?',
];

function retrievalLabel(retrieval?: string): string {
  if (!retrieval) return '';
  return retrieval.startsWith('tier1/') ? `semantic · ${retrieval.slice(6)}` : 'keyword + hash';
}

export function AssistantModule() {
  const uiCopy = useWorkspaceText();
  const queryClient = useQueryClient();
  const push = useToastStore((state) => state.push);
  const lang = useAdminLang();
  const t = useAdminT();
  const suggestedPrompts = lang === 'vi' ? SUGGESTED_PROMPTS_VI : SUGGESTED_PROMPTS_EN;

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
      setError(formatApiError(failure, t('Trợ lý AI hiện không khả dụng.', 'The assistant is unavailable.')));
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
      push(
        t(
          `Đã nạp tài liệu "${docTitle.trim()}" (${res.chunks ?? 1} đoạn vector).`,
          `Indexed "${docTitle.trim()}" (${res.chunks ?? 1} chunks).`,
        ),
      );
      setDocTitle('');
      setDocText('');
      setIndexOpen(false);
    } catch (failure) {
      push(formatApiError(failure, t('Không thể nạp tài liệu vào kho tri thức.', 'The document could not be indexed.')), 'bad');
    } finally {
      setIndexBusy(false);
    }
  };

  const stats = usage.data ?? { queries: 0, costUsd: 0, noAnswer: 0 };
  const allDocs = docsQuery.data?.items ?? [];
  const docs = allDocs.slice(0, 30);

  return (
    <section className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-dx-muted">{uiCopy("CAPABILITY MODULE")}</p>
          <h2 className="text-lg font-semibold tracking-tight text-dx-fg">
            {t('Trợ lý AI có trích dẫn nguồn', 'Grounded assistant')}
          </h2>
          <p className="text-sm text-dx-muted">
            {t(
              'Câu trả lời chỉ trích dẫn các nguồn bạn có quyền truy cập; các mẫu prompt-injection sẽ bị từ chối.',
              'Answers cite only sources the caller can open; prompt-injection patterns are refused.',
            )}
          </p>
        </div>
        <Button type="button" variant="ghost" onClick={() => setIndexOpen((prev) => !prev)}>
          <Plus size={14} aria-hidden="true" /> {t('Nạp tài liệu vào RAG', 'Index RAG document')}
        </Button>
      </div>

      {indexOpen ? (
        <Card className="p-4">
          <form onSubmit={handleIndexDoc} className="grid gap-3">
            <Field label={t('Tiêu đề tài liệu / Quy trình SOP', 'Document or SOP title')} required>
              <input
                className={inputClassName}
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder={t('vd: Quy trình vận hành chuẩn trạm bơm', 'e.g. Pump station operating SOP')}
                required
              />
            </Field>
            <Field label={t('Nội dung kiến thức', 'Knowledge content')} required>
              <textarea
                rows={4}
                className={inputClassName}
                value={docText}
                onChange={(e) => setDocText(e.target.value)}
                placeholder={t('Dán nội dung SOP, công điện hoặc quy định nội bộ...', 'Paste SOP, directive or policy text...')}
                required
              />
            </Field>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setIndexOpen(false)}>
                {t('Đóng', 'Close')}
              </Button>
              <Button variant="primary" type="submit" disabled={indexBusy || !docTitle.trim() || !docText.trim()}>
                {indexBusy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Database size={14} aria-hidden="true" />}
                {t('Lập chỉ mục RAG', 'Index to RAG')}
              </Button>
            </div>
          </form>
        </Card>
      ) : null}

      <form onSubmit={ask} className="flex flex-wrap items-center gap-2" id="rag-form">
        <input
          id="rag-question"
          className={`${inputClassName} min-w-0 flex-1`}
          placeholder={t('Đặt câu hỏi về workspace, dataset hoặc tệp tin…', 'Ask a question about accessible workspace, datasets or files…')}
          aria-label={uiCopy("Question")}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
        />
        <Button variant="primary" type="submit" disabled={busy || !question.trim()}>
          {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Sparkles size={16} aria-hidden="true" />} {" "}{uiCopy("Ask")}
        </Button>
      </form>

      {/* Suggested quick prompts */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-medium text-dx-muted">{t('Gợi ý nhanh:', 'Suggested:')}</span>
        {suggestedPrompts.map((prompt) => (
          <button
            key={prompt}
            type="button"
            onClick={() => {
              setQuestion(prompt);
              void runQuery(prompt);
            }}
            className="rounded-full border border-dx-line bg-dx-surface px-2.5 py-1 text-[11px] text-dx-muted hover:border-indigo-300 hover:text-indigo-700 dark:hover:text-indigo-300"
          >
            {prompt}
          </button>
        ))}
      </div>

      <div className="rounded-2xl border border-dx-line bg-dx-surface p-5 shadow-sm" aria-live="polite">
        {error ? (
          <p role="alert" className="text-sm font-medium text-red-700 dark:text-red-300">{error}</p>
        ) : busy ? (
          <p className="text-sm text-dx-muted">{t('Đang truy xuất nguồn dữ liệu khả dụng…', 'Retrieving accessible sources…')}</p>
        ) : answer ? (
          <>
            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-dx-muted">{uiCopy("Answer")}</p>
            <h3 className="mt-0.5 text-lg font-semibold tracking-tight text-dx-fg">
              {answer.noAnswer ? 'No grounded answer' : !answer.citations?.length || answer.grounded === false ? 'Conversational answer without sources' : `Confidence ${Math.round((answer.confidence || 0) * 100)}%`}
            </h3>
            <p className="mt-2 leading-7 text-dx-fg [overflow-wrap:anywhere]">{answer.answer}</p>
            {!!answer.citations?.length && answer.grounded !== false && answer.generator ? (
              <p className="mt-2 text-xs text-dx-muted" data-testid="rag-provenance">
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
          <p className="text-sm text-dx-muted">
            {t('Câu trả lời kèm trích dẫn đánh số sẽ hiển thị tại đây.', 'Answers will appear here with numbered citations.')}
          </p>
        )}
      </div>

      {/* Indexed Knowledge Sources */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-dx-fg">
            <Database size={14} className="text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
            {t('Kho tài liệu đã lập chỉ mục RAG', 'Indexed RAG documents')} ({allDocs.length}
            {allDocs.length > 30 ? t(`, đang hiển thị 30`, `, showing 30`) : ''})
          </p>
          <a
            href={
              typeof window !== 'undefined' && window.location.pathname.startsWith('/workspace')
                ? '?section=ocr'
                : '/admin/modules#ocr'
            }
            className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
          >
            {t('Nạp thêm từ OCR →', 'Import more from OCR →')}
          </a>
        </div>
        {docsQuery.isLoading ? (
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : docsQuery.isError ? (
          <div className="mt-3">
            <EmptyState
              title={t('Không tải được danh sách tài liệu RAG', 'RAG documents could not be loaded')}
              message={formatApiError(docsQuery.error, t('Kiểm tra kết nối và thử lại.', 'Check your connection and retry.'))}
              action={<Button type="button" variant="primary" onClick={() => void docsQuery.refetch()}>{uiCopy("Retry")}</Button>}
            />
          </div>
        ) : docs.length === 0 ? (
          <p className="mt-2 text-xs text-dx-muted">
            {t(
              'Chưa có tài liệu nào trong chỉ mục RAG của không gian hiện tại. Nạp từ tab OCR hoặc bấm “Nạp tài liệu vào RAG”.',
              'No documents are indexed in this workspace yet. Add one from the OCR tab or click “Index RAG document”.',
            )}
          </p>
        ) : (
          <ul className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {docs.map((doc) => (
              <li
                key={doc.id}
                className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-dx-line bg-dx-subtle/40 px-3 py-2 text-xs"
              >
                <span className="flex min-w-0 flex-1 basis-40 items-center gap-1.5 font-medium text-dx-fg">
                  <FileText size={13} className="shrink-0 text-indigo-500" aria-hidden="true" />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{doc.title}</span>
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
        <p role="alert" className="text-xs text-red-700 dark:text-red-300">
          {uiCopy("Usage could not be loaded:")}{" "} {(usage.error as Error)?.message}{' '}
          <button type="button" className="font-semibold underline" onClick={() => void usage.refetch()}>{uiCopy("Retry")}</button>
        </p>
      ) : (
        <p className="text-xs text-dx-muted">
          {stats.queries || 0} {" "}{uiCopy("queries · $")}{Number(stats.costUsd || 0).toFixed(6)} {" "}{uiCopy("metered ·")}{" "} {stats.noAnswer || 0} {" "}{uiCopy("no-answer paths")}
        </p>
      )}
    </section>
  );
}
