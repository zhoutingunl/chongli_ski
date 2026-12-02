import postcss from 'postcss';

// The host can hold its viewport in portrait. In that case the landscape app
// turns clockwise, so its width uses the host's height and vice versa. Compile
// the shared breakpoints for both cases; no container-query support is needed.
export function landscapeMedia(media){
  return media.split(',').flatMap(raw=>{
    const query=raw.trim();
    if(/\(orientation\s*:\s*portrait\)/i.test(query))return [];
    const sideways=query.replace(/\b(width|height)(?=\s*:)/g,term=>term==='width'?'height':'width');
    if(/\(orientation\s*:\s*landscape\)/i.test(query))
      return [query,sideways.replace(/\(orientation\s*:\s*landscape\)/i,'(orientation: portrait)')];
    if(sideways!==query)return [`(orientation: landscape) and ${query}`,`(orientation: portrait) and ${sideways}`];
    return [query];
  }).join(', ');
}

export function landscapeStyles(css){
  const sheet=postcss.parse(css);
  sheet.walkAtRules('media',rule=>{
    const mapped=landscapeMedia(rule.params);
    if(mapped)rule.params=mapped;
    else rule.remove();
  });
  sheet.walkDecls(decl=>{
    decl.value=decl.value.replace(/(-?(?:\d*\.)?\d+)(?:[dsl]?v)([wh])\b/g,(_,n,axis)=>`calc(${n} * var(--tool-v${axis}))`);
  });
  return sheet.toString();
}
