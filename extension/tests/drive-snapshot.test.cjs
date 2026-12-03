const test=require('node:test'),assert=require('node:assert/strict');
const drive=require('../drive-snapshot.js'),local=require('../local-import.js');
const folder='application/vnd.google-apps.folder', key='synthetic-test-api-key', pcb='(kicad_pcb)';
const json=body=>new Response(JSON.stringify(body));

test('parses only public Google Drive file and folder URL shapes',()=>{
 assert.deepEqual(drive.parse('https://drive.google.com/drive/u/0/folders/root?resourcekey=0-example&usp=sharing'),{origin:'https://www.googleapis.com',id:'root',resourceKey:'0-example'});
 assert.equal(drive.parse('https://drive.google.com/file/d/design/view').id,'design');
 for(const url of ['https://drive.google.com.example/drive/folders/root','https://me@drive.google.com/drive/folders/root','https://drive.google.com/drive/folders/root?resourcekey=a&resourcekey=b'])assert.equal(drive.parse(url),null);
});

test('imports nested and paginated Drive files with scoped resource keys',async()=>{
 const requests=[];
 const fetch=async(value,init)=>{
  const url=new URL(value),params=url.searchParams;requests.push(url);
  assert.equal(url.origin,drive.origin);assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');
  assert.equal(init.headers['X-Goog-Api-Key'],key);assert.equal(url.search.includes(key),false);
  if(url.pathname.endsWith('/root'))return json({id:'root',name:'Encoder',mimeType:folder,resourceKey:'root-key'});
  if(url.pathname.endsWith('/files')){
   if(params.get('q').includes("'nested'")){
    assert.equal(init.headers['X-Goog-Drive-Resource-Keys'],'nested/nested-key');
    return json({files:[{id:'source',name:'Encoder.kicad_pcb',mimeType:'application/octet-stream',size:String(pcb.length),resourceKey:'file-key'}]});
   }
   assert.equal(init.headers['X-Goog-Drive-Resource-Keys'],'root/root-key');
   assert.equal(params.get('supportsAllDrives'),'true');
   return params.get('pageToken')?json({files:[]}):json({nextPageToken:'continuation',files:[{id:'nested',name:'src',mimeType:folder,resourceKey:'nested-key'}]});
  }
  assert.equal(url.pathname,'/drive/v3/files/source');assert.equal(params.get('alt'),'media');
  assert.equal(init.headers['X-Goog-Drive-Resource-Keys'],'source/file-key');return new Response(pcb);
 };
 const result=await drive.load(drive.parse('https://drive.google.com/drive/folders/root?resourcekey=root-key'),{key,fetch,importFiles:local.readFiles});
 assert.equal(result.project.name,'Encoder');
 assert.deepEqual(result.project.files,[{path:'src/Encoder.kicad_pcb',content:pcb}]);
 assert.equal(requests.length,5);
});

test('rejects out-of-budget or ambiguous Drive listings before reading media',async()=>{
 const source=drive.parse('https://drive.google.com/drive/folders/root');
 for(const [listing,pattern] of [
  [{incompleteSearch:true,files:[]},/incomplete/],
  [{files:[],nextPageToken:'loop'},/pagination/],
  [{files:[{id:'file',name:'../out.kicad_pcb',mimeType:'text/plain',size:'10'}]},/invalid project entry/],
  [{files:[{id:'file',name:'board.kicad_pcb',mimeType:'text/plain',size:'700000000'}]},/size limit/]
 ]){
  await assert.rejects(()=>drive.load(source,{key,importFiles:local.readFiles,fetch:async url=>url.includes('/root?')?json({id:'root',name:'board',mimeType:folder}):json(listing)}),pattern);
 }
 await assert.rejects(()=>drive.load(source,{key,importFiles:local.readFiles,fetch:async()=>new Response('',{status:403})}),/public sharing/);
});
