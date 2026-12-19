export function storage(account,token,feedback=false) {
  const partition=feedback?'feedback27':'fall27';
  const rowKey=row=>feedback?row.reviewId:row.person.id;
  async function request(service,path,options={}) {
    const response=await fetch('https://'+account+'.'+service+'.core.windows.net/'+path,{
      ...options,redirect:'manual',signal:AbortSignal.timeout(20000),
      headers:{Authorization:'Bearer '+await token(),'x-ms-version':'2023-11-03','x-ms-date':new Date().toUTCString(),
        Accept:'application/json;odata=nometadata',...options.headers}});
    if (!response.ok) throw Object.assign(Error('Storage request failed'),{status:response.status,code:response.headers.get('x-ms-error-code')});
    return response;
  }
  const path=id=>{
    if (!/^[a-z0-9-]{1,80}$/.test(id)) throw Error('Invalid fixture');
    return "applications(PartitionKey='"+partition+"',RowKey='"+id+"')";
  };
  const encode=row=>JSON.stringify({PartitionKey:partition,RowKey:rowKey(row),Record:JSON.stringify(row)});
  return {
    async list(){
      let query="applications?$filter=PartitionKey%20eq%20'"+partition+"'";
      const rows=[];
      do {
        const res=await request('table',query);
        rows.push(...(await res.json()).value.map(item=>JSON.parse(item.Record)));
        const next=res.headers.get('x-ms-continuation-nextpartitionkey');
        if(!next)break;
        query="applications?$filter=PartitionKey%20eq%20'"+partition+"'&NextPartitionKey="+encodeURIComponent(next)+'&NextRowKey='+encodeURIComponent(res.headers.get('x-ms-continuation-nextrowkey')||'');
      } while(true);
      return rows;
    },
    async get(id){
      const res=await request('table',path(id));
      return {row:JSON.parse((await res.json()).Record),etag:res.headers.get('etag')};
    },
    async put(row,etag){
      if(!etag)throw Error('Missing concurrency token');
      await request('table',path(rowKey(row)),{method:'PUT',body:encode(row),headers:{'Content-Type':'application/json','If-Match':etag}});
    },
    async insert(row){
      await request('table','applications',{method:'POST',body:encode(row),headers:{'Content-Type':'application/json'}});
    },
    async blob(name,body){
      const options=body ? {method:'PUT',headers:{'x-ms-blob-type':'BlockBlob','If-None-Match':'*','Content-Type':'text/plain'},body} : {};
      const res=await request('blob','transcripts/'+encodeURIComponent(name),options);
      if(!body)return Buffer.from(await res.arrayBuffer());
    }
  };
}
