// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Bell, Bookmark, ChevronDown, Flag, FlaskConical, LayoutList, Link2, LockKeyhole, MessageSquare, MoreHorizontal, Pin, Plus, Search, ShieldCheck, SlidersHorizontal, ThumbsUp } from 'lucide-react';
import { useAdminLang, useAdminT } from '../../lib/i18n-context';
import { getThreadSamples, matchesThreadSample } from '../../lib/threadSamples';
import { formatApiError } from '../../lib/httpClient';
import { useAuthStore } from '../../stores/authStore';
import {
  discussionLink, REPORT_REASONS, threadsApi, type Discussion, type DiscussionComment, type DiscussionReport,
  type ThreadAccess, type ThreadApp, type ThreadCommentMatch, type ThreadImage, type ThreadTag,
} from '../../lib/threadsApi';
import { Button, Card, EmptyState, Pill, Skeleton } from '../ui';
import { Modal } from '../Modal';
import { InboxModule } from '../../pages/admin/modules/InboxModule';
import { CommentComposer, ParaThreadPicker, THREAD_FIELD, THREAD_TYPE_LIST, ThreadComposer, useThreadLabels } from './ThreadComposer';

const actionClass = 'inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-dx-muted hover:bg-dx-subtle hover:text-dx-fg focus-visible:outline-2 focus-visible:outline-dx-accent disabled:opacity-60';

function DiscussionOptions({ label, children }: { label: string; children: ReactNode }) {
  return <details className="relative" onClick={event => {
    if (event.target instanceof Element && event.target.closest('button')) event.currentTarget.open = false;
  }}>
    <summary className={`${actionClass} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
      <MoreHorizontal size={17} aria-hidden="true" />{label}
    </summary>
    <div className="relative z-10 mt-1 flex max-w-[80vw] flex-col items-stretch rounded-xl border border-dx-line bg-dx-surface p-1 shadow-lg sm:absolute sm:right-0 sm:min-w-44">
      {children}
    </div>
  </details>;
}

function DiscussionAvatar({ name, small = false }: { name?: string; small?: boolean }) {
  const initials = name?.trim().split(/\s+/).filter(Boolean).slice(-2).map(word => word.at(0)).join('').toUpperCase() || '?';
  const colors = [
    'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200',
    'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-200',
    'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  ];
  return <span aria-hidden="true" className={`grid shrink-0 place-items-center rounded-full font-semibold ${small ? 'size-7 text-[10px]' : 'size-10 text-xs'} ${colors[(name?.length ?? 0) % colors.length]}`}>{initials}</span>;
}

function AuthorLine({ name, date }: { name?: string; date: string }) {
  return <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
    <strong className="break-words text-dx-fg">{name}</strong>
    <span aria-hidden="true" className="text-dx-muted">·</span>
    <DateLabel value={date} />
  </div>;
}

function DiscussionImage({ path, alt, className, sample }: { path: string; alt: string; className: string; sample?: boolean }) {
  return sample
    ? <img src={path} alt={alt} className={className} loading="lazy" decoding="async" />
    : <ProtectedImage path={path} alt={alt} className={className} />;
}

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

function Gallery({ images, title, compact = false, sample }: { images: ThreadImage[]; title: string; compact?: boolean; sample?: boolean }) {
  const t = useAdminT();
  const [selected, setSelected] = useState<number>();
  if (!images.length) return null;
  const image = selected !== undefined ? images[selected] : undefined;
  return <>
    <div className={`grid max-w-xl gap-2 ${images.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
      {images.slice(0, compact ? 2 : undefined).map((item, index) => (
        <button type="button" key={item.id} onClick={() => setSelected(index)} aria-label={t('Mở ảnh', 'Open image') + ' ' + (index + 1)}
          className="overflow-hidden rounded-xl border border-dx-line bg-dx-subtle">
          <DiscussionImage sample={sample} path={item.thumbnail} alt={title + ' · ' + (index + 1)} className={`w-full object-cover ${compact ? 'aspect-video max-h-40' : 'aspect-video max-h-64'}`} />
        </button>
      ))}
    </div>
    <Modal title={title} open={!!image} onClose={() => setSelected(undefined)} wide>
      {image && <DiscussionImage sample={sample} path={image.path} alt={title} className="mx-auto max-h-[65dvh] max-w-full rounded-lg object-contain" />}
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
    {item.sample && <Pill>{t('Dữ liệu mẫu', 'Sample data')}</Pill>}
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

function DiscussionDetail({ scope, product, threadId, commentId, access, onOpen, sample }: {
  scope: string; product: ThreadApp; threadId: string; commentId?: string; access: ThreadAccess;
  sample?: { post?: Discussion; comments: DiscussionComment[] };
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
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const commentArea = useRef<HTMLDivElement>(null);
  const prefix = ['threads', scope, product];
  const detail = useQuery({ queryKey: [...prefix, 'detail', threadId], queryFn: () => threadsApi.get(product, threadId), enabled: !sample, retry: false });
  const comments = useInfiniteQuery({
    queryKey: [...prefix, 'comments', threadId], initialPageParam: '',
    queryFn: ({ pageParam }) => threadsApi.comments(product, threadId, pageParam),
    getNextPageParam: page => page.nextCursor || undefined,
    enabled: !sample && detail.isSuccess,
  });
  const focused = useQuery({
    queryKey: [...prefix, 'jump', threadId, commentId], queryFn: () => threadsApi.comment(product, threadId, commentId!),
    enabled: !sample && Boolean(commentId && detail.isSuccess), retry: false,
  });
  const rows = useMemo(() => {
    if (sample) return sample.comments;
    const values = [...comments.data?.pages.flatMap(page => page.items) || []];
    for (const row of [focused.data?.parent, focused.data?.item]) {
      if (row && !values.some(item => item.id === row.id)) values.push(row);
    }
    return values.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  }, [comments.data, focused.data, sample]);
  useEffect(() => {
    if (!commentId || !rows.some(row => row.id === commentId)) return;
    const frame = requestAnimationFrame(() => document.getElementById('thread-comment-' + commentId)?.scrollIntoView({ block: 'center' }));
    return () => cancelAnimationFrame(frame);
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
      await navigator.clipboard.writeText(new URL(discussionLink(product, threadId, comment, !!sample), window.location.origin).href);
      setStatus(t('Đã sao chép liên kết', 'Link copied'));
    } catch (error) { setError(formatApiError(error)); }
  }
  if (detail.isLoading) return <Skeleton className="h-44" />;
  const thread = sample ? sample.post : detail.data;
  if (!thread || (!sample && detail.isError)) return <EmptyState title={t('Không thể mở thảo luận này', 'Discussion unavailable')}
    action={<Button onClick={() => onOpen()}>{t('Về danh sách thảo luận', 'Back to discussions')}</Button>} />;
  const canComment = access.canWrite && !thread.locked;
  const children = new Map<string, DiscussionComment[]>();
  for (const row of rows) {
    if (row.parentId) children.set(row.parentId, [...children.get(row.parentId) ?? [], row]);
  }
  const ids = new Set(rows.map(row => row.id));
  const activeParent = rows.find(row => row.id === commentId)?.parentId;
  const isCollapsed = (id: string) => collapsed.includes(id) && id !== activeParent;
  const grouped = rows.filter(row => !row.parentId || !ids.has(row.parentId))
    .flatMap(row => [row, ...(isCollapsed(row.id) ? [] : children.get(row.id) || [])]);

  return <div className="space-y-4">
    <Button className="min-h-11" variant="ghost" onClick={() => onOpen()}><ArrowLeft size={16} />{t('Thảo luận', 'Discussions')}</Button>
    {!!status && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">{status}</p>}
    {!!error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    <article className="space-y-4 rounded-xl border border-dx-line bg-dx-surface p-4 sm:p-6">
      <div className="flex items-center gap-3"><DiscussionAvatar name={thread.authorName} />
        <AuthorLine name={thread.authorName} date={thread.createdAt} /></div>
      <div className="space-y-2">
        <ThreadBadges item={thread} tags={access.tags} />
        <h2 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-3xl">{thread.title}</h2>
      </div>
      <p className="whitespace-pre-wrap text-base leading-relaxed [overflow-wrap:anywhere]">{thread.body}</p>
      {thread.source && <a className="block text-sm font-semibold text-dx-accent hover:underline"
        href={`/workspace?${new URLSearchParams({ product, section: 'multitask', dataset: thread.source.datasetId, record: thread.source.recordId })}`}>
        {t('Mở hồ sơ liên quan', 'Open related record')} · {thread.source.label || thread.source.recordId}
      </a>}
      <Gallery sample={!!sample} images={thread.imagePaths} title={thread.title} />
      <div className="flex flex-wrap items-center gap-1 border-t border-dx-line pt-2">
        <button type="button" className={actionClass} onClick={() => {
          commentArea.current?.scrollIntoView({ block: 'start' });
          (canComment ? commentArea.current?.querySelector('textarea') : commentArea.current)?.focus({ preventScroll: true });
        }}><MessageSquare size={16} />{thread.comments} {t('bình luận', 'comments')}</button>
        <Button className="min-h-11" variant="ghost" aria-pressed={thread.markedHelpful} disabled={!access.canWrite || busy} onClick={() =>
          void action(() => threadsApi.helpful(product, thread.id, !thread.markedHelpful))}>
          <ThumbsUp size={16} />{t('Hữu ích', 'Helpful')} {thread.helpful}
        </Button>
        <Button className="min-h-11" variant="ghost" onClick={() => void copy()}><Link2 size={16} />{t('Sao chép liên kết', 'Copy link')}</Button>
        {!sample && <Button className="min-h-11" variant="ghost" onClick={() => setDialog('para')}><Bookmark size={16} />{t('Tham chiếu PARA', 'PARA references')}</Button>}
        {access.canWrite && <DiscussionOptions label={t('Tùy chọn', 'Options')}>
          <Button variant="ghost" onClick={() => setDialog('report')}><Flag size={16} />{t('Báo cáo', 'Report')}</Button>
          {thread.canEdit && <Button variant="ghost" onClick={() => setDialog('edit')}>{t('Sửa bài', 'Edit post')}</Button>}
          {thread.canEdit && <Button variant="ghost" onClick={() => setDialog('delete')}>{t('Xóa bài', 'Delete post')}</Button>}
          {thread.canEdit && thread.type === 'question' && <Button variant="ghost" disabled={busy} onClick={() =>
            void action(() => threadsApi.edit(product, thread.id, { version: thread.version, resolved: !thread.resolved }))}>
            {thread.resolved ? t('Mở lại câu hỏi', 'Reopen question') : t('Đánh dấu đã giải quyết', 'Mark resolved')}
          </Button>}
          {access.canModerate && !access.readOnly && <Button variant="ghost" onClick={() => setReview({ id: thread.id, version: thread.version, title: thread.title,
            actions: ['hide', thread.locked ? 'unlock' : 'lock', thread.pinned ? 'unpin' : 'pin'] })}>
            <ShieldCheck size={16} />{t('Kiểm duyệt', 'Moderate')}
          </Button>}
        </DiscussionOptions>}
      </div>
    </article>
    <div ref={commentArea} tabIndex={-1} className="scroll-mt-24 space-y-3 rounded-xl border border-dx-line bg-dx-surface p-4 focus-visible:outline-2 focus-visible:outline-dx-accent sm:p-6">
      <h3 className="text-lg font-semibold">{t('Bình luận', 'Comments')} <span className="ml-1 text-sm font-normal text-dx-muted">{thread.comments}</span></h3>
      {canComment && <CommentComposer product={product} onSubmit={async (body, mediaIds, key) => {
        await threadsApi.reply(product, threadId, { body, mediaIds }, key); refresh();
      }} />}
      {thread.locked && <p className="text-sm text-dx-muted">{t('Bài đã khóa bình luận.', 'Comments are locked.')}</p>}
      {comments.isLoading && <Skeleton className="h-16" />}
      {comments.isError && <p role="alert" className="text-sm text-red-600">{formatApiError(comments.error)}</p>}
      {focused.isError && <p role="status" className="text-sm text-dx-muted">{t('Bình luận trong liên kết hiện không khả dụng.', 'The linked comment is unavailable.')}</p>}
      {!thread.comments && !comments.isLoading && !comments.isError && <p className="text-sm text-dx-muted">{t('Chưa có bình luận.', 'No comments yet.')}</p>}
      {grouped.map(row => <article key={row.id} id={'thread-comment-' + row.id}
        className={`min-w-0 scroll-mt-24 px-2 py-2 sm:px-3 ${row.parentId ? 'ml-3 border-l-2 border-dx-line sm:ml-9' : 'border-t border-dx-line'} ${row.id === commentId ? 'rounded-lg bg-dx-accent-soft' : ''}`}>
        {row.status === 'deleted' ? <p className="text-sm text-dx-muted">{t('Bình luận đã được xóa.', 'Comment deleted.')}</p> : (
          <>
            <div className="flex flex-wrap items-center gap-2"><DiscussionAvatar name={row.authorName} small />
              <AuthorLine name={row.authorName} date={row.createdAt} />
              {thread.resolvedCommentId === row.id && <Pill tone="ok">{t('Câu trả lời đã chọn', 'Accepted answer')}</Pill>}</div>
            {row.parentId && !ids.has(row.parentId) && <p className="mt-1 text-xs text-dx-muted">{t('Phản hồi trong cuộc thảo luận', 'Reply in this discussion')}</p>}
            <p className="my-2 whitespace-pre-wrap text-sm leading-relaxed [overflow-wrap:anywhere]">{row.body}</p>
            <Gallery sample={!!sample} images={row.imagePaths} title={t('Ảnh bình luận', 'Comment images')} compact />
            <div className="-ml-2 flex flex-wrap gap-1">
              {canComment && !row.parentId && <button type="button" className={actionClass} onClick={() => setReplyTo(row)}>
                <MessageSquare size={14} aria-hidden="true" />{t('Trả lời', 'Reply')}
              </button>}
              {access.canWrite && thread.canEdit && thread.type === 'question' && thread.resolvedCommentId !== row.id && (
                <button type="button" className={actionClass} disabled={busy} onClick={() => void action(() => threadsApi.edit(product, thread.id,
                  { version: thread.version, resolved: true, commentId: row.id }))}>{t('Chọn câu trả lời', 'Accept answer')}</button>
              )}
              <DiscussionOptions label={t('Tùy chọn bình luận', 'Comment options')}>
                <Button variant="ghost" onClick={() => void copy(row.id)}><Link2 size={14} />{t('Sao chép liên kết', 'Copy link')}</Button>
                {access.canWrite && <Button variant="ghost" onClick={() => { setReportedComment(row.id); setDialog('report'); }}>{t('Báo cáo', 'Report')}</Button>}
                {canComment && row.canEdit && <Button variant="ghost" onClick={() => setEditing(row)}>{t('Sửa', 'Edit')}</Button>}
                {access.canWrite && row.canEdit && <Button variant="ghost" onClick={() => setDeleting(row)}>{t('Xóa', 'Delete')}</Button>}
                {access.canModerate && !access.readOnly && <Button variant="ghost" onClick={() =>
                  setReview({ id: thread.id, commentId: row.id, title: row.authorName || '', version: row.version, actions: ['hide'] })}>
                  <ShieldCheck size={14} />{t('Kiểm duyệt', 'Moderate')}</Button>}
              </DiscussionOptions>
            </div>
          </>
        )}
        {children.has(row.id) && row.id !== activeParent && <button type="button" className={actionClass} aria-expanded={!isCollapsed(row.id)}
          onClick={() => setCollapsed(ids => ids.includes(row.id) ? ids.filter(id => id !== row.id) : [...ids, row.id])}>
          <ChevronDown size={15} className={isCollapsed(row.id) ? '-rotate-90' : ''} aria-hidden="true" />
          {isCollapsed(row.id) ? t(`Hiện ${children.get(row.id)!.length} phản hồi`, `Show ${children.get(row.id)!.length} replies`) : t('Thu gọn phản hồi', 'Collapse replies')}
        </button>}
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
    </div>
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

export function ThreadWorkspace({ product, threadId, commentId, sample = false, onSample, onOpen }: {
  product: ThreadApp; threadId?: string; commentId?: string; sample?: boolean;
  onSample: (show: boolean) => void; onOpen: (thread?: string, comment?: string) => void;
}) {
  const t = useAdminT(), lang = useAdminLang(), labels = useThreadLabels();
  const scope = useAuthStore(state => state.session?.obtainedAt) || '';
  const client = useQueryClient();
  const [q, setQ] = useState('');
  const [applied, setApplied] = useState('');
  const [searchKind, setSearchKind] = useState<'posts' | 'comments'>('posts');
  const [type, setType] = useState('');
  const [tag, setTag] = useState('');
  const [sort, setSort] = useState<'new' | 'activity'>('new');
  const [compact, setCompact] = useState(false);
  const [visibleFilters, setVisibleFilters] = useState(false);
  const [compose, setCompose] = useState(false);
  const [tab, setTab] = useState<'feed' | 'moderation' | 'inbox'>('feed');
  const [sampleHelpful, setSampleHelpful] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<{ message: string; error?: boolean }>();
  const [pendingHelpful, setPendingHelpful] = useState<string>();
  const feedPosition = useRef(0);
  useEffect(() => {
    if (threadId) window.scrollTo(0, 0);
    else if (feedPosition.current) {
      const frame = requestAnimationFrame(() => window.scrollTo(0, feedPosition.current));
      return () => cancelAnimationFrame(frame);
    }
  }, [threadId]);
  const fixtures = useMemo(() => getThreadSamples(product), [product]);
  const activeTab = sample ? 'feed' : tab;
  const searchingComments = Boolean(applied) && searchKind === 'comments';
  const access = useQuery({ queryKey: ['threads', scope, product, 'access'], queryFn: () => threadsApi.access(product), retry: false });
  const list = useInfiniteQuery({
    queryKey: ['threads', scope, product, 'feed', sort, type, tag, applied], initialPageParam: '',
    queryFn: ({ pageParam }) => threadsApi.list(product, { sort, type: type || undefined, tag: tag || undefined, q: applied || undefined }, pageParam),
    getNextPageParam: page => page.nextCursor || undefined, enabled: access.isSuccess && !threadId && activeTab === 'feed' && !sample && !searchingComments,
  });
  const commentResults = useInfiniteQuery({
    queryKey: ['threads', scope, product, 'comment-search', type, tag, applied], initialPageParam: '',
    queryFn: ({ pageParam }) => threadsApi.searchComments(product, { q: applied, type: type || undefined, tag: tag || undefined }, pageParam),
    getNextPageParam: page => page.nextCursor || undefined,
    enabled: access.isSuccess && !threadId && activeTab === 'feed' && !sample && searchingComments,
  });
  const samplePosts = sample ? fixtures.posts.filter(item => (!type || item.type === type) && (!tag || item.tags.includes(tag))) : [];
  const items = sample ? samplePosts
    .filter(item => matchesThreadSample(item.title + ' ' + item.body, applied))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) ||
      (sort === 'new' ? b.createdAt.localeCompare(a.createdAt) : b.activityAt.localeCompare(a.activityAt)))
    : [...new Map(list.data?.pages.flatMap(page => page.items).map(item => [item.id, item])).values()];
  const matches: ThreadCommentMatch[] = sample
    ? samplePosts.flatMap(item => (fixtures.comments[item.id] || [])
      .filter(comment => comment.body && matchesThreadSample(comment.body, applied))
      .map(comment => ({ id: comment.id, threadId: comment.threadId, threadTitle: item.title,
        body: comment.body || '', authorName: comment.authorName || '', createdAt: comment.createdAt })))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    : [...new Map(commentResults.data?.pages.flatMap(page => page.items).map(match => [match.id, match])).values()];
  const activeResults = searchingComments ? commentResults : list;
  const visibleCount = searchingComments ? matches.length : items.length;
  const filterCount = Number(Boolean(tag)) + Number(Boolean(type));
  const productName = product === 'city' ? 'SynapseCity' : 'SynapseCity SOS';

  function openSample(show: boolean) {
    setTab('feed');
    feedPosition.current = 0;
    setQ(''); setApplied(''); setSearchKind('posts'); setTag(''); setType(''); setFeedback(undefined);
    onSample(show);
  }

  async function copyLink(id: string) {
    try {
      await navigator.clipboard.writeText(new URL(discussionLink(product, id, undefined, sample), window.location.origin).href);
      setFeedback({ message: t('Đã sao chép liên kết', 'Link copied') });
    } catch (error) { setFeedback({ message: formatApiError(error), error: true }); }
  }

  async function toggleHelpful(item: Discussion) {
    if (sample) {
      setSampleHelpful(current => current.includes(item.id) ? current.filter(id => id !== item.id) : [...current, item.id]);
      return;
    }
    setPendingHelpful(item.id);
    setFeedback(undefined);
    try {
      await threadsApi.helpful(product, item.id, !item.markedHelpful);
      await client.invalidateQueries({ queryKey: ['threads', scope, product] });
    } catch (error) { setFeedback({ message: formatApiError(error), error: true }); }
    finally { setPendingHelpful(undefined); }
  }

  function openResult(event: MouseEvent<HTMLAnchorElement>, id: string, comment?: string) {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    feedPosition.current = window.scrollY;
    onOpen(id, comment);
  }

  if (access.isLoading) return <Skeleton className="h-48" />;
  if (!access.data) return <EmptyState icon={<LockKeyhole />} title={t('Thảo luận không khả dụng', 'Discussion unavailable')}
    message={t('Vui lòng liên hệ quản trị viên tổ chức.', 'Please contact your organization admin.')} />;
  const permissions = access.data;
  const countText = (count: number) => t(`${count} bình luận`, `${count} ${count === 1 ? 'comment' : 'comments'}`);
  const sampleNotice = sample && <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dx-line bg-dx-accent-soft px-3 py-1.5 text-sm sm:px-4">
    <span className="inline-flex items-center gap-2 font-medium"><FlaskConical size={16} aria-hidden="true" />
      <span>{t('Dữ liệu mẫu', 'Sample data')}<span className="sr-only sm:not-sr-only">{t(' · chỉ xem', ' · read-only')}</span></span>
    </span>
    <button className={actionClass} type="button" aria-label={t('Về dữ liệu thật', 'Return to live data')} onClick={() => openSample(false)}>
      {t('Dữ liệu thật', 'Live data')}
    </button>
  </div>;
  const samplePost = sample && fixtures.posts.find(item => item.id === threadId);

  if (threadId) return <div className="mx-auto max-w-4xl space-y-4">
    {sampleNotice}
    <DiscussionDetail key={`${sample}:${threadId}`} scope={scope} product={product} threadId={threadId} commentId={commentId}
      access={sample ? { ...permissions, canWrite: false, canModerate: false, readOnly: true } : permissions}
      sample={sample ? { post: samplePost || undefined, comments: fixtures.comments[threadId] ?? [] } : undefined} onOpen={onOpen} />
  </div>;

  return <section className="mx-auto max-w-6xl space-y-4" aria-label={t('Thảo luận', 'Discussions')}>
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="text-sm font-medium text-dx-muted">{productName}</p>
        <h2 className="text-2xl font-semibold tracking-tight text-dx-fg sm:text-3xl">{t('Thảo luận', 'Discussions')}</h2>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!sample && <Button className="min-h-11" variant="ghost" onClick={() => openSample(true)}><FlaskConical size={16} />{t('Xem dữ liệu mẫu', 'View sample data')}</Button>}
        {permissions.canWrite && !sample && activeTab === 'feed' && <Button className="min-h-11" variant="primary" onClick={() => setCompose(true)}><Plus size={16} />{t('Viết bài', 'New post')}</Button>}
      </div>
    </header>
    {sampleNotice}
    {!sample && <nav aria-label={t('Điều hướng thảo luận', 'Discussion navigation')} className="flex flex-wrap gap-x-4 border-b border-dx-line">
      {([
        { id: 'feed', label: t('Bảng tin', 'Feed'), icon: LayoutList },
        { id: 'inbox', label: t('Thông báo', 'Notifications'), icon: Bell },
        ...(permissions.canModerate ? [{ id: 'moderation', label: t('Kiểm duyệt', 'Moderation'), icon: ShieldCheck }] : []),
      ] as const).map(({ id, label, icon: Icon }) => <button type="button" key={id} aria-current={activeTab === id ? 'page' : undefined}
        onClick={() => setTab(id as typeof tab)}
        className={`inline-flex min-h-11 items-center gap-2 border-b-2 px-1 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-dx-accent ${activeTab === id ? 'border-dx-accent text-dx-accent' : 'border-transparent text-dx-muted hover:text-dx-fg'}`}>
        <Icon size={16} aria-hidden="true" />{label}
      </button>)}
    </nav>}
    {activeTab === 'moderation' && permissions.canModerate ? <ReviewQueue scope={scope} product={product} access={permissions} />
      : activeTab === 'inbox' ? <InboxModule product={product} module="threads" /> :
      <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_15rem]">
        <div className="min-w-0 space-y-3">
          {permissions.readOnly && !sample && <p role="status" className="rounded-xl bg-dx-subtle p-3 text-sm">{t('Workspace đang ở chế độ chỉ đọc.', 'Workspace is read-only.')}</p>}
          <div className="space-y-2 rounded-xl border border-dx-line bg-dx-surface p-3">
            <form className="flex min-w-0 items-center gap-2" role="search" onSubmit={event => { event.preventDefault(); setApplied(q.trim()); }}>
              <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-lg bg-dx-subtle px-3 text-dx-muted focus-within:outline-2 focus-within:outline-dx-accent">
                <Search size={17} className="shrink-0" aria-hidden="true" />
                <span className="sr-only">{t('Tìm thảo luận', 'Search discussions')}</span>
                <input className="w-full min-w-0 bg-transparent py-2 text-sm text-dx-fg outline-none" type="search"
                  placeholder={t('Tìm bài và bình luận', 'Search posts and comments')} maxLength={120} value={q}
                  onChange={event => { setQ(event.target.value); if (!event.target.value) setApplied(''); }} />
              </label>
              <Button type="submit" className="min-h-11">{t('Tìm', 'Search')}</Button>
            </form>
            {applied && <div role="group" aria-label={t('Tìm trong', 'Search in')} className="flex flex-wrap items-center gap-1">
              {(['posts', 'comments'] as const).map(kind => <button key={kind} type="button" aria-pressed={searchKind === kind}
                className={`${actionClass} min-h-10 ${searchKind === kind ? 'bg-dx-accent-soft text-dx-accent' : ''}`}
                onClick={() => setSearchKind(kind)}>{kind === 'posts' ? t('Bài viết', 'Posts') : t('Bình luận', 'Comments')}</button>)}
              <button type="button" className={actionClass} onClick={() => { setQ(''); setApplied(''); setSearchKind('posts'); }}>
                {t('Xóa tìm kiếm', 'Clear search')}
              </button>
            </div>}
            <div className="flex flex-wrap items-center justify-between gap-2">
              {!searchingComments && <div className="inline-flex rounded-lg bg-dx-subtle p-0.5" aria-label={t('Sắp xếp bài', 'Sort posts')}>
                {(['new', 'activity'] as const).map(option => <button type="button" key={option} aria-pressed={sort === option}
                  className={`min-h-10 rounded-md px-2.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-dx-accent ${sort === option ? 'bg-dx-surface text-dx-fg shadow-sm' : 'text-dx-muted'}`}
                  onClick={() => setSort(option)}>{option === 'new' ? t('Mới đăng', 'Newest') : t('Có cập nhật', 'Recently active')}</button>)}
              </div>}
              <div className="flex flex-wrap items-center gap-1">
                <button type="button" className={`${actionClass} min-w-11 justify-center`} aria-expanded={visibleFilters} onClick={() => setVisibleFilters(value => !value)}>
                  <SlidersHorizontal size={16} aria-hidden="true" /><span className="sr-only sm:not-sr-only">{t('Lọc', 'Filters')}</span>{filterCount > 0 ? `(${filterCount})` : ''}
                </button>
                {!searchingComments && <button type="button" className={`${actionClass} min-w-11 justify-center`} aria-pressed={compact} onClick={() => setCompact(value => !value)}>
                  <LayoutList size={16} aria-hidden="true" /><span className="sr-only sm:not-sr-only">{t('Thu gọn', 'Compact')}</span>
                </button>}
              </div>
            </div>
            {visibleFilters && <div className="grid grid-cols-2 gap-2 border-t border-dx-line pt-2">
              <label className="min-w-0 text-sm">{t('Loại bài', 'Post type')}
                <select className={THREAD_FIELD} value={type} onChange={event => setType(event.target.value)}>
                  <option value="">{t('Tất cả loại', 'All types')}</option>
                  {THREAD_TYPE_LIST.map(value => <option value={value} key={value}>{labels[value]}</option>)}
                </select>
              </label>
              <label className="min-w-0 text-sm">{t('Chủ đề', 'Topic')}
                <select className={THREAD_FIELD} value={tag} onChange={event => setTag(event.target.value)}>
                  <option value="">{t('Tất cả chủ đề', 'All topics')}</option>
                  {permissions.tags.map(value => <option value={value.id} key={value.id}>{value[lang]}</option>)}
                </select>
              </label>
            </div>}
          </div>

          {feedback && <p role={feedback.error ? 'alert' : 'status'} className={feedback.error ? 'text-sm text-red-600' : 'text-sm text-dx-muted'}>{feedback.message}</p>}
          {applied && <p role="status" className="break-words px-1 text-sm text-dx-muted">
            {t('Kết quả tìm kiếm cho', 'Search results for')} <strong className="text-dx-fg">“{applied}”</strong>
          </p>}
          {!sample && activeResults.isLoading && <Skeleton className="h-40" />}
          {!sample && activeResults.isError && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-red-600">
            {formatApiError(activeResults.error)} <Button onClick={() => void activeResults.refetch()}>{t('Thử lại', 'Retry')}</Button>
          </div>}
          {(sample || activeResults.isSuccess) && !visibleCount && !activeResults.hasNextPage && <EmptyState icon={<Search />}
            title={applied || filterCount ? t('Không tìm thấy kết quả phù hợp', 'No matching results') : t('Chưa có bài thảo luận', 'No discussions yet')}
            action={applied || filterCount ? <Button onClick={() => { setQ(''); setApplied(''); setSearchKind('posts'); setTag(''); setType(''); }}>{t('Xóa bộ lọc', 'Clear filters')}</Button> : undefined} />}
          {searchingComments && !!matches.length && <ul className="divide-y divide-dx-line rounded-xl border border-dx-line bg-dx-surface">
            {matches.map(match => <li key={match.id} className="flex items-start gap-3 p-3 sm:p-4">
              <DiscussionAvatar name={match.authorName} small />
              <div className="min-w-0 space-y-1">
                <AuthorLine name={match.authorName} date={match.createdAt} />
                <a className="inline-block break-words rounded-sm text-sm font-semibold text-dx-accent hover:underline focus-visible:outline-2 focus-visible:outline-dx-accent"
                  href={discussionLink(product, match.threadId, match.id, sample)} onClick={event => openResult(event, match.threadId, match.id)}>
                  {t('Mở bình luận trong', 'Open comment in')} {match.threadTitle}
                </a>
                <p className="line-clamp-3 whitespace-pre-wrap break-words text-sm text-dx-fg">{match.body}</p>
                {match.sample && <Pill>{t('Dữ liệu mẫu', 'Sample data')}</Pill>}
              </div>
            </li>)}
          </ul>}
          {!searchingComments && !!items.length && <div className="divide-y divide-dx-line overflow-hidden rounded-xl border border-dx-line bg-dx-surface">
            {items.map(item => {
              const href = discussionLink(product, item.id, undefined, sample);
              const marked = sample ? sampleHelpful.includes(item.id) : item.markedHelpful;
              const photo = item.imagePaths[0];
              const open = (event: MouseEvent<HTMLAnchorElement>) => openResult(event, item.id);
              return <article key={item.id} className={`min-w-0 px-3 py-3 sm:px-5 ${item.pinned ? 'bg-dx-accent-soft/45' : ''}`}>
                <div className="flex items-start gap-2.5 sm:gap-3">
                  <DiscussionAvatar name={item.authorName} small={compact} />
                  <div className="min-w-0 flex-1">
                    <AuthorLine name={item.authorName} date={sort === 'activity' ? item.activityAt : item.createdAt} />
                    <div className="mt-1.5 flex gap-2 sm:gap-3">
                      <div className="min-w-0 flex-1">
                        <h3 className={`font-semibold leading-snug text-dx-fg [overflow-wrap:anywhere] ${compact ? 'text-[15px]' : 'text-base sm:text-lg'}`}>
                          <a className="rounded-sm hover:text-dx-accent focus-visible:outline-2 focus-visible:outline-dx-accent" href={href} onClick={open}>{item.title}</a>
                        </h3>
                        {!compact && <p className="mt-1.5 line-clamp-3 whitespace-pre-wrap text-sm leading-relaxed text-dx-muted [overflow-wrap:anywhere]">{item.body}</p>}
                        <div className="mt-2"><ThreadBadges item={item} tags={permissions.tags} /></div>
                      </div>
                      {photo && <a href={href} onClick={open} aria-label={t('Mở bài có ảnh', 'Open post with photos')}
                        className={`relative block shrink-0 overflow-hidden rounded-lg bg-dx-subtle focus-visible:outline-2 focus-visible:outline-dx-accent ${compact ? 'size-12 sm:size-14' : 'size-16 sm:size-24'}`}>
                        <DiscussionImage sample={sample} path={photo.thumbnail} alt="" className="h-full w-full object-cover" />
                        {item.imagePaths.length > 1 && <span className="absolute bottom-1 right-1 rounded bg-black/75 px-1 text-xs text-white">+{item.imagePaths.length - 1}</span>}
                      </a>}
                    </div>
                    <div className="-ml-2 mt-1 flex flex-wrap items-center gap-x-1 sm:gap-x-3">
                      <a href={href} onClick={open} className={actionClass}><MessageSquare size={16} aria-hidden="true" />{countText(item.comments)}</a>
                      <button type="button" className={actionClass} aria-pressed={marked} disabled={(!sample && !permissions.canWrite) || !!pendingHelpful}
                        onClick={() => void toggleHelpful(item)}><ThumbsUp size={16} aria-hidden="true" className={marked ? 'text-dx-accent' : ''} />
                        {item.helpful + Number(sample && marked)} {t('hữu ích', 'helpful')}
                      </button>
                      <button type="button" className={actionClass} onClick={() => void copyLink(item.id)} title={t('Sao chép liên kết', 'Copy link')}>
                        <Link2 size={16} aria-hidden="true" /><span className="sr-only">{t('Sao chép liên kết', 'Copy link')}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </article>;
            })}
          </div>}
          {!sample && activeResults.hasNextPage && <Button className="min-h-11" disabled={activeResults.isFetchingNextPage} onClick={() => void activeResults.fetchNextPage()}>{t('Tải thêm', 'Load more')}</Button>}
        </div>
        <aside className="hidden min-w-0 space-y-3 xl:block" aria-label={t('Chủ đề thảo luận', 'Discussion topics')}>
          <div className="rounded-xl border border-dx-line bg-dx-surface p-3">
            <h3 className="mb-2 px-2 text-sm font-semibold text-dx-fg">{t('Chủ đề', 'Topics')}</h3>
            <ul>
              {[{ id: '', label: t('Tất cả chủ đề', 'All topics') }, ...permissions.tags.map(item => ({ id: item.id, label: item[lang] }))].map(item => <li key={item.id}>
                <button type="button" className={`w-full text-left ${actionClass} ${tag === item.id ? 'bg-dx-accent-soft text-dx-accent' : ''}`}
                  aria-pressed={tag === item.id} onClick={() => setTag(item.id)}>{item.label}</button>
              </li>)}
            </ul>
          </div>
        </aside>
      </div>}
    {compose && !sample && <Modal open title={t('Viết bài thảo luận', 'New discussion')} onClose={() => setCompose(false)}>
      <ThreadComposer product={product} access={permissions} onCancel={() => setCompose(false)} onSubmit={async (draft, key) => {
        const created = await threadsApi.create(product, draft, key);
        void client.invalidateQueries({ queryKey: ['threads', scope, product, 'feed'] });
        setCompose(false);
        onOpen(created.id);
      }} />
    </Modal>}
  </section>;
}
