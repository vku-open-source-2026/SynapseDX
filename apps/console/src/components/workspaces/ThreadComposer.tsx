// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { ImagePlus, X } from 'lucide-react';
import { useAdminLang, useAdminT } from '../../lib/i18n-context';
import { paraWorkspaceHref } from '../../lib/para-search';
import { api } from '../../lib/api';
import { formatApiError } from '../../lib/httpClient';
import { threadsApi, type Discussion, type ThreadAccess, type ThreadApp, type ThreadDraft, type ThreadType } from '../../lib/threadsApi';
import { Button, Pill } from '../ui';

export const THREAD_FIELD = 'mt-1 block w-full min-w-0 rounded-xl border border-dx-line bg-dx-surface px-3 py-2 text-sm text-dx-fg focus-visible:outline-2 focus-visible:outline-dx-accent';
export const THREAD_TYPE_LIST: ThreadType[] = ['announcement', 'question', 'coordination'];

export function useThreadLabels() {
  const t = useAdminT();
  return {
    announcement: t('Thông báo', 'Announcement'),
    question: t('Hỏi đáp', 'Question'),
    coordination: t('Phối hợp công việc', 'Coordination'),
  };
}

type ImageDraft = { id?: string; url?: string; file?: File; progress?: number; error?: string };

function ImagePicker({ product, images, setImages, limit, disabled }: {
  product: ThreadApp;
  images: ImageDraft[];
  setImages: React.Dispatch<React.SetStateAction<ImageDraft[]>>;
  limit: number;
  disabled: boolean;
}) {
  const t = useAdminT();
  const input = useRef<HTMLInputElement>(null);
  const urls = useRef(new Set<string>());
  const [error, setError] = useState('');
  useEffect(() => {
    const saved = urls.current;
    return () => { for (const url of saved) URL.revokeObjectURL(url); };
  }, []);

  async function send(image: ImageDraft) {
    if (!image.file) return;
    const patch = (update: Partial<ImageDraft>) => setImages(list =>
      list.map(entry => entry.url === image.url ? { ...entry, ...update } : entry));
    patch({ progress: 0, error: undefined });
    try {
      const upload = await threadsApi.upload(product, image.file, progress => patch({ progress }));
      patch({ id: upload.id, progress: undefined });
    } catch (error) {
      patch({ error: formatApiError(error), progress: undefined });
    }
  }

  function add(files: FileList | null) {
    if (!files?.length) return;
    const selection = Array.from(files);
    setError('');
    if (selection.length + images.length > limit) {
      setError(t(`Chọn tối đa ${limit} ảnh.`, `Add up to ${limit} images.`));
      return;
    }
    if (selection.some(file => !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024)) {
      setError(t('Chọn ảnh JPEG, PNG hoặc WebP tối đa 5 MB.', 'Choose JPEG, PNG or WebP images up to 5 MB.'));
      return;
    }
    const added = selection.map(file => {
      const url = URL.createObjectURL(file);
      urls.current.add(url);
      return { file, url, progress: 0 };
    });
    setImages(items => [...items, ...added]);
    for (const image of added) void send(image);
  }

  return (
    <div className="space-y-2">
      <input ref={input} type="file" hidden accept="image/jpeg,image/png,image/webp" multiple={limit > 1}
        onChange={event => { add(event.target.files); event.target.value = ''; }} />
      <Button disabled={disabled || images.length >= limit} onClick={() => input.current?.click()}>
        <ImagePlus size={16} />{t('Thêm ảnh', 'Add images')}
      </Button>
      <p className="text-xs text-dx-muted">{t(`JPEG, PNG, WebP · 5 MB/ảnh · tối đa ${limit} ảnh`, `JPEG, PNG, WebP · 5 MB/image · up to ${limit} images`)}</p>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {images.length > 0 && <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {images.map((image, index) => (
          <li key={image.url || image.id} className="relative min-w-0 rounded-lg border border-dx-line bg-dx-subtle p-2">
            {image.url ? <img src={image.url} alt={image.file?.name || ''} className="aspect-square w-full rounded-md object-cover" />
              : <p className="pe-8 text-xs text-dx-muted">{t('Ảnh đã đính kèm', 'Attached image')} {index + 1}</p>}
            <button type="button" aria-label={t('Bỏ ảnh', 'Remove image') + ' ' + (index + 1)}
              className="absolute right-2 top-2 grid size-9 place-items-center rounded-lg border border-dx-line bg-dx-surface"
              disabled={disabled} onClick={() => {
                if (image.url) { URL.revokeObjectURL(image.url); urls.current.delete(image.url); }
                setImages(items => items.filter(item => item !== image));
              }}><X size={14} /></button>
            {image.progress !== undefined && <progress className="mt-1 w-full" value={image.progress} max={100}
              aria-label={t('Đang tải ảnh', 'Uploading image')} />}
            {image.error && <div role="alert" className="mt-1 break-words text-xs text-red-600">
              {image.error}<Button className="mt-1" onClick={() => void send(image)}>{t('Thử lại', 'Retry')}</Button>
            </div>}
          </li>
        ))}
      </ul>}
    </div>
  );
}

export function ThreadComposer({ product, access, initial, onSubmit, onCancel }: {
  product: ThreadApp; access: ThreadAccess; initial?: Discussion;
  onSubmit: (draft: ThreadDraft, key: string) => Promise<void>; onCancel: () => void;
}) {
  const t = useAdminT();
  const locale = useAdminLang();
  const labels = useThreadLabels();
  const [title, setTitle] = useState(initial?.title || '');
  const [body, setBody] = useState(initial?.body || '');
  const [type, setType] = useState<ThreadType>(initial?.type || 'coordination');
  const [tags, setTags] = useState(initial?.tags.filter(id => access.tags.some(tag => tag.id === id && !tag.disabled)) || []);
  const [datasetId, setDataset] = useState(initial?.source?.datasetId || '');
  const [recordId, setRecord] = useState(initial?.source?.recordId || '');
  const [images, setImages] = useState<ImageDraft[]>(initial?.imagePaths.map(({ id }) => ({ id })) || []);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const previous = useRef<{ fingerprint: string; key: string } | undefined>(undefined);
  const ready = images.every(image => Boolean(image.id));
  const hasSource = !!datasetId.trim() || !!recordId.trim();

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (pending || !ready) return;
    if (hasSource && (!datasetId.trim() || !recordId.trim())) {
      setError(t('Nhập mã bộ dữ liệu và mã hồ sơ.', 'Enter both the dataset ID and record ID.'));
      return;
    }
    const draft = { title, body, type, tags, mediaIds: images.flatMap(image => image.id ? [image.id] : []),
      ...(hasSource ? { source: { datasetId: datasetId.trim(), recordId: recordId.trim() } } : {}) };
    const fingerprint = JSON.stringify(draft);
    if (!previous.current || previous.current.fingerprint !== fingerprint) previous.current = { fingerprint, key: crypto.randomUUID() };
    setPending(true);
    try { await onSubmit(draft, previous.current.key); }
    catch (error) { setError(formatApiError(error)); }
    finally { setPending(false); }
  }

  return <form onSubmit={submit} className="space-y-4">
    <label className="block text-sm font-semibold">{t('Tiêu đề', 'Title')}
      <input className={THREAD_FIELD} required maxLength={160} value={title} onChange={event => setTitle(event.target.value)} />
    </label>
    <label className="block text-sm font-semibold">{t('Loại bài', 'Post type')}
      <select className={THREAD_FIELD} value={type} onChange={event => setType(event.target.value as ThreadType)}>
        {THREAD_TYPE_LIST.filter(value => value !== 'announcement' || access.canModerate).map(value =>
          <option key={value} value={value}>{labels[value]}</option>)}
      </select>
    </label>
    <fieldset>
      <legend className="text-sm font-semibold">{t('Chủ đề', 'Topics')}</legend>
      <div className="mt-2 flex flex-wrap gap-2">
        {access.tags.filter(tag => !tag.disabled).map(tag => <Button key={tag.id} variant={tags.includes(tag.id) ? 'primary' : 'ghost'}
          aria-pressed={tags.includes(tag.id)} onClick={() => setTags(list =>
            list.includes(tag.id) ? list.filter(id => id !== tag.id) : list.length < 3 ? [...list, tag.id] : list)}>
          {tag[locale]}
        </Button>)}
      </div>
    </fieldset>
    <label className="block text-sm font-semibold">{t('Nội dung', 'Body')}
      <textarea required className={THREAD_FIELD} rows={5} maxLength={8000} value={body} onChange={event => setBody(event.target.value)} />
    </label>
    <details open={initial?.source ? true : undefined} className="rounded-xl border border-dx-line px-3 py-2">
      <summary className="cursor-pointer text-sm font-semibold">{t('Hồ sơ liên quan', 'Related record')}</summary>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <label className="text-xs text-dx-muted">{t('Mã bộ dữ liệu', 'Dataset ID')}
          <input className={THREAD_FIELD} maxLength={128} value={datasetId} onChange={event => setDataset(event.target.value)} />
        </label>
        <label className="text-xs text-dx-muted">{t('Mã hồ sơ', 'Record ID')}
          <input className={THREAD_FIELD} maxLength={128} value={recordId} onChange={event => setRecord(event.target.value)} />
        </label>
      </div>
    </details>
    <ImagePicker product={product} images={images} setImages={setImages} limit={4} disabled={pending} />
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    <div className="flex flex-wrap justify-end gap-2">
      <Button disabled={pending} onClick={onCancel}>{t('Hủy', 'Cancel')}</Button>
      <Button type="submit" variant="primary" disabled={pending || !ready || !title.trim() || !body.trim()}>
        {pending ? t('Đang gửi…', 'Sending…') : initial ? t('Lưu thay đổi', 'Save changes') : t('Đăng bài', 'Publish')}
      </Button>
    </div>
  </form>;
}

export function CommentComposer({ product, initialBody = '', initialImages = [], description, onSubmit, onCancel }: {
  product: ThreadApp; initialBody?: string; initialImages?: string[]; description?: ReactNode;
  onSubmit: (body: string, imageIds: string[], key: string) => Promise<void>; onCancel?: () => void;
}) {
  const t = useAdminT();
  const id = useId();
  const [body, setBody] = useState(initialBody);
  const [images, setImages] = useState<ImageDraft[]>(initialImages.map(id => ({ id })));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const last = useRef<{ fingerprint: string; key: string } | undefined>(undefined);
  const ready = images.every(image => Boolean(image.id));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending || !ready) return;
    const media = images.flatMap(image => image.id ? [image.id] : []);
    const fingerprint = JSON.stringify([body, media]);
    if (!last.current || last.current.fingerprint !== fingerprint) last.current = { fingerprint, key: crypto.randomUUID() };
    setError('');
    setPending(true);
    try { await onSubmit(body, media, last.current.key); setBody(''); setImages([]); last.current = undefined; }
    catch (error) { setError(formatApiError(error)); }
    finally { setPending(false); }
  }

  return <form onSubmit={submit} className="space-y-2">
    {description && <Pill>{description}</Pill>}
    <label htmlFor={id} className="block text-sm font-semibold">{t('Bình luận', 'Comment')}</label>
    <textarea id={id} rows={3} className={THREAD_FIELD} maxLength={2500} value={body} onChange={event => setBody(event.target.value)} />
    <ImagePicker product={product} images={images} setImages={setImages} limit={1} disabled={pending} />
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    <div className="flex flex-wrap justify-end gap-2">
      {onCancel && <Button disabled={pending} onClick={onCancel}>{t('Hủy', 'Cancel')}</Button>}
      <Button variant="primary" type="submit" disabled={pending || !ready || (!body.trim() && !images.length)}>
        {pending ? t('Đang gửi…', 'Sending…') : t('Gửi bình luận', 'Send comment')}
      </Button>
    </div>
  </form>;
}

export function ParaThreadPicker({ product, threadId, canWrite, onClose }: { product: ThreadApp; threadId: string; canWrite: boolean; onClose: () => void }) {
  const t = useAdminT();
  const [nodes, setNodes] = useState<Array<{ id: string; name: string; parentId?: string; canDeposit?: boolean }>>([]);
  const [links, setLinks] = useState<Array<{ id: string; paraNodeId: string }>>([]);
  const [folder, setFolder] = useState('');
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    api.get<{ nodes: typeof nodes; items: typeof links }>('/v1/capabilities/para/tree?' + new URLSearchParams({ kind: 'thread', threadSource: threadId }),
      { headers: { 'X-Workspace-App': product } })
      .then(result => { if (alive) { setNodes(result.nodes); setLinks(result.items); } })
      .catch(error => { if (alive) setError(formatApiError(error)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [product, threadId]);

  function trail(nodeId: string) {
    const names: string[] = [];
    let node = nodes.find(item => item.id === nodeId);
    while (node && names.length < 30) {
      names.unshift(node.name);
      const parentId = node.parentId;
      node = nodes.find(item => item.id === parentId);
    }
    return names.join(' / ');
  }

  async function link(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError('');
    try { await threadsApi.linkPara(folder, threadId, product); onClose(); }
    catch (error) { setError(formatApiError(error)); }
    finally { setPending(false); }
  }

  return <form onSubmit={link} className="space-y-3">
    {links.length > 0 && <ul className="space-y-2">
      {links.map(item => <li key={item.id}><a className="block break-words text-sm text-dx-accent hover:underline"
        href={paraWorkspaceHref(product, item.paraNodeId, 'thread:' + item.id)}>{trail(item.paraNodeId)}</a></li>)}
    </ul>}
    {!loading && !links.length && <p className="text-sm text-dx-muted">{t('Chưa có tham chiếu trong PARA.', 'No references in PARA.')}</p>}
    {canWrite && <label className="block text-sm font-semibold">{t('Thư mục PARA', 'PARA folder')}
      <select className={THREAD_FIELD} disabled={loading || pending} value={folder} onChange={event => setFolder(event.target.value)} required>
        <option value="">{loading ? t('Đang tải thư mục…', 'Loading folders…') : t('Chọn thư mục', 'Choose a folder')}</option>
        {nodes.filter(node => node.canDeposit).map(node => <option key={node.id} value={node.id}>
          {trail(node.id)}
        </option>)}
      </select>
    </label>}
    {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    {canWrite && <Button type="submit" variant="primary" disabled={loading || pending || !folder}>{t('Thêm tham chiếu', 'Add reference')}</Button>}
  </form>;
}
