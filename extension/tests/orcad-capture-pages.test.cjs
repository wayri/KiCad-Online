const test = require('node:test');
const assert = require('node:assert/strict');
const orcad = require('../orcad-allegro-importer.js');
const browser = require('../browser-data.js');
const render = require('../schematic-renderer.js');
const diff = require('../design-diff.js');

const edif = `(edif TEST (library DEV (cell RES (view S (interface (port A)(port B)))))
  (design Root (contents
    (page (rename P1 "Power") (instance (rename id1 "R12") (viewRef S (cellRef RES))
      (transform (origin (pt 100 200))) (property (rename VAL "Part Value") (string "22k")))
      (net IN (joined (portRef A (instanceRef id1))))
      (net OUT (joined (portRef B (instanceRef id1)))))
    (page (rename P2 "Power") (instance R2 (viewRef S (cellRef RES)))))))`;

test('Capture project reads distinct pages once on both providers, including EDIF stored as DSN', async () => {
  const path = 'folder/power.DSN';
  const doc = orcad.convertDsn(Buffer.from(edif),path,{preservePaths:true});
  assert.equal(doc.stats.pages,2);
  for(const provider of ['github','gitlab']){
    let calls=0;
    const files=await browser.loadProject('org/repo','main',path,async()=>{calls++;return doc;},null,provider);
    assert.equal(calls,1);
    assert.equal(new Set(files.map(f=>f.path.toLowerCase())).size,3);
    assert.match(files[1].content,/Reference" "R12"/);
    assert.match(files[1].content,/Value" "22k"/);
    assert.match(files[1].content,/label "IN" \(at 17.78 50.8/);
    assert.match(files[1].content,/label "OUT" \(at 33.02 50.8/);
    assert.match(files[2].content,/Reference" "R2"/);
    assert.doesNotMatch(files[2].content,/R12/);
  }
  await assert.rejects(browser.loadProject('org/repo','main',path,async()=>({...doc,extraFiles:[{path:'../other.kicad_sch',content:''}]})),/Invalid OrCAD/);
});

test('Capture block ports stay on the saved block and out of preceding parts', () => {
  const buf=Buffer.alloc(800);
  const mark=(i,type)=>{buf[i-3]=type;buf.writeUInt32BE(0xffe45c39,i);};
  const str=(i,s)=>{buf.writeUInt16LE(s.length,i);buf.write(s,i+2);};
  const u=(i,n)=>buf.writeUInt16LE(n,i);
  mark(80,0);str(96,'LED.Normal');u(113,20);u(115,10);u(117,40);u(119,30);
  mark(160,0x27);str(184,'D1');
  mark(230,0x0c);u(261,100);u(263,200);
  mark(300,0x18);u(324,50);u(326,60);u(328,1);
  mark(360,0x1a);str(368,'SCL');str(420,'Sensor');
  mark(480,0x10);u(488,1);u(490,100);u(492,220);
  mark(560,0x15);u(580,100);u(584,220);u(588,40);u(592,220);
  const saved=globalThis.KiCadAltiumImporter;
  try{
    globalThis.KiCadAltiumImporter={readCFB:()=>({streams:new Map([['Views/A/Pages/First',buf]])})};
    const doc=orcad.convertDsn(Buffer.from([0]),'test.DSN');
    assert.match(doc.content,/Value" "Sensor"/);
    assert.match(doc.content,/\(bus \(pts/);
    assert.match(doc.content,/\(pin passive line \(at -6.35 2.54 0\) \(length 0\) \(name "SCL"/);
    assert.match(doc.content,/OrCAD:Block_2"\) \(at 31.75 58.42 0\) \(unit 1\) \(in_bom no\)/);
    assert.ok(render.build(diff.parse(doc.content),doc.path).primitives.length);
  }finally{globalThis.KiCadAltiumImporter=saved;}
});

test('OrCAD repository links reach both provider adapters with all pages',async t=>{
  const paths=require('../parsing.js'),launch=require('../project-launch.js');
  const repository='org/board',ref='a'.repeat(40),file='design/Power.DSN';
  const project='design/Power.OPJ';
  assert.deepEqual(paths.detectedProjects([file,project].map(path=>({type:'blob',path}))),[project]);
  for(const base of ['https://github.com/org/board/blob/','https://gitlab.com/org/board/-/blob/']){
    for(const path of [file,project,'test.edf','test.alg','test.mcm']){
      const info=launch.context(base+ref+'/'+path,base.includes('gitlab.com') ? {repository,head:ref,file:path} : undefined);
      assert.equal(info.file,path);
      assert.ok(launch.viewerURL(info,path,p=>p).startsWith(path===project?'project-viewer.html':'browser-viewer.html'));
    }
  }
  const api=require('../github-project-view.js').create({data:browser,paths,buffer:{
    asset:async()=>({base64:Buffer.from(edif).toString('base64')})
  }});
  const github=await api.read({type:'project',repository,ref,file});
  assert.equal(github.length,3);
  const gitlab=require('../gitlab-provider.js');
  const previous=global.fetch;
  t.after(()=>{global.fetch=previous;});
  global.fetch=async()=>new Response(edif);
  const files=await browser.loadProject(repository,ref,file,(repo,sha,path)=>gitlab.file(repo,sha,path,Infinity,false,true),null,'gitlab');
  assert.deepEqual(files.map(f=>f.content),github.map(f=>f.content));
});
