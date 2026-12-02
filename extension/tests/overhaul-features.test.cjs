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

test('docked highlight bar mounts into #highlightBarSlot and surfaces Highlight DP action without overlapping top bar',()=>{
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
