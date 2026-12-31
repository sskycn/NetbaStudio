import {node} from './controls.js';
const $=id=>document.getElementById(id);

export function showChange({ file, kind, before, after }) {
  const block = node('details','');
  const names = { create:'新增',starter:'首次创建',patch:'接入',update:'更新',settings:'配置',conflict:'手改冲突' };
  block.append(node('summary',kind === 'conflict' ? 'problem' : '',names[kind] + '   ' + file));
  block.ontoggle = () => {
    if (!block.open || block.childElementCount > 1) return;
    const previous = (before || '').split('\n');
    const next = after.split('\n');
    let start = 0, end = 0;
    while (start < previous.length && previous[start] === next[start]) start++;
    while (end < Math.min(previous.length,next.length)-start && previous.at(-1-end) === next.at(-1-end)) end++;
    const lines = (data, sign, cls) => {
      const range = data.slice(start,data.length-end);
      if (range.length) block.append(node('pre',cls,range.map(line => sign + ' ' + line).join('\n')));
    };
    if (before) lines(previous,'−','removed');
    lines(next,'+','added');
  };
  return block;
}
export function showBatchChanges(result) {
  const pages=result.pages.filter(p=>p.selected);
  const notes=pages.map(p=>{
    const count=p.operations.filter(o=>o.selected).length;
    return [p.title+' · /'+p.slug+'/ · '+count+' 项操作',...p.changes.map(s=>'  '+s)].join('\n');
  });
  const warnings=result.diagnostics.map(item=>item.message);
  const heading=node('details','batch-notes');
  heading.open=pages.some(p=>p.changes.length) || warnings.length>0;
  heading.append(node('summary','','页面与接口 · '+pages.length+' 个页面'+(warnings.length?' · '+warnings.length+' 条提示':'')),
    node('div','',[...notes,...warnings].join('\n')));
  $('changes').append(heading);
}
