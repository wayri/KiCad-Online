const test=require('node:test');
const assert=require('node:assert/strict');
const {differentialPartner,parseBusLabel}=require('../review-workspace.js');
const {updateHighlights}=require('../workspace-chrome.js');

test('differentialPartner resolves common EDA differential naming conventions unambiguously',()=>{
  const mk=(id,name,extra={})=>({id,path:'board.kicad_pcb',kind:'pcb',name,...extra});
  const nets=[
    mk('1','USB_DP'),mk('2','USB_DM'),
    mk('3','/HSE/ETH_TXP0',{globalNames:['ETH_TXP0']}),mk('4','/HSE/ETH_TXN0',{globalNames:['ETH_TXN0']}),
    mk('5','CANH'),mk('6','CANL'),
    mk('7','LVDS_CLK+'),mk('8','LVDS_CLK-'),
    mk('9','PCIE_RX_P_0'),mk('10','PCIE_RX_N_0'),
    mk('11','DIFF_POS'),mk('12','DIFF_NEG'),
    mk('13','USB2_DP'),mk('14','USB2_DN')
  ];
  assert.equal(differentialPartner(nets,nets[0])?.name,'USB_DM');
  assert.equal(differentialPartner(nets,nets[1])?.name,'USB_DP');
  assert.equal(differentialPartner(nets,nets[2])?.name,'/HSE/ETH_TXN0');
  assert.equal(differentialPartner(nets,nets[4])?.name,'CANL');
  assert.equal(differentialPartner(nets,nets[6])?.name,'LVDS_CLK-');
  assert.equal(differentialPartner(nets,nets[8])?.name,'PCIE_RX_N_0');
  assert.equal(differentialPartner(nets,nets[10])?.name,'DIFF_NEG');
  assert.equal(differentialPartner(nets,nets[12])?.name,'USB2_DN');
});

test('parseBusLabel expands ascending, descending and grouped buses while ignoring active-low overbars and variables',()=>{
  assert.deepEqual(parseBusLabel('DATA[0..3]'),{busName:'DATA[0..3]',prefix:'DATA',members:['DATA0','DATA1','DATA2','DATA3']});
  assert.deepEqual(parseBusLabel('ADDR[3:0]'),{busName:'ADDR[3:0]',prefix:'ADDR',members:['ADDR3','ADDR2','ADDR1','ADDR0']});
  assert.deepEqual(parseBusLabel('SPI{MOSI MISO SCK}'),{busName:'SPI{MOSI MISO SCK}',prefix:'SPI',members:['SPI_MOSI','SPI_MISO','SPI_SCK']});
  assert.deepEqual(parseBusLabel('BUS{D[0..1] CLK}'),{busName:'BUS{D[0..1] CLK}',prefix:'BUS',members:['BUS_D0','BUS_D1','BUS_CLK']});
  assert.equal(parseBusLabel('~{RESET}'),null);
  assert.equal(parseBusLabel('~{CS}'),null);
  assert.equal(parseBusLabel('${PROJECT_NAME}'),null);
  assert.equal(parseBusLabel('VCC_3V3'),null);
});

test('viewport highlight bar uses its drawing slot and keeps Highlight DP out of the top bar',()=>{
  class Node{
    constructor(tag){this.tag=tag;this.children=[];this.attributes={};this.hidden=false;this.parentNode=null;}
    append(...nodes){for(const n of nodes){n.parentNode=this;this.children.push(n);}}
    replaceChildren(...nodes){for(const n of nodes)n.parentNode=this;this.children=nodes;}
    setAttribute(k,v){this.attributes[k]=v;}
    click(){this.onclick?.();}
  }
  const slot=new Node('div'),toolbar=new Node('header'),holder=new Node('div');
  const doc={
    createElement:t=>new Node(t),
    getElementById:id=>id==='highlightBarSlot'?slot:id==='frameControls'?toolbar:id==='reviewWorkspace'?holder:null
  };
  let dpClicked=0;
  const view=updateHighlights(doc,{
    nets:[{id:'n1',name:'USB_DP'}],
    objectCount:0,
    canFit:true,
    fit(){},
    clear(){},
    dpOffer:{label:'Highlight DP',title:'Highlight USB_DP and USB_DM',action:()=>dpClicked++}
  });
  assert.equal(slot.children[0],view.bar,'highlight bar docks inside #highlightBarSlot instead of #frameControls');
  assert.equal(toolbar.children.length,0);
  assert.equal(view.dp.hidden,false);
  view.dp.click();
  assert.equal(dpClicked,1);
  updateHighlights(doc,{nets:[{id:'n1',name:'USB_DP'},{id:'n2',name:'USB_DM'}],objectCount:0,canFit:true,dpOffer:null});
  assert.equal(view.dp.hidden,true);
});

test('schematic badges mark exact usable waveforms and reciprocal pairs independently',()=>{
 const {schematicNetBadges}=require('../review-workspace.js');
 require('../paired-review.js');
 require('../analysis-simulation.js');
 const root='root.kicad_sch',child='child.kicad_sch';
 const label={type:'text',kind:'label',x:2,y:3},wire={type:'polyline',kind:'wire',points:[{x:0,y:3},{x:2,y:3}]};
 const make=(name,path=root,id=path+name)=>({id,name,path,kind:'schematic',primitives:[label,wire]});
 const positive=make('USB_P'),negative=make('USB_N'),unpaired=make('CLK_P'),ambiguous=make('BUS_P'),dup=make('BUS_N');
 const nets=[positive,negative,unpaired,ambiguous,dup,make('BUS_N',root,'duplicate'),make('USB_P',child)];
 const report={path:'saved.raw',plots:[{series:[
  {signal:{quantity:'voltage',net:'USB_P',sourcePath:root},points:[{x:0,y:1}]},
  {signal:{quantity:'voltage',net:'USB_N',sourcePath:root},points:[{x:0,y:null}]},
  {signal:{quantity:'voltage',net:'CLK_P',sourcePath:child},points:[{x:0,y:2}]},
 ]}]};
 const badges=schematicNetBadges(nets,root,report,[]);
 assert.deepEqual(badges.map(({net,simulation,partner})=>[net.name,simulation,partner?.name]),[['USB_P',true,'USB_N'],['USB_N',false,'USB_P']]);
 assert.deepEqual(badges[0].labels,[label]);
 assert.deepEqual(badges[0].wires,[{x:1,y:3,length:2,vertical:false}]);
 assert.ok(schematicNetBadges(nets,root,null,[]).every(item=>!item.simulation&&item.partner));
 assert.deepEqual(schematicNetBadges(nets,child,report,[]),[]);
});

test('schematic badges use saved impedance profiles for global, root-local and qualified nets',()=>{
 const {schematicNetBadges}=require('../review-workspace.js');
 const {parseNetClasses}=require('../project-search.js');
 require('../paired-review.js');
 const root='root.kicad_sch',child='child.kicad_sch',path=root;
 const objects=[{kind:'sheet',path,properties:{Sheetfile:child,Sheetname:'Bank'}}];
 const make=(name,path=root,globalNames=[])=>({id:path+name,name,path,kind:'schematic',globalNames,
  primitives:[{kind:'wire',type:'polyline',points:[{x:1,y:0},{x:1,y:4}]}]});
 const nets=[make('SCLK'),make('USB_P',root,['USB_P']),make('USB_N',root,['USB_N']),make('SCLK',child),make('RX',child),make('Unused')];
 const config=parseNetClasses(JSON.stringify({
  net_settings:{classes:[{name:'Default'},{name:'Single',tuning_profile:'50'},{name:'Differential',tuning_profile:'90'}],
   netclass_assignments:{SCLK:'Single','/Bank/RX':'Single',USB_P:'Differential',USB_N:'Differential'}},
  tuning_profiles:{tuning_profiles_impedance_geometric:[
   {profile_name:'50',type:0,target_impedance:50},{profile_name:'90',type:1,target_impedance:90}
  ]}
 }));
 const summarize=path=>schematicNetBadges(nets,path,null,objects,config).map(({net,profile,partner,wires})=>[net.name,profile?.kind,profile?.targetOhms,partner?.name,wires[0].vertical]);
 assert.deepEqual(summarize(root),[
  ['SCLK','single-ended',50,undefined,true],['USB_P','differential',90,'USB_N',true],['USB_N','differential',90,'USB_P',true]
 ]);
 assert.deepEqual(summarize(child),[['RX','single-ended',50,undefined,true]]);
});
