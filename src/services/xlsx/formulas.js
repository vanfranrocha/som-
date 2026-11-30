// Interpret a small, auditable subset. Formulas are never executed as code.
export function inspectFormula(text, readCell) {
  if (!text) return null
  const source = text.replace(/^=/,'').replace(/\s/g,'')
  const tokens = source.match(/\$?[A-Z]{1,3}\$?\d+|SUM|\d*\.\d+|\d+|[():,;+*/-]/gi) || []
  if (source.length>1500 || tokens.length>250 || tokens.join('')!==source) return null
  let index=0
  const cellReference=/^\$?[A-Z]{1,3}\$?\d+$/i
  function readRange(first,last) {
    const decode=ref=>{
      const [,letters,row]=ref.replace(/\$/g,'').toUpperCase().match(/^([A-Z]+)(\d+)$/)
      return {col:[...letters].reduce((col,char)=>col*26+char.charCodeAt(0)-64,0),row:Number(row)}
    }
    const encode=column=>{
      let letters=''
      for(let n=column;n>0;n=Math.floor((n-1)/26))letters=String.fromCharCode(65+(n-1)%26)+letters
      return letters
    }
    const a=decode(first),b=decode(last)
    const r1=Math.min(a.row,b.row),r2=Math.max(a.row,b.row),c1=Math.min(a.col,b.col),c2=Math.max(a.col,b.col)
    if((r2-r1+1)*(c2-c1+1)>10000)throw Error()
    let value=0
    for(let r=r1;r<=r2;r++)for(let c=c1;c<=c2;c++){
      const cell=readCell(encode(c)+r)
      if(cell?.t==='e'||cell?.f&&cell.v==null)throw Error()
      if(cell?.t==='n')value+=cell.v
    }
    return {value,text:first+':'+last,range:true}
  }
  function atom() {
    const token=tokens[index++]
    if(token?.toUpperCase()==='SUM'){
      if(tokens[index++]!=='(')throw Error()
      const args=[]
      for(;;){
        const first=tokens[index],last=tokens[index+2]
        if(cellReference.test(first||'')&&tokens[index+1]===':'&&cellReference.test(last||'')){
          args.push(readRange(first,last));index+=3
        }else if(cellReference.test(first||'')&&[',',';',')'].includes(tokens[index+1])){
          const cell=readCell(first.replace(/\$/g,'').toUpperCase())
          if(cell?.t==='e'||cell?.f&&cell.v==null)throw Error()
          args.push({value:cell?.t==='n'?cell.v:0,text:first})
          index++
        }else args.push(expression(0))
        const separator=tokens[index++]
        if(separator===')')break
        if(separator!==','&&separator!==';')throw Error()
      }
      return {value:args.reduce((sum,arg)=>sum+arg.value,0),text:'SUM('+args.map(arg=>arg.text).join(',')+')',args}
    }
    if (token==='(') {
      const node=expression(0)
      if(tokens[index++]!==')')throw Error()
      return node
    }
    if (token==='+'||token==='-') {
      const node=atom()
      return {value:token==='-'?-node.value:node.value,text:token+node.text}
    }
    if (/^\$?[A-Z]/i.test(token||'')) {
      const cell=readCell(token.replace(/\$/g,'').toUpperCase())
      if (cell?.t!=='n'||!Number.isFinite(cell.v))throw Error()
      return {value:cell.v,text:token}
    }
    if (!token || !/^\d*\.?\d+$/.test(token))throw Error()
    return {value:Number(token),text:token}
  }
  const precedence={'+':1,'-':1,'*':2,'/':2}
  function expression(minimum) {
    let node=atom()
    while (precedence[tokens[index]]>=minimum) {
      const op=tokens[index++], left=node, right=expression(precedence[op]+1)
      const value=op==='+'?left.value+right.value:op==='-'?left.value-right.value:op==='*'?left.value*right.value:left.value/right.value
      if(!Number.isFinite(value))throw Error()
      node={op,left,right,value,text:`(${left.text}${op}${right.text})`}
    }
    return node
  }
  try{
    const root=expression(1)
    return index===tokens.length?root:null
  }catch{return null}
}
export function additionTerms(tree) {
  if (!tree) return []
  if(tree.op==='+')return [...additionTerms(tree.left),...additionTerms(tree.right)]
  return tree.args?.length>1&&!tree.args.some(arg=>arg.range)?tree.args.flatMap(additionTerms):[tree]
}
