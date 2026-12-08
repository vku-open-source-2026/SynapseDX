// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useEffect } from 'react';
import { Link } from '@tanstack/react-router';
import { PublicHeader } from '../components/PublicHeader';
import { PublicFooter } from '../components/PublicFooter';
import { useI18n, type Lang } from '../lib/i18n-context';
import { productGuides, type GuideProduct } from '../lib/product-guides';

const link = 'text-dx-accent underline decoration-dx-line underline-offset-4 hover:decoration-current';

export function ProductWikiPage({ product, requestedLanguage }: { product: GuideProduct; requestedLanguage?: Lang }) {
  const { lang, setLang } = useI18n();
  useEffect(() => {
    if (requestedLanguage) setLang(requestedLanguage);
  }, [requestedLanguage, setLang]);
  const t = (vi: string, en: string) => lang === 'vi' ? vi : en;
  const guide = productGuides[product];
  const sibling = product === 'city' ? 'sos' : 'city';
  const title = t(`Hướng dẫn sử dụng ${guide.name}`, `${guide.name} user guide`);
  useEffect(() => {
    const previous = document.title;
    let mounted = true;
    // The language provider sets the site-wide title in its effect.
    queueMicrotask(() => { if (mounted) document.title = title; });
    return () => { mounted = false; document.title = previous; };
  }, [title]);

  return (
    <div className="min-h-screen bg-dx-bg text-dx-fg">
      <PublicHeader />
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
        <header className="mb-8 max-w-3xl">
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
          <p className="mt-3 leading-relaxed text-dx-muted">{t(...guide.description)}</p>
          <nav aria-label={t('Liên kết sản phẩm', 'Product links')} className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm">
            <a className={link} href={`/workspace?product=${product}`}>{t('Mở không gian làm việc', 'Open workspace')}</a>
            <a className={link} href={guide.publicMap}>{t('Mở bản đồ công khai', 'Open public map')}</a>
            <a className={link} href={guide.repo}>{t('Mã nguồn', 'Source code')}</a>
            <Link className={link} to="/wiki/$product" params={{ product: sibling }}>{t('Wiki', 'Wiki')} {productGuides[sibling].name}</Link>
          </nav>
        </header>
        <div className="grid gap-8 lg:grid-cols-[14rem_minmax(0,1fr)]">
          <aside>
            <nav aria-label={t('Mục lục hướng dẫn', 'Guide contents')} className="space-y-1 rounded-xl border border-dx-line bg-dx-surface p-4 text-sm lg:sticky lg:top-24">
              <a className="block rounded px-2 py-2 hover:bg-dx-subtle" href="#start">{t('Bắt đầu', 'Getting started')}</a>
              {guide.roles.map(role => <a key={role.id} className="block rounded px-2 py-2 hover:bg-dx-subtle" href={`#${role.id}`}>{t(...role.title)}</a>)}
              <a className="block rounded px-2 py-2 hover:bg-dx-subtle" href="#screenshots">{t('Ảnh chụp giao diện', 'Screenshots')}</a>
            </nav>
          </aside>
          <div className="min-w-0 space-y-8 leading-relaxed">
            <section id="start" className="scroll-mt-24">
              <h2 className="text-xl font-semibold">{t('Bắt đầu', 'Getting started')}</h2>
              <ol className="mt-3 list-decimal space-y-2 pl-6 text-dx-muted">
                <li>{t('Mở không gian làm việc, đăng nhập SynapseDX rồi chọn sản phẩm trong trình chuyển đổi ở đầu thanh bên.', 'Open the workspace, sign in to SynapseDX, and select the product from the switcher at the top of the sidebar.')}</li>
                <li>{t('Dùng nút ngôn ngữ ở thanh trên để chuyển giữa Tiếng Việt và English. Dữ liệu nghiệp vụ do tổ chức nhập hiển thị theo nội dung gốc.', 'Use the language button in the top bar to switch between English and Vietnamese. Business records retain the organization’s original text.')}</li>
                <li>{t('Nếu không thấy một trang, nhờ quản trị viên tổ chức kiểm tra tư cách thành viên, vai trò và trang đã cài cho sản phẩm.', 'If a page is missing, ask your organization administrator to verify membership, assigned roles, and installed pages.')}</li>
              </ol>
            </section>
            {guide.roles.map(role => (
              <section key={role.id} id={role.id} className="scroll-mt-24 border-t border-dx-line pt-6">
                <h2 className="text-xl font-semibold">{t(...role.title)}</h2>
                <ol className="mt-3 list-decimal space-y-2 pl-6 text-dx-muted">
                  {role.steps.map((step, index) => <li key={index}>{t(...step)}</li>)}
                </ol>
              </section>
            ))}
            <section id="screenshots" className="scroll-mt-24 space-y-5 border-t border-dx-line pt-6">
              <h2 className="text-xl font-semibold">{t('Ảnh chụp giao diện', 'Screenshots')}</h2>
              <p className="text-sm text-dx-muted">{t('Ảnh chụp với dữ liệu minh họa. Các mục hiển thị phụ thuộc vào quyền của tài khoản.', 'Screenshots use sample data. The available views depend on your account permissions.')}</p>
              {guide.images.map(image => (
                <figure key={image.id} className="overflow-hidden rounded-xl border border-dx-line bg-dx-surface">
                  <a href={`/guide-assets/${product}/${image.id}-${lang}.webp`}>
                    <img src={`/guide-assets/${product}/${image.id}-${lang}.webp`} alt={t(...image.caption)} width={1360} height={900} loading="lazy" className="h-auto w-full" />
                  </a>
                  <figcaption className="border-t border-dx-line px-4 py-2 text-sm text-dx-muted">{t(...image.caption)}</figcaption>
                </figure>
              ))}
            </section>
          </div>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
