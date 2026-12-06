// Bundled into tgcloud/lib/sanitize.js for the isolate runtime. Keep this source
// and its accompanying third-party licenses when updating the bundle.
import { parseFragment } from 'parse5';

const allowed = new Set(['div','p','br','b','strong','i','em','u','s','strike','span','a','ul','ol','li','blockquote','img']);
const discard = new Set(['script','style','iframe','object','embed','form','input','button','textarea','select','svg','math','template','noscript','link','meta','base']);
const voidTags = new Set(['br','img']);
const escape = value => String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

export function sanitizeRichHtml(html) {
  const tree = parseFragment(String(html || ''));
  function render(node) {
    if (node.nodeName === '#text') return escape(node.value);
    if (!node.tagName) return (node.childNodes || []).map(render).join('');
    const tag=node.tagName.toLowerCase();
    // Foreign namespaces and active content are never allowed through.
    if (node.namespaceURI !== 'http://www.w3.org/1999/xhtml' || discard.has(tag)) return '';
    const children = (node.childNodes || []).map(render).join('');
    if (!allowed.has(tag)) return children;
    const attrs = Object.fromEntries((node.attrs || []).map(a => [a.name.toLowerCase(), a.value]));
    let output='';
    if (tag === 'a' && /^https?:\/\/[^\s\x00-\x1f\x7f]+$/i.test(attrs.href || '')) {
      output+=' href="'+escape(attrs.href)+'" rel="noopener noreferrer" target="_blank"';
    }
    if (tag === 'img') {
      if (!/^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(attrs.src || '')) return '';
      output+=' src="'+escape(attrs.src)+'" alt=""';
    }
    const classes=(attrs.class||'').split(/\s+/).filter(x=>['note-img-wrap','note-img-resize','float-right','block'].includes(x));
    if(classes.length)output+=' class="'+classes.join(' ')+'"';
    if(classes.includes('note-img-wrap'))output+=' contenteditable="false"';
    const styles=[];
    for(const declaration of (attrs.style||'').split(';')){
      const [raw,...parts]=declaration.split(':');const prop=raw.trim().toLowerCase(),value=parts.join(':').trim();
      if(prop==='width' && /^(?:[2-9]?[0-9]|100)%$/.test(value))styles.push('width:'+value);
      if(prop==='color' && /^(?:#[0-9a-f]{3,8}|rgb\([\d\s,.%]+\))$/i.test(value))styles.push('color:'+value);
    }
    if(styles.length)output+=' style="'+escape(styles.join(';'))+'"';
    return '<'+tag+output+'>'+ (voidTags.has(tag)?'':children+'</'+tag+'>');
  }
  return (tree.childNodes || []).map(render).join('');
}
