export function readLocalWorkbook(file, signal) {
  if(file.size>12_000_000) return Promise.reject(Error('O arquivo excede 12 MB.'))
  return file.arrayBuffer().then(buffer=>new Promise((resolve,reject)=>{
    if(signal?.aborted){reject(new DOMException('Leitura cancelada.','AbortError'));return}
    const worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'})
    function finish(error,result){
      worker.terminate()
      clearTimeout(timeout)
      signal?.removeEventListener('abort',abort)
      if(error)reject(error)
      else resolve(result)
    }
    const abort=()=>finish(new DOMException('Leitura cancelada.','AbortError'))
    const timeout=setTimeout(()=>finish(Error('A leitura ultrapassou o tempo limite.')),30000)
    signal?.addEventListener('abort',abort,{once:true})
    worker.onmessage=({data})=>finish(data.error?Error(data.error):null,data.result)
    worker.onerror=()=>finish(Error('Falha ao ler o arquivo XLSX.'))
    try{worker.postMessage(buffer,[buffer])}catch(error){finish(error)}
  }))
}
