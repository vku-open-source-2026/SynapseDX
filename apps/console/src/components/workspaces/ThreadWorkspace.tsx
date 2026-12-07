// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Bookmark, Flag, Image, Link2, LockKeyhole, MessageSquare, Pin, Plus, Search, ShieldCheck, ThumbsUp } from 'lucide-react';
import { useAdminLang, useAdminT } from '../../lib/i18n-context';
import { formatApiError } from '../../lib/httpClient';
import { useAuthStore } from '../../stores/authStore';
import {
  discussionLink, REPORT_REASONS, threadsApi, type Discussion, type DiscussionComment, type DiscussionReport,
  type ThreadAccess, type ThreadApp, type ThreadImage, type ThreadTag,
} from '../../lib/threadsApi';
import { Button, Card, EmptyState, Pill, Skeleton } from '../ui';
import { Modal } from '../Modal';
import { InboxModule } from '../../pages/admin/modules/InboxModule';
import { CommentComposer, ParaThreadPicker, THREAD_FIELD, THREAD_TYPE_LIST, ThreadComposer, useThreadLabels } from './ThreadComposer';

function DateLabel({ value }: { value: string }) {
  const locale = useAdminLang();
  return <time dateTime={value} className="text-xs text-dx-muted">{new Date(value).toLocaleString(locale === 'vi' ? 'vi-VN' : 'en-GB', {
    dateStyle: 'medium', timeStyle: 'short',
  })}</time>;
}

function ProtectedImage({ path, alt, className }: { path: string; alt: string; className: string }) {
  const t = useAdminT();
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let local = '';
    setUrl('');
    setFailed(false);
    threadsApi.media(path, controller.signal).then(blob => {
      if (controller.signal.aborted) return;
      local = URL.createObjectURL(blob);
      setUrl(local);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => {
      controller.abort();
      if (local) URL.revokeObjectURL(local);
    };
  }, [path]);
  if (failed) return <span className="grid min-h-20 place-items-center bg-dx-subtle p-2 text-xs text-dx-muted">{t('Ảnh không khả dụng', 'Image unavailable')}</span>;
  if (!url) return <Skeleton className={className || 'min-h-20 w-full'} />;
  return <img src={url} alt={alt} className={className} />;
}

function Gallery({ images, title, compact = false }: { images: ThreadImage[]; title: string; compact?: boolean }) {
  const t = useAdminT();
  const [selected, setSelected] = useState<number>();
  if (!images.length) return null;
  const image = selected !== undefined ? images[selected] : undefined;
  return <>
    <div className={`grid max-w-xl gap-2 ${images.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
      {images.slice(0, compact ? 2 : undefined).map((item, index) => (
        <button type="button" key={item.id} onClick={() => setSelected(index)} aria-label={t('Mở ảnh', 'Open image') + ' ' + (index + 1)}
          className="overflow-hidden rounded-xl border border-dx-line bg-dx-subtle">
          <ProtectedImage path={item.thumbnail} alt={title + ' · ' + (index + 1)} className={`w-full object-cover ${compact ? 'aspect-video max-h-40' : 'aspect-video max-h-64'}`} />
        </button>
      ))}
    </div>
    <Modal title={title} open={!!image} onClose={() => setSelected(undefined)} wide>
      {image && <ProtectedImage path={image.path} alt={title} className="mx-auto max-h-[65dvh] max-w-full rounded-lg object-contain" />}
      {images.length > 1 && selected !== undefined && (
        <div className="mt-3 flex items-center justify-center gap-2">
          <Button disabled={!selected} onClick={() => setSelected(selected - 1)}>{t('Ảnh trước', 'Previous image')}</Button>
          <span className="text-sm text-dx-muted">{selected + 1} / {images.length}</span>
          <Button disabled={selected >= images.length - 1} onClick={() => setSelected(selected + 1)}>{t('Ảnh sau', 'Next image')}</Button>
        </div>
      )}
    </Modal>
  </>;
}

function ThreadBadges({ item, tags }: { item: Discussion; tags: ThreadTag[] }) {
  const t = useAdminT(), language = useAdminLang(), labels = useThreadLabels();
  return <div className="flex flex-wrap gap-1.5">
    <Pill>{labels[item.type]}</Pill>
    {item.pinned && <Pill><Pin size={11} className="mr-1" />{t('Đã ghim', 'Pinned')}</Pill>}
    {item.resolved && <Pill tone="ok">{t('Đã giải quyết', 'Resolved')}</Pill>}
    {item.locked && <Pill tone="warn"><LockKeyhole size={11} className="mr-1" />{t('Đã khóa bình luận', 'Comments locked')}</Pill>}
    {item.tags.map(id => <Pill key={id}>{tags.find(tag => tag.id === id)?.[language] || id}</Pill>)}
  </div>;
}

function ReportComposer({ product, threadId, commentId, onDone }: {
  product: ThreadApp; threadId: string; commentId?: string; onDone: () => void;
}) {
  const t = useAdminT();
  const [reason, setReason] = useState<string>('spam');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const reasonLabels = {
    spam: 'Spam', abuse: t('Quấy rối', 'Harassment'), privacy: t('Lộ dữ liệu', 'Privacy'),
    'off-topic': t('Lạc đề', 'Off-topic'), other: t('Khác', 'Other'),
  };
  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true); setError('');
    try { await threadsApi.report(product, threadId, { reason, note, commentId }); onDone(); }
    catch (error) { setError(formatApiError(error)); }
    finally { setPending(false); }
  }
  return <form className="space-y-3" onSubmit={submit}>
    <label className="block text-sm font-semibold">{t('Lý do', 'Reason')}
      <select className={THREAD_FIELD} value={reason} onChange={event => setReason(event.target.value)}>
        {REPORT_REASONS.map(value => <option key={value} value={value}>{reasonLabels[value]}</option>)}
      </select>
    </label>
    <label className="block text-sm font-semibold">{t('Ghi chú', 'Note')}
      <textarea className={THREAD_FIELD} rows={3} maxLength={500} value={note} onChange={event => setNote(event.target.value)} />
    </label>
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    <Button type="submit" variant="primary" disabled={pending}>{t('Gửi báo cáo', 'Send report')}</Button>
  </form>;
}

type Review = { id: string; version: number; title: string; commentId?: string; reportId?: string; actions: string[] };

function ModerationForm({ product, item, onDone }: { product: ThreadApp; item: Review; onDone: (action: string) => void }) {
  const t = useAdminT();
  const [action, setAction] = useState(item.actions[0]);
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const labels: Record<string, string> = {
    hide: t('Ẩn nội dung', 'Hide content'), restore: t('Khôi phục', 'Restore'),
    lock: t('Khóa bình luận', 'Lock comments'), unlock: t('Mở bình luận', 'Unlock comments'),
    pin: t('Ghim bài', 'Pin post'), unpin: t('Bỏ ghim', 'Unpin'),
    dismiss: t('Đóng báo cáo', 'Dismiss report'),
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(''); setPending(true);
    try { await threadsApi.moderate(product, item.id, { action, reason, version: item.version, commentId: item.commentId, reportId: item.reportId }); onDone(action); }
    catch (error) { setError(formatApiError(error)); }
    finally { setPending(false); }
  }
  return <form className="space-y-3" onSubmit={submit}>
    <p className="break-words text-sm text-dx-muted">{item.title}</p>
    <label className="block text-sm font-semibold">{t('Thao tác', 'Action')}
      <select className={THREAD_FIELD} value={action} onChange={event => setAction(event.target.value)}>
        {item.actions.map(value => <option key={value} value={value}>{labels[value]}</option>)}
      </select>
    </label>
    <label className="block text-sm font-semibold">{t('Lý do', 'Reason')}
      <textarea required={action === 'hide' || action === 'restore'} maxLength={500} className={THREAD_FIELD} rows={3}
        value={reason} onChange={event => setReason(event.target.value)} />
    </label>
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    <Button type="submit" variant="primary" disabled={pending}>{t('Lưu quyết định', 'Save decision')}</Button>
  </form>;
}

function TagEditor({ tag, product, onDone }: { tag: ThreadTag; product: ThreadApp; onDone: () => void }) {
  const t = useAdminT();
  const [draft, setDraft] = useState(tag);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(''); setPending(true);
    try { await threadsApi.updateTag(product, draft); onDone(); }
    catch (error) { setError(formatApiError(error)); }
    finally { setPending(false); }
  }
  return <form onSubmit={submit} className="flex flex-wrap items-end gap-2 rounded-xl border border-dx-line p-3">
    <label className="min-w-28 flex-1 text-xs">{t('Tiếng Việt', 'Vietnamese')}
      <input required maxLength={40} className={THREAD_FIELD} value={draft.vi} onChange={event => setDraft({ ...draft, vi: event.target.value })} />
    </label>
    <label className="min-w-28 flex-1 text-xs">{t('Tiếng Anh', 'English')}
      <input required maxLength={40} className={THREAD_FIELD} value={draft.en} onChange={event => setDraft({ ...draft, en: event.target.value })} />
    </label>
    <label className="flex min-h-9 items-center gap-1 text-sm">
      <input type="checkbox" checked={!draft.disabled} onChange={event => setDraft({ ...draft, disabled: !event.target.checked })} />
      {t('Đang dùng', 'Enabled')}
    </label>
    <Button type="submit" disabled={pending}>{t('Lưu', 'Save')}</Button>
    {error && <p role="alert" className="w-full text-xs text-red-600">{error}</p>}
  </form>;
}

function ReviewQueue({ scope, product, access }: { scope: string; product: ThreadApp; access: ThreadAccess }) {
  const t = useAdminT();
  const client = useQueryClient();
  const [status, setStatus] = useState('open');
  const [review, setReview] = useState<Review>();
  const queue = useInfiniteQuery({
    queryKey: ['threads', scope, product, 'reports', status], initialPageParam: '',
    queryFn: ({ pageParam }) => threadsApi.reports(product, status, pageParam),
    getNextPageParam: page => page.nextCursor || undefined,
  });
  function open(report: DiscussionReport) {
    if (report.targetVersion === undefined) return;
    setReview({ id: report.threadId, version: report.targetVersion, title: report.title || report.threadId,
      commentId: report.commentId, reportId: report.id,
      actions: status === 'resolved' ? ['restore'] : report.targetStatus === 'hidden' ? ['restore', 'dismiss'] : report.targetStatus === 'deleted' ? ['dismiss'] : ['hide', 'dismiss'] });
  }
  const reports = queue.data?.pages.flatMap(page => page.items) || [];
  const invalidate = () => { void client.invalidateQueries({ queryKey: ['threads', scope, product] }); };
  return <section className="space-y-4" aria-label={t('Kiểm duyệt thảo luận', 'Discussion moderation')}>
    <label className="block w-full max-w-xs text-sm font-semibold">{t('Hàng đợi', 'Queue')}
      <select className={THREAD_FIELD} value={status} onChange={event => setStatus(event.target.value)}>
        <option value="open">{t('Chờ xử lý', 'Open')}</option><option value="resolved">{t('Đã xử lý', 'Resolved')}</option>
      </select>
    </label>
    {queue.isLoading && <Skeleton className="h-24" />}
    {queue.isError && <p role="alert" className="text-sm text-red-600">{formatApiError(queue.error)}</p>}
    {queue.isSuccess && !reports.length && <EmptyState title={t('Chưa có báo cáo trong mục này', 'No reports in this queue')} />}
    {reports.map(report => <Card key={report.id} className="space-y-2 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="break-words font-semibold">{report.title || t('Thảo luận không khả dụng', 'Discussion unavailable')}</p>
        <DateLabel value={report.createdAt} />
      </div>
      <p className="whitespace-pre-wrap break-words text-sm text-dx-muted [overflow-wrap:anywhere]">{report.body}</p>
      <ul className="space-y-1 text-sm">{report.reasons.map(reason => (
        <li key={reason.reporter}><Pill>{reason.reason}</Pill> <span className="break-words">{reason.note}</span></li>
      ))}</ul>
      {(status === 'open' || report.targetStatus === 'hidden') && !access.readOnly && <Button onClick={() => open(report)} disabled={report.targetVersion === undefined}>
        <ShieldCheck size={15} />{status === 'open' ? t('Xử lý báo cáo', 'Review report') : t('Khôi phục', 'Restore')}
      </Button>}
    </Card>)}
    {queue.hasNextPage && <Button onClick={() => void queue.fetchNextPage()} disabled={queue.isFetchingNextPage}>{t('Tải thêm', 'Load more')}</Button>}
    {!access.readOnly && <details className="space-y-2 rounded-xl border border-dx-line p-3">
      <summary className="cursor-pointer font-semibold">{t('Quản lý nhãn chủ đề', 'Manage topic labels')}</summary>
      {access.tags.map(tag => <TagEditor key={tag.id} tag={tag} product={product} onDone={invalidate} />)}
    </details>}
    {review && <Modal open title={t('Kiểm duyệt', 'Moderation')} onClose={() => setReview(undefined)}>
      <ModerationForm product={product} item={review} onDone={() => { setReview(undefined); invalidate(); }} />
    </Modal>}
  </section>;
}

function DiscussionDetail({ scope, product, threadId, commentId, access, onOpen }: {
  scope: string; product: ThreadApp; threadId: string; commentId?: string; access: ThreadAccess;
  onOpen: (thread?: string, comment?: string) => void;
}) {
  const t = useAdminT();
  const client = useQueryClient();
  const [dialog, setDialog] = useState<'edit' | 'para' | 'report' | 'delete'>();
  const [reportedComment, setReportedComment] = useState<string>();
  const [review, setReview] = useState<Review>();
  const [replyTo, setReplyTo] = useState<DiscussionComment>();
  const [editing, setEditing] = useState<DiscussionComment>();
  const [deleting, setDeleting] = useState<DiscussionComment>();
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const prefix = ['threads', scope, product];
  const detail = useQuery({ queryKey: [...prefix, 'detail', threadId], queryFn: () => threadsApi.get(product, threadId), retry: false });
  const comments = useInfiniteQuery({
    queryKey: [...prefix, 'comments', threadId], initialPageParam: '',
    queryFn: ({ pageParam }) => threadsApi.comments(product, threadId, pageParam),
    getNextPageParam: page => page.nextCursor || undefined,
    enabled: detail.isSuccess,
  });
  const focused = useQuery({
    queryKey: [...prefix, 'jump', threadId, commentId], queryFn: () => threadsApi.comment(product, threadId, commentId!),
    enabled: Boolean(commentId && detail.isSuccess), retry: false,
  });
  const rows = useMemo(() => {
    const values = [...comments.data?.pages.flatMap(page => page.items) || []];
    for (const row of [focused.data?.parent, focused.data?.item]) {
      if (row && !values.some(item => item.id === row.id)) values.push(row);
    }
    return values.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  }, [comments.data, focused.data]);
  useEffect(() => {
    if (!commentId || !rows.some(row => row.id === commentId)) return;
    const target = document.getElementById('thread-comment-' + commentId);
    target?.scrollIntoView({ block: 'center' });
  }, [commentId, rows]);

  const refresh = () => { void client.invalidateQueries({ queryKey: prefix }); };
  function done(message?: string) {
    setDialog(undefined); setReportedComment(undefined); setReview(undefined); setReplyTo(undefined); setEditing(undefined); setDeleting(undefined);
    setStatus(message || '');
    refresh();
  }
  async function action(run: () => Promise<unknown>, message?: string) {
    setError(''); setBusy(true);
    try { await run(); done(message); }
    catch (error) { setError(formatApiError(error)); }
    finally { setBusy(false); }
  }
  async function copy(comment?: string) {
    setError('');
    try {
      await navigator.clipboard.writeText(new URL(discussionLink(product, threadId, comment), window.location.origin).href);
      setStatus(t('Đã sao chép liên kết', 'Link copied'));
    } catch (error) { setError(formatApiError(error)); }
  }
  if (detail.isLoading) return <Skeleton className="h-44" />;
  const thread = detail.data;
  if (!thread || detail.isError) return <EmptyState title={t('Không thể mở thảo luận này', 'Discussion unavailable')}
    action={<Button onClick={() => onOpen()}>{t('Về danh sách thảo luận', 'Back to discussions')}</Button>} />;
  const canComment = access.canWrite && !thread.locked;
  const parents = new Set(rows.filter(row => !row.parentId).map(row => row.id));
  const grouped = rows.filter(row => !row.parentId || !parents.has(row.parentId)).flatMap(row =>
    [row, ...rows.filter(child => child.parentId === row.id)]);

  return <div className="space-y-4">
    <Button onClick={() => onOpen()}><ArrowLeft size={16} />{t('Thảo luận', 'Discussions')}</Button>
    {!!status && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">{status}</p>}
    {!!error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    <Card className="space-y-4 p-4 sm:p-6">
      <ThreadBadges item={thread} tags={access.tags} />
      <h2 className="text-2xl font-semibold [overflow-wrap:anywhere]">{thread.title}</h2>
      <p className="flex flex-wrap items-center gap-2 text-sm"><strong>{thread.authorName}</strong><DateLabel value={thread.createdAt} /></p>
      <p className="whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]">{thread.body}</p>
      {thread.source && <a className="block text-sm font-semibold text-dx-accent hover:underline"
        href={`/workspace?${new URLSearchParams({ product, section: 'multitask', dataset: thread.source.datasetId, record: thread.source.recordId })}`}>
        {t('Mở hồ sơ liên quan', 'Open related record')} · {thread.source.label || thread.source.recordId}
      </a>}
      <Gallery images={thread.imagePaths} title={thread.title} />
      <div className="flex flex-wrap gap-2 border-t border-dx-line pt-3">
        <Button aria-pressed={thread.markedHelpful} disabled={!access.canWrite || busy} onClick={() =>
          void action(() => threadsApi.helpful(product, thread.id, !thread.markedHelpful))}>
          <ThumbsUp size={16} />{t('Hữu ích', 'Helpful')} {thread.helpful}
        </Button>
        <Button onClick={() => void copy()}><Link2 size={16} />{t('Sao chép liên kết', 'Copy link')}</Button>
        <Button onClick={() => setDialog('para')}><Bookmark size={16} />{t('Tham chiếu PARA', 'PARA references')}</Button>
        {access.canWrite && <Button onClick={() => setDialog('report')}><Flag size={16} />{t('Báo cáo', 'Report')}</Button>}
        {access.canWrite && thread.canEdit && <Button onClick={() => setDialog('edit')}>{t('Sửa bài', 'Edit post')}</Button>}
        {access.canWrite && thread.canEdit && <Button onClick={() => setDialog('delete')}>{t('Xóa bài', 'Delete post')}</Button>}
        {access.canWrite && thread.canEdit && thread.type === 'question' && <Button disabled={busy} onClick={() =>
          void action(() => threadsApi.edit(product, thread.id, { version: thread.version, resolved: !thread.resolved }))}>
          {thread.resolved ? t('Mở lại câu hỏi', 'Reopen question') : t('Đánh dấu đã giải quyết', 'Mark resolved')}
        </Button>}
        {access.canModerate && !access.readOnly && <Button onClick={() => setReview({ id: thread.id, version: thread.version, title: thread.title,
          actions: ['hide', thread.locked ? 'unlock' : 'lock', thread.pinned ? 'unpin' : 'pin'] })}>
          <ShieldCheck size={16} />{t('Kiểm duyệt', 'Moderate')}
        </Button>}
      </div>
    </Card>
    <Card className="space-y-3 p-4 sm:p-6">
      <h3 className="font-semibold">{t('Bình luận', 'Comments')} · {thread.comments}</h3>
      {canComment && <CommentComposer product={product} onSubmit={async (body, mediaIds, key) => {
        await threadsApi.reply(product, threadId, { body, mediaIds }, key); refresh();
      }} />}
      {thread.locked && <p className="text-sm text-dx-muted">{t('Thread đã khóa bình luận.', 'Comments are locked.')}</p>}
      {comments.isLoading && <Skeleton className="h-16" />}
      {comments.isError && <p role="alert" className="text-sm text-red-600">{formatApiError(comments.error)}</p>}
      {focused.isError && <p role="status" className="text-sm text-dx-muted">{t('Bình luận trong liên kết hiện không khả dụng.', 'The linked comment is unavailable.')}</p>}
      {grouped.map(row => <article key={row.id} id={'thread-comment-' + row.id}
        className={`scroll-mt-24 rounded-xl border p-3 ${row.parentId ? 'ml-3 sm:ml-6' : ''} ${row.id === commentId ? 'border-dx-accent' : 'border-dx-line'}`}>
        {row.status === 'deleted' ? <p className="text-sm text-dx-muted">{t('Bình luận đã được xóa.', 'Comment deleted.')}</p> : (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm"><strong>{row.authorName}</strong><DateLabel value={row.createdAt} />
              {thread.resolvedCommentId === row.id && <Pill tone="ok">{t('Câu trả lời đã chọn', 'Accepted answer')}</Pill>}</div>
            <p className="my-2 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{row.body}</p>
            <Gallery images={row.imagePaths} title={t('Ảnh bình luận', 'Comment images')} compact />
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Button className="px-2 py-1" onClick={() => void copy(row.id)}><Link2 size={14} />{t('Liên kết', 'Link')}</Button>
              {canComment && !row.parentId && <Button className="px-2 py-1" onClick={() => setReplyTo(row)}>{t('Trả lời', 'Reply')}</Button>}
              {access.canWrite && <Button className="px-2 py-1" onClick={() => { setReportedComment(row.id); setDialog('report'); }}>{t('Báo cáo', 'Report')}</Button>}
              {canComment && row.canEdit && <Button className="px-2 py-1" onClick={() => setEditing(row)}>{t('Sửa', 'Edit')}</Button>}
              {access.canWrite && row.canEdit && <Button className="px-2 py-1" onClick={() => setDeleting(row)}>{t('Xóa', 'Delete')}</Button>}
              {access.canWrite && thread.canEdit && thread.type === 'question' && thread.resolvedCommentId !== row.id && (
                <Button className="px-2 py-1" disabled={busy} onClick={() => void action(() => threadsApi.edit(product, thread.id,
                  { version: thread.version, resolved: true, commentId: row.id }))}>{t('Chọn câu trả lời', 'Accept answer')}</Button>
              )}
              {access.canModerate && !access.readOnly && <Button className="px-2 py-1" onClick={() =>
                setReview({ id: thread.id, commentId: row.id, title: row.authorName || '', version: row.version, actions: ['hide'] })}>
                <ShieldCheck size={14} />{t('Kiểm duyệt', 'Moderate')}</Button>}
            </div>
          </>
        )}
        {replyTo?.id === row.id && <div className="mt-3"><CommentComposer product={product} onCancel={() => setReplyTo(undefined)}
          description={t('Trả lời', 'Reply to') + ' ' + row.authorName} onSubmit={async (body, mediaIds, key) => {
            await threadsApi.reply(product, thread.id, { body, mediaIds, parentId: row.id }, key); done();
          }} /></div>}
        {editing?.id === row.id && <div className="mt-3"><CommentComposer product={product} initialBody={row.body}
          initialImages={row.imagePaths.map(image => image.id)} onCancel={() => setEditing(undefined)}
          onSubmit={async (body, mediaIds) => {
            await threadsApi.editComment(product, thread.id, row.id, { body, mediaIds, version: row.version }); done();
          }} /></div>}
      </article>)}
      {comments.hasNextPage && <Button disabled={comments.isFetchingNextPage} onClick={() => void comments.fetchNextPage()}>{t('Tải thêm bình luận', 'Load more comments')}</Button>}
    </Card>
    {dialog === 'edit' && <Modal open title={t('Sửa bài', 'Edit post')} onClose={() => setDialog(undefined)}>
      <ThreadComposer product={product} access={access} initial={thread} onCancel={() => setDialog(undefined)}
        onSubmit={async draft => { await threadsApi.edit(product, thread.id, { ...draft, version: thread.version }); done(); }} />
    </Modal>}
    {dialog === 'para' && <Modal open title={t('Thêm vào PARA', 'Add to PARA')} onClose={() => setDialog(undefined)}>
      <ParaThreadPicker product={product} threadId={thread.id} canWrite={access.canWrite} onClose={() => done(t('Đã thêm tham chiếu vào PARA', 'Reference added to PARA'))} />
    </Modal>}
    {dialog === 'report' && <Modal open title={t('Báo cáo nội dung', 'Report content')} onClose={() => done()}>
      <ReportComposer product={product} threadId={thread.id} commentId={reportedComment}
        onDone={() => done(t('Đã gửi báo cáo', 'Report submitted'))} />
    </Modal>}
    {(dialog === 'delete' || deleting) && <Modal open title={deleting ? t('Xóa bình luận', 'Delete comment') : t('Xóa bài', 'Delete post')}
      onClose={() => { setDialog(undefined); setDeleting(undefined); }}>
      <p className="mb-3 text-sm text-dx-muted">{t('Nội dung sẽ được gỡ khỏi thảo luận.', 'This content will be removed from the discussion.')}</p>
      {!!error && <p role="alert" className="mb-2 text-sm text-red-600">{error}</p>}
      <Button variant="danger" disabled={busy} onClick={() => void action(async () => {
        if (deleting) await threadsApi.removeComment(product, thread.id, deleting.id, deleting.version);
        else { await threadsApi.remove(product, thread.id, thread.version); onOpen(); }
      })}>{t('Xác nhận xóa', 'Confirm deletion')}</Button>
    </Modal>}
    {review && <Modal open title={t('Kiểm duyệt', 'Moderation')} onClose={() => setReview(undefined)}>
      <ModerationForm product={product} item={review} onDone={action => { if (!review.commentId && action === 'hide') onOpen(); done(); }} />
    </Modal>}
  </div>;
}

export function ThreadWorkspace({ product, threadId, commentId, onOpen }: {
  product: ThreadApp; threadId?: string; commentId?: string; onOpen: (thread?: string, comment?: string) => void;
}) {
  const t = useAdminT(), lang = useAdminLang(), labels = useThreadLabels();
  const scope = useAuthStore(state => state.session?.obtainedAt) || '';
  const client = useQueryClient();
  const [q, setQ] = useState('');
  const [applied, setApplied] = useState('');
  const [type, setType] = useState('');
  const [tag, setTag] = useState('');
  const [sort, setSort] = useState('new');
  const [compose, setCompose] = useState(false);
  const [tab, setTab] = useState<'feed' | 'moderation' | 'inbox'>('feed');
  const moderation = tab === 'moderation';
  const access = useQuery({ queryKey: ['threads', scope, product, 'access'], queryFn: () => threadsApi.access(product), retry: false });
  const list = useInfiniteQuery({
    queryKey: ['threads', scope, product, 'feed', sort, type, tag, applied], initialPageParam: '',
    queryFn: ({ pageParam }) => threadsApi.list(product, { sort, type: type || undefined, tag: tag || undefined, q: applied || undefined }, pageParam),
    getNextPageParam: page => page.nextCursor || undefined, enabled: access.isSuccess && !threadId && tab === 'feed',
  });
  const items = [...new Map(list.data?.pages.flatMap(page => page.items).map(item => [item.id, item])).values()];
  if (access.isLoading) return <Skeleton className="h-48" />;
  if (!access.data) return <EmptyState icon={<LockKeyhole />} title={t('Thảo luận không khả dụng', 'Discussion unavailable')}
    message={t('Vui lòng liên hệ quản trị viên tổ chức.', 'Please contact your organization admin.')} />;
  if (threadId) return <DiscussionDetail key={threadId} scope={scope} product={product} threadId={threadId} commentId={commentId}
    access={access.data} onOpen={onOpen} />;
  const permissions = access.data;
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-xl font-semibold">{moderation ? t('Kiểm duyệt thảo luận', 'Discussion moderation') : t('Thảo luận', 'Discussions')}</h2>
        <p className="text-sm text-dx-muted">{product === 'city' ? 'SynapseCity' : 'SynapseCity SOS'}</p></div>
      <div className="flex flex-wrap gap-2">
        {tab !== 'feed' && <Button onClick={() => setTab('feed')}>{t('Về bảng tin', 'Back to feed')}</Button>}
        {tab !== 'inbox' && <Button onClick={() => setTab('inbox')}>{t('Thông báo', 'Notifications')}</Button>}
        {access.data.canModerate && !moderation && <Button onClick={() => setTab('moderation')}>
          <ShieldCheck size={16} />{t('Kiểm duyệt', 'Moderation')}
        </Button>}
        {access.data.canWrite && tab === 'feed' && <Button variant="primary" onClick={() => setCompose(true)}><Plus size={16} />{t('Viết bài', 'New post')}</Button>}
      </div>
    </div>
    {moderation && access.data.canModerate ? <ReviewQueue scope={scope} product={product} access={access.data} /> : tab === 'inbox' ? <InboxModule product={product} module="threads" /> : <>
      {access.data.readOnly && <p role="status" className="rounded-xl bg-dx-subtle p-3 text-sm">{t('Workspace đang ở chế độ chỉ đọc.', 'Workspace is read-only.')}</p>}
      <Card className="space-y-3 p-3 sm:p-4">
        <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); setApplied(q.trim()); }}>
          <label className="min-w-40 flex-1 text-sm">{t('Tìm theo tiêu đề', 'Search by title')}
            <input className={THREAD_FIELD} type="search" maxLength={120} value={q} onChange={event => setQ(event.target.value)} />
          </label>
          <Button type="submit"><Search size={16} />{t('Tìm', 'Search')}</Button>
          <label className="max-w-full text-sm">{t('Loại bài', 'Post type')}
            <select className={THREAD_FIELD} value={type} onChange={event => setType(event.target.value)}>
              <option value="">{t('Tất cả loại', 'All types')}</option>
              {THREAD_TYPE_LIST.map(value => <option value={value} key={value}>{labels[value]}</option>)}
            </select>
          </label>
          <label className="max-w-full text-sm">{t('Chủ đề', 'Topic')}
            <select className={THREAD_FIELD} value={tag} onChange={event => setTag(event.target.value)}>
              <option value="">{t('Tất cả chủ đề', 'All topics')}</option>
              {access.data.tags.map(value => <option value={value.id} key={value.id}>{value[lang]}</option>)}
            </select>
          </label>
        </form>
        <div className="flex flex-wrap gap-2">
          <Button aria-pressed={sort === 'new'} variant={sort === 'new' ? 'primary' : 'ghost'} onClick={() => setSort('new')}>{t('Mới đăng', 'Newest')}</Button>
          <Button aria-pressed={sort === 'activity'} variant={sort === 'activity' ? 'primary' : 'ghost'} onClick={() => setSort('activity')}>{t('Có cập nhật', 'Recently active')}</Button>
          <Button onClick={() => void list.refetch()} disabled={list.isFetching}>{t('Làm mới bài đăng', 'Refresh posts')}</Button>
        </div>
      </Card>
      {list.isLoading && <Skeleton className="h-32" />}
      {list.isError && <p role="alert" className="text-sm text-red-600">{formatApiError(list.error)}</p>}
      {list.isSuccess && !items.length && <EmptyState icon={<MessageSquare />} title={t('Chưa có bài thảo luận', 'No discussions yet')} />}
      {items.map(item => <Card key={item.id} className="space-y-2 p-4 sm:p-5">
        <ThreadBadges item={item} tags={access.data.tags} />
        <a className="block text-lg font-semibold text-dx-fg hover:text-dx-accent [overflow-wrap:anywhere]"
          href={discussionLink(product, item.id)} onClick={event => {
            if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
              event.preventDefault(); onOpen(item.id);
            }
          }}>{item.title}</a>
        <p className="flex flex-wrap items-center gap-2 text-xs"><strong>{item.authorName}</strong>
          <DateLabel value={sort === 'activity' ? item.activityAt : item.createdAt} /></p>
        <p className="line-clamp-3 whitespace-pre-wrap text-sm text-dx-muted [overflow-wrap:anywhere]">{item.body}</p>
        <Gallery images={item.imagePaths} title={item.title} compact />
        <p className="flex flex-wrap items-center gap-4 text-xs text-dx-muted">
          <span className="inline-flex items-center gap-1"><MessageSquare size={14} />{item.comments} {t('bình luận', 'comments')}</span>
          <span className="inline-flex items-center gap-1"><ThumbsUp size={14} />{item.helpful} {t('hữu ích', 'helpful')}</span>
          {!!item.imagePaths.length && <span className="inline-flex items-center gap-1"><Image size={14} />{item.imagePaths.length}</span>}
        </p>
      </Card>)}
      {list.hasNextPage && <Button disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{t('Tải thêm', 'Load more')}</Button>}
    </>}
    {compose && <Modal open title={t('Viết bài thảo luận', 'New discussion')} onClose={() => setCompose(false)}>
      <ThreadComposer product={product} access={permissions} onCancel={() => setCompose(false)} onSubmit={async (draft, key) => {
        const created = await threadsApi.create(product, draft, key);
        void client.invalidateQueries({ queryKey: ['threads', scope, product, 'feed'] });
        setCompose(false);
        onOpen(created.id);
      }} />
    </Modal>}
  </div>;
}
