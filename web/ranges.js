export const encoder = new TextEncoder();
export const decoder = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
export const normalize = text => text.replace(/\r\n?/g,'\n');
export function splice(text, changes) {
  const bytes=encoder.encode(text);
  const parts=[];
  let cursor=0;
  for (const {start,end,value} of changes.sort((a,b)=>a.start-b.start || a.end-b.end)) {
    if (start<cursor || end<start || end>bytes.length) throw new Error('元素位置已改变，请重新选择');
    parts.push(decoder.decode(bytes.subarray(cursor,start)),value);
    cursor=end;
  }
  return parts.join('')+decoder.decode(bytes.subarray(cursor));
}
export function rawOffset(raw,index){
  let p=0;
  while(index-->0 && p<raw.length){
    if(raw[p]==='\r' && raw[p+1]==='\n') p++;
    p++;
  }
  return p;
}
export function typed(raw, value, newline) {
  const old=normalize(raw);
  let lo=0, tail=0;
  while (lo<old.length && old[lo]===value[lo]) lo++;
  while (tail<Math.min(old.length,value.length)-lo && old.at(-1-tail)===value.at(-1-tail)) tail++;
  const offset=i=>rawOffset(raw,i);
  return raw.slice(0,offset(lo))+value.slice(lo,value.length-tail).replaceAll('\n',newline)+raw.slice(offset(old.length-tail));
}
export function escape(value) {
  const entities={'&':'amp','<':'lt','>':'gt','"':'quot','{':'#123','}':'#125','@':'#64'};
  return value.replace(/[&<>"{}@]/g,c=>'&'+entities[c]+';');
}

export function attribute(n,key,value,raw){
  const old=n.attrs[key];
  const literal=typeof value==='string' && value && ['class','title','aria-label'].includes(key)?{node:n,key,value}:null;
  // Preserve original case, spacing and quoting around a literal attribute.
  if(old && typeof value==='string' && value && raw){
    const original=decoder.decode(encoder.encode(raw).subarray(old.start,old.end));
    const quoted=original.match(/^([^=]+=\s*)(["'])([\s\S]*)\2$/);
    if(quoted){
      const content=escape(value).replaceAll("'",'&#39;');
      return {literal,start:old.start+encoder.encode(quoted[1]).length+1,end:old.end-1,value:content};
    }
  }
  return {literal,start:old?.start ?? n.at,end:old?.end ?? n.at,
    value:value==='' || value===false ? '' : (old?'':' ')+key+(value===true?'':'="'+escape(value)+'"')};
}
