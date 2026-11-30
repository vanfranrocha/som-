import { analyzeWorkbook } from './analyze.js'
self.onmessage=({data})=>{
  try{self.postMessage({result:analyzeWorkbook(data)})}
  catch(error){self.postMessage({error:error.message||'Não foi possível analisar a planilha.'})}
}
