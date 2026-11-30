// Avoid HTML quotes, tag delimiters, slashes used by HTML comments, and entities.
export const base85Alphabet=Array.from({length:94},(_,i)=>String.fromCharCode(i+33))
  .filter(c=>!['"',"'",'<','>','\\','&','/','`','-'].includes(c)).join('');
