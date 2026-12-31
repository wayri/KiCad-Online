const test=require('node:test'),assert=require('node:assert/strict');
global.KiCadGitHub=require('../parsing.js');const launch=require('../project-launch.js');

test('fabrication blob links open the dedicated saved-source viewer, including jobs and Excellon',()=>{
 for(const file of ['fabrication/board.gbrjob','fabrication/board.drl','fabrication/board.xln','fabrication/board.xnc','fabrication/board.exc','fabrication/board.nc','fabrication/top.gbr']){
  const sha='f'.repeat(40),info=launch.context('https://github.com/org/board/blob/'+sha+'/'+file,{repository:'org/board',file,head:sha});
  assert.equal(info.kind,'drawing');const url=new URL(launch.viewerURL(info,file,p=>'chrome-extension://test/'+p));
  assert.equal(url.pathname,'/gerber-viewer.html');assert.equal(url.searchParams.get('ref'),sha);assert.equal(url.searchParams.get('file'),file);
 }
});
test('repository launch preserves root, branch, nested namespace and explicit blob identity',()=>{
 assert.equal(launch.context('https://github.com/owner/repo').ref,'HEAD');
 assert.equal(launch.context('https://github.com/owner/repo/tree/release/design/folder',{ref:'release/design'}).ref,'release/design');
 assert.throws(()=>launch.context('https://github.com/owner/repo/tree/release/design/folder'),/ambiguous/);
 const info=launch.context('https://github.com/owner/repo/blob/release/design/sub/root.kicad_sch',{file:'sub/root.kicad_sch',ref:'release/design',head:'a'.repeat(40)});
 const url=new URL(launch.viewerURL(info,info.file,p=>'moz-extension://test/'+p));assert.equal(url.pathname,'/browser-viewer.html');assert.equal(url.searchParams.get('head'),'a'.repeat(40));assert.equal(url.searchParams.get('file'),'sub/root.kicad_sch');
 const gitlab=launch.context('https://gitlab.com/group/sub/repo');assert.equal(gitlab.repository,'group/sub/repo');assert.equal(gitlab.provider,'gitlab');
 assert.equal(launch.context('https://github.com/owner/repo/issues/42').ref,'HEAD');
});
test('direct file launch accepts separately supplied exact branch and commit metadata without losing slash refs',()=>{
 const sha='c'.repeat(40),file='HARDWARE/ESP32-PoE-hardware-revision-M2/ESP32-PoE_Rev_M2.kicad_pcb',source='https://github.com/OLIMEX/ESP32-POE/blob/feature/models/'+file;
 const info=launch.context(source,{ref:'feature/models',sha});assert.equal(info.kind,'drawing');assert.equal(info.repository,'OLIMEX/ESP32-POE');assert.equal(info.file,file);assert.equal(info.head,sha);
 const url=new URL(launch.viewerURL(info,file,p=>'chrome-extension://test/'+p));assert.equal(url.searchParams.get('head'),sha);assert.equal(url.searchParams.get('file'),file);assert.equal(url.searchParams.get('historyBranch'),'feature/models');
 const project=launch.context(source.replace('.kicad_pcb','.kicad_pro'),{ref:'feature/models',sha});assert.equal(project.kind,'drawing');assert.equal(new URL(launch.viewerURL(project,project.file,p=>'chrome-extension://test/'+p)).pathname,'/project-viewer.html');
});
test('launcher rejects credential-bearing locations and unsafe project paths',()=>{
 assert.equal(launch.context('https://user:secret@github.com/owner/repo'),null);assert.equal(launch.context('http://github.com/owner/repo'),null);
 for(const file of ['../board.kicad_pro','/board.kicad_pro','javascript:bad.kicad_pro','file.txt'])assert.throws(()=>launch.viewerURL({repository:'owner/repo',sha:'a'.repeat(40)},file,p=>p));
 const url=launch.viewerURL({repository:'owner/repo',sha:'a'.repeat(40)},'design/board.kicad_pro',p=>'chrome-extension://test/'+p);assert.equal(new URL(url).pathname,'/project-viewer.html');
});

test('fresh launches preserve incoming named branches while explicit historical URLs remain pinned',()=>{
 const getURL=p=>'chrome-extension://test/'+p,commit='a'.repeat(40),file='design/board.kicad_pcb';
 const named=launch.context('https://github.com/owner/repo/blob/feature/models/'+file,{ref:'feature/models',head:commit,file});
 let url=new URL(launch.firstOpenURL(named,getURL));assert.equal(url.pathname,'/project-launcher.html');assert.equal(url.searchParams.get('ref'),'feature/models');assert.equal(url.searchParams.get('source'),'https://github.com/owner/repo/tree/feature/models');assert.equal(url.searchParams.get('current'),file);
 const historical=launch.context('https://github.com/owner/repo/blob/'+commit+'/'+file);
 url=new URL(launch.firstOpenURL(historical,getURL));assert.equal(url.pathname,'/browser-viewer.html');assert.equal(url.searchParams.get('head'),commit);
});
test('the toolbar retains a matching branch on non-drawing blobs but ignores stale host metadata',()=>{
 for(const root of ['https://github.com/team/repo','https://gitlab.com/group/team/repo/-']){
  const source=root+'/blob/feature/pcb/docs/README.md';
  assert.equal(launch.context(source,{ref:'feature/pcb'}).source,root+'/tree/feature/pcb');
  assert.equal(launch.context(source,{ref:'stale'}).ref,'HEAD');
 }
});
test('branch picker resolves named comparisons, shows the default branch, and offers sign-in on failure',async t=>{
 const node=()=>({children:[],append(...nodes){this.children.push(...nodes);},replaceChildren(...nodes){this.children=nodes;},setAttribute(){},addEventListener(type,fn){this[type]=fn;}});
 const doc={createElement:node,addEventListener(){}},holder={...node(),ownerDocument:doc},actions=[],sha='b'.repeat(40);
 const previous=global.chrome;t.after(()=>{global.chrome=previous;});global.chrome={runtime:{openOptionsPage:()=>actions.push('settings')}};
 launch.mountBranchPicker(holder,{defaultBranch:true,load:async()=>({branches:[{name:'prod',isDefault:true},{name:'fix/test'}]}),resolve:async()=>({sha}),onCompare:(name,id)=>actions.push([name,id])});
 const [menu]=holder.children,[trigger,form]=menu.children,[choices,,open,compare]=form.children;
 menu.open=true;await menu.toggle();assert.equal(trigger.children[0].textContent,'prod');
 choices.value='fix/test';choices.change();assert.equal(compare.disabled,false);assert.equal(open.disabled,false);
 await compare.onclick();assert.deepEqual(actions,[['fix/test',sha]]);assert.equal(menu.open,false);
 launch.mountBranchPicker(holder,{load:async()=>{throw Error('access denied');}});
 const failed=holder.children[1];failed.open=true;await failed.toggle();
 const signIn=failed.children[1].children.at(-1);assert.equal(signIn.hidden,false);signIn.onclick();assert.equal(actions.at(-1),'settings');
});
test('direct commit and PR launches retain exact website revision context',()=>{
 const sha='a'.repeat(40);for(const suffix of ['commit/'+sha,'pull/12/commits/'+sha]){const info=launch.context('https://github.com/owner/repo/'+suffix);assert.equal(info.ref,sha);assert.equal(info.revisionKind,'commit');}
 for(const suffix of ['pull/12','pull/12/files','pull/12/checks']){const info=launch.context('https://github.com/owner/repo/'+suffix);assert.equal(info.ref,null);assert.equal(info.pullNumber,12);}
 for(const suffix of ['commit/not-a-sha','pull/0','pull/12/other'])assert.throws(()=>launch.context('https://github.com/owner/repo/'+suffix),/cannot be resolved/);
 const info={repository:'owner/repo',headRepository:'fork/board',sha,pullNumber:12,pullRepository:'owner/repo'};
 for(const file of ['board.kicad_pro','board.kicad_pcb']){const u=new URL(launch.viewerURL(info,file,p=>'chrome-extension://test/'+p));assert.equal(u.searchParams.get('head'),sha);assert.equal(u.searchParams.get('pullNumber'),'12');assert.equal(u.searchParams.get('pullRepository'),'owner/repo');assert.equal(u.searchParams.get('headRepository'),'fork/board');assert.equal(u.searchParams.has('base'),false);}
});
