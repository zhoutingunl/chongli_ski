// Keep our existing HTML/SVG presentation templates, but only transfer
// known, passive elements out of an inert template. No URLs or event
// attributes are copied into the live document.
const tags=new Set('b button canvas circle details div ellipse fieldset g h2 h3 header hr i input label legend li ol output p path rect section small span strong summary svg ul'.split(' '));
const attrs=new Set('class id role title type min max step value width height tabindex for open hidden disabled style viewBox d cx cy rx ry r x y x1 x2 y1 y2 fill stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray opacity transform'.split(' '));
const parser=new DOMParser();
function safeStyle(value){
  return value.split(';').every(rule=>/^\s*$|^--[\w-]+:\s*#[\da-f]+$|^background-image:url\(\.\/assets\/art\/fitting-(?:ski|board|pets)\.webp\)$|^background-position:[\d.]+% [\d.]+%$/i.test(rule));
}
function passive(node){
  if(!tags.has(node.localName))return false;
  for(const attr of [...node.attributes]){
    if(!attrs.has(attr.name)&&!attr.name.startsWith('aria-')&&!attr.name.startsWith('data-')){
      node.removeAttribute(attr.name);
    }else if(attr.name==='style'&&!safeStyle(attr.value)){
      node.removeAttribute('style');
    }
  }
  for(const child of [...node.children])if(!passive(child))child.remove();
  return true;
}
export function putMarkup(target,markup){
  const doc=parser.parseFromString('<!doctype html><template>'+markup.replace(/<\/\s*template/gi,'&lt;/template')+'</template>','text/html');
  const fragment=doc.querySelector('template').content;
  for(const child of [...fragment.children])if(!passive(child))child.remove();
  target.textContent='';
  target.appendChild(document.importNode(fragment,true));
  return markup;
}
