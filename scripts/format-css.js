// Simple whitespace formatter for this project's authored CSS.
import { readFileSync,writeFileSync } from 'node:fs';
let src=readFileSync('src/styles.css','utf8'),out='',indent=0,line='',quote='',comment=false,parens=0;
const flush=()=>{if(line.trim())out+='  '.repeat(Math.max(0,indent))+line.trim()+'\n';line='';};
for(let i=0;i<src.length;i++){
  const c=src[i],next=src[i+1];
  if(comment){line+=c;if(c==='*'&&next==='/'){line+=next;i++;comment=false;flush();}continue;}
  if(quote){line+=c;if(c==='\\'){line+=src[++i]??'';}else if(c===quote)quote='';continue;}
  if(c==='/'&&next==='*'){flush();line='/*';i++;comment=true;continue;}
  if(c==='"'||c==="'"){quote=c;line+=c;continue;}
  if(c==='(')parens++;if(c===')')parens--;
  if(!parens&&c==='{'){line=line.trim()+' {';flush();indent++;}
  else if(!parens&&c==='}'){flush();indent--;line='}';flush();}
  else if(!parens&&c===';'){line+=';';flush();}
  else if(c==='\n'||c==='\r'){if(line&&!line.endsWith(' '))line+=' ';}
  else line+=c;
}
flush();
writeFileSync('src/styles.css',out);
console.log('Formatted authored CSS.');
