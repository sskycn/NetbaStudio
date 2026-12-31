import {action,node} from './controls.js';

const paths={
  folder:'M2 5h7l2 3h11v12H2z',add:'M12 4v16M4 12h16',save:'M4 3h13l4 4v14H3V3zM7 3v6h9V3M7 21v-8h10v8',
  undo:'M9 5l-6 6 6 6M3 11h11q7 0 7 8',redo:'M15 5l6 6-6 6M21 11H10q-7 0-7 8',
  desktop:'M2 4h20v13H2zM12 17v4m-4 0h8',tablet:'M4 3h16v18H4zM11 18h2',phone:'M6 2h12v20H6zM11 19h2',
  play:'M6 4l13 8-13 8z',box:'M12 2l10 5v10l-10 5-10-5V7zM2 7l10 5 10-5M12 12v10',
  files:'M8 3h9l4 4v10H8zM4 7H3v14h13v-1',page:'M5 2h10l4 4v16H5zM9 11h6m-6 4h5',
  blocks:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 17h7m-3.5-3.5v7',
  layers:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  settings:'M3 6h4m4 0h10M3 17h10m4 0h4M7 4h4v4H7zM13 15h4v4h-4z',
  help:'M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 3l-1 2m0 3v.1',
  refresh:'M21 5v6h-6M3 19v-6h6M4 9a8 8 0 0 1 16-1M20 15a8 8 0 0 1-16 1',
  left:'M3 4h18v16H3zM9 4v16',right:'M3 4h18v16H3zM15 4v16',
  search:'M17 10A7 7 0 1 1 3 10a7 7 0 1 1 14 0M15 15l6 6',corner:'M5 4v12h15m-5-5 5 5-5 5',
  design:'M4 4h16v16H4zM4 10h16m-10 0v10',code:'M7 6l-5 6 5 6M17 6l5 6-5 6M14 4l-4 16',
  split:'M3 4h18v16H3zM12 4v16',edges:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6M8 8h8v8H8z',
  open:'M14 3h7v7M21 3 10 14M10 5H4v15h15v-6',terminal:'M4 5l7 7-7 7M13 19h7',
  close:'M6 6l12 12M18 6 6 18',menu:'M3 5h18M3 12h18M3 19h18',image:'M3 4h18v16H3zM3 17l6-6 5 5 3-3 4 4M16 8h.1',
  grid:'M3 4h18v16H3zM9 4v16m6-16v16M3 12h18',form:'M3 4h18v6H3zM3 14h18v6H3zM6 7h1',
  footer:'M3 6h18M3 11h18v8H3z',type:'M4 7V4h16v3M12 4v16m-4 0h8',text:'M3 5h18M3 10h13M3 15h18M3 20h9',
  button:'M5 6h14q3 0 3 3v6q0 3-3 3H5q-3 0-3-3V9q0-3 3-3M9 12h6',check:'M3 3h18v18H3zM7 12l3 3 7-7',
  link:'M9 15l6-6M7 11l-3 3a4 4 0 0 0 6 6l3-3m4-4 3-3a4 4 0 0 0-6-6l-3 3'
};
export function icon(key){
  const make=tag=>document.createElementNS('http://www.w3.org/2000/svg',tag);
  const svg=make('svg'),p=make('path');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  for(const [k,v] of Object.entries({d:paths[key],fill:'none',stroke:'currentColor','stroke-width':1.7,'stroke-linejoin':'round','stroke-linecap':'round'})) p.setAttribute(k,v);
  svg.append(p);
  return svg;
}

export const button=(label,run,key)=>{
  const b=action(label,run);
  if(key)b.prepend(icon(key));
  b.type='button';
  return b;
};
export function field(value){
  const input=node('input','');
  input.value=value;
  input.required=true;
  return input;
}
export function external(href,label){
  const a=node('a','',label);
  a.href=href;a.target='_blank';a.rel='noopener';
  return a;
}
export function compare(before,after){
  const box=node('div','compare');
  box.append(node('pre','',before??'（新文件）'),node('pre','',after??'（移除）'));
  return box;
}
