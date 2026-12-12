import React, { useEffect, useRef, useState } from 'react'
import { ChoiceMenu } from './ChoiceMenu.jsx'
import { csvCell, downloadBlob, makeTimestampSlug } from '../lib/paperEngine.js'

const templates = {
  '通用': ['关键指标', '功耗'],
  'WPT / 整流器': ['频率', '输入条件', '输出电压', '负载 / 输出功率', '整流器峰值 PCE', '系统效率', '传输距离 / 耦合系数'],
  'ADC': ['分辨率', '采样率', '输入频率 / 带宽', 'SNDR', '功耗', 'Walden FoM', 'Schreier FoM'],
  'LDO': ['输入 / 输出电压', '压差', '静态电流', '负载范围', '负载电容', '瞬态响应', 'PSRR 与频率'],
  'PLL': ['输出频率', '参考频率', '积分抖动与积分带宽', '相位噪声与频偏', '杂散', '功耗', 'FoM'],
}

const metadata = {
  '题名': p => p.titlePlain,
  '来源': p => p.venue + ' ' + p.year + (p.isAgenda ? ' · 会议议程' : p.is_ea ? ' · 在线优先' : ''),
  '第一作者': p => p.authorList[0] || '',
  '第一作者单位': p => p.norm_aff || '',
  '工艺标签': p => p.process.join(' / '),
  '题录链接': p => p.doiUrl,
}

function chooseTemplate(papers) {
  if (papers.every(p => /rectif|wireless power|\bwpt\b/i.test(p.titlePlain) || p.subtags.some(t => t.startsWith('WPT')))) return 'WPT / 整流器'
  for (const name of ['ADC', 'LDO', 'PLL']) {
    if (papers.every(p => p.titlePlain.toUpperCase().includes(name) || p.subtags.some(t => t.includes(name)))) return name
  }
  return '通用'
}

export function CompareDialog({ papers, metrics, onChange, onClose }) {
  const dialog = useRef(null)
  const [template, setTemplate] = useState(() => chooseTemplate(papers))
  const fields = ['电路拓扑', '工艺', ...templates[template], '面积', '实测 / 仿真', '测试条件', '出处与页码']
  useEffect(() => {
    const el = dialog.current
    el.showModal()
    return () => el.close()
  }, [])

  function download() {
    const rows = [
      ...Object.entries(metadata).map(([name, get]) => [name, ...papers.map(get)]),
      ...fields.map(name => [name, ...papers.map(p => metrics[p.doi]?.[name] || '')]),
    ]
    const csv = rows.map(row => row.map(csvCell).join(',')).join('\r\n')
    downloadBlob('\uFEFF' + csv, 'IC_compare_' + makeTimestampSlug() + '.csv', 'text/csv;charset=utf-8')
  }

  return (
    <dialog ref={dialog} className="ex-compare" aria-label="论文对比" onCancel={onClose}>
      <div className="ex-compare-bar">
        <strong>论文对比 · {papers.length}</strong>
        <ChoiceMenu label="对比模板" value={template} onChange={setTemplate}
          options={Object.keys(templates).map(name => ({ value: name, label: name }))} />
        <button className="ex-btn-sm is-primary" type="button" onClick={download} title="包含手动填写的指标、测试条件及出处">导出对比 CSV</button>
        <button className="ex-btn-sm" type="button" onClick={onClose}>关闭</button>
      </div>
      <p>题录来自索引。请按原文填写数值、单位、测试条件和出处，自动保存到本机，可随收藏备份。</p>
      <div className="ex-compare-scroll" tabIndex={0} role="region" aria-label="论文对比数据">
        <table>
          <thead><tr><th scope="col">对比项</th>{papers.map((p, i) =>
            <th key={p.doi} scope="col"><a href={p.doiUrl} target="_blank" rel="noreferrer">
              {i + 1} · {metadata['来源'](p)} · {metadata['第一作者'](p)}
            </a></th>)}</tr></thead>
          <tbody>
            {['题名', '第一作者单位', '工艺标签'].map(name => <tr key={name}>
              <th scope="row">{name}</th>
              {papers.map(p => <td key={p.doi}>{metadata[name](p) || '—'}</td>)}
            </tr>)}
            {fields.map(name => <tr key={name}>
              <th scope="row">{name}</th>
              {papers.map((p, i) => <td key={p.doi} className="ex-cell">
                <input aria-label={name + ' · ' + (i + 1)} value={metrics[p.doi]?.[name] || ''}
                  placeholder="填写" onChange={e => onChange(p.doi, name, e.target.value)} />
              </td>)}
            </tr>)}
          </tbody>
        </table>
      </div>
    </dialog>
  )
}
