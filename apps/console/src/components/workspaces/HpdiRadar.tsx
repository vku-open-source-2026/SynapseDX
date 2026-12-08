// SPDX-License-Identifier: Apache-2.0
// SPDX-FileCopyrightText: 2026 VKU.VIC
import { useWorkspaceText } from "../../lib/workspace-copy";
import { HPDI_AXIS_MAX } from '../../../../capabilities-service/src/hpdi-method';
import type { HpdiScores } from '../../../../capabilities-service/src/hpdi-method';

const labels = ['H', 'P', 'D', 'I'];
const vectors = [[0, -1], [-1, 0], [1, 0], [0, 1]];
const axisOrder = [0, 2, 3, 1];
const max = [100, HPDI_AXIS_MAX, HPDI_AXIS_MAX, HPDI_AXIS_MAX];
const patterns: Array<{
  title: string; example: HpdiScores; description: string; color: string; matches: (scores: HpdiScores) => boolean;
}> = [
  { title: 'Mũi giáo mong manh', example: [90, 10, 0, 0], color: '#e27146',
    description: 'H từ 80%, mỗi trục P/D/I tối đa 10%. Vận hành phụ thuộc vào một số người và thao tác thủ công.',
    matches: ([h, p, d, i]) => h >= 80 && Math.max(p, d, i) <= 10 },
  { title: 'Cánh diều lệch', example: [65, 30, 5, 0], color: '#5c96d4',
    description: 'P từ 20%, D và I tối đa 5%. Quy trình có rào chắn, dữ liệu và trí tuệ còn ít hỗ trợ điều hành.',
    matches: ([, p, d, i]) => p >= 20 && d <= 5 && i <= 5 },
  { title: 'Ảo giác công nghệ', example: [75, 5, 5, 15], color: '#d5a72f',
    description: 'H từ 70%, P tối đa 10% và D hoặc I trên 10%. Cần kiểm tra rào chắn quy trình và chất lượng đầu vào.',
    matches: ([h, p, d, i]) => h >= 70 && p <= 10 && Math.max(d, i) > 10 },
  { title: 'Kim cương cân bằng', example: [10, 30, 30, 30], color: '#40a879',
    description: 'P, D, I đều đạt 30%, H còn 10%. Con người tập trung vào chiến lược, giám sát và xử lý ngoại lệ.',
    matches: ([, p, d, i]) => [p, d, i].every(score => score === HPDI_AXIS_MAX) },
];

export const percent = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + '%';

function point(axis: number, ratio: number) {
  const [x, y] = vectors[axis];
  return [150 + x * ratio * 88, 125 + y * ratio * 88];
}

export function Radar({ scores, color = '#17a895', compact = false }: {
  scores: HpdiScores; color?: string; compact?: boolean;
}) {
  const polygon = (ratio: (axis: number) => number) => axisOrder.map(axis => point(axis, ratio(axis)).join(',')).join(' ');
  return <svg viewBox="0 0 300 250" role={compact ? undefined : 'img'} aria-hidden={compact || undefined}
    aria-label={compact ? undefined : 'Radar tỷ trọng HPDI, ' + labels.map((label, i) => label + ' ' + percent(scores[i])).join(', ')}
    className="mx-auto block w-full max-w-xs">
    {[0.25, 0.5, 0.75, 1].map(ratio => <polygon key={ratio} points={polygon(() => ratio)}
      fill="none" stroke="currentColor" opacity=".22" />)}
    {labels.map((label, axis) => {
      const [x2, y2] = point(axis, 1);
      return <line key={label} x1={150} y1={125} x2={x2} y2={y2} stroke="currentColor" opacity=".22" />;
    })}
    <polygon points={polygon(axis => scores[axis] / max[axis])}
      fill={color} fillOpacity=".34" stroke={color} strokeWidth="2.5" strokeLinejoin="round" />
    {labels.map((label, axis) => {
      const [x, y] = point(axis, 1.25);
      return <text key={label} x={x} y={y} textAnchor="middle" dominantBaseline="middle"
        fill="currentColor" fontSize={compact ? 15 : 13} fontWeight="600">{label} {percent(scores[axis])}</text>;
    })}
  </svg>;
}

export function HpdiArchetypes({ scores }: { scores?: HpdiScores | null }) {
  const uiCopy = useWorkspaceText();
  const matching = scores && patterns.find(pattern => pattern.matches(scores));
  return <section className="rounded-xl border border-dx-line bg-dx-surface p-4" aria-label={uiCopy("Cách đọc radar HPDI")}>
    <h2 className="font-semibold">{uiCopy("Bốn mẫu hình HPDI")}</h2>
    <p className="mt-1 text-sm text-dx-muted">{uiCopy("Các ngưỡng dưới đây giúp đối chiếu hình radar. Hồ sơ thực tế có thể nằm giữa các mẫu.")}</p>
    {scores && !matching && <p className="mt-2 text-sm font-medium">{uiCopy("Hồ sơ hỗn hợp. Đọc kết quả theo từng trục.")}</p>}
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      {patterns.map(pattern => <article key={pattern.title}
        className={'rounded-lg border p-3 ' + (matching === pattern ? 'border-dx-accent bg-dx-subtle' : 'border-dx-line')}>
        <h3 className="text-sm font-semibold">{pattern.title}</h3>
        {matching === pattern && <p className="mt-1 text-xs font-semibold text-dx-accent">{uiCopy("Kết quả gần mẫu này")}</p>}
        <Radar scores={pattern.example} color={pattern.color} compact />
        <p className="text-sm text-dx-muted">{pattern.description}</p>
      </article>)}
    </div>
  </section>;
}
