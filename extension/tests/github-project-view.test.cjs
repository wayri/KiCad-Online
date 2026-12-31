const test=require('node:test'),assert=require('node:assert/strict');
const {create}=require('../github-project-view.js'),data=require('../browser-data.js'),paths=require('../parsing.js');
const fixture=require('./fixtures/github-model-discovery/olimex-m2-index.json');

test('oversized folder metadata recovers only verified same-name project drawings at the pinned commit',async()=>{
 const reads=[],file='design/Board.kicad_pro',sources=new Map([[file,'{}'],['design/Board.kicad_sch','(kicad_sch)']]);
 const api=create({data,paths,buffer:{inventory:async()=>{throw Object.assign(Error('Metadata exceeds limit'),{code:'GITHUB_PAGE_TOO_LARGE'});},file:async(repository,sha,path,limit)=>{reads.push({repository,sha,path,limit});return sources.get(path)??null;}}});
 const result=await api.read({type:'project-inventory',repository:'public/board',ref:fixture.sha,file});
 assert.deepEqual(result.files.map(item=>item.path),[file,'design/Board.kicad_sch']);assert.equal(result.snapshotRef,fixture.sha);assert.match(result.warnings.join(' '),/incomplete/);
 assert.deepEqual(reads.map(item=>item.path),[file,'design/Board.kicad_sch','design/Board.kicad_pcb']);assert.ok(reads.every(item=>item.repository==='public/board'&&item.sha===fixture.sha&&item.limit===data.fileByteLimit(item.path)));
});

test('legacy project recovery uses legacy same-name companions and never guesses missing files',async()=>{
 const reads=[],api=create({data,paths,buffer:{inventory:async()=>{throw Object.assign(Error('No tree'),{code:'GITHUB_TREE_UNAVAILABLE'});},file:async(repository,sha,path)=>{reads.push(path);return path==='board.pro'?'':null;},asset:async(repository,sha,path)=>{reads.push(path);return null;}}});
 const result=await api.read({type:'project-inventory',repository:'public/legacy',ref:fixture.sha,file:'board.pro'});
 assert.deepEqual(reads,['board.pro','board.sch','board.brd']);assert.deepEqual(result.files.map(item=>item.path),['board.pro']);assert.match(result.warnings.join(' '),/incomplete/);
});

test('all eligible metadata failures use bounded recovery while companion overflow and mid-read cancellation stop it',async()=>{
 for(const code of ['GITHUB_TREE_UNAVAILABLE','GITHUB_TREE_INCOMPLETE','GITHUB_JSON_PAYLOAD_LIMIT']){
  const api=create({data,paths,buffer:{inventory:async()=>{throw Object.assign(Error('Metadata unavailable'),{code});},file:async()=> '{}'}});
  assert.equal((await api.read({type:'project-inventory',repository:'public/board',ref:fixture.sha,file:'board.kicad_pro'})).files.length,3);
 }
 for(const cancel of [false,true]){
  const controller=new AbortController(),reads=[],overflow=Object.assign(Error('Source too large'),{code:'GITHUB_SOURCE_TOO_LARGE'});
  const api=create({data,paths,buffer:{inventory:async()=>{throw Object.assign(Error('Metadata unavailable'),{code:'GITHUB_PAGE_TOO_LARGE'});},file:async(repository,sha,path)=>{reads.push(path);if(path.endsWith('.kicad_sch')){if(cancel)controller.abort();else throw overflow;}return '{}';}}});
  await assert.rejects(api.read({type:'project-inventory',repository:'public/board',ref:fixture.sha,file:'board.kicad_pro'},controller.signal),error=>cancel?error.name==='AbortError':error===overflow);
  assert.deepEqual(reads,['board.kicad_pro','board.kicad_sch']);
 }
});

test('project recovery preserves access, revision, source-limit and unknown failures without probes',async()=>{
 for(const code of ['GITHUB_WEBSITE_DENIED','GITHUB_WEBSITE_NOT_FOUND','GITHUB_SOURCE_TOO_LARGE','GITHUB_REVISION_MISMATCH',undefined]){
  const failure=Object.assign(Error('Failure'),{code}),api=create({data,paths,buffer:{inventory:async()=>{throw failure;},file:async()=>assert.fail('must not probe after access or unknown failure')}});
  await assert.rejects(api.read({type:'project-inventory',repository:'public/board',ref:fixture.sha,file:'board.kicad_pro'}),error=>error===failure);
 }
});

test('project recovery does not hide a missing project, source denial or cancellation',async()=>{
 for(const stage of ['missing','denied','cancelled']){
  const controller=new AbortController(),reads=[],failure=Object.assign(Error('Denied'),{code:'GITHUB_WEBSITE_DENIED'});
  const api=create({data,paths,buffer:{inventory:async()=>{if(stage==='cancelled')controller.abort();throw Object.assign(Error('No metadata'),{code:'GITHUB_PAGE_TOO_LARGE'});},file:async(repository,sha,path)=>{reads.push(path);if(stage==='missing')return null;if(path.endsWith('.kicad_sch'))throw failure;return '{}';}}});
  await assert.rejects(api.read({type:'project-inventory',repository:'public/board',ref:fixture.sha,file:'board.kicad_pro'},controller.signal),error=>stage==='denied'?error===failure:stage==='missing'?/unavailable/.test(error.message):error.code==='GITHUB_PAGE_TOO_LARGE');
  assert.deepEqual(reads,stage==='cancelled'?[]:stage==='missing'?['board.kicad_pro']:['board.kicad_pro','board.kicad_sch']);
 }
});

test('a pinned OLIMEX PCB path opens from exact bytes even when its folder listing is unavailable',async()=>{
 const reads=[],api=create({data,paths,buffer:{directory:async()=>{throw Error('GitHub did not expose a directory tree');},file:async(repository,sha,file)=>{reads.push({repository,sha,file});return '(kicad_pcb (version 20240108))';}}});
 const files=await api.read({type:'project',repository:fixture.repository,ref:fixture.sha,file:fixture.boardPath});
 assert.equal(files.length,1);assert.equal(files[0].path,fixture.boardPath);assert.equal(files.recentSnapshotRef,fixture.sha);assert.equal(reads.length,1);assert.deepEqual(reads[0],{repository:fixture.repository,sha:fixture.sha,file:fixture.boardPath});
});

test('a direct schematic still loads its saved children when optional parent discovery cannot list folders',async()=>{
 const files=new Map([['design/root.kicad_sch','(kicad_sch (sheet (property "Sheetfile" "../shared/child.kicad_sch")))'],['shared/child.kicad_sch','(kicad_sch)']]),reads=[];
 const api=create({data,paths,buffer:{directory:async()=>{throw Error('Folder metadata unavailable');},inventory:async()=>{throw Error('Must not crawl unrelated repository folders');},file:async(repository,sha,file)=>{reads.push(file);return files.get(file)??null;}}});
 const result=await api.read({type:'project',repository:'public/hierarchy',ref:fixture.sha,file:'design/root.kicad_sch'});
 assert.deepEqual(result.map(file=>file.path),['design/root.kicad_sch','shared/child.kicad_sch']);assert.match(result[0].discoveryWarning,/Parent-sheet discovery was incomplete/);assert.equal(reads.includes('shared/child.kicad_sch'),true);
});

test('website project loads case-distinct and compacted subsheet directories even after an exact child succeeds',async()=>{
 const root='design/root.kicad_sch';
 const sheet=path=>'(sheet (property "Sheetfile" "'+path+'"))';
 const files=new Map([
  [root,'(kicad_sch '+[
   'channels/monitor.kicad_sch','CHANNELS/control.kicad_sch','channels/units/ADC.kicad_sch',
   'CHANNELS/twin.kicad_sch','channels/units/adc.kicad_sch'
  ].map(sheet).join(' ')+')'],
  ['design/channels/monitor.kicad_sch','(kicad_sch)'],
  ['design/Channels/control.kicad_sch','(kicad_sch)'],
  ['design/Channels/Units/adc.kicad_sch','(kicad_sch '+sheet('../../../shared/reference.kicad_sch')+')'],
  ['design/channels/twin.kicad_sch','(kicad_sch)'],
  ['design/Channels/twin.kicad_sch','(kicad_sch)'],
  ['shared/reference.kicad_sch','(kicad_sch)']
 ]);
 const directories=new Map([
  ['', ['design','shared']],
  ['design',['design/channels','design/Channels']],
  ['design/Channels',['design/Channels/Units']],
 ]);
 const requests=[];
 const api=create({data,paths,buffer:{
  directory:async(_repository,sha,dir)=>{
   assert.equal(sha,fixture.sha);
   requests.push(dir);
   const directoriesAtPath=(directories.get(dir)||[]).map(path=>({path,type:'directory'}));
   if(dir==='design')directoriesAtPath.push({path:'design/Channels/Units',type:'directory',hasSimplifiedPath:true});
   return {items:[...directoriesAtPath,...[...files.keys()].filter(path=>path.split('/').slice(0,-1).join('/')===dir).map(path=>({path,type:'file'}))]};
  },
  inventory:async()=>assert.fail('A partially loaded hierarchy should not trigger a full repository crawl'),
  file:async(_repository,sha,path)=>{assert.equal(sha,fixture.sha);return files.get(path)??null;}
 }});
 const result=await api.read({type:'project',repository:'public/hierarchy',ref:fixture.sha,file:root});
 assert.equal(result.recentSnapshotRef,fixture.sha);
 assert.deepEqual(new Set(result.map(file=>file.path)),new Set([
  root,'design/channels/monitor.kicad_sch','design/Channels/control.kicad_sch',
  'design/Channels/Units/adc.kicad_sch','shared/reference.kicad_sch'
 ]));
 assert.equal(result.length,5);
 assert.match(result[0].discoveryWarning,/CHANNELS\/twin\.kicad_sch/);
 assert.doesNotMatch(result[0].discoveryWarning,/control|ADC|adc/);
 for(const dir of ['design/channels','design/Channels','design/Channels/Units'])assert.ok(requests.includes(dir));
});

test('a direct leaf recovers its saved hierarchy through the website inventory when optional directory metadata is unavailable',async()=>{
 const files=new Map([['design/sheets/child.kicad_sch','(kicad_sch)'],['design/root.kicad_sch','(kicad_sch (sheet (property "Sheetfile" "sheets/child.kicad_sch")))']]),reads=[];
 const api=create({data,paths,buffer:{directory:async()=>{throw Error('Folder metadata unavailable');},inventory:async()=>({sha:fixture.sha,files:[...files.keys()].map(path=>({path,size:0})),warnings:[]}),file:async(repository,sha,file)=>{reads.push({sha,file});return files.get(file)??null;}}});
 const result=await api.read({type:'project',repository:'public/hierarchy',ref:fixture.sha,file:'design/sheets/child.kicad_sch'});
 assert.deepEqual(result.map(file=>file.path),['design/root.kicad_sch','design/sheets/child.kicad_sch']);assert.equal(result[0].discoveryWarning,undefined);assert.ok(reads.every(read=>read.sha===fixture.sha));
});

test('companion discovery retains nested drawings and widens to sibling folders only when needed',async()=>{
 const inventories=[],local=[{path:'design/sch/root.kicad_sch',size:0},{path:'design/sch/child/sub.kicad_sch',size:0}],wide=[...local,{path:'design/pcb/board.kicad_pcb',size:0}];
 const api=create({data,paths,buffer:{inventory:async(repository,sha,signal,options)=>{inventories.push({sha,options});return {snapshotRef:sha,files:options.scoped?local:wide,warnings:[]};}}});
 const result=await api.read({type:'drawing-files',repository:'public/hierarchy',ref:fixture.sha,file:'design/sch/root.kicad_sch'});
 assert.deepEqual(result.files,wide.map(file=>file.path).sort());assert.equal(result.snapshotRef,fixture.sha);assert.equal(inventories.length,2);assert.equal(inventories[0].options.scoped,true);assert.equal(inventories[1].options.scoped,undefined);assert.ok(inventories.every(read=>read.sha===fixture.sha));
 const onlyLocal=create({data,paths,buffer:{inventory:async(repository,sha,signal,options)=>{assert.equal(options.scoped,true,'do not widen a usable local project inventory');return {snapshotRef:sha,files:wide,warnings:[]};}}});
 assert.deepEqual((await onlyLocal.read({type:'drawing-files',repository:'public/hierarchy',ref:fixture.sha,file:'design/sch/root.kicad_sch'})).files,result.files);
});

test('preview uses bounded raw GitHub bytes and never falls back to text retrieval',async()=>{
 const file='sim/wave.txt',request={type:'project-file',repository:'public/board',ref:fixture.sha,file,previewOnly:true};
 let content=Buffer.from('time voltage');
 const api=create({data,paths,buffer:{
  file:async()=>assert.fail('Preview cannot use GitHub JSON blob fallback.'),
  asset:async(repository,sha,path,limit)=>{
   assert.deepEqual([repository,sha,path,limit],[request.repository,fixture.sha,file,512*1024]);
   return content&&{base64:content.toString('base64')};
  }
 }});
 assert.deepEqual(await api.read(request),{path:file,content:'time voltage',snapshotRef:fixture.sha});
 content=Buffer.alloc(512*1024+1,65);
 await assert.rejects(api.read(request),/512 KiB/);
 content=null;
 await assert.rejects(api.read(request),/preview is unavailable/);
});

test('metadata-only detection can find Altium beside a KiCad project without fetching drawings',async()=>{
 const api=create({data,paths,buffer:{
  inventory:async(_repository,sha,_signal,{scoped})=>{
   assert.equal(scoped,false);
   return {snapshotRef:sha,files:[{path:'design/KiCad.kicad_pro'},{path:'other/Altium.PrjPcb'}],warnings:[]};
  },
  file:async()=>{throw Error('Format detection must not read file contents');}
 }});
 const result=await api.read({type:'project-inventory',repository:'public/board',ref:fixture.sha,file:'design/KiCad.kicad_pro',formatOnly:true});
 assert.deepEqual(result,{format:'mixed',snapshotRef:fixture.sha});
});
