/* Dedicated schematic/PCB review workspace. Source drawings are never edited. */
((root) => {
  "use strict";
 const runtimeSend=message=>globalThis.KiCadChunkedReplies?globalThis.KiCadChunkedReplies.send(chrome.runtime,message):chrome.runtime.sendMessage(message);
  const netDisplayName=net=>root.KiCadNetModel?.displayName?.(net)||net?.displayName||net?.name||'Unnamed network';
  function mountNavigationHelp(document, toolbar, content, actions=[]) {
    if(!content||!toolbar)return null;
    const dialog=document.createElement('dialog'),heading=document.createElement('header'),title=document.createElement('h2'),close=document.createElement('button'),trigger=document.createElement('button');
    dialog.id='navigationHelpDialog';dialog.className='navigation-help-dialog';dialog.setAttribute('aria-labelledby','navigationHelpTitle');title.id='navigationHelpTitle';title.textContent='Keyboard & navigation';
    close.type=trigger.type='button';close.textContent='Close';close.setAttribute('aria-label','Close navigation help');close.setAttribute('data-icon','close');trigger.id='navigationHelpButton';trigger.className='icon-only';trigger.textContent='Help';trigger.title='Keyboard & navigation (?)';trigger.setAttribute('aria-label','Keyboard and navigation help');trigger.setAttribute('data-icon','help');trigger.setAttribute('aria-haspopup','dialog');trigger.setAttribute('aria-controls',dialog.id);trigger.setAttribute('aria-expanded','false');
    close.className='icon-only';content.className='shortcut-help';const summary=document.createElement('summary');summary.hidden=true;
    content.replaceChildren(summary);content.hidden=false;content.open=true;
    if(typeof root.KiCadUITour?.start==='function'){
      const banner=document.createElement('div'),copy=document.createElement('div'),lead=document.createElement('strong'),sub=document.createElement('span'),tourBtn=document.createElement('button');
      banner.className='navigation-help-tour-callout';copy.className='navigation-help-tour-copy';
      lead.textContent='Interactive UI tour';sub.textContent='Walk through views, search, canvas tools, and review panels.';
      tourBtn.type='button';tourBtn.id='startUiTourButton';tourBtn.className='navigation-help-tour-trigger';tourBtn.textContent='Start UI tour';
      tourBtn.onclick=()=>{hide();root.KiCadUITour?.start?.({document,force:true});};
      copy.append(lead,sub);banner.append(copy,tourBtn);content.append(banner);
    }
    for(const [name,rows]of [
      ['Select & inspect',[['Click','Select a part or highlight its net'],['Shift + click','Select an individual pin, pad, via or object'],['Alt + click','Choose an overlapping object'],['Ctrl / ⌘ + click','Add or remove group items'],['E','Inspect properties'],['H / `','Highlight a net'],['Shift + H','Add or remove a net highlight'],['Shift + ` (~)','Open the inter-sheet net map'],['D','Open the selected datasheet']]],
      ['Navigate',[['Double-click / Enter','Open a subsheet'],['Alt + ← / →','Previous / next sheet'],['Alt + ↑ / Home','Parent / root sheet'],['Wheel / + / −','Zoom'],['Shift + F','Fit drawing or focused layer'],['Ctrl + Shift + F','Focus the drawing'],['Home','Fit page'],['Space','Center at the pointer']]],
      ['View & review',[['R / Shift + R','Rotate 15° clockwise / counterclockwise'],['F','Flip or mirror'],['X / Y / Z','3D axis view; Shift reverses direction'],['P','Open a cross-probe'],['C','New comment'],['L','PCB layer controls'],['[ / ]','Focus previous / next copper layer'],['Shift + L','Switch between layer highlight and isolation'],['M','Toggle the schematic minimap'],['M, M','Maximize or restore the schematic minimap'],['Shift + M / M','Measure in Schematic / Layout and 3D'],['/','Search the project'],['T','Drawing theme'],['Esc','Clear highlights or exit a tool'],['?','Open or close this guide']]]
    ]){const section=document.createElement('section'),caption=document.createElement('h3'),list=document.createElement('dl');caption.textContent=name;for(const [keys,description]of rows){const key=document.createElement('dt'),value=document.createElement('dd'),kbd=document.createElement('kbd');kbd.textContent=keys;key.append(kbd);value.textContent=description;list.append(key,value);}section.append(caption,list);content.append(section);}
    const note=document.createElement('p');note.className='help-note';note.textContent='Read-only design review. Comments and view preferences remain available.';content.append(note);
    const allActions=[...(typeof root.KiCadUITour?.start==='function'?[['Replay UI tour',()=>{hide();root.KiCadUITour?.start?.({document,force:true});}]]:[]),...actions];
    if(allActions.length){
      const footer=document.createElement('footer');footer.className='navigation-help-actions';
      for(const [label,open]of allActions){
        const button=document.createElement('button');button.type='button';button.textContent=label;button.onclick=open;
        footer.append(button);
      }
      content.append(footer);
    }
    heading.append(title,close);dialog.append(heading,content);document.body.append(dialog);toolbar.append(trigger);
    const hide=()=>{if(!dialog.open)return;dialog.close();};
    const show=()=>{if(dialog.open)return;dialog.showModal();trigger.setAttribute('aria-expanded','true');close.focus();};
    const toggle=()=>dialog.open?hide():show();trigger.onclick=toggle;close.onclick=hide;
    const cancelled=event=>{event.preventDefault();hide();},closed=()=>{trigger.setAttribute('aria-expanded','false');trigger.focus();},outside=event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)hide();}};
    dialog.addEventListener('cancel',cancelled);dialog.addEventListener('close',closed);dialog.addEventListener('click',outside);
    root.KiCadUIIcons?.decorate?.(trigger);root.KiCadUIIcons?.decorate?.(close);
    return {toggle,close:hide,isOpen:()=>dialog.open,dispose(){dialog.removeEventListener('cancel',cancelled);dialog.removeEventListener('close',closed);dialog.removeEventListener('click',outside);dialog.remove();trigger.remove();}};
  }
  function resolveObject(objects, file, item) {
    const seen = new Set();
    for (let node = item, depth = 0; node && depth < 8 && !seen.has(node); node = node.parent, depth++) {
      seen.add(node);
      const uuid = node.uuid ?? node.tstamp ?? node.unique_id;
      if (typeof uuid === "string") {
        const matches = objects.filter((part) => part.path === file && part.uuid === uuid);
        if (matches.length === 1) return matches[0];
      }
    }
    const reference = item?.ref || item?.reference;
    const matches = reference && objects.filter((part) => part.path === file && part.reference === reference && !part.parentId);
    return matches?.length === 1 ? matches[0] : null;
  }
  function savedNetFor3D(nets, path, record) {
    if(!record)return null;
    const local=nets.filter(net=>net.path===path&&net.kind==='pcb');
    const uuid=record.uuid||record.id;
    if(uuid){
      const matches=local.filter(net=>net.uuids?.includes(uuid));
      if(matches.length)return matches.length===1?matches[0]:null;
    }
    // SPIKE records carry a saved name. A numeric-looking name is still a name.
    const name=typeof record.net==='string'?record.net:'';
    const code=record.netCode??(Number.isSafeInteger(record.net)?record.net:null);
    const matches=name?local.filter(net=>net.name===name):code==null||String(code)==='0'?[]:local.filter(net=>String(net.code)===String(code));
    return matches.length===1?matches[0]:null;
  }
  function copperHoverMetrics(hit,net,layer,singleTrace=false){
    const format=value=>value>0&&value<.001?'<0.001':String(Number(value.toFixed(3)));
    if(hit?.kind==='zone')return Number.isFinite(hit.zoneFillAreaMm2)?['Saved fill '+format(hit.zoneFillAreaMm2)+' mm²']:[];
    if(hit?.kind==='zone-outline')return Number.isFinite(hit.zoneOutlineAreaMm2)?['Zone outline '+format(hit.zoneOutlineAreaMm2)+' mm²']:[];
    const stats=layer?net.stats?.traceByLayer?.[layer]:net.stats;
    const useMinimum=!singleTrace&&Number.isFinite(stats?.minTrackWidthMm);
    const width=useMinimum?stats.minTrackWidthMm:hit?.savedTrackWidthMm;
    const useLongest=!singleTrace&&Number.isFinite(stats?.maxTrackLengthMm);
    const length=useLongest?stats.maxTrackLengthMm:root.KiCadNetModel?.trackPrimitiveLength?.(hit);
    const metrics=[];
    if(Number.isFinite(width))metrics.push((useMinimum?'Min trace width ':'Trace width ')+width+' mm');
    if(Number.isFinite(length))metrics.push((useLongest?'Longest segment ':'Trace length ')+format(length)+' mm');
    return metrics;
  }
  const differentialNames=entry=>[...new Set([
    entry?.name,
    ...(Array.isArray(entry?.names)?entry.names:[]),
    ...(Array.isArray(entry?.globalNames)?entry.globalNames:[]),
    ...(Array.isArray(entry?.hierarchicalNames)?entry.hierarchicalNames:[]),
    ...(Array.isArray(entry?.sheetPins)?entry.sheetPins.map(p=>p?.name):[]),
    ...(Array.isArray(entry?.endpointNames)?entry.endpointNames:[])
  ].filter(name=>typeof name==='string'&&name.length&&!/^(?:Unnamed network|Net-\(|unconnected-\(|source:)/i.test(name)))];
  function differentialIndex(nets){
    const exact=new Map(),folded=new Map();
    const add=(index,key,net)=>{
      if(!index.has(key))index.set(key,new Set());
      index.get(key).add(net);
    };
    const key=(net,name)=>JSON.stringify([net.path,net.kind,name]);
    for(const net of nets)for(const name of differentialNames(net)){
      add(exact,key(net,name),net);add(folded,key(net,name.toLowerCase()),net);
    }
    return (net,names,ignoreCase)=>{
      const index=ignoreCase?folded:exact,matches=new Set();
      for(const name of names)for(const candidate of index.get(key(net,name))||[]){
        if(candidate.id!==net.id)matches.add(candidate);
      }
      return [...matches];
    };
  }
  function differentialPartner(nets,net,index){
    if(!net||!Array.isArray(nets))return null;
    const swapCase=(target,sample)=>sample===sample.toLowerCase()?target.toLowerCase():sample[0]===sample[0].toUpperCase()&&sample.slice(1)===sample.slice(1).toLowerCase()?target[0].toUpperCase()+target.slice(1).toLowerCase():target.toUpperCase();
    const exactComplements=new Set(),foldedComplements=new Set();
    const addCandidate=value=>{if(value){exactComplements.add(value);foldedComplements.add(value.toLowerCase());}};
    const wordPairs=[['DP','DM'],['DM','DP'],['DP','DN'],['DN','DP'],['POS','NEG'],['NEG','POS'],['CANH','CANL'],['CANL','CANH'],['CAN_H','CAN_L'],['CAN_L','CAN_H']];
    for(const raw of differentialNames(net)){
      const slash=raw.lastIndexOf('/'),ns=slash>=0?raw.slice(0,slash+1):'',leaf=raw.slice(slash+1);
      if(!leaf)continue;
      const signMatch=/^(.+?)([+-])([0-9A-Za-z_.-]*)$/.exec(leaf);
      if(signMatch){addCandidate(ns+signMatch[1]+(signMatch[2]==='+'?'-':'+')+signMatch[3]);}
      for(const [from,to]of wordPairs){
        const re=new RegExp(`^(.*?(?:^|[_./-]|\\d))(${from})((?:[_./-][0-9A-Za-z]+|[0-9])*)$`,'i');
        const m=re.exec(leaf)||new RegExp(`^(${from})([0-9_.-]*)$`,'i').exec(leaf);
        if(m){
          if(m.length===4)addCandidate(ns+m[1]+swapCase(to,m[2])+m[3]);
          else addCandidate(ns+swapCase(to,m[1])+m[2]);
        }
      }
      const pnSep=/^(.+?[_./-])([PNpn])((?:[_./-][0-9A-Za-z]+|[0-9])*)$/.exec(leaf);
      if(pnSep){const ch=pnSep[2],opp=ch==='p'?'n':ch==='n'?'p':ch==='P'?'N':'P';addCandidate(ns+pnSep[1]+opp+pnSep[3]);}
      const pnStem=/^(.*?(?:TX|RX|CLK|CK|DATA|DAT|DO|DI|DIFF|LVDS|TMDS|HDMI|MIPI|DSI|CSI|USB|ETH|MDI|SGMII|QSGMII|PCIE|SATA|SERDES|LANE|CH|OUT|IN|SIG|PAIR|D|A|B)[0-9]*)([PNpn])([0-9]*(?:[_./-][0-9A-Za-z]+)?)$/i.exec(leaf);
      if(pnStem){const ch=pnStem[2],opp=ch==='p'?'n':ch==='n'?'p':ch==='P'?'N':'P';addCandidate(ns+pnStem[1]+opp+pnStem[3]);}
      const pnEnd=/^(.+[A-Za-z0-9])([PN])([0-9_]*)$/.exec(leaf);
      if(pnEnd){addCandidate(ns+pnEnd[1]+(pnEnd[2]==='P'?'N':'P')+pnEnd[3]);}
    }
    if(!foldedComplements.size)return null;
    const lookup=index||differentialIndex(nets);
    const exact=lookup(net,exactComplements,false);
    if(exact.length===1)return exact[0];
    const folded=lookup(net,foldedComplements,true);
    return folded.length===1?folded[0]:null;
  }
  const PROTOCOL_RULES=[
    {id:'rgmii',label:'RGMII',prefix:/^(RGMII\d*)/,role:/^(?:TXD\d|RXD\d|TXC|TXCLK|RXC|RXCLK|TXCTL|RXCTL|TXEN|RXDV|GTXCLK)$/,minNets:2},
    {id:'rmii',label:'RMII',prefix:/^(RMII\d*)/,role:/^(?:TXD\d|RXD\d|TXEN|CRSDV|REFCLK|RXER)$/,minNets:2},
    {id:'sgmii',label:'SGMII',prefix:/^(Q?SGMII\d*|XGMII\d*|XAUI\d*)/,role:/^(?:TX|RX|CLK|REFCLK|S?IN|S?OUT)(?:\d*[PN]?|[PN]\d+)$/,minNets:2},
    {id:'gmii',label:'GMII',prefix:/^(GMII\d*)/,role:/^(?:TXD\d|RXD\d|GTXCLK|TXCLK|RXCLK|TXEN|TXER|RXDV|RXER|COL|CRS)$/,minNets:2},
    {id:'mii',label:'MII',prefix:/^(MII\d*)/,role:/^(?:TXD\d|RXD\d|TXCLK|TXC|RXCLK|RXC|TXEN|TXER|RXDV|RXER|COL|CRS)$/,minNets:2},
    {id:'mdio',label:'MDIO',prefix:/^(ETH\d*|PHY\d*|MAC\d*|GMAC\d*|SMI\d*|MDIO\d*)/,role:/^(?:MDC|MDIO)$/,minNets:2},
    {id:'ethernet',label:'Ethernet',prefix:/^(ETH\d*|ENET\d*|LAN\d*|PHY\d*|MDI\d*)/,role:/^(?:TX|RX|TD|RD|MDI|MDIO|MDC|CLK|INT|RST|LED|LINK|TRD[0-3]|TXD\d*|RXD\d*|TXCLK|RXCLK|REFCLK)(?:\d*[PN]?|[PN]\d+)$/,minNets:2},
    {id:'pcie',label:'PCIe',prefix:/^(PCIE\d*|PEG\d*)/,role:/^(?:TX|RX|PET|PER|REFCLK|CLK|PERST|RST|WAKE|CLKREQ|PRSNT|PET[PN]|PER[PN])(?:\d*[PN]?|[PN]\d+)$/,minNets:2},
    {id:'pxi',label:'PXI',prefix:/^(PXIE?\d*)/,role:/^(?:AD\d+|CBE\d|CLK|TRIG\d*|STAR|GA\d|RST|REQ|GNT|INT|TX|RX|FRAME|IRDY|TRDY)(?:\d*[PN]?|[PN]\d+)$/,minNets:2},
    {id:'pci',label:'PCI',prefix:/^(C?PCI\d*)/,role:/^(?:AD\d+|CBE\d|FRAME|IRDY|TRDY|DEVSEL|STOP|IDSEL|PAR|CLK|RST|REQ|GNT|INT|LOCK|PERR|SERR)$/,minNets:2},
    {id:'sata',label:'SATA',prefix:/^(E?SATA\d*|SAS\d*)/,role:/^(?:TX|RX|CLK|DEVSLP|DAS|ACT)(?:\d*[PN]?|[PN]\d+)$/,minNets:2},
    {id:'m2',label:'M.2',prefix:/^(M2\d*|NGFF\d*)/,role:/^(?:TX|RX|PET|PER|CLK|SUSCLK|PERST|CLKREQ|WAKE|PEDET|DEVSLP|DAS|SMB|USB|WDISABLE|RST)(?:\d*[PN]?|[PN]\d+)$/,minNets:2},
    {id:'serdes',label:'SerDes',prefix:/^(SERDES\d*|JESD\d*|AURORA\d*|MGT\d*|GT[XHY]\d*|XCVR\d*|HSSI\d*)/,role:/^(?:TX|RX|REFCLK|CLK|SYNC|SYSREF|LANE)(?:\d*[PN]?|[PN]\d+)$/,minNets:2},
    {id:'lvds',label:'LVDS',prefix:/^(LVDS\d*)/,role:/^(?:CLK|CK|D\d+|DATA|TX|RX|CH\d+|LANE\d+|A|B|C|Y|Z)(?:\d*[PN]?|[PN]\d+)$/,minNets:2},
    {id:'rs485',label:'RS-485',prefix:/^(RS485\d*)/,role:/^(?:TX[PN+-]?|RX[PN+-]?|A|B|D[+-]?|DE|RE|RO|DI|EN|DIR|P|N)$/,minNets:2},
    {id:'rs422',label:'RS-422',prefix:/^(RS_?422\d*)/,role:/^(?:TX[PN+-]?|RX[PN+-]?|A|B|Y|Z|P|N|D[+-]?)$/,minNets:2},
    {id:'rs232',label:'RS-232',prefix:/^(RS_?232\d*)/,role:/^(?:TXD?|RXD?|RTS|CTS|DTR|DSR|DCD|RI)$/,minNets:2},
    {id:'uart',label:'UART',prefix:/^(USART\d*|UART\d*|CONSOLE\d*|LPUART\d*|LPUSART\d*)/,role:/^(?:TXD?|RXD?|N?RTS|N?CTS|DTR|DSR|DCD|RI|DOUT|DIN)$/,minNets:2},
    {id:'qspi',label:'QSPI',prefix:/^([QO]SPI\d*)/,role:/^(?:CLK|SCLK|SCK|CS\d*|SS\d*|N?CS\d*|IO\d|D\d|DQ\d|DQS|MOSI|MISO|WP|HOLD|RST)$/,minNets:2},
    {id:'spi',label:'SPI',prefix:/^([DFHV]?SPI\d*)/,role:/^(?:MOSI|MISO|COPI|CIPO|SDO|SDI|SCK|SCLK|CLK|N?CS\d*|N?SS\d*|SSEL\d*|CE\d*|WP|HOLD|IRQ|INT|RST|DIN|DOUT|SDIN|SDOUT)$/,minNets:2},
    {id:'i3c',label:'I3C',prefix:/^(I3C\d*)/,role:/^(?:SDA|SCL|DAT|CLK|INT)$/,minNets:2},
    {id:'smbus',label:'SMBus/PMBus',prefix:/^(SMBUS\d*|PMBUS\d*|SMB\d*|PMB\d*)/,role:/^(?:SDA|SCL|DAT|DATA|CLK|ALERT|SMBA|CTRL|RST)$/,minNets:2},
    {id:'i2c',label:'I2C',prefix:/^(I2C\d*|IIC\d*|TWI[MS]?\d*|DDC\d*)/,role:/^(?:SDA|SCL|DAT|DATA|CLK|INT|RST|SMBA|ALERT|SCLK)$/,minNets:2},
    {id:'i2s',label:'I2S/Audio',prefix:/^(I2S\d*|IIS\d*|SAI\d*|TDM\d*|PCM\d*|AUD\d*)/,role:/^(?:BCLK|BCK|SCK|SCLK|LRCLK|LRCK|WS|FS|FSYNC|MCLK|MCK|SD|SDOUT|SDIN|DOUT|DIN|DATA|TX|RX|SDI|SDO)$/,minNets:2},
    {id:'can',label:'CAN',prefix:/^(CAN_?FD\d*|CAN\d*|FDCAN\d*)/,role:/^(?:H|L|HI|LO|P|N|TXD?|RXD?|STB|SHDN|EN|SILENT|SPLIT|HIGH|LOW)$/,minNets:2},
    {id:'lin',label:'LIN',prefix:/^(LIN\d*)/,role:/^(?:TXD?|RXD?|BUS|SLP|EN|WAKE|CS)$/,minNets:2},
    {id:'usb',label:'USB',prefix:/^(SS?USB\d*|USB\d*|ULPI\d*|UTMI\d*|OTG\d*)/,role:/^(?:D[PMN]|SSTX|SSRX|TX|RX|CC[12]|SBU[12]|VBUS|ID|CLK|DIR|STP|NXT|DATA\d|OC|EN)(?:\d*[PN]?|[PN]\d+)$/,minNets:2},
    {id:'hdmi',label:'HDMI/DP',prefix:/^(HDMI\d*|TMDS\d*|E?DP\d*|DVI\d*|DISPLAYPORT\d*)/,role:/^(?:TX|RX|D\d|CLK|AUX|HPD|CEC|DDC|SDA|SCL|LANE\d|ML\d*|TMDS\d*)(?:\d*[PN]?|[PN]\d+)$/,minNets:2},
    {id:'mipi',label:'MIPI CSI/DSI',prefix:/^(MIPI\d*|CSI\d*|DSI\d*|DPHY\d*|CAM\d*)/,role:/^(?:CLK|CK|D\d|DATA\d|LANE\d|MCLK|RST|PWDN|SCL|SDA|C[PN])(?:\d*[PN]?|[PN]\d+)$/,minNets:2},
    {id:'ddr',label:'DDR/Memory',prefix:/^((?:LP)?DDR\d*|SDRAM\d*|SRAM\d*|FMC\d*|FSMC\d*|QDR\d*)/,role:/^(?:DQ\d+|DQS\d*|DM\d*|DQM\d*|A\d+|ADDR\d*|BA\d|BG\d|CK|CLK|CKE|CS\d*|RAS|CAS|WE|ODT|RESET|ACT|PAR|ALERT|VREF|RESETN|DQSN?\d+)(?:\d*[PN]?|[PN]\d+)$/,minNets:3},
    {id:'sdio',label:'SDIO/eMMC',prefix:/^(SDIO\d*|SDMMC\d*|EMMC\d*|MMC\d*|SD\d*)/,role:/^(?:CLK|CMD|D\d|DAT\d|DATA\d|CD|DET|WP|RST|DS|RCLK)$/,minNets:2},
    {id:'jtag',label:'JTAG/SWD',prefix:/^(JTAG\d*|SWD\d*|TRACE\d*|ETM\d*|DBG\d*)/,role:/^(?:TCK|TMS|TDI|TDO|N?TRST|N?SRST|NRST|SWDIO|SWCLK|SWO|TRACECLK|TRACED\d|IO|CLK)$/,minNets:2},
    {id:'spacewire',label:'SpaceWire',prefix:/^(SPW\d*|SPACEWIRE\d*)/,role:/^(?:D|S|DI|DO|SI|SO|DIN|DOUT|SIN|SOUT)(?:\d*[PN]?|[PN]\d+)$/,minNets:2},
    {id:'mil1553',label:'MIL-STD-1553',prefix:/^(1553[AB]?|MIL1553[AB]?|ARINC\d*)/,role:/^(?:TX|RX|A|B|P|N|BUS)(?:\d*[PN]?|[PN]\d+)$/,minNets:2},
    {id:'encoder',label:'Encoder/Hall',prefix:/^(ENC\d*|QEI\d*|HALL\d*)/,role:/^(?:A|B|Z|IDX|INDEX|U|V|W|H[123])$/,minNets:2}
  ];
  // Match complete signal tokens. Keep sheet names and peripheral qualifiers
  // in the instance key, but strip lane indices, polarity and active-low marks.
  const implicitRoles=[
    ['i2c',/^(SDA|SCL)(\d*)$/],
    ['spi',/^(MOSI|MISO|COPI|CIPO|SCLK|SCK|N?CS\d*|N?SS\d*)$/,3],
    ['uart',/^(TXD?|RXD?|N?RTS|N?CTS)(\d*)$/],
    ['jtag',/^(TCK|TMS|TDI|TDO|N?TRST|SWDIO|SWCLK|SWO)$/],
    ['mdio',/^(MDC|MDIO)(\d*)$/],
    ['i2s',/^(BCLK|LRCLK|LRCK|MCLK|SDOUT|SDIN)$/]
  ];
  const ruleById=new Map(PROTOCOL_RULES.map(rule=>[rule.id,rule]));
  function protocolTokens(leaf){
    return leaf.normalize('NFKC').replace(/~\{([^}]*)\}/g,'$1')
      .replace(/([a-z])([A-Z])/g,'$1_$2').toUpperCase()
      .replace(/([A-Z0-9])\+$/,'$1_P').replace(/([A-Z0-9])-$/,'$1_N')
      .replace(/[^A-Z0-9]+/g,'_').replace(/^_|_$/g,'')
      .replace(/(^|_)RS_(232|422|485)/g,'$1RS$2').replace(/(^|_)CAN_FD/g,'$1CANFD')
      .replace(/(^|_)PCI_E(?=\d|_|$)/g,'$1PCIE').replace(/(^|_)M_2(?=_|$)/g,'$1M2')
      .replace(/(^|_)(I2C|I3C|UART|USART|SPI|CAN|USB|SDIO|QSPI)_(\d+)(?=_|$)/g,'$1$2$3')
      .replace(/(^|_)MIL_STD_1553/g,'$1MIL1553')
      .replace(/(^|_)(DQ|DQS|IO|DAT|DATA|LANE|TXD|RXD|TRIG|AD|D|A|CS|SS|TX|RX|SCL|SDA)_(\d+)(?=_|$)/g,'$1$2$3')
      .replace(/(^|_)(TX|RX|GTX|REF|LR|B|M|SW|S)_(CLK|CK|EN|CTL|DV|ER|D|IO)(?=_|$)/g,'$1$2$3')
      .replace(/(^|_)W_DISABLE(?=_|$)/g,'$1WDISABLE')
      .replace(/(^|_)N_(CS|SS|RESET|RST|TRST)(?=\d|_|$)/g,'$1$2')
      .replace(/(^|_)CRS_DV(?=_|$)/g,'$1CRSDV')
      .replace(/(^|_)(?:N_)?(CS|SS|RESET|RST|TRST)(\d*)_N(?=_|$)/g,'$1$2$3')
      .split('_').filter(Boolean);
  }
  function protocolHit(rule,ns,parts,role,implicit=false){
    const stem=ns+parts.join('_'),instance=stem||rule.label;
    return {id:rule.id,label:rule.label,role,instance,implicit,
      groupKey:rule.id+':'+(implicit?'implicit:':'')+instance.toLowerCase(),
      displayName:stem&&stem!==rule.label?rule.label+' · '+stem:rule.label,minNets:rule.minNets};
  }
  function classifyProtocolNet(raw){
    const s=String(raw||'').trim();
    if(!s||s.length>1024||s.includes('\0')||/^(?:Unnamed network|Net-\(|unconnected-\()/i.test(s))return null;
    const slash=s.lastIndexOf('/'),ns=s.slice(0,slash+1).replace(/^\/+/,''),parts=protocolTokens(s.slice(slash+1));
    if(!parts.length)return null;
    if(parts.length>1&&/^[PN]$/.test(parts.at(-1))&&parts.at(-2)==='D'&&parts.some(p=>/^USB/.test(p))){
      parts.splice(-2,2,'D'+parts.at(-1));
    }
    for(const rule of PROTOCOL_RULES){
      for(let i=0;i<parts.length;i++){
        const pm=rule.prefix.exec(parts[i]);
        if(!pm)continue;
        let token=pm[1];
        const tail=parts[i].slice(token.length);
        if(tail&&!rule.role.test(tail))continue;
        if(rule.id==='jtag'&&parts[i]==='SWDIO')continue; // Pair bare SWDIO with SWCLK.
        if(rule.id==='mipi'&&token.startsWith('CAM')&&parts.some(p=>/^(?:I2C|IIC|I3C|TWI)/.test(p)))continue;
        const rest=parts.slice();
        rest.splice(i,1,...(tail?[tail]:[]));
        if(/^\d+$/.test(rest[i]))token+=rest.splice(i,1)[0];
        // UART_TX1 and UART1_TX denote the same instance. Lane numbers
        // on wide buses (DDR_DQ1, PCIe_TX1, etc.) stay part of the role.
        if(/^(?:uart|i2c|i3c|smbus|spi|can|lin)$/.test(rule.id)){
          const last=rest.at(-1)?.match(/^(SDA|SCL|TXD?|RXD?|MOSI|MISO|SCK|SCLK|COPI|CIPO)(\d+)$/);
          if(last&&rule.role.test(last[1])){
            rest[rest.length-1]=last[1];
            token+=(/\d$/.test(token)?'_':'')+last[2];
          }
        }
        // A trailing role wins over qualifiers such as CLK in I2C_CLK_SDA.
        let index=rest.length-1;
        if(index>0&&/^[PN]$/.test(rest[index])&&rule.role.test(rest[index-1]))index--;
        while(index>=0&&!rule.role.test(rest[index]))index--;
        if(index<0)continue;
        const role=rest[index]+(/^[PN]$/.test(rest[index+1])?rest[index+1]:'');
        rest.splice(index,1);
        if(/^[PN]$/.test(rest[index]))rest.splice(index,1);
        return protocolHit(rule,ns,[token,...rest],role);
      }
    }
    for(const [id,re,minNets] of implicitRoles){
      for(let i=parts.length-1;i>=0;i--){
        const match=re.exec(parts[i]);
        if(!match)continue;
        const rest=parts.slice();rest.splice(i,1);
        if(match[2])rest.push(match[2]);
        const hit=protocolHit(ruleById.get(id),ns,rest,match[1],true);
        if(minNets)hit.minNets=minNets;
        return hit;
      }
    }
    return null;
  }
  function protocolNames(net){
    const names=new Set(differentialNames(net));
    for(const name of net.hierarchicalNames||[])names.add(name);
    for(const pin of net.sheetPins||[])if(pin?.name)names.add(pin.name);
    // Unlabelled schematic wires can have two different endpoint names.
    // Inspect each separately, without splitting real hierarchical paths.
    if(net.endpointNames?.length){
      for(const name of net.endpointNames)names.add(name);
    }else if(net.displayName&&net.displayName!==net.name){
      for(const name of net.displayName.replace(/\s+…$/,'').split(/\s+\/\s+/))names.add(name);
    }
    return names;
  }
  function detectProtocolGroups(nets,path=null){
    const buckets=new Map();
    for(const net of nets||[]){
      if(!net||net.busLane||(path&&net.path!==path))continue;
      for(const nm of protocolNames(net)){
        const hit=classifyProtocolNet(nm);
        if(!hit)continue;
        const fullKey=net.path+'\0'+hit.groupKey;
        let grp=buckets.get(fullKey);
        if(!grp){
          grp={id:fullKey,protocol:hit.id,label:hit.label,name:hit.displayName,instance:hit.instance,
            path:net.path,minNets:hit.minNets,nets:[],netIds:new Set(),implicit:hit.implicit,roles:new Set()};
          buckets.set(fullKey,grp);
        }
        if(!grp.netIds.has(net.id)){grp.netIds.add(net.id);grp.nets.push(net);grp.roles.add(hit.role);}
      }
    }
    const groups=[],byNetId=new Map(),seen=new Set();
    // Prefer explicit bus labels over guesses from bare pin names.
    for(const grp of [...buckets.values()].sort((a,b)=>Number(a.implicit)-Number(b.implicit))){
      if(grp.nets.length<grp.minNets||grp.roles.size<2)continue;
      if(grp.implicit&&grp.nets.some(n=>byNetId.has(n.id)))continue;
      const signature=JSON.stringify([grp.protocol,grp.path,[...grp.netIds].sort()]);
      if(seen.has(signature))continue;
      seen.add(signature);
      grp.nets.sort((a,b)=>String(a.name).localeCompare(String(b.name),undefined,{numeric:true}));
      groups.push(grp);
      for(const n of grp.nets)if(!byNetId.has(n.id))byNetId.set(n.id,grp);
    }
    groups.sort((a,b)=>a.label.localeCompare(b.label)||a.name.localeCompare(b.name));
    return {groups,byNetId};
  }
  const schematicLabelKinds=new Set(['label','global_label','hierarchical_label','sheet-pin']);
  function schematicTuningProfile(net,config,objects){
    const search=root.KiCadProjectSearch;
    if(!search||!config?.tuningProfiles?.size)return null;
    const globals=net.globalNames||[];
    const globalName=globals.includes(net.name)?net.name:globals.length===1?globals[0]:null;
    if(globalName)return search.netTuningProfile(globalName,config);
    if(globals.length)return null;
    const qualified=root.KiCadPairedReview?.qualifiedNetName(net,objects);
    if(!qualified)return null;
    const assigned=name=>search.netClasses(name,config).some(className=>className!=='Default');
    const name=qualified==='/'+net.name&&!assigned(qualified)&&assigned(net.name)?net.name:qualified;
    return search.netTuningProfile(name,config);
  }
  const impedanceText=profile=>{
    const prefix=profile.kind==='differential'?'Zdiff':profile.kind==='single-ended'?'Z₀':'Z';
    return Number.isFinite(profile.targetOhms)?prefix+' '+Number(profile.targetOhms.toPrecision(8))+' Ω':'Ω Profile';
  };
  function schematicNetBadges(nets,path,report,objects,config){
    const local=nets.filter(net=>net.path===path&&net.kind==='schematic');
    const lookup=differentialIndex(local),partners=new Map();
    for(const net of local)partners.set(net,differentialPartner(local,net,lookup));
    const result=[];
    for(const net of local){
      const partner=partners.get(net);
      const paired=partner&&partners.get(partner)===net;
      const qualifiedNetName=report&&root.KiCadPairedReview?.qualifiedNetName(net,objects);
      const signals=report&&root.KiCadSimulationResults?.match(report,{netName:net.name,sourcePath:path,qualifiedNetName});
      const simulated=signals?.some(({series})=>series.points.some(point=>Number.isFinite(point?.x)&&Number.isFinite(point?.y)));
      const profile=schematicTuningProfile(net,config,objects);
      if(!paired&&!simulated&&!profile)continue;
      const labels=[],wires=[];
      for(const primitive of net.primitives||[]){
        if(primitive.type==='text'&&schematicLabelKinds.has(primitive.kind))labels.push(primitive);
        if(primitive.kind!=='wire')continue;
        const points=primitive.points||[];
        for(let i=1;i<points.length;i++){
          const [a,b]=[points[i-1],points[i]];
          wires.push({x:(a.x+b.x)/2,y:(a.y+b.y)/2,length:Math.hypot(b.x-a.x,b.y-a.y),vertical:Math.abs(b.y-a.y)>Math.abs(b.x-a.x)});
        }
      }
      wires.sort((a,b)=>b.length-a.length);
      if(labels.length||wires.length)result.push({net,labels,wires,simulation:Boolean(simulated),partner:paired?partner:null,profile});
    }
    return result;
  }
  function parseBusLabel(raw,aliases){
    const s=String(raw??'').trim();if(!s||s.length>256)return null;
    const cleaned=s.replace(/~\{([^}]*)\}/g,'$1');
    const range=/^(.+?)\[(\d+)(?:\.\.|:)(\d+)\]$/.exec(cleaned);
    if(range){
      const prefix=range[1].trim(),a=Number(range[2]),b=Number(range[3]);
      if(!prefix||!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||Math.abs(b-a)>256)return null;
      const step=a<=b?1:-1,members=[];
      for(let i=a;;i+=step){members.push(`${prefix}${i}`);if(i===b)break;}
      return {busName:s,prefix,members};
    }
    if(s.includes('${'))return null;
    const group=/^([^~]*?)\{([^}]+)\}$/.exec(s);
    if(group&&!group[1].endsWith('~')&&!group[1].endsWith('$')){
      const rawPrefix=group[1].trim();
      const aliasLookup=tok=>{
        if(!aliases)return null;
        if(aliases instanceof Map)return aliases.get(tok)||null;
        return Array.isArray(aliases[tok])?aliases[tok]:null;
      };
      const rawTokens=group[2].trim().split(/[\s,]+/).map(t=>t.trim()).filter(Boolean).slice(0,256);
      if(!rawTokens.length)return null;
      const expandedTokens=[];
      let resolvedAlias=false;
      for(const tok of rawTokens){
        const fromAlias=aliasLookup(tok);
        if(fromAlias&&fromAlias.length){resolvedAlias=true;for(const item of fromAlias)expandedTokens.push(item);}
        else expandedTokens.push(tok);
      }
      const isSingleGroupAlias=rawTokens.length===1&&!/\[\d+(?:\.\.|:)\d+\]/.test(rawTokens[0]);
      if(isSingleGroupAlias&&!resolvedAlias&&!rawPrefix)return null;
      const sep=resolvedAlias||rawPrefix.endsWith('.')?'.':'_';
      const prefix=rawPrefix?rawPrefix.replace(/[._-]+$/,'')+sep:'';
      const members=[];
      for(const tok of expandedTokens.slice(0,256)){
        const sub=parseBusLabel(tok,aliases);
        if(sub&&sub.members.length)for(const m of sub.members)members.push(prefix?`${prefix}${m}`:m);
        else if(!isSingleGroupAlias||resolvedAlias)members.push(prefix?`${prefix}${tok}`:tok);
      }
      return {busName:s,prefix:rawPrefix,...(isSingleGroupAlias?{alias:rawTokens[0]}:{}),members:members.slice(0,256)};
    }
    return null;
  }
  function serializeSexpr(node,depth=0){
    if(depth>48)return '';
    if(node===null||node===undefined)return '';
    if(typeof node==='object'&&!Array.isArray(node)){
      if(node.quoted!==undefined)return JSON.stringify(String(node.quoted));
      if(node.omitted!==undefined)return '';
      return '';
    }
    if(!Array.isArray(node)){
      const s=String(node);
      return /^[^\s()"\\]+$/.test(s)&&s.length?s:JSON.stringify(s);
    }
    const parts=[];
    for(const item of node){
      const chunk=serializeSexpr(item,depth+1);
      if(chunk)parts.push(chunk);
    }
    return '('+parts.join(' ')+')';
  }
  const CRC32_TABLE=(()=>{const t=new Uint32Array(256);for(let i=0;i<256;i++){let c=i;for(let j=0;j<8;j++)c=(c&1)?(0xedb88320^(c>>>1)):(c>>>1);t[i]=c>>>0;}return t;})();
  function crc32(bytes){let c=0xffffffff;for(let i=0;i<bytes.length;i++)c=CRC32_TABLE[(c^bytes[i])&0xff]^(c>>>8);return (c^0xffffffff)>>>0;}
  function buildStoreZip(entries){
    const enc=new TextEncoder(),locals=[],centrals=[];
    let offset=0;
    for(const entry of entries){
      const nameBytes=enc.encode(String(entry.name||'file.txt').replace(/^\/+/,''));
      const data=entry.bytes instanceof Uint8Array?entry.bytes:enc.encode(String(entry.text??''));
      const crc=crc32(data),size=data.byteLength;
      const local=new Uint8Array(30+nameBytes.length);
      const lv=new DataView(local.buffer);
      lv.setUint32(0,0x04034b50,true);lv.setUint16(4,20,true);lv.setUint16(6,0x0800,true);
      lv.setUint16(8,0,true);lv.setUint16(10,0,true);lv.setUint16(12,0,true);
      lv.setUint32(14,crc,true);lv.setUint32(18,size,true);lv.setUint32(22,size,true);
      lv.setUint16(26,nameBytes.length,true);lv.setUint16(28,0,true);
      local.set(nameBytes,30);
      locals.push(local,data);
      const central=new Uint8Array(46+nameBytes.length);
      const cv=new DataView(central.buffer);
      cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);
      cv.setUint16(8,0x0800,true);cv.setUint16(10,0,true);cv.setUint16(12,0,true);cv.setUint16(14,0,true);
      cv.setUint32(16,crc,true);cv.setUint32(20,size,true);cv.setUint32(24,size,true);
      cv.setUint16(28,nameBytes.length,true);cv.setUint16(30,0,true);cv.setUint16(32,0,true);
      cv.setUint16(34,0,true);cv.setUint16(36,0,true);cv.setUint32(38,0,true);cv.setUint32(42,offset,true);
      central.set(nameBytes,46);
      centrals.push(central);
      offset+=local.byteLength+size;
    }
    const cdSize=centrals.reduce((s,b)=>s+b.byteLength,0);
    const eocd=new Uint8Array(22),ev=new DataView(eocd.buffer);
    ev.setUint32(0,0x06054b50,true);ev.setUint16(4,0,true);ev.setUint16(6,0,true);
    ev.setUint16(8,entries.length,true);ev.setUint16(10,entries.length,true);
    ev.setUint32(12,cdSize,true);ev.setUint32(16,offset,true);ev.setUint16(20,0,true);
    const out=new Uint8Array(offset+cdSize+22);
    let pos=0;
    for(const chunk of [...locals,...centrals,eocd]){out.set(chunk,pos);pos+=chunk.byteLength;}
    return out;
  }
  function safeExportName(raw,fallback='part'){
    const cleaned=String(raw||'').replace(/[^A-Za-z0-9._-]+/g,'_').replace(/^_+|_+$/g,'').slice(0,80);
    return cleaned||fallback;
  }
  function extractPartSymbol(part,allFiles){
    const diff=root.KiCadDesignDiff||(typeof require==='function'?require('./design-diff.js'):null);
    if(!part||!diff?.parse)return null;
    const atom=v=>v&&typeof v==='object'&&!Array.isArray(v)?v.quoted:v;
    const libId=part.saved?.library?.id||part.properties?.['Library ID']||part.properties?.lib_id||null;
    const ref=part.reference||null;
    const schFiles=(allFiles||[]).filter(f=>typeof f?.content==='string'&&/\.kicad_sch$/i.test(f.path||''));
    let targetLibId=libId;
    const parsedCache=[];
    for(const f of schFiles){
      try{
        const ast=diff.parse(f.content);
        parsedCache.push(ast);
        if(!targetLibId&&ref){
          for(const node of ast){
            if(!Array.isArray(node)||node[0]!=='symbol')continue;
            const refProp=node.find(c=>Array.isArray(c)&&c[0]==='property'&&atom(c[1])==='Reference');
            if(atom(refProp?.[2])===ref){
              const lid=node.find(c=>Array.isArray(c)&&c[0]==='lib_id');
              if(lid?.[1]){targetLibId=String(atom(lid[1]));break;}
            }
          }
        }
      }catch{}
    }
    if(!targetLibId)return null;
    const shortName=targetLibId.includes(':')?targetLibId.split(':').slice(1).join(':'):targetLibId;
    for(const ast of parsedCache){
      const libSyms=ast.find(n=>Array.isArray(n)&&n[0]==='lib_symbols');
      if(!libSyms)continue;
      const symDef=libSyms.find(n=>Array.isArray(n)&&n[0]==='symbol'&&(String(atom(n[1]))===targetLibId||String(atom(n[1]))===shortName));
      if(symDef){
        const text=`(kicad_symbol_lib\n  (version 20231120)\n  (generator "kicad-online")\n  ${serializeSexpr(symDef)}\n)\n`;
        return {filename:safeExportName(shortName||part.reference||'symbol','symbol')+'.kicad_sym',libId:targetLibId,text};
      }
    }
    return null;
  }
  function extractPartFootprint(part,allFiles){
    const diff=root.KiCadDesignDiff||(typeof require==='function'?require('./design-diff.js'):null);
    if(!part)return null;
    const atom=v=>v&&typeof v==='object'&&!Array.isArray(v)?v.quoted:v;
    const fpName=part.properties?.Footprint||part.properties?.['Footprint']||part.reference||'footprint';
    if(part.kind==='footprint'&&Array.isArray(part.saved?.tree)){
      return {filename:safeExportName(fpName.split(':').at(-1)||part.reference,'footprint')+'.kicad_mod',text:serializeSexpr(part.saved.tree)+'\n',tree:part.saved.tree};
    }
    if(!diff?.parse)return null;
    const ref=part.reference||null;
    const pcbFiles=(allFiles||[]).filter(f=>typeof f?.content==='string'&&/\.kicad_pcb$/i.test(f.path||''));
    for(const f of pcbFiles){
      try{
        const ast=diff.parse(f.content);
        for(const node of ast){
          if(!Array.isArray(node)||node[0]!=='footprint')continue;
          const refProp=node.find(c=>Array.isArray(c)&&((c[0]==='property'&&atom(c[1])==='Reference')||(c[0]==='fp_text'&&atom(c[1])==='reference')));
          const nodeRef=atom(refProp?.[2]);
          if((ref&&nodeRef===ref)||(part.uuid&&atom(node.find(c=>Array.isArray(c)&&c[0]==='uuid')?.[1])===part.uuid)){
            const name=String(atom(node[1])||fpName).split(':').at(-1);
            return {filename:safeExportName(name||ref,'footprint')+'.kicad_mod',text:serializeSexpr(node)+'\n',tree:node,pcbContent:f.content};
          }
        }
      }catch{}
    }
    return null;
  }
  function boardSideLeader({cx,cy,vl,vr,vt,vb},half){
    let dx=Math.max(vl,Math.min(vr,cx))-cx,dy=Math.max(vt,Math.min(vb,cy))-cy;
    // A zoomed component can fill the viewport. Point inside its visible body in that case.
    if(Math.max(Math.abs(dx),Math.abs(dy))<=half){
      dx=(vl+vr)/2-cx;dy=(vt+vb)/2-cy;
    }
    const span=Math.max(Math.abs(dx),Math.abs(dy))||1;
    return {x1:cx+dx*half/span,y1:cy+dy*half/span,x2:cx+dx,y2:cy+dy};
  }
  function extractBoardPartSides(pcbContent){
    const byRef=new Map(),byUuid=new Map();
    if(typeof pcbContent!=='string'||!pcbContent)return {byRef,byUuid};
    const diff=root.KiCadDesignDiff||(typeof require==='function'?require('./design-diff.js'):null);
    const atom=v=>v&&typeof v==='object'&&!Array.isArray(v)?v.quoted:v;
    if(diff?.parse){
      try{
        const ast=diff.parse(pcbContent);
        for(const node of ast){
          if(!Array.isArray(node)||(node[0]!=='footprint'&&node[0]!=='module'))continue;
          const layerNode=node.find(c=>Array.isArray(c)&&c[0]==='layer');
          const layer=String(atom(layerNode?.[1])||'');
          const side=/^B\./i.test(layer)?'B':/^F\./i.test(layer)?'T':null;
          if(!side)continue;
          const refProp=node.find(c=>Array.isArray(c)&&((c[0]==='property'&&atom(c[1])==='Reference')||(c[0]==='fp_text'&&atom(c[1])==='reference')));
          const ref=String(atom(refProp?.[2])||'').trim();
          if(ref&&!ref.startsWith('#'))byRef.set(ref,side);
          const pathNode=node.find(c=>Array.isArray(c)&&c[0]==='path');
          const rawPath=String(atom(pathNode?.[1])||'');
          const leaf=rawPath.split('/').filter(Boolean).at(-1);
          if(leaf)byUuid.set(leaf,side);
          const tedit=node.find(c=>Array.isArray(c)&&c[0]==='tstamp');
          const ts=String(atom(tedit?.[1])||'');
          if(ts)byUuid.set(ts,side);
        }
      }catch{}
    }
    return {byRef,byUuid};
  }

  function touchNetIndex(nets, path) {
    const index=new Map();
    for(const net of nets)if(net.path===path)for(const primitive of net.primitives||[]){
      if(!['wire','junction','pin','label','global_label','hierarchical_label','sheet-pin','symbol','symbol-property','track','arc','pad','via','zone','zone-outline'].includes(primitive.electricalKind||primitive.kind))continue;
      const linked=index.get(primitive);
      if(!linked)index.set(primitive,[net]);
      else if(linked.length===1?linked[0].id!==net.id:!linked.some(n=>n.id===net.id))linked.push(net);
    }
    return index;
  }
  function touchNetCandidates(primitives,index) {
    const choices=new Map();for(const primitive of primitives)for(const net of index.get(primitive)||[]){
      if(!choices.has(net.id))choices.set(net.id,{net,layers:new Set()});
      if(primitive.layer)choices.get(net.id).layers.add(primitive.layer);
    }
    return [...choices.values()];
  }
  // Keep saved part identity when a pad or pin belongs to a component.
  function selectionCandidates(primitives,index,objects,path,mode='all') {
    const choices=[];
    if(mode==='pin'){
      const seen=new Set();for(const primitive of primitives){if(!['pin','pin-marker','pin-number','pin-name','pad'].includes(primitive.kind))continue;
        const pinNumber=String(primitive.pinNumber??primitive.name??'');if(!pinNumber)continue;
        let object=resolveObject(objects,path,{uuid:primitive.ownerUuid||primitive.uuid,reference:primitive.reference});if(object?.parentId)object=objects.find(o=>o.id===object.parentId&&o.path===path);
        const key=JSON.stringify([object?.uuid,pinNumber]);if(!object||!['symbol','footprint'].includes(object.kind)||seen.has(key))continue;seen.add(key);
        choices.push({kind:'pin',object,primitive,pinNumber,layers:new Set(primitive.layer?[primitive.layer]:[])});
      }return choices;
    }
    if(mode!=='part')for(const entry of touchNetCandidates(primitives,index))choices.push({...entry,kind:'net'});
    if(mode!=='net'){
      const seen=new Set();
      for(const primitive of primitives){
        let object=resolveObject(objects,path,{uuid:primitive.uuid,reference:primitive.reference,parent:primitive.ownerUuid?{uuid:primitive.ownerUuid}:null});
        if(object?.parentId)object=objects.find(o=>o.id===object.parentId&&o.path===path);
        if(!object||!['symbol','footprint'].includes(object.kind)||seen.has(object.id))continue;
        seen.add(object.id);choices.push({kind:'part',object,layers:new Set(primitive.layer?[primitive.layer]:[])});
      }
    }
    return choices;
  }
  function measurement(a, b) {
    if (![a?.x,a?.y,b?.x,b?.y].every(Number.isFinite)) return null;
    const dx = b.x - a.x, dy = b.y - a.y;
    return {dx, dy, distance: Math.hypot(dx, dy)};
  }
  // Literal field queries: quoted phrases, field:value and -excluded terms.
  function matchesSearch(item, query, nets=[]) {
    const fields={ref:item.reference||item.properties?.Reference||'',value:item.properties?.Value||'',type:item.kind,sheet:item.path,net:nets.join(' '),footprint:item.properties?.Footprint||item.properties?.['Library ID']||''};
    for(const [key,value] of Object.entries(item.properties||{}))fields[key.toLowerCase()]=String(value);
    const all=[item.label,...Object.values(fields)].join(' ').toLowerCase();
    const tokens=String(query).slice(0,2000).match(/-?(?:[^\s" ]+:)?"[^"]*"|\S+/g)||[];
    return tokens.every(token=>{const exclude=token[0]==='-';if(exclude)token=token.slice(1);const colon=token.indexOf(':');const key=colon>0?token.slice(0,colon).toLowerCase():null;const term=(key?token.slice(colon+1):token).replace(/^"|"$/g,'').toLowerCase();const found=String(key?fields[key]??'':all).toLowerCase().includes(term);return exclude?!found:found;});
  }
  function sheetTarget(item, availablePaths = null) {
    const name=item?.properties?.Sheetfile??item?.properties?.['Sheet file'];
    if(typeof name!=='string'||!name||/[\x00-\x1f\x7f:]/.test(name)||name.startsWith('/')||name.startsWith('\\'))return null;
    const normalized=name.replace(/\\/g,'/');
    const parts=String(item.path||'').split('/');parts.pop();
    let exactValid=true;
    for(const part of normalized.split('/')){if(part==='..'){if(!parts.length){exactValid=false;break;}parts.pop();}else if(part!=='.'&&part)parts.push(part);}
    const exact=exactValid&&parts.length?parts.join('/'):null;
    if(!availablePaths)return exact;
    if(root.KiCadBrowserData?.resolveSheetPath){
      const resolved=root.KiCadBrowserData.resolveSheetPath(item.path,name,availablePaths);
      if(resolved)return resolved;
    }
    const list=Array.isArray(availablePaths)?availablePaths:availablePaths instanceof Map?[...availablePaths.keys()]:[...availablePaths];
    if(!list.length)return exact;
    const exactSet=new Set(list);
    if(exact&&exactSet.has(exact))return exact;
    const byLower=new Map();
    for(const p of list){const key=String(p).toLowerCase();if(!byLower.has(key))byLower.set(key,[]);byLower.get(key).push(p);}
    if(exact){const ci=byLower.get(exact.toLowerCase());if(ci?.length===1)return ci[0];}
    const stripped=normalized.split('/').filter(s=>s&&s!=='.'&&s!=='..').join('/');
    for(const candidate of [exact,stripped].filter(Boolean)){
      const suffix='/'+candidate.toLowerCase();
      const matches=list.filter(p=>String(p).toLowerCase()===candidate.toLowerCase()||String(p).toLowerCase().endsWith(suffix));
      if(matches.length===1)return matches[0];
    }
    const base=(exact||stripped).split('/').at(-1)?.toLowerCase();
    if(base){
      const baseMatches=list.filter(p=>String(p).split('/').at(-1).toLowerCase()===base);
      if(baseMatches.length===1)return baseMatches[0];
      if(baseMatches.length>1){
        const parentDirs=String(item.path||'').split('/').slice(0,-1);
        const scored=baseMatches.map(p=>{
          const candDirs=String(p).split('/').slice(0,-1);
          let common=0;while(common<parentDirs.length&&common<candDirs.length&&parentDirs[common].toLowerCase()===candDirs[common].toLowerCase())common++;
          return {path:p,common,hops:(parentDirs.length-common)+(candDirs.length-common)};
        }).sort((a,b)=>b.common-a.common||a.hops-b.hops);
        if(scored[0].common!==scored[1].common||scored[0].hops!==scored[1].hops)return scored[0].path;
      }
    }
    return exact;
  }
  // File hierarchy, with query ancestors retained and bounded cycle traversal.
  // Gallery canvases use their own rendered primitives, never primitive identities
  // from a different file or a prior cached drawing.
  function sheetPageHighlights(nets, selection, design, path) {
    const wanted=new Set(selection?.netIds||[]), uuids=new Set(selection?.uuids||[]);
    const groups=(nets||[]).filter(net=>net.path===path&&wanted.has(net.id));
    const primitives=(design?.primitives||[]).filter(p=>uuids.has(p.uuid)||uuids.has(p.ownerUuid));
    return [...groups,...(primitives.length?[{primitives}]:[])];
  }
  // Logical intersheet airwires join only connectivity resolved by the net model.
  // One representative saved connection point per sheet avoids a dense mesh.
  function sheetOverviewLayout(entries) {
    const instances=new Map(),duplicates=new Set();
    entries.forEach((entry,index)=>{for(const placement of entry.placements||[]){if(typeof placement.id!=='string')continue;if(instances.has(placement.id))duplicates.add(placement.id);else instances.set(placement.id,{placement,index});}});
    const parents=entries.map(()=>new Set()),children=entries.map(()=>new Set()),anchors=entries.map(()=>new Map());
    const compareAnchor=(a,b)=>a.x-b.x||a.y-b.y;
    // Only saved, unambiguous instance ancestry establishes layout relationships.
    for(const {placement,index}of instances.values()){
      if(placement.unresolved||duplicates.has(placement.id)||placement.parentId==null)continue;
      const seen=new Set([placement.id]);let ancestor=placement,valid=true;
      while(ancestor.parentId!=null){const parent=instances.get(ancestor.parentId);if(!parent||duplicates.has(ancestor.parentId)||parent.placement.unresolved||seen.has(ancestor.parentId)){valid=false;break;}seen.add(ancestor.parentId);ancestor=parent.placement;}
      const parent=instances.get(placement.parentId);
      if(valid&&parent.index!==index){
        parents[index].add(parent.index);children[parent.index].add(index);
        const point=placement.sheetPosition,previous=anchors[parent.index].get(index);
        if(Number.isFinite(point?.x)&&Number.isFinite(point?.y)&&(!previous||compareAnchor(point,previous)<0))anchors[parent.index].set(index,point);
      }
    }
    const compare=(a,b)=>String(entries[a].path).localeCompare(String(entries[b].path),'en');
    const pending=parents.map(p=>p.size),depth=entries.map(entry=>entry.hierarchyDepth||0),queue=entries.map((_,i)=>i).filter(i=>!pending[i]).sort(compare),order=[];
    for(let cursor=0;cursor<queue.length;cursor++){const index=queue[cursor];order.push(index);for(const child of [...children[index]].sort(compare)){depth[child]=Math.max(depth[child],depth[index]+1);if(!--pending[child])queue.push(child);}}
    const resolved=new Set(order),tree=entries.map(()=>[]),roots=[];
    for(const index of order){const candidates=[...parents[index]].filter(p=>resolved.has(p)).sort((a,b)=>depth[b]-depth[a]||compare(a,b));if(candidates.length)tree[candidates[0]].push(index);else roots.push(index);}
    // A corrupt file-level cycle is displayed as independent pages, never hidden.
    entries.forEach((_,index)=>{if(!resolved.has(index)){roots.push(index);depth[index]=0;}});
    const gap=24,rankGap=64,widths=entries.map(e=>e.design.page?.width||297),heights=entries.map(e=>e.design.page?.height||210);
    const span=[...widths],childWidth=entries.map(()=>0);
    for(const index of [...order].reverse()){
      tree[index].sort((a,b)=>{
        const left=anchors[index].get(a),right=anchors[index].get(b);
        return left&&right?compareAnchor(left,right)||compare(a,b):Number(!!right)-Number(!!left)||compare(a,b);
      });
      const members=tree[index];
      childWidth[index]=members.reduce((sum,child)=>sum+span[child],0)+Math.max(0,members.length-1)*gap;
      span[index]=Math.max(span[index],childWidth[index]);
    }
    const positions=entries.map(()=>({x:0,y:0})),ranks=[],stack=[];
    let width=0;
    for(const index of roots.sort(compare)){stack.push({index,left:width});width+=span[index]+gap;}
    width=Math.max(0,width-gap);
    while(stack.length){
      const {index,left}=stack.pop();
      positions[index].x=left+(span[index]-widths[index])/2;
      (ranks[depth[index]]??=[]).push(index);
      let childLeft=left+(span[index]-childWidth[index])/2;
      for(const child of tree[index]){stack.push({index:child,left:childLeft});childLeft+=span[child]+gap;}
    }
    let y=36;
    for(const row of ranks.filter(Boolean)){
      for(const index of row)positions[index].y=y;
      y+=Math.max(...row.map(index=>heights[index]))+rankGap;
    }
    return {positions,width:width||297,height:ranks.length?y-20:210};
  }
  function composeSheetOverview(entries,links=[],dark=false) {
    const primitives=[],pages=[],highlighted=[];
    const isMini=entries.length>0&&entries.every(e=>Boolean(e.miniatureCard)||(e.design.page?.width===192&&e.design.page?.height===64&&!(e.design.primitives?.length)));
    const layout=sheetOverviewLayout(entries);
    entries.forEach((entry,index)=>{
      const {x,y}=layout.positions[index],w=entry.design.page?.width||297,h=entry.design.page?.height||210;
      const shift=p=>({...p,x:p.x+x,y:p.y+y});
      const instanceCount=entry.instanceCount||1;
      if(!isMini){
        primitives.push({type:'polyline',points:[{x:x+1.8,y:y+h+1.4},{x:x+w+1.4,y:y+h+1.4},{x:x+w+1.4,y:y+1.8}],color:dark?'#0b141a':'#cbd5e1',width:2.2,pick:false});
      }
      // A reused source is rendered once; backing pages show its placements.
      for(let depth=Math.min(3,instanceCount-1);depth>0;depth--){const offset=depth*3;primitives.push({type:'polygon',points:[{x:x+offset,y:y+offset},{x:x+w+offset,y:y+offset},{x:x+w+offset,y:y+h+offset},{x:x+offset,y:y+h+offset}],color:dark?'#344958':'#d4dfe8',fill:true,stroke:false,pick:false});}
      const background={type:'polygon',points:[{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}],color:dark?'#192a34':'#ffffff',fill:true,stroke:false,pick:false};
      const shortName=String(entry.label||entry.path).split(/[\\/]/).at(-1).replace(/\.(?:kicad_sch|sch|schdoc|dsn|edf)$/i,'');
      const showPageOrdinal=!isMini&&!root.KiCadAndroidRuntime&&Boolean(root.document?.body?.hasAttribute?.('data-workspace-chrome'));
      const cardTitle=showPageOrdinal?`${index+1} · ${shortName}`:shortName;
      primitives.push(background);
      if(!isMini)primitives.push({type:'polyline',points:[{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h},{x,y}],color:dark?'#355064':'#b8c7d6',width:.45,pick:false});
      primitives.push({type:'text',kind:'overview-title',x,y:y-22,text:cardTitle+(instanceCount>1?` ×${instanceCount}`:''),size:4.2,minPixelSize:12,maxTextWidth:w,minDisplayWidthPx:120,bold:true,align:'left',color:dark?'#e5eff5':'#132938',pick:false});
      if(entry.instanceLabel)primitives.push({type:'text',kind:'overview-subtitle',x,y:y-6,text:entry.instanceLabel+(entry.totalInstanceCount>instanceCount?` · ${instanceCount} of ${entry.totalInstanceCount} connected`:''),size:2.5,minPixelSize:10,maxTextWidth:w,minDisplayWidthPx:240,align:'left',color:dark?'#a9bdca':'#536779',pick:false});
      const selected=new Set(entry.groups.flatMap(g=>g.primitives||[]));
      for(const [sourceIndex,source] of entry.design.primitives.entries()){
        const p={...source,frame:false,sourcePath:entry.path,sourceInstanceId:entry.instanceId,sourceIndex};
        if(Number.isFinite(source.x)&&Number.isFinite(source.y)){p.x=source.x+x;p.y=source.y+y;}
        for(const key of ['start','mid','end','connectPoint'])if(source[key]&&Number.isFinite(source[key].x))p[key]=shift(source[key]);
        if(source.points)p.points=source.points.map(shift);
        primitives.push(p);if(selected.has(source))highlighted.push(p);
      }
      pages.push({path:entry.path,x,y,w,h,label:entry.label,instanceCount,instances:entry.instances||[],placements:entry.placements||[],instanceId:entry.instanceId});
    });
    const connection=sheetOverviewConnections(pages,links);
    return {design:{primitives,layers:[...new Set(entries.flatMap(e=>e.design.layers||[]))],page:{width:layout.width,height:layout.height},overviewPages:pages},pages,highlighted,...connection,connectionKey:sheetOverviewConnectionKey(links),layoutKey:sheetOverviewKey(entries,dark),sourceDesigns:new Map(entries.map(entry=>[entry.path,entry.design]))};
  }
  function sheetOverviewConnections(pages,links){
    const airwires=[];let unresolved=0;
    for(const link of links.slice(0,256)){
      const endpoint=end=>{const page=pages.find(p=>p.path===end.path);if(!page||!Number.isFinite(end.position?.x)||!Number.isFinite(end.position?.y))return null;const layer=end.instanceId?page.placements.findIndex(p=>p.id===end.instanceId):0;if(end.instanceId&&page.placements.length&&layer<0)return null;const offset=end.instanceId===page.instanceId?0:Math.min(3,Math.max(0,layer))*3;return {x:page.x+offset+end.position.x,y:page.y+offset+end.position.y};};
      const from=endpoint(link.from),to=endpoint(link.to);if(from&&to)airwires.push({type:'line',points:[from,to],fromAnchor:from,toAnchor:to,fromPath:link.from.path,toPath:link.to.path,color:'#edc14b',width:.35,pick:false,name:link.name});else unresolved++;
    }
    return {airwires,routing:{mode:'bezier',omitted:Math.max(0,links.length-256),unresolved}};
  }
  function sheetOverviewConnectionKey(links){return JSON.stringify([links.length,links.slice(0,256).map(link=>[link.name,...[link.from,link.to].map(end=>[end.path,end.netId,end.instanceId,end.position?.x,end.position?.y])])]);}
  function sheetOverviewKey(entries,dark){return JSON.stringify([dark,entries.map(e=>[e.path,e.label,e.hierarchyDepth,e.instanceId,e.instanceLabel,e.instanceCount,e.totalInstanceCount,e.design.page?.width,e.design.page?.height,(e.placements||[]).map(p=>[p.id,p.parentId,p.sheetPosition?.x,p.sheetPosition?.y])])]);}
  function refreshSheetOverview(previous,entries,links=[],dark=false){
    if(!previous||previous.layoutKey!==sheetOverviewKey(entries,dark)||entries.some(entry=>previous.sourceDesigns.get(entry.path)!==entry.design))return composeSheetOverview(entries,links,dark);
    const selected=new Map(entries.map(entry=>[entry.path,new Set(entry.groups.flatMap(group=>group.primitives||[]))]));
    previous.highlighted=previous.design.primitives.filter(p=>Number.isInteger(p.sourceIndex)&&selected.get(p.sourcePath)?.has(previous.sourceDesigns.get(p.sourcePath).primitives[p.sourceIndex]));
    const key=sheetOverviewConnectionKey(links);if(previous.connectionKey!==key){Object.assign(previous,sheetOverviewConnections(previous.pages,links));previous.connectionKey=key;}return previous;
  }
  function sheetOverviewEntries(sheets,links){
    const entries=sheetEntries(sheets,links),byPath=new Map(entries.filter(e=>e.sheet).map(e=>[e.sheet.path,e]));
    const outgoing=new Map(),incoming=new Set();
    for(const [index,link]of links.entries()){const target=sheetTarget(link,byPath);if(!byPath.has(link.path)||!byPath.has(target))continue;if(!outgoing.has(link.path))outgoing.set(link.path,[]);outgoing.get(link.path).push({link,target,index});incoming.add(target);}
    for(const entry of byPath.values()){entry.instanceCount=0;entry.instances=[];entry.placements=[];}
    let placements=0,truncated=false;
    const visit=(path,names,ancestors,chain=[path],parentId=null,sheetId=null,sheetPosition=null,nativePath=null)=>{if(ancestors.has(path))return;if(placements>=4096){truncated=true;return;}placements++;const entry=byPath.get(path),id=JSON.stringify(chain);entry.instanceCount++;if(entry.instances.length<256)entry.instances.push(names.join(' / '));entry.placements.push({id,path,parentId,sheetId,nativePath,depth:names.length-1,...(sheetPosition?{sheetPosition}:{}),label:names.join(' / ')});const next=new Set(ancestors);next.add(path);for(const {link,target,index}of outgoing.get(path)||[])visit(target,[...names,link.label||byPath.get(target).sheet.label||target],next,[...chain,`${link.uuid||link.id||index}:${target}`],id,link.uuid||link.id||null,link.position,nativePath&&link.uuid?nativePath+'/'+link.uuid:null);};
    for(const [path,entry]of byPath)if(!incoming.has(path))visit(path,[entry.sheet.label||path],new Set(),[path],null,null,null,entry.sheet.rootUuid?'/'+entry.sheet.rootUuid:null);
    // Cyclic/unrooted sources remain visible without inventing placements.
    for(const [path,entry]of byPath)if(!entry.instanceCount){entry.instanceCount=1;entry.instances=[entry.sheet.label||path];entry.placements=[{id:JSON.stringify([path]),path,parentId:null,sheetId:null,label:entry.sheet.label||path,unresolved:true}];entry.instanceUnresolved=true;}
    if(truncated)for(const entry of byPath.values())entry.instanceTruncated=true;
    return entries;
  }
  function overviewNetLinks(nets, selectedIds, hierarchy=[]) {
    const edges=[],seen=new Set();
    for(const id of [...new Set(selectedIds)].slice(0,200)){
      const related=root.KiCadNetModel?.relatedSchematicNets(nets,id,hierarchy)?.matches||[];
      const byPath=new Map();
      for(const net of related)if(!byPath.has(net.path))byPath.set(net.path,net);
      const selected=nets.find(net=>net.id===id),source=selected&&byPath.get(selected.path);
      if(!source)continue;
      const endpoint=net=>{
        const members=(net.members||[]).filter(m=>Number.isFinite(m.position?.x)&&Number.isFinite(m.position?.y));
        const member=members.find(m=>['global_label','hierarchical_label','sheet_pin'].includes(m.kind))||members[0];
        return {path:net.path,netId:net.id,position:member?{...member.position}:null};
      };
      for(const target of byPath.values()){
        if(target.path===source.path)continue;
        const key=[source.id,target.id].sort().join('\n');if(seen.has(key))continue;seen.add(key);
        edges.push({name:source.name,from:endpoint(source),to:endpoint(target)});
        if(edges.length>=512)return edges;
      }
    }
    return edges;
  }
  function sheetEntries(sheets, links, query = "", collapsed = new Set()) {
    const byPath = new Map(sheets.map(sheet => [sheet.path, sheet]));
    const outgoing = new Map(), incoming = new Map();
    for (const link of links) {
      const target = sheetTarget(link, byPath);
      if (!target) continue;
      if (!outgoing.has(link.path)) outgoing.set(link.path, []);
      outgoing.get(link.path).push({link, target});
      if (!incoming.has(target)) incoming.set(target, []);
      incoming.get(target).push(link);
    }
    const term = String(query).trim().toLowerCase(), visible = new Set();
    if (term) {
      for (const sheet of sheets) {
        if (`${sheet.path} ${sheet.label}`.toLowerCase().includes(term)) visible.add(sheet.path);
      }
      for (const link of links) {
        const resolved = sheetTarget(link, byPath);
        if (`${link.label} ${resolved}`.toLowerCase().includes(term)) {
          visible.add(link.path);
          if (byPath.has(resolved)) visible.add(resolved);
        }
      }
      const queue = [...visible];
      for (let i = 0; i < queue.length; i++) {
        for (const parent of incoming.get(queue[i]) || []) {
          if (!visible.has(parent.path)) { visible.add(parent.path); queue.push(parent.path); }
        }
      }
    }
    const entries = [], emitted = new Set();
    const visit = (sheet, depth, chain) => {
      if (emitted.has(sheet.path) || chain.has(sheet.path) || depth > 32) return;
      emitted.add(sheet.path);
      const children = outgoing.get(sheet.path) || [];
      if (!term || visible.has(sheet.path)) entries.push({sheet, depth, parents: incoming.get(sheet.path) || [], hasChildren: children.length > 0});
      const next = new Set(chain); next.add(sheet.path);
      for (const {link, target} of children) {
        const child = byPath.get(target);
        if (child) {
          // Mark hidden descendants so the orphan pass cannot re-add collapsed branches.
          const start = entries.length;
          visit(child, depth + 1, next);
          if (!term && collapsed.has(sheet.path)) entries.splice(start);
        } else if ((!term || `${link.label} ${target}`.toLowerCase().includes(term)) && (term || !collapsed.has(sheet.path))) {
          entries.push({link, target, depth: depth + 1, unavailable: true});
        }
      }
    };
    for (const sheet of sheets.filter(sheet => !incoming.has(sheet.path))) visit(sheet, 0, new Set());
    for (const sheet of sheets) if (!emitted.has(sheet.path)) visit(sheet, 0, new Set());
    return entries;
  }
  // A file can have several saved hierarchy instances. Keep all attributed pages
  // together on its file row rather than assigning a guessed page to an instance.
  function savedSheetPages(files, links, rootPath, parseSource) {
    const pages=new Map(), value=item=>item?.quoted??item;
    const children=(node,tag)=>Array.isArray(node)?node.filter(item=>Array.isArray(item)&&item[0]===tag):[];
    const add=(path,page)=>{page=value(page);if(typeof page!=="string"&&typeof page!=="number")return;page=String(page).trim();if(!page||page.length>64)return;if(!pages.has(path))pages.set(path,new Set());pages.get(path).add(page);};
    const rootFile=files.find(file=>file.path===rootPath);let rootUuid=null;
    const filePaths=new Set(files.map(f=>f.path));
    try {if(rootFile){const ast=parseSource(rootFile.content,rootFile);rootUuid=value(children(ast,'uuid')[0]?.[1]);for(const group of children(ast,'sheet_instances'))for(const item of children(group,'path')){const instance=value(item[1]);if(typeof instance!=='string'||!instance.startsWith('/'))continue;const parts=instance.split('/').filter(Boolean);if(parts[0]===rootUuid)parts.shift();let target=rootPath;for(const id of parts){const matches=links.filter(link=>link.path===target&&link.uuid===id&&sheetTarget(link,filePaths));if(matches.length!==1){target=null;break;}target=sheetTarget(matches[0],filePaths);}if(target)for(const page of children(item,'page'))add(target,page[1]);}}}catch{};
    for(const link of links){const target=sheetTarget(link,filePaths),tree=link.saved?.tree;if(!target||link.saved?.truncated)continue;for(const instances of children(tree,'instances'))for(const project of children(instances,'project'))for(const path of children(project,'path')){const instance=value(path[1]);if(typeof rootUuid!=='string'||!rootUuid||typeof instance!=='string'||instance.split('/').filter(Boolean)[0]!==rootUuid)continue;for(const page of children(path,'page'))add(target,page[1]);}}
    return pages;
  }
  function sheetHistory(limit=256) {
    let paths=[],index=-1;
    return {visit(path){if(paths[index]===path)return;paths=paths.slice(0,index+1);paths.push(path);if(paths.length>limit)paths.shift();index=paths.length-1;},
      target(delta){return paths[index+delta]??null;},move(delta){if(index+delta<0||index+delta>=paths.length)return null;index+=delta;return paths[index];}};
  }
  function rootSheetPath(start,objects,files) {
    const loaded=new Set(files.filter(file=>/\.(?:kicad_sch|sch)$/i.test(file.path)).map(file=>file.path)),seen=new Set();let path=start;
    while(loaded.has(path)&&!seen.has(path)){
      seen.add(path);const parents=[...new Set(objects.filter(o=>o.kind==='sheet'&&sheetTarget(o)===path&&loaded.has(o.path)).map(o=>o.path))];
      if(!parents.length)return path;if(parents.length!==1)return null;path=parents[0];
    }
    return null;
  }
  function symbolUuidFromPath(object) {
    const tree = object?.saved?.tree;
    if (!Array.isArray(tree)) return null;
    const path = tree.find((item) => Array.isArray(item) && item[0] === "path");
    const value = path?.[1]?.quoted ?? path?.[1];
    return typeof value === "string" && /^\/(?:[^/]+\/)*[0-9a-f-]{36}$/i.test(value) ? value.slice(value.lastIndexOf("/") + 1) : null;
  }
  function relatedFallback(objects, selection) {
    if (!selection || selection.kind !== "part" || typeof selection.reference !== "string" || !selection.reference ||
      selection.reference.startsWith("#")) return {error:"No unambiguous part reference is available."};
    const candidates = objects.filter((item) => ["symbol","footprint"].includes(item.kind) && item.reference === selection.reference);
    if (!candidates.length) return {error:`${selection.reference} is not loaded in this view.`};
    if (new Set(candidates.map((item) => item.path)).size > 1) return {error:`${selection.reference} occurs in multiple files; select by saved UUID.`};
    if (candidates.length === 1) return {object:candidates[0]};
    const first = candidates.filter((item) => String(item.properties?.Unit) === "1");
    return first.length === 1 ? {object:first[0]} : {error:`${selection.reference} has multiple matching units.`};
  }
  function objectNetLookup(){
    let source=null,paths=new Map(),order=new Map();
    return (model,object)=>{
      if(!object)return[];
      if(source!==model){
        source=model;paths=new Map();order=new Map();
        for(const [rank,net]of model.nets.entries()){
          order.set(net,rank);if(!paths.has(net.path))paths.set(net.path,{ids:new Map(),owners:new Map()});
          const index=paths.get(net.path),add=(map,key)=>{if(!map.has(key))map.set(key,[]);map.get(key).push(net);};
          for(const id of new Set(net.objectIds))add(index.ids,id);
          for(const owner of new Set(net.primitives.map(p=>p.ownerUuid)))add(index.owners,owner);
        }
      }
      const index=paths.get(object.path);if(!index)return[];
      const direct=index.ids.get(object.id)||[];
      if(!['symbol','footprint'].includes(object.kind))return direct;
      return [...new Set([...direct,...(index.owners.get(object.uuid)||[])])].sort((a,b)=>order.get(a)-order.get(b));
    };
  }
  // Build population overlays only when source objects or the selected variant change.
  const exclusionMarkers={
    bom:{label:'BoM',name:'Excluded from BoM'},
    board:{label:'PCB',name:'Excluded from board'},
    simulation:{label:'SIM',name:'Excluded from simulation'},
    position:{label:'POS',name:'Excluded from position files'}
  };
  function symbolExclusions(item){
    if((item.kind!=='symbol'&&item.kind!=='sheet')||(item.reference||item.properties?.Reference)?.startsWith('#'))return [];
    const markers=[];
    if(item.excludeFromBom)markers.push('bom');
    if(item.excludeFromBoard||item.properties?.['Exclude from board']==='Yes')markers.push('board');
    if(item.bomExclusions?.simulation)markers.push('simulation');
    if(item.bomExclusions?.position)markers.push('position');
    return markers;
  }
  // Panning must not index every copper segment on a large board each frame.
  function populationOverlayCache(){
    let source=null,base=null,variantId=null,paths=new Map();
    return (objects,model,variant,path)=>{
      if(source!==objects||base!==model||variantId!==variant){
        source=objects;base=model;variantId=variant;paths=new Map();
        const originals=variant==='default'?null:new Map(model.objects.map(item=>[item.id,item]));
        for(const item of objects){
          if(!['symbol','footprint','sheet'].includes(item.kind)||!item.position)continue;
          const original=originals?.get(item.id);
          const fields=original?Object.keys(item.properties).filter(key=>item.properties[key]!==original.properties[key]):[];
          const placementChanged=Boolean(original&&(item.populated!==original.populated||item.excludeFromBoard!==original.excludeFromBoard));
          const exclusions=symbolExclusions(item);
          if(item.populated!==false&&!fields.length&&!placementChanged&&!exclusions.length)continue;
          if(!paths.has(item.path))paths.set(item.path,[]);
          paths.get(item.path).push({item,fields,placementChanged,exclusions});
        }
      }
      return paths.get(path)||[];
    };
  }
  function mount(options) {
    const { files, repository, ref, rootFile, pcb, getCanvas, currentFile, focus, openSheet } = options;
    const retainedControls=new Map();
    const $ = (id) => {const node=document.getElementById(id)||retainedControls.get(id);if(node)retainedControls.set(id,node);return node;};
    const make = (tag, text) => { const node = document.createElement(tag); if (text !== undefined) node.textContent = String(text); return node; };
    const button = (text, handler) => { const node = make("button", text); node.type = "button"; node.onclick = handler; return node; };
    function dismissHeading(title,close,label='Close'){
      const header=make('header');header.className='surface-close-heading';
      close.className='surface-dismiss';close.textContent='×';close.title=label;close.setAttribute('aria-label',label);
      header.append(title,close);return header;
    }
    const collaboration=root.KiCadVSCodeContext?.collaboration;
    const KiCadReviewComments=collaboration?.provider==='gitlab'?root.KiCadReviewComments.forWorkspace({repository,ref,file:rootFile},{...collaboration,file:collaboration.prefix?collaboration.prefix+'/'+rootFile:rootFile}):root.KiCadReviewComments;
    const provider=collaboration?.provider||options.provider||'github',providerName=provider==='gitlab'?'GitLab':'GitHub',host=provider==='gitlab'?KiCadReviewComments.normalizeScope({provider:'gitlab',host:collaboration?.host||options.host||'https://gitlab.com',repository,ref,file:rootFile}).host:'https://github.com',providerContext=provider==='gitlab'?{provider,host}:{}, remoteAvailable=['github','gitlab'].includes(provider)&&(root.KiCadAndroidRuntime?root.KiCadAndroidOnline===true:Boolean(collaboration)||!root.KiCadVSCodeContext&&!root.KiCadLocalRuntime);
    const localCommentsEnabled=false;
    const commentingEnabled=remoteAvailable||localCommentsEnabled;
    const reviewPanesHidden=()=>document.body?.getAttribute('data-review-panes-hidden')==='true';
    if(!commentingEnabled)document.body?.setAttribute('data-commenting-disabled','true');
    const singleIssueKey=JSON.stringify(['kivi-review-issue',provider,host,(collaboration?.repository||options.pullRepository||repository).toLowerCase()]);
    const issueNumber=value=>/^\d+$/.test(String(value??'').trim())&&Number.isSafeInteger(Number(value))&&Number(value)>0?Number(value):null;
    let singleReviewIssue=remoteAvailable?issueNumber(options.defaultReviewIssue):null;
    if(remoteAvailable)try{
      const savedIssue=root.localStorage?.getItem(singleIssueKey);
      if(savedIssue!=null)singleReviewIssue=issueNumber(savedIssue);
    }catch{}
    let preferredReviewIssue=singleReviewIssue;
    const browserSessionEligible=['github','gitlab'].includes(provider)&&!root.KiCadVSCodeContext&&!root.KiCadAndroidRuntime&&!root.KiCadLocalRuntime;
    let activeReviewTransport=browserSessionEligible?'website-session':null,tokenConfigured=false,transportManuallySet=false;
    const directTransportTypes=new Set(['github-auth-status','gitlab-auth-status','connect-repository-session','open-options','work-board-list','work-board-read','work-board-move','work-board-add']);
    const request = async (type, extra = {}, {quiet=false}={}) => { const transportExtra=activeReviewTransport&&!directTransportTypes.has(type)&&extra.reviewTransport===undefined?{reviewTransport:activeReviewTransport,...(activeReviewTransport==='website-session'&&!transportManuallySet?{autoApiFallback:true}:{})}:{}; const reply = await runtimeSend({type,...transportExtra, ...extra,...providerContext}); if(!quiet&&reply?.accessIssue)root.KiCadStartupHealth?.showAccessIssue(reply.accessIssue); if (!reply?.ok) throw new Error(reply?.error || (quiet && reply?.accessIssue?.message) || "The extension could not complete this request."); return reply.result; };
    const sessionCommentReads=new Set(['github-thread-read','chat-thread-list','github-annotations','github-discussion-categories','comment-policy-status']);
    const commentMutations=new Set(['github-publish-comment','comment-publish','chat-message-write','github-comment-delete','github-recover-publication']);
    const commentTransports=new Map();
    const restrictedCommentAccess=message=>/SAML|SSO|OAuth App|HTTP 401|HTTP 403|Sign in to this GitLab/i.test(message);
    const requestComment=async(type,extra)=>{
      if(singleReviewIssue&&type==='chat-message-write'&&(extra.thread?.kind!=='issue'||extra.thread.number!==singleReviewIssue)){
        throw Error(`Send from review issue #${singleReviewIssue}. Your draft is kept in this conversation.`);
      }
      if(browserSessionEligible&&commentMutations.has(type)){
        const id=extra.clientMutationId||extra.comment?.id;
        const transport=extra.reviewTransport||commentTransports.get(id)||activeReviewTransport;
        if(id&&!commentTransports.has(id)){
          if(commentTransports.size>=128)commentTransports.delete(commentTransports.keys().next().value);
          commentTransports.set(id,transport);
        }
        try{return await request(type,{...extra,reviewTransport:transport},{quiet:true});}
        catch(error){
          if(id&&/Nothing (?:was )?(?:sent|posted)/i.test(error.message))commentTransports.delete(id);
          throw error;
        }
      }
      try{return await request(type,extra,{quiet:true});}
      catch(error){
        if(!browserSessionEligible||transportManuallySet||activeReviewTransport!=='api'||!sessionCommentReads.has(type)||!restrictedCommentAccess(error.message))throw error;
        const result=await request(type,{...extra,reviewTransport:'website-session'},{quiet:true}).catch(()=>{throw error;});
        if(!transportManuallySet&&activeReviewTransport==='api')setReviewTransport('website-session',true);
        return result;
      }
    };
    let config = null, model = options.initialModel||KiCadDesignModel.buildProject(files), objects = KiCadDesignModel.applyVariant(model, "default");
    const inlineMetadata={enabled:false};
    let pointerWorld=null,bomManager=null,bomSelectedId=null;
    const bomReferenceButtons=new Map();
    const netHighlightColorKey='kicad:net-highlight-color:v1';let netHighlightColor='layer';
    try{const saved=root.localStorage?.getItem(netHighlightColorKey);if(saved==='layer'||saved==='accent')netHighlightColor=saved;}catch{}
    const highlightMode='dim';
    let simulationReport=null,simulationSource=null,simulationTicket=0,simulationNet=null,simulationHoverView=null,simulationOwnerIndex=null;
    const simulationView=root.KiCadSimulationResults?.mount({
      container:document.body,openLabel:'Simulation view',
      onOpen:()=>{
        if(!simulationSource)return;
        if(simulationSource.workspace)root.parent.postMessage({type:'kicad-review:return-simulation'},location.origin);
        else root.KiCadEngineeringLauncher.open('analysis-viewer.html',{repository,ref:simulationSource.ref,file:simulationSource.path,drawingFile:currentFile(),...providerContext});
      }
    });
    function showSimulation(net){
      simulationNet=net;if(!net||!simulationReport){simulationView?.hide();scene?.setAnchor?.(null);return;}
      const qualifiedNetName=root.KiCadPairedReview?.qualifiedNetName(net,objects),canvas=getCanvas(),point=pointerWorld||net.members?.find(m=>m.position)?.position;
      const local=point&&canvas?.viewport?.camera?.world_to_screen(point),rect=canvas?.canvas?.getBoundingClientRect();
      const anchor3D=scene?.projectAnchor?.({net:net.name});scene?.setAnchor?.({net:net.name});simulationView?.show({report:simulationReport,selection:{netName:net.name,sourcePath:net.path,...(qualifiedNetName?{qualifiedNetName}:{})},anchor:scene?(anchor3D||{x:Math.min(100,root.innerWidth/4),y:100}):local&&rect?{x:rect.left+local.x,y:rect.top+local.y}:{x:Math.min(100,root.innerWidth/4),y:100}});
    }
    function showDeviceSimulation(object){
      if(!simulationReport||!object||object.path!==currentFile()||object.kind!=='symbol'||!object.reference)return;
      const reference=object.reference,sourcePath=object.path;
      const qualifiedReference=root.KiCadPairedReview?.qualifiedNetName({kind:'schematic',path:sourcePath,name:reference},objects);
      const entries=root.KiCadSimulationResults.matchDevice?.(simulationReport,{reference,sourcePath,qualifiedReference});
      if(!entries?.length)return;
      const canvas=getCanvas(),point=object.position&&canvas?.viewport?.camera?.world_to_screen(object.position);
      const rect=canvas?.canvas?.getBoundingClientRect();
      simulationView?.show({entries,selection:{reference},anchor:point&&rect?{x:rect.left+point.x,y:rect.top+point.y}:{x:100,y:100}});
      simulationHoverView?.hide();
    }
    async function bindSimulation(path,snapshot=ref,probe={},workspace=false){
      const ticket=++simulationTicket,result=await request('project-file',{repository,ref:snapshot,file:path,analysisBytes:KiCadBrowserData.simulationBinaryPath(path)});if(ticket!==simulationTicket)return;
      const report=root.KiCadAnalysisData.parse(path,root.KiCadAnalysisData.projectContent(result));
      if(probe.probePlot!==undefined){
        const plot=report.plots[Number(probe.probePlot)];
        if(!plot)throw Error('The selected saved analysis was not found.');
        report.plots=[plot];
      }
      if(probe.probeX!==undefined||probe.probeSweep!==undefined)report.probeCursor={x:probe.probeX===undefined?null:Number(probe.probeX),sweep:probe.probeSweep===undefined?null:Number(probe.probeSweep)};
      const probes=root.KiCadSimulationResults.hasProbes?.(report)??Boolean(root.KiCadSimulationResults.catalogue(report).length);
      if(!probes)throw Error('This file has no linkable signal samples. Open the workbook and choose a saved waveform first.');
      simulationReport=report;simulationSource={path,ref:snapshot,workspace};simulationOwnerIndex=null;
      if(simulationProbeButton){
        simulationProbeButton.hidden=false;
        simulationProbeButton.title='Stop hover probing '+path;
      }
      showSimulation(selectedNet);if(!pcb)draw();return probes;
    }
    function unlinkSimulation(){
      simulationTicket++;simulationReport=simulationSource=simulationOwnerIndex=null;
      simulationHoverView?.dispose();simulationHoverView=null;showSimulation(null);
      if(simulationProbeButton)simulationProbeButton.hidden=true;
      if(!pcb)draw();
    }
    function enableSimulationProbes(path,probe,{snapshot=ref,focusNet,workspace=false}={}){
      if(!KiCadBrowserData.validSimulationProbePath(path))return false;
      void bindSimulation(path,snapshot,probe,workspace).then(signals=>{
        if(!signals)return;
        notice('Hover for a sample. Select a signal net or pin to open its waveform.');
        if(focusNet)focusSignalNet(focusNet);
        else if(!selectedNet)showDeviceSimulation(selected);
      }).catch(error=>notice(error.message));
      return true;
    }
    function focusSignalNet(name){
      if(typeof name!=='string'||!name||name.length>500||/[\x00-\x1f\x7f]/.test(name))return false;
      const matches=netModel.nets.filter(net=>root.KiCadPairedReview?.qualifiedNetName(net,objects)===name);
      if(matches.length!==1){notice(matches.length?'This signal matches multiple sheet instances. Select its exact net in the drawing.':'No exact qualified net matches '+name+' in the loaded drawing.');return false;}
      const net=matches[0];if(net.path!==currentFile())openSheet(net.path);const active=netModel.nets.find(n=>n.id===net.id);if(!active)return false;selectNet(active,true,false,false,false);return true;
    }
    const analysisNetFocus=event=>focusSignalNet(event.detail?.netName);root.addEventListener?.('kicad-review:analysis-net-focus',analysisNetFocus);
    function selectSavedSignal(entry){
      const matches=netModel.nets.filter(net=>entry.sourcePath?entry.sourcePath===net.path&&entry.net===net.name:root.KiCadPairedReview?.qualifiedNetName(net,objects)===entry.net);
      if(matches.length!==1){notice(matches.length?'The saved signal matches multiple sheet instances. Select its exact net in the drawing.':'No exact net identity matches this saved signal in the loaded project.');return;}
      const net=matches[0];if(net.path!==currentFile())openSheet(net.path);const active=netModel.nets.find(n=>n.id===net.id);if(active)selectNet(active,true,false,false,false);
    }

    const measurementHistory=KiCadReviewTools.measurementHistory(5),historyPanel=make('details'),historyTitle=make('summary','Recent measurements'),historyList=make('div');
    historyPanel.id='measurementHistory';historyPanel.className='measurement-history';historyPanel.append(historyTitle,historyList);$('rulerControls').append(historyPanel);let historyUnits='';
    function renderMeasurementHistory(){
      historyUnits=options.getRulerUnits?.()||'mm';const factor=historyUnits==='mil'?1000/25.4:1,rows=measurementHistory.list();historyTitle.textContent=`Recent measurements · ${rows.length}`;historyList.replaceChildren();
      for(const row of rows){const value=row.kind==='angle'?KiCadReviewTools.angle(...row.points):KiCadReviewTools.ruler(...row.points,historyUnits),a=row.points[0],b=row.points[1];
        const text=row.kind==='angle'?value.text:row.kind==='board'?`${(Math.abs(b.x-a.x)*factor).toFixed(3)} × ${(Math.abs(b.y-a.y)*factor).toFixed(3)} ${historyUnits}`:`${(value.distance*factor).toFixed(3)} ${historyUnits}`;
        const action=button(`${text} · ${row.kind==='board'?'Board bounds':row.kind==='angle'?'Angle':'Distance'} · ${row.file.split('/').at(-1)}`,async()=>{try{
          if(scene)$('mode3d')?.click();if(row.file!==currentFile())await openSheet(row.file);
          if(!measureMode)$('measureButton').click();$('rulerKind').value=row.kind==='angle'?'angle':'distance';measurePoints=row.points.map(p=>({...p}));measurePreview=rulerSnap=null;
          boardMeasure=row.kind==='board'?{x:a.x,y:a.y,width:Math.abs(b.x-a.x),height:Math.abs(b.y-a.y)}:null;
          focus({x:row.points.reduce((n,p)=>n+p.x,0)/row.points.length,y:row.points.reduce((n,p)=>n+p.y,0)/row.points.length});draw();
        }catch(error){$('measurementStatus').textContent=error.message;}});action.title=row.file;historyList.append(action);
      }
      if(!rows.length)historyList.append(make('p','Finish a distance or angle to keep it here for this session.'));
      else historyList.append(button('Clear history',()=>{measurementHistory.clear();renderMeasurementHistory();}));
    }
    function rememberMeasurement(kind){measurementHistory.add({kind,points:measurePoints,file:currentFile()});renderMeasurementHistory();}
    historyPanel.addEventListener('toggle',renderMeasurementHistory);renderMeasurementHistory();
    const collapsedSheets = new Set(),expandedSheetOccurrences=new Set(),sheetVisits=sheetHistory();let sheetOccurrenceCache=null;
    let variant = "default", selected = null, selectedPin=null, lastFile = null, notes = [], remoteNotes = [], remoteLoad = 0, loadId = 0, editor = null, editorBaseline = null;
    let receiptUser = "local-profile", unreadCursor = -1, policyStatus = null;
    const reviewThreadStates=KiCadReviewComments.createThreadStateCache();let reviewStatesDisposed=false;
    const providerStateScope=()=>({provider:collaboration?.provider||provider,host:collaboration?.host||host,repository:collaboration?.repository||options.pullRepository||repository});
    const analyticsCache=new Map(),routingAnalyticsCache=new Map(); let dnpHighlight=false;
    let testpointHighlight=false,testpointSource=null,testpointClassifier=null,testpointPaths=new Map(),testpointIds=new Set();
    function testpointsForPath(path){
      const classify=root.KiCadTestpointTools?.classify;
      if(testpointSource!==objects||testpointClassifier!==classify){
        testpointSource=objects;testpointClassifier=classify;testpointPaths=new Map();testpointIds=new Set();
        if(classify)for(const object of objects)if(['symbol','footprint'].includes(object.kind)&&classify(object)){
          if(!testpointPaths.has(object.path))testpointPaths.set(object.path,[]);
          testpointPaths.get(object.path).push(object);testpointIds.add(object.id);
        }
      }
      return testpointPaths.get(path)||[];
    }
    let programmaticPick=false;
    let comparisonMoves=[],comparisonObjects=[],comparisonModifiedObjects=[],comparisonChangeKind='removed',comparisonDiffOverlay=false;
    let comparisonVariantLabels=new Map();
    let navigation=null,highlightObjects=[],pinnedNets=new Map(),pinnedClasses=new Map(),connectionCursor=-1,activeConnection=null,classConfig=null;
    let sheetMatchCache=null,hierarchySignature='',netModel={nets:[],warnings:[]}, selectedNet=null, netFilterObject=null, navigatorTab="parts", netSource=null,followedNet=null,overviewCache=null,localNetCache=null;
    let netQuickView=null;
    const netInstances=new WeakMap(),netOrigins=new WeakMap();
    const netBuilder=root.KiCadNetModel?.createBuilder?.();
    let showRatsnest=false;
    let fastPISession=null,traceImpedanceView=null,traceImpedanceSource=null,traceImpedancePane=null,traceSelectionKey=null,tracePickedCopper=null;
    let resistanceView=null,resistanceScene=null;
    let measureMode = false, measurePoints = [], measurePreview=null, rulerSnap=null, boardMeasure=null, scene = null, attach = null, nativePick = null, rightDown = null,commentMode=null,areaStart=null,areaEnd=null,ignoreClick=false;
    const variantKey = JSON.stringify(["kicad-review-variants", ...(provider==='gitlab'?['gitlab',host]:[]),repository, rootFile]);
    function notice(message) { $("reviewNotice").textContent = message; $("reviewNotice").hidden = !message; options.updateDiagnostics?.(); }
    function commentStatus(message, error = false) { $("commentStatus").textContent = message; $("commentStatus").classList.toggle("error", error); $("githubStatus").textContent=message; $("githubStatus").classList.toggle("error",error); }
    const websiteHandoffAvailable=remoteAvailable&&!root.KiCadVSCodeContext&&!root.KiCadAndroidRuntime&&!root.KiCadLocalRuntime;
    const fileStore=localCommentsEnabled&&!remoteAvailable&&root.KiCadLocalRuntime&&root.showDirectoryPicker&&root.navigator?.locks
      ?root.KiCadReviewFileStore?.forProject({repository,ref}):null;
    let sharedNotes=[], fileConnection, editorSharedUpdatedAt=null;
    async function chooseCommentFolder(create){
      const folder=await root.showDirectoryPicker({mode:'readwrite',id:'kicad-review-folder'});
      const handle=await folder.getFileHandle('.kicad-review.json',{create});
      await fileStore.connect(handle);
      fileConnection=true;
    }
    async function readSharedNotes(target){
      fileConnection=(await fileStore.status()).connected;
      if(!fileConnection)return [];
      return (await fileStore.read()).filter(({anchor})=>anchor.repository===target.repository&&anchor.ref===target.ref&&anchor.file===target.file
        &&(anchor.provider||'github')===(target.provider||'github')&&anchor.host===target.host);
    }
    const localCollaborationMessage=!commentingEnabled?'Commenting is currently available on GitHub and GitLab projects.':fileStore?'Send shares comments through .kicad-review.json in your chosen folder.':root.KiCadAndroidRuntime?'This project uses local review notes. To collaborate on GitHub or GitLab, connect your account in Library and accounts, then open the repository through that provider.':root.KiCadLocalRuntime?'Notes stay in this browser. Export a portable review to retain or transfer them.':`This VS Code viewer saves review notes in your workspace. Open a trusted Git checkout with a supported remote to connect ${providerName}.`;
    async function refreshCommentPolicy() {if(!remoteAvailable){policyStatus={allowed:false};$('commentPolicyStatus').textContent=localCollaborationMessage;return;}
      $("commentPolicyStatus").textContent="Checking repository comment policy…";
      $("refreshCommentPolicy").disabled=true;
      try {
        const status=await requestComment("comment-policy-status",{repository:options.pullRepository||repository});policyStatus=status;
        if(typeof status?.login==="string"&&(provider==='gitlab'?/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,254}$/:/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/).test(status.login))receiptUser=status.login;
        $("commentPolicyStatus").textContent=`Repository policy: ${status.mode||"unknown"} · ${status.allowed?"you may publish":"publishing restricted"}${status.reason?` · ${status.reason}`:""}.`;
      }catch(error){policyStatus=null;$("commentPolicyStatus").textContent=`Repository policy could not be checked: ${error.message}`;}
      finally{$("refreshCommentPolicy").disabled=false;renderComments();draw();}
    }
    // Move the shared template's existing controls, retaining their IDs and handlers.
    // This also applies to project, paired and VS Code viewers without copied markup.
    const workspaceElement=$("reviewWorkspace"), sidebarState={properties:false,comments:false,navigator:false};
    const sidebarWidths={properties:300,comments:340,navigator:260};let activeSidebar="properties",commentTab="view",commentCategory="all",rightDockApi=null,selectedBus=null;
    const sectionState=new Map(),resizeCleanups=[],pinnedSidebars=new Set(),dockButtons=new Map(),hideTimers=new Map(),hoveredSidebars=new Set(),hoverPreview=new Set(),draggingSidebars=new Set();let dockDisposed=false;
    function collapsible(title,nodes,open=true,key=title){
      const details=make("details");details.className="sidebar-section";details.setAttribute("data-section-key",key);details.open=sectionState.has(key)?sectionState.get(key):open;
      details.append(make("summary",title),...nodes.filter(Boolean));details.addEventListener("toggle",()=>{if(!key.startsWith("property:")||!propertySearch.value.trim())sectionState.set(key,details.open);});return details;
    }
    const commentsSidebar=make("aside");commentsSidebar.id="commentsSidebar";commentsSidebar.className="review-sidebar";commentsSidebar.hidden=true;commentsSidebar.setAttribute("aria-label","Drawing comments");
    const propertiesSidebar=$("designInspector");propertiesSidebar.className="review-sidebar";propertiesSidebar.setAttribute("aria-label","Selection properties");
    const heading=(title,close)=>{const header=make("div");header.className="sidebar-heading";header.append(make("h2",title),close);return header;};
    const closeComments=button("Close",()=>hideSidebar("comments"));closeComments.id="closeComments";closeComments.className="icon-only quiet-button";closeComments.setAttribute("aria-label","Collapse comments sidebar");
    $("closeInspector").setAttribute("aria-label","Collapse properties sidebar");
    $("propertiesPane").hidden=false;
    const legacyControls=make("div");legacyControls.hidden=true;legacyControls.append($("showProperties"),$("showComments"),$("showGitHub"));
    const categoryTabs=make('nav');categoryTabs.id='commentCategoryTabs';categoryTabs.className='comment-category-tabs';categoryTabs.setAttribute('role','tablist');categoryTabs.setAttribute('aria-label','Issue and discussion comment categories');
    const categoryContent=make('section');categoryContent.id='commentCategoryContent';categoryContent.setAttribute('role','tabpanel');categoryContent.setAttribute('aria-labelledby','commentCategoryAll');
    const categoryButtons=new Map();
    for(const [type,label]of [['issue','Issues'],['discussion','Discussions'],['all','All']]){const node=button(label,()=>navigateComments({page:'catalog',category:type}));node.id='commentCategory'+type[0].toUpperCase()+type.slice(1);node.setAttribute('role','tab');node.setAttribute('aria-controls',categoryContent.id);node.setAttribute('aria-selected',String(type==='all'));node.tabIndex=type==='all'?0:-1;categoryButtons.set(type,node);categoryTabs.append(node);}
    function setCommentCategory(type,syncDefault=true){if(!categoryButtons.has(type))return;commentCategory=type;unreadCursor=-1;
      for(const [name,node]of categoryButtons){node.setAttribute('aria-selected',String(name===type));node.tabIndex=name===type?0:-1;}categoryContent.setAttribute('aria-labelledby',categoryButtons.get(type).id);
      // Browsing another category must never silently change an existing draft.
      if(syncDefault&&type!=='all'&&!editor){$('githubCommentType').value=type;chooseCommentType();}
      renderComments();draw();
    }
    categoryTabs.addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();event.stopPropagation();const types=[...categoryButtons.keys()],at=types.indexOf(commentCategory),type=event.key==='Home'?types[0]:event.key==='End'?types.at(-1):types[(at+(event.key==='ArrowLeft'?-1:1)+types.length)%types.length];navigateComments({page:'catalog',category:type});categoryButtons.get(type).focus();});
    const commentTabs=make("div");commentTabs.className="comment-subtabs";commentTabs.setAttribute("role","tablist");commentTabs.setAttribute("aria-label","Comments");
    const addTab=button("Add comment",()=>{showCommentTab("add");if(!editor)editComment(null,null,{forceNewThread:true});}),viewTab=button("View comments",()=>showCommentTab("view"));
    const addPane=make("section"),viewPane=make("section");addPane.id="addCommentPane";viewPane.id="viewCommentsPane";
    for(const [tab,id,pane]of [[addTab,"addCommentTab",addPane],[viewTab,"viewCommentsTab",viewPane]]){tab.id=id;tab.setAttribute("role","tab");tab.setAttribute("aria-controls",pane.id);pane.setAttribute("role","tabpanel");pane.setAttribute("aria-labelledby",id);commentTabs.append(tab);}
    const commentTools=make("div");commentTools.className="comment-tools";commentTools.append($("newComment"),$("pointComment"),$("areaComment"));
    $('areaComment').textContent='Draw comment area';$('areaComment').setAttribute('aria-label','Draw comment area');
    const addHelp=make("p","Choose the selected object, a point or an area to add a comment. Your draft stays here when you switch tabs or collapse this sidebar.");addHelp.className="hint";
    addPane.append(addHelp,commentTools,$("commentEditor"));
    const control=id=>$(id).closest?.("label")||$(id);
    const filterFields=make('div');filterFields.className='comment-filter-fields';filterFields.append(...['stateFilter','severityFilter','readFilter','commentSort'].map(control));
    const resetFilters=button('Reset filters',()=>{for(const id of ['stateFilter','severityFilter','readFilter'])$(id).value='all';$('commentSort').value='severity';inlineConversationSearch.value=conversationSearch.value=$('commentSearch').value='';$('commentCreatedFrom').value=$('commentCreatedTo').value='';catalogState.value='all';trackedPersonFilter='';chatPanel?.setHighlightedAuthor?.('');unreadCursor=-1;renderPeopleTracker?.();renderConversations();renderComments();draw();});resetFilters.id='resetCommentFilters';
    const filterActions=make('div');filterActions.className='comment-settings-actions';filterActions.append($('nextUnread'),resetFilters);
    const filterSearch=make('label','Search annotations');filterSearch.className='comment-settings-search';
    filterSearch.append($('commentSearch'));
    const dates=make('div');dates.className='comment-date-fields';
    for(const [id,label]of [['commentCreatedFrom','From'],['commentCreatedTo','Through']]){
      const field=make('label',label),input=make('input');input.id=id;input.type='date';field.append(input);dates.append(field);
      input.onchange=()=>{unreadCursor=-1;renderComments();draw();};
    }
    const dateGroup=collapsible('Created date (UTC)',[dates],false,'comment-dates');
    dateGroup.id='commentDateRange';
    const filterGroup=collapsible('Drawing annotation filters',[filterSearch,filterFields,dateGroup,filterActions],false,'comment-filters');
    filterGroup.id='commentFilters';
    const commentSettings=make('section');commentSettings.id='commentSettings';commentSettings.hidden=true;
    commentSettings.setAttribute('aria-labelledby','commentSettingsHeading');
    const commentSettingsHeader=make('header');commentSettingsHeader.className='comment-settings-header';
    const backToComments=button('Back to comments',()=>{
      commentSettings.hidden=true;commentGear.setAttribute('aria-expanded','false');
      if(loadedThread)chatPanel?.focus?.();else newConversation.focus();
    });
    backToComments.id='backToComments';backToComments.className='icon-only';
    backToComments.title='Back to comments';backToComments.setAttribute('aria-label','Back to comments');backToComments.setAttribute('data-icon','back');
    const settingsTitle=make('h2','Comment settings');settingsTitle.id='commentSettingsHeading';
    commentSettingsHeader.append(backToComments,settingsTitle);
    commentSettings.append(commentSettingsHeader,filterGroup);
    commentSettings.onkeydown=event=>{
      if(event.key!=='Escape'||event.defaultPrevented)return;
      event.stopPropagation();backToComments.click();
    };
    const checkPublishing=$('refreshCommentPolicy');
    checkPublishing.textContent='Check publishing';checkPublishing.title='Check the signed-in account and repository policy without posting';
    checkPublishing.setAttribute('data-icon','refresh');
    const publishing=collapsible('Publishing access',[checkPublishing,$('commentPolicyStatus')],false,'comment-settings-card');
    publishing.id='commentPublishingAccess';publishing.hidden=!remoteAvailable;
    commentSettings.append(publishing);
    let saveReviewIssueStatus,reviewIssueField;
    if(remoteAvailable){
      const issueField=make('input');issueField.id='singleReviewIssue';issueField.type='text';
      issueField.inputMode='numeric';issueField.value=singleReviewIssue?String(singleReviewIssue):'';
      issueField.placeholder='Issue number';
      const issueLabel=make('label','Existing issue');issueLabel.append(issueField);
      const issueStatus=make('p');issueStatus.className='hint';issueStatus.setAttribute('role','status');
      const applyIssue=button('Save',async()=>{
        const value=issueField.value.trim(),number=issueNumber(value);
        if(value&&!number){issueStatus.textContent='Enter a positive issue number.';return;}
        await changeReviewIssue(number,{remember:true});
      });
      const issueActions=make('div');issueActions.className='comment-settings-actions';issueActions.append(issueLabel,applyIssue);
      saveReviewIssueStatus=issueStatus;
      reviewIssueField=issueField;
      const issueSettings=collapsible('Default review issue',[issueActions,issueStatus],Boolean(singleReviewIssue),'single-review-issue');
      commentSettings.append(issueSettings);
    }
    const commentGear=button('Settings',()=>{commentSettings.hidden=!commentSettings.hidden;commentGear.setAttribute('aria-expanded',String(!commentSettings.hidden));if(!commentSettings.hidden)backToComments.focus?.();});commentGear.id='commentSettingsButton';commentGear.className='icon-only';commentGear.setAttribute('data-icon','gear');commentGear.setAttribute('aria-label','Comment settings and date filters');commentGear.setAttribute('aria-expanded','false');commentGear.setAttribute('aria-controls','commentSettings');categoryTabs.append(commentGear);

    const storageActions=make('div');storageActions.className='comment-settings-actions';
    storageActions.append($('exportComments'),$('importComments'),$('commentFile'));
    const storageGroup=collapsible('Comment files',[storageActions],false,'comment-storage');
    storageGroup.id='commentStorage';
    if(fileStore)storageActions.append(button('Connect comment folder',async()=>{
      try{await chooseCommentFolder(false);await refreshComments();}catch(error){if(error.name!=='AbortError')commentStatus(error.name==='NotFoundError'?'No .kicad-review.json in that folder. Send a comment to create one.':error.message,true);}
    }));
    const collaborationGroup=collapsible(`${providerName} collaboration`,[$("githubPane")],false,"collaboration");collaborationGroup.id="commentCollaboration";$("githubPane").hidden=false;
    const commentHelp=$("commentsPane").querySelector?.("p.hint");if(commentHelp)commentHelp.id="reviewStorageHint";
    viewPane.append(...[commentHelp,$("commentList"),storageGroup,collaborationGroup].filter(Boolean));
    categoryContent.append(commentTabs,addPane,viewPane,$("commentStatus"));$("commentsPane").replaceChildren(categoryTabs,commentSettings,categoryContent);
    const commentHeading=heading('Comments',closeComments),commentNavigationBar=make('nav');commentNavigationBar.className='comment-navigation';commentNavigationBar.setAttribute('aria-label','Comment navigation');
    const commentBack=button('‹',()=>navigateComments(commentNavigation.back(),false)),commentForward=button('›',()=>navigateComments(commentNavigation.forward(),false)),commentHome=button('Home',()=>navigateComments({page:'catalog',category:remoteAvailable?'issue':'all'}));
    commentBack.id='commentBack';commentForward.id='commentForward';commentHome.id='commentHome';commentBack.className=commentForward.className=commentHome.className='icon-only';for(const [node,label]of [[commentBack,'Back in comments'],[commentForward,'Forward in comments'],[commentHome,'All comments']]){node.title=label;node.setAttribute('aria-label',label);}commentNavigationBar.append(commentBack,commentForward,commentHome);
    let manualCommentSync=false;
    const commentSyncButton=button('',async()=>{
      if(manualCommentSync)return;
      if(!fileStore&&remoteAvailable&&!loadedThread&&annotationSync){
        forceCatalogSync=true;return annotationSync.refresh({manual:true});
      }
      if(!fileStore&&!remoteAvailable)return;
      if(root.navigator?.onLine===false&&!fileStore){updateCommentSync('offline');return;}
      manualCommentSync=true;updateCommentSync('syncing');
      try{
        const ok=await (fileStore?refreshComments():loadedThread
          ?readThread(loadedThread.kind,loadedThread.number,{refresh:true,history:false})
          :loadConversations(false));
        updateCommentSync(ok?'synced':'error');
      }catch(error){updateCommentSync('error',error);}
      finally{manualCommentSync=false;}
    });
    const commentSyncIcon=make('span','↻'),commentSyncLabel=make('span','Sync');
    commentSyncIcon.className='comment-sync-icon';commentSyncIcon.setAttribute('aria-hidden','true');
    commentSyncLabel.className='comment-sync-label';commentSyncButton.append(commentSyncIcon,commentSyncLabel);
    commentSyncButton.id='commentSyncButton';commentSyncButton.className='comment-nav-pill';commentSyncButton.hidden=!remoteAvailable&&!fileStore;
    const commentSyncHelp=fileStore?'Reload shared comments':'Sync issues, discussions and drawing pins now';
    function updateCommentSync(status,error){
      const label={syncing:'Syncing…',synced:'Synced',paused:'Paused',offline:'Offline',error:'Retry'}[status]||'Sync';
      commentSyncButton.setAttribute('data-sync-state',status);
      commentSyncButton.setAttribute('aria-busy',String(status==='syncing'));
      commentSyncLabel.textContent=label;
      commentSyncButton.title=error?.message||label+' · '+commentSyncHelp;
      commentSyncButton.setAttribute('aria-label',label+' · '+commentSyncHelp);
    }
    updateCommentSync('idle');
    const peopleToggleButton=button('People',()=>{peopleTrackerPanel.hidden=!peopleTrackerPanel.hidden;peopleToggleButton.setAttribute('aria-pressed',String(!peopleTrackerPanel.hidden));if(!peopleTrackerPanel.hidden){renderPeopleTracker();peopleAddInput.focus?.();}});
    peopleToggleButton.id='togglePeopleTracker';peopleToggleButton.className='comment-nav-pill';peopleToggleButton.setAttribute('aria-pressed','false');peopleToggleButton.title='Track people, filter by @author or @mention, and highlight messages';
    const projectsToggleButton=button('Projects',()=>toggleWorkBoard?.());
    projectsToggleButton.id='toggleProjectsBoard';projectsToggleButton.className='comment-nav-pill';projectsToggleButton.hidden=!remoteAvailable||!root.KiCadWorkBoardPanel;projectsToggleButton.setAttribute('aria-pressed','false');projectsToggleButton.title=provider==='gitlab'?'Open GitLab issue boards':'Open GitHub Projects boards (repository & organization)';
    const transportModeButton=button('Browser session',()=>toggleTransportMode?.());
    transportModeButton.id='commentTransportMode';transportModeButton.className='comment-nav-pill comment-transport-pill';transportModeButton.hidden=!browserSessionEligible;
    commentNavigationBar.append(commentSyncButton,peopleToggleButton,projectsToggleButton,transportModeButton);
    const drawCommentAreaButton=button('Draw comment area',()=>setCommentMode('area'));drawCommentAreaButton.id='drawCommentArea';drawCommentAreaButton.className='icon-only';drawCommentAreaButton.setAttribute('data-icon','area');drawCommentAreaButton.setAttribute('aria-label','Draw comment area');drawCommentAreaButton.title='Draw comment area on the drawing';drawCommentAreaButton.setAttribute('aria-pressed','false');commentNavigationBar.append(drawCommentAreaButton);
    const peopleTrackerPanel=make('section');peopleTrackerPanel.id='commentPeopleTracker';peopleTrackerPanel.className='comment-people-tracker';peopleTrackerPanel.hidden=true;peopleTrackerPanel.setAttribute('aria-label','People tracker');
    const peopleAddRow=make('div');peopleAddRow.className='comment-people-add';const peopleAddInput=make('input');peopleAddInput.id='trackPersonInput';peopleAddInput.placeholder='Track @username…';peopleAddInput.maxLength=64;peopleAddInput.setAttribute('aria-label','Username to track');
    const peopleAddButton=button('+ Track',()=>addTrackedPerson?.(peopleAddInput.value));peopleAddButton.id='trackPersonAdd';
    const peopleLookupButton=button('Org / repo',()=>{if(!remoteAvailable)return;mentionQuery.value=peopleAddInput.value.trim().replace(/^@/,'');mentionSource.value=provider==='gitlab'?'repository':(mentionSource.value==='organization'?'repository':'organization');void lookupMentions().then(()=>renderPeopleTracker?.());});peopleLookupButton.className='quiet-button';peopleLookupButton.hidden=!remoteAvailable;peopleLookupButton.title='Fetch repository contributors and organization members';
    peopleAddRow.append(peopleAddInput,peopleAddButton,peopleLookupButton);
    const peopleChips=make('div');peopleChips.className='comment-people-chips';const peopleSummary=make('small');peopleSummary.className='hint comment-people-summary';
    peopleTrackerPanel.append(peopleAddRow,peopleChips,peopleSummary);
    $('commentsPane').insertBefore(peopleTrackerPanel,categoryContent);
    let trackedPersonFilter='',renderPeopleTracker=null,addTrackedPerson=null,toggleWorkBoard=null,toggleTransportMode=null;
    let commentsFloating=false,commentFloatPosition={x:80,y:100};const commentFloat=button('Float',()=>setCommentsFloating(!commentsFloating));commentFloat.id='floatComments';commentFloat.setAttribute('aria-label','Float comments panel');commentHeading.insertBefore(commentFloat,closeComments);
    commentsSidebar.append(commentHeading,commentNavigationBar,$("commentsPane"),legacyControls);workspaceElement.append(commentsSidebar);
    propertiesSidebar.replaceChildren(heading("Properties",$("closeInspector")),$("propertiesPane"));
    const ruleWindow=make('section'),ruleHeader=make('header'),ruleTitle=make('h2');
    ruleWindow.id='ruleWindow';ruleWindow.className='rule-window';ruleWindow.hidden=true;ruleWindow.setAttribute('role','dialog');ruleWindow.setAttribute('aria-modal','false');ruleWindow.setAttribute('aria-labelledby','ruleWindowTitle');
    ruleHeader.id='ruleWindowHeader';ruleHeader.className='rule-window-header';ruleHeader.tabIndex=0;ruleHeader.title='Drag to move, or use arrow keys while this header is focused';ruleHeader.setAttribute('aria-label','Move check results window with arrow keys');
    ruleTitle.id='ruleWindowTitle';ruleTitle.textContent=pcb?'Design Rules Checker · DRC':'Electrical Rules Checker · ERC';
    const ruleToggle=button('Minimize',()=>{const minimized=!$('rulesPane').hidden;$('rulesPane').hidden=minimized;ruleToggle.textContent=minimized?'Restore':'Minimize';ruleWindow.classList.toggle('minimized',minimized);});ruleToggle.id='minimizeRuleWindow';
    const ruleClose=button('Close',()=>{ruleWindow.hidden=true;ruleButton.setAttribute('aria-expanded','false');ruleButton.focus();});ruleClose.id='closeRuleWindow';ruleClose.setAttribute('aria-label','Close check results window');
    ruleHeader.append(ruleTitle,ruleToggle,ruleClose);ruleWindow.append(ruleHeader,$('rulesPane'));workspaceElement.append(ruleWindow);
    const reportSources=collapsible('Load saved KiCad report',[$('importRuleReport'),$('ruleReportFile'),$('ruleDrawing').closest?.('label')||$('ruleDrawing'),$('repoReportPath').closest?.('label')||$('repoReportPath'),$('loadRepoReport'),$('reportSheetMappings')],true,'rule-sources');reportSources.id='ruleReportSources';
    const reportHint=make('p','Saved KiCad results · the browser does not run live ERC/DRC.');reportHint.className='hint';
    const ruleFilters=make('div');ruleFilters.className='rule-window-filters';ruleFilters.append($('ruleSeverity').closest?.('label')||$('ruleSeverity'),$('ruleSearch'),$('showExcludedRules').closest?.('label')||$('showExcludedRules'),$('showRuleMarkers').closest?.('label')||$('showRuleMarkers'));
    const ruleActions=make('div');ruleActions.className='inspector-actions';ruleActions.append(...['previousRule','nextRule','previousRuleItem','nextRuleItem','clearRuleReports'].map($));
    $('rulesPane').replaceChildren(reportHint,reportSources,$('ruleProvenance'),ruleFilters,ruleActions,$('ruleCount'),$('ruleStatus'),$('ruleResults'));

    const ruleKind=pcb?'DRC':'ERC';
    let ruleReportSummary={reportCount:0,visibleCount:0,totalCount:0};
    const ruleButton=button(ruleKind,()=>{$('androidToolsSheet')?.close?.();if(ruleWindow.hidden)showRuleWindow();else ruleClose.click();});ruleButton.id='viewRuleChecks';ruleButton.setAttribute('data-icon',ruleKind.toLowerCase());ruleButton.setAttribute('aria-label',`View ${ruleKind} findings`);ruleButton.title=`Show or hide saved ${ruleKind} findings`;ruleButton.setAttribute('aria-expanded','false');ruleButton.setAttribute('aria-controls','ruleWindow');$('settingsButton').parentElement.insertBefore(ruleButton,$('settingsButton'));
    function toggleRuleVisibility(){const check=$('showRuleMarkers');check.checked=!check.checked;check.onchange?.();syncRuleMarkers();}
    const ruleMarkerButton=button('',toggleRuleVisibility);ruleMarkerButton.id='toggleRuleMarkers';ruleMarkerButton.className='icon-caption';ruleMarkerButton.setAttribute('aria-controls','commentPins reviewOverlay');
    const ruleCanvasToggle=button('',toggleRuleVisibility);ruleCanvasToggle.id='ruleCanvasToggle';ruleCanvasToggle.className='rule-canvas-toggle';ruleCanvasToggle.hidden=true;ruleCanvasToggle.setAttribute('aria-controls','commentPins reviewOverlay');
    function syncRuleMarkers(){
      const shown=$('showRuleMarkers').checked,count=ruleReportSummary.visibleCount,hasReports=ruleReportSummary.reportCount>0;
      const label=`${shown?'Hide':'Show'} ${ruleKind} markers`;
      const caption=hasReports?`${ruleKind} (${count})`:`${ruleKind} markers`;
      ruleMarkerButton.setAttribute('data-icon',shown?'eye':'eye-off');ruleMarkerButton.setAttribute('aria-pressed',String(shown));ruleMarkerButton.setAttribute('aria-label',label);ruleMarkerButton.title=label+' from saved reports';
      if(root.KiCadUIIcons)root.KiCadUIIcons.label(ruleMarkerButton,caption);else ruleMarkerButton.textContent=caption;
      ruleCanvasToggle.hidden=!hasReports;
      ruleCanvasToggle.setAttribute('data-icon',shown?'eye':'eye-off');ruleCanvasToggle.setAttribute('aria-pressed',String(shown));ruleCanvasToggle.setAttribute('aria-label',label);ruleCanvasToggle.title=label+' from saved reports';
      const pillText=shown?`${ruleKind} (${count})`:`${ruleKind} hidden (${count})`;
      if(root.KiCadUIIcons)root.KiCadUIIcons.label(ruleCanvasToggle,pillText);else ruleCanvasToggle.textContent=pillText;
      root.KiCadUIIcons?.decorate();
    }
    $('frameControls').append(ruleMarkerButton);$('drawingHost')?.append(ruleCanvasToggle);$('showRuleMarkers').addEventListener('change',syncRuleMarkers);syncRuleMarkers();
    const commentMarkerPreference='kicad:comment-markers-visible:v1';
    let commentMarkersVisible=true;
    try{commentMarkersVisible=root.localStorage?.getItem(commentMarkerPreference)!=='false';}catch{}
    const commentMarkerButton=button('',()=>{
      commentMarkersVisible=!commentMarkersVisible;
      try{root.localStorage?.setItem(commentMarkerPreference,String(commentMarkersVisible));}catch{}
      if(!commentMarkersVisible)closeLocatedComment();
      syncCommentMarkers();renderComments();draw();
    });
    commentMarkerButton.id='toggleCommentMarkers';commentMarkerButton.className='icon-only';
    commentMarkerButton.setAttribute('aria-controls','commentPins reviewOverlay');
    function syncCommentMarkers(){
      const label=(commentMarkersVisible?'Hide':'Show')+' comment markers & areas';
      commentMarkerButton.setAttribute('aria-pressed',String(commentMarkersVisible));
      commentMarkerButton.setAttribute('aria-label',label);commentMarkerButton.title=label;
    }
    if(root.KiCadUIIcons){commentMarkerButton.setAttribute('data-icon','comment');root.KiCadUIIcons.decorate(commentMarkerButton);}
    else commentMarkerButton.textContent='Markers';
    $('frameControls').append(commentMarkerButton);syncCommentMarkers();
    const shareMarkerPreference=event=>{
      if(event.key!==commentMarkerPreference)return;
      commentMarkersVisible=event.newValue!=='false';syncCommentMarkers();draw();
    };
    root.addEventListener?.('storage',shareMarkerPreference);
    resizeCleanups.push(()=>root.removeEventListener?.('storage',shareMarkerPreference));
    let rulePosition={x:20,y:20},ruleDrag=null,rulePlaced=false;
    function placeRuleWindow(){
      const area=workspaceElement.getBoundingClientRect(),maxW=Math.max(1,area.width-16),maxH=Math.max(1,area.height-16);
      if(!rulePlaced){ruleWindow.style.width=Math.min(480,maxW)+'px';ruleWindow.style.height=Math.min(480,maxH)+'px';rulePlaced=true;}
      ruleWindow.style.maxWidth=maxW+'px';ruleWindow.style.maxHeight=maxH+'px';
      const width=Math.min(parseFloat(ruleWindow.style.width)||480,maxW),height=ruleWindow.classList.contains('minimized')?38:Math.min(parseFloat(ruleWindow.style.height)||480,maxH);
      rulePosition.x=Math.max(0,Math.min(area.width-width,rulePosition.x));rulePosition.y=Math.max(0,Math.min(area.height-height,rulePosition.y));
      ruleWindow.style.left=rulePosition.x+'px';ruleWindow.style.top=rulePosition.y+'px';
    }
    function showRuleWindow(){restoreFocusView();if(rightDockApi){$('rulesPane').hidden=false;navigation?.renderRules();rightDockApi.activate('explorer','rules');return;}ruleWindow.hidden=false;$('rulesPane').hidden=false;ruleWindow.classList.remove('minimized');ruleToggle.textContent='Minimize';ruleButton.setAttribute('aria-expanded','true');placeRuleWindow();navigation?.renderRules();ruleHeader.focus();}
    ruleHeader.addEventListener('pointerdown',event=>{if(event.button!==0||event.target?.closest?.('button'))return;event.preventDefault();ruleDrag={id:event.pointerId,x:event.clientX,y:event.clientY,position:{...rulePosition}};ruleHeader.setPointerCapture?.(event.pointerId);});
    ruleHeader.addEventListener('pointermove',event=>{if(!ruleDrag||event.pointerId!==ruleDrag.id)return;rulePosition={x:ruleDrag.position.x+event.clientX-ruleDrag.x,y:ruleDrag.position.y+event.clientY-ruleDrag.y};placeRuleWindow();});
    const stopRuleDrag=()=>{ruleDrag=null;};for(const type of ['pointerup','pointercancel','lostpointercapture'])ruleHeader.addEventListener(type,stopRuleDrag);
    ruleHeader.addEventListener('keydown',event=>{if(event.target!==ruleHeader||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Escape'].includes(event.key))return;event.preventDefault();event.stopPropagation();if(event.key==='Escape'){ruleClose.click();return;}const delta=event.shiftKey?40:10;rulePosition.x+=(event.key==='ArrowRight'?delta:event.key==='ArrowLeft'?-delta:0);rulePosition.y+=(event.key==='ArrowDown'?delta:event.key==='ArrowUp'?-delta:0);placeRuleWindow();});
    const ruleResize=()=>{if(!ruleWindow.hidden)placeRuleWindow();};root.addEventListener?.('resize',ruleResize);const ruleWindowObserver=typeof ResizeObserver==='function'?new ResizeObserver(ruleResize):null;ruleWindowObserver?.observe(workspaceElement);
    const metadata=collapsible("Severity, state and people",['commentSeverity','commentState','commentTags'].map(id=>$(id).closest?.('label')||$(id)),false,'comment-metadata');$("commentEditor").insertBefore(metadata,$("commentText").closest?.('label')||$("commentText"));
    const mentionPanel=make('div'),mentionQuery=make('input'),mentionSource=make('select'),mentionList=make('div'),mentionStatus=make('p');
    mentionQuery.id='mentionQuery';mentionQuery.placeholder='Find a username or name';mentionQuery.maxLength=64;mentionQuery.setAttribute('aria-label','Find people to mention');
    mentionSource.id='mentionSource';mentionSource.setAttribute('aria-label','Mention account source');
    function rebuildWorkspaceMentionSources(){
      const previous=mentionSource.value||'repository';mentionSource.replaceChildren();
      const entries=provider==='gitlab'?[['repository','Project members'],['users','Search other users']]:activeReviewTransport==='website-session'?[['repository','Repository people'],['organization','Organization members']]:[['repository','Contributors and assignees'],['organization','Organization members'],['users','Search other users']];
      for(const [value,label]of entries){const option=make('option',label);option.value=value;mentionSource.append(option);}
      mentionSource.value=entries.some(([v])=>v===previous)?previous:'repository';
    }
    rebuildWorkspaceMentionSources();
    mentionList.id='mentionSuggestions';mentionList.className='mention-suggestions';mentionStatus.id='mentionLookupStatus';mentionStatus.className='hint';mentionStatus.setAttribute('role','status');
    const mentionsInput=$('commentMentions'),mentionsLabel=mentionsInput.closest?.('label')||mentionsInput;let mentionTimer=null,mentionGeneration=0,mentionDisposed=false;const knownCommentPeople=new Map();
    function rememberPeople(entries){
      let added=false;
      for(const item of Array.isArray(entries)?entries:[]){
        const login=String(typeof item==='string'?item:item?.login||item?.username||'').trim().replace(/^@/,'');
        if(!login||login==='unknown'||isBlocked?.(login))continue;
        const id=login.toLowerCase(),existing=knownCommentPeople.get(id);
        const roles=[...new Set([...(existing?.roles||[]),...(Array.isArray(item?.roles)?item.roles:item?.role?[item.role]:[])])];
        knownCommentPeople.set(id,{login:existing?.login||login,name:item?.name||existing?.name||'',roles});added=true;
      }
      while(knownCommentPeople.size>500)knownCommentPeople.delete(knownCommentPeople.keys().next().value);
      if(added&&!peopleTrackerPanel.hidden)renderPeopleTracker?.();
    }
    async function lookupMentions(){const run=++mentionGeneration;mentionList.replaceChildren();if(!remoteAvailable){mentionStatus.textContent=root.KiCadAndroidRuntime?'Enter @usernames manually. Account lookup requires a project opened through GitHub or GitLab.':'Enter @usernames manually. Account lookup is available in the browser extension.';return;}
      if(mentionSource.value==='users'&&mentionQuery.value.trim().replace(/^@/,'').length<2){mentionStatus.textContent='Type at least two username characters.';return;}
      mentionStatus.textContent='Finding people…';
      try{const result=await requestComment('comment-mention-users',{repository:options.pullRepository||repository,query:mentionQuery.value,source:mentionSource.value});if(mentionDisposed||run!==mentionGeneration)return;
        rememberPeople(result.users||[]);showInlineMentions(result.users||[]);for(const person of result.users||[]){const row=button(`@${person.login}${person.name?' · '+person.name:''} · ${(person.roles||[]).join(', ')}`,()=>{const values=mentionsInput.value.split(/[,\s]+/).map(v=>v.replace(/^@/,'')).filter(Boolean);if(!values.some(v=>v.toLowerCase()===person.login.toLowerCase())){if(values.length>=20){mentionStatus.textContent='At most 20 mentions per comment.';return;}values.push(person.login);}mentionsInput.value=values.map(v=>'@'+v).join(', ');mentionStatus.textContent=`Added @${person.login}. Notifications are sent only when posted.`;});row.className='mention-suggestion';mentionList.append(row);}
        mentionStatus.textContent=[result.users?.length?`${result.users.length} people found.`:'No matches. You can enter a username manually.',...(result.warnings||[])].join(' ');
      }catch(error){if(!mentionDisposed&&run===mentionGeneration)mentionStatus.textContent=error.message;}
    }
    const peopleGroup=collapsible('Mention people',[mentionsLabel,mentionSource,mentionQuery,mentionPanel,mentionStatus],false,'comment-people');mentionPanel.append(mentionList);peopleGroup.id='mentionPeople';
    peopleGroup.addEventListener('toggle',()=>{if(peopleGroup.open)lookupMentions();else{mentionGeneration++;clearTimeout(mentionTimer);}});
    mentionQuery.addEventListener('input',()=>{mentionGeneration++;clearTimeout(mentionTimer);mentionTimer=setTimeout(lookupMentions,300);});mentionSource.onchange=lookupMentions;
    $('commentEditor').insertBefore(peopleGroup,$('commentPublishSettings'));
    const captureControls=$("commentEditor").querySelector?.('.capture-controls');if(captureControls)$("commentEditor").insertBefore(collapsible("Drawing screenshot",[captureControls],false,'comment-capture'),$("commentPublishSettings"));
    // Keep the legacy field IDs for drafts and transport, with a compact composer.
    const composeTop=make('div');composeTop.id='commentComposeTop';composeTop.className='comment-compose-top';
    const inlinePublishBar=make('div');inlinePublishBar.id='commentInlinePublishBar';inlinePublishBar.className='comment-inline-publish-bar';inlinePublishBar.hidden=!remoteAvailable;
    const inlineDestinationSelect=make('select');inlineDestinationSelect.id='inlineDestinationSelect';inlineDestinationSelect.setAttribute('aria-label','Publish destination');
    const inlineThreadNumber=make('input');inlineThreadNumber.id='inlineThreadNumber';inlineThreadNumber.type='number';inlineThreadNumber.min='1';inlineThreadNumber.step='1';inlineThreadNumber.placeholder='#';inlineThreadNumber.setAttribute('aria-label','Existing issue or discussion number');inlineThreadNumber.hidden=true;
    const inlineSeveritySelect=make('select');inlineSeveritySelect.id='inlineSeveritySelect';inlineSeveritySelect.setAttribute('aria-label','Comment severity');
    for(const opt of KiCadReviewComments.severityOptions){const o=make('option',opt.label);o.value=opt.value;o.hidden=opt.value==='level-1';inlineSeveritySelect.append(o);}
    inlineSeveritySelect.value='info';
    inlinePublishBar.append(inlineDestinationSelect,inlineThreadNumber);
    let syncInlinePublishControls=()=>{};
    const composeBox=$('commentText');composeBox.placeholder='Write a comment or paste a screenshot…';composeBox.rows=2;composeBox.setAttribute('aria-label','Comment');
    $('commentText').setAttribute('aria-controls','inlineMentionSuggestions');$('commentText').setAttribute('aria-autocomplete','list');$('commentText').setAttribute('aria-expanded','false');
    const inlineMentions=make('div');inlineMentions.id='inlineMentionSuggestions';inlineMentions.className='inline-mention-suggestions';inlineMentions.setAttribute('role','listbox');inlineMentions.setAttribute('aria-label','Mention suggestions');inlineMentions.hidden=true;
    const legacyFields=make('div');legacyFields.hidden=true;const titleLabel=$('editorTitleLabel');const composerExtras=collapsible('Review options',[...['commentSeverity','commentState','commentTags'].map(id=>$(id).closest?.('label')||$(id)),$('editorAccount'),$('editorPreview')],false,'composer-options');composerExtras.id='commentComposerOptions';legacyFields.append(metadata,peopleGroup,titleLabel,$('editorThreadType').closest?.('label')||$('editorThreadType'),composerExtras);
    const legacySeverity=$('commentSeverity').closest?.('label')||$('commentSeverity');
    const composerImagePreview=make('div');composerImagePreview.className='composer-image-preview';
    const editorThumbnails=make('div');editorThumbnails.className='comment-attachment-thumbnails';editorThumbnails.hidden=true;
    const firstEditorThumbnail=make('div');firstEditorThumbnail.className='comment-attachment-thumbnail';firstEditorThumbnail.hidden=true;
    const removeEditorImage=$('removeCapture');
    removeEditorImage.className='comment-attachment-remove';removeEditorImage.textContent='×';
    removeEditorImage.title='Remove attached image';removeEditorImage.setAttribute('aria-label',removeEditorImage.title);
    root.KiCadCommentCompose.bindImageViewer(document,$('capturePreview'));
    firstEditorThumbnail.append($('capturePreview'),removeEditorImage);editorThumbnails.append(firstEditorThumbnail);
    composerImagePreview.append(editorThumbnails,$('captureStatus'));
    const postRow=make('div');postRow.id='commentPostRow';postRow.className='comment-post-row';
    const destinationDetails=make('div');destinationDetails.id='commentDestinationDetails';destinationDetails.append($('editorNumberLabel'));
    inlinePublishBar.append($('editorCategoryLabel'),$('editorLoadCategories'));
    const publishSettings=$('commentPublishSettings'),markdownPreview=$('editorMarkdown');
    const drawingTools=make('div');drawingTools.id='commentDrawingTools';drawingTools.className='comment-drawing-tools';drawingTools.setAttribute('role','toolbar');drawingTools.setAttribute('aria-label','Attach drawing location or screenshot');drawingTools.append($('pointComment'),$('areaComment'),$('captureComment'));
    legacyFields.append(commentTools,$('editorDestination').closest?.('label')||$('editorDestination'),destinationDetails);addHelp.hidden=true;
    const composerFormats=make('div');composerFormats.id='commentFormatting';composerFormats.className='chat-format-tools';composerFormats.hidden=true;composerFormats.setAttribute('role','toolbar');composerFormats.setAttribute('aria-label','Comment formatting');
    const composerFormatToggle=button('Aa',()=>{composerFormats.hidden=!composerFormats.hidden;composerFormatToggle.setAttribute('aria-expanded',String(!composerFormats.hidden));});composerFormatToggle.className='chat-format-toggle';composerFormatToggle.title='Formatting';composerFormatToggle.setAttribute('aria-label','Formatting');composerFormatToggle.setAttribute('aria-controls',composerFormats.id);composerFormatToggle.setAttribute('aria-expanded','false');
    const refreshComposerTitle=()=>$('editorTitle').value=root.KiCadCommentCompose.titleFromText(composeBox.value);
    root.KiCadCommentCompose.addMarkdownActions(composerFormats,composeBox,button,refreshComposerTitle);
    const markdownEditor=root.KiCadCommentCompose.addWritePreview(document,composeBox,button,text=>
      root.KiCadChatContent?.render(document,text,{provider,host,repository,comments:KiCadReviewComments,onOpenIssue:remoteAvailable?number=>readThread('issue',number):undefined})||make('p',text));
    for(const [index,control] of [...markdownEditor.tabs.children].entries()){
      control.title=control.textContent;
      control.setAttribute('data-icon',index?'eye':'text');
      root.KiCadUIIcons?.decorate?.(control);
    }
    const draftTools=make('div');draftTools.className='comment-draft-tools';draftTools.append($('cancelComment'));
    const formatting=make('div');formatting.className='comment-format-anchor';
    formatting.append(composerFormatToggle,composerFormats);
    formatting.onkeydown=event=>{
      if(event.key!=='Escape'||composerFormats.hidden)return;
      event.stopPropagation();composerFormatToggle.click();composerFormatToggle.focus();
    };
    composeTop.append(drawingTools,formatting,inlineSeveritySelect,draftTools);
    const sendOptions=make('details');sendOptions.id='commentSendOptions';sendOptions.className='comment-send-options';sendOptions.hidden=!remoteAvailable&&!fileStore;
    const sendSummary=make('summary');sendSummary.title='Send options';sendSummary.setAttribute('aria-label','Send options');sendSummary.setAttribute('data-icon','chevron-down');root.KiCadUIIcons?.decorate?.(sendSummary);
    const sendMenu=make('div');sendMenu.className='comment-send-menu';
    const postButton=$('postComment');publishSettings.classList.toggle('comment-send-control',true);
    sendOptions.append(sendSummary,sendMenu);
    postButton.oncontextmenu=event=>{if(!remoteAvailable&&!fileStore)return;event.preventDefault();sendOptions.open=!sendOptions.open;if(sendOptions.open)$('saveComment').focus?.();};
    function dismissComposerMenus(event){
      if(sendOptions.open&&!sendOptions.contains(event.target)&&event.target!==postButton&&!postButton.contains(event.target))sendOptions.open=false;
      if(rightDockApi&&composerExtras.open&&!composerExtras.contains(event.target))composerExtras.open=false;
    }
    document.addEventListener('pointerdown',dismissComposerMenus,true);
    resizeCleanups.push(()=>document.removeEventListener('pointerdown',dismissComposerMenus,true));
    sendOptions.onkeydown=event=>{if(event.key==='Escape'&&sendOptions.open){event.stopPropagation();sendOptions.open=false;sendSummary.focus?.();}};
    if(remoteAvailable)sendMenu.append($('saveComment'));
    else if(fileStore)sendMenu.append($('saveComment'));
    else postRow.append($('saveComment'));
    publishSettings.replaceChildren(postButton,sendOptions);postRow.append($('commentAnchor'),publishSettings);
    const metadataPreview=make('details');metadataPreview.className='comment-metadata-preview';
    const metadataCode=make('code');
    metadataPreview.append(make('summary','Drawing metadata'),metadataCode);
    function refreshEditorMetadata(){
      if(!metadataPreview.open||!editor){metadataCode.textContent='';return;}
      try{metadataCode.textContent=KiCadReviewComments.metadataFooter(editorNote($('commentText').value.trim()||'Drawing context'));}
      catch(error){metadataCode.textContent=error.message;}
    }
    metadataPreview.ontoggle=refreshEditorMetadata;
    for(const id of ['commentText','commentTags','commentMentions','commentSeverity','commentState','editorThreadType']){
      $(id).addEventListener('input',refreshEditorMetadata);
      $(id).addEventListener('change',refreshEditorMetadata);
    }
    $('commentEditor').replaceChildren(composeTop,composeBox,inlineMentions,metadataPreview,composerImagePreview,inlinePublishBar,postRow,composerExtras,markdownPreview,legacyFields);
    const threadReader=make('section');threadReader.id='commentThreadReader';threadReader.className='comment-thread-reader';threadReader.hidden=!remoteAvailable;
    const threadControls=make('div');threadControls.className='thread-read-controls';
    const threadKind=make('select');threadKind.id='commentThreadKind';threadKind.setAttribute('aria-label','Read thread type');for(const [value,label]of (provider==='gitlab'?[['issue','Issue']]:[['issue','Issue'],['discussion','Discussion']])){const option=make('option',label);option.value=value;threadKind.append(option);}threadKind.value='issue';
    const threadNumber=make('input');threadNumber.id='commentThreadNumber';threadNumber.type='number';threadNumber.min='1';threadNumber.step='1';threadNumber.placeholder='Thread #';threadNumber.setAttribute('aria-label','Read issue or discussion number');
    const threadStatus=make('p');threadStatus.id='commentThreadStatus';threadStatus.className='hint';threadStatus.setAttribute('role','status');
    const threadMessages=make('div');threadMessages.id='commentThreadMessages';
    const threadLoad=button('Open');threadLoad.id='commentThreadLoad';threadLoad.setAttribute('aria-label','Open selected thread');
    threadControls.append(threadKind,threadNumber,threadLoad);threadReader.append(threadControls,threadStatus,threadMessages);viewPane.insertBefore(threadReader,$('commentList'));
    let threadTicket=0,loadedThread=null,chatPanel=null,commentMarkerFilter=null;const commentNavigation=root.KiCadCommentCompose.createNavigation();
    const returnToReviewIssue=button('Review issue',()=>{catalogMore.open=false;return changeReviewIssue(preferredReviewIssue);});
    returnToReviewIssue.id='returnToReviewIssue';
    function syncCommentNavigation(){if(remoteAvailable){const label=singleReviewIssue?`Review issue #${singleReviewIssue}`:'Issues';commentHome.title=label;commentHome.setAttribute('aria-label',label);returnToReviewIssue.hidden=Boolean(singleReviewIssue)||!preferredReviewIssue;returnToReviewIssue.title=preferredReviewIssue?`Open review issue #${preferredReviewIssue}`:'';}commentBack.disabled=Boolean(singleReviewIssue)||!commentNavigation.canBack();commentForward.disabled=Boolean(singleReviewIssue)||!commentNavigation.canForward();$('commentsPane').setAttribute('data-review-issue',singleReviewIssue||'');}
    async function changeReviewIssue(number,{remember=false}={}){
      if(remember){
        try{root.localStorage.setItem(singleIssueKey,number?String(number):'');}
        catch{saveReviewIssueStatus.textContent='Could not save the review issue in this browser.';return false;}
        preferredReviewIssue=number;
        reviewIssueField.value=number?String(number):'';
        saveReviewIssueStatus.textContent=number? `Review issue #${number} saved.`:'Open Comments in the issues list.';
      }
      if(singleReviewIssue!==number){
        singleReviewIssue=number;
        threadTicket++;conversationTicket++;remoteLoad++;
        loadedThread=null;remoteNotes=[];conversationItems=[];conversationLoaded=false;conversationHasMore=false;
        threadLoad.disabled=browseConversations.disabled=moreConversations.disabled=false;
        conversationPagination.clear();commentNavigation.reset();syncCommentNavigation();
        configureEditorDestination(true);renderComments();renderThread();renderConversations();draw();
      }
      showThreadNotice();
      return navigateComments({page:'catalog',category:'issue'});
    }
    const browseIssues=()=>changeReviewIssue(null);
    function useReviewIssue(issue){
      if(issue?.kind!=='issue'||loadedThread?.kind!==issue.kind||loadedThread.number!==issue.number||loadedThread.isPullRequest)return false;
      return changeReviewIssue(issue.number,{remember:true});
    }
    function navigateComments(route,push=true){
      if(singleReviewIssue&&route.page==='catalog'){
        closeLocatedComment();commentMarkerFilter=null;commentSettings.hidden=true;
        if(loadedThread?.number===singleReviewIssue&&loadedThread.kind==='issue'){
          inspector('comments','view');renderThread();return;
        }
        return readThread('issue',singleReviewIssue);
      }
      closeLocatedComment();commentMarkerFilter=null;threadTicket++;threadLoad.disabled=false;if(push)commentNavigation.push(route);syncCommentNavigation();commentSettings.hidden=true;if(route.page==='thread')return readThread(route.kind,route.number,{history:false});loadedThread=null;renderThread();setCommentCategory(route.category,false);if(catalogKind.value!==route.category){conversationLoaded=false;conversationItems=[];conversationPagination.clear();conversationHasMore=false;}catalogKind.value=route.category;renderConversations();inspector('comments',route.page==='compose'?'add':'view');annotationSync?.visibilityChanged();if(route.page==='compose'){if(!editor)editComment();}else if(remoteAvailable&&!conversationLoaded&&!browseConversations.disabled)void loadConversations(false);}
    function showAllComments(){
      closeLocatedComment({keepFilter:true});
      commentMarkerFilter=null;
      inspector('comments','view');
      renderThread();
    }
    function setCommentsFloating(value){commentsFloating=!!value;commentsSidebar.classList.toggle('floating-comments',commentsFloating);commentFloat.textContent=commentsFloating?'Dock':'Float';commentFloat.setAttribute('aria-label',commentsFloating?'Dock comments panel':'Float comments panel');commentHeading.title=commentsFloating?'Drag to move comments':'';cancelAutoHide('comments');if(commentsFloating){commentsSidebar.style.width='min(480px,calc(100vw - 24px))';commentsSidebar.style.height='min(680px,calc(100vh - 120px))';commentFloatPosition.x=Math.max(8,Math.min(commentFloatPosition.x,root.innerWidth-300));commentFloatPosition.y=Math.max(8,Math.min(commentFloatPosition.y,root.innerHeight-160));commentsSidebar.style.setProperty('--comment-float-x',commentFloatPosition.x+'px');commentsSidebar.style.setProperty('--comment-float-y',commentFloatPosition.y+'px');sidebarState.comments=true;}layoutSidebars();}
    commentHeading.addEventListener('pointerdown',event=>{if(!commentsFloating||event.target.closest?.('button,input,select,textarea,a')||event.button!==0)return;event.preventDefault();const x=event.clientX,y=event.clientY,start={...commentFloatPosition};commentHeading.setPointerCapture?.(event.pointerId);const move=ev=>{commentFloatPosition={x:Math.max(8,Math.min(start.x+ev.clientX-x,root.innerWidth-Math.min(300,commentsSidebar.clientWidth||300))),y:Math.max(8,Math.min(start.y+ev.clientY-y,root.innerHeight-80))};commentsSidebar.style.setProperty('--comment-float-x',commentFloatPosition.x+'px');commentsSidebar.style.setProperty('--comment-float-y',commentFloatPosition.y+'px');};const end=()=>{commentHeading.removeEventListener('pointermove',move);commentHeading.removeEventListener('pointerup',end);commentHeading.removeEventListener('pointercancel',end);};commentHeading.addEventListener('pointermove',move);commentHeading.addEventListener('pointerup',end);commentHeading.addEventListener('pointercancel',end);});syncCommentNavigation();
    const conversationCatalog=make('section');conversationCatalog.id='commentConversationCatalog';conversationCatalog.className='chat-catalog';
    $('commentsPane').classList.toggle('conversation-ui',remoteAvailable);commentSettings.append(storageGroup,collaborationGroup);
    const conversationSearch=make('input');conversationSearch.type='search';conversationSearch.placeholder='Find a conversation';conversationSearch.setAttribute('aria-label','Find a conversation');
    const inlineConversationSearch=make('input');inlineConversationSearch.id='inlineConversationSearch';inlineConversationSearch.className='chat-inline-search';inlineConversationSearch.type='search';inlineConversationSearch.placeholder='Search issues, #number or @author…';inlineConversationSearch.setAttribute('aria-label','Search conversations and notes');inlineConversationSearch.hidden=true;
    inlineConversationSearch.oninput=()=>{
      if(rightDockApi&&(commentTab==='add'||loadedThread||!commentSettings.hidden)){
        navigateComments({page:'catalog',category:provider==='gitlab'?'issue':'all'});
      }
      conversationSearch.value=inlineConversationSearch.value;$('commentSearch').value=inlineConversationSearch.value;unreadCursor=-1;renderConversations();renderComments();draw();};
    const conversationRows=make('div');conversationRows.className='chat-conversation-list';
    let conversationItems=[],conversationHasMore=false,conversationTicket=0,conversationLoaded=false;
    const browseConversations=button('Refresh conversations',()=>{catalogMore.open=false;return loadConversations(false);}),moreConversations=button('Load more',()=>loadConversations(true));moreConversations.hidden=true;
    const catalogKind=make('select');catalogKind.id='commentConversationKind';catalogKind.setAttribute('aria-label','Conversation category');catalogKind.hidden=false;for(const [value,label]of (provider==='gitlab'?[['issue','Issues']]:[['all','All'],['issue','Issues'],['discussion','Discussions']])){const option=make('option',label);option.value=value;catalogKind.append(option);}catalogKind.value=provider==='gitlab'?'issue':'all';
    const newConversation=button('+ New',()=>{catalogMore.open=false;commentNavigation.push({page:'compose',category:catalogKind.value});syncCommentNavigation();if(editor){inspector('comments','add');composeBox.focus();return;}editComment(null,null,{forceNewThread:true});const kind=catalogKind.value==='discussion'?'discussion':'issue';$('editorThreadType').value=kind;$('editorThreadType').onchange();if(!singleReviewIssue&&kind==='issue'){$('editorDestination').value='issue';editorDestinationChanged();}});newConversation.className='chat-new-conversation';newConversation.id='newConversation';newConversation.title='New issue / comment';newConversation.setAttribute('aria-label','New issue');
    const catalogMore=make('details');catalogMore.className='chat-catalog-more';
    const catalogSummary=make('summary','⋯');catalogSummary.setAttribute('aria-label','Conversation list options');
    const catalogMenu=make('div');catalogMenu.className='chat-catalog-menu';
    const catalogGroup=(name)=>{
      const group=make('div');group.className='chat-catalog-group';
      group.setAttribute('role','group');group.setAttribute('aria-label',name);catalogMenu.append(group);return group;
    };
    function catalogAction(control,icon){
      control.classList.add('chat-catalog-action');
      control.setAttribute('data-icon',icon);
      return control;
    }
    const catalogFilters=catalogGroup('Conversation filters'),catalogConversations=catalogGroup('Conversation actions'),catalogTools=catalogGroup('Review tools');
    catalogFilters.classList.add('chat-catalog-filters');catalogFilters.append(conversationSearch);
    catalogConversations.append(catalogAction(browseConversations,'refresh'));

    if(remoteAvailable)catalogConversations.append(catalogAction(returnToReviewIssue,'comment'));
    const catalogSettings=catalogAction(button('Comment settings',()=>{catalogMore.open=false;commentGear.click();}),'gear');
    catalogTools.append(catalogSettings);catalogMore.append(catalogSummary,catalogMenu);
    if(remoteAvailable&&provider==='github'&&!root.KiCadVSCodeContext&&!root.KiCadAndroidRuntime&&!root.KiCadLocalRuntime){
      const sessionReviews=button('Open on GitHub',()=>{catalogMore.open=false;return request('open-website-reviews',{repository:options.pullRepository||repository,number:loadedThread?.kind==='issue'?loadedThread.number:null}).catch(error=>{threadStatus.textContent=error.message;showThreadNotice('Couldn’t open browser reviews.');});});
      sessionReviews.id='openWebsiteReviews';sessionReviews.title='Open repository conversations using your browser session';
      catalogConversations.append(catalogAction(sessionReviews,'detach'));
    }
    const catalogActions=make('div');catalogActions.className='chat-catalog-actions';const catalogState=make('select');catalogState.id='commentConversationState';catalogState.setAttribute('aria-label','Filter comment state');for(const [value,label]of [['all','All states'],['open','Open'],['closed','Closed'],['skipped','Skipped'],['resolved','Resolved'],['wont-fix','Won’t fix']]){const option=make('option',label);option.value=value;catalogState.append(option);}catalogState.value='all';
    const statePills=make('div');statePills.className='chat-catalog-state-pills';statePills.setAttribute('role','group');statePills.setAttribute('aria-label','Filter conversation state');
    const statePillMap=new Map();
    const syncStatePills=(value=$('stateFilter').value||'all')=>{const normalized=['resolved','wont-fix'].includes(value)?'closed':value;for(const [key,btn]of statePillMap)btn.setAttribute('aria-pressed',String(key===normalized));};
    for(const [value,label]of [['all','All'],['open','Open'],['closed','Resolved']]){const pill=button(label,()=>{catalogState.value=value;$('stateFilter').value=value;syncStatePills(value);unreadCursor=-1;renderConversations();renderComments();draw();});pill.className='chat-catalog-state-pill';pill.setAttribute('aria-pressed',String(value==='all'));statePillMap.set(value,pill);statePills.append(pill);}
    catalogState.onchange=()=>{$('stateFilter').value=catalogState.value;$('stateFilter').onchange();};catalogActions.append(statePills,catalogKind,catalogState,newConversation,catalogMore);
    const catalogStatus=make('p');catalogStatus.className='hint';catalogStatus.hidden=true;catalogStatus.setAttribute('role','status');
    conversationCatalog.append(catalogActions,inlineConversationSearch,catalogStatus,conversationRows,moreConversations);threadReader.insertBefore(conversationCatalog,threadControls);
    const manualThread=make('details');manualThread.className='chat-open-number';
    const manualSummary=catalogAction(make('summary',provider==='gitlab'?'Jump to issue':'Jump to thread'),'locate');
    manualThread.append(manualSummary,threadControls);catalogConversations.append(manualThread);
    threadLoad.onclick=()=>{
      const number=Number(threadNumber.value);
      if(Number.isSafeInteger(number)&&number>0)catalogMore.open=false;
      return readThread(threadKind.value,number);
    };
    threadNumber.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();threadLoad.click();}};
    const commentDiagnostics=collapsible('Diagnostics',[threadStatus],false,'comment-diagnostics');commentDiagnostics.id='commentDiagnostics';commentSettings.append(commentDiagnostics);
    const threadNotice=make('div');threadNotice.id='commentLoadNotice';threadNotice.className='comment-load-notice';threadNotice.hidden=true;threadNotice.setAttribute('role','status');const threadNoticeText=make('span');
    async function ensureProviderHostAccess(){
      if(typeof chrome?.permissions?.request!=='function')return;
      try{const origin=new URL(host||'https://github.com').origin;if(origin.startsWith('https://'))await chrome.permissions.request({origins:[origin+'/*']});}catch{}
    }
    const reconnectTabButton=button('Reconnect session',async()=>{reconnectTabButton.disabled=true;try{await ensureProviderHostAccess();await request('connect-repository-session',{repository:options.pullRepository||repository,openTab:false});showThreadNotice('');if(loadedThread)await readThread(loadedThread.kind,loadedThread.number,{refresh:true,history:false});else{await loadConversations(false);annotationSync?.refresh();}}catch(err){threadStatus.textContent=err.message;showThreadNotice('Open the repository in this browser profile, then reconnect here.',err.message);}finally{reconnectTabButton.disabled=false;}});reconnectTabButton.hidden=true;
    const switchSsoSessionButton=button('Use browser session',async()=>{
      try{
        await ensureProviderHostAccess();
        await request('connect-repository-session',{repository:options.pullRepository||repository,openTab:false});
        setReviewTransport('website-session',true);
        showThreadNotice('');
        const route=commentNavigation.current();
        if(route.page==='thread')await readThread(route.kind,route.number,{history:false});
        else{await loadConversations(false);annotationSync?.refresh();}
      }catch(error){threadStatus.textContent=error.message;showThreadNotice('Reconnect the repository tab.',error.message);}
    });switchSsoSessionButton.hidden=true;
    const threadNoticeDetails=button('Details',()=>{commentSettings.hidden=false;commentGear.setAttribute('aria-expanded','true');commentDiagnostics.open=true;threadStatus.focus?.();});
    const browseIssuesNotice=button('Browse issues',browseIssues);browseIssuesNotice.id='browseIssuesNotice';browseIssuesNotice.hidden=true;
    threadNotice.append(threadNoticeText,browseIssuesNotice,reconnectTabButton,switchSsoSessionButton,threadNoticeDetails);threadReader.insertBefore(threadNotice,threadMessages);
    function showThreadNotice(message='',detailText=threadStatus.textContent||''){
      threadNoticeText.textContent=message;threadNotice.hidden=!message;
      browseIssuesNotice.hidden=!message||!singleReviewIssue;
      const combined=(message+' '+detailText);
      switchSsoSessionButton.hidden=!message||!browserSessionEligible||activeReviewTransport!=='api'||!restrictedCommentAccess(combined);
      reconnectTabButton.hidden=!message||!websiteHandoffAvailable||!switchSsoSessionButton.hidden||!/no longer connected|Reopen this repository|Keep the matching|Open this GitLab|Open https:\/\/|website session/i.test(combined);
    }
    let apiThreadStateHandler=null;
    function setReviewTransport(mode,manual=false){
      if(!browserSessionEligible||!['api','website-session'].includes(mode))return;
      if(manual)transportManuallySet=true;
      activeReviewTransport=mode;rebuildWorkspaceMentionSources();chatPanel?.setBrowserSession?.(mode==='website-session',mode==='api'?apiThreadStateHandler:undefined);
      const caption=mode==='api'?'Token API':'Browser session';
      const label=transportModeButton.querySelector('.button-label');
      if(label)label.textContent=caption;else transportModeButton.textContent=caption;
      transportModeButton.setAttribute('aria-label',caption);
      transportModeButton.setAttribute('data-transport',mode);
      transportModeButton.setAttribute('aria-pressed',String(mode==='api'));
      transportModeButton.title=mode==='api'?`Using ${providerName} Token API. Click to switch to zero-token Browser Session (SSO/private-repo friendly).`:(tokenConfigured?`Zero-token Browser Session first (falls back to Token API only if repo tab is closed). Click to switch to ${providerName} Token API.`:`Zero-token Browser Session (uses open ${providerName} tab, SAML SSO & org friendly). Click to connect an API token if needed.`);
    }
    async function syncReviewTransport(){
      if(!browserSessionEligible)return false;
      try{
        const reply=await runtimeSend(provider==='gitlab'?{type:'gitlab-auth-status',provider:'gitlab',host}:{type:'github-auth-status'});
        tokenConfigured=Boolean(reply?.ok&&reply.result?.configured);
        if(!tokenConfigured)setReviewTransport('website-session',false);
        else if(transportManuallySet)setReviewTransport(activeReviewTransport,true);
        else setReviewTransport('api',false);
        return tokenConfigured;
      }catch{setReviewTransport(activeReviewTransport||'website-session',false);return false;}
    }
    toggleTransportMode=async()=>{
      if(!browserSessionEligible)return;
      if(activeReviewTransport==='api'){setReviewTransport('website-session',true);try{await request('connect-repository-session',{repository:options.pullRepository||repository,openTab:false});}catch{}if(sidebarState.comments)void loadConversations(false);return;}
      const hasToken=await syncReviewTransport();
      if(hasToken){setReviewTransport('api',true);if(sidebarState.comments)void loadConversations(false);}
      else request('open-options').catch(()=>{});
    };
    if(browserSessionEligible){setReviewTransport('website-session',false);void syncReviewTransport();const onAuthSessionChange=(changes,area)=>{if(area==='session'&&('github-review-token' in (changes||{})||'gitlab-review-vault-v1' in (changes||{}))){transportManuallySet=false;void syncReviewTransport();}};chrome.storage?.onChanged?.addListener?.(onAuthSessionChange);resizeCleanups.push(()=>chrome.storage?.onChanged?.removeListener?.(onAuthSessionChange));}
    function trackedPeopleKey(){return 'kivi:tracked-people:'+JSON.stringify([provider,host,options.pullRepository||repository]);}
    function trackedPeopleList(key=trackedPeopleKey()){try{const raw=JSON.parse(localStorage.getItem(key)||'[]');return Array.isArray(raw)?raw.filter(v=>typeof v==='string'&&v.length<=100).slice(0,100):[];}catch{return[];}}
    function saveTrackedPeople(list,key=trackedPeopleKey()){try{localStorage.setItem(key,JSON.stringify([...new Set(list.map(v=>v.toLowerCase()))].slice(0,100)));}catch{}}
    const hiddenPeopleKey=()=>trackedPeopleKey()+':hidden';
    addTrackedPerson=raw=>{
      const login=String(raw||'').trim().replace(/^@/,'');
      if(!login||!/^[A-Za-z0-9_.-]{1,100}$/.test(login))return;
      const current=trackedPeopleList();
      if(!current.includes(login.toLowerCase()))saveTrackedPeople([...current,login.toLowerCase()]);
      saveTrackedPeople(trackedPeopleList(hiddenPeopleKey()).filter(id=>id!==login.toLowerCase()),hiddenPeopleKey());
      peopleAddInput.value='';renderPeopleTracker();
    };
    peopleAddInput.addEventListener('keydown',ev=>{if(ev.key==='Enter'){ev.preventDefault();addTrackedPerson(peopleAddInput.value);}});
    function personActivityCounts(){
      const counts=new Map(),bump=(login,role)=>{if(!login||typeof login!=='string')return;const clean=login.trim().replace(/^@/,'');if(!clean||clean==='unknown'||isBlocked(clean))return;const id=clean.toLowerCase(),entry=counts.get(id)||{login:clean,count:0,roles:new Set()};entry.count++;if(role)entry.roles.add(role);counts.set(id,entry);};
      for(const item of conversationItems)if(item.author)bump(item.author,'Issue/Discussion');
      for(const note of allNotes()){if(note.github?.author)bump(note.github.author,'Annotation');for(const m of note.mentions||[])bump(m,'Mentioned');}
      if(loadedThread){if(loadedThread.author)bump(loadedThread.author,'Thread');for(const c of loadedThread.comments||[])if(c.author)bump(c.author,'Reply');}
      for(const [id,person]of knownCommentPeople){if(!counts.has(id)&&!isBlocked(person.login))counts.set(id,{login:person.login,count:0,roles:new Set(person.roles||[])});}
      for(const login of trackedPeopleList()){if(!counts.has(login)&&!isBlocked(login))counts.set(login,{login,count:0,roles:new Set(['Tracked'])});}
      return counts;
    }
    renderPeopleTracker=()=>{
      peopleChips.replaceChildren();const pinnedSet=new Set(trackedPeopleList()),counts=personActivityCounts();
      const hidden=new Set(trackedPeopleList(hiddenPeopleKey()));
      const sorted=[...counts.entries()].filter(([id])=>!hidden.has(id)).sort(([a,va],[b,vb])=>Number(pinnedSet.has(b))-Number(pinnedSet.has(a))||(vb.count-va.count)||a.localeCompare(b));
      if(trackedPersonFilter){
        const clearChip=button('Show all',()=>{trackedPersonFilter='';chatPanel?.setHighlightedAuthor?.('');renderPeopleTracker();renderConversations();renderComments();draw();});
        clearChip.className='people-tracker-chip clear-chip';peopleChips.append(clearChip);
      }
      for(const [id,info]of sorted.slice(0,40)){
        const isPinned=pinnedSet.has(id),isActive=trackedPersonFilter===id;
        const wrap=make('span');wrap.className='people-tracker-item'+(isActive?' active':'')+(isPinned?' pinned':'');
        const filterBtn=button((isPinned?'★ ':'')+'@'+info.login+(info.count?` · ${info.count}`:''),()=>{
          trackedPersonFilter=trackedPersonFilter===id?'':id;
          chatPanel?.setHighlightedAuthor?.(trackedPersonFilter?info.login:'');
          renderPeopleTracker();renderConversations();renderComments();draw();
        });
        filterBtn.className='people-tracker-chip';filterBtn.setAttribute('aria-pressed',String(isActive));
        filterBtn.title=(info.roles.size?[...info.roles].join(', ')+' · ':'')+'Click to filter Issues, pins and highlight @'+info.login;
        const remove=button('×',()=>{
          saveTrackedPeople(trackedPeopleList().filter(login=>login!==id));
          saveTrackedPeople([id,...hidden],hiddenPeopleKey());
          if(trackedPersonFilter===id){
            trackedPersonFilter='';chatPanel?.setHighlightedAuthor?.('');renderConversations();renderComments();draw();
          }
          renderPeopleTracker();peopleAddInput.focus?.();
        });
        remove.className='people-tracker-remove';remove.title='Remove @'+info.login+' from People';remove.setAttribute('aria-label',remove.title);
        wrap.append(filterBtn);
        if(!isPinned){
          const track=button('☆',()=>addTrackedPerson(info.login));track.className='people-tracker-star';
          track.title='Track @'+info.login;track.setAttribute('aria-label',track.title);wrap.append(track);
        }
        wrap.append(remove);peopleChips.append(wrap);
      }
      peopleSummary.textContent=trackedPersonFilter?`Filtering Issues, pins & messages by @${trackedPersonFilter}.`:sorted.length?`${sorted.length} people observed or tracked · click a chip to filter & highlight.`:'Track teammates by @username or load Issues / Org members.';
    };
    function threadSeenKey(kind,number){return 'kivi:thread-seen:'+JSON.stringify([provider,host,options.pullRepository||repository,kind,number]);}
    function markThreadSeen(kind,number,stamp){try{localStorage.setItem(threadSeenKey(kind,number),stamp||new Date().toISOString());}catch{}}
    function isThreadUnread(item){if(!item?.updatedAt)return false;try{const seenAt=localStorage.getItem(threadSeenKey(item.kind,item.number));if(!seenAt)return true;return Date.parse(item.updatedAt)>Date.parse(seenAt);}catch{return false;}}
    conversationSearch.oninput=renderConversations;
    conversationSearch.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();catalogMore.open=false;catalogSummary.focus();}};
    const closeCommentMenus=event=>{if(catalogMore.open&&!catalogMore.contains(event.target))catalogMore.open=false;};
    const commentMenuKey=event=>{if(event.key!=='Escape'||!catalogMore.open)return;event.preventDefault();event.stopPropagation();catalogMore.open=false;catalogSummary.focus();};
    root.addEventListener?.('pointerdown',closeCommentMenus,true);root.addEventListener?.('keydown',commentMenuKey,true);resizeCleanups.push(()=>{root.removeEventListener?.('pointerdown',closeCommentMenus,true);root.removeEventListener?.('keydown',commentMenuKey,true);});
    let renderedNoteCards=[];
    function noteConversationKeys(note){
      const repo=options.pullRepository||repository;
      const issueLinks={anchor:note.anchor,remoteRefs:(note.remoteRefs||[]).filter(ref=>ref.kind!=='pull-request'),
        github:note.github?.url?.match(/\/pull\/[0-9]+(?:#.*)?$/)?undefined:note.github};
      return KiCadReviewComments.threadLinks(issueLinks).filter(link=>
        link.provider===provider&&link.host===host&&
        (provider==='github'?link.repository.toLowerCase()===repo.toLowerCase():link.repository===repo)
      ).map(link=>link.kind+':'+link.number);
    }
    function renderConversations({preserveScroll=false}={}){
      const scroll=conversationRows.scrollTop;
      const top=preserveScroll?conversationRows.getBoundingClientRect?.().top:null;
      const anchor=Number.isFinite(top)?[...conversationRows.children].find(row=>row.getAttribute('data-thread-key')&&row.getBoundingClientRect?.().bottom>top):null;
      const offset=anchor?anchor.getBoundingClientRect().top-top:0;
      catalogState.className='comment-choice state-'+catalogState.value;$('stateFilter').className='comment-choice state-'+$('stateFilter').value;syncStatePills($('stateFilter').value||'all');conversationRows.replaceChildren();
      const query=conversationSearch.value.trim().toLowerCase(),notesAll=allNotes();
      const peopleByThread=new Map(),severityByThread=new Map();
      const severityRanks=new Map(KiCadReviewComments.severityOptions.map(({value},rank)=>[value,rank]));
      const order=$('commentSort').value||'severity';
      const byUpdated=order==='updated'||order==='updated-oldest';
      const oldest=order==='oldest'||order==='updated-oldest';
      const dateValue=item=>Date.parse(byUpdated
        ?item.updatedAt||item.createdAt
        :item.createdAt||item.updatedAt)||0;
      for(const n of notesAll){
        const refs=[...(n.github?[{kind:n.github.source?.startsWith('discussion')?'discussion':'issue',number:n.github.number}]:[]),...(n.remoteRefs||[])];
        for(const r of refs){if(!r?.number)continue;const k=(r.kind==='discussion'?'discussion':'issue')+':'+r.number;
          const rank=severityRanks.get(n.severity);
          if(rank!==undefined)severityByThread.set(k,Math.max(rank,severityByThread.get(k)??rank));
          if(!peopleByThread.has(k))peopleByThread.set(k,new Set());if(n.github?.author)peopleByThread.get(k).add(n.github.author.toLowerCase());for(const m of n.mentions||[])peopleByThread.get(k).add(m.toLowerCase());}
      }
      const matchingNoteKeys=query&&rightDockApi?new Set(visibleNotes().flatMap(noteConversationKeys)):null;
      for(const item of conversationItems.filter(item=>{
        if(catalogKind.value!=='all'&&item.kind!==catalogKind.value)return false;
        if(!KiCadReviewComments.stateMatches($('stateFilter').value||'all',item.state))return false;
        if(query&&!(`${item.number} ${item.title} ${item.author}`).toLowerCase().includes(query)&&!matchingNoteKeys?.has(item.kind+':'+item.number))return false;
        if(trackedPersonFilter){const k=item.kind+':'+item.number;if(String(item.author||'').toLowerCase()!==trackedPersonFilter&&!peopleByThread.get(k)?.has(trackedPersonFilter)&&!String(item.title||'').toLowerCase().includes('@'+trackedPersonFilter))return false;}
        return true;
      }).sort((a,b)=>{
        if(order==='severity'||order==='severity-lowest'){
          const left=severityByThread.get(a.kind+':'+a.number),right=severityByThread.get(b.kind+':'+b.number);
          if(left===undefined&&right!==undefined)return 1;
          if(right===undefined&&left!==undefined)return -1;
          if(left!==right)return (order==='severity'?right-left:left-right);
        }
        return oldest?dateValue(a)-dateValue(b):dateValue(b)-dateValue(a);
      })){
        const k=item.kind+':'+item.number,unread=isThreadUnread(item);
        const row=button('',()=>readThread(item.kind,item.number));row.className='chat-conversation';row.setAttribute('data-thread-key',k);row.setAttribute('data-state',item.state||'open');row.setAttribute('data-unread',String(unread));
        const topMeta=make('div');topMeta.className='chat-conversation-head';
        if(unread){const dot=make('span','');dot.className='conversation-unread-dot';dot.title='Updated since last viewed';topMeta.append(dot);}
        topMeta.append(stateBadge(item.state||'open','Provider conversation state'),make('span',`#${item.number}`));
        row.append(make('strong',item.title||`${item.kind} #${item.number}`),topMeta);
        conversationRows.append(row);
      }
      const catalogKeys=new Set(conversationItems.map(item=>item.kind+':'+item.number));
      for(const row of $('commentList').children){
        if(row.className!=='comment-thread-fallback')continue;
        row.hidden=catalogKeys.has(row.getAttribute('data-thread-key'));
      }
      if(!conversationRows.children.length)conversationRows.append(make('p',conversationItems.length||trackedPersonFilter?'No matches.':'No conversations yet.'));
      if(preserveScroll&&Number.isFinite(scroll)){
        conversationRows.scrollTop=scroll;
        const retained=anchor&&[...conversationRows.children].find(row=>row.getAttribute('data-thread-key')===anchor.getAttribute('data-thread-key'));
        if(retained)conversationRows.scrollTop+=retained.getBoundingClientRect().top-top-offset;
      }
      moreConversations.hidden=!conversationHasMore;
      rightDockApi?.setCommentCount?.(allNotes().length||conversationItems.length);
    }
    const conversationPagination=new Map();
    function readingIn(region){
      if(region.contains?.(document.activeElement))return true;
      const selection=document.getSelection?.();
      return Boolean(selection?.isCollapsed===false&&(region.contains?.(selection.anchorNode)||region.contains?.(selection.focusNode)));
    }
    async function loadConversations(more,background=false){
      if(singleReviewIssue){
        if(more||threadLoad.disabled||loadedThread?.number===singleReviewIssue&&loadedThread.kind==='issue')return false;
        return Boolean(await readThread('issue',singleReviewIssue,{background}));
      }
      const reading=()=>readingIn(conversationRows)||readingIn($('commentList'))||!peopleTrackerPanel.hidden;
      if(background&&(browseConversations.disabled||reading()))return false;
      const ticket=++conversationTicket,target=scope(),kind=catalogKind.value;
      const kinds=kind==='all'?['issue','discussion']:[kind];
      const preservePages=background&&[...conversationPagination.values()].some(value=>value.page>1);
      browseConversations.disabled=moreConversations.disabled=true;
      if(!background&&!conversationLoaded){threadStatus.classList.toggle('error',false);threadStatus.textContent='Loading conversations…';}
      try{
        const requested=kinds.filter(type=>!more||conversationPagination.get(type)?.hasMore);
        const results=await Promise.allSettled(requested.map(async type=>{
          const previous=more?conversationPagination.get(type):null;
          const page=previous?previous.page+1:1,cursor=previous?.cursor;
          const result=await requestComment('chat-thread-list',{...target,repository:options.pullRepository||repository,kind:type,page,...(cursor?{cursor}:{})});
          return {...result,kind:type,page,requestedCursor:cursor};
        }));
        if(ticket!==conversationTicket||target.file!==currentFile()||kind!==catalogKind.value||background&&(loadedThread||reading()))return false;
        const accepted=results.filter(result=>result.status==='fulfilled').map(result=>result.value),failed=results.filter(result=>result.status==='rejected');
        if(!accepted.length&&failed.length)throw failed[0].reason;
        const previous=conversationItems,wasLoaded=conversationLoaded,hadMore=conversationHasMore;
        conversationLoaded=true;
        if(!preservePages){
          for(const result of accepted)conversationPagination.set(result.kind,{page:result.page,cursor:result.cursor||null,
            hasMore:!!result.hasMore&&result.pagination!=='website-only'&&(!result.cursor||result.cursor!==result.requestedCursor)});
        }
        const fetched=accepted.flatMap(result=>result.threads||[]),acceptedKinds=new Set(accepted.map(result=>result.kind));
        const retained=more||preservePages?previous:previous.filter(item=>!acceptedKinds.has(item.kind));
        conversationItems=[...new Map(retained.concat(fetched).map(item=>[item.kind+':'+item.number,item])).values()].sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')));
        conversationHasMore=kinds.some(type=>conversationPagination.get(type)?.hasMore);
        if(!background||!wasLoaded||hadMore!==conversationHasMore||JSON.stringify(previous)!==JSON.stringify(conversationItems)){
          rememberPeople(conversationItems.filter(i=>i.author).map(i=>({login:i.author,role:'Issue author'})));
          for(const item of conversationItems)reviewThreadStates.remember(providerStateScope(),item);
          renderComments();draw();renderConversations({preserveScroll:background});
          if(!background&&!peopleTrackerPanel.hidden)renderPeopleTracker();
        }
        if(!background||!wasLoaded){
          if(!background)showThreadNotice();threadStatus.classList.toggle('error',failed.length>0);
          threadStatus.textContent=[...accepted.flatMap(result=>result.warnings||[]),...results.flatMap((result,index)=>
            result.status==='rejected'?[(requested[index]==='discussion'?'Discussions: ':'Issues: ')+(result.reason?.message||'Could not load.')]:[])].join(' ');
          const missing=results.flatMap((result,index)=>result.status==='rejected'?[requested[index]]:[]);
          catalogStatus.textContent=missing.length?'Could not load '+missing[0]+' threads. Refresh conversations to retry.':'';
          catalogStatus.hidden=!catalogStatus.textContent;
        }
        return true;
      }catch(error){
        if(ticket===conversationTicket&&(!background||!conversationLoaded)){
          threadStatus.classList.toggle('error',true);threadStatus.textContent=error.message;
          catalogStatus.hidden=true;
          if(!background)showThreadNotice('Couldn’t load conversations.',error.message);
        }
        if(background)throw error;
      }finally{
        if(ticket===conversationTicket)browseConversations.disabled=moreConversations.disabled=false;
      }
    }
    catalogKind.onchange=()=>{conversationLoaded=false;conversationItems=[];conversationPagination.clear();conversationHasMore=false;setCommentCategory(catalogKind.value,false);renderConversations();return loadConversations(false);};
    threadKind.onchange=()=>{conversationTicket++;conversationItems=[];conversationPagination.clear();conversationHasMore=false;browseConversations.disabled=moreConversations.disabled=false;renderConversations();};
    let workBoard=null,annotationSync=null,lastCatalogSync=0,forceCatalogSync=false,boardRegion=null;
    function ensureWorkBoard(){
      if(!boardRegion||workBoard)return workBoard;
      workBoard=root.KiCadWorkBoardPanel.mount({document,container:boardRegion,request,getScope:()=>({...scope(),...providerContext,repository:options.pullRepository||repository}),onSettings:()=>request('open-options',scope()),onPeople:rememberPeople,onOpenThread:item=>{if(item.repository!==(options.pullRepository||repository)||!['issue','discussion'].includes(item.kind)){const url=safeContentURL(item.url);if(url){const link=make('a');link.href=url;link.target='_blank';link.rel='noopener noreferrer';link.click();}return;}boardRegion.hidden=true;projectsToggleButton.setAttribute('aria-pressed','false');return readThread(item.kind,item.number);}});
      return workBoard;
    }
    if(remoteAvailable&&root.KiCadWorkBoardPanel){boardRegion=make('section');boardRegion.hidden=true;toggleWorkBoard=()=>{boardRegion.hidden=!boardRegion.hidden;projectsToggleButton.setAttribute('aria-pressed',String(!boardRegion.hidden));if(!boardRegion.hidden){if(loadedThread){navigateComments({page:'catalog',category:commentCategory});boardRegion.hidden=false;projectsToggleButton.setAttribute('aria-pressed','true');}ensureWorkBoard();}};const boardToggle=button('Work board',()=>{catalogMore.open=false;toggleWorkBoard();});boardToggle.id='openWorkBoard';catalogTools.insertBefore(catalogAction(boardToggle,'dashboard'),catalogSettings);threadReader.insertBefore(boardRegion,threadNotice);resizeCleanups.push(()=>workBoard?.dispose());}
    renderConversations();
    const rulesKey='kivi:content-rules';
    function hasAcceptedTerms(){
      const acceptance=localStorage.getItem(rulesKey);
      return acceptance==='accepted'||acceptance==='2026-10-10-terms-1';
    }
    const contentRules='Keep reviews relevant and respectful. Do not post harassment, hate, threats, sexual exploitation, illegal content, spam, private personal information or designs you cannot share. Report abusive content or users; provider rules also apply.';
    const safety=collapsible('Content and people',[make('p',contentRules)],false,'comment-safety');safety.id='commentSafety';
    let termsDialog=null;
    function showTerms(){
      if(!termsDialog){termsDialog=make('dialog');termsDialog.id='reviewTermsDialog';termsDialog.className='review-terms-dialog';termsDialog.setAttribute('aria-label','Terms of Service and disclaimers');const heading=make('header');heading.append(make('strong','Terms & disclaimers'),button('Close',()=>termsDialog.close()));const frame=make('iframe');frame.title='KiCad Online Terms of Service';frame.src='terms.html';frame.setAttribute('sandbox','');termsDialog.append(heading,frame);termsDialog.addEventListener('click',event=>{if(event.target===termsDialog)termsDialog.close();});document.body.append(termsDialog);}
      if(!termsDialog.open)termsDialog.showModal();
    }
    resizeCleanups.push(()=>termsDialog?.remove());
    const blockedList=make('div');blockedList.id='commentBlockedUsers';safety.append(blockedList);commentSettings.append(safety);
    function blockKey(){return 'kivi:blocked:'+JSON.stringify([provider,host,receiptUser]);}
    function blockedUsers(){try{const value=JSON.parse(localStorage.getItem(blockKey())||'[]');return Array.isArray(value)?value.filter(v=>typeof v==='string').slice(0,1000):[];}catch{return [];}}
    function isBlocked(author){return Boolean(author&&blockedUsers().includes(author.toLowerCase()));}
    function updateBlocked(){blockedList.replaceChildren();for(const author of blockedUsers())blockedList.append(button('Unblock @'+author,()=>{try{localStorage.setItem(blockKey(),JSON.stringify(blockedUsers().filter(v=>v!==author)));renderComments();}catch(error){commentStatus('Could not save block settings: '+error.message,true);}}));}
    function safeContentURL(value){try{const u=new URL(value);return u.protocol==='https:'&&u.origin===host&&!u.username&&!u.password?u.href:'';}catch{return '';}}
    function safetyActions(author,url){
      const actions=make('div');actions.className='inspector-actions';
      const report=kind=>{
        const dialog=make('dialog');dialog.className='comment-post-review';dialog.setAttribute('aria-label','Report '+kind);
        const header=make('header'),body=make('section'),reason=make('textarea'),status=make('p');body.className='android-sheet-content';reason.placeholder='Describe the concern (do not include private designs or credentials)';reason.maxLength=4000;reason.setAttribute('aria-label','Report reason');status.setAttribute('role','status');
        const close=()=>{dialog.close?.();dialog.remove();};header.append(make('strong','Report '+kind),button('Close',close));
        const target=safeContentURL(url),reportText=()=>`KiCad Online ${kind} report\nCategory: ${category.value}\nProvider: ${host}\nUser: ${author||'unknown'}\nContent: ${target||'No provider permalink'}\n\n${reason.value.trim()}`;
        const category=make('select');category.setAttribute('aria-label','Report category');for(const [value,label]of [['spam','Spam'],['harassment','Harassment'],['hate','Hate'],['threats','Threats or immediate danger'],['child-safety','Child safety'],['privacy','Private information'],['rights','Copyright or rights'],['other','Other']]){const option=make('option',label);option.value=value;category.append(option);}category.value='other';
        const contact=make('a','Contact page');contact.href='https://wayri.github.io/#contact';contact.target='_blank';contact.rel='noopener noreferrer';body.append(contact,make('p','Use the address on the Contact page as the recipient. Review and send the draft in your email app. No screenshot or project file is included.'),category,reason,status);
        const send=button('Review report in email',()=>{if(!reason.value.trim()){status.textContent='Describe the concern first.';return;}const text=reportText();try{if(root.KiCadAndroidRuntime&&root.top?.AndroidKiCad?.composeReport){root.top.AndroidKiCad.composeReport(text);status.textContent='Email draft requested. Add the recipient from the Contact page and send it in your email app; this is not a submission receipt.';}else{const a=make('a');a.href='mailto:?subject='+encodeURIComponent('KiCad Online '+kind+' report')+'&body='+encodeURIComponent(text);a.click();status.textContent='Email draft requested. Add the recipient from the Contact page and send it in your email app.';}}catch{status.textContent='No email app could be opened. Use the Contact page to report this concern.';}});
        body.append(send);if(target){const link=make('a','Open provider moderation controls');link.href=target;link.target='_blank';link.rel='noopener noreferrer';body.append(link,make('small','Use the provider’s Report abuse option to notify its moderators as well.'));}dialog.append(header,body);document.body.append(dialog);dialog.addEventListener('close',()=>dialog.remove());dialog.addEventListener('cancel',event=>{event.preventDefault();close();});dialog.showModal?dialog.showModal():dialog.open=true;
      };
      actions.append(button('Report content',()=>report('content')));if(author&&author!=='unknown'){actions.append(button('Report user',()=>report('user')),button('Block @'+author,()=>{try{const users=blockedUsers();if(users.length>=1000)throw Error('Unblock someone before adding another user.');localStorage.setItem(blockKey(),JSON.stringify([...new Set([...users,author.toLowerCase()])]));renderComments();draw();commentStatus('Blocked @'+author+' in this app profile. This does not change your provider account or remove their posts. Unblock in Comment settings.');}catch(error){commentStatus(error.message,true);}}));}return actions;
    }

    const chatScope=()=>({...scope(),...providerContext,commit:KiCadReviewComments.commitSHA(ref)||undefined,repository:repository==="local/workspace"?repository:options.pullRepository||repository});
    async function saveChatDraft(note){const value=KiCadReviewComments.validateComment(note);const target=scope(value.anchor.file);if((value.anchor.provider||'github')!==(target.provider||'github')||(value.anchor.host||'https://github.com')!==(target.host||'https://github.com')||value.anchor.repository!==target.repository||value.anchor.ref!==target.ref||!files.some(file=>file.path===value.anchor.file))throw Error('The source for this draft is no longer loaded. Return to that project before saving.');await request('comment-save',{comment:value});await refreshComments();options.onCommentsChanged?.();}
    function confirmChatSend(details){if(hasAcceptedTerms())return Promise.resolve(true);return new Promise(resolve=>{const dialog=make('dialog');dialog.className='comment-post-review chat-send-review';dialog.setAttribute('aria-label','Review message destination');const header=make('header'),body=make('section'),actions=make('footer'),status=make('p');body.className='android-sheet-content';status.setAttribute('role','status');let done=false;const finish=value=>{if(done)return;done=true;dialog.close?.();dialog.remove();resolve(value);};header.append(make('strong',details.action==='edit'?'Review message edit':'Review message'),button('Close',()=>finish(false)));body.append(make('p',`${providerName} · ${collaboration?.repository||options.pullRepository||repository}`),make('strong',`${details.thread.kind==='discussion'?'Discussion':'Issue'} #${details.thread.number}: ${details.thread.title}`),make('p',details.action==='edit'?'Update your existing message.':details.replyTo?'Reply to @'+(details.replyTo.author||'deleted user')+'.':'Post a new message in this conversation.'),make('small',details.hasContext?'Includes the attached drawing location'+(details.hasCapture?' and screenshot.':'.'):'Text message.'));
      const label=make('label'),accepted=make('input');accepted.type='checkbox';accepted.checked=hasAcceptedTerms();label.className='content-rules-acceptance';label.append(accepted,make('span',' I agree to the Terms of Service and content rules.'));body.append(button('Read Terms & disclaimers',showTerms),label,status);actions.append(button('Cancel',()=>finish(false)),button(details.action==='edit'?'Save edit':'Send message',()=>{if(!accepted.checked){status.textContent='Accept the Terms and content rules before sending.';return;}try{localStorage.setItem(rulesKey,'accepted');finish(true);}catch{status.textContent='Unable to save Terms acceptance. Nothing sent.';}}));dialog.append(header,body,actions);dialog.addEventListener('cancel',event=>{event.preventDefault();finish(false);});dialog.addEventListener('click',event=>{if(event.target===dialog)finish(false);});document.body.append(dialog);dialog.showModal?dialog.showModal():dialog.open=true;});}
    let locatedComment=null,selectedCommentId=null;
    const commentFocus=root.KiCadCommentFocus?.create({host:$('drawingHost'),document,project:a=>{
      if(a.file!==currentFile())return null;
      if(scene){const p=scene.projectAnchor?.(a.position?{position:a.position,side:a.side}:a.uuid?{uuid:a.uuid}:{reference:a.reference});const rect=$('drawingHost').getBoundingClientRect();return p?hostPoint(p):null;}
      return screen(a.position);
    },onReturn:()=>{closeLocatedComment({keepFilter:true});inspector('comments','view');draw();},onClose:()=>{closeLocatedComment();draw();}});
    const deltaSourceCache=new Map();
    const commentDelta=root.KiCadCommentChangeDelta?.mountDeltaController?.({
      document,host:$('drawingHost'),overlay:$('reviewOverlay'),
      getProjectPoint:()=>at=>commentProject(at),
      onFocusBounds:box=>{
        if(!box)return;
        const center={x:box.x+box.w/2,y:box.y+box.h/2};
        if(scene){scene.focusPosition?.(center,{bounds:box});return;}
        const canvas=getCanvas();if(!canvas?.viewport?.camera)return;
        canvas.resize?.();const margin=Math.max(pcb?1.5:3,Math.max(box.w,box.h)*.35);
        const framed={x:box.x-margin,y:box.y-margin,w:Math.max(box.w,1)+margin*2,h:Math.max(box.h,1)+margin*2};
        if(canvas.fitBounds)canvas.fitBounds(framed);else canvas.viewport.camera.bbox=framed;
        canvas.draw?.();
      },
      on3DDelta:delta=>{
        if(!scene)return;
        if(!delta){updateHighlights();return;}
        const sel={references:delta.afterReferences||[],uuids:delta.afterUuids||[],netCodes:[],netNames:delta.afterNetNames||[]};
        if(scene.setSelectionPresentation)scene.setSelectionPresentation(sel,{color:'accent',dim:true});
        else{scene.setSelectionDim?.(true);scene.setSelection?.(sel);}
      },
      onRedraw:()=>draw()
    })||null;
    async function fetchRevisionFileSource(targetFile,targetRef){
      const currentMatch=(targetRef===ref||!targetRef)&&files.find(f=>f.path===targetFile);
      if(typeof currentMatch?.content==='string')return currentMatch.content;
      const cacheKey=JSON.stringify([repository,targetRef,targetFile]);
      if(deltaSourceCache.has(cacheKey))return deltaSourceCache.get(cacheKey);
      const res=await request('project-file',{...scope(targetFile),repository,ref:targetRef,file:targetFile});
      if(typeof res?.content!=='string')throw Error('Saved source at revision '+targetRef+' is unavailable.');
      if(deltaSourceCache.size>=8)deltaSourceCache.delete(deltaSourceCache.keys().next().value);
      deltaSourceCache.set(cacheKey,res.content);
      return res.content;
    }
    async function highlightCommentChange(note){
      if(!root.KiCadCommentChangeDelta||!commentDelta)throw Error('Change highlighting is unavailable.');
      const a=KiCadReviewComments.normalizeAnchor(note.anchor);
      if(/\.(?:kicad_pcb|pcbdoc)$/i.test(a.file)!==pcb)throw Error('Open '+a.file+' in its matching '+(pcb?'schematic':'PCB')+' viewer to highlight changes.');
      if(!files.some(f=>f.path===a.file))throw Error('Comment file '+a.file+' is not in the loaded project.');
      if(!rightDockApi&&openConversation)for(const name of Object.keys(sidebarState))if(narrowPanels.matches||!pinnedSidebars.has(name))hideSidebar(name);
      if(a.file!==currentFile())openSheet(a.file);
      commentStatus('Loading revision '+String(a.ref).slice(0,8)+' for scoped diff…');
      const [beforeSource,afterSource]=await Promise.all([
        fetchRevisionFileSource(a.file,a.ref),
        fetchRevisionFileSource(a.file,ref)
      ]);
      const delta=root.KiCadCommentChangeDelta.computeScopedDelta({
        note,beforeSource,afterSource,afterDesign:getCanvas()?.design,filePath:a.file,
        designDiff:root.KiCadDesignDiff,pcbRenderer:root.KiCadPCBRenderer,schematicRenderer:root.KiCadSchematicRenderer
      });
      commentDelta.show(delta,{currentRef:ref});
      commentStatus(delta.summary);
      return delta;
    }
    const primitiveIndexByArray=new WeakMap(),netMapByModel=new WeakMap();
    function getPrimitiveUuidIndex(primitives){
      if(!Array.isArray(primitives)||!primitives.length)return null;
      let idx=primitiveIndexByArray.get(primitives);
      if(idx&&idx.length===primitives.length)return idx.map;
      const map=new Map();
      const push=(k,p)=>{if(!k)return;let arr=map.get(k);if(!arr){arr=[];map.set(k,arr);}arr.push(p);};
      for(const p of primitives){
        if(p.uuid)push(p.uuid,p);
        if(p.ownerUuid&&p.ownerUuid!==p.uuid)push(p.ownerUuid,p);
        if(p.pinUuid&&p.pinUuid!==p.uuid&&p.pinUuid!==p.ownerUuid)push(p.pinUuid,p);
      }
      primitiveIndexByArray.set(primitives,{length:primitives.length,map});
      return map;
    }
    function primitivesForUuids(primitives,ids){
      const map=getPrimitiveUuidIndex(primitives);if(!map)return [];
      const seen=new Set(),out=[];
      for(const id of ids)for(const p of map.get(id)||[])if(!seen.has(p)){seen.add(p);out.push(p);}
      return out;
    }
    function netForPrimitive(modelObj,path,primitive){
      if(!modelObj?.nets||!primitive)return null;
      let byPath=netMapByModel.get(modelObj);
      if(!byPath){byPath=new Map();netMapByModel.set(modelObj,byPath);}
      let wm=byPath.get(path);
      if(!wm){
        wm=new WeakMap();
        for(const n of modelObj.nets)if(n.path===path)for(const p of n.primitives||[])if(p&&typeof p==='object'&&!wm.has(p))wm.set(p,n);
        byPath.set(path,wm);
      }
      return wm.get(primitive)||null;
    }
    function sameCommentRepository(anchor){
      const target=scope(anchor.file);
      const repositoryMatches=provider==='gitlab'?anchor.repository===target.repository:anchor.repository.toLowerCase()===target.repository.toLowerCase();
      return repositoryMatches&&(anchor.provider||'github')===(target.provider||'github')&&
        (anchor.host||'https://github.com')===(target.host||'https://github.com');
    }
    function addCommentFocus(query,anchor){
      const point=anchor.area?{x:anchor.area.x+anchor.area.width/2,y:anchor.area.y+anchor.area.height/2}:anchor.position;
      if(point){query.set('focusX',point.x);query.set('focusY',point.y);}
      if(anchor.area){query.set('focusW',anchor.area.width);query.set('focusH',anchor.area.height);}
      if(anchor.uuid)query.set('focusUuid',anchor.uuid);
      if(anchor.netName)query.set('focusNet',anchor.netName);
      return query;
    }
    function openCommentRevision(query){
      root.open(chrome.runtime.getURL('browser-viewer.html')+'?'+query,'_blank','noopener');
    }
    function compareCommentRevision(note){
      const anchor=KiCadReviewComments.normalizeAnchor(note.anchor);
      const base=KiCadReviewComments.commentCommit(anchor),head=KiCadReviewComments.commitSHA(ref);
      if(!sameCommentRepository(anchor)||!base||!head)throw Error('Open both saved revisions from this repository to compare the comment.');
      if(base===head)throw Error('The comment is already on the displayed commit. Open a newer revision in History to compare it.');
      if(root.KiCadAndroidRuntime){root.top.KiCadAndroid.openComparison(anchor.file,base,head);return;}
      const query=root.KiCadRevisionActions.comparisonQuery(anchor,base,head);
      query.set('comparisonView','slider');
      openCommentRevision(addCommentFocus(query,anchor));
    }
    function locateReviewComment(anchor,label,noteId,openConversation=true,messageUrl){
      let target;
      try{target=KiCadReviewComments.normalizeAnchor(anchor);}catch{return false;}
      const mode=KiCadReviewComments.anchorView(target);
      const sameRevision=(KiCadReviewComments.commentCommit(target)||target.ref)===(KiCadReviewComments.commitSHA(ref)||ref);
      const changesView=mode&&mode!==(pcb?(scene?'3d':'layout'):'schematic')&&(!pcb||mode==='schematic'||Boolean(target.view));
      if(sameRevision&&sameCommentRepository(target)&&mode&&(changesView||!files.some(file=>file.path===target.file))){
        if(options.onOpenCommentView?.({anchor:target,mode,label,noteId,messageUrl,thread:loadedThread&&{kind:loadedThread.kind,number:loadedThread.number}}))return true;
        if(pcb&&mode!=='schematic'&&target.file===currentFile()&&changesView&&options.setCommentView){
          return options.setCommentView(mode).then(ready=>ready&&locateChatAnchor(target,label,noteId,openConversation));
        }
      }else if(locateChatAnchor(target,label,noteId,openConversation))return true;
      const commit=KiCadReviewComments.commentCommit(target);
      if(!remoteAvailable||!commit||!sameCommentRepository(target)||!globalThis.chrome?.runtime?.getURL||
         sameRevision&&!changesView&&files.some(file=>file.path===target.file))return false;
      const query=addCommentFocus(new URLSearchParams({repository:target.repository,head:commit,file:target.file,...providerContext}),target);
      if(mode==='3d')query.set('view','3d');
      if(sameRevision)root.location.assign(chrome.runtime.getURL('browser-viewer.html')+'?'+query);
      else if(root.open)openCommentRevision(query);
      else return false;
      return true;
    }
    function locateChatAnchor(value,label='Comment location',noteId,openConversation=true){
      let a;try{a=KiCadReviewComments.normalizeAnchor(value);}catch{return false;}
      const target=scope(a.file);
      if(!sameCommentRepository(a)||(KiCadReviewComments.commentCommit(a)||a.ref)!==(KiCadReviewComments.commitSHA(target.ref)||target.ref)||!files.some(file=>file.path===a.file)||/\.(?:kicad_pcb|pcbdoc)$/i.test(a.file)!==pcb)return false;
      let object=null,net=null;
      if(a.kind==='net'&&a.netName){const matches=netModel.nets.filter(n=>n.path===a.file&&n.name===a.netName);if(matches.length===1)net=matches[0];else if(!a.position&&!a.area)return false;}
      else if(a.uuid||a.objectId){const matches=objects.filter(o=>o.path===a.file&&(a.uuid?o.uuid===a.uuid:o.id===a.objectId));if(matches.length===1)object=matches[0];else if(!a.position&&!a.area)return false;}
      if(scene&&a.file!==currentFile())return false;
      if(!rightDockApi)for(const name of Object.keys(sidebarState))if(narrowPanels.matches||!pinnedSidebars.has(name))hideSidebar(name);
      if(a.file!==currentFile())openSheet(a.file);
      if(net)selectNet(net,false,false,false,false);
      if(object)selectObject(object,true,false,false,false,false,false);
      let bounds=a.area?{x:a.area.x,y:a.area.y,w:a.area.width,h:a.area.height}:null;
      const canvas=getCanvas(),primitives=canvas?.primitives||canvas?.design?.primitives||[];
      if(!bounds&&object){const geometry=primitives.filter(p=>!p.hidden&&!p.frame&&(p.uuid===object.uuid||p.ownerUuid===object.uuid));bounds=root.KiCadOwnedCanvas?.bounds(geometry)||null;}
      if(!bounds&&net&&!a.position)bounds=root.KiCadOwnedCanvas?.bounds(net.primitives.filter(p=>!p.hidden&&!p.frame))||null;
      const position=a.position||(a.area?{x:a.area.x+a.area.width/2,y:a.area.y+a.area.height/2}:object?.position)||(bounds?{x:bounds.x+bounds.w/2,y:bounds.y+bounds.h/2}:net?.members?.find(m=>m.position)?.position);
      if(!position){if(a.kind==='drawing'&&!a.uuid&&!a.objectId&&!a.reference&&!a.netName){$(scene?'fitDrawing':'fitPage')?.click();locatedComment=null;commentFocus?.hide();draw();return true;}notice('This comment has no saved point, area or unambiguous object location.');return false;}
      const side=a.side||(String(object?.properties?.Layer||object?.properties?.layer||object?.layer||'').startsWith('B.')?'back':'front');
      if(scene){if(!scene.focusPosition?.(position,{bounds,side}))return false;}
      else{
        canvas?.resize?.();const rect=canvas?.canvas?.getBoundingClientRect?.(),box=root.KiCadCommentFocus?.viewBox(position,bounds,{width:rect?.width,height:rect?.height,pcb});
        if(box&&canvas?.viewport?.camera){canvas.viewport.camera.bbox=box;canvas.draw();}else focus(position);
        canvas?.canvas?.focus?.({preventScroll:true});
      }
      if(openConversation)showLocatedComment({...a,position,side,noteId},label,noteId?drawingNotes().find(note=>note.id===noteId):null);
      else{selectedCommentId=noteId||null;draw();}
      return true;
    }
    function confirmThreadState({thread,state}){return new Promise(resolve=>{const dialog=make('dialog'),header=make('header'),body=make('section'),footer=make('footer'),verb=state==='closed'?'Close':'Reopen';dialog.className='comment-post-review chat-send-review';dialog.setAttribute('aria-label','Review thread state change');let done=false;const finish=value=>{if(done)return;done=true;dialog.close?.();dialog.remove();resolve(value);};header.append(make('strong',verb+' '+thread.kind+' #'+thread.number),button('Close',()=>finish(false)));body.append(make('p',providerName+' · '+(collaboration?.repository||options.pullRepository||repository)),make('strong',thread.title||''),make('p','This changes the provider thread for everyone with access.'));footer.append(button('Cancel',()=>finish(false)),button(verb+' '+thread.kind,()=>finish(true)));dialog.append(header,body,footer);dialog.addEventListener('cancel',event=>{event.preventDefault();finish(false);});dialog.addEventListener('click',event=>{if(event.target===dialog)finish(false);});document.body.append(dialog);dialog.showModal();});}
    function commentTagSuggestions({query='' }={}){return root.KiCadCommentCompose.rankSuggestions([...new Set([...notes,...remoteNotes].flatMap(note=>note.tags||[]))],query,'tag');}
    apiThreadStateHandler=async details=>{if(activeReviewTransport==='website-session')throw Error(`Connect a ${providerName} token in Settings or open the issue on ${providerName} to change its state.`);if(!remoteAvailable||details.confirmed!==true)throw Error('Confirm the provider thread change first.');if(!hasAcceptedTerms())throw Error('Accept the Terms and content rules before changing provider threads.');const snapshot=chatScope(),policy=await requestComment('comment-policy-status',snapshot);if(!policy.allowed)throw Error(policy.reason||'Remote thread changes are disabled.');if(JSON.stringify(chatScope())!==JSON.stringify(snapshot))throw Error('The source project changed. Review the thread again.');const result=await request('chat-thread-state',{...snapshot,...details,thread:{kind:details.thread.kind,number:details.thread.number}});if(!reviewStatesDisposed&&result?.state===details.state&&result.kind===details.thread.kind&&result.number===details.thread.number){reviewThreadStates.remember(providerStateScope(),{...details.thread,...result});conversationItems=conversationItems.map(item=>item.kind===details.thread.kind&&item.number===details.thread.number?{...item,state:result.state,updatedAt:result.updatedAt}:item);if(loadedThread?.kind===details.thread.kind&&loadedThread.number===details.thread.number)loadedThread={...loadedThread,state:result.state,updatedAt:result.updatedAt};renderComments();renderConversations();draw();}return result;};
    if(remoteAvailable&&root.KiCadChatPanel){chatPanel=root.KiCadChatPanel.mount({document,host:root,container:threadMessages,provider,repository:options.pullRepository||repository,comments:KiCadReviewComments,request:requestComment,getScope:chatScope,getSendTransport:()=>browserSessionEligible?activeReviewTransport:null,enterToSend:true,autoRefreshMs:12000,browserSession:activeReviewTransport==='website-session',onTags:commentTagSuggestions,onPeople:rememberPeople,onOpenIssue:number=>readThread('issue',number),
      onAddToProject:provider!=='gitlab'&&root.KiCadWorkBoardPanel?async targetThread=>{if(!targetThread?.number||!boardRegion)return;navigateComments({page:'catalog',category:commentCategory});boardRegion.hidden=false;projectsToggleButton.setAttribute('aria-pressed','true');const panel=ensureWorkBoard();await panel?.ready;panel?.prefillIssue?.(targetThread.number);await panel?.addIssue?.(targetThread.number);}:undefined,
      workspaceProvider:collaboration?.provider==='gitlab'?providerContext:undefined,
      defaultDrawingAnchor:includeSelection=>{
        if(repository!=='local/workspace'&&options.pullRepository&&options.pullRepository!==repository)return null;
        const drawing=includeSelection?anchor():anchor(null,null,false);
        const current=drawing.file===currentFile()?drawing:anchor(null,null,false);
        return current.kind?current:{...current,kind:'drawing'};
      },
      createAnnotation:(text,{id,severity,state,capture})=>{if(repository!=='local/workspace'&&options.pullRepository&&options.pullRepository!==repository)throw Error('This conversation is in the base repository while the drawing is from a fork. Send text here, or attach context in the source repository.');return KiCadReviewComments.validateComment({id,createdAt:new Date().toISOString(),text,severity,state,threadType:loadedThread?.kind||'issue',anchor:anchor(),...(capture?{capture}:{})});},
      onOutboxFailureCount:count=>{
        for(const id of ['rightTab-comments','commentsButton']){
          const control=$(id);if(!control)continue;
          if(count){control.setAttribute('data-send-attention','true');control.setAttribute('aria-description',count+(count===1?' comment needs attention':' comments need attention'));}
          else{control.removeAttribute('data-send-attention');control.removeAttribute('aria-description');}
        }
      },
      onShowAll:showAllComments,getView:()=>pcb?(scene?'3d':'layout'):'schematic',
      onLocate:(anchor,label,id,url)=>locateReviewComment(anchor,label,id,!singleReviewIssue,url),getMarkerNumbers:commentMarkerNumbers,
      getMessageState:(row,thread)=>readMessageReviewState(messageReviewKey(row,thread)),
      onMessageState:(row,thread,state)=>{
        localStorage.setItem(messageReviewKey(row,thread),state);
        renderComments();draw();
      },
      isFixedIssue:()=>Boolean(singleReviewIssue),onBrowseIssues:browseIssues,onUseReviewIssue:useReviewIssue,onCompareRevision:root.KiCadRevisionActions&&remoteAvailable?compareCommentRevision:undefined,onHighlightChange:root.KiCadCommentChangeDelta?highlightCommentChange:undefined,onRead:(kind,number,{refresh=false,background=false}={})=>readThread(kind,number,{refresh,history:!refresh,background}),onSaveDraft:saveChatDraft,
      confirmThreadState,
      onThreadState:activeReviewTransport==='website-session'?undefined:apiThreadStateHandler,
      onSaveTextDraft:({text,severity,state,thread,id,scope:snapshot})=>{if(text.length>4000)throw Error('Local review notes hold 4,000 characters. Shorten or copy this message before leaving; your chat draft is still here.');const source=scope(snapshot.file);if(snapshot.ref!==source.ref||snapshot.repository!==source.repository&&snapshot.repository!==options.pullRepository)throw Error('Return to the source project before saving this draft.');return saveChatDraft({id,createdAt:new Date().toISOString(),text,threadType:thread.kind,severity,state,tags:['chat-draft',provider+'-'+thread.kind+'-'+thread.number],anchor:{...source,commit:KiCadReviewComments.commitSHA(snapshot.commit)||undefined,kind:'drawing'}});},
      reviewState:commentState,onAccount:()=>$('reviewSettings').onclick?.(),onSettings:()=>{if(locatedComment)inspector('comments','view');commentGear.click();},onClose:()=>{if(locatedComment){closeLocatedComment();draw();}else hideSidebar('comments');},safetyActions,isBlocked,confirmSend:confirmChatSend,
      onPin:()=>{if(rightDockApi?.togglePin)rightDockApi.togglePin('right');else $('pinComments')?.click();},
      isPinned:()=>rightDockApi?.isPinned?.('right')??pinnedSidebars.has('comments'),
      onBack:()=>navigateComments(commentNavigation.canBack()?commentNavigation.back():{page:'catalog',category:commentCategory},false)});threadMessages.hidden=true;}
    const previousChatDraft=root.KiCadChatDraft,chatDraftFacade=chatPanel?{closeMenus:()=>chatPanel.closeMenus?.()||false,hasDraft:()=>chatPanel.hasDraft(),save:()=>chatPanel.saveDraft(true),discard:()=>chatPanel.discard(true),focus:()=>{inspector('comments','view');threadMessages.hidden=false;chatPanel.focus();}}:null;if(chatDraftFacade)root.KiCadChatDraft=chatDraftFacade;
    function renderThread(){if(chatPanel){const visible=!!loadedThread&&(commentCategory==='all'||commentCategory===loadedThread.kind);threadMessages.hidden=!visible;$('commentsPane').classList.toggle('chat-active',visible);commentsSidebar.classList.toggle('chat-active',visible);conversationCatalog.hidden=manualThread.hidden=visible;if(visible){try{const range=KiCadReviewComments.createdDateRange($('commentCreatedFrom').value,$('commentCreatedTo').value);if(chatPanel.render(loadedThread,{...range,state:$('stateFilter').value||'all',...commentMarkerFilter})===false)threadStatus.textContent='Save or discard a chat draft before switching.';}catch(error){threadStatus.textContent=error.message;}}return;}threadMessages.replaceChildren();if(!loadedThread||commentCategory!=='all'&&commentCategory!==loadedThread.kind)return;
      let range;try{range=KiCadReviewComments.createdDateRange($('commentCreatedFrom').value,$('commentCreatedTo').value);}catch(error){threadStatus.textContent=error.message;return;}
      const header=make('header');header.append(make('h3',`${loadedThread.kind==='issue'?'Issue':'Discussion'} #${loadedThread.number}: ${isBlocked(loadedThread.author)?'Blocked thread starter':loadedThread.title}`));const link=make('a','Open on '+providerName);link.href=loadedThread.url;link.target='_blank';link.rel='noopener noreferrer';header.append(link,button('Reply',()=>{editComment(null,commentMarkerFilter?.anchor);$('editorThreadType').value=loadedThread.kind;$('editorThreadType').onchange();$('editorDestination').value='existing-'+loadedThread.kind;$('editorThreadNumber').value=String(loadedThread.number);editorDestinationChanged();}));threadMessages.append(header);
      const parents=new Map(loadedThread.comments.filter(m=>!m.replyTo).map(m=>[m.id,m])),replies=new Map();for(const message of loadedThread.comments)if(message.replyTo&&parents.has(message.replyTo)){if(!replies.has(message.replyTo))replies.set(message.replyTo,[]);replies.get(message.replyTo).push(message);}const messages=[{...loadedThread,root:true},...loadedThread.comments.filter(m=>!m.replyTo||!parents.has(m.replyTo)).flatMap(m=>[m,...(replies.get(m.id)||[])])];
      const decode=body=>{try{return KiCadReviewComments.fromMarkdown(body||'');}catch{return [];}};
      const related=KiCadReviewComments.markerMessages(messages,commentMarkerFilter,message=>decode(message.body));
      let count=0;for(const message of related){if(isBlocked(message.author))continue;const time=Date.parse(message.createdAt);if(time<range.from||time>=range.until)continue;const item=make('article');item.className='thread-message'+(message.replyTo?' thread-reply':'');item.append(make('strong',`@${message.author||'unknown'}`),make('small',`${message.createdAt} · ${message.root?loadedThread.state:message.replyTo?'Reply':'Comment'}`));const text=make('p',decode(message.body)[0]?.text||message.body);text.className='thread-message-body';item.append(text);if(message.replyTo)item.append(make('small',`Reply to ${parents.get(message.replyTo)?.author?'@'+parents.get(message.replyTo).author:message.replyTo}`));item.append(safetyActions(message.author,message.url||loadedThread.url));threadMessages.append(item);count++;}
      if(!count)threadMessages.append(make('p',commentMarkerFilter?'No comments are linked to this marker.':'No messages within the selected creation dates.'));
    }
    async function readThread(kind,number,{refresh=false,history=true,background=false,atMarker=false}={}){if(!remoteAvailable)return;if(!refresh&&!atMarker){closeLocatedComment();commentMarkerFilter=null;}if(provider==='gitlab')kind='issue';if(singleReviewIssue&&(kind!=='issue'||number!==singleReviewIssue)){
      threadStatus.textContent=`This repository uses review issue #${singleReviewIssue}.`;return false;
    }if(!['issue','discussion'].includes(kind)||!Number.isSafeInteger(number)||number<1){threadStatus.textContent='Enter a positive Issue or Discussion number.';showThreadNotice('Enter an issue or discussion number.');return;}if(refresh){const route=commentNavigation.current();if(route.page!=='thread'||route.kind!==kind||route.number!==number||!loadedThread||loadedThread.kind!==kind||loadedThread.number!==number)return false;}if(!refresh){if(history)commentNavigation.push({page:'thread',kind,number,category:kind});syncCommentNavigation();if(loadedThread&&(loadedThread.kind!==kind||loadedThread.number!==number)){loadedThread=null;renderThread();}}const ticket=++threadTicket,file=currentFile();if(!background){threadKind.value=kind;threadNumber.value=String(number);threadLoad.disabled=true;}if(!chatPanel){loadedThread=null;threadMessages.replaceChildren();}if(!background)threadStatus.classList.toggle('error',false);if(!refresh&&!background){showThreadNotice();threadStatus.textContent='Loading '+providerName+' thread…';if(!atMarker)inspector('comments','view');}try{let result=await requestComment('github-thread-read',{...scope(),repository:options.pullRepository||repository,kind,number,includeCapabilities:true,...(!refresh&&singleReviewIssue||!background&&(atMarker||refresh&&commentMarkerFilter)?{largeHistory:true}:{})});if(ticket!==threadTicket||file!==currentFile())return;if(result?.kind!==kind||result.number!==number||!Array.isArray(result.comments))throw Error("The provider returned a different or incomplete conversation. Your draft is kept.");if(singleReviewIssue&&result.isPullRequest)throw Error("This number belongs to a pull request. Select an issue for design comments.");const messageList=threadMessages.querySelector?.('.chat-messages');if(background&&messageList&&readingIn(messageList))return true;const hadThread=Boolean(loadedThread);
      if((background&&commentMarkerFilter||singleReviewIssue&&refresh)&&loadedThread?.number===number&&loadedThread?.kind===kind&&
         (result.warnings||[]).some(warning=>/truncat|pagination|incomplete|omitted|missing|not included/i.test(warning))){
        const messages=new Map(loadedThread.comments.map(message=>[message.id,message]));
        for(const message of result.comments)messages.set(message.id,message);
        result={...result,comments:[...messages.values()].slice(-KiCadReviewComments.threadCommentLimit)};
      }
      loadedThread=result;if(!hadThread)annotationSync?.visibilityChanged();markThreadSeen(kind,number,result.updatedAt||new Date().toISOString());rememberPeople([result.author,...result.comments.map(c=>c.author)].filter(Boolean).map(login=>({login,role:'Thread participant'})));if(!background)showThreadNotice();if(repository!=='local/workspace'){const target=scope(),imported=KiCadReviewComments.threadAnnotations(result,target,{repository:options.pullRepository||repository}),prefix=result.url,complete=!(result.warnings||[]).some(w=>/truncat|pagination|incomplete|omitted|missing|not included/i.test(w));remoteNotes=KiCadReviewComments.mergeAnnotations(remoteNotes.filter(note=>!complete||note.anchor?.repository!==target.repository||note.anchor?.ref!==target.ref||note.anchor?.file!==target.file||note.github?.url!==prefix&&!note.github?.url?.startsWith(prefix+'#')),imported); }reviewThreadStates.remember(providerStateScope(),result);if(!background&&!refresh)setCommentCategory(kind,false);if(!background)renderConversations();renderComments();draw();if(!background)threadStatus.textContent=[`${result.comments.length} comments loaded.`,...(result.warnings||[])].join(' ');return result;}catch(error){if(!background&&ticket===threadTicket){threadStatus.classList.toggle('error',true);threadStatus.textContent=error.message;showThreadNotice(refresh?'Couldn’t refresh this thread.':singleReviewIssue?`Couldn’t open review issue #${number}.`:'Couldn’t load this thread.',error.message);}return false;}finally{if(!background&&ticket===threadTicket)threadLoad.disabled=false;}}
    let inlineToken=null,inlineIndex=-1,pasteGeneration=0,pasteBusy=false,pastePreviewUrl=null;
    function releasePastePreview(){if(pastePreviewUrl){root.URL?.revokeObjectURL?.(pastePreviewUrl);pastePreviewUrl=null;}}
    function closeInlineMentions(){inlineMentions.hidden=true;inlineToken=null;inlineIndex=-1;$('commentText').setAttribute('aria-expanded','false');$('commentText').removeAttribute?.('aria-activedescendant');}
    function chooseInlineMention(login){const box=$('commentText'),active=root.KiCadCommentCompose.autocompleteAt(box.value,box.selectionStart??box.value.length);if(!active||JSON.stringify(active)!==JSON.stringify(inlineToken)){closeInlineMentions();return;}const edit=inlineToken?.kind==='tag'?root.KiCadCommentCompose.insertTag(box.value,box.selectionStart??box.value.length,login):root.KiCadCommentCompose?.insertMention(box.value,box.selectionStart??box.value.length,login);if(!edit)return;box.value=edit.text;box.setSelectionRange?.(edit.cursor,edit.cursor);closeInlineMentions();box.focus();$('editorTitle').value=root.KiCadCommentCompose.titleFromText(box.value);}
    function showInlineMentions(users){inlineMentions.replaceChildren();inlineIndex=-1;if(!inlineToken)return;const tag=inlineToken.kind==='tag',rows=tag?commentTagSuggestions(inlineToken):root.KiCadCommentCompose.rankSuggestions([...knownCommentPeople.values(),...users],inlineToken.query,'mention');inlineMentions.setAttribute('aria-label',tag?'Tag suggestions':'People suggestions');for(const [i,person]of rows.entries()){const value=tag?person.name:person.login,row=button(`${tag?'#':'@'}${value}${!tag&&person.name?' · '+person.name:''}`,()=>chooseInlineMention(value));row.id='inlineMentionOption'+i;row.setAttribute('role','option');row.setAttribute('aria-selected','false');row.onpointerdown=event=>event.preventDefault();inlineMentions.append(row);}inlineMentions.hidden=!inlineMentions.children.length;$('commentText').setAttribute('aria-expanded',String(!inlineMentions.hidden));}
    function suggestInlineComment(){const box=$('commentText');$('editorTitle').value=root.KiCadCommentCompose?.titleFromText(box.value)||'';inlineToken=root.KiCadCommentCompose?.autocompleteAt(box.value,box.selectionStart??box.value.length);mentionGeneration++;clearTimeout(mentionTimer);if(!inlineToken){closeInlineMentions();return;}showInlineMentions([]);if(inlineToken.kind==='tag')return;mentionQuery.value=inlineToken.query;mentionSource.value='repository';const text=box.value,cursor=box.selectionStart;mentionTimer=setTimeout(()=>{if(box.value===text&&box.selectionStart===cursor)void lookupMentions();},200);}
    $('commentText').addEventListener('input',suggestInlineComment);$('commentText').addEventListener('click',suggestInlineComment);$('commentText').addEventListener('keyup',event=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(event.key))suggestInlineComment();});
    $('commentText').addEventListener('keydown',event=>{if(event.isComposing||event.keyCode===229||inlineMentions.hidden)return;if(['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();event.stopPropagation();const size=inlineMentions.children.length;inlineIndex=inlineIndex<0?(event.key==='ArrowDown'?0:size-1):(inlineIndex+(event.key==='ArrowDown'?1:-1)+size)%size;for(const [i,row]of [...inlineMentions.children].entries())row.setAttribute('aria-selected',String(i===inlineIndex));$('commentText').setAttribute('aria-activedescendant',inlineMentions.children[inlineIndex].id);}else if(['Enter','Tab'].includes(event.key)&&inlineIndex>=0){event.preventDefault();event.stopPropagation();inlineMentions.children[inlineIndex].click();}else if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeInlineMentions();}});
    $('commentText').addEventListener('paste',async event=>{const clipboard=event.clipboardData,compose=root.KiCadCommentCompose;
      const image=compose.clipboardImage(clipboard);if(!image||!editor)return;event.preventDefault();
      if(compose.insertClipboardText($('commentText'),clipboard)){suggestInlineComment();refreshEditorMetadata();}
      const ticket=++pasteGeneration,draft=editor;pasteBusy=true;releasePastePreview();try{pastePreviewUrl=root.URL?.createObjectURL?.(image)||null;}catch{}capturePreview();$('captureStatus').textContent='Preparing pasted screenshot…';try{const capture=await root.KiCadCommentCompose.normalizeCapture(image);if(ticket!==pasteGeneration||editor!==draft)return;editor.capture=capture;delete editor.attachments;releasePastePreview();capturePreview();}catch(error){if(ticket===pasteGeneration&&editor===draft){releasePastePreview();capturePreview();commentStatus(error.message,true);}}finally{if(ticket===pasteGeneration)pasteBusy=false;}});
    function colorCommentControls(){for(const [id,prefix]of [['editorThreadType','type'],['commentSeverity','severity'],['commentState','state']])$(id).className='comment-choice '+prefix+'-'+$(id).value;}
    $('commentSeverity').onchange=$('commentState').onchange=colorCommentControls;
    const connectionsHeading=$("netMembers").querySelector?.('h3');connectionsHeading?.remove();$("netMembers").append(collapsible("Connections",[$("netMemberList")],true,'property:connections'));
    const panelSpaceStatus=make('span');panelSpaceStatus.id='panelSpaceStatus';panelSpaceStatus.className='hint';panelSpaceStatus.hidden=true;$("selectionStatus").parentElement?.append(panelSpaceStatus);
    const reviewFooter=$("selectionStatus").parentElement;
    if(reviewFooter){
      const statusHideBtn=button('Hide ▾',()=>setFooterStatusHidden(true,true),'status-hide-btn');
      statusHideBtn.title='Hide bottom status bar and rendering notes';
      reviewFooter.append(statusHideBtn);
      const statusRestoreBtn=button('Status ▴',()=>setFooterStatusHidden(false,true),'status-restore-pill');
      statusRestoreBtn.id='statusRestorePill';statusRestoreBtn.title='Show bottom status bar';statusRestoreBtn.hidden=true;
      $('drawingHost')?.append(statusRestoreBtn);
      const footerHiddenKey='pocket-kivi:2d-status-hidden:v1';
      function setFooterStatusHidden(hidden,persist=true){
        const hide=Boolean(hidden);
        reviewFooter.hidden=hide;
        const diag=$('diagnostics');
        if(diag){if(hide){diag.open=false;diag.dataset.hiddenByStatus='1';diag.hidden=true;}else if(diag.dataset.hiddenByStatus==='1'){delete diag.dataset.hiddenByStatus;options.updateDiagnostics?.();}}
        statusRestoreBtn.hidden=!hide;
        if(persist){try{localStorage.setItem(footerHiddenKey,hide?'1':'0');}catch{}}
        requestAnimationFrame(()=>{try{draw();}catch{}});
      }
      try{if(localStorage.getItem(footerHiddenKey)==='1')setFooterStatusHidden(true,false);}catch{}
      resizeCleanups.push(()=>{statusHideBtn.remove();statusRestoreBtn.remove();});
    }
    for(const id of ["propertiesButton","commentsButton"]){$(id).setAttribute("aria-controls",id==="propertiesButton"?"designInspector":"commentsSidebar");}
    function showCommentTab(tab){commentTab=tab;addPane.hidden=tab!=="add";viewPane.hidden=tab!=="view";if(tab==='add'){$('commentsPane').classList.remove('chat-active');commentsSidebar.classList.remove('chat-active');}for(const [node,name]of [[addTab,"add"],[viewTab,"view"]]){node.setAttribute("aria-selected",String(tab===name));node.tabIndex=tab===name?0:-1;}}
    commentTabs.addEventListener("keydown",event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const tab=event.key==="Home"?"add":event.key==="End"?"view":commentTab==="add"?"view":"add";showCommentTab(tab);(tab==="add"?addTab:viewTab).focus();});showCommentTab("view");
    const paneNames={navigator:'Explorer',properties:'Properties',comments:'Comments'};
    const paneIds={navigator:'designNavigator',properties:'designInspector',comments:'commentsSidebar'};
    function cancelAutoHide(name){clearTimeout(hideTimers.get(name));hideTimers.delete(name);}
    let sidebarLayoutWidth=0;
    function layoutSidebars(){
      if(rightDockApi){
        workspaceElement.classList.toggle('docked-sidebars',true);
        workspaceElement.classList.toggle('sidebar-overlays',false);
        workspaceElement.classList.toggle('two-sidebars',false);
        rightDockApi.syncVisibility?.();
        panelSpaceStatus.hidden=true;
        return;
      }
      const width=workspaceElement.getBoundingClientRect().width||root.innerWidth||800;
      const height=workspaceElement.getBoundingClientRect().height||600;
      if(width<900&&sidebarLayoutWidth>=900){
        for(const name of Object.keys(sidebarState))if(!pinnedSidebars.has(name)&&!(name==='comments'&&commentsFloating)){cancelAutoHide(name);sidebarState[name]=false;}
      }
      sidebarLayoutWidth=width;
      const rightPinned=['properties','comments'].filter(name=>sidebarState[name]&&pinnedSidebars.has(name)&&!(name==='comments'&&commentsFloating));
      const leftPinned=sidebarState.navigator&&pinnedSidebars.has('navigator');
      const requestedLeft=leftPinned?sidebarWidths.navigator:0,requestedRight=Math.max(0,...rightPinned.map(name=>sidebarWidths[name]));
    const flushChrome=Boolean(document.body?.hasAttribute?.('data-workspace-chrome')&&!document.body.classList.contains('phone-sidebars-visible')&&(width>=600));
      // Pinned panes share the right dock; preserve at least 35% for the drawing.
      const available=Math.max(0,width-(flushChrome?42:88)),requested=requestedLeft+requestedRight;
      const scale=requested?Math.min(1,available*.65/requested):1;
      const leftWidth=Math.round(requestedLeft*scale),rightWidth=Math.round(requestedRight*scale);
      workspaceElement.classList.toggle('docked-sidebars',true);
      workspaceElement.classList.toggle('sidebar-overlays',false);workspaceElement.classList.toggle('two-sidebars',false);
      workspaceElement.style.setProperty('--pinned-left-width',leftWidth+'px');workspaceElement.style.setProperty('--pinned-right-width',rightWidth+'px');
      for(const [name,id,buttonId]of [['properties','designInspector','propertiesButton'],['comments','commentsSidebar','commentsButton'],['navigator','designNavigator','partsButton']]){
        const panel=$(id),visible=sidebarState[name],pinned=pinnedSidebars.has(name);
        panel.hidden=!visible;panel.classList.toggle('pinned-sidebar',pinned);panel.classList.toggle('auto-hide-sidebar',!pinned);
        $(buttonId).setAttribute('aria-pressed',String(visible));$(buttonId).setAttribute('aria-expanded',String(visible));
        const dock=dockButtons.get(name);if(dock){dock.setAttribute('aria-expanded',String(visible));dock.setAttribute('aria-pressed',String(visible));dock.title='Open '+paneNames[name]+(pinned?' (pinned)':' (auto-hide)');}
        const pin=$('pin'+name[0].toUpperCase()+name.slice(1));if(pin){pin.setAttribute('aria-pressed',String(pinned));const label=pin.querySelector('.button-label');if(label)label.textContent=pinned?'Unpin':'Pin';else pin.textContent=pinned?'Unpin':'Pin';pin.setAttribute('aria-label',(pinned?'Unpin ':'Pin ')+paneNames[name]+' pane');pin.title=pinned?'Unpin to auto-hide this pane':'Pin this pane open';root.KiCadUIIcons?.decorate?.(pin);}
        if(!visible)continue;if(name==='comments'&&commentsFloating)continue;
        let panelWidth=Math.min(sidebarWidths[name],Math.max(120,width-(flushChrome?42:88))),top=0,panelHeight=height;
        if(pinned){panelWidth=name==='navigator'?leftWidth:rightWidth;if(name!=='navigator'){const index=rightPinned.indexOf(name);panelHeight=height/rightPinned.length;top=index*panelHeight;}}
        panel.style.width=panelWidth+'px';panel.style.flexBasis=panelWidth+'px';panel.style.height=panelHeight+'px';panel.style.top=top+'px';panel.style.bottom='auto';
        panel.style.left=name==='navigator'?(flushChrome?'0px':'24px'):'auto';panel.style.right=name==='navigator'?'auto':(flushChrome?'var(--tool-strip-width,42px)':'calc(var(--tool-strip-width,40px) + 24px)');
      }
      panelSpaceStatus.hidden=true;$("commentsPane").hidden=commentsSidebar.hidden;
    }
    function activatePane(name){for(const other of Object.keys(sidebarState))if(other!==name&&!pinnedSidebars.has(other)&&!(other==='comments'&&commentsFloating))hideSidebar(other);}
    let bomDirty=true;
    function showNavigator(open=true){if(rightDockApi){rightDockApi.syncNavigator?.(open,navigatorTab);if(open&&navigatorTab==='bom'&&bomDirty)renderBom(true);return;}if(open)activatePane('navigator');cancelAutoHide('navigator');sidebarState.navigator=open;if(open)activeSidebar='navigator';layoutSidebars();if(open&&navigatorTab==='bom'&&bomDirty)renderBom(true);}
    function hideSidebar(name){if(rightDockApi){if(name==='navigator')rightDockApi.syncNavigator?.(false);else rightDockApi.hide?.(name==='properties'?'inspect':name);return;}cancelAutoHide(name);sidebarState[name]=false;if(activeSidebar===name)activeSidebar=Object.keys(sidebarState).find(key=>sidebarState[key])||'properties';layoutSidebars();}
    function hideInspector(){hideSidebar('properties');hideSidebar('comments');}
    let crossSelectionDepth=0;
    function withCrossSelection(update){crossSelectionDepth++;try{return update();}finally{crossSelectionDepth--;}}
    function inspector(pane,tab,explicit=false){if((!commentingEnabled||reviewPanesHidden())&&pane!=='properties')return;if(pane!=='properties')closeLocatedComment();if(rightDockApi){if(pane==='properties'&&!explicit&&traceImpedanceVisible())return;if(pane==='properties'&&!explicit&&(rightDockApi.allowsAutomaticInspection?.()??rightDockApi.isOpen?.())===false)return;restoreFocusView();const isComments=pane!=='properties';sidebarState.comments=isComments;sidebarState.properties=!isComments;if(tab)showCommentTab(tab);if(pane==='github'){showCommentTab('view');commentSettings.hidden=false;collaborationGroup.open=true;}rightDockApi.activate(isComments?'comments':'inspect');if(isComments){annotationSync?.visibilityChanged();if(commentTab==='view'&&remoteAvailable&&!loadedThread&&!conversationLoaded&&!browseConversations.disabled)void loadConversations(false);}return;}if(pane==='properties'&&crossSelectionDepth&&!pinnedSidebars.has('properties'))return;restoreFocusView();const name=pane==='properties'?'properties':'comments';activatePane(name);cancelAutoHide(name);sidebarState[name]=true;activeSidebar=name;if(tab)showCommentTab(tab);if(pane==='github'){showCommentTab('view');commentSettings.hidden=false;collaborationGroup.open=true;}layoutSidebars();if(name==='comments')annotationSync?.visibilityChanged();if(name==='comments'&&commentTab==='view'&&remoteAvailable&&!loadedThread&&!conversationLoaded&&!browseConversations.disabled){void loadConversations(false);}}
    function autoHide(name){
      if(dockDisposed||rightDockApi)return;cancelAutoHide(name);if(pinnedSidebars.has(name)||name==='comments'&&commentsFloating)return;
      hideTimers.set(name,setTimeout(()=>{hideTimers.delete(name);const panel=$(paneIds[name]);if(!rightDockApi&&!pinnedSidebars.has(name)&&!hoveredSidebars.has(name)&&!draggingSidebars.has(name)&&!panel.contains(document.activeElement))hideSidebar(name);},350));
    }
    function revealDock(name){
      cancelAutoHide(name);if(!pinnedSidebars.has(name))for(const other of Object.keys(sidebarState))if(other!==name&&!pinnedSidebars.has(other)&&!(other==='comments'&&commentsFloating))hideSidebar(other);
      if(name==='navigator')showNavigator();else inspector(name);
    }
    for(const [edge,names]of [['left',['navigator']],['right',['properties','comments']]]){
      const rail=make('nav');rail.className='sidebar-dock '+edge;rail.setAttribute('aria-label',edge==='left'?'Explorer dock':'Inspection dock');workspaceElement.append(rail);
      for(const name of names){
        const tab=button(paneNames[name],()=>{if(hoverPreview.delete(name)){revealDock(name);return;}if(sidebarState[name])hideSidebar(name);else revealDock(name);});tab.id='dock'+name[0].toUpperCase()+name.slice(1);tab.className='dock-tab';tab.setAttribute('aria-controls',paneIds[name]);tab.setAttribute('aria-expanded','false');dockButtons.set(name,tab);rail.append(tab);
        tab.addEventListener('pointerenter',event=>{if(event.pointerType&&event.pointerType!=='mouse')return;if(!sidebarState[name])hoverPreview.add(name);hoveredSidebars.add(name);revealDock(name);});tab.addEventListener('pointerleave',event=>{if(event.pointerType&&event.pointerType!=='mouse')return;hoverPreview.delete(name);hoveredSidebars.delete(name);autoHide(name);});tab.addEventListener('focus',()=>cancelAutoHide(name));tab.addEventListener('blur',()=>autoHide(name));
        const panel=$(paneIds[name]),header=panel.querySelector(name==='navigator'?'.panel-heading':'.sidebar-heading');
        const pin=button('Pin',()=>{if(pinnedSidebars.has(name))pinnedSidebars.delete(name);else pinnedSidebars.add(name);cancelAutoHide(name);layoutSidebars();});pin.id='pin'+name[0].toUpperCase()+name.slice(1);pin.className='icon-only';pin.setAttribute('data-icon','pin');pin.setAttribute('aria-label','Pin '+paneNames[name]+' pane');pin.setAttribute('aria-pressed','false');header?.insertBefore(pin,header.children[header.children.length-1]);
        const close=name==='navigator'?$('closeNavigator'):name==='properties'?$('closeInspector'):closeComments;close.textContent=edge==='left'?'‹':'›';close.setAttribute('data-icon',edge==='left'?'back':'forward');close.title='Collapse '+paneNames[name]+' to the side';close.setAttribute('aria-label','Collapse '+paneNames[name]+' pane to the side');
        panel.addEventListener('pointerenter',event=>{if(event.pointerType&&event.pointerType!=='mouse')return;hoveredSidebars.add(name);cancelAutoHide(name);});panel.addEventListener('pointerleave',event=>{if(event.pointerType&&event.pointerType!=='mouse')return;hoverPreview.delete(name);hoveredSidebars.delete(name);autoHide(name);});panel.addEventListener('pointerdown',()=>cancelAutoHide(name));panel.addEventListener('wheel',()=>cancelAutoHide(name),{passive:true});panel.addEventListener('scroll',()=>cancelAutoHide(name),true);panel.addEventListener('focusin',()=>cancelAutoHide(name));panel.addEventListener('focusout',()=>autoHide(name));
      }
    }
    const hideUnpinned=event=>{if(rightDockApi)return;if($('commentPins').contains(event.target))return;if(Object.values(paneIds).some(id=>$(id).contains(event.target))||[...dockButtons.values()].some(tab=>tab.contains(event.target)))return;for(const name of Object.keys(sidebarState))if(!pinnedSidebars.has(name)&&!(name==='comments'&&commentsFloating))hideSidebar(name);};
    $('drawingHost').addEventListener('pointerdown',hideUnpinned);resizeCleanups.push(()=>{dockDisposed=true;for(const name of hideTimers.keys())cancelAutoHide(name);$('drawingHost').removeEventListener('pointerdown',hideUnpinned);});
    function resizeSidebar(name,panel,edge){
      const handle=make("div");handle.className="sidebar-resizer "+edge;handle.tabIndex=0;handle.setAttribute("role","separator");handle.setAttribute("aria-orientation","vertical");handle.setAttribute("aria-label",`Resize ${name} sidebar`);handle.setAttribute("aria-valuemin","220");handle.setAttribute("aria-valuemax","560");panel.append(handle);
      const unifiedComments=()=>name==='comments'&&Boolean(rightDockApi);
      const currentWidth=()=>unifiedComments()?(propertiesSidebar.getBoundingClientRect().width||sidebarWidths[name]):sidebarWidths[name];
      const widthLimit=()=>{
        const width=workspaceElement.getBoundingClientRect().width;
        const pinned=name==='comments'&&(unifiedComments()?propertiesSidebar.getAttribute('data-dock-floating')==='false':pinnedSidebars.has(name));
        if(pinned&&root.innerWidth>700)return Math.max(220,Math.min(920,Math.floor(root.innerWidth*.65),width-32));
        return Math.max(220,Math.min(560,width-32));
      };
      const setWidth=(value,initial=false)=>{
        const max=widthLimit();
        sidebarWidths[name]=Math.round(Math.max(220,Math.min(max,value)));
        panel.style.width=panel.style.flexBasis=sidebarWidths[name]+"px";
        if(!initial&&unifiedComments()){
          const widen=$('commentPanelWidth');
          if(widen?.getAttribute('aria-pressed')==='true')widen.click();
          propertiesSidebar.style.setProperty('--comments-resized-width',sidebarWidths[name]+'px');
        }
        handle.setAttribute("aria-valuemax",String(max));
        handle.setAttribute("aria-valuenow",String(sidebarWidths[name]));
        layoutSidebars();
      };
      setWidth(sidebarWidths[name],true);
      handle.addEventListener("focus",()=>{handle.setAttribute("aria-valuemax",String(widthLimit()));handle.setAttribute("aria-valuenow",String(Math.round(currentWidth())));});
      let drag=null;
      handle.addEventListener("pointerdown",event=>{if(event.button!==0)return;event.preventDefault();cancelAutoHide(name);draggingSidebars.add(name);drag={x:event.clientX,width:currentWidth(),id:event.pointerId};handle.setPointerCapture?.(event.pointerId);handle.classList.toggle("resizing",true);});
      handle.addEventListener("pointermove",event=>{if(drag&&event.pointerId===drag.id)setWidth(drag.width+(event.clientX-drag.x)*(edge==="left"?-1:1));});
      const stop=()=>{drag=null;draggingSidebars.delete(name);handle.classList.toggle("resizing",false);};for(const type of ["pointerup","pointercancel","lostpointercapture"])handle.addEventListener(type,stop);
      handle.addEventListener("keydown",event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();event.stopPropagation();setWidth(event.key==="Home"?220:event.key==="End"?widthLimit():currentWidth()+(event.key==="ArrowLeft"?-1:1)*(edge==="left"?-1:1)*(event.shiftKey?40:10));});resizeCleanups.push(stop);
    }
    resizeSidebar("properties",propertiesSidebar,"left");resizeSidebar("comments",commentsSidebar,"left");resizeSidebar("navigator",$("designNavigator"),"right");
    const sidebarObserver=root.ResizeObserver?new root.ResizeObserver(layoutSidebars):null;sidebarObserver?.observe(workspaceElement);root.addEventListener?.("resize",layoutSidebars);
    const variableResolvers=new Map(),variableAsts=new Map(),parentContexts=new Map();let lastVariableContext=null;
    function parseVariableSource(content,file){const cached=variableAsts.get(file.path);if(cached?.content===content)return cached.ast;const ast=(KiCadDesignDiff.parseMetadata||KiCadDesignDiff.parse)(content,{libraries:file.legacyLibraries});if(variableAsts.size>=256)variableAsts.delete(variableAsts.keys().next().value);variableAsts.set(file.path,{content,ast});return ast;}
    function variableResolver(path){
      const instancePath=options.getSheetInstance?.(path),key=JSON.stringify([path,instancePath]);
      if(variableResolvers.has(key))return variableResolvers.get(key);
      const source=files.find(file=>file.path===path),sheets=model.sheets.filter(sheet=>sheet.kind==='schematic');let ast=[],warning='';
      try{if(source)ast=parseVariableSource(source.content,source);else warning='The saved drawing is unavailable.';}catch(error){warning='Saved variable context could not be read: '+error.message;}
      const resolver=root.KiCadFileCompatibility?.textResolver(ast,{textVariables:source?.textVariables,path,sheetNumber:sheets.findIndex(sheet=>sheet.path===path)+1,sheetCount:sheets.length,sheetName:path===rootFile?'/':'/'+path.split('/').at(-1).replace(/\.(?:kicad_sch|sch)$/i,'')+'/',...(root.KiCadFileCompatibility?.textContext?.(files,path,{rootFile,instancePath,parse:parseVariableSource})||{})});
      const result={resolver,warning};if(variableResolvers.size>=8)variableResolvers.delete(variableResolvers.keys().next().value);variableResolvers.set(key,result);return result;
    }
    let variableDialog=null,variableButton=null;
    function showVariables(){
      if(pcb||!root.KiCadFileCompatibility)return;
      if(!variableDialog){variableDialog=make('dialog');variableDialog.className='variable-viewer-dialog';variableDialog.setAttribute('aria-label','Schematic variables');document.body.append(variableDialog);}
      variableDialog.replaceChildren();const heading=make('div');heading.className='variable-viewer-heading';const close=button('Close',()=>variableDialog.close());close.setAttribute('aria-label','Close variable viewer');heading.append(make('h2','Schematic variables'),close);variableDialog.append(heading);
      const sheet=make('select');sheet.setAttribute('aria-label','Variable context sheet');for(const file of model.sheets.filter(item=>item.kind==='schematic')){const option=make('option',file.label+' · '+file.path);option.value=file.path;sheet.append(option);}sheet.value=currentFile();
      const search=make('input');search.type='search';search.placeholder='Search variables, values or source';search.setAttribute('aria-label','Search schematic variables');const controls=make('div');controls.className='variable-viewer-controls';controls.append(sheet,search);variableDialog.append(controls);
      variableDialog.append(make('p','Values are resolved from saved project, drawing and selected-object fields. Missing and circular variables remain marked. This viewer does not read operating-system environment variables.'));
      const status=make('p');status.className='hint';status.setAttribute('role','status');const holder=make('div');holder.className='variable-viewer-table';variableDialog.append(status,holder);
      const render=()=>{holder.replaceChildren();const context=variableResolver(sheet.value),local=selected?.path===sheet.value?selected.properties:{},rows=context.resolver?.list(local,{includeShadowed:true})||[],query=search.value.trim().toLowerCase(),matches=rows.filter(row=>[row.name,row.value,row.raw,row.source,row.status].join(' ').toLowerCase().includes(query));
        status.textContent=context.warning||`${matches.length} of ${rows.length} available variables${rows.length===512?' · first 512 shown':''}${selected?.path===sheet.value?' · selected object included':''}`;
        const table=make('table');table.className='kicad-field-table';table.setAttribute('aria-label','Saved variable names, resolved values and sources');const head=make('tr');for(const name of ['Variable','Value','Source','Saved value'])head.append(make('th',name));const thead=make('thead');thead.append(head);table.append(thead);const body=make('tbody');
        for(const row of matches){const tr=make('tr'),value=make('td',row.value||'(empty)');if(row.status==='unresolved'){value.append(make('small','Unresolved · '+row.unresolved.join(', ')));value.className='variable-unresolved';}tr.append(make('th','${'+row.name+'}'),value,make('td',row.source+(row.shadowed?' (shadowed)':'')),make('td',row.raw||'(empty)'));body.append(tr);}table.append(body);holder.append(table);if(!matches.length)holder.append(make('p',query?'No matching variables.':'No saved variables are available in this context.'));
      };sheet.onchange=render;search.oninput=render;render();if(!variableDialog.open)variableDialog.showModal();
    }
    if(!pcb&&root.KiCadFileCompatibility){variableButton=button('Variables',showVariables);variableButton.id='schematicVariablesButton';variableButton.title='Inspect resolved project, sheet and component variables';variableButton.setAttribute('aria-label','Open schematic variable viewer');variableButton.setAttribute('data-icon','inspect');$('propertiesButton')?.insertAdjacentElement('afterend',variableButton);}
    const propertySearch=make('input');propertySearch.id='propertySearch';propertySearch.type='search';propertySearch.placeholder='Search names, values, connections…';propertySearch.setAttribute('aria-label','Search selected properties');propertySearch.disabled=true;
    const propertySearchStatus=make('p');propertySearchStatus.id='propertySearchStatus';propertySearchStatus.className='hint';propertySearchStatus.setAttribute('role','status');propertySearchStatus.hidden=true;
    const propertySearchBar=make('div');propertySearchBar.className='property-searchbar';propertySearchBar.append(propertySearch,propertySearchStatus);$('propertiesPane').insertBefore(propertySearchBar,$('propertyList'));
    const propertyOpenState=new WeakMap();
    function filterProperties(){
      const query=propertySearch.value.trim().toLowerCase();propertySearch.disabled=!selected&&!selectedNet;let matches=0;
      for(const section of $('propertyList').children){const heading=section.children[0]?.textContent||'',headingMatch=Boolean(query&&heading.toLowerCase().includes(query));let found=!query||headingMatch;
        const dl=section.querySelector('dl');if(dl){const fields=[...dl.children];for(let i=0;i<fields.length;i+=2){const key=fields[i],value=fields[i+1];if(!value)continue;const visible=!query||headingMatch||(key.textContent+' '+value.textContent).toLowerCase().includes(query);key.hidden=value.hidden=!visible;if(visible){found=true;matches++;}}}else{found=!query||section.textContent.toLowerCase().includes(query);if(found)matches++;}
        section.hidden=!found;if(section.tagName==='DETAILS'){if(query){if(!propertyOpenState.has(section))propertyOpenState.set(section,section.open);if(found)section.open=true;}else if(propertyOpenState.has(section)){section.open=propertyOpenState.get(section);propertyOpenState.delete(section);}}
      }
      for(const row of $('netMemberList').children){const visible=!query||row.textContent.toLowerCase().includes(query);row.hidden=!visible;if(visible&&selectedNet)matches++;}
      $('netMembers').hidden=!selectedNet||![...$('netMemberList').children].some(row=>!row.hidden);propertySearchStatus.hidden=!query;propertySearchStatus.textContent=matches?`${matches} matching fields or connections`:'No matching properties or connections.';
    }
    propertySearch.oninput=filterProperties;
    function propertySection(title,entries,collapsed=false){
      const values=Object.entries(entries).filter(([,value])=>value!==undefined&&value!==null);if(!values.length)return;
      const dl=make("dl");
      for(const [key,value]of values){const dd=make("dd",String(value)===""?"(empty)":value);dd.title=String(value);dl.append(make("dt",key),dd);}
      const section=collapsible(title,[dl],!collapsed,"property:"+title);section.className="property-group sidebar-section";
      $("propertyList").append(section);
    }
    function iconFor(kind){return kind==="pad"||kind==="pin"?"pin":kind==="segment"||kind==="arc"?"track":kind==="sheet"?"sheet":"parts";}
    function setSelectionIcon(kind){if(root.KiCadUIIcons)$("selectionIcon").replaceChildren(root.KiCadUIIcons.icon(kind));}
    const lookupObjectNets=objectNetLookup();
    function netsForObject(object){return lookupObjectNets(netModel,object);}
    function commentOnField(surface,field,value,object=selected,references){
      try{const at=KiCadReviewComments.normalizeAnchor({...anchor(object?.position,object),reviewTarget:{surface,field,value:String(value),...(references?{references}:{})}});editComment(null,at);}catch(error){commentStatus(error.message,true);inspector('comments');}
    }
    function fieldCommentButton(surface,field,value,object,references){
      const action=button('',()=>commentOnField(surface,field,value,object,references));action.hidden=!commentingEnabled||Boolean(options.bomCompanion);action.className='icon-only field-comment-action';action.setAttribute('data-icon','comment-add');action.title='Comment on '+field;action.setAttribute('aria-label','Comment on '+field);if(root.KiCadUIIcons)action.append(root.KiCadUIIcons.icon('comment-add'));else action.textContent='+';return action;
    }
    function nativePropertyTable(entries,provenance={}){
      const table=make('table');table.className='kicad-field-table';table.setAttribute('aria-label','KiCad fields and values');
      const head=make('thead'),labels=make('tr');labels.append(make('th','Field'),make('th','Value'));head.append(labels);table.append(head);
      const priority=['Reference','Value','Footprint','Datasheet','Description','Net','Code','File'];
      const fields=Object.entries(entries).filter(([,v])=>v!==undefined&&v!==null);
      fields.sort(([a],[b])=>{const rank=key=>{const index=priority.indexOf(key);return index<0?priority.length:index;};return rank(a)-rank(b);});
      const body=make('tbody');for(const [key,value]of fields.slice(0,256)){const row=make('tr');const cell=make('td'),comment=fieldCommentButton('property',key,String(value),selected);cell.append(make('span',String(value)),comment);const detail=provenance[key];if(detail){const badge=make('small',(detail.status==='unresolved'?'Unresolved expression':detail.fromExpression?'Text expression':'Variable')+(detail.variables.length?' · '+detail.variables.map(item=>item.name).join(', '):''));badge.className='property-variable-source';badge.title='Saved expression: '+detail.raw+'\n'+detail.variables.map(item=>item.name+' — '+item.source).join('\n');cell.append(badge);}row.append(make('th',key),cell);body.append(row);}table.append(body);$('propertyList').append(table);
    }
    // A sheet switch can render an empty selection before selecting its target net.
    // Preserve the inspector once around that transaction, including nested redraws.
    let propertyUpdateDepth=0;
    function keepPropertiesView(update){
      const outer=propertyUpdateDepth++===0,pane=$('propertiesPane'),active=document.activeElement;
      const snapshot=outer?{top:pane.scrollTop,left:pane.scrollLeft,focusPath:active&&propertiesSidebar.contains(active)?active.getAttribute?.("data-sheet-path"):null}:null;
      if(outer&&!propertySearch.value.trim())for(const section of [...$('propertyList').children,...$('netMembers').children])if(section.tagName==='DETAILS'&&section.getAttribute('data-section-key'))sectionState.set(section.getAttribute('data-section-key'),section.open);
      try{return update();}finally{
        propertyUpdateDepth--;
        if(snapshot){
          if(snapshot.focusPath&&!propertiesSidebar.contains(active)){
            for(const section of $('propertyList').children){const target=[...section.children].find(row=>row.getAttribute?.('data-sheet-path')===snapshot.focusPath);if(target){target.focus({preventScroll:true});break;}}
          }
          if(Number.isFinite(snapshot.top))pane.scrollTop=snapshot.top;
          if(Number.isFinite(snapshot.left))pane.scrollLeft=snapshot.left;
        }
      }
    }
    let busIndexCache=null;
    function segDist(pt,a,b){
      if(!pt||!a||!b)return Infinity;
      const dx=b.x-a.x,dy=b.y-a.y,len2=dx*dx+dy*dy;
      if(!len2)return Math.hypot(pt.x-a.x,pt.y-a.y);
      const t=Math.max(0,Math.min(1,((pt.x-a.x)*dx+(pt.y-a.y)*dy)/len2));
      return Math.hypot(pt.x-(a.x+t*dx),pt.y-(a.y+t*dy));
    }
    function primSegments(p){
      const pts=Array.isArray(p?.points)&&p.points.length>=2?p.points:(p?.start&&p?.end?[p.start,p.end]:null);
      if(!pts)return [];
      const out=[];
      for(let i=1;i<pts.length;i++)if(Number.isFinite(pts[i-1]?.x)&&Number.isFinite(pts[i]?.x))out.push([pts[i-1],pts[i]]);
      return out;
    }
    function sheetBusIndex(path){
      if(pcb||!path)return {groups:[],byUuid:new Map(),byPrimitive:new WeakMap()};
      const design=getCanvas()?.design;
      if(busIndexCache?.model===netModel&&busIndexCache.design===design&&busIndexCache.path===path)return busIndexCache.value;
      const prims=Array.isArray(design?.primitives)?design.primitives:[];
      const busPrims=prims.filter(p=>(p.electricalKind||p.kind)==='bus').slice(0,1024);
      const entryPrims=prims.filter(p=>(p.electricalKind||p.kind)==='bus_entry').slice(0,1024);
      const busSegs=busPrims.map(p=>primSegments(p));
      const parent=busPrims.map((_,i)=>i);
      const find=i=>{while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i];}return i;};
      const union=(a,b)=>{a=find(a);b=find(b);if(a!==b)parent[b]=a;};
      for(let i=0;i<busPrims.length;i++){
        for(let j=i+1;j<busPrims.length;j++){
          let touch=false;
          for(const [a0,a1]of busSegs[i]){
            for(const [b0,b1]of busSegs[j]){
              if(segDist(a0,b0,b1)<=.08||segDist(a1,b0,b1)<=.08||segDist(b0,a0,a1)<=.08||segDist(b1,a0,a1)<=.08){touch=true;break;}
            }
            if(touch)break;
          }
          if(touch)union(i,j);
        }
      }
      const islands=new Map();
      for(let i=0;i<busPrims.length;i++){
        const rootIdx=find(i);
        if(!islands.has(rootIdx))islands.set(rootIdx,{prims:[busPrims[i]],segs:[...busSegs[i]],entries:[],labels:[],parsed:[],tappedNets:new Set()});
        else{const isl=islands.get(rootIdx);isl.prims.push(busPrims[i]);isl.segs.push(...busSegs[i]);}
      }
      const localNets=netModel.nets.filter(n=>n.path===path&&n.kind==='schematic');
      const netTouchesPoint=(net,pt)=>{
        for(const np of net.primitives||[]){
          if(np.connectPoint&&Math.hypot(np.connectPoint.x-pt.x,np.connectPoint.y-pt.y)<=.12)return true;
          for(const [s0,s1]of primSegments(np))if(segDist(pt,s0,s1)<=.12)return true;
        }
        return false;
      };
      for(const ep of entryPrims){
        const seg=primSegments(ep)[0];if(!seg)continue;
        const [e0,e1]=seg;
        for(const isl of islands.values()){
          const hit0=isl.segs.some(([a,b])=>segDist(e0,a,b)<=.12),hit1=isl.segs.some(([a,b])=>segDist(e1,a,b)<=.12);
          if(!hit0&&!hit1)continue;
          isl.entries.push(ep);
          const tapPt=hit0&&!hit1?e1:hit1&&!hit0?e0:null;
          for(const pt of tapPt?[tapPt]:[e0,e1]){
            for(const n of localNets)if(netTouchesPoint(n,pt))isl.tappedNets.add(n);
          }
        }
      }
      const aliases=netModel.busAliases||null;
      const labelObjects=objects.filter(o=>o.path===path&&['label','global_label','hierarchical_label','sheet_pin'].includes(o.kind));
      const standalone=[];
      for(const lo of labelObjects){
        const raw=lo.properties?.Text||lo.label||'';
        const parsed=parseBusLabel(raw,aliases);
        if(!parsed)continue;
        const lPrims=lo.uuid?primitivesForUuids(prims,[lo.uuid]):[];
        const pt=lo.position||lPrims[0]?.connectPoint||lPrims[0];
        let attached=false;
        if(pt&&Number.isFinite(pt.x)&&Number.isFinite(pt.y)){
          for(const isl of islands.values()){
            if(isl.segs.some(([a,b])=>segDist(pt,a,b)<=.35)){
              isl.labels.push(lo,...lPrims);isl.parsed.push(parsed);attached=true;
            }
          }
        }
        if(!attached)standalone.push({name:parsed.busName,members:parsed.members,prims:[...lPrims],uuids:new Set([lo.uuid].filter(Boolean)),tappedNets:new Set()});
      }
      for(const p of prims){
        if(!['label','global_label','hierarchical_label','sheet-pin'].includes(p.electricalKind||p.kind))continue;
        const parsed=parseBusLabel(p.text||p.name||'',aliases);if(!parsed)continue;
        const pt=p.connectPoint||(Number.isFinite(p.x)?{x:p.x,y:p.y}:null);
        let attached=false;
        if(pt){
          for(const isl of islands.values()){
            if(isl.segs.some(([a,b])=>segDist(pt,a,b)<=.35)){
              if(!isl.labels.includes(p))isl.labels.push(p);
              if(!isl.parsed.some(item=>item.busName===parsed.busName))isl.parsed.push(parsed);
              attached=true;
            }
          }
        }
        if(!attached&&!standalone.some(s=>s.name===parsed.busName)){
          standalone.push({name:parsed.busName,members:parsed.members,prims:[p],uuids:new Set([p.uuid,p.pinUuid].filter(Boolean)),tappedNets:new Set()});
        }
      }
      const pathBusLanes=(netModel.busNets||[]).filter(lane=>lane.path===path);
      const localNetById=new Map(localNets.map(n=>[n.id,n]));
      for(const lane of pathBusLanes){
        const lanePrims=new Set(lane.primitives||[]);
        let matchedIsland=null;
        for(const isl of islands.values()){
          if(isl.prims.some(p=>lanePrims.has(p))){matchedIsland=isl;break;}
        }
        if(!matchedIsland)continue;
        matchedIsland.lanes=matchedIsland.lanes||[];
        matchedIsland.lanes.push(lane);
        if(lane.name&&!lane.name.startsWith('bus-lane:'))matchedIsland.laneNames=(matchedIsland.laneNames||new Set()).add(lane.name);
        for(const lid of lane.localNetIds||[]){const ln=localNetById.get(lid);if(ln)matchedIsland.tappedNets.add(ln);}
      }
      const groups=[],byUuid=new Map(),byPrimitive=new WeakMap();
      let ordinal=0;
      const finalizeGroup=(name,members,groupPrims,extraUuids,tapped,lanes=[])=>{
        const uniqMembers=[...new Set([...members,...lanes.map(l=>l.name).filter(n=>n&&!n.startsWith('bus-lane:')&&!n.includes('/schematic:'))])];
        const memberFold=new Set();
        for(const m of uniqMembers){
          const clean=m.replace(/^\/+/,'').toLowerCase();
          memberFold.add(clean);
          memberFold.add(clean.replace(/\./g,'_'));
          memberFold.add(clean.replace(/_/g,'.'));
        }
        const netSet=new Set(tapped);
        for(const n of localNets){
          if(parseBusLabel(n.name,aliases)&&!n.members?.some(m=>m.kind==='pin'||m.kind==='wire'))continue;
          const names=[n.name,...(n.names||[]),...(n.globalNames||[])].filter(Boolean);
          if(names.some(nm=>{const clean=nm.replace(/^\/+/,'').toLowerCase(),leaf=nm.slice(nm.lastIndexOf('/')+1).toLowerCase();return memberFold.has(clean)||memberFold.has(leaf);})){
            netSet.add(n);
          }
        }
        for(const n of netSet)if(!parseBusLabel(n.name,aliases)){const leaf=n.name.slice(n.name.lastIndexOf('/')+1);if(leaf&&!memberFold.has(leaf.toLowerCase())){uniqMembers.push(leaf);memberFold.add(leaf.toLowerCase());}}
        const uuids=new Set(extraUuids);
        const cleanPrims=[...new Set(groupPrims.filter(Boolean))];
        for(const gp of cleanPrims){if(gp.uuid)uuids.add(gp.uuid);if(gp.pinUuid)uuids.add(gp.pinUuid);}
        const busObjects=objects.filter(o=>o.path===path&&o.uuid&&uuids.has(o.uuid));
        const pos=cleanPrims[0]?.points?.[0]||cleanPrims[0]?.start||(Number.isFinite(cleanPrims[0]?.x)?{x:cleanPrims[0].x,y:cleanPrims[0].y}:busObjects[0]?.position||null);
        const grp={id:`${path}/bus:${++ordinal}:${name}`,path,kind:'bus',name,busName:name,members:uniqMembers,nets:[...netSet],lanes,primitives:cleanPrims,uuids,objects:busObjects,position:pos};
        groups.push(grp);
        for(const id of uuids)if(!byUuid.has(id))byUuid.set(id,grp);
        for(const gp of cleanPrims)if(typeof gp==='object')byPrimitive.set(gp,grp);
      };
      for(const isl of islands.values()){
        const names=isl.parsed.map(p=>p.busName);
        const members=isl.parsed.flatMap(p=>p.members);
        const fallbackName=names[0]||(isl.tappedNets.size?`Bus (${[...isl.tappedNets].slice(0,3).map(netDisplayName).join(', ')}${isl.tappedNets.size>3?'…':''})`:`Bus #${ordinal+1}`);
        const primList=[...isl.prims,...isl.entries,...isl.labels.filter(x=>x&&!x.properties)];
        const uuids=isl.labels.filter(x=>x?.uuid).map(x=>x.uuid);
        finalizeGroup(fallbackName,members,primList,uuids,isl.tappedNets,isl.lanes||[]);
      }
      for(const st of standalone)finalizeGroup(st.name,st.members,st.prims,st.uuids,st.tappedNets,[]);
      const value={groups,byUuid,byPrimitive};
      busIndexCache={model:netModel,design,path,value};
      return value;
    }
    function selectBus(busGroup,multi=false){
      if(!busGroup)return false;
      selectedPin=null;selected=null;nativePick=null;followedNet=null;activeConnection=null;connectionCursor=-1;
      if(!multi){pinnedNets.clear();pinnedClasses.clear();highlightObjects=[];selectedNet=null;}
      selectedBus=busGroup;
      $('selectionStatus').textContent=`${busGroup.name} · bus (${busGroup.members.length} signals, ${busGroup.nets.length} wired on sheet)`;
      updateHighlights();properties();renderNets();renderObjects();
      if(!root.KiCadAndroidRuntime)inspector('properties');
      return true;
    }
    function properties(){return keepPropertiesView(renderProperties);}
    function renderProperties() {
      const terminal=selectedPin||(selected?.kind==='pad'?{reference:selected.reference,pinNumber:selected.properties.Number,primitives:(getCanvas()?.primitives||[]).filter(p=>p.uuid===selected.uuid)}:null);
      const terminalReference=terminal?.reference||selected?.reference||selected?.label||'',terminalName=terminal&&terminal.pinNumber!=null?terminalReference+'.'+terminal.pinNumber:null;
      const activeBus=!pcb?(selectedBus?.path===currentFile()?selectedBus:(selected?.uuid?sheetBusIndex(selected.path).byUuid.get(selected.uuid):null)):null;
      try {
      $("propertyList").replaceChildren();$("selectionSummary").replaceChildren();$("netMemberList").replaceChildren();$("netMembers").hidden=true;$("selectObjectNet").hidden=true;
      $("selectedName").textContent=activeBus&&!selectedNet?activeBus.name:selectedNet?netDisplayName(selectedNet):terminalName||selected?.label||"Select an object";
      $("selectedKind").textContent=activeBus&&!selectedNet?`Bus · ${activeBus.path}`:selectedNet?`${selectedNet.kind==="pcb"?"PCB net":"Sheet network"} · ${selectedNet.path}`:terminalName?`${pcb?"Pad":"Pin"} ${terminal.pinNumber} of ${terminalReference} · ${selected.path}`:selected?`${selected.kind} · ${selected.path}`:"Click a component, copper item, bus or net to inspect it.";
      $("focusSelected").disabled=!selectedNet&&!selected?.position&&!activeBus?.position;$("openSelectedSheet").hidden=selected?.kind!=="sheet"||Boolean(selectedNet);$("commentSelected").disabled=false;
      setSelectionIcon(activeBus&&!selectedNet?"net":selectedNet?"net":iconFor(selected?.kind));
      const chip=(text,className="")=>{const span=make("span",text);span.className="summary-chip "+className;$("selectionSummary").append(span);};
      if(pcb){const total=root.KiCadNetModel?.selectedTrackLength?.([...highlightObjects,...(selected?[selected]:[])]);if(total&&(total.count>1||total.omitted))propertySection('Selected traces',{'Segments / arcs':total.count,'Total length':total.lengthMm.toFixed(3)+' mm',...(total.omitted?{'Length unavailable':total.omitted}: {})});}
      if(activeBus&&!selectedNet){
        chip(`${activeBus.members.length} signal${activeBus.members.length===1?'':'s'}`);
        chip(`${activeBus.nets.length} wired on sheet`);
        nativePropertyTable({"Bus":activeBus.name,"Signals":String(activeBus.members.length),"Wired on sheet":String(activeBus.nets.length),"File":activeBus.path});
        const busSection=collapsible(`Bus signals (${activeBus.members.length||activeBus.nets.length})`,[],true,'property:bus-signals');
        busSection.className='property-group sidebar-section bus-signals-section';
        if(activeBus.nets.length){
          const highlightAll=button(`Highlight all wired signals (${activeBus.nets.length})`,()=>{
            pinnedNets.clear();for(const n of activeBus.nets)if(pinnedNets.size<200)pinnedNets.set(n.id,n);
            selectedBus=activeBus;selectedNet=null;updateHighlights();renderNets();emitHighlightGroup();
          });
          highlightAll.className='bus-highlight-all-btn';
          busSection.append(highlightAll);
        }
        const signalList=make('div');signalList.className='bus-signal-list';
        const netByFold=new Map();
        for(const n of activeBus.nets){
          for(const nm of [n.name,...(n.names||[]),...(n.globalNames||[])].filter(Boolean)){
            const f=nm.replace(/^\/+/,'').toLowerCase(),leaf=nm.slice(nm.lastIndexOf('/')+1).toLowerCase();
            netByFold.set(f,n);netByFold.set(leaf,n);
            netByFold.set(f.replace(/\./g,'_'),n);netByFold.set(f.replace(/_/g,'.'),n);
          }
        }
        const laneByFold=new Map();
        for(const lane of activeBus.lanes||[]){
          const k=String(lane.name||'').replace(/^\/+/,'').toLowerCase();
          if(k){laneByFold.set(k,lane);laneByFold.set(k.replace(/\./g,'_'),lane);laneByFold.set(k.replace(/_/g,'.'),lane);}
        }
        const projectNetByFold=new Map();
        for(const n of netModel.nets){
          if(n.kind!=='schematic')continue;
          for(const nm of [n.name,...(n.names||[]),...(n.globalNames||[])].filter(Boolean)){
            const f=nm.replace(/^\/+/,'').toLowerCase(),leaf=nm.slice(nm.lastIndexOf('/')+1).toLowerCase();
            if(!projectNetByFold.has(f))projectNetByFold.set(f,n);
            if(!projectNetByFold.has(leaf))projectNetByFold.set(leaf,n);
          }
        }
        const namesToShow=activeBus.members.length?activeBus.members:activeBus.nets.map(netDisplayName);
        if(!activeBus.nets.length&&namesToShow.length){
          const resolvedAll=namesToShow.map(s=>{const k=s.replace(/^\/+/,'').toLowerCase();return projectNetByFold.get(k)||projectNetByFold.get(k.slice(k.lastIndexOf('.')+1))||null;}).filter(Boolean);
          if(resolvedAll.length){
            const highlightAll=button(`Highlight all bus signals (${resolvedAll.length})`,()=>{
              pinnedNets.clear();for(const n of resolvedAll)if(pinnedNets.size<200)pinnedNets.set(n.id,n);
              selectedBus=activeBus;selectedNet=null;updateHighlights();renderNets();emitHighlightGroup();
            });
            highlightAll.className='bus-highlight-all-btn';
            busSection.append(highlightAll);
          }
        }
        for(const sigName of namesToShow.slice(0,256)){
          const key=sigName.replace(/^\/+/,'').toLowerCase(),shortKey=key.includes('.')?key.slice(key.lastIndexOf('.')+1):key;
          const matchedNet=netByFold.get(key)||activeBus.nets.find(n=>netDisplayName(n)===sigName)||null;
          const matchedLane=laneByFold.get(key)||null;
          const remoteNet=!matchedNet?(projectNetByFold.get(key)||projectNetByFold.get(shortKey)||null):null;
          const targetNet=matchedNet||remoteNet;
          const pinCount=targetNet?targetNet.members.filter(m=>m.kind==='pin').length:0;
          const row=button('',event=>{
            if(!targetNet&&!matchedLane){notice(`${sigName} is declared in ${activeBus.name} but has no wired net found in loaded sheets.`);return;}
            const addMulti=Boolean($('multiHighlight').checked||event?.ctrlKey||event?.metaKey||event?.shiftKey);
            selectedBus=activeBus;
            if(matchedNet)selectNet(matchedNet,!scene,true,addMulti,true);
            else if(remoteNet){
              if(!addMulti){pinnedNets.clear();pinnedClasses.clear();}
              pinnedNets.set(remoteNet.id,remoteNet);selectedNet=null;updateHighlights();renderNets();emitHighlightGroup();
              notice(`Highlighted ${sigName} through bus (${remoteNet.path}). Click again or open ${remoteNet.path} to inspect.`);
            }else if(matchedLane){
              const related=netSheetMatches([matchedLane]);
              const firstRemote=[...related.values()].flat().find(n=>!n.busLane);
              if(firstRemote){if(!addMulti){pinnedNets.clear();pinnedClasses.clear();}pinnedNets.set(firstRemote.id,firstRemote);selectedNet=null;updateHighlights();renderNets();emitHighlightGroup();}
            }
          });
          const activeSel=targetNet&&(selectedNet?.id===targetNet.id||pinnedNets.has(targetNet.id));
          row.className='net-sheet-link bus-signal-row'+(matchedNet?' is-wired':remoteNet||matchedLane?' is-remote':' is-unwired')+(activeSel?' selected':'');
          row.disabled=!targetNet&&!matchedLane;
          row.title=matchedNet?`Highlight ${netDisplayName(matchedNet)} (${pinCount} pin${pinCount===1?'':'s'})`:remoteNet?`Highlight ${sigName} across bus · wired on ${remoteNet.path} (${pinCount} pin${pinCount===1?'':'s'})`:matchedLane?`Bus lane ${sigName}`:`${sigName} · declared in bus, not tapped in loaded sheets`;
          row.append(make('strong',sigName),make('small',matchedNet?` · ${pinCount} pin${pinCount===1?'':'s'}`:remoteNet?` · ${remoteNet.path.split('/').at(-1)} (${pinCount} pin${pinCount===1?'':'s'})`:matchedLane?' · bus lane':' · declared only'));
          signalList.append(row);
        }
        if(!namesToShow.length)signalList.append(make('p','No named bus member signals found on this bus segment.'));
        busSection.append(signalList);
        $('propertyList').append(busSection);
        return;
      }
      if(selectedNet){
        nativePropertyTable({"Net":netDisplayName(selectedNet),"Code":selectedNet.code,"File":selectedNet.path});
        const matchingSheets=selectedNet.kind!=="pcb"?netSheetMatches(selectedNet===followedNet?undefined:[selectedNet]):null;
        chip(selectedNet.kind==="pcb"?"Saved net ID "+selectedNet.code:"Active-sheet connectivity");
        chip(`${selectedNet.stats.pads||selectedNet.members.filter(m=>m.kind==="pin").length} ${selectedNet.kind==="pcb"?"pads":"pins"}`);
        if(matchingSheets){const count=matchingSheets.size;chip(`${count} matching sheet${count===1?'':'s'}`);}
        propertySection("Electrical",{"Net name":netDisplayName(selectedNet),"Saved code":selectedNet.kind==="pcb"?selectedNet.code:undefined,"Scope":selectedNet.kind==="pcb"?"This PCB":"This sheet only"});
        if(selectedNet.classAssignments?.length){
          const namesFor=area=>[...new Set(selectedNet.classAssignments.filter(entry=>Boolean(entry.ruleAreaId)===area).map(entry=>entry.name))].sort().join(", ");
          propertySection("Schematic net classes",{"Rule area directives":namesFor(true),"Direct labels":namesFor(false),
            "Scope":"Sheet-local assignment evidence from saved geometry."});
        }
        const stats=selectedNet.stats;propertySection(selectedNet.kind==="pcb"?"Copper":"Wiring",selectedNet.kind==="pcb"?{"Pads":stats.pads,"Track segments":stats.tracks,"Vias":stats.vias,"Zones":stats.zones,"Routed length":stats.lengthMm.toFixed(3)+" mm"}:{"Wire length":stats.lengthMm.toFixed(3)+" mm"});
        $("netMembers").hidden=false;const members=selectedNet.members.filter(m=>m.kind==="pad"||m.kind==="pin");
        for(const member of members.slice(0,300)){const node=button("",()=>{activeConnection=member;if(member.position)focus(member.position);$("selectionStatus").textContent=`${netDisplayName(selectedNet)} · ${member.reference||"Component"} · ${member.pin||member.pad||""}`;});node.append(make("span",`${member.reference||"Component"} · ${member.kind==="pin"?"pin "+member.pin:"pad "+member.pad}`));$("netMemberList").append(node);}
        if(!members.length)$("netMemberList").append(make("p","No saved pads or pins on this network."));
        if(members.length>300)$("netMemberList").append(make("p",`First 300 of ${members.length} connections shown.`));
        if(matchingSheets){const section=make('section');section.className='property-section';section.append(make('h3','Matching sheets'));for(const [path,matches]of matchingSheets){const row=button(model.sheets.find(s=>s.path===path)?.label||path,()=>followSheet(path,matches[0]?.id));row.title=path+' · '+matches.map(netDisplayName).join(', ');row.className='net-sheet-link';row.setAttribute('data-sheet-path',path);section.append(row);}$("propertyList").append(section);}if(selectedNet.kind!=="pcb")propertySection("Connectivity limits",{"Analysis":"Saved global labels and instance-scoped sheet pins identify matching sheets. Cyclic hierarchy, implicit hidden power pins and buses are not resolved; this is not a KiCad netlist."});
        return;
      }
      if(!selected)return;
      const resolved=variableResolver(selected.path).resolver?.properties(selected.properties),fields={...(resolved?.values||selected.properties)};delete fields['Source fingerprint'];nativePropertyTable(fields,resolved?.provenance);
      const classEvidence=netModel.objectClasses?.get(selected.id)||[];
      const classNames=type=>[...new Set(classEvidence.filter(entry=>entry.type===type).map(entry=>entry.name))].sort().join(", ");
      if(selected.kind==="rule_area"&&classEvidence.length){
        propertySection("Attached directives",{"Net classes":classNames("net"),"Component classes":classNames("component")});
      }else if(selected.savedComponentClasses?.length||classEvidence.length){
        propertySection("Component classes",{"Saved names":selected.savedComponentClasses?.join(", "),"From rule areas":classNames("component"),
          "Scope":classEvidence.length?"Placement and pin anchors within this sheet.":undefined});
      }
      if(terminalName){const primitive=terminal.primitives.find(p=>['pad','pin'].includes(p.kind))||terminal.primitives[0],position=primitive?.padCenter||primitive?.start,net=terminal.primitives.map(p=>netForPrimitive(netModel,selected.path,p)).find(Boolean)||null;
        propertySection(pcb?'Selected pad':'Selected pin',{'Selection':terminalName,'Component':terminalReference,'Number':String(terminal.pinNumber),'Name':primitive?.pinName||'','Net':primitive?.netName||net&&netDisplayName(net)||'','Layer':primitive?.layer||'',...(position?{'X position':position.x.toFixed(3)+' mm','Y position':position.y.toFixed(3)+' mm'}:{})});}

      if(selected.kind==='zone'){const stats=boardAnalytics();const zone=stats?.zones?.find(z=>z.uuid&&z.uuid===selected.uuid);if(zone)propertySection('Saved zone analytics',{'Outline polygon area sum':zone.outlineAreaMm2.toFixed(3)+' mm²','Saved fill polygon area sum':zone.fillAreaMm2.toFixed(3)+' mm²','Saved fill layers':zone.layers.join(', ')||'None','Method':stats.limits});}
      const entries={...fields};delete entries["Source fingerprint"];
      const linked=netsForObject(selected);if(linked.length){entries.Net=linked.length===1?netDisplayName(linked[0]):`${linked.length} connected nets`;$("selectObjectNet").hidden=false;root.KiCadUIIcons?.label($("selectObjectNet"),linked.length===1?"Highlight net":`${linked.length} nets`);}
      if(entries.Value)chip(entries.Value);if(["symbol","footprint","pad"].includes(selected.kind))chip(selected.populated?"Fitted":"Do not populate",selected.populated?"population":"dnp");
      const copyActions=make('div');copyActions.className='property-copy-actions';copyActions.style.cssText='display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 8px';
      const copyPartBtn=button('Copy part',()=>copySelectedPart(selected));copyPartBtn.title='Copy selected part KiCad S-expression / details to clipboard (Ctrl+C)';
      const copyCircuitBtn=button('Copy circuit',()=>copySelectedCircuit());copyCircuitBtn.title='Copy selected part/highlights and connected circuit as KiCad S-expression';
      copyActions.append(copyPartBtn,copyCircuitBtn);$('propertyList').append(copyActions);
      if(root.KiCadBomManager?.inlineEditor&&['symbol','footprint'].includes(selected.kind)&&selected.reference&&!selected.reference.startsWith('#')){
        $('propertyList').append(root.KiCadBomManager.inlineEditor(selected,managementScope(),inlineMetadata,()=>bomManager?.open,root));
      }
      const used=new Set();const take=keys=>Object.fromEntries(keys.filter(k=>entries[k]!==undefined&&(used.add(k),true)).map(k=>[k,entries[k]]));
      propertySection("Identity",take(["Reference","Value","Description","Library ID","lib_id","Number","Type","Shape"]));
      propertySection("Electrical",take(["Net","Sim.Device","Sim.Pins"]));
      if(linked.length){
        const section=collapsible('Connected nets',[],true,'property:connected-nets');section.className='property-group sidebar-section';
        for(const net of linked.slice(0,100)){
          const count=net.members.filter(member=>member.kind==='pin'||member.kind==='pad').length;
          const row=button('',()=>selectNet(net,!scene));row.className='net-sheet-link';row.title=`Highlight ${netDisplayName(net)}`;row.setAttribute('aria-label',`Highlight net ${netDisplayName(net)}`);
          row.append(make('strong',netDisplayName(net)),make('small',` · ${count} ${net.kind==='pcb'?'pad':'pin'}${count===1?'':'s'}`));section.append(row);
        }
        if(linked.length>100)section.append(make('p',`First 100 of ${linked.length} connected nets shown. Search the Nets explorer for other connections.`));
        $('propertyList').append(section);
      }
      const geometry=take(["layer","Layers","Angle","width","size","drill","unit"]);if(selected.position){geometry["X position"]=selected.position.x.toFixed(3)+" mm";geometry["Y position"]=selected.position.y.toFixed(3)+" mm";}propertySection("Geometry",geometry);
      propertySection("Assembly",{...take(["DNP","Exclude from BOM","Exclude from board","Exclude from simulation","Exclude from position files"]),
        ...(selected.bomExclusions?.simulation?{"Exclude from simulation":"Yes"}:{}),
        ...(selected.bomExclusions?.position?{"Exclude from position files":"Yes"}:{}),
        ...(selected.inheritedFromSheet?{"Exclusion source":"Inherited from parent sheet"}:{}),
        "Variant":model.variants.find(item=>item.id===variant)?.name||"Saved design"});
      propertySection("Properties",Object.fromEntries(Object.keys(entries).filter(key=>!used.has(key)).sort().map(key=>[key,entries[key]])));
      propertySection("Source",{"File":selected.path,"UUID":selected.uuid},true);
      if(selected.saved){
        const section=collapsible('Saved KiCad settings',[],false,'property:saved-settings');section.className='property-group sidebar-section';
        section.append(make('p','Original file settings, including empty fields. Variant overrides appear above.'));
        const search=make('input');search.type='search';search.placeholder='Filter saved settings';search.setAttribute('aria-label','Filter saved KiCad settings');const tree=make('div');section.append(search,tree);
        const atom=value=>value&&typeof value==='object'?value.quoted!==undefined?JSON.stringify(value.quoted):value.omitted!==undefined?'['+value.omitted+' settings omitted]':'':String(value);
        const render=()=>{tree.replaceChildren();let count=0;const query=search.value.toLowerCase();
          const add=(form,parent,matched=false,depth=0)=>{if(!Array.isArray(form)||count++>12000)return;const children=form.filter(Array.isArray),summary=form.filter(v=>!Array.isArray(v)).map(atom).join(' ');if(query&&!matched&&!JSON.stringify(form).toLowerCase().includes(query))return;const ownMatch=matched||summary.toLowerCase().includes(query);
            const node=make(children.length?'details':'p');node.className='saved-setting';
            if(children.length){
              node.open=Boolean(query);node.append(make('summary',summary));
              if(query||depth<1){for(const child of children)add(child,node,ownMatch,depth+1);}
              else{let hydrated=false;node.ontoggle=()=>{if(!hydrated&&node.open){hydrated=true;for(const child of children)add(child,node,ownMatch,depth+1);}};}
            }else node.textContent=summary;parent.append(node);};
          add(selected.saved.tree,tree);if(selected.saved.library){tree.append(make('h4','Embedded symbol definition'));add(selected.saved.library.tree,tree);}
          if(selected.saved.truncated||selected.saved.library?.truncated||count>12000)tree.append(make('p','Saved settings exceed the inspection limit; consult the source file for the remaining settings.'));
        };search.oninput=render;render();$("propertyList").append(section);
      }
      } finally {filterProperties();}
    }
    const busExplorerBox=make('div');busExplorerBox.id='busExplorerBox';busExplorerBox.className='bus-explorer-box';busExplorerBox.hidden=true;$('netsPane').insertBefore(busExplorerBox,$('netList'));
    const protocolExplorerBox=make('div');protocolExplorerBox.id='protocolExplorerBox';protocolExplorerBox.className='protocol-explorer-box';protocolExplorerBox.hidden=true;$('netsPane').insertBefore(protocolExplorerBox,$('netList'));
    const bulkNetBox=make('div');bulkNetBox.id='bulkNetBox';bulkNetBox.className='bulk-net-box';bulkNetBox.hidden=true;$('netsPane').insertBefore(bulkNetBox,$('netList'));
    let netRows=null;
      const expandedBuses=new Set(),expandedProtocols=new Set();
      function copySelectionText(text,label){
        if(!text){notice(`Nothing to copy for ${label}.`);return;}
        const fallback=()=>{
          try{const ta=document.createElement('textarea');ta.value=text;ta.style.cssText='position:fixed;opacity:0';document.body.append(ta);ta.select();document.execCommand?.('copy');ta.remove();notice(`Copied ${label} to clipboard.`);}
          catch{notice(`Clipboard unavailable; could not copy ${label}.`);}
        };
        if(root.navigator?.clipboard?.writeText)root.navigator.clipboard.writeText(text).then(()=>notice(`Copied ${label} to clipboard.`),fallback);
        else fallback();
      }
      function copySelectedPart(item=selected){
        if(!item)return;
        if(item.saved?.tree){copySelectionText(serializeSexpr(item.saved.tree),`${item.reference||item.label||item.kind} (KiCad S-expression)`);return;}
        const lines=[`${item.kind}: ${item.reference||item.label||''}`,...Object.entries(item.properties||{}).filter(([k,v])=>v!==undefined&&k!=='Source fingerprint').map(([k,v])=>`${k}: ${v}`)];
        copySelectionText(lines.join('\n'),`${item.reference||item.label||item.kind}`);
      }
      function copySelectedCircuit(){
        const path=currentFile();
        const pickedParts=[...new Map([...highlightObjects.filter(o=>o.path===path),...(selected?.path===path?[selected]:[])].map(o=>[o.id,o])).values()];
        const pickedNets=highlightedNets();
        const collected=new Map();
        const addObj=o=>{if(o?.saved?.tree&&o.uuid&&!collected.has(o.uuid))collected.set(o.uuid,serializeSexpr(o.saved.tree));};
        for(const o of pickedParts)addObj(o);
        if(pickedNets.length){
          const netUuids=new Set();
          for(const n of pickedNets)for(const u of n.uuids||[])netUuids.add(u);
          for(const o of objects)if(o.path===path&&o.uuid&&netUuids.has(o.uuid))addObj(o);
        }else if(pickedParts.length){
          for(const p of pickedParts){
            for(const n of netsForObject(p)){
              for(const u of n.uuids||[]){const o=objects.find(item=>item.path===path&&item.uuid===u);if(o)addObj(o);}
            }
          }
        }
        if(!collected.size){
          const fileEntry=files.find(f=>f.path===path);
          if(fileEntry?.content&&!pcb){copySelectionText(fileEntry.content,`sheet ${path}`);return;}
          if(selected){copySelectedPart(selected);return;}
          notice('Select a part, net, or highlighted circuit to copy.');return;
        }
        const header=pcb?'kicad_pcb':'kicad_sch';
        const payload=`(${header} (version 20231120) (generator "kicad-online")\n${[...collected.values()].slice(0,2000).join('\n')}\n)`;
        copySelectionText(payload,`circuit (${collected.size} object${collected.size===1?'':'s'})`);
      }
      let bulkHighlightOpen=false;
      function applyBulkNetHighlight(rawText,additive=false){
        const tokens=String(rawText||'').split(/[\n,;]+/).map(s=>s.trim()).filter(Boolean);
        if(!tokens.length)return 0;
        const path=currentFile()||rootFile;
        const pool=netModel.nets.filter(n=>n.path===path);
        const matchers=tokens.map(tok=>{
          const escaped=tok.replace(/[.+^${}()|[\]\\]/g,'\\$&').replace(/\*/g,'.*').replace(/\?/g,'.');
          return new RegExp('^'+escaped+'$','i');
        });
        const matched=pool.filter(n=>{
          const names=[netDisplayName(n),n.name,...(n.names||[]),...(n.globalNames||[])].filter(Boolean);
          return names.some(nm=>{
            const leaf=nm.slice(nm.lastIndexOf('/')+1);
            return matchers.some(rx=>rx.test(nm)||rx.test(leaf));
          });
        });
        if(!matched.length){notice('No nets matched the bulk list on this drawing.');return 0;}
        if(!additive){pinnedNets.clear();pinnedClasses.clear();selectedNet=null;followedNet=null;}
        let added=0;
        for(const n of matched){if(pinnedNets.size>=200)break;pinnedNets.set(n.id,n);added++;}
        updateHighlights();renderNets();emitHighlightGroup();
        notice(`Highlighted ${added} net${added===1?'':'s'}${matched.length>added?' (first 200)':''}.`);
        return added;
      }
      function renderNets(){
      const list=$("netList"),highlighted=new Set(highlightedNets().map(n=>n.id));const query=$("netSearch").value.trim().toLowerCase(),path=currentFile()||rootFile;
      if(!pcb){
        const buses=sheetBusIndex(path).groups.filter(b=>!query||`${b.name} ${b.members.join(' ')}`.toLowerCase().includes(query));
        busExplorerBox.hidden=!buses.length;
        busExplorerBox.replaceChildren();
        if(buses.length){
          const sec=collapsible(`Buses (${buses.length})`,[],true,'explorer:buses');
          for(const b of buses.slice(0,100)){
            const wrap=make('div');wrap.className='bus-explorer-item';
            const rowBar=make('div');rowBar.className='bus-explorer-header';rowBar.style.cssText='display:flex;align-items:center;gap:4px';
            const isExpanded=expandedBuses.has(b.id);
            const expBtn=button(isExpanded?'▾':'▸',ev=>{ev.stopPropagation();if(expandedBuses.has(b.id))expandedBuses.delete(b.id);else expandedBuses.add(b.id);renderNets();});
            expBtn.className='bus-expand-toggle';expBtn.title=isExpanded?'Collapse bus signals':'Expand bus to see all nets inside';expBtn.setAttribute('aria-expanded',String(isExpanded));
            const bRow=button('',()=>selectBus(b));
            bRow.className='object-row net-row bus-explorer-row'+(selectedBus?.id===b.id?' selected':'');
            bRow.style.flex='1';
            const copy=make('span');copy.className='row-copy';
            copy.append(make('strong',b.name),make('small',`${b.members.length} signals · ${b.nets.length} wired`));
            bRow.append(copy);
            rowBar.append(expBtn,bRow);
            wrap.append(rowBar);
            if(isExpanded){
              const subList=make('div');subList.className='bus-explorer-members';subList.style.cssText='padding-left:22px;display:grid;gap:2px;margin:2px 0 6px';
              const names=b.members.length?b.members:b.nets.map(netDisplayName);
              const netByFold=new Map();
              for(const n of [...b.nets,...netModel.nets.filter(x=>x.kind==='schematic')]){
                for(const nm of [n.name,...(n.names||[]),...(n.globalNames||[])].filter(Boolean)){
                  const f=nm.replace(/^\/+/,'').toLowerCase(),leaf=f.slice(f.lastIndexOf('/')+1);
                  if(!netByFold.has(f))netByFold.set(f,n);
                  if(!netByFold.has(leaf))netByFold.set(leaf,n);
                }
              }
              for(const sig of names.slice(0,128)){
                const k=sig.replace(/^\/+/,'').toLowerCase(),shortK=k.includes('.')?k.slice(k.lastIndexOf('.')+1):k;
                const target=netByFold.get(k)||netByFold.get(shortK)||null;
                const sBtn=button('',ev=>{
                  if(!target){notice(`${sig} has no wired net in loaded sheets.`);return;}
                  const addMulti=Boolean($('multiHighlight').checked||ev?.ctrlKey||ev?.metaKey||ev?.shiftKey);
                  if(target.path===path)selectNet(target,!scene,true,addMulti,false);
                  else{if(!addMulti){pinnedNets.clear();pinnedClasses.clear();}pinnedNets.set(target.id,target);selectedNet=null;updateHighlights();renderNets();emitHighlightGroup();}
                });
                sBtn.className='object-row net-row bus-member-row'+(target&&highlighted.has(target.id)?' selected':'');
                sBtn.style.cssText='padding:2px 6px;font-size:11px';
                sBtn.append(make('strong',sig),make('small',target?` · ${target.path===path?'on sheet':target.path.split('/').at(-1)}`:' · declared'));
                subList.append(sBtn);
              }
              if(!names.length)subList.append(make('small','No named signals found in this bus.'));
              wrap.append(subList);
            }
            sec.append(wrap);
          }
          busExplorerBox.append(sec);
        }
      }else busExplorerBox.hidden=true;
      const protoGroups=protocolIndexForPath(path).groups.filter(g=>!query||`${g.name} ${g.label} ${g.nets.map(netDisplayName).join(' ')}`.toLowerCase().includes(query));
      protocolExplorerBox.hidden=!protoGroups.length;
      protocolExplorerBox.replaceChildren();
      if(protoGroups.length){
        const pSec=collapsible(`Protocols (${protoGroups.length})`,[],false,'explorer:protocols');
        for(const g of protoGroups.slice(0,100)){
          const wrap=make('div');wrap.className='protocol-explorer-item';
          const rowBar=make('div');rowBar.style.cssText='display:flex;align-items:center;gap:4px';
          const isExp=expandedProtocols.has(g.id);
          const expBtn=button(isExp?'▾':'▸',ev=>{ev.stopPropagation();if(expandedProtocols.has(g.id))expandedProtocols.delete(g.id);else expandedProtocols.add(g.id);renderNets();});
          expBtn.className='bus-expand-toggle';expBtn.title=isExp?'Collapse protocol nets':'Expand protocol to see all nets';expBtn.setAttribute('aria-expanded',String(isExp));
          const allActive=g.nets.every(n=>highlighted.has(n.id));
          const pRow=button('',ev=>{
            const additive=Boolean($('multiHighlight').checked||ev?.ctrlKey||ev?.metaKey||ev?.shiftKey);
            if(!additive){pinnedNets.clear();pinnedClasses.clear();selectedNet=null;followedNet=null;}
            for(const n of g.nets)if(pinnedNets.size<200)pinnedNets.set(n.id,n);
            updateHighlights();renderNets();navigation?.renderSearch();emitHighlightGroup();
          });
          pRow.className='object-row net-row protocol-explorer-row'+(allActive?' selected':'');
          pRow.style.flex='1';
          const copy=make('span');copy.className='row-copy';
          copy.append(make('strong',g.name),make('small',`${g.nets.length} nets · ${g.label}`));
          pRow.append(copy);pRow.title=`Highlight ${g.name} (${g.nets.map(netDisplayName).slice(0,8).join(', ')}${g.nets.length>8?'…':''})`;
          rowBar.append(expBtn,pRow);wrap.append(rowBar);
          if(isExp){
            const sub=make('div');sub.style.cssText='padding-left:22px;display:grid;gap:2px;margin:2px 0 6px';
            for(const n of g.nets.slice(0,64)){
              const sBtn=button('',ev=>{const multi=Boolean($('multiHighlight').checked||ev?.ctrlKey||ev?.metaKey||ev?.shiftKey);selectNet(n,!scene,true,multi);});
              sBtn.className='object-row net-row'+(highlighted.has(n.id)?' selected':'');
              sBtn.style.cssText='padding:2px 6px;font-size:11px';
              sBtn.append(make('strong',netDisplayName(n)));
              sub.append(sBtn);
            }
            wrap.append(sub);
          }
          pSec.append(wrap);
        }
        protocolExplorerBox.append(pSec);
      }
      const press=(row,net)=>{
        const active=selectedNet?.id===net.id||highlighted.has(net.id);
        const value=String(active);
        if(row.getAttribute('aria-pressed')===value)return;
        row.classList.toggle('selected',active);row.setAttribute('aria-pressed',value);
      };
      $('clearNet').disabled=!selectedNet&&!pinnedNets.size&&!netFilterObject;
      if(netRows?.model===netModel&&netRows.path===path&&netRows.query===query&&netRows.filter===netFilterObject&&netRows.bulkOpen===bulkHighlightOpen){
        for(const [row,net] of netRows.rows)press(row,net);
        return;
      }
      list.replaceChildren();
      netRows={model:netModel,path,query,filter:netFilterObject,bulkOpen:bulkHighlightOpen,rows:[]};
      const linked=netFilterObject?new Set(netsForObject(objects.find(o=>o.id===netFilterObject)).map(n=>n.id)):null;
      const nets=netModel.nets.filter(n=>n.path===path&&(!linked||linked.has(n.id))&&(!query||`${netDisplayName(n)} ${n.name} ${n.code} ${n.members.map(m=>m.reference).join(" ")}`.toLowerCase().includes(query)));
      $("netCount").textContent=`${nets.length} net${nets.length===1?"":"s"}${nets.length>500?" · first 500":""}`;
      bulkNetBox.replaceChildren();
      bulkNetBox.hidden=!nets.length;
      if(nets.length){
        const bulkBar=make('div');bulkBar.className='bulk-net-bar';bulkBar.style.cssText='display:flex;flex-wrap:wrap;gap:4px;margin:4px 0 6px;align-items:center';
        const hlMatchBtn=button(`Highlight ${query?'matching':'all'} (${Math.min(nets.length,200)})`,ev=>{
          const additive=Boolean($('multiHighlight').checked||ev?.ctrlKey||ev?.metaKey||ev?.shiftKey);
          if(!additive){pinnedNets.clear();pinnedClasses.clear();selectedNet=null;followedNet=null;}
          for(const n of nets.slice(0,200)){if(pinnedNets.size>=200)break;pinnedNets.set(n.id,n);}
          updateHighlights();renderNets();emitHighlightGroup();
        });
        hlMatchBtn.className='bulk-net-highlight-btn';hlMatchBtn.title='Highlight all currently listed nets (hold Shift/Ctrl to add)';
        const bulkToggle=button(bulkHighlightOpen?'Close bulk':'Bulk…',()=>{bulkHighlightOpen=!bulkHighlightOpen;renderNets();});
        bulkToggle.className='bulk-net-toggle-btn';bulkToggle.title='Paste net names or wildcards (*, ?) to highlight in bulk';
        bulkBar.append(hlMatchBtn,bulkToggle);
        if(bulkHighlightOpen){
          const bulkBox=make('div');bulkBox.className='bulk-net-panel';bulkBox.style.cssText='width:100%;display:grid;gap:4px;margin-top:4px';
          const ta=make('textarea');ta.rows=3;ta.placeholder='Net names or wildcards, comma or newline separated (e.g. SPI_*, I2C_SDA, UART_TX)';ta.style.cssText='width:100%;font-size:11px;resize:vertical';
          const rowBtns=make('div');rowBtns.style.cssText='display:flex;gap:4px';
          rowBtns.append(button('Highlight list',()=>applyBulkNetHighlight(ta.value,false)),button('Add to highlight',()=>applyBulkNetHighlight(ta.value,true)));
          bulkBox.append(ta,rowBtns);bulkBar.append(bulkBox);
        }
        bulkNetBox.append(bulkBar);
      }
      for(const net of nets.slice(0,500)){const row=button("",ev=>{const multi=Boolean($('multiHighlight').checked||ev?.ctrlKey||ev?.metaKey||ev?.shiftKey);selectNet(net,!scene,true,multi);});row.className="object-row net-row";press(row,net);netRows.rows.push([row,net]);const dot=make("span");dot.className="net-chip";const copy=make("span");copy.className="row-copy";copy.append(make("strong",netDisplayName(net)),make("small",net.kind==="pcb"?`${net.stats.pads} pads · ${net.stats.tracks} tracks · ${net.stats.lengthMm.toFixed(1)} mm`:`${net.members.filter(m=>m.kind==="pin").length} pins · sheet-local`));row.append(dot,copy);row.title=netDisplayName(net);list.append(row);}
      if(!nets.length)list.append(make("p","No networks match this search."));
      const warnings=netModel.warnings.filter(message=>message.startsWith(path+": "));$("netWarnings").hidden=!warnings.length;$("netWarningCount").textContent=`${warnings.length} connectivity note${warnings.length===1?"":"s"}`;$("netWarningList").replaceChildren();for(const warning of warnings.slice(0,20))$("netWarningList").append(make("p",warning.slice(path.length+2)));if(warnings.length>20)$("netWarningList").append(make("p",`First 20 of ${warnings.length} notes shown.`));
    }
    function focusSceneGeometry(primitives,position,reference,preferredSide){
      if(!scene?.focusPosition)return false;const available=new Set(getCanvas()?.primitives||getCanvas()?.design?.primitives||[]),geometry=(primitives||[]).filter(p=>available.has(p)&&(!p.path||p.path===currentFile())&&!p.hidden&&!p.frame&&p.type!=='text'&&p.kind!=='footprint-hit'),bounds=root.KiCadOwnedCanvas?.bounds(geometry)||null;
      const at=bounds?{x:bounds.x+bounds.w/2,y:bounds.y+bounds.h/2}:position;if(!at||![at.x,at.y].every(Number.isFinite))return false;
      const layers=geometry.map(p=>p.layer).filter(Boolean),side=preferredSide||(layers.length&&layers.every(layer=>layer.startsWith('B.'))?'back':'front'),layer=layers.length&&layers.every(value=>value===layers[0])?layers[0]:undefined;return Boolean(scene.focusPosition(at,{bounds,side,layer,...(reference?{reference}:{})}));
    }
    function partBoardSide(object){const layer=object?.properties?.Layer||object?.properties?.layer||object?.layer;return typeof layer==='string'&&layer.startsWith('B.')?'back':typeof layer==='string'&&layer.startsWith('F.')?'front':undefined;}
    function focusDrawingGeometry(primitives,position,side,redraw=true){
      const canvas=getCanvas();if(!canvas)return false;
      const geometry=(primitives||[]).filter(p=>!p.hole&&!p.hidden&&!p.frame&&p.type!=='text'&&p.kind!=='footprint-hit'&&(!p.path||p.path===currentFile()));
      if(pcb){
        if(side){canvas.viewport.camera.flipped=side==='back';$('flipButton')?.setAttribute('aria-pressed',String(side==='back'));}
        for(const primitive of geometry)if(typeof primitive.layer==='string'&&!primitive.layer.includes('*'))canvas.visibleLayers.add(primitive.layer);
      }
      const box=root.KiCadOwnedCanvas?.bounds(geometry);
      if(box){
        const margin=Math.max(pcb ? .35 : .7,Math.max(box.w,box.h)*.15);
        const framed={x:box.x-margin,y:box.y-margin,w:box.w+margin*2,h:box.h+margin*2};
        if(canvas.fitBounds)canvas.fitBounds(framed);
        else{canvas.resize();canvas.viewport.camera.bbox=framed;}
        if(redraw)canvas.draw();
        return true;
      }
      if(position&&[position.x,position.y].every(Number.isFinite)){focus(position);return true;}return false;
    }
    function focusNet(net,redraw=true){if(scene){if(!focusSceneGeometry(net.primitives,net.members?.find(member=>member.position)?.position))$('selectionStatus').textContent=`${netDisplayName(net)} · no saved geometry to locate`;return;}const layers=net.primitives.filter(p=>!p.hole&&!p.hidden&&p.layer?.endsWith('.Cu')).map(p=>p.layer),side=layers.length&&layers.every(l=>l.startsWith('B.'))?'back':layers.length&&layers.every(l=>l.startsWith('F.'))?'front':undefined;if(!focusDrawingGeometry(net.primitives,net.members?.find(member=>member.position)?.position,side,redraw))$('selectionStatus').textContent=`${netDisplayName(net)} · no saved geometry to locate`;}
    function netHighlightSources(){
      const sources=new Map(pinnedNets);
      if(selectedNet&&selectedNet!==followedNet)sources.set(selectedNet.id,selectedNet);
      return [...sources.values()];
    }
    let companionSchematic=null,boardDerivedHierarchyCache=null,blockInventoryCache=null;
    const isGroundNetName=raw=>{
      const leaf=String(raw||'').replace(/^\/+/,'').split('/').at(-1)||'';
      return /^(?:gnd|agnd|dgnd|pgnd|cgnd|sgnd|hgnd|vss|avss|dvss|0v|earth|chassis|gnda|gndd|pwr_gnd)$/i.test(leaf);
    };
    function boardFpSheetMeta(fp){
      const rawFile=String(fp?.properties?.Sheetfile||fp?.properties?.['Sheet file']||'').trim().replace(/\\/g,'/');
      const rawName=String(fp?.properties?.Sheetname||fp?.properties?.['Sheet name']||'').trim().replace(/^\/+|\/+$/g,'');
      const tpath=root.KiCadPairedReview?.tstampPath?.(fp)||'';
      const segs=tpath.split('/').filter(Boolean);
      const sheetUuid=segs.length>=2?segs[segs.length-2]:null;
      const cleanFile=rawFile.split('/').at(-1)||'';
      const path=cleanFile||(rawName?rawName+'.kicad_sch':rootFile);
      const label=rawName||(cleanFile?cleanFile.replace(/\.(?:kicad_sch|sch|schdoc)$/i,''):rootFile.split('/').at(-1).replace(/\.(?:kicad_pcb|pcbdoc|brd)$/i,''));
      return {path,label:label||path,sheetUuid};
    }
    function deriveBoardSheetEntries(){
      if(boardDerivedHierarchyCache?.objects===objects)return boardDerivedHierarchyCache.value;
      const fps=objects.filter(o=>o.path===(currentFile()||rootFile)&&o.kind==='footprint'&&!o.parentId);
      const sheetMap=new Map(),links=[];
      const rootKey=rootFile;
      const rootLabel=rootFile.split('/').at(-1).replace(/\.(?:kicad_pcb|pcbdoc|brd)$/i,'')||'Board';
      for(const fp of fps){
        const meta=boardFpSheetMeta(fp);
        if(!sheetMap.has(meta.path))sheetMap.set(meta.path,{path:meta.path,label:meta.label,kind:'schematic',sheetUuids:new Set()});
        if(meta.sheetUuid)sheetMap.get(meta.path).sheetUuids.add(meta.sheetUuid);
      }
      if(!sheetMap.size)sheetMap.set(rootKey,{path:rootKey,label:rootLabel,kind:'schematic',sheetUuids:new Set()});
      const sheets=[...sheetMap.values()];
      if(sheets.length>1){
        const primary=sheets.find(s=>s.path===rootKey)||sheets.find(s=>/^(?:root|main|top)\b/i.test(s.label))||sheets[0];
        let linkIdx=0;
        for(const s of sheets){
          if(s===primary)continue;
          const uuids=s.sheetUuids.size?[...s.sheetUuids]:[`board-sheet-${++linkIdx}`];
          for(const uid of uuids){
            links.push({id:`board-link:${uid}`,uuid:uid,kind:'sheet',path:primary.path,label:s.label,properties:{Sheetfile:s.path,Sheetname:s.label}});
          }
        }
      }
      const value={files:[],sheets:sheets.map(({path,label,kind})=>({path,label,kind})),links,derivedFromBoard:true};
      boardDerivedHierarchyCache={objects,value};
      return value;
    }
    function effectiveSheetHierarchy(){
      if(!pcb)return {files,sheets:model.sheets.filter(s=>s.kind==='schematic'),links:objects.filter(o=>o.kind==='sheet'),derivedFromBoard:false};
      if(companionSchematic)return {files:companionSchematic.files,sheets:companionSchematic.model.sheets.filter(s=>s.kind==='schematic'),links:companionSchematic.objects.filter(o=>o.kind==='sheet'),derivedFromBoard:false};
      return deriveBoardSheetEntries();
    }
    function setCompanionSchematic(data){
      if(!data?.model){companionSchematic=null;}
      else{
        companionSchematic={
          files:Array.isArray(data.files)?data.files:[],
          model:data.model,
          objects:KiCadDesignModel.applyVariant(data.model,hasVariant(data.model,variant)?variant:"default"),
          netModel:data.netModel||{nets:[],warnings:[]}
        };
        registerProjectVariants(data.model.variants.filter(item=>KiCadDesignModel.isNativeVariantId(item.id)).map(item=>item.name));
      }
      sheetOccurrenceCache=null;
      blockInventoryCache=null;
      rightDockApi?.syncVisibility?.();
      renderSheets();
      options.onOverviewHighlights?.();
    }
    function sheetPlacements(){
      if(sheetOccurrenceCache?.model!==model||sheetOccurrenceCache.objects!==objects||sheetOccurrenceCache.companion!==companionSchematic){
        const hier=effectiveSheetHierarchy();
        const entries=sheetOverviewEntries(hier.sheets,hier.links).filter(entry=>entry.sheet);
        const placements=entries.flatMap(e=>e.placements),children=new Map();
        for(const placement of placements){
          if(placement.parentId==null||placement.unresolved)continue;
          if(!children.has(placement.parentId))children.set(placement.parentId,[]);
          children.get(placement.parentId).push(placement);
        }
        sheetOccurrenceCache={model,objects,companion:companionSchematic,entries:new Map(entries.map(e=>[e.sheet.path,e])),placements,children};
      }
      return sheetOccurrenceCache;
    }
    function getBlockInventory(sheetPath,occurrence=null,{recursive=false}={}){
      refreshNets();
      const occKey=occurrence?String(occurrence.id||occurrence.nativePath||occurrence.sheetId||''):'';
      const cacheKey=JSON.stringify([sheetPath,occKey,recursive]);
      if(!blockInventoryCache||blockInventoryCache.objects!==objects||blockInventoryCache.netModel!==netModel||blockInventoryCache.companion!==companionSchematic){
        blockInventoryCache={objects,netModel,companion:companionSchematic,entries:new Map()};
      }
      if(blockInventoryCache.entries.has(cacheKey))return blockInventoryCache.entries.get(cacheKey);
      if(pcb&&recursive){
        const {entries,children}=sheetPlacements();
        const queue=occurrence?.id?[occurrence]:[...(entries.get(sheetPath)?.placements||[])];
        const seen=new Set(),parts=new Map(),nets=new Map();
        if(!queue.length)queue.push({path:sheetPath});
        for(let i=0;i<queue.length;i++){
          const placement=queue[i];
          const key=placement.id||placement.path;
          if(seen.has(key))continue;
          seen.add(key);
          const direct=getBlockInventory(placement.path||sheetPath,placement.id?placement:null);
          for(const part of direct.parts)parts.set(part.id||part.reference,part);
          for(const net of direct.allNets)nets.set(net.id,net);
          if(placement.id)queue.push(...(children.get(placement.id)||[]));
        }
        const allNets=[...nets.values()],signals=allNets.filter(n=>!isGroundNetName(n.name));
        const signalNets=signals.length?signals:allNets;
        const result={parts:[...parts.values()],allNets,signalNets,partCount:parts.size,netCount:signalNets.length};
        blockInventoryCache.entries.set(cacheKey,result);
        return result;
      }
      let parts=[],allNets=[];
      if(!pcb){
        parts=objects.filter(o=>o.path===sheetPath&&o.kind==='symbol'&&!o.parentId&&!String(o.reference||'').startsWith('#'));
        allNets=netModel.nets.filter(n=>n.path===sheetPath);
      }else{
        const boardPath=currentFile()||rootFile;
        const boardFps=objects.filter(o=>o.path===boardPath&&o.kind==='footprint'&&!o.parentId);
        if(companionSchematic){
          const schSyms=companionSchematic.objects.filter(o=>o.path===sheetPath&&o.kind==='symbol'&&!o.parentId&&!String(o.reference||'').startsWith('#'));
          const symUuids=new Set(schSyms.map(s=>s.uuid).filter(Boolean));
          if(occurrence){
            const occNative=occurrence.nativePath||null;
            const occSheetId=occurrence.sheetId||(occNative?occNative.split('/').filter(Boolean).at(-1):null);
            const occRefs=new Set(),occFullPaths=new Set();
            const isSingleSheet=companionSchematic.objects.filter(o=>o.kind==='sheet'&&sheetTarget(o)===sheetPath).length<=1;
            for(const sym of schSyms){
              const sp=root.KiCadPairedReview?.symbolPaths?.(sym)||[];
              const matched=sp.filter(item=>occNative
                ?(item.path===occNative+'/'+sym.uuid||root.KiCadPairedReview?.sameInstancePath?.(item.path,occNative+'/'+sym.uuid,sym.association?.rootUuid))
                :(occSheetId?item.path.includes('/'+occSheetId+'/'):false));
              for(const m of matched){
                if(m.reference&&!m.reference.startsWith('#'))occRefs.add(m.reference);
                if(m.path)occFullPaths.add(m.path);
              }
              if(!sp.length&&isSingleSheet&&sym.reference&&!sym.reference.startsWith('#'))occRefs.add(sym.reference);
            }
            const rootUuid=schSyms.find(s=>s.association?.rootUuid)?.association?.rootUuid||'';
            parts=boardFps.filter(fp=>{
              const fpPath=root.KiCadPairedReview?.tstampPath?.(fp)||'';
              const fpSymUuid=root.KiCadPairedReview?.symbolUuid?.(fp)||symbolUuidFromPath(fp)||'';
              if(fpPath){
                if(occFullPaths.has(fpPath))return true;
                if(occNative&&(fpPath.startsWith(occNative+'/')||(rootUuid&&('/'+rootUuid+fpPath).startsWith(occNative+'/'))))return true;
                if(occSheetId&&fpPath.includes('/'+occSheetId+'/')&&(!symUuids.size||symUuids.has(fpSymUuid)))return true;
              }
              return Boolean(fp.reference&&occRefs.has(fp.reference));
            });
          }else{
            const symRefs=new Set();
            for(const sym of schSyms){
              if(sym.reference&&!sym.reference.startsWith('#'))symRefs.add(sym.reference);
              for(const m of root.KiCadPairedReview?.symbolPaths?.(sym)||[]){
                if(m.reference&&!m.reference.startsWith('#'))symRefs.add(m.reference);
              }
            }
            const sheetBase=String(sheetPath||'').split('/').at(-1).toLowerCase();
            parts=boardFps.filter(fp=>{
              const fpSymUuid=root.KiCadPairedReview?.symbolUuid?.(fp)||symbolUuidFromPath(fp)||'';
              if(fpSymUuid&&symUuids.has(fpSymUuid))return true;
              if(fp.reference&&symRefs.has(fp.reference))return true;
              const fpSheet=String(fp.properties?.Sheetfile||fp.properties?.['Sheet file']||'').replace(/\\/g,'/').split('/').at(-1).toLowerCase();
              return Boolean(fpSheet&&fpSheet===sheetBase);
            });
          }
        }else{
          const occSheetId=occurrence?.sheetId||null;
          parts=boardFps.filter(fp=>{
            const meta=boardFpSheetMeta(fp);
            if(meta.path!==sheetPath)return false;
            if(occSheetId&&meta.sheetUuid&&meta.sheetUuid!==occSheetId)return false;
            return true;
          });
        }
        const netSet=new Map();
        for(const fp of parts){
          for(const n of netsForObject(fp))if(!netSet.has(n.id))netSet.set(n.id,n);
        }
        if(!netSet.size&&companionSchematic?.netModel?.nets?.length&&root.KiCadPairedReview?.relatedNet){
          for(const sn of companionSchematic.netModel.nets.filter(n=>n.path===sheetPath)){
            const sel=root.KiCadPairedReview.netSelection?.(sn,companionSchematic.objects,{instancePath:occurrence?.nativePath});
            const rel=sel&&root.KiCadPairedReview.relatedNet(netModel.nets,objects,sel,boardPath);
            if(rel?.net&&!netSet.has(rel.net.id))netSet.set(rel.net.id,rel.net);
          }
        }
        allNets=[...netSet.values()];
      }
      const nonGroundNets=allNets.filter(n=>!isGroundNetName(n.name));
      const signalNets=nonGroundNets.length?nonGroundNets:allNets;
      const result={parts,allNets,signalNets,partCount:parts.length,netCount:signalNets.length};
      blockInventoryCache.entries.set(cacheKey,result);
      return result;
    }
    function selectBlockItems(sheetPath,opts={}){
      const target=opts.target==='nets'?'nets':'parts';
      const occurrence=opts.occurrence||null;
      const additive=Boolean(opts.additive||$('multiHighlight')?.checked);
      const includeGround=Boolean(opts.includeGround);
      const shouldFit=opts.fit!==false;
      if(!pcb&&files.some(f=>f.path===sheetPath&&/\.(?:kicad_sch|sch|schdoc|dsn|edf)$/i.test(f.path))){
        const wantInst=occurrence?.nativePath||'';
        const curInst=options.getSheetInstance?.(sheetPath)||'';
        if(currentFile()!==sheetPath||(wantInst&&wantInst!==curInst)){
          openSheet(sheetPath,undefined,wantInst?{instancePath:wantInst}:{});
          refreshNets();
          blockInventoryCache=null;
        }
      }
      const inv=getBlockInventory(sheetPath,occurrence,{recursive:opts.recursive===true});
      const chosenParts=inv.parts.slice(0,500);
      const chosenNets=(includeGround?inv.allNets:inv.signalNets).slice(0,200);
      const blockTitle=String(occurrence?.label||effectiveSheetHierarchy().sheets.find(s=>s.path===sheetPath)?.label||sheetPath||'Block').replace(/\.(?:kicad_sch|sch|schdoc|kicad_pcb|pcbdoc)$/i,'');
      if(target==='parts'){
        if(!chosenParts.length){notice(`No saved components matched block "${blockTitle}" in this view.`);return false;}
        selectedPin=null;selectedBus=null;selectedNet=null;activeConnection=null;connectionCursor=-1;
        if(!additive){pinnedNets.clear();pinnedClasses.clear();highlightObjects=[];}
        const merged=new Map(highlightObjects.map(o=>[o.id,o]));
        for(const p of chosenParts)if(merged.size<500)merged.set(p.id,p);
        highlightObjects=[...merged.values()];
        selected=highlightObjects.length===1?highlightObjects[0]:null;
        updateHighlights();renderObjects();renderNets();properties();navigation?.renderSearch();emitHighlightGroup();
        $('selectionStatus').textContent=`Block ${blockTitle}: ${chosenParts.length} component${chosenParts.length===1?'':'s'} highlighted`;
        if(shouldFit)fitSelection();
        draw();
        return true;
      }
      if(!chosenNets.length){notice(`No saved nets matched block "${blockTitle}" in this view.`);return false;}
      selectedPin=null;selected=null;selectedBus=null;activeConnection=null;connectionCursor=-1;
      if(!additive){pinnedNets.clear();pinnedClasses.clear();highlightObjects=[];selectedNet=null;}
      for(const n of chosenNets)if(pinnedNets.size<200)pinnedNets.set(n.id,n);
      selectedNet=chosenNets.length===1?chosenNets[0]:null;
      updateHighlights();renderNets();renderObjects();properties();navigation?.renderSearch();emitHighlightGroup();
      $('selectionStatus').textContent=`Block ${blockTitle}: ${chosenNets.length} net${chosenNets.length===1?'':'s'} highlighted`;
      if(shouldFit)fitSelection();
      draw();
      return true;
    }
    function pcbHighlightedSheetMatches(){
      const result=new Map();
      if(!pcb)return result;
      const hiPartIds=new Set(highlightObjects.map(o=>o.id));
      if(selected?.kind==='footprint')hiPartIds.add(selected.id);
      const activeNets=highlightedNets();
      const hiNetIds=new Set(activeNets.map(n=>n.id));
      if(!hiPartIds.size&&!hiNetIds.size)return result;
      for(const s of effectiveSheetHierarchy().sheets){
        const inv=getBlockInventory(s.path,null);
        const matchingNets=inv.allNets.filter(n=>hiNetIds.has(n.id));
        const hasPart=inv.parts.some(p=>hiPartIds.has(p.id));
        if(matchingNets.length||hasPart)result.set(s.path,matchingNets);
      }
      return result;
    }
    function localSchematicNets(){
      const path=currentFile(),nativePath=options.getSheetInstance?.(path),graph=overviewConnectivity();
      if(!graph)return netSheetMatches().get(path)||[];
      if(localNetCache?.graph===graph&&localNetCache.path===path&&localNetCache.nativePath===nativePath)return localNetCache.nets;
      const placements=sheetPlacements().entries.get(path)?.placements||[];
      const instance=placements.find(p=>p.nativePath===nativePath)||placements[0];
      const matches=new Map();
      for(const match of graph.matches)if(!match.net.busLane&&match.net.path===path&&(!instance||match.instanceId===instance.id))matches.set(match.net.id,match.net);
      if(!matches.size&&(!nativePath||placements.length<=1)){
        for(const match of graph.matches)if(!match.net.busLane&&match.net.path===path)matches.set(match.net.id,match.net);
      }
      // The directly picked net is still valid when the connectivity graph reaches its size limit.
      for(const net of netHighlightSources()){
        const seedInstance=netInstances.get(net);
        if(net.path!==path||matches.has(net.id)||seedInstance&&seedInstance!==instance?.id)continue;
        const current=netModel.nets.find(candidate=>candidate.id===net.id);
        if(current)matches.set(current.id,current);
      }
      const nets=[...matches.values()].slice(0,200);
      localNetCache={graph,path,nativePath,nets};
      return nets;
    }
    const projectNetClasses=net=>classConfig?root.KiCadProjectSearch?.netClasses?.(net.name,classConfig)||[]:[];
    let localClassCache=null,classOptionsCache=null;
    function localClassNets(){
      if(!pinnedClasses.size){localClassCache=null;return [];}
      const path=currentFile(),names=[...pinnedClasses.values()].filter(c=>c.path===path).map(c=>c.name);
      if(!names.length){localClassCache=null;return [];}
      const selection=JSON.stringify(names);
      if(localClassCache?.model===netModel&&localClassCache.path===path&&localClassCache.config===classConfig&&localClassCache.selection===selection)return localClassCache.nets;
      const classes=new Set(names),nets=[];
      for(const net of netModel.nets){
        if(net.path!==path)continue;
        if(net.classAssignments?.some(entry=>classes.has(entry.name))||projectNetClasses(net).some(name=>classes.has(name)))nets.push(net);
        if(nets.length===200)break;
      }
      localClassCache={model:netModel,path,config:classConfig,selection,nets};
      return nets;
    }
    function highlightedNets(){
      const path=currentFile(),local=pcb?[...pinnedNets.values()].filter(net=>net.path===path):(pinnedNets.size||selectedNet?.kind==='schematic')?localSchematicNets():[];
      const result=new Map(local.map(net=>[net.id,net]));
      for(const net of localClassNets()){if(result.size===200)break;result.set(net.id,net);}
      if(selectedNet?.path===path&&result.size<200)result.set(selectedNet.id,selectedNet);
      return [...result.values()];
    }
    function netSheetMatches(networks){
      const graph=overviewConnectivity(networks);if(graph){const result=new Map();for(const {net}of graph.matches){if(!result.has(net.path))result.set(net.path,[]);if(!result.get(net.path).some(n=>n.id===net.id))result.get(net.path).push(net);}return result;}
      const selected=(networks??netHighlightSources()).filter(n=>n.kind==='schematic'),key=selected.map(n=>n.id).sort().join('\n');
      if(sheetMatchCache?.model===netModel&&sheetMatchCache.objects===objects&&sheetMatchCache.key===key)return sheetMatchCache.result;
      const loadedPaths=new Set(files.map(f=>f.path));
      const result=new Map(),links=objects.filter(o=>o.kind==='sheet').map(o=>({path:o.path,target:sheetTarget(o,loadedPaths),sheetId:o.uuid||o.id}));
      const allNets=netModel.busNets?netModel.nets.concat(netModel.busNets):netModel.nets;
      for(const net of selected)for(const match of root.KiCadNetModel?.relatedSchematicNets(allNets,net.id,links)?.matches||[net]){
        if(match.busLane)continue;
        if(!result.has(match.path))result.set(match.path,[]);
        if(!result.get(match.path).some(n=>n.id===match.id))result.get(match.path).push(match);
      }
      sheetMatchCache={model:netModel,objects,key,result};return result;
    }
    function publishHierarchy(){if(pcb)return;const snapshot={sheets:model.sheets.filter(s=>s.kind==='schematic').map(s=>({path:s.path,label:s.label})),links:objects.filter(o=>o.kind==='sheet').slice(0,512).map(o=>({path:o.path,label:o.label,properties:{Sheetfile:o.properties?.Sheetfile??o.properties?.['Sheet file']}})),active:currentFile(),highlighted:[...netSheetMatches().keys()]};const signature=JSON.stringify(snapshot);if(signature!==hierarchySignature){hierarchySignature=signature;options.onHierarchy?.(snapshot);}}
    const highlightedPartNames=new Map();
    let localHighlightFit=false,sheetHighlightSignature='',highlightMenuActions=null,highlightMenuConnections=null;
    const differentialOffer=button('Highlight DP',highlightDifferentialPair);
    differentialOffer.id='highlightDifferentialPair';differentialOffer.className='differential-pair-offer';differentialOffer.hidden=true;
    const protocolOffer=button('Highlight protocol',highlightProtocolGroup);
    protocolOffer.id='highlightProtocolGroup';protocolOffer.className='differential-pair-offer protocol-group-offer';protocolOffer.hidden=true;
    ($('frameControls')?.querySelector?.('.frame-actions')||$('frameControls')||$('drawingHost')).append(differentialOffer,protocolOffer);
    resizeCleanups.push(()=>{differentialOffer.remove();protocolOffer.remove();});

    let netBadgeModel=null,pairIndex=null,pairCache=new WeakMap(),profileCache=new WeakMap(),profileConfig=null,protocolIndexCache=new Map();
    let savedTuningConfig=null,tuningLoad=null,activeHoverNet=null,projectSettingsRead=null;
    function protocolIndexForPath(path){
      if(netBadgeModel!==netModel){netBadgeModel=netModel;pairCache=new WeakMap();pairIndex=differentialIndex(netModel.nets);protocolIndexCache.clear();}
      const key=path||'';
      if(!protocolIndexCache.has(key))protocolIndexCache.set(key,detectProtocolGroups(netModel.nets,path));
      return protocolIndexCache.get(key);
    }
    function protocolForNet(net){
      if(!net?.id)return null;
      return protocolIndexForPath(net.path).byNetId.get(net.id)||null;
    }
    function pairForNet(net){
      if(!net?.id)return null;
      if(netBadgeModel!==netModel){netBadgeModel=netModel;pairCache=new WeakMap();pairIndex=differentialIndex(netModel.nets);protocolIndexCache.clear();}
      if(!pairCache.has(net))pairCache.set(net,differentialPartner(netModel.nets,net,pairIndex));
      return pairCache.get(net);
    }
    function netBadges(net,layer){
      const badges=[],partner=pairForNet(net);
      if(partner)badges.push({kind:'pair',label:'DP',title:'Differential pair · '+netDisplayName(partner)});
      const proto=protocolForNet(net);
      if(proto)badges.push({kind:'protocol',label:proto.label,title:`${proto.name} (${proto.nets.length} nets)`});
      const config=classConfig||savedTuningConfig;
      if(profileConfig!==config){profileConfig=config;profileCache=new WeakMap();}
      if(!profileCache.has(net))profileCache.set(net,net.kind==='pcb'?
        root.KiCadProjectSearch?.netTuningProfile?.(net.name,config)||null:schematicTuningProfile(net,config,objects));
      const profile=profileCache.get(net);
      if(profile){
        const geometry=layer&&profile.layers.get(layer);
        const target=profile.targetOhms?profile.targetOhms+' Ω target':null;
        const details=[profile.kind,target,geometry&&layer+' · '+Number(geometry.widthMm.toFixed(5))+' mm width',
          geometry?.gapMm&&Number(geometry.gapMm.toFixed(5))+' mm gap',
          layer&&!geometry&&'No saved routing geometry for '+layer].filter(Boolean);
        badges.push({kind:'impedance',label:target&&(!layer||geometry)?target:'Ω Profile',title:['Saved tuning profile: '+profile.name,...details].join(' · ')});
      }
      return badges;
    }
    function readSavedProjectSettings(){
      const path=options.nativeVariantProjectFile||rootFile.replace(/\.kicad_(?:pcb|sch)$/i,'.kicad_pro');
      if(!/\.kicad_pro$/i.test(path))return Promise.resolve(null);
      return projectSettingsRead??=Promise.resolve().then(async()=>{
        const file=files.find(entry=>entry.path===path)||await request('project-file',{repository,ref,file:path},{quiet:true});
        return typeof file?.content==='string'?{path,content:file.content}:null;
      });
    }
    function loadSavedTuningProfiles(){
      if(classConfig||tuningLoad||!root.KiCadProjectSearch?.parseNetClasses)return;
      tuningLoad=Promise.resolve().then(async()=>{
        const file=await readSavedProjectSettings();
        if(!file)return;
        if(netColorDisposed||classConfig)return;
        savedTuningConfig=root.KiCadProjectSearch.parseNetClasses(file.content);
        if(activeHoverNet)renderNetHover(...activeHoverNet);
        traceImpedanceView?.refreshProfiles();
        if(savedTuningConfig.tuningProfiles.size){
          if(highlightedNets().length)updateHighlights();
          if(!pcb)draw();
        }
      }).catch(()=>{ /* The saved PCB can be opened without its project settings. */ });
    }
    function offeredDifferentialPair(nets){
      if(nets.length>=200)return null;
      const first=nets.includes(selectedNet)?selectedNet:nets.length===1?nets[0]:null;
      if(first?.path!==currentFile())return null;
      const partner=pairForNet(first);
      return partner&&!nets.some(net=>net.id===partner.id)?[first,partner]:null;
    }
    function highlightDifferentialPair(){
      const pair=offeredDifferentialPair(highlightedNets());
      if(!pair)return;
      for(const net of pair)pinnedNets.set(net.id,net);
      updateHighlights();
      renderNets();
      navigation?.renderSearch();
      emitHighlightGroup();
    }
    function offeredProtocolGroup(nets){
      if(!nets.length||nets.length>=200)return null;
      const ordered=nets.includes(selectedNet)?[selectedNet,...nets.filter(n=>n!==selectedNet)]:nets;
      const activePath=currentFile();
      for(const candidate of ordered){
        if(candidate?.path!==activePath)continue;
        const group=protocolForNet(candidate);
        if(!group)continue;
        if(group.nets.some(n=>!nets.some(item=>item.id===n.id)))return group;
      }
      return null;
    }
    function highlightProtocolGroup(){
      const group=offeredProtocolGroup(highlightedNets());
      if(!group)return;
      for(const net of group.nets)if(pinnedNets.size<200)pinnedNets.set(net.id,net);
      updateHighlights();
      renderNets();
      navigation?.renderSearch();
      emitHighlightGroup();
    }
    function syncHighlightFitAvailability(overviewAvailable){const enabled=typeof overviewAvailable==='boolean'?overviewAvailable:localHighlightFit;$('fitHighlights').disabled=!enabled;root.KiCadWorkspaceChrome?.setFitAvailability?.(document,enabled);}
    function updateHighlights(){
      const canvas=getCanvas(),path=currentFile(),nets=highlightedNets();
      const differentialPair=offeredDifferentialPair(nets);
      differentialOffer.hidden=!differentialPair;
      if(differentialPair){
        differentialOffer.setAttribute('data-view3d',String(Boolean(scene)));
        differentialOffer.title='Highlight differential pair: '+differentialPair.map(netDisplayName).join(' and ');
      }
      const protocolGroup=offeredProtocolGroup(nets);
      protocolOffer.hidden=!protocolGroup;
      if(protocolGroup){
        protocolOffer.textContent=`Highlight ${protocolGroup.label} (${protocolGroup.nets.length})`;
        protocolOffer.setAttribute('data-view3d',String(Boolean(scene)));
        protocolOffer.title=`Highlight ${protocolGroup.name}: `+protocolGroup.nets.map(netDisplayName).slice(0,12).join(', ')+(protocolGroup.nets.length>12?'…':'');
      }
      const dnp=dnpHighlight?objects.filter(o=>o.path===path&&['symbol','footprint'].includes(o.kind)&&o.populated===false):[];
      const testpoints=testpointHighlight?testpointsForPath(path).slice(0,200):[];
      const currentPart=!selectedPin&&selected?.path===path&&['symbol','footprint','pad'].includes(selected.kind)?[selected.kind==='pad'?objects.find(o=>o.path===path&&o.id===selected.parentId)||selected:selected]:[];const parts=[...new Map([...highlightObjects.filter(o=>o.path===path),...currentPart,...dnp,...testpoints].map(o=>[o.id,o])).values()],ids=new Set(parts.map(o=>o.uuid).filter(Boolean)),primitives=ids.size?primitivesForUuids(canvas?.primitives||[],ids):[];
      if(selected?.path===path&&!['symbol','footprint','pad'].includes(selected.kind)&&selected.uuid)for(const p of primitivesForUuids(canvas?.primitives||[],[selected.uuid]))if((p.pinUuid||p.uuid)===selected.uuid&&!primitives.includes(p))primitives.push(p);
      if(!pcb){
        const busPrimSet=new Set(primitives);
        const addBusPrims=grp=>{for(const bp of grp.primitives||[])if(!busPrimSet.has(bp)){busPrimSet.add(bp);primitives.push(bp);}};
        if(selectedBus?.path===path)addBusPrims(selectedBus);
        const placements=sheetPlacements().entries.get(path)?.placements||[];
        const nativePath=options.getSheetInstance?.(path);
        const instance=placements.find(item=>item.nativePath===nativePath)||placements[0];
        for(const match of overviewConnectivity()?.matches||[]){
          if(match.net.busLane&&match.net.path===path&&(!instance||match.instanceId===instance.id))addBusPrims(match.net);
        }
        const activeNetIds=new Set([...nets.map(n=>n.id),...pinnedNets.keys()]);
        const activeNetNames=new Set();
        for(const n of [...nets,...pinnedNets.values()]){
          for(const nm of [n.name,...(n.names||[]),...(n.globalNames||[])].filter(Boolean)){
            const clean=nm.replace(/^\/+/,'').toLowerCase(),leaf=clean.slice(clean.lastIndexOf('/')+1);
            activeNetNames.add(clean);activeNetNames.add(leaf);
          }
        }
        for(const lane of netModel.busNets||[]){
          if(lane.path!==path)continue;
          const ln=String(lane.name||'').replace(/^\/+/,'').toLowerCase();
          if((lane.localNetIds||[]).some(id=>activeNetIds.has(id))||(ln&&(activeNetNames.has(ln)||activeNetNames.has(ln.slice(ln.lastIndexOf('.')+1)))))addBusPrims(lane);
        }
      }
      const terminals=selectedPin?.path===path?selectedPin.primitives:[];
      const groups=[...nets,...(primitives.length?[{primitives}]:[]),...(terminals.length?[{primitives:terminals}]:[])];
      const compared=groups.length?[]:comparisonObjects.filter(object=>object.path===path);
      const changedPrimitives=compared.length?primitivesForUuids(canvas?.primitives||[],new Set(compared.map(object=>object.uuid))):[];
      // A manual highlight keeps its usual palette. Clearing it reveals the diff again.
      if(changedPrimitives.length)groups.push({primitives:changedPrimitives});
      const netXray=pcb&&nets.length>0;
      const boardObjectHighlight=pcb&&groups.length>0&&!netXray;
      const partFocus=boardObjectHighlight&&(currentPart.some(part=>part.kind==='footprint')||
        highlightObjects.some(part=>part.path===path&&part.kind==='footprint'));
      if(scene?.setSelection){const picked=[...parts,...(!selectedPin&&selected?.path===path?[selected]:[])];const selection={references:[...new Set(picked.map(o=>o.reference).filter(Boolean))],uuids:[...new Set([...picked.map(o=>o.uuid),...(selectedPin?.sceneId?[selectedPin.sceneId]:terminals.map(p=>p.uuid))].filter(Boolean))],netCodes:nets.map(n=>n.code).filter(n=>Number.isSafeInteger(n)||typeof n==='string'&&/^[0-9]+$/.test(n)),netNames:nets.map(n=>n.name)};
        const color=boardObjectHighlight?'accent':netHighlightColor;
        if(scene.setSelectionPresentation)scene.setSelectionPresentation(selection,{color,dim:netXray,...(partFocus?{partFocus:true}:{})});
        else{scene.setNetHighlightColor?.(color);scene.setSelectionDim?.(netXray);scene.setSelection(selection);}}
      const mode=partFocus?'part-focus':changedPrimitives.length||boardObjectHighlight?'bright':highlightMode;
      const color=changedPrimitives.length?(comparisonChangeKind==='added'?'comparison-addition':'comparison'):
        boardObjectHighlight?'accent':parts.length&&!nets.length&&!terminals.length?'source':
        pcb&&netHighlightColor==='layer'?'layer':'accent';
      if(canvas?.setNetHighlights)canvas.setNetHighlights(groups,{mode,selectionColor:color});else canvas?.setNetHighlight(groups[0]||null,{isolate:false});
      if($('populationHighlight')){$('populationHighlight').hidden=false;$('populationHighlight').disabled=Boolean(scene);$('populationHighlight').setAttribute('aria-pressed',String(dnpHighlight));$('populationHighlight').title=`${dnpHighlight?'Hide':'Highlight'} DNP / DNI · ${objects.filter(o=>o.path===path&&['symbol','footprint'].includes(o.kind)&&o.populated===false).length} in selected assembly`;}
      const testpointToggle=$('highlightTestpoints');if(testpointToggle){const count=testpointsForPath(path).length;testpointToggle.setAttribute('aria-pressed',String(testpointHighlight));testpointToggle.title=`${testpointHighlight?'Hide':'Highlight'} testpoints · ${count} on this drawing`+(count>200?' (first 200 highlighted)':'');}
      const retained=pinnedNets.size>nets.length||highlightObjects.some(object=>object.path!==path);
      const counts=[];
      if(groups.length||dnpHighlight||testpointHighlight||retained)counts.push(nets.length+' nets',parts.length+' components/objects');
      if(dnpHighlight)counts.push(dnp.length+' DNP / DNI');
      if(testpointHighlight)counts.push(testpoints.length+' testpoints');
      if(retained)counts.push('other sheets retained');
      $('highlightSummary').textContent=counts.join(' · ')||'No highlights';
      if(highlightMenuActions)highlightMenuActions.hidden=!groups.length&&!retained&&!selected&&!dnpHighlight&&!testpointHighlight&&!pinnedClasses.size;
      if(highlightMenuConnections)highlightMenuConnections.hidden=!nets.some(net=>net.members.some(member=>member.position&&['pin','pad'].includes(member.kind)));
      localHighlightFit=Boolean(groups.length);syncHighlightFitAvailability(root.KiCadSheetOverview?.isOpen?.()?Boolean(highlightObjects.length||pinnedNets.size||selectedNet):undefined);
      if(nets.length)loadSavedTuningProfiles();
      if(traceImpedanceVisible())syncTraceImpedanceSelection();
      if(fastSIVisible()&&pcb&&nets.length)scheduleFastSIFollow(nets[0].name);
      const popupObjects=[...parts,...highlightObjects.filter(object=>object.path!==path)];
      const popupParts=popupObjects.filter(o=>o.reference&&['symbol','footprint'].includes(o.kind));
      highlightedPartNames.clear();
      for(const part of popupParts){
        if(!highlightedPartNames.has(part.path))highlightedPartNames.set(part.path,new Set());
        highlightedPartNames.get(part.path).add(part.reference);
      }
      root.KiCadWorkspaceChrome?.updateHighlights?.(document,{parts:popupParts.map(o=>o.reference),nets:(pcb?[...new Map([...pinnedNets.values(),...nets].map(net=>[net.id,net])).values()]:nets.length?nets:netHighlightSources()).map(net=>({id:net.id,name:netDisplayName(net),badges:netBadges(net)})),objectCount:popupObjects.length+(terminals.length?1:0)+(selectedBus?.path===path&&!nets.length?1:0),canFit:!$('fitHighlights').disabled,fit:()=>$('fitHighlights').click(),clear:clearHighlights,dpOffer:differentialPair?{label:'Highlight DP',title:'Highlight '+differentialPair.map(netDisplayName).join(' and '),action:highlightDifferentialPair}:null,protocolOffer:protocolGroup?{label:`Highlight ${protocolGroup.label} (${protocolGroup.nets.length})`,title:`Highlight all ${protocolGroup.nets.length} nets of ${protocolGroup.name}: `+protocolGroup.nets.map(netDisplayName).slice(0,12).join(', ')+(protocolGroup.nets.length>12?'…':''),action:highlightProtocolGroup}:null,resultsOffer:activeResultsOffer()});
      const matching=pcb?pcbHighlightedSheetMatches():netSheetMatches();
      const signature=JSON.stringify([...matching].map(([file,nets])=>[file,nets.map(net=>[net.id,netDisplayName(net)])]));
      if(signature!==sheetHighlightSignature){
        sheetHighlightSignature=signature;
        renderSheets();
        if(!pcb){
          for(const row of document.querySelectorAll('.project-file-tree-row[data-path]')){
            const active=matching.has(row.dataset.path);row.classList.toggle('net-occurrence',active);row.setAttribute('aria-description',active?'Contains highlighted net':'');
          }
        }
      }
      updateBomRowSelection();
      bomManager?.setSelection?.(selected?.kind==='pad'?objects.find(o=>o.path===selected.path&&o.id===selected.parentId)||selected:selected);
      if(!groups.length&&!selected)canvas?.cancelBoundsFit?.();
      if(!scene)canvas?.draw();options.onOverviewHighlights?.();
    }
    function partSelection(object){
      if(!object||!['symbol','footprint','pad'].includes(object.kind)||!object.reference)return null;
      const source=object.kind==='pad'?objects.find(item=>item.id===object.parentId&&item.kind==='footprint')||object:object;
      if(root.KiCadPairedReview?.partSelection)return root.KiCadPairedReview.partSelection(source,{objects,instancePath:options.getSheetInstance?.(source.path)});
      const symbolUuid=root.KiCadPairedReview?.symbolUuid?.(source)||symbolUuidFromPath(source);
      return {kind:'part',reference:source.reference,path:source.path,...(source.uuid?{uuid:source.uuid}:{}),...(symbolUuid?{symbolUuid}:{})};
    }
    function paintBomHover(parts){
      const canvas=getCanvas(),path=currentFile();
      if(!canvas)return;
      const ids=new Set(parts.filter(part=>part.path===path&&part.uuid).map(part=>part.uuid));
      if(!ids.size||scene){canvas.setHoverParts?.(null);return;}
      const geometry=[],unindexed=new Set();
      for(const id of ids){
        const owned=canvas.ownedGeometry?.get(id);
        if(owned?.length)geometry.push(...owned.slice(0,1800-geometry.length));
        else unindexed.add(id);
        if(geometry.length===1800)break;
      }
      if(unindexed.size&&geometry.length<1800)for(const primitive of canvas.primitives||[]){
        if(unindexed.has(primitive.uuid)||unindexed.has(primitive.ownerUuid))geometry.push(primitive);
        if(geometry.length===1800)break;
      }
      canvas.setHoverParts?.(geometry.length?geometry:null);
    }
    function hoverBomPart(selection){
      const api=root.KiCadPairedReview,parts=[];
      if(selection&&api?.validSelection(selection)){
        const items=selection.kind==='group'?selection.items:[selection],path=currentFile();
        for(const item of items){
          if(item.kind!=='part')continue;
          const exact=item.path===path&&item.uuid?objects.find(object=>object.path===path&&object.uuid===item.uuid&&object.reference===item.reference&&['symbol','footprint'].includes(object.kind)):null;
          const part=exact||api.relatedPart(objects,item).object;
          if(part?.path===path)parts.push(part);
        }
      }
      paintBomHover(parts);
    }
    function emitHighlightGroup(){
      const items=new Map();for(const object of highlightObjects){const item=partSelection(object);if(item&&root.KiCadPairedReview?.validSelection(item))items.set(JSON.stringify(item),item);}
      const hNets=highlightedNets();
      const skipConnected=hNets.length>1;
      for(const net of hNets){const item=netSelectionFor(net,skipConnected);if(root.KiCadPairedReview?.validSelection(item))items.set(JSON.stringify(item),item);}
      const shared=root.KiCadPairedReview.groupSelection([...items.values()]);if(shared.omittedItems)notice(`${shared.omittedItems} selections exceed the shared selection budget.`);publishSelection(shared.selection);
    }
    function highlightSheet(path,sheetObject=null,multi=$('multiHighlight').checked){
      const loaded=new Set(files.filter(f=>/\.(?:kicad_sch|sch|schdoc|dsn|edf)$/i.test(f.path)).map(f=>f.path)),paths=new Set();const pending=[path];
      while(pending.length&&paths.size<200){const next=pending.shift();if(!loaded.has(next)||paths.has(next))continue;paths.add(next);for(const link of objects)if(link.kind==='sheet'&&link.path===next){const target=sheetTarget(link);if(target&&!paths.has(target))pending.push(target);}}
      if(!paths.size){notice('This sheet file is not loaded. Open the project hierarchy before highlighting it.');return;}
      const members=objects.filter(o=>paths.has(o.path)).sort((a,b)=>Number(!['symbol','footprint'].includes(a.kind))-Number(!['symbol','footprint'].includes(b.kind)));if(sheetObject)members.unshift(sheetObject);
      if(!multi){pinnedNets.clear();pinnedClasses.clear();selectedNet=null;selectedBus=null;highlightObjects=[];}
      const unique=new Map(highlightObjects.map(o=>[o.id,o]));for(const object of members)if(unique.size<200)unique.set(object.id,object);highlightObjects=[...unique.values()];
      updateHighlights();renderObjects();navigation?.renderSearch();emitHighlightGroup();notice(`Sheet group: ${paths.size} loaded sheets, ${highlightObjects.length} objects${members.length>200?' (200-object limit)':''}. Reused sheets share a saved file view.`);
    }
    function clearSelection(){simulationNet=null;scene?.setAnchor?.(null);simulationView?.hide();
      if(selectedNet&&selectedNet!==followedNet)pinnedNets.set(selectedNet.id,selectedNet);
      selected=null;selectedPin=null;nativePick=null;selectedNet=null;selectedBus=null;dismissTouchPicker();
      const canvas=getCanvas();if(canvas){canvas.selected=null;canvas.hover=null;}
      $("selectionStatus").textContent="Select a part to inspect its properties.";
      properties();renderObjects();renderNets();updateHighlights();navigation?.renderSearch();emitHighlightGroup();draw();
    }
    function clearHighlights(){simulationNet=null;scene?.setAnchor?.(null);simulationView?.hide();selectedPin=null;selected=null;nativePick=null;followedNet=null;selectedBus=null;dismissTouchPicker();const canvas=getCanvas();if(canvas){canvas.selected=null;canvas.hover=null;}publishSelection({kind:'group',items:[]});dnpHighlight=testpointHighlight=false;$("highlightDnp").checked=false;$("populationHighlight")?.setAttribute("aria-pressed","false");pinnedNets.clear();pinnedClasses.clear();highlightObjects=[];selectedNet=null;connectionCursor=-1;activeConnection=null;canvas?.setNetHighlight(null);$("selectionStatus").textContent="Select a part to inspect its properties.";renderNets();renderNetClasses();renderObjects();properties();updateHighlights();navigation?.renderSearch();draw();}
    function resolveBusGroup(busObj){
      const path=busObj.path||currentFile(),ids=new Set(busObj.netIds||[]);
      const memberFold=new Set((busObj.busMembers||[]).map(m=>String(m).replace(/^\/+/,'').toLowerCase()));
      const nets=netModel.nets.filter(n=>n.path===path&&(ids.has(n.id)||memberFold.has(n.name.replace(/^\/+/,'').toLowerCase())||memberFold.has(n.name.slice(n.name.lastIndexOf('/')+1).toLowerCase())));
      const busObjs=objects.filter(o=>o.path===path&&(['bus','bus_entry'].includes(o.kind)||o.label===busObj.busName));
      return {nets,busObjs};
    }
    function highlightSearchObjects(items,multi,groupAll=false){
      const local=items.filter(o=>o.path===currentFile()).slice(0,200);
      const expandAll=Boolean(multi||groupAll);
      const derived=local.filter(o=>['net','netclass','bus','variable'].includes(o.kind));
      const parts=local.filter(o=>!['net','netclass','bus','variable'].includes(o.kind));
      if(!multi){highlightObjects=expandAll?parts.slice(0,200):(local[0]&&!['net','netclass','bus','variable'].includes(local[0].kind)?[local[0]]:[]);pinnedNets.clear();pinnedClasses.clear();selectedNet=null;selectedBus=null;}
      else{const map=new Map(highlightObjects.map(o=>[o.id,o]));for(const o of parts)map.set(o.id,o);highlightObjects=[...map.values()].slice(0,200);}
      const objMap=new Map(highlightObjects.map(o=>[o.id,o]));
      for(const item of expandAll?derived:derived.filter(o=>o===local[0])){
        if(item.kind==='net'){const net=netModel.nets.find(n=>n.path===currentFile()&&n.name===item.netName);if(net&&pinnedNets.size<200)pinnedNets.set(net.id,net);}
        else if(item.kind==='bus'){const {nets,busObjs}=resolveBusGroup(item);for(const net of nets)if(pinnedNets.size<200)pinnedNets.set(net.id,net);for(const bo of busObjs)if(objMap.size<200)objMap.set(bo.id,bo);}
        else if(item.kind==='variable'){const refSet=new Set(item.refObjectIds||[]);for(const o of objects)if(o.path===currentFile()&&refSet.has(o.id)&&objMap.size<200)objMap.set(o.id,o);}
        else if(pinnedClasses.size<64)pinnedClasses.set(JSON.stringify([item.path,item.className]),{path:item.path,name:item.className});
      }
      highlightObjects=[...objMap.values()].slice(0,200);
      if(!local.length)notice('No matches on the active drawing. Open a result before highlighting it.');else notice(`Group highlighted: ${highlightedNets().length} nets and ${highlightObjects.length} objects on this drawing${items.length>200?' (200-object limit)':''}.`);
      updateHighlights();renderNets();renderObjects();emitHighlightGroup();navigation?.renderSearch();
    }
    function selectSearchObject(object,multi,event,move=true){
      multi=Boolean(multi||event?.ctrlKey||event?.metaKey||event?.shiftKey);
      if(object.kind==='sheet'){selectObject(object,true,true,false,multi,true);highlightSheet(sheetTarget(object,files.map(f=>f.path)),object,multi);return;}
      if(/\.(?:kicad_pcb|pcbdoc|alg|mcm|brd)$/i.test(object.path)!==pcb){request(root.KiCadVSCodeContext?'open-project-drawing':'open-viewer-window',{repository,ref,file:object.path}).catch(error=>notice(error.message));notice(`Opening ${object.path} in another viewer; this result belongs to the other drawing type.`);return;}
      if(object.kind==='bus'){
        if(object.path!==currentFile())openSheet(object.path);
        const busIdx=sheetBusIndex(object.path),exactBus=busIdx.groups.find(g=>g.name===object.busName)||(object.uuid?busIdx.byUuid.get(object.uuid):null);
        if(exactBus){selectBus(exactBus,multi);if(move&&exactBus.position)focusDrawingGeometry(exactBus.primitives,exactBus.position);navigation?.renderSearch();return;}
        const {nets,busObjs}=resolveBusGroup(object);
        if(!multi){pinnedNets.clear();pinnedClasses.clear();highlightObjects=[];selectedNet=null;}
        for(const net of nets)if(pinnedNets.size<200)pinnedNets.set(net.id,net);
        const objMap=new Map(highlightObjects.map(o=>[o.id,o]));for(const bo of busObjs)if(objMap.size<200)objMap.set(bo.id,bo);highlightObjects=[...objMap.values()].slice(0,200);
        updateHighlights();renderNets();renderObjects();emitHighlightGroup();
        if(move&&nets[0])focusNet(nets[0]);else if(move&&object.position)focus(object.position);
        notice(`Bus ${object.busName}: ${nets.length} nets and ${busObjs.length} bus objects highlighted.`);
        navigation?.renderSearch();return;
      }
      if(object.kind==='variable'){
        if(object.path!==currentFile())openSheet(object.path);
        const refSet=new Set(object.refObjectIds||[]);const matched=objects.filter(o=>o.path===currentFile()&&refSet.has(o.id));
        if(!multi){pinnedNets.clear();pinnedClasses.clear();highlightObjects=[];selectedNet=null;}
        const objMap=new Map(highlightObjects.map(o=>[o.id,o]));for(const o of matched)if(objMap.size<200)objMap.set(o.id,o);highlightObjects=[...objMap.values()].slice(0,200);
        updateHighlights();renderObjects();emitHighlightGroup();
        if(move&&matched[0]?.position)focus(matched[0].position);
        notice(`Variable \${${object.varName}}${object.varValue?' = '+object.varValue:''}: ${matched.length} referencing objects highlighted.`);
        navigation?.renderSearch();return;
      }
      if(['net','netclass'].includes(object.kind)){
        if(object.path!==currentFile())openSheet(object.path);
        if(object.kind==='net'){const matches=netModel.nets.filter(n=>n.path===currentFile()&&n.name===object.netName);if(matches.length===1)selectNet(matches[0],move&&!scene,true,multi);else notice('The saved network is missing or ambiguous on this drawing.');}
        else{const key=JSON.stringify([object.path,object.className]),existed=pinnedClasses.has(key);if(!multi){pinnedNets.clear();pinnedClasses.clear();highlightObjects=[];selectedNet=null;}if(existed)pinnedClasses.delete(key);else pinnedClasses.set(key,{path:object.path,name:object.className});updateHighlights();renderNets();renderNetClasses();emitHighlightGroup();}
        navigation?.renderSearch();return;
      }
      let removed=false;if(multi){if(!highlightObjects.length&&selected&&selected.id!==object.id)highlightObjects.push(selected);const at=highlightObjects.findIndex(o=>o.id===object.id);if(at>=0){highlightObjects.splice(at,1);removed=true;}else if(highlightObjects.length<200)highlightObjects.push(object);}
      else{highlightObjects=[object];pinnedNets.clear();pinnedClasses.clear();}
      selectObject(object,false,move&&!(scene&&object.kind==='pad'),false,true,true);if(!multi)highlightObjects=[object];if(removed){selected=null;properties();}updateHighlights();renderObjects();emitHighlightGroup();navigation?.renderSearch();
    }
    function cycleConnection(step){const nets=highlightedNets();const seen=new Set(),members=nets.flatMap(n=>n.members).filter(m=>m.position&&['pin','pad'].includes(m.kind)&&!seen.has(JSON.stringify([m.uuid,m.position]))&&seen.add(JSON.stringify([m.uuid,m.position])));if(!members.length){notice('Select a net or class to navigate its connections.');return;}connectionCursor=connectionCursor<0?(step<0?members.length-1:0):(connectionCursor+step+members.length)%members.length;const member=members[connectionCursor];activeConnection=member;focus(member.position);$('selectionStatus').textContent=`Connection ${connectionCursor+1}/${members.length}: ${member.reference||''} ${member.pin||member.pad||''}`;}
    function renderNetClasses(){
      const path=currentFile(),select=$('netClassSelect'),highlight=$('highlightNetClass');
      if(classOptionsCache?.model!==netModel||classOptionsCache.path!==path||classOptionsCache.config!==classConfig){
        const names=new Set(),value=select.value;
        let limited=false;
        const add=name=>{
          if(names.size<512)names.add(name);
          else if(!names.has(name))limited=true;
        };
        for(const net of netModel.nets){
          if(net.path!==path)continue;
          for(const entry of net.classAssignments||[])add(entry.name);
          for(const name of projectNetClasses(net))add(name);
        }
        select.replaceChildren();
        for(const name of [...names].sort()){
          const option=make('option',name);
          option.value=name;select.append(option);
        }
        if(names.has(value))select.value=value;
        classOptionsCache={model:netModel,path,config:classConfig,names,limited};
      }
      const {names,limited}=classOptionsCache;
      highlight.disabled=!names.size;
      highlight.setAttribute('aria-pressed',String(pinnedClasses.has(JSON.stringify([path,select.value]))));
      const active=[...pinnedClasses.values()].filter(c=>c.path===path).map(c=>c.name).join(', ')||'none';
      $('netClassStatus').textContent=names.size||classConfig?
        [`Highlighted classes: ${active}.`,limited?'Showing up to 512 class names.':'',...(classConfig?.warnings||[])].filter(Boolean).join(' '):
        'Import .kicad_pro in Project search to use saved project net classes.';
    }
    function selectTerminal(object,pinNumber,primitives,move=false,emit=true,sceneId=null){
      if(!object||!primitives?.length)return false;
      const identity=root.KiCadPairedReview?.partSelection?.(object,{objects,instancePath:options.getSheetInstance?.(object.path)}),tstampPath=identity?.tstampPath||root.KiCadPairedReview?.tstampPath?.(object);
      const message={kind:'pin',path:object.path,reference:object.reference,pinNumber:String(pinNumber),ownerUuid:object.uuid,...(tstampPath?{tstampPath}:{}),...(identity?.rootUuid?{rootUuid:identity.rootUuid}:{}),...(identity?.unitPaths?{unitPaths:identity.unitPaths}:{}),...(primitives[0].uuid?{uuid:primitives[0].uuid}:{}),...(object.kind==='footprint'&&root.KiCadPairedReview?.symbolUuid(object)?{symbolUuid:root.KiCadPairedReview.symbolUuid(object)}:{})};
      if(!root.KiCadPairedReview?.validSelection(message))return false;
      selectedPin={...message,primitives,sceneId};selected=object;selectedNet=null;highlightObjects=[];pinnedNets.clear();pinnedClasses.clear();nativePick=null;
      const canvas=getCanvas();if(canvas)canvas.selected=null;
      const position=primitives[0].padCenter||primitives[0].start||object.position;if(move){if(scene)focusSceneGeometry(primitives,position,undefined,partBoardSide(object));else focusDrawingGeometry(primitives,position,partBoardSide(object),false);}
      updateHighlights();properties();
      showSimulation(primitives.map(p=>netForPrimitive(netModel,object.path,p)).find(Boolean)||null);$('selectionStatus').textContent=object.reference+' · '+(pcb?'pad ':'pin ')+pinNumber;if(!root.KiCadAndroidRuntime)inspector('properties');
      if(emit)publishSelection(message);if(scene)draw();return true;
    }
    function chooseTerminal(choice,move=false){const {object,pinNumber,primitive}=choice,primitives=primitivesForUuids(getCanvas()?.design?.primitives||[],[object.uuid]).filter(p=>!p.hidden&&!p.hole&&['pad','pin'].includes(p.kind)&&(p.ownerUuid||p.uuid)===object.uuid&&String(p.pinNumber??p.name??'')===String(pinNumber));return selectTerminal(object,pinNumber,primitives.length?primitives:[primitive],move);}
    function select3DTerminal(object,pinNumber,record){
      if(object?.parentId)object=objects.find(o=>o.id===object.parentId&&o.path===currentFile());
      if(!object)return false;
      const savedPadId=record.uuid&&record.uuid!==object.uuid?record.uuid:null;
      const at=record.at;
      const matches=primitivesForUuids(getCanvas()?.design?.primitives||[],[object.uuid]).filter(p=>!p.hidden&&!p.hole&&p.kind==='pad'&&(p.ownerUuid||p.uuid)===object.uuid&&String(p.pinNumber??p.name??'')===String(pinNumber)&&
        (savedPadId?p.uuid===savedPadId:!Array.isArray(at)||Math.hypot((p.padCenter?.x??Infinity)-at[0],(p.padCenter?.y??Infinity)-at[1])<1e-5));
      if(!matches.length&&Array.isArray(at)&&!savedPadId)return false;
      return selectTerminal(object,pinNumber,matches.length?matches:[record],false,true,savedPadId||record.id||null);
    }
    function selectNet(net,move=false,toggle=true,multi=$('multiHighlight').checked,inspect=!root.KiCadAndroidRuntime,instanceId=null,origin=null,copperPick=null){
      tracePickedCopper=copperPick?{net,copper:copperPick}:null;
      selectedPin=null;
      if(net?.kind==='schematic'){
        const path=options.getSheetInstance?.(net.path);
        const placement=path&&sheetPlacements().entries.get(net.path)?.placements.find(item=>item.nativePath===path);
        if(instanceId||placement)netInstances.set(net,instanceId||placement.id);
        else netInstances.delete(net);
        if(Number.isFinite(origin?.x)&&Number.isFinite(origin?.y))netOrigins.set(net,{x:origin.x,y:origin.y});else netOrigins.delete(net);
      }
      if(net&&multi){if(selectedNet&&selectedNet!==followedNet&&!pinnedNets.has(selectedNet.id)&&pinnedNets.size<200)pinnedNets.set(selectedNet.id,selectedNet);if(toggle&&pinnedNets.has(net.id)){pinnedNets.delete(net.id);selectedNet=null;}else{if(pinnedNets.size>=200){notice('At most 200 networks can be highlighted.');return;}pinnedNets.set(net.id,net);selectedNet=net;}}
      else{pinnedNets.clear();pinnedClasses.clear();highlightObjects=[];selectedNet=net;selectedBus=null;}
      followedNet=null;selected=null;nativePick=null;connectionCursor=-1;activeConnection=null;
      if(selectedNet&&move)focusNet(selectedNet,false);
      updateHighlights();$('selectionStatus').textContent=selectedNet?`${netDisplayName(selectedNet)} · ${selectedNet.kind==='pcb'?'PCB net':'sheet network'}`:'Net highlight cleared';properties();renderNets();renderObjects();if(!powerPane.hidden)renderPowerTree();if(selectedNet){if(inspect)inspector('properties');if(!multi)publishSelection(netSelectionFor(selectedNet));}if(multi)emitHighlightGroup();showSimulation(selectedNet);
    }
    let netColorsEnabled=false,netColorCache=null,netColorTicket=0,netColorDisposed=false,netColorSnapshot=ref;
    const netColorKey=JSON.stringify(['net-class-colors',provider,host,repository,rootFile]);
    try{netColorsEnabled=localStorage.getItem(netColorKey)==='true';}catch{}
    function applyNetColors(){
      const canvas=getCanvas();if(!canvas)return;
      const path=currentFile();if(netColorCache?.canvas===canvas&&netColorCache.model===netModel&&netColorCache.config===classConfig&&netColorCache.path===path&&netColorCache.enabled===netColorsEnabled)return;
      const colors=new Map();if(netColorsEnabled&&classConfig&&root.KiCadProjectSearch?.netClassColor)for(const net of netModel.nets){if(net.path!==path)continue;const color=root.KiCadProjectSearch.netClassColor(net.name,classConfig,pcb);if(!color)continue;for(const primitive of net.primitives){if(primitive.hole||primitive.frame)continue;if(pcb?!['track','arc','pad','via','zone','zone-outline'].includes(primitive.kind):!['wire','junction','pin','label','global_label','hierarchical_label'].includes(primitive.kind))continue;if(pcb&&primitive.layer&&!primitive.layer.endsWith('.Cu'))continue;colors.set(primitive,color);}}
      canvas.netClassColors=colors;netColorCache={canvas,model:netModel,config:classConfig,path,enabled:netColorsEnabled};
    }
    function updateNetColorToggle(){netColorButton.setAttribute('aria-pressed',String(netColorsEnabled));netColorButton.textContent=netColorsEnabled?'Net colors: on':'Net colors';netColorButton.title=classConfig?'Use saved '+(pcb?'PCB':'schematic')+' net-class colors; selection highlights take precedence':'Load the project’s saved net-class colors';}
    async function loadNetColors(path){
      const ticket=++netColorTicket;netColorButton.disabled=true;netColorButton.textContent='Loading net colors…';
      try{let snapshot=netColorSnapshot;if(!path){const inventory=await request('project-inventory',{repository,ref,file:rootFile});if(netColorDisposed||ticket!==netColorTicket)return;snapshot=inventory.snapshotRef||ref;netColorSnapshot=snapshot;const choices=(inventory.files||[]).filter(file=>/\.(?:kicad_pro|prjpcb)$/i.test(file.path));const exact=rootFile.replace(/\.(?:kicad_(?:sch|pcb)|schdoc|pcbdoc)$/i,'.kicad_pro'),matches=choices.filter(file=>file.path===exact);if(matches.length===1)path=matches[0].path;else if(choices.length===1)path=choices[0].path;else if(choices.length){netColorProject.replaceChildren();for(const file of choices){const option=make('option',file.path);option.value=file.path;netColorProject.append(option);}netColorProject.hidden=false;notice('Choose the project settings file for net-class colors.');return;}else throw new Error('No .kicad_pro settings file is available at this revision.');}
        const file=await request('project-file',{repository,ref:snapshot,file:path});if(netColorDisposed||ticket!==netColorTicket)return;const config=root.KiCadProjectSearch.parseNetClasses(file.content);navigation?.setClasses(config);if(!navigation){classConfig=config;applyNetColors();}netColorProject.hidden=true;notice('Net-class colors loaded from '+path+'. '+(config.warnings||[]).join(' '));getCanvas()?.draw();
      }catch(error){if(!netColorDisposed&&ticket===netColorTicket)notice('Net-class colors unavailable: '+error.message);}finally{if(!netColorDisposed&&ticket===netColorTicket){netColorButton.disabled=false;updateNetColorToggle();}}
    }
    const netColorButton=button('Net colors',async()=>{netColorsEnabled=!netColorsEnabled;try{localStorage.setItem(netColorKey,String(netColorsEnabled));}catch{}updateNetColorToggle();applyNetColors();getCanvas()?.draw();if(netColorsEnabled&&!classConfig)await loadNetColors();});netColorButton.id='netClassColors';netColorButton.setAttribute('aria-label','Toggle saved net-class colors');
    const netColorProject=make('select');netColorProject.id='netColorProject';netColorProject.setAttribute('aria-label','Project settings for net-class colors');netColorProject.hidden=true;netColorProject.onchange=()=>loadNetColors(netColorProject.value);netColorProject.onkeydown=event=>{if(event.key==='Enter')loadNetColors(netColorProject.value);};
    updateNetColorToggle();
    let netDesigns=new Map();
    function refreshNets(overview=false){
      const source=getCanvas()?.design;if(!source)return;
      const changed=source!==netSource;if(!changed&&!overview)return;
      const designs=options.getDesigns?.()||new Map([[currentFile(),source]]);
      if(!changed&&designs.size===netDesigns.size&&[...designs].every(([path,design])=>netDesigns.get(path)===design))return;
      if(changed&&options.initialNetModel&&source===options.initialDesign&&designs.size===1)netModel=options.initialNetModel;
      else netModel=netBuilder?netBuilder.build(files,designs):root.KiCadNetModel?root.KiCadNetModel.build(files,designs):{nets:[],warnings:[]};
      const netDesignsBefore=netDesigns;options.initialNetModel=null;netDesigns=new Map(designs);netSource=source;
      if(!changed){
        function remap(net){
          if(!net)return null;
          const local=netModel.nets.filter(candidate=>candidate.path===net.path);
          if(netDesignsBefore.get(net.path)===designs.get(net.path))return local.find(candidate=>candidate.id===net.id);
          const anchors=new Set(net.members.filter(member=>member.kind!=='pin').map(member=>member.uuid).filter(Boolean));
          const matches=local.filter(candidate=>candidate.members.some(member=>member.kind!=='pin'&&anchors.has(member.uuid)));
          return matches.length===1?matches[0]:null;
        }
        function remapSource(net){
          const updated=remap(net),instance=net&&netInstances.get(net);
          if(updated&&instance)netInstances.set(updated,instance);
          if(updated&&net&&netOrigins.has(net))netOrigins.set(updated,netOrigins.get(net));
          return updated;
        }
        const wasFollowed=selectedNet===followedNet;
        selectedNet=remapSource(selectedNet);
        if(wasFollowed)followedNet=selectedNet;
        pinnedNets=new Map([...pinnedNets.values()].map(remapSource).filter(Boolean).map(net=>[net.id,net]));
        return;
      }
      dismissTouchPicker();getCanvas()?.setNetNames?.(netModel.nets.filter(net=>net.path===currentFile()).map(net=>({...net,name:netDisplayName(net)})));selectedNet=null;activeConnection=null;getCanvas()?.setNetHighlight(null);renderNets();renderNetClasses();applyNetColors();updateHighlights();if(!powerPane?.hidden)renderPowerTree(true);}
    function navigate(tab,open=true){if(tab==='rules'){showRuleWindow();return;}navigatorTab=tab;for(const name of ["files","parts","sheets","nets","layers","search","bom"]){$(name+"Pane").hidden=name!==tab;$("nav"+name[0].toUpperCase()+name.slice(1)).setAttribute("aria-selected",String(name===tab));}showNavigator(open);if(tab==="files")loadProjectFiles();if(tab==="bom")renderBom(true);if(tab==="search")navigation?.renderSearch();if(tab==="rules")navigation?.renderRules();if(tab==="sheets")renderSheets();if(tab==="nets"){renderNets();$("netHelp").textContent=pcb?"Select a net to highlight its copper and inspect connections.":"Select a net to highlight it and mark matching sheets. Saved global labels and instance-scoped sheet pins link loaded sheets. Hidden power pins and buses are not resolved.";}}
    function selectObject(object, native = false, move = false, fromScene = false, retainHighlights = false, silent = false, inspect = true) {
      if(options.bomCompanion)inspect=false;
      const sheetNets=object?.kind==='sheet'?netHighlightSources():[];
      selectedPin=null;if(!object||!['bus','bus_entry'].includes(object.kind))selectedBus=null;
      selectedNet=null;activeConnection=null;if(!retainHighlights&&!$("multiHighlight").checked){pinnedNets.clear();pinnedClasses.clear();highlightObjects=[];}getCanvas()?.setNetHighlight(null);
      for(const net of sheetNets)pinnedNets.set(net.id,net);
      selected = object; nativePick = native ? null : nativePick;renderNets();
      if(simulationReport&&!silent){showSimulation(null);showDeviceSimulation(object);}
      if (!object) { $("selectionStatus").textContent = "Select a part to inspect its properties."; properties(); renderObjects();updateHighlights();if(!silent&&!retainHighlights&&!$("multiHighlight").checked)publishSelection({kind:"group",items:[]}); if(scene)draw(); return; }
      const part=partSelection(object)||(!object.parentId&&object.uuid?{kind:'object',path:object.path,uuid:object.uuid}:null);if(part&&!silent&&root.KiCadPairedReview?.validSelection(part))publishSelection(part);
      $("selectionStatus").textContent = `${object.label} · ${object.kind}${object.populated === false ? " · DNP" : ""}`;
      properties(); if(inspect&&!root.KiCadAndroidRuntime)inspector("properties"); renderObjects();
      if (object.path !== currentFile()) {
        openSheet(object.path, object.position);return;
      }
      if (scene) {if (!fromScene&&!scene.setSelection&&object.reference)scene.selectReference?.(object.reference);if(move){const geometry=object.uuid?primitivesForUuids(getCanvas()?.primitives||getCanvas()?.design?.primitives||[],[object.uuid]):[];focusSceneGeometry(geometry,object.position,object.reference,partBoardSide(object));}}
      else {
        const canvas = getCanvas();
        if (native && object.position && canvas?.layers?.query_point) {
          const hit = canvas.layers.query_point(object.position).find((entry) => resolveObject(objects, object.path, entry.bbox?.context)?.id === object.id);
          if (hit?.bbox) {programmaticPick=true;try{canvas.select(hit.bbox,{draw:false});}finally{programmaticPick=false;}}
        }
        if (move && object.position) {
          const geometry=object.uuid?primitivesForUuids(canvas?.primitives||canvas?.design?.primitives||[],[object.uuid]):[];focusDrawingGeometry(geometry,object.position,partBoardSide(object),false);
        }
      }
      updateHighlights();
      if(scene)draw();
      else if(move&&pcb&&object.kind==='footprint')getCanvas()?.draw();
    }
    function netSelectionFor(net,skipConnected=false){
      if(!net||!root.KiCadPairedReview?.netSelection)return null;
      const connectedNets=!skipConnected&&net.kind==='schematic'?overviewConnectivity([net])?.matches?.map(m=>m.net).filter(Boolean):undefined;
      return root.KiCadPairedReview.netSelection(net,objects,{instancePath:options.getSheetInstance?.(net.path),connectedNets});
    }
    let incomingWindowSelectionDepth=0;
    function publishSelection(selection){
      if(incomingWindowSelectionDepth)return;
      netQuickView?.relinkFromMain?.(selection);
      options.onSelection?.(selection);
    }
    function applyWindowSelection(selection){
      const incoming=!crossSelectionDepth;
      incomingWindowSelectionDepth++;
      let result;
      try{result=withCrossSelection(()=>applyWindowSelectionState(selection));}
      finally{incomingWindowSelectionDepth--;}
      if(result&&incoming)netQuickView?.relinkFromMain?.(selection);
      return result;
    }
    function applyWindowSelectionState(selection){
      if(selection===null){clearHighlights();return true;}
      if(!root.KiCadPairedReview?.validSelection(selection))return false;
      if(selection.kind==='object'){
        if(selection.path!==currentFile())return false;
        const geometry=primitivesForUuids(getCanvas()?.primitives||[],[selection.uuid]).filter(p=>(p.pinUuid||p.uuid)===selection.uuid&&!p.hidden&&!p.hole&&!p.frame);if(!geometry.length)return false;
        const primitive=geometry[0],object=(primitive.kind==='sheet-pin'?null:resolveObject(objects,selection.path,{uuid:selection.uuid}))||{id:'geometry:'+selection.uuid,path:selection.path,uuid:selection.uuid,kind:primitive.kind||primitive.type,label:primitive.kind||primitive.type,properties:{Layer:primitive.layer||''},position:primitive.padCenter||primitive.start||primitive.points?.[0]||null};
        selectObject(object,true,false,Boolean(scene),false,true);return true;
      }
      const same=item=>/\.(?:kicad_pcb|pcbdoc|brd|alg|mcm)$/i.test(item.path)===pcb;
      const part=item=>{const uuid=item.kind==='pin'?item.ownerUuid:item.uuid;const matches=objects.filter(o=>o.path===item.path&&!o.parentId&&o.kind===(pcb?'footprint':'symbol')&&(uuid?o.uuid===uuid:o.reference===item.reference));return matches.length===1?matches[0]:null;};
      const net=item=>{
        const matches=netModel.nets.filter(n=>n.path===item.path&&(n.name===item.netName||n.names?.includes(item.netName)));
        if(matches.length===1)return matches[0];
        if(!matches.length){
          const byName=netModel.nets.filter(n=>n.name===item.netName||n.names?.includes(item.netName)||(item.qualifiedNetName&&n.name===item.qualifiedNetName));
          if(byName.length===1)return byName[0];
        }
        return null;
      };
      if(selection.kind==='group'){
        if(!selection.items.length){clearHighlights();return true;}
        const parts=[],nets=[],errors=[];for(const item of selection.items){
          if(item.kind==='pin'){errors.push('Select one pin to cross-select its exact terminal.');continue;}
          if(same(item)){const object=item.kind==='part'?part(item):null,n=item.kind==='net'?net(item):null;if(object)parts.push(object);else if(n)nets.push(n);else errors.push('Saved object is missing or ambiguous.');}
          else {const match=item.kind==='part'?root.KiCadPairedReview.relatedPart(objects,item):root.KiCadPairedReview.relatedNet(netModel.nets,objects,item,currentFile());if(match.object)parts.push(match.object);else if(match.net)nets.push(match.net);else errors.push(match.error);}
        }
        const path=[...parts,...nets].find(x=>x.path===currentFile())?.path||parts[0]?.path||nets[0]?.path;if(path&&path!==currentFile())openSheet(path);
        pinnedClasses.clear();pinnedNets.clear();selectedNet=null;highlightObjects=[...new Set(parts)];for(const n of nets)pinnedNets.set(n.id,n);selected=highlightObjects.find(o=>o.path===currentFile())||null;activeConnection=null;connectionCursor=-1;updateHighlights();renderObjects();renderNets();properties();navigation?.renderSearch();if(selected){if(scene){const geometry=selected.uuid?primitivesForUuids(getCanvas()?.primitives||getCanvas()?.design?.primitives||[],[selected.uuid]):[];focusSceneGeometry(geometry,selected.position,selected.reference,partBoardSide(selected));}else if(selected.position){const geometry=selected.uuid?primitivesForUuids(getCanvas()?.primitives||getCanvas()?.design?.primitives||[],[selected.uuid]):[];focusDrawingGeometry(geometry,selected.position,partBoardSide(selected),false);}}notice(errors.length?errors.filter(Boolean).join(' '):'');draw();return Boolean(parts.length||nets.length);
      }
      if(!same(selection))return highlightRelated(selection);
      const path=selection.path;if(path!==currentFile()&&model.sheets.some(s=>s.path===path))openSheet(path);refreshNets();
      if(selection.kind==='net'){const match=net(selection);if(!match){notice('Saved net is missing or ambiguous in this drawing.');return false;}selectNet(match,true,false,false);return true;}
      const object=part(selection);if(!object){notice('Saved component is missing or ambiguous in this drawing.');return false;}
      if(selection.kind==='pin'){const primitives=primitivesForUuids(getCanvas()?.primitives||[],[object.uuid]).filter(p=>!p.hidden&&!p.hole&&(p.ownerUuid||p.uuid)===object.uuid&&['pad','pin'].includes(p.kind)&&String(p.pinNumber??p.name??'')===String(selection.pinNumber));return selectTerminal(object,selection.pinNumber,primitives,true,false);}
      pinnedNets.clear();pinnedClasses.clear();highlightObjects=[object];selectObject(object,true,true,false,true);return true;
    }
    function highlightRelated(selection){return withCrossSelection(()=>highlightRelatedState(selection));}
    function highlightRelatedState(selection) {
      if(selection?.kind==='object')return applyWindowSelection(selection);
      if(selection?.kind==='pin'){
        if(!root.KiCadPairedReview?.validSelection(selection))return false;
        const fromSchematic=/\.(?:kicad_sch|sch|schdoc)$/i.test(selection.path),part={kind:'part',path:selection.path,reference:selection.reference,...(fromSchematic?{uuid:selection.ownerUuid||selection.uuid}:selection.symbolUuid?{symbolUuid:selection.symbolUuid}:{})};
        if(selection.tstampPath)part.tstampPath=selection.tstampPath;if(selection.rootUuid)part.rootUuid=selection.rootUuid;if(selection.unitPaths)part.unitPaths=selection.unitPaths;
        const parent=root.KiCadPairedReview.relatedPart(objects,part);if(!parent.object){notice(parent.error);return false;}
        if(parent.object.path!==currentFile())openSheet(parent.object.path);
        const designs=new Map(options.getDesigns?.()||[]);designs.set(currentFile(),getCanvas()?.design);
        const result=root.KiCadPairedReview.relatedPin(objects,designs,selection);if(!result.object){notice(result.error);return false;}if(result.object.path!==currentFile())openSheet(result.object.path);
        notice('');return selectTerminal(result.object,result.pinNumber,result.primitives,true,false);
      }

      if(selection?.kind==='group'){
        if(!root.KiCadPairedReview?.validSelection(selection))return false;
        if(selection.items.every(item=>/\.(?:kicad_pcb|brd|pcbdoc)$/i.test(item.path)===pcb))return applyWindowSelectionState(selection);
        refreshNets();
        const result=root.KiCadPairedReview?.relatedGroup?.(objects,netModel.nets,selection,currentFile()||rootFile);
        if(!result)return false;
        const matched=[...result.objects,...result.nets],path=matched.some(o=>o.path===currentFile())?currentFile():matched[0]?.path;
        if(path&&path!==currentFile())openSheet(path);
        pinnedClasses.clear();pinnedNets.clear();selectedNet=null;highlightObjects=result.objects.slice(0,200);for(const net of result.nets)pinnedNets.set(net.id,net);
        selected=highlightObjects.find(o=>o.path===currentFile())||null;activeConnection=null;connectionCursor=-1;
        updateHighlights();renderObjects();renderNets();properties();navigation?.renderSearch();
        if(selected){
          if(scene){const geometry=selected.uuid?primitivesForUuids(getCanvas()?.primitives||getCanvas()?.design?.primitives||[],[selected.uuid]):[];focusSceneGeometry(geometry,selected.position,selected.reference,partBoardSide(selected));}
          else if(selected.position){const geometry=selected.uuid?primitivesForUuids(getCanvas()?.primitives||getCanvas()?.design?.primitives||[],[selected.uuid]):[];focusDrawingGeometry(geometry,selected.position,partBoardSide(selected),false);}
        }
        draw();
        notice(result.errors.length?`${matched.length} related objects/networks highlighted; ${result.errors.length} mapping warnings (missing or ambiguous selections).`:'');return true;
      }
      if (selection?.kind === "net") {
        refreshNets();
        const result=root.KiCadPairedReview?.relatedNet?.(netModel.nets,objects,selection,currentFile()||rootFile);
        if(!result?.net){notice(result?.error||'The related net could not be found unambiguously.');return false;}
        const id=result.net.id;if(result.net.path!==currentFile())openSheet(result.net.path);
        const net=netModel.nets.find(item=>item.id===id);if(!net){notice('The related net changed while opening its sheet.');return false;}
        notice('');selectNet(net,true,false,false);return true;
      }
      // BoM and same-surface panes carry an exact saved object, not a request
      // to map to the opposite schematic/PCB representation.
      const sameSurface=root.KiCadPairedReview?.validSelection(selection)&&selection.kind==='part'&&selection.uuid&&(pcb?/\.(?:kicad_pcb|brd|pcbdoc)$/i.test(selection.path):/\.(?:kicad_sch|sch|schdoc)$/i.test(selection.path))
        ?objects.filter(object=>object.path===selection.path&&object.uuid===selection.uuid&&object.reference===selection.reference&&object.kind===(pcb?'footprint':'symbol')):[];
      let result = sameSurface.length===1?{object:sameSurface[0]}:root.KiCadPairedReview?.relatedPart?.(objects,selection) || relatedFallback(objects,selection);
      if(!result?.object&&selection?.kind==='part'&&selection.reference){
        const refMatches=objects.filter(object=>object.kind===(pcb?'footprint':'symbol')&&object.reference===selection.reference);
        if(refMatches.length===1)result={object:refMatches[0]};
      }
      if (!result?.object) { notice(result?.error || "The related part could not be found unambiguously."); return false; }
      if(result.object.path&&result.object.path!==currentFile()&&model.sheets.some(s=>s.path===result.object.path))openSheet(result.object.path);
      notice("");pinnedNets.clear();pinnedClasses.clear();highlightObjects=[result.object];selectObject(result.object,true,true,false,true);return true;
    }
    let renderedObjects=null,explorerIndex=null;
    function renderObjects() {
      const list = $("objectList");
      const input=$("partSearch"),query=input.value.trim(),type=$("objectFilter").value;
      const file = currentFile() || rootFile;
      testpointsForPath(file);
      const highlightedTestpoints=new Set(testpointHighlight?testpointsForPath(file).slice(0,200):[]);
      const all=$('allSheets').checked,grouped=new Set(highlightObjects.map(item=>item.id));
      const press=(row,item)=>{
        const active=selected?.id===item.id||grouped.has(item.id)||item.path===file&&highlightedTestpoints.has(item);
        const value=String(active);
        if(row.getAttribute('aria-pressed')===value)return;
        row.classList.toggle('selected',active);row.setAttribute('aria-pressed',value);
      };
      if(renderedObjects?.objects===objects&&renderedObjects.netModel===netModel&&renderedObjects.file===file&&
        renderedObjects.query===query&&renderedObjects.type===type&&renderedObjects.all===all&&renderedObjects.classConfig===classConfig){
        for(const [row,item] of renderedObjects.rows)press(row,item);
        return;
      }
      list.replaceChildren();
      renderedObjects={objects,netModel,file,query,type,all,classConfig,rows:[]};
      let visible=objects.filter(item=>(all||item.path===file)&&
        (type==="testpoints"?testpointIds.has(item.id):type==="parts"?["symbol","footprint"].includes(item.kind):type==="all"||item.kind===type));
      let total=visible.length,error=null,warnings=[];
      const search=root.KiCadProjectSearch;
      if(query&&search){
        if(explorerIndex?.objects!==objects||explorerIndex.netModel!==netModel||explorerIndex.file!==file||
           explorerIndex.type!==type||explorerIndex.all!==all||explorerIndex.classConfig!==classConfig){
          const index=search.createIndex(visible,{sheets:model.sheets,netNamesFor:item=>netsForObject(item).map(net=>net.name),netClasses:classConfig});
          explorerIndex={objects,netModel,file,type,all,classConfig,index};
        }
        const result=search.search(explorerIndex.index,query,{limit:500,preferredPath:file});
        visible=result.results.map(match=>match.object);
        ({total,error,warnings}=result);
      }
      input.setAttribute('aria-invalid',String(Boolean(error)));
      $("objectCount").title=warnings.join(' ');
      $("objectCount").textContent=error||total+(total===1?' object':' objects')+(total>500?' · first 500 shown; narrow your search':'');
      for (const item of visible.slice(0,500)) {
        const row = button("", event => $("multiHighlight").checked||event?.ctrlKey||event?.metaKey||event?.shiftKey?selectSearchObject(item,true):selectObject(item, true, true)); row.className = `object-row${item.populated === false ? " dnp" : ""}`;
        press(row,item);renderedObjects.rows.push([row,item]);
        const symbol=make("span");symbol.className="row-icon";if(root.KiCadUIIcons)symbol.append(root.KiCadUIIcons.icon(iconFor(item.kind)));const copy=make("span");copy.className="row-copy";const linked=type==='testpoints'?netsForObject(item):[];copy.append(make("strong",item.label),make("small",`${item.properties.Value||item.kind}${type==='testpoints'?' · '+(linked.length?linked.slice(0,3).map(netDisplayName).join(', '):'No resolved net'):''}${all?` · ${item.path}`:""}`));row.append(symbol,copy);list.append(row);
      }
      if (!error&&!visible.length) list.append(make("p",type==='testpoints'?(testpointsForPath(file).length?'No testpoints match this search.':'No saved testpoints found on this drawing.'):'No objects match this search.'));
    }
    function updateSheetNavigation(){
      if(pcb)return;const active=currentFile()||rootFile,home=rootSheetPath(rootFile,objects,files);
      $('sheetBack').disabled=!sheetVisits.target(-1);$('sheetForward').disabled=!sheetVisits.target(1);
      const parent=sheetParent();$('sheetUp').disabled=!parent.path;$('sheetUp').title=parent.path?'Parent sheet: '+parent.path:parent.error;
      $('sheetHome').disabled=!home||home===active;$('sheetHome').title=home?'Root sheet: '+home:'Root sheet is ambiguous or cyclic';
    }
    function historySheet(delta){
      const path=sheetVisits.move(delta);if(!path)return;
      try{followSheet(path);pointerWorld=null;}catch(error){sheetVisits.move(-delta);notice(error.message);}updateSheetNavigation();
    }
    function homeSheet(){const home=rootSheetPath(rootFile,objects,files);if(home){followSheet(home);pointerWorld=null;}else{navigate('sheets');notice('The loaded hierarchy has no unambiguous root sheet. Choose a sheet in the navigator.');}}
    function followSheet(path,netId,context){return keepPropertiesView(()=>navigateToSheet(path,netId,context));}
    function navigateToSheet(path,netId,context){
      if(!files.some(f=>f.path===path&&/\.(?:kicad_sch|sch|schdoc)$/i.test(path)))return false;
      // Keep the original seeds even when this occurrence has no connected net.
      if(selectedNet?.kind==='schematic'&&selectedNet!==followedNet)pinnedNets.set(selectedNet.id,selectedNet);
      if(netId&&!context){
        const matches=overviewConnectivity()?.matches.filter(match=>match.net.path===path&&match.net.id===netId);
        const placements=sheetPlacements().entries.get(path)?.placements||[];
        const current=options.getSheetInstance?.(path);
        const matching=placements.filter(placement=>matches?.some(match=>match.instanceId===placement.id));
        if(matching.length===1&&matching[0].nativePath&&matching[0].nativePath!==current)context={instancePath:matching[0].nativePath};
      }
      selected=selectedPin=nativePick=selectedNet=followedNet=selectedBus=null;
      highlightObjects=[];pinnedClasses.clear();connectionCursor=-1;activeConnection=null;
      const canvas=getCanvas();if(canvas){canvas.selected=null;canvas.hover=null;}
      openSheet(path,undefined,context);
      refreshNets();
      const nets=localSchematicNets();
      followedNet=selectedNet=nets.find(net=>net.id===netId)||nets[0]||null;
      updateHighlights();properties();renderObjects();renderNets();showSimulation(selectedNet);
      $('selectionStatus').textContent=selectedNet?netDisplayName(selectedNet)+' · sheet network':'Select a part to inspect its properties.';
      if(selectedNet&&netId)focusNet(selectedNet);
      if(nets.length===1)publishSelection(netSelectionFor(selectedNet));
      else if(nets.length)emitHighlightGroup();
      else publishSelection({kind:'group',items:[]});
      return true;
    }
    function renderSheets(){updateSheetNavigation();
      const list=$("sheetList");list.replaceChildren();
      const chromeMode=Boolean(document.body?.hasAttribute?.('data-workspace-chrome'));
      const hier=effectiveSheetHierarchy();
      const query=$("sheetSearch").value.trim(),sheets=hier.sheets,links=hier.links;
      const occurrenceEntries=sheetPlacements().entries;
      const entries=sheetEntries(sheets,links,query,collapsedSheets),toggles=new Map(),netSheets=pcb?pcbHighlightedSheetMatches():netSheetMatches(),home=rootSheetPath(hier.sheets[0]?.path||rootFile,links,hier.files.length?hier.files:files),pages=savedSheetPages(hier.files.length?hier.files:files,links,home,parseVariableSource);
      const controls=make('div');controls.className='sheet-tree-controls';
      const expand=button('Expand all',()=>{collapsedSheets.clear();renderSheets();});
      const collapse=button('Collapse all',()=>{expandedSheetOccurrences.clear();for(const sheet of sheets)collapsedSheets.add(sheet.path);renderSheets();});
      expand.disabled=collapse.disabled=Boolean(query)||!links.length;controls.append(expand,collapse);list.append(controls);
      const rows=make('div');rows.className='sheet-tree';rows.setAttribute('role','list');rows.setAttribute('aria-label','Schematic sheet hierarchy');list.append(rows);
      let fallbackPage=0;
      for(const entry of entries){
        const row=make('div');row.className='sheet-row';row.style.paddingLeft=Math.min(entry.depth,12)*(chromeMode?14:12)+'px';row.setAttribute('role','listitem');
        if(entry.unavailable){
          const missing=button(entry.link.label||entry.target.split('/').pop(),()=>selectObject(entry.link,true,true));missing.className='sheet-open sheet-missing';missing.title=`${entry.target} — referenced file was not loaded. Locate its sheet symbol.`;missing.setAttribute('aria-label',`${missing.textContent}, file unavailable. Locate sheet symbol`);
          const mark=make('span','!');mark.className='sheet-status';const spacer=make('span');spacer.className='sheet-toggle';row.append(spacer,missing,mark);rows.append(row);continue;
        }
        fallbackPage++;
        const {sheet,parents,hasChildren}=entry;
        const toggle=button(hasChildren?(collapsedSheets.has(sheet.path)&&!query?'▸':'▾'):'',()=>{if(collapsedSheets.has(sheet.path))collapsedSheets.delete(sheet.path);else collapsedSheets.add(sheet.path);renderSheets().get(sheet.path)?.focus();});
        toggle.className='sheet-toggle';if(hasChildren)toggle.setAttribute('aria-label',(collapsedSheets.has(sheet.path)?'Expand ':'Collapse ')+(sheet.label||sheet.path)+' child sheets');toggle.disabled=!hasChildren||Boolean(query);toggle.title=hasChildren?`${collapsedSheets.has(sheet.path)?'Expand':'Collapse'} ${sheet.label||sheet.path.split('/').pop()}`:'';
        if(hasChildren)toggle.setAttribute('aria-expanded',String(!collapsedSheets.has(sheet.path)||Boolean(query)));toggles.set(sheet.path,toggle);
        const active=!pcb&&sheet.path===currentFile(),open=button('',event=>{if(pcb){selectBlockItems(sheet.path,{target:event?.altKey?'nets':'parts',additive:Boolean(event?.ctrlKey||event?.metaKey||event?.shiftKey)});return;}if(event?.ctrlKey||event?.metaKey)highlightSheet(sheet.path,null,true);else followSheet(sheet.path);});open.className='sheet-open'+(active?' selected':'')+(netSheets.has(sheet.path)?' net-sheet-match':'');open.setAttribute('aria-current',active?'page':'false');open.title=pcb?`${sheet.path} · Click to highlight block components on board (Alt+click for nets)`:sheet.path;open.setAttribute('aria-description',pcb?'Click to select block components in Layout/3D':('Ctrl/⌘-click to add this sheet and its children to highlights without leaving the current drawing'));
        const numbers=[...(pages.get(sheet.path)||[])];
        const name=make('span',sheet.label||sheet.path.split('/').pop());name.className='sheet-name';
        const annotations=[];
        if(chromeMode){
          const pageText=numbers.length?(numbers.length>1?numbers[0]+'+'+(numbers.length-1):numbers[0]):String(fallbackPage);
          const pageNum=make('span',pageText);pageNum.className='sheet-page-num';pageNum.title=numbers.length?((numbers.length===1?'Saved sheet page: ':'Saved sheet pages: ')+numbers.join(', ')):'Page '+pageText;
          open.append(pageNum,name);
          annotations.push(pageNum.title);
        }else{
          const icon=make('span');icon.className='sheet-icon';if(root.KiCadUIIcons)icon.append(root.KiCadUIIcons.icon('sheet'));else icon.textContent='▤';
          open.append(icon,name);
          if(sheet.path===home){const badge=make('span','Root');badge.className='sheet-badge';badge.title='Root sheet';open.append(badge);annotations.push('root sheet');}
          if(numbers.length){const badge=make('span',numbers.length>1?numbers[0]+' +'+(numbers.length-1):numbers.join(', '));badge.className='sheet-badge';badge.title=(numbers.length===1?'Saved sheet page: ':'Saved sheet pages: ')+numbers.join(', ');open.append(badge);annotations.push(badge.title);}
        }
        if(annotations.length)open.setAttribute('aria-label',(sheet.label||sheet.path.split('/').pop())+' · '+annotations.join(' · ')+(netSheets.has(sheet.path)?' · highlighted net present':''));
        if(netSheets.has(sheet.path)){const badge=make('span','●');badge.className='sheet-net-badge';badge.title='Highlighted in block: '+(netSheets.get(sheet.path).map(netDisplayName).join(', ')||'selected components');open.append(badge);if(!annotations.length)open.setAttribute('aria-label',`${sheet.label} · highlighted net present`);}
        row.append(toggle,open);
        const occurrences=occurrenceEntries.get(sheet.path)?.placements||[];
        if(occurrences.length>1){const expanded=expandedSheetOccurrences.has(sheet.path),instances=button(`${occurrences.length}× ${expanded?'▾':'▸'}`,()=>{if(expandedSheetOccurrences.has(sheet.path))expandedSheetOccurrences.delete(sheet.path);else expandedSheetOccurrences.add(sheet.path);renderSheets().get('occurrences:'+sheet.path)?.focus();});toggles.set('occurrences:'+sheet.path,instances);instances.setAttribute('aria-controls','sheet-occurrences-'+encodeURIComponent(sheet.path));instances.className='sheet-occurrences-toggle';instances.setAttribute('aria-expanded',String(expanded));instances.setAttribute('aria-label',`${expanded?'Hide':'Show'} ${occurrences.length} occurrences of ${sheet.label}`);if(!chromeMode)instances.textContent=`${occurrences.length} instances ${expanded?'▾':'▸'}`;row.append(instances);}
        else if(!chromeMode)for(const parent of parents.slice(0,1)){const locate=button('◎',()=>selectObject(parent,true,true));locate.className='sheet-locate';locate.title=`Locate ${parent.label||'sheet symbol'} in ${parent.path}`;locate.setAttribute('aria-label',locate.title);row.append(locate);}
        if(!chromeMode){
          const source=make('a','↗');source.className='sheet-source';source.title=`Open source: ${sheet.path}`;source.setAttribute('aria-label',source.title);source.href=(provider==='gitlab'?`${host}/${repository}/-/blob/`:`https://github.com/${repository}/blob/`)+encodeURIComponent(ref)+'/'+sheet.path.split('/').map(encodeURIComponent).join('/');source.target='_blank';source.rel='noopener noreferrer';
          row.append(source);
        }
        rows.append(row);
        if(occurrences.length>1&&expandedSheetOccurrences.has(sheet.path)){
          const group=make('div');group.className='sheet-occurrence-list';group.id='sheet-occurrences-'+encodeURIComponent(sheet.path);group.style.marginLeft=Math.min(entry.depth+1,13)*(chromeMode?14:12)+18+'px';group.setAttribute('role','group');group.setAttribute('aria-label',sheet.label+' occurrences');
          for(const placement of occurrences){const occurrence=button(placement.label,ev=>{if(pcb)selectBlockItems(sheet.path,{target:ev?.altKey?'nets':'parts',occurrence:placement,additive:Boolean(ev?.ctrlKey||ev?.metaKey||ev?.shiftKey)});else followSheet(sheet.path,undefined,{instancePath:placement.nativePath||undefined});});occurrence.className='sheet-occurrence';occurrence.title=placement.label;occurrence.setAttribute('data-instance-id',placement.id);occurrence.setAttribute('aria-current',active&&options.getSheetInstance?.(sheet.path)===placement.nativePath?'page':'false');group.append(occurrence);}rows.append(group);
        }
      }
      if(!entries.length)rows.append(make('p','No matching sheets.'));
      $("sheetCount").textContent=query?`${entries.filter(entry=>!entry.unavailable).length} matching sheets`:`${sheets.length} sheet${sheets.length===1?'':'s'}`;
      $("sheetHelp").textContent=netSheets.size?`● Highlighted items appear in ${netSheets.size} block${netSheets.size===1?'':'s'}.`:(chromeMode?'':'Click to open · Ctrl/⌘-click to add sheet groups to highlights · ◎ locate in parent');
      $("sheetHelp").hidden=Boolean(chromeMode&&!netSheets.size);
      $("sheetHelp").title=sheets.length===1?'Only one schematic is loaded. Parent discovery is limited to the same repository directory.':'Reused sheets share a file view; instance-specific connectivity is not resolved.';
      publishHierarchy();return toggles;
    }
    function boardAnalytics(file=pcb?files.find(f=>f.path===currentFile()):null,getTree){
      if(!file||!root.KiCadBomAnalytics)return null;
      const cached=analyticsCache.get(file.path);if(cached?.content===file.content)return cached.result;
      let result;
      try{result=getTree?root.KiCadBomAnalytics.boardTree(getTree()):root.KiCadBomAnalytics.board(file.content);}catch(error){result={error:error.message};}
      if(files.includes(file))analyticsCache.set(file.path,{content:file.content,result});
      return result;
    }
    let closeProjectAnalytics=null;
    function openProjectAnalytics(){
      const api=root.KiCadBomAnalytics,session=root.KiCadProjectAnalyticsSession;
      if(!api||!session)return;
      const sourceObjects=objects,variantName=model.variants.find(item=>item.id===variant)?.name||'Saved design';
      const activePath=currentFile();
      const boardPaths=[...new Set([...files.map(file=>file.path),options.pairedFile])].filter(path=>typeof path==='string'&&/\.kicad_pcb$/i.test(path)&&KiCadBrowserData.validPath(path));
      const boardPath=pcb?activePath:KiCadBrowserData.matchingDrawingPath(boardPaths,rootFile)||
        options.pairedFile||rootFile.replace(/\.kicad_sch$/i,'.kicad_pcb');
      const canReadBoard=/\.kicad_pcb$/i.test(boardPath)&&KiCadBrowserData.validPath(boardPath);
      const prepare=async()=>{
        const report={repository,ref,activePath,variantName,theme:document.body.dataset?.uiTheme,boardPath:canReadBoard?boardPath:null};
        try{
          const kind=pcb?'footprint':'symbol';
          const bom=api.bom(sourceObjects.filter(object=>object.kind===kind));
          const tally=new Map(),prefixMap=new Map();
          const prefixCategory={R:'Resistors',C:'Capacitors',L:'Inductors',U:'ICs / Modules',IC:'ICs',D:'Diodes / LEDs',LED:'LEDs',Q:'Transistors',J:'Connectors',P:'Connectors / Headers',CN:'Connectors',CON:'Connectors',TP:'Testpoints',FB:'Ferrite beads',F:'Fuses',Y:'Crystals / Oscillators',X:'Crystals / Oscillators',SW:'Switches',S:'Switches',T:'Transformers',K:'Relays',H:'Mounting holes',MH:'Mounting holes',FID:'Fiducials',BT:'Batteries',RV:'Varistors',TVS:'TVS diodes'};
          for(const part of bom.parts){
            const name=part.properties?.Footprint||part.properties?.['Library ID']||'Unspecified';
            tally.set(name,(tally.get(name)||0)+1);
            const rawRef=String(part.reference||'').trim();
            if(rawRef&&!rawRef.startsWith('#')){
              const pref=(rawRef.match(/^[A-Za-z]+/)?.[0]||'Other').toUpperCase();
              const row=prefixMap.get(pref)||{prefix:pref,category:prefixCategory[pref]||'Other components',total:0,fitted:0,dnp:0};
              row.total++;if(part.populated===false)row.dnp++;else row.fitted++;
              prefixMap.set(pref,row);
            }
          }
          refreshNets();
          const detectedProtocols=detectProtocolGroups(netModel.nets,activePath);
          const protocolSummary=(detectedProtocols?.groups||[]).slice(0,30).map(g=>({label:g.label,protocol:g.protocol,instance:g.instance||'',nets:g.nets.length}));
          report.bom={kind,total:bom.total,fitted:bom.fitted,dnp:bom.dnp,excluded:bom.excluded,
            groupCount:bom.groups.length,fittedGroups:bom.groups.filter(group=>group.populated).length,footprints:[...tally].sort((a,b)=>b[1]-a[1]).slice(0,12),
            refPrefixes:[...prefixMap.values()].sort((a,b)=>b.total-a.total||a.prefix.localeCompare(b.prefix)).slice(0,25),
            protocols:protocolSummary,
            groups:[...bom.groups].sort((a,b)=>b.parts.length-a.parts.length).slice(0,200).map(({value,footprint,populated,parts})=>({value,footprint,populated,count:parts.length})),
            csv:bom.eligible?api.csv(bom):''};
        }catch(error){report.bomError=error.message;}
        if(!canReadBoard)return report;
        let file=files.find(entry=>entry.path===boardPath);
        try{if(!file){const response=await request('project-file',{repository,ref,file:boardPath});file={path:boardPath,content:response.content};}}
        catch{report.boardError='Could not read this project’s PCB at the displayed revision.';return report;}
        let tree;
        const getTree=()=>tree??=root.KiCadDesignDiff.parse(file.content,{compactCopper:true});
        try{
          const stackup=root.KiCadProjectSettings.readStackup(getTree());
          if(stackup){const {tree,...metadata}=stackup;report.stackup={...metadata,layers:metadata.layers.map(({tree,...layer})=>layer)};}
        }catch(error){report.stackupError=error.message;}
        const board=boardAnalytics(file,getTree);
        if(board?.error)report.boardError=board.error;
        else if(board){
          const {zones,netTracks,placementCandidates,warnings,...metrics}=board;
          const unfilled=zones.filter(zone=>zone.missingSavedFill);
          report.board={...metrics,zoneCount:zones.length,netCount:netTracks.length,topNets:netTracks.slice(0,20),
            unfilledZoneCount:unfilled.length,unfilledZones:unfilled.slice(0,25).map(zone=>zone.name),
            placementCount:placementCandidates.length,placementCandidates:placementCandidates.slice(0,25),warnings:warnings.slice(0,20)};
        }
        try{
          if(root.KiCadCopperCoverage){
            const readyDesign=pcb?getCanvas()?.design:null;
            const design=readyDesign?.path===file.path?readyDesign:
              root.KiCadPCBRenderer.build(getTree(),file.path,{packedZones:true});
            report.copper=await root.KiCadCopperCoverage.measure(design);
          }
        }catch{report.copper={message:'The saved board geometry could not be measured in this viewer.'};}
        return report;
      };
      try{closeProjectAnalytics?.();closeProjectAnalytics=session.open(prepare);}
      catch(error){notice(error.message);}
    }
    function updateBomRowSelection(){
      const object=selected?.kind==='pad'?objects.find(o=>o.path===selected.path&&o.id===selected.parentId):selected;
      const next=object&&['symbol','footprint'].includes(object.kind)?object.id:null;
      for(const id of new Set([bomSelectedId,next]))for(const button of bomReferenceButtons.get(id)||[]){button.setAttribute('aria-pressed',String(id===next));button.classList.toggle('selected',id===next);}
      bomSelectedId=next;
    }
    function savedRouting(path){
      const cached=routingAnalyticsCache.get(path);
      if(cached?.source===netSource)return cached.result;
      const routing=root.KiCadRatsnest.build(netModel.nets.filter(net=>net.path===path),{primitives:netSource?.primitives});
      routingAnalyticsCache.set(path,{source:netSource,result:routing});
      return routing;
    }
    function renderBom(force=false){
      if(!root.KiCadBomAnalytics||!$("bomPane"))return;
      if(!force&&($("bomPane").hidden||$("designNavigator")?.hidden)){bomDirty=true;return;}
      bomDirty=false;
      const all=root.KiCadBomAnalytics.bom(objects,$("bomAllSheets").checked?null:currentFile());
      $("bomSummary").textContent=`${all.total} components · ${all.fitted} fitted · ${all.dnp} DNP · ${all.excluded} excluded from BOM`;
      const query=$("bomSearch").value,rows=$("bomRows");rows.replaceChildren();bomReferenceButtons.clear();let shown=0;
      for(const group of all.groups){const matches=group.parts.filter(o=>(!$("bomDnpOnly").checked||!o.populated)&&matchesSearch(o,query));if(!matches.length)continue;if(++shown>300)break;
        const row=make('section');row.className='bom-group';row.append(make('strong',`${matches.length} × ${group.value||'(no value)'} · ${group.populated?'Fitted':'DNP'}`),make('small',group.footprint||'(no footprint)'));
        for(const object of matches.slice(0,50)){const link=button(object.reference||object.label,()=>selectObject(object,true,true));link.title=object.path;link.setAttribute('aria-pressed',String(object.id===selected?.id));link.classList.toggle('selected',object.id===selected?.id);const links=bomReferenceButtons.get(object.id)||[];links.push(link);bomReferenceButtons.set(object.id,links);row.append(link,fieldCommentButton('bom','Part',object.reference||object.label,object));}if(matches.length>50)row.append(make('small','First 50 references shown; narrow the filter.'));rows.append(row);
      }
      $("bomCount").textContent=`${Math.min(shown,300)} groups shown${shown>300?' · first 300; narrow filter':''}. BOM-excluded components are omitted from rows.`;
      const stats=$("boardStats"),zones=$("zoneStats");stats.replaceChildren();zones.replaceChildren();const board=boardAnalytics();
      $("analyticsLimits").textContent=board?.limits||'Counts represent loaded saved file/reference identities; reused sheet instances are not expanded. Multi-unit symbols count once. Assembly variants alter this view only.';
      if(board?.error){$("analyticsLimits").textContent=board.error;return;}if(!board)return;
      refreshNets();const path=currentFile(),savedRoutingReports=navigation?.routingReports(path)||[];
      const routing=root.KiCadRatsnest?savedRouting(path):null;
      for(const [label,value]of Object.entries({'Footprints':board.footprints,'Pads':board.pads,'SMD pads':board.smdPads,'Through-hole pads':board.throughHolePads,'Drilled pads':board.drilledPads,'Track segments':board.segments,'Track arcs':board.arcs,'Vias':board.vias,'Zones':board.zones.length,'Straight track length':board.straightTrackLengthMm.toFixed(3)+' mm','Saved board thickness':board.boardThicknessMm===null?'Not saved':board.boardThicknessMm+' mm'})){stats.append(make('dt',label),make('dd',value));}
      for(const [label,value]of Object.entries({'Curved track length':board.arcTrackLengthMm.toFixed(3)+' mm','Total track length':board.totalTrackLengthMm.toFixed(3)+' mm','Placement review candidates':board.placementCandidates.length,'Candidate airwires':routing?`${routing.lines.length}${routing.stats.truncated?' (incomplete)':''}`:'Unavailable','Nets with candidate airwires':routing?new Set(routing.lines.map(line=>line.netId)).size:'Unavailable','Saved DRC reports':savedRoutingReports.length||'Import a KiCad DRC report in Findings'}))stats.append(make('dt',label),make('dd',value));
      if(board.edgeBounds){const b=board.edgeBounds;stats.append(make('dt','Edge.Cuts envelope'),make('dd',`${(b.maxX-b.minX).toFixed(3)} × ${(b.maxY-b.minY).toFixed(3)} mm`));}
      zones.append(button('Export board analytics JSON',()=>engineeringExport('board-analytics.json',JSON.stringify({schema:'pocket-kiview-board-analytics/v1',source:{provider,host,repository,ref,path},assemblyVariant:variant,assembly:{total:all.total,fitted:all.fitted,dnp:all.dnp,scope:$('bomAllSheets').checked?'all-loaded-drawings':path},board,savedRoutingReports,routing:routing?{status:routing.status,stats:routing.stats,warnings:routing.warnings,lines:routing.lines}:null},null,2),'application/json')));
      zones.append(make('h3','Track length by layer'));for(const item of board.layerTracks)zones.append(make('p',`${item.layer}: ${item.lengthMm.toFixed(3)} mm`));
      zones.append(make('h3','Track length by net'));
      for(const item of board.netTracks.slice(0,300)){const link=button(`${item.name}: ${item.lengthMm.toFixed(3)} mm`,()=>{const net=netModel.nets.find(n=>n.path===path&&String(n.code)===item.code);if(net)selectNet(net,!scene,true);else notice('No selectable saved net.');});link.title=`${item.segments} segments · ${item.arcs} arcs`;zones.append(link);}
      if(board.netTracks.length>300)zones.append(make('small','First 300 nets shown; JSON export includes all nets.'));
      zones.append(make('h3','Placement review'));
      zones.append(make('p','Origins at zero, missing coordinates or outside the straight-edge envelope are review candidates. These do not establish that a component is unplaced.'));
      for(const item of board.placementCandidates.slice(0,300))zones.append(button(`${item.reference||item.uuid||'Footprint'} · ${item.reasons.join(' · ')}`,()=>{const object=objects.find(o=>o.path===path&&o.kind==='footprint'&&item.uuid&&o.uuid===item.uuid);if(object)selectObject(object,true,true);else if(item.position)focus(item.position);else notice('No selectable saved footprint identity or position.');}));
      if(!board.placementCandidates.length)zones.append(make('p','No placement candidates under these checks.'));
      if(board.placementCandidates.length>300)zones.append(make('small','First 300 candidates shown; JSON export includes all candidates.'));
      zones.append(make('h3','Routing review'));
      zones.append(button('Open saved DRC findings',()=>showRuleWindow()));
      for(const report of savedRoutingReports)zones.append(make('p',`${report.metadata.reportPath}: ${report.unconnectedFindings} saved unconnected findings · ${report.excludedUnconnectedFindings} excluded · ${report.metadata.date||'date unknown'}. Report revision is unverified; this is not a current unrouted-net count.`));
      if(routing){zones.append(make('p',routing.warnings.join(' ')));const candidates=new Map();for(const line of routing.lines){if(!candidates.has(line.netId))candidates.set(line.netId,{line,count:0});candidates.get(line.netId).count++;}for(const {line,count} of [...candidates.values()].slice(0,300))zones.append(button(`${line.netName||'Net'} · ${count} candidate airwires`,()=>{const net=netModel.nets.find(n=>n.path===path&&n.id===line.netId);if(net)selectNet(net,!scene,true);showRatsnest=true;$('ratsnestToggle')?.setAttribute('aria-pressed','true');draw();}));if(candidates.size>300)zones.append(make('small','First 300 candidate nets shown; JSON export includes all computed candidates.'));}
      zones.append(make('h3','Saved zone areas'));
      for(const layer of board.layerFill){const row=make('p',`${layer.layer}: ${layer.areaMm2.toFixed(3)} mm² saved fill sum`);zones.append(row);}
      for(const zone of board.zones.slice(0,300)){const row=button(`${zone.name} · ${zone.fillAreaMm2.toFixed(3)} mm² fill sum`,()=>{const object=objects.find(o=>o.path===currentFile()&&o.kind==='zone'&&o.uuid===zone.uuid);if(object){selectObject(object,true,true);highlightObjects=[object];updateHighlights();}else notice('Zone has no selectable saved UUID.');});row.title=`Outline sum ${zone.outlineAreaMm2.toFixed(3)} mm² · ${zone.layers.join(', ')||'no saved fill'}`;zones.append(row);}
      if(board.warnings.length)$("analyticsLimits").textContent+=' '+board.warnings.slice(0,20).join(' ');
    }
    const nativeProjectNames = new Set();
    let pendingNativeVariant = null;
    const hasVariant = (target, id) => target.variants.some(item => item.id === id);
    function updateVariantObjects(id) {
      variant = id;
      objects = KiCadDesignModel.applyVariant(model, variant, options.getSheetInstance);
      if (selected) selected = objects.find(item => item.id === selected.id) || null;
    }
    function selectAssemblyVariant(id, broadcast = false) {
      pendingNativeVariant = null;
      updateVariantObjects(id);
      variants();
      if (broadcast) options.onAssemblyVariant?.({variant,config});
    }
    function applyAssemblyVariant(value) {
      const raw = JSON.stringify(value?.config ?? {schemaVersion:1,variants:[]});
      if (raw.length > 1024*1024) throw Error('Variant metadata exceeds 1 MiB.');
      const next = KiCadDesignModel.parseVariantConfig(raw,'variants.json'), id = value?.variant;
      if (KiCadDesignModel.isNativeVariantId(id) && !hasVariant(model, id)) {
        pendingNativeVariant = id;
        return false;
      }
      if (!KiCadDesignModel.isNativeVariantId(id) && id !== "default" && !next.variants.some(item => item.id === id)) {
        throw Error('Unknown assembly variant.');
      }
      if (JSON.stringify(config?.variants || []) !== JSON.stringify(next.variants)) installConfig(next);
      selectAssemblyVariant(id);
      return true;
    }
    function registerProjectVariants(names) {
      const count = model.variants.length;
      KiCadDesignModel.declareNativeVariants(model, names);
      for (const option of model.variants) if (KiCadDesignModel.isNativeVariantId(option.id)) nativeProjectNames.add(option.name);
      if (pendingNativeVariant && hasVariant(model,pendingNativeVariant)) selectAssemblyVariant(pendingNativeVariant);
      else if (model.variants.length !== count) variants();
    }
    function variants() {
      $("variantSelect").replaceChildren();
      for (const item of model.variants) {
        const state=comparisonVariantLabels.get(item.name);
        const option=make("option",state==='added'?'＋ '+item.name:state==='removed'?'− '+item.name:item.name);
        option.value=item.id;
        if(state)option.style.color=state==='added'?'light-dark(#137047,#80dda9)':'light-dark(#a3273f,#ff9bad)';
        $("variantSelect").append(option);
      }
      $("variantSelect").value = variant;
      if(companionSchematic)companionSchematic.objects=KiCadDesignModel.applyVariant(companionSchematic.model,hasVariant(companionSchematic.model,variant)?variant:"default");
      blockInventoryCache=null;
      const parts = objects.filter((item) => ["symbol","footprint"].includes(item.kind));
      notice([...model.warnings,...files.map(f=>f.discoveryWarning).filter(Boolean)].join(" "));
      if(!pcb){
        const canvas=getCanvas(),byFile=new Map();
        for(const part of objects){
          if((part.kind!=='symbol'&&part.kind!=='sheet')||part.populated!==false||!part.uuid)continue;
          if(!byFile.has(part.path))byFile.set(part.path,new Set());
          byFile.get(part.path).add(part.uuid);
        }
        if(canvas){
          canvas.dnpSymbolsByFile=byFile;
          if(attach)canvas.requestDraw?.();
        }
      }
      if (scene) scene.setPopulation(parts.filter((item) => item.kind === "footprint").map((item) => ({reference:item.reference,populated:item.populated})));
      renderObjects(); properties(); renderBom(); if(attach)updateHighlights(); draw();if(dnpHighlight)populationNotice();
    }
    function installConfig(next) {
      const candidate = KiCadDesignModel.buildProject(files, next);
      config = next; model = KiCadDesignModel.declareNativeVariants(candidate, nativeProjectNames);
      updateVariantObjects(hasVariant(model,variant)?variant:"default");
      variants();
    }
    function scope(file = currentFile() || rootFile) { return {repository, ref, file,...(collaboration?{}:providerContext)}; }
    const commentSheetIds=new WeakMap();
    function anchor(position = null, object = selected, includeNet = true) {
      const terminal=object&&object===selected&&!position?selectedPin:null;
      if(terminal){
        const primitive=terminal.primitives[0];
        const id=object.id||object.uuid||object.reference;
        object={...object,kind:pcb?'pad':'pin',reference:terminal.reference+'.'+terminal.pinNumber,
          id:id?'terminal:'+id+'.'+terminal.pinNumber:undefined,uuid:terminal.uuid,
          layer:primitive.layer||object.layer,position:primitive.padCenter||primitive.start||object.position};
      }
      const net=!object&&includeNet?selectedNet:null;
      const file=object?.path||net?.path||currentFile(),sheet=model.sheets.find(s=>s.path===file),instancePath=terminal?.tstampPath||root.KiCadPairedReview?.tstampPath?.(object);
      const sourceFile=files.find(entry=>entry.path===file);if(sourceFile&&!commentSheetIds.has(sourceFile))commentSheetIds.set(sourceFile,KiCadReviewComments.sourceSheetUuid(sourceFile.content));const sheetUuid=sourceFile?commentSheetIds.get(sourceFile):null;
      const view=/\.kicad_sch$/i.test(file)?'schematic':/\.kicad_pcb$/i.test(file)?(scene?'3d':'layout'):undefined;
      const value = {...scope(file),commit:KiCadReviewComments.commitSHA(ref)||undefined,view,...(sheetUuid?{sheetUuid}:{}),sheetName:sheet?.label||file.split('/').at(-1),...(instancePath?{instancePath}:{}), variant, ...(net?{kind:"net",netName:net.name,...(net.id?.length<=200?{objectId:net.id}:{})}:{}), ...(object?.uuid ? {uuid:object.uuid} : {}),
        ...(object?.id && object.id.length <= 200 ? {objectId:object.id} : {}), ...(object?.reference ? {reference:object.reference} : {}),
        ...(object?.kind ? {kind:object.kind} : {}), ...(pcb?{side:String(object?.layer||object?.properties?.Layer||'').startsWith('B.')?'back':'front'}:{}), ...(position || object?.position ? {position:position || object.position} : {})};
      return KiCadReviewComments.normalizeAnchor(value);
    }
    function anchorLabel(value) { return `${value.reviewTarget?.references?.length>1?value.reviewTarget.references.join(", "):value.reference || value.netName || value.kind || "Drawing"}${value.reviewTarget?` · ${value.reviewTarget.surface==='bom'?'BoM':'Property'}: ${value.reviewTarget.field} = ${value.reviewTarget.value}`:""} · ${value.file}${value.position ? ` · ${value.position.x.toFixed(2)}, ${value.position.y.toFixed(2)} mm` : ""}${value.variant && value.variant !== "default" ? ` · ${value.variant}` : ""}`; }
    function isOwnRemoteComment(note){
      if(!note?.github||provider!=='github')return false;
      const url=String(note.github.url||'');
      if(!/#(?:issuecomment|discussioncomment)-\d+$/.test(url))return false;
      const author=String(note.github.author||'').trim().toLowerCase();
      const me=String(receiptUser||policyStatus?.login||'').trim().toLowerCase();
      return Boolean(author&&me&&author===me);
    }
    function canDeleteCommentNote(note){
      if(!note)return false;
      if(!note.github&&!note.remoteRefs?.length)return true;
      return isOwnRemoteComment(note);
    }
    async function deleteCommentNote(note){
      if(!note)return false;
      if(!note.github&&!note.remoteRefs?.length){
        const shared=sharedNotes.find(item=>item.id===note.id);
        if(shared)await fileStore.remove(shared.anchor,shared.id,shared.updatedAt);
        else await request("comment-delete",{...scope(note.anchor.file),id:note.id});
        if(selectedCommentId===note.id)selectedCommentId=null;
        if(locatedComment?.noteId===note.id||commentMarkerFilter?.anchorNoteId===note.id)closeLocatedComment();
        await refreshComments();options.onCommentsChanged?.();
        commentStatus(shared?"Shared comment deleted.":"Local comment deleted.");
        return true;
      }
      if(!isOwnRemoteComment(note)){
        commentStatus("Only the comment author can delete this published comment.",true);
        return false;
      }
      if(typeof root.confirm==='function'&&!root.confirm("Delete this comment and its drawing marker/area from GitHub?"))return false;
      const kind=note.github.source?.startsWith('discussion')?'discussion':'issue';
      const targetScope=scope(note.anchor?.file||currentFile());
      await requestComment("github-comment-delete",{
        ...targetScope,repository:options.pullRepository||repository,kind,
        number:note.github.number,url:note.github.url
      });
      remoteNotes=remoteNotes.filter(item=>item.id!==note.id&&item.github?.url!==note.github.url);
      if(selectedCommentId===note.id)selectedCommentId=null;
      if(locatedComment?.noteId===note.id||commentMarkerFilter?.anchorNoteId===note.id)closeLocatedComment();
      if(loadedThread&&loadedThread.kind===kind&&loadedThread.number===note.github.number){
        const cid=/#(?:issuecomment|discussioncomment)-(\d+)$/.exec(note.github.url||'')?.[1];
        if(cid)loadedThread={...loadedThread,comments:loadedThread.comments.filter(c=>String(c.id)!==cid)};
        renderThread();
      }
      renderComments();draw();options.onCommentsChanged?.();
      commentStatus("Comment and marker deleted from GitHub.");
      return true;
    }
    function editComment(note = null, at = null, { forceNewThread = false } = {}) {
      if(!commentingEnabled||options.bomCompanion||reviewPanesHidden())return;
      const draftLocation=!note&&at&&editor&&!$('commentEditor').hidden;
      // When already inside an ongoing issue/discussion thread in the sidebar, keep
      // UI comments (context menu, + Comment, point/area) in the active thread instead
      // of jumping to a new thread — unless the user explicitly requested a new issue
      // or already has the standalone composer open.
      if(!note&&!forceNewThread&&!draftLocation&&loadedThread&&typeof chatPanel?.attachAnchor==='function'){
        try{
          const targetAnchor=at||anchor();
          if(chatPanel.attachAnchor(targetAnchor)){
            inspector("comments","view");
            threadMessages.hidden=false;
            draw();
            return;
          }
        }catch{ /* Fall back to the standalone composer if anchor validation fails. */ }
      }
      const conversation=!note&&!forceNewThread&&loadedThread?{kind:loadedThread.kind,number:loadedThread.number}:null;
      const destinationBefore=draftLocation?{value:$('editorDestination').value,number:$('editorThreadNumber').value,category:$('editorCategory').value}:null;
      if(draftLocation)note={...editor,text:$('commentText').value,severity:$('commentSeverity').value,state:$('commentState').value,anchor:at};
      if(!draftLocation)editorSharedUpdatedAt=sharedNotes.find(item=>item.id===note?.id)?.updatedAt??null;
      try { editorBaseline=null;if(note){try{editorBaseline=JSON.stringify(KiCadReviewComments.validateComment(note));}catch{}} editor = note ? {...note} : {id:crypto.randomUUID(), createdAt:new Date().toISOString(), text:"", severity:"info", threadType:commentCategory!=="all"?commentCategory:$("githubCommentType").value||"issue", anchor:at || anchor()}; }
      catch (error) { commentStatus(error.message,true); inspector("comments"); return; }
      const type=KiCadReviewComments.commentType(editor);if(type){editor.threadType=type;$("githubCommentType").value=type;chooseCommentType();setCommentCategory(type,false);} $("commentEditor").hidden = false;markdownEditor.reset();syncComposerAnchor(); $("commentText").value = editor.text; $("commentSeverity").value = editor.severity || "info";$("commentState").value=editor.state||"open";$("commentTags").value=(editor.tags||[]).join(", ");$("commentMentions").value=(editor.mentions||[]).map(login=>"@"+login).join(", ");
      inspector("comments","add"); $("commentText").focus();
      $("editorThreadType").value=editor.threadType||"issue";colorCommentControls();closeInlineMentions();releasePastePreview();pasteGeneration++;pasteBusy=false;$("editorTitle").value=root.KiCadCommentCompose?.titleFromText(editor.text)||"";configureEditorDestination();refreshEditorMetadata();$("editorMarkdown").hidden=true;
      if(!destinationBefore){
        sendMenu.querySelector?.('.publication-recovery')?.remove();
        sendMenu.querySelector?.('.publication-fallback')?.remove();
        sendOptions.open=false;
      }
      if(destinationBefore){$('editorDestination').value=destinationBefore.value;$('editorThreadNumber').value=destinationBefore.number;$('editorCategory').value=destinationBefore.category;editorDestinationChanged();}
      else if(conversation){editor.threadType=conversation.kind;$('editorThreadType').value=conversation.kind;$('githubCommentType').value=conversation.kind;configureEditorDestination();$('editorDestination').value='existing-'+conversation.kind;$('editorThreadNumber').value=String(conversation.number);editorDestinationChanged();}
      capturePreview();draw();
    }
    function syncComposerAnchor(){if(!editor)return;const anchor=editor.anchor;$("commentAnchor").textContent=anchor.area?'Selected area':anchor.reference||anchor.netName||(anchor.position?'Selected point':'Drawing');$("commentAnchor").title=anchorLabel(anchor);}
    function removeEditorAttachment(item){
      if(!editor||!item)return;
      if(item.kind==='paste'||item.kind==='capture'){releasePastePreview();pasteGeneration++;pasteBusy=false;}
      if(item.kind==='capture')delete editor.capture;
      if(item.kind==='remote')editor.attachments=editor.attachments.filter(attachment=>attachment!==item.attachment);
      capturePreview();$('commentText').focus?.();
    }
    function capturePreview(){
      const image=$('capturePreview'),remove=$('removeCapture'),items=[];
      if(pastePreviewUrl)items.push({kind:'paste',source:pastePreviewUrl});
      else if(editor?.capture)items.push({kind:'capture',source:editor.capture.dataUrl});
      for(const attachment of editor?.attachments||[])items.push({kind:'remote',source:attachment.url,attachment});
      const [first,...rest]=items;
      if(rightDockApi&&remoteAvailable){
        const fields=composerExtras.querySelector('.comment-review-details-fields');
        if(first)$('commentEditor').insertBefore(inlinePublishBar,postRow);
        else if(fields)fields.insertBefore(inlinePublishBar,metadataPreview);
      }
      editorThumbnails.hidden=firstEditorThumbnail.hidden=image.hidden=remove.hidden=!first;
      if(first){image.src=first.source;image.referrerPolicy='no-referrer';}
      else image.removeAttribute?.('src');
      remove.onclick=()=>removeEditorAttachment(first);
      editorThumbnails.replaceChildren(firstEditorThumbnail,...rest.map((item,index)=>{
        const preview=make('div'),photo=make('img'),x=button('×',()=>removeEditorAttachment(item));
        preview.className='comment-attachment-thumbnail';
        photo.alt='Attached drawing image';photo.src=item.source;photo.referrerPolicy='no-referrer';
        x.className='comment-attachment-remove';x.title='Remove attached image '+(index+2);x.setAttribute('aria-label',x.title);
        root.KiCadCommentCompose.bindImageViewer(document,photo);
        preview.append(photo,x);return preview;
      }));
      $('captureComment').disabled=!editor?.anchor.area;
      $('captureStatus').hidden=true;$('captureStatus').textContent='';
      $('captureComment').title=editor?.anchor.area?'Capture the selected drawing area':'Draw a comment area first, or paste an image into the message';
    }
    function setCommentMode(mode){if(!commentingEnabled||options.bomCompanion||reviewPanesHidden())return;commentMode=commentMode===mode?null:mode;areaStart=areaEnd=null;measureMode=false;measurePoints=[];getCanvas()?.canvas.classList?.toggle("ruler-mode",false);measurePreview=rulerSnap=boardMeasure=null;$("rulerControls").hidden=true;$("measureButton").setAttribute('aria-pressed','false');for(const [id,value] of [['pointComment','point'],['areaComment','area'],['drawCommentArea','area']])$(id).setAttribute('aria-pressed',String(commentMode===value));getCanvas()?.canvas.classList?.toggle('area-mode',Boolean(commentMode));commentStatus(commentMode==='area'?'Drag a rectangle on the drawing to comment.':commentMode==='point'?'Click the drawing to place a comment.':'');draw();}
    let localNotesScope=null;
    function rememberSavedNote(note, target){
      if(localNotesScope!==JSON.stringify(target)||target.file!==currentFile())return;
      notes=[...notes.filter(item=>item.id!==note.id),note];
      // Ignore a list request that started before this save was confirmed.
      loadId++;
    }
    async function refreshComments() {
      if(!commentingEnabled)return false;
      const run = ++loadId, target = scope(), key=JSON.stringify(target);
      if(localNotesScope!==key){localNotesScope=key;notes=[];sharedNotes=[];}
      try {
        const list=await request("comment-list",target);
        if(run!==loadId)return;
        if(!Array.isArray(list))throw Error('Saved comments are temporarily unavailable.');
        notes=list;
        if(fileStore){
          const shared=await readSharedNotes(target);
          if(run!==loadId)return;
          sharedNotes=shared;
        }
        renderComments();draw();
        return true;
      }catch(error){
        if(run===loadId){commentStatus(error.message,true);renderComments();draw();}
      }
    }
    const severityColors=Object.fromEntries(KiCadReviewComments.severityOptions.map(item=>[item.value,item.color]));
    function allNotes(){return KiCadReviewComments.mergeAnnotations(notes,[...sharedNotes,...remoteNotes]);}
    function stateOverrideKey(note){return 'kivi:review-state:'+KiCadReviewComments.receiptKey(note,receiptUser);}
    function messageReviewKey(row,thread){
      const targetRepository=collaboration?.repository||options.pullRepository||repository;
      const origin=host+'/'+targetRepository+'/';
      const url=typeof row.url==='string'&&row.url.startsWith(origin)?row.url:null;
      return 'kivi:message-review:'+JSON.stringify([receiptUser.toLowerCase(),url||[provider,host,targetRepository.toLowerCase(),thread?.kind,thread?.number,row.id]]);
    }
    function readMessageReviewState(key){
      try{
        const value=localStorage.getItem(key);
        return ['open','resolved','skipped'].includes(value)?value:null;
      }catch{return null;}
    }
    function commentState(note){let override;try{override=localStorage.getItem(stateOverrideKey(note));}catch{}const linked=[note.github,...(note.remoteRefs||[])].find(item=>item?.url?.includes('#'));
      if(linked){const messageState=readMessageReviewState(messageReviewKey(linked));if(messageState)return messageState;}if(override==='skipped')return 'skipped';return KiCadReviewComments.effectiveState(override==='follow'?{...note,state:'open'}:note,reviewThreadStates.states(note));}
    function stateDescription(note){if(commentState(note)==='skipped')return 'Skipped in review; the provider issue is unchanged.';if((reviewThreadStates.states(note)||[]).some(Boolean)||KiCadReviewComments.issueState(note.github?.state))return 'Last fetched provider state. Refresh the conversation to update.';return note.github||note.remoteRefs?.length?'Saved review state; open or refresh the linked thread to infer its state.':'Saved review state';}
    function stateBadge(value,title){const info=value==='unknown'?{label:'State unavailable',color:'#9099a6',value:'unknown'}:KiCadReviewComments.stateInfo(value),badge=make('span',info.label);badge.className='review-state-badge';badge.setAttribute('data-state',info.value);badge.style.borderColor=info.color;badge.style.backgroundColor=info.color+'20';badge.title=title;return badge;}
    function receipt(note) { try { return localStorage.getItem(KiCadReviewComments.receiptKey(note,receiptUser)); } catch { return null; } }
    function markRead(note,read) {
      try { const key=KiCadReviewComments.receiptKey(note,receiptUser);if(read)localStorage.setItem(key,new Date(note.updatedAt||note.createdAt).toISOString());else localStorage.removeItem(key);renderComments();draw(); }
      catch(error){commentStatus(`Read status could not be saved locally: ${error.message}`,true);}
    }
    function filterComments(items,filters,read){try{return KiCadReviewComments.sortAndFilter(items,filters,read,commentState);}catch(error){commentStatus(error.message,true);return[];}}
    function visibleNotes() {
      const filtered=filterComments(allNotes().filter(note=>!isBlocked(note.github?.author)),{
        createdFrom:$('commentCreatedFrom').value,createdTo:$('commentCreatedTo').value,threadType:commentCategory,severity:$("severityFilter").value,state:$("stateFilter").value,read:$("readFilter").value,
        order:$("commentSort").value,query:$("commentSearch").value
      },receipt);
      if(!trackedPersonFilter)return filtered;
      return filtered.filter(note=>String(note.github?.author||'').toLowerCase()===trackedPersonFilter||(note.mentions||[]).some(m=>m.toLowerCase()===trackedPersonFilter)||String(note.text||'').toLowerCase().includes('@'+trackedPersonFilter));
    }
    function nextUnread() {
      const unread=filterComments(allNotes().filter(note=>!isBlocked(note.github?.author)),{
        createdFrom:$('commentCreatedFrom').value,createdTo:$('commentCreatedTo').value,threadType:commentCategory,severity:$("severityFilter").value,state:$("stateFilter").value,read:"unread",order:$("commentSort").value,query:$("commentSearch").value
      },receipt);
      if(!unread.length){commentStatus("No unread annotations match the current filters.");return;}
      unreadCursor=(unreadCursor+1)%unread.length;const note=unread[unreadCursor];
      if(note.anchor.file!==currentFile())openSheet(note.anchor.file,note.anchor.position);
      else if(note.anchor.position)focus(note.anchor.position);
      inspector("comments","view");commentStatus(`Unread ${unreadCursor+1} of ${unread.length}: ${anchorLabel(note.anchor)}`);
    }
    async function setNoteState(note,state) {
      if(note.github||note.remoteRefs?.length){if(!['skipped','open'].includes(state)){commentStatus('Close or reopen the linked issue from its conversation controls.',true);return;}try{localStorage.setItem(stateOverrideKey(note),state==='skipped'?'skipped':'follow');renderComments();draw();commentStatus(state==='skipped'?'Skipped in this review profile. The provider issue is unchanged.':'Following the linked issue state again.');}catch(error){commentStatus(error.message,true);}return;}
      try {const updatedAt=new Date(Math.max(Date.now(),Date.parse(note.updatedAt||note.createdAt)+1)).toISOString();
        const updated=KiCadReviewComments.validateComment({...note,state,updatedAt});
        const shared=sharedNotes.find(item=>item.id===note.id);
        if(shared)await fileStore.save(updated,shared.updatedAt);
        else await request("comment-save",{comment:updated,expectedUpdatedAt:note.updatedAt||note.createdAt});
        await refreshComments();options.onCommentsChanged?.();commentStatus(`Annotation marked ${state}.`);
      }catch(error){commentStatus(error.message,true);}
    }
    function assertNoteDestination(note){const selectedType=provider==='gitlab'?$("githubCommentType").value:$("commentDestination").value.includes("discussion")?"discussion":"issue";if(note.threadType&&note.threadType!==selectedType)throw new Error(`This note is marked ${note.threadType}. Choose a matching destination in the ${providerName} tab, or edit and save the note with a different type before publishing.`);}
    function draftOptions(note) {
      assertNoteDestination(note);const destination=$("commentDestination").value, targetRepository=options.pullRepository||repository;
      if(destination.startsWith("existing-")) {
        const targetNumber=Number($("threadNumber").value);
        if(!Number.isSafeInteger(targetNumber)||targetNumber<=0)throw new Error(`Enter a positive ${providerName} thread number.`);
        return {comment:note,targetType:destination.slice(9),targetNumber,targetRepository};
      }
      if(destination==="pull-request"&&!options.pullNumber)throw new Error("Open a pull-request file to comment on its PR.");
      return {comment:note,destination,...(destination==="pull-request"?{pullNumber:options.pullNumber,pullRepository:options.pullRepository}:{}),targetRepository};
    }
    async function publishNote(note,action,publication=null,recoveryNumber=null){
      let recoveryMessage,acceptedRef=null;
      const noteScope=scope(note.anchor.file);
      action.disabled=true;try{
        if(!hasAcceptedTerms())throw Error('Accept the content rules before publishing.');if(!publication&&!singleReviewIssue)assertNoteDestination(note);const value=singleReviewIssue?'existing-issue':publication?.value||$("commentDestination").value,destination={issue:"new-issue",discussion:"new-discussion","existing-issue":"issue","existing-discussion":"discussion","pull-request":"issue"}[value];
        if(!remoteAvailable)throw new Error(`${providerName} publication is unavailable in this viewer.`);if(provider==='gitlab'&&!["issue","existing-issue"].includes(value))throw new Error("GitLab reviews use new issues or discussions on existing issues.");
        const number=value==="pull-request"?options.pullNumber:value.startsWith("existing-")?Number(singleReviewIssue||publication?.number||$("threadNumber").value):undefined;
        if(!destination||(destination==="issue"||destination==="discussion")&&(!Number.isSafeInteger(number)||number<=0))throw new Error(`Choose a valid ${providerName} issue or discussion number.`);
        if(singleReviewIssue){
          if(recoveryNumber!==null&&recoveryNumber!==singleReviewIssue)throw Error(`This repository uses review issue #${singleReviewIssue}.`);
          if(note.threadType==='discussion')note=KiCadReviewComments.validateComment({...note,threadType:'issue'});
        }
        recoveryMessage={comment:note,destination,repository:options.pullRepository||repository,...(publication?.title?{title:publication.title}:{}),...(provider==='gitlab'&&note.threadType==='discussion'?{discussion:true}:{}),...(number?{number}:{}),...(destination==="new-discussion"?{categoryId:publication?.category||$("discussionCategory").value}:{})};
        const result=await requestComment(recoveryNumber!==null?'github-recover-publication':provider==='gitlab'?'comment-publish':'github-publish-comment',{...recoveryMessage,confirmedSend:true,...(recoveryNumber!==null?{recoveryNumber}:{})});
        acceptedRef=result.remoteRef;const refs=[...(note.remoteRefs||[])];if(!refs.some(ref=>ref.url===result.remoteRef.url))refs.push(result.remoteRef);
        const linked=KiCadReviewComments.validateComment({...note,remoteRefs:refs,...(result.attachments?.length?{attachments:result.attachments}:{}),updatedAt:new Date(Math.max(Date.now(),Date.parse(note.updatedAt||note.createdAt)+1)).toISOString()});
        rememberSavedNote(linked,noteScope);
        const refKind=result.remoteRef.kind==='discussion'?'discussion':'issue',upsertedTitle=publication?.title||root.KiCadCommentCompose?.titleFromText(note.text)||`${refKind==='discussion'?'Discussion':'Issue'} #${result.remoteRef.number}`,publishedStamp=result.remoteRef.publishedAt||new Date().toISOString();
        const existingIdx=conversationItems.findIndex(item=>item.kind===refKind&&item.number===result.remoteRef.number);
        const summaryItem={kind:refKind,number:result.remoteRef.number,title:existingIdx>=0?(conversationItems[existingIdx].title||upsertedTitle):upsertedTitle,state:existingIdx>=0?(conversationItems[existingIdx].state||'open'):'open',author:existingIdx>=0&&conversationItems[existingIdx].author?conversationItems[existingIdx].author:(receiptUser!=='local-profile'?receiptUser:''),url:result.remoteRef.url,updatedAt:publishedStamp};
        conversationItems=[summaryItem,...conversationItems.filter((_,idx)=>idx!==existingIdx)];conversationLoaded=true;markThreadSeen(refKind,result.remoteRef.number,publishedStamp);
        renderConversations();renderComments();draw();
        await request("comment-save",{comment:linked,expectedUpdatedAt:note.updatedAt||note.createdAt});options.onCommentsChanged?.();$("githubCommentType").value=provider==="gitlab"?(note.threadType||"issue"):result.remoteRef.kind;chooseCommentType();$("commentDestination").value=provider==="gitlab"||result.remoteRef.kind==="issue"?"existing-issue":"existing-discussion";$("threadNumber").value=String(result.remoteRef.number);destinationChanged();if(result.recovered)action.closest('.publication-recovery')?.remove();commentStatus(`${result.recovered?'Recovered link to':'Posted to'} ${providerName} ${result.remoteRef.kind} #${result.remoteRef.number}. The linked conversation is saved below.`);void readThread(result.remoteRef.kind,result.remoteRef.number);return true;
      }catch(error){if(acceptedRef){const refs=[...(note.remoteRefs||[])];if(!refs.some(ref=>ref.url===acceptedRef.url))refs.push(acceptedRef);const linked={...note,remoteRefs:refs};rememberSavedNote(linked,noteScope);try{renderComments();}catch{}try{options.onCommentsChanged?.();}catch{}try{commentStatus(`Posted to ${providerName} ${acceptedRef.kind} #${acceptedRef.number}. Local linkage or readback needs retry: ${error.message}`);}catch{}return true;}
        const explanation=error.message||'Could not publish the comment.';
        const knownUnsent=/\b(?:nothing (?:was )?(?:sent|posted)|no (?:comment was sent|issue was created|discussion was created))\b/i.test(explanation);
        commentStatus(explanation+(/\bdraft\b/i.test(explanation)?'':' Your draft is saved.'),true);
        const actions=action===postButton?sendMenu:action.parentElement;
        if(knownUnsent&&recoveryNumber===null)actions?.querySelector('.publication-recovery')?.remove();
        if(websiteHandoffAvailable&&/\b(?:sign in|signed out|token|account|composer|no longer connected|Keep the matching|Open this GitLab|SAML|SSO|OAuth|HTTP 401|HTTP 403|HTTP 404|Contents read|Require authentication|policy)\b/i.test(explanation)&&actions&&!actions.querySelector('.publication-fallback')){
          const bar=make('div');bar.className='publication-fallback inspector-actions';
          if(note.capture&&/Require authentication to view media files|screenshot/i.test(explanation))bar.append(button('Post without upload (keep PNG)',()=>{bar.remove();if(editor){delete editor.capture;capturePreview();}const textOnly={...note};delete textOnly.capture;void publishNote(textOnly,action,publication,null);}));
          bar.append(button('Comment settings',()=>{commentSettings.hidden=false;commentGear.setAttribute('aria-expanded','true');commentSettings.scrollIntoView?.({block:'nearest'});}));
          actions.append(bar);
        }
        if(!knownUnsent&&provider==='github'&&recoveryMessage&&recoveryNumber===null&&actions&&!actions.querySelector('.publication-recovery')){
          const row=make('details');row.className='publication-recovery';const label=make('label','GitHub thread number'),input=make('input');input.type='number';input.min='1';input.step='1';input.setAttribute('aria-label','GitHub thread number for publication recovery');if(recoveryMessage.number)input.value=String(recoveryMessage.number);label.append(input);
          const selected={value:publication?.value||$('commentDestination').value,title:recoveryMessage.title,number:recoveryMessage.number,category:recoveryMessage.categoryId};
          const check=button('Find comment',()=>publishNote(note,check,selected,Number(input.value)));row.append(make('summary','Find a previously posted comment'),label,check,make('small','This check never creates another post.'));actions.append(row);
        }
        return false;}finally{action.disabled=false;}
    }
    let activeNoteMenu=null;
    function positionNoteMenu(){
      if(!activeNoteMenu)return;
      const {more,toggle,popup}=activeNoteMenu;
      if(!more.open||!more.isConnected)return;
      const anchor=toggle.getBoundingClientRect();
      const area=$('commentCategoryContent').getBoundingClientRect();
      if(anchor.bottom<area.top||anchor.top>area.bottom||!anchor.width){
        more.open=false;
        return;
      }
      const below=root.innerHeight-anchor.bottom-8,above=anchor.top-8;
      const up=popup.scrollHeight>below&&above>below;
      popup.style.maxHeight=Math.max(0,up?above:below)+'px';
      popup.style.left=Math.max(4,Math.min(anchor.right-popup.offsetWidth,root.innerWidth-popup.offsetWidth-4))+'px';
      popup.style.top=(up?anchor.top-popup.offsetHeight-4:anchor.bottom+4)+'px';
    }
    const dismissNoteMenu=event=>{
      if(activeNoteMenu&&!activeNoteMenu.more.contains(event.target))activeNoteMenu.more.open=false;
    };
    document.addEventListener('pointerdown',dismissNoteMenu,true);
    document.addEventListener('scroll',positionNoteMenu,true);
    root.addEventListener?.('resize',positionNoteMenu);
    resizeCleanups.push(()=>{
      document.removeEventListener('pointerdown',dismissNoteMenu,true);
      document.removeEventListener('scroll',positionNoteMenu,true);
      root.removeEventListener?.('resize',positionNoteMenu);
    });
    function renderComments() {
      renderThread();updateBlocked();
      for(const [type,node]of categoryButtons){const count=allNotes().filter(note=>type==='all'||KiCadReviewComments.commentType(note)===type).length;node.textContent=`${type==='issue'?'Issues':type==='discussion'?'Discussions':'All'} (${count})`;node.title='Total annotations before state, severity and date filters';}
      const noteList=$("commentList"),openNoteMenus=new Set(renderedNoteCards.map(entry=>entry.card).filter(card=>card.querySelector?.(".note-more-actions")?.open).map(card=>card.getAttribute("data-note-id"))),noteScroll=noteList.scrollTop;
      activeNoteMenu=null;
      for(const {card} of renderedNoteCards)card.remove();
      renderedNoteCards=[];
      noteList.replaceChildren();
      const displayedMarkerNumbers=commentMarkerNumbers();
      const shown=visibleNotes(),compactHome=Boolean(rightDockApi&&remoteAvailable);
      const catalogKeys=new Set(conversationItems.map(item=>item.kind+':'+item.number));
      const fallbackKeys=new Set();
      for (const note of shown) {
        const keys=compactHome?noteConversationKeys(note):[];
        if(keys.length){
          for(const key of keys){
            if(fallbackKeys.has(key))continue;
            fallbackKeys.add(key);
            const [kind,number]=key.split(':');
            const label=(kind==='discussion'?'Discussion':'Issue')+' #'+number;
            const row=button('',()=>readThread(kind,Number(number)));
            row.className='comment-thread-fallback';
            row.setAttribute('data-thread-key',key);
            row.hidden=catalogKeys.has(key);
            row.append(make('strong',label));
            noteList.append(row);
          }
          continue;
        }
        const card=make("article");card.className="note severity-"+(note.severity||"info");
        const unread=KiCadReviewComments.isUnread(note,receipt(note));
        card.setAttribute('data-note-id',note.id);card.setAttribute('data-state',commentState(note));
        const linkedStates=reviewThreadStates.states(note)||[],providerState=linkedStates.includes('open')?'open':linkedStates.length&&linkedStates.every(value=>value==='closed')?'closed':'unknown';
        const reviewState=`Review: ${commentState(note)}`,threadState=note.github?`${note.github.source?.startsWith('discussion')?'Discussion':'Issue'}: ${providerState}`:'';
        const title=root.KiCadCommentCompose?.titleFromText(note.text)||'Review comment';
        const badge=stateBadge(commentState(note),stateDescription(note));
        if(root.KiCadAndroidRuntime){
          const heading=make('h3',title);heading.className='note-heading';
          const body=make('p',note.text.split(/\r\n|\r|\n/).slice(1).join('\n'));body.className='note-body';
          const meta=make('small',`${KiCadReviewComments.commentType(note)==='discussion'?'Discussion':'Issue'} · ${KiCadReviewComments.severityInfo(note.severity).label} · ${reviewState}${threadState?' · '+threadState:''}${unread?' · Unread':''}`);meta.className='note-meta';
          const location=make('small',anchorLabel(note.anchor));location.className='note-meta note-location';
          const date=make('small',new Date(note.updatedAt||note.createdAt).toLocaleString());date.className='note-meta';
          card.append(heading,body,meta,location,date);
        }else{
        const heading=make('h3',title);
        if(rightDockApi){
          const header=make('header');header.className='review-card-heading';
          header.append(heading,badge);card.append(header);
          if(!compactHome){
            const context=make('div',KiCadReviewComments.anchorContext(note.anchor));
            context.className='review-anchor-context';context.title=anchorLabel(note.anchor);card.append(context);
          }
        }else card.append(heading);
        const [firstLine,...remaining]=note.text.split(/\r\n|\r|\n/);
        const message=firstLine.trim()===title?remaining.join('\n').trim():note.text.trim();
        if(!compactHome&&(message||!rightDockApi))card.append(make('p',message));
        card.append(make("strong",`${KiCadReviewComments.severityInfo(note.severity).label.toUpperCase()} · ${KiCadReviewComments.commentType(note)==='discussion'?'Discussion':KiCadReviewComments.commentType(note)==='issue'?'Issue':'Uncategorized'} · ${unread?"Unread":"Read"}`),make("small",anchorLabel(note.anchor)),
          make("small",`Created ${new Date(note.createdAt).toLocaleString()} · Updated ${new Date(note.updatedAt||note.createdAt).toLocaleString()} · ${reviewState} · ${note.github?`${providerName} ${note.github.source} #${note.github.number} · ${threadState} · ${note.github.author||""}`:"local"}`));
        }
        if(!rightDockApi||root.KiCadAndroidRuntime)card.append(badge);
        if(note.mentions?.length)card.append(make("small",`Mentions: ${note.mentions.map(login=>"@"+login).join(", ")}`));
        if(note.github?.createdAt)card.append(make('small',`${providerName} posted ${new Date(note.github.createdAt).toLocaleString()}${note.github.updatedAt?` · edited ${new Date(note.github.updatedAt).toLocaleString()}`:''}`));
        const actions=make("div");actions.className="inspector-actions";
        const goTo=button('Go to',async()=>{if(!await locateReviewComment(note.anchor,note.text.split(/\r?\n/)[0].slice(0,100),note.id))commentStatus('This saved comment location is unavailable in the current drawing revision.',true);});goTo.className='icon-only comment-goto';goTo.setAttribute('data-icon','locate');goTo.setAttribute('aria-label','Go to comment location');goTo.title='Go to comment location';root.KiCadUIIcons?.decorate?.(goTo);
        card.onclick=event=>{if(event?.defaultPrevented||event?.ctrlKey||event?.metaKey||event?.shiftKey||event?.altKey||event?.button>0||root.getSelection?.()?.toString?.().trim())return;for(let node=event?.target;node&&node!==card;node=node.parentElement)if(['BUTTON','A','INPUT','SELECT','TEXTAREA','SUMMARY','DETAILS'].includes(node.tagName))return;goTo.click();};
        const markerNumber=displayedMarkerNumbers.get(note.id);
        if(markerNumber){
          goTo.textContent='#'+markerNumber;
          goTo.className='comment-goto chat-marker-link';
          goTo.setAttribute('data-icon',note.anchor.area?'area':'pin');
          goTo.title='Go to '+(note.anchor.area?'area ':'pin ')+markerNumber;
          goTo.setAttribute('aria-label',goTo.title);
          root.KiCadUIIcons?.label?.(goTo,'#'+markerNumber);
          root.KiCadUIIcons?.decorate?.(goTo);
        }
        actions.append(goTo);
        if(remoteAvailable&&root.KiCadRevisionActions&&KiCadReviewComments.commentCommit(note.anchor)){
          const compare=button('Compare revisions',()=>{try{compareCommentRevision(note);}catch(error){commentStatus(error.message,true);}});
          compare.className='chat-compare-revision icon-only';
          compare.title='Compare with the comment’s saved commit';
          compare.setAttribute('aria-label',compare.title);
          compare.setAttribute('data-icon','compare');
          root.KiCadUIIcons?.decorate?.(compare);
          actions.append(compare);
        }
        actions.append(
          button(unread?"Mark read":"Mark unread",()=>markRead(note,unread)));
        const noteEffectiveState=commentState(note);
        if(root.KiCadCommentChangeDelta?.canHighlightChange?.({...note,effectiveState:noteEffectiveState},scope())){
          const deltaBtn=button('Highlight change',()=>{void highlightCommentChange({...note,effectiveState:noteEffectiveState}).catch(err=>commentStatus(err?.message||'Could not highlight change.',true));});
          deltaBtn.className='comment-highlight-change';
          deltaBtn.title='Highlight design changes in this commented area/target since '+String(note.anchor?.ref||'').slice(0,8);
          actions.append(deltaBtn);
        }
        if(note.github){actions.append(safetyActions(note.github.author,note.github.url));const link=make("a",`Open ${providerName} thread`);link.href=note.github.url;link.target="_blank";link.rel="noopener noreferrer";actions.append(link);if(remoteAvailable)actions.append(button('View thread',()=>readThread(note.github.source.startsWith('discussion')?'discussion':'issue',note.github.number)));
          if(remoteAvailable)actions.append(button('Reply',async()=>{
            if(provider==='gitlab'&&note.github.url.includes('#')){
              try{
                const issue=await readThread('issue',note.github.number);
                if(!issue)return;
                if(!chatPanel?.replyToAnnotation)throw Error('The GitLab reply composer is unavailable.');
                chatPanel.replyToAnnotation(note);
              }catch(error){showThreadNotice(error.message);commentStatus(error.message,true);}
              return;
            }
            const type=provider==='gitlab'||note.github.source.startsWith('discussion')?'discussion':'issue';editComment({id:crypto.randomUUID(),createdAt:new Date().toISOString(),text:'',severity:'info',state:'open',threadType:type,anchor:{...note.anchor}});$("editorDestination").value=provider==='gitlab'||type==='issue'?'existing-issue':'existing-discussion';$("editorThreadNumber").value=String(note.github.number);editorDestinationChanged();commentStatus(`Reply draft for ${providerName} ${type} #${note.github.number}. Enter your text, then Comment.`);
          }));
          if(isOwnRemoteComment(note)){
            actions.append(button("Delete",async()=>{try{await deleteCommentNote(note);}catch(error){commentStatus(error.message,true);}}));
          }
        }
        else if(!note.remoteRefs?.length) {const draft=button(`Open ${providerName} composer`,async()=>{try{editComment(note);await prepareWebsiteHandoff();}catch(error){commentStatus(error.message,true);}});draft.className="github-draft-action";draft.hidden=!websiteHandoffAvailable;actions.append(button("Edit",()=>editComment(note)),draft,
          button("Delete",async()=>{try{await deleteCommentNote(note);}catch(error){commentStatus(error.message,true);}}));
        }
        if(!note.github&&!note.remoteRefs?.length){for(const [state,label] of [["open","Reopen review"],["closed","Mark closed"],["skipped","Skip"],["resolved","Resolve"]])if((note.state||"open")!==state)actions.append(button(label,()=>setNoteState(note,state)));}
        if(note.github||note.remoteRefs?.length)actions.append(button(commentState(note)==='skipped'?'Follow issue state':'Skip review',()=>setNoteState(note,commentState(note)==='skipped'?'open':'skipped')));
        if(!note.github&&!note.remoteRefs?.length&&remoteAvailable){if(!rightDockApi)actions.append(button(`Choose ${providerName} destination`,()=>inspector("github")));const publish=button(`Publish to ${providerName}`,()=>{try{if(!rightDockApi)assertNoteDestination(note);const destination=$('commentDestination').value,number=$('threadNumber').value,category=$('discussionCategory').value;editComment(note);$('editorDestination').value=destination;$('editorThreadNumber').value=number;$('editorCategory').value=category;editorDestinationChanged();reviewPost();}catch(error){commentStatus(error.message,true);}});publish.className="github-publish-action";publish.disabled=policyStatus?.allowed===false;if(publish.disabled)publish.title=policyStatus.reason||"Repository comment policy restricts publishing.";actions.append(publish);}
        if(!note.github){if(note.tags?.length)card.append(make("small",`Tags: ${note.tags.join(", ")}`));for(const ref of note.remoteRefs||[]){const link=make("a",`${ref.kind} #${ref.number}`);link.href=ref.url;link.target="_blank";link.rel="noopener noreferrer";card.append(link);if(remoteAvailable)card.append(button('View thread',()=>readThread(ref.kind==='discussion'?'discussion':'issue',ref.number)));}}
        const attachments=make('div');attachments.className='comment-attachment-thumbnails';
        for(const source of compactHome?[]:note.capture?[note.capture.dataUrl]:(note.attachments||[]).map(item=>item.url)){
          const link=make('a'),image=make('img'),fallback=make('span',note.capture?'Download screenshot':'Open screenshot');
          link.className='comment-attachment-thumbnail';link.href=source;
          link.title=note.capture?'Download screenshot':'Open screenshot';link.setAttribute('aria-label',link.title);
          if(note.capture)link.download='kicad-review-'+note.id+'.png';
          else{link.target='_blank';link.rel='noopener noreferrer';image.loading='lazy';image.referrerPolicy='no-referrer';}
          image.alt='';fallback.hidden=true;fallback.className='comment-attachment-fallback';
          image.onerror=()=>{image.hidden=true;fallback.hidden=false;};
          root.KiCadCommentCompose.bindImageViewer(document,image,link);
          image.src=source;link.append(image,fallback);attachments.append(link);
        }
        if(attachments.children.length)card.append(attachments);
        const primaryKeep=new Set(['Go to','Highlight change','View thread','Reply','Edit']);
        const send=rightDockApi&&actions.querySelector('.github-publish-action');
        if(send){
          send.textContent='Send';
          send.setAttribute('data-icon','send');
          if(!send.disabled)send.title='Send comment';
          root.KiCadUIIcons?.decorate?.(send);
        }
        const more=make('details'),toggle=make('summary','⋯'),popup=make('div');
        more.className='note-more-actions';
        popup.className='note-actions-popup';
        toggle.setAttribute('aria-label','More comment actions');
        toggle.title='More comment actions';
        if(typeof popup.showPopover==='function')popup.setAttribute('popover','manual');
        more.append(toggle,popup);
        more.addEventListener('toggle',event=>{
          if(event.target!==more)return;
          if(!more.open){
            if(typeof popup.hidePopover==='function'&&popup.matches(':popover-open'))popup.hidePopover();
            if(activeNoteMenu?.more===more)activeNoteMenu=null;
            return;
          }
          if(!more.isConnected)return;
          if(activeNoteMenu?.more===more){positionNoteMenu();return;}
          if(activeNoteMenu)activeNoteMenu.more.open=false;
          activeNoteMenu={more,toggle,popup};
          popup.showPopover?.();
          positionNoteMenu();
        });
        more.onkeydown=event=>{
          if(event.key!=='Escape'||!more.open)return;
          event.preventDefault();event.stopPropagation();
          if(typeof popup.hidePopover==='function'&&popup.matches(':popover-open'))popup.hidePopover();
          more.open=false;toggle.focus();
        };
        popup.addEventListener('click',event=>{
          if(event.target.closest?.('button,a'))more.open=false;
        },true);
        const details=make('details'),noteDetails=make('div');
        noteDetails.className='note-metadata';
        details.append(make('summary','Comment details'),noteDetails);
        details.addEventListener('toggle',positionNoteMenu);
        for(const item of [...card.children])if(['SMALL','STRONG'].includes(item.tagName))noteDetails.append(item);
        if(noteDetails.children.length)popup.append(details);
        let deleteAction;
        for(const action of [...actions.children]){
          const label=action.textContent;
          if(action===send||action===goTo||action.classList.contains('chat-compare-revision')||primaryKeep.has(label))continue;
          if(label==='Delete'){deleteAction=action;continue;}
          const icon={'Mark read':'eye','Mark unread':'eye-off','Mark closed':'close'}[label];
          if(icon)action.setAttribute('data-icon',icon);
          if(action.classList.contains('github-draft-action'))action.setAttribute('data-icon','detach');
          popup.append(action);
        }
        if(deleteAction){
          deleteAction.classList.add('note-action-destructive');
          deleteAction.setAttribute('data-icon','trash');
          popup.append(deleteAction);
        }
        actions.append(more);card.append(actions);noteList.append(card);
        renderedNoteCards.push({card});
        root.KiCadUIIcons?.decorate?.(popup);
        more.open=openNoteMenus.has(note.id);
      }
      if(!shown.length)noteList.append(make("p","No annotations match these filters."));
      noteList.hidden=!noteList.children.length;
      if(Number.isFinite(noteScroll))noteList.scrollTop=noteScroll;
      rightDockApi?.setCommentCount?.(allNotes().length||conversationItems.length);
      const linked=$("githubThreadList");linked.replaceChildren();const urls=new Set();
      for(const note of allNotes().filter(note=>!isBlocked(note.github?.author)).filter(note=>commentCategory==='all'||KiCadReviewComments.commentType(note)===commentCategory))for(const thread of [...(note.remoteRefs||[]),...(note.github?[{url:note.github.url,kind:note.github.source,number:note.github.number}]:[])]){
        if(!thread.url||urls.has(thread.url))continue;urls.add(thread.url);const row=make("article");row.className="note";
        const link=make("a",`${thread.kind||"thread"} #${thread.number}`);link.href=thread.url;link.target="_blank";link.rel="noopener noreferrer";row.append(link,make('p',note.text));if(remoteAvailable)row.append(button('View thread',()=>readThread(thread.kind?.startsWith('discussion')?'discussion':'issue',thread.number)));linked.append(row);
      }
      if(!urls.size)linked.append(make("p",`No linked conversations for this drawing. Publish a saved note or load ${providerName} annotations.`));
    }
    async function loadGitHub({apply=true}={}) {
      if(singleReviewIssue)return readThread('issue',singleReviewIssue,{refresh:loadedThread?.number===singleReviewIssue});
      const run=++remoteLoad,target=scope();$("refreshGitHub").disabled=true;
      try{const result=await requestComment(provider==='gitlab'?"comment-remote-list":"github-annotations",{...target,includeDiscussions:$("commentDestination").value.includes("discussion"),...(options.pullNumber?{pullNumber:options.pullNumber,pullRepository:options.pullRepository}:{}),
          ...(['existing-issue','existing-discussion'].includes($("commentDestination").value)&&Number.isSafeInteger(Number($("threadNumber").value))&&Number($("threadNumber").value)>0?{[$("commentDestination").value==='existing-discussion'?'discussionNumber':'issueNumber']:Number($("threadNumber").value)}:{})});
        if(run!==remoteLoad||target.file!==scope().file)return;if(!apply)return{...result,syncFile:target.file};applyRemoteAnnotations(result);renderComments();draw();commentStatus(`Loaded ${remoteNotes.length} ${providerName} annotations. ${result.warnings.join(" ")}`);
      }catch(error){if(!apply)throw error;if(run===remoteLoad)commentStatus(error.message,true);}finally{if(run===remoteLoad)$("refreshGitHub").disabled=false;}
    }
    function applyRemoteAnnotations(result){
      if((result.warnings||[]).some(w=>/truncat|pagination|incomplete|omitted|missing|not included/i.test(w))){remoteNotes=KiCadReviewComments.mergeAnnotations(remoteNotes,result.notes);return;}
      if(result.coverage?.kind==='thread'){const prefix=result.coverage.url;if(typeof prefix!=='string'||!prefix){remoteNotes=KiCadReviewComments.mergeAnnotations(remoteNotes,result.notes);return;}remoteNotes=KiCadReviewComments.mergeAnnotations(remoteNotes.filter(note=>note.github?.url!==prefix&&!note.github?.url?.startsWith(prefix+'#')),result.notes);return;}
      remoteNotes=result.notes;
    }
    function point(event) {
      const canvas = getCanvas(); if (!canvas?.viewport?.camera || !canvas.canvas) return null;
      const rect = canvas.canvas.getBoundingClientRect();
      const camera=canvas.viewport.camera,world = camera.screen_to_world({x:(event.clientX-rect.left)*(camera.width||rect.width)/rect.width,y:(event.clientY-rect.top)*(camera.height||rect.height)/rect.height});
      return Number.isFinite(world?.x) && Number.isFinite(world?.y) ? {x:world.x,y:world.y} : null;
    }
    function screen(at) {
      const canvas = getCanvas(); if (!canvas?.canvas || !canvas.viewport?.camera || !at) return null;
      const rect = canvas.canvas.getBoundingClientRect(),camera=canvas.viewport.camera;
      const p = canvas.viewport.camera.world_to_screen(at);
      return Number.isFinite(p?.x) && Number.isFinite(p?.y) ? hostPoint({x:p.x*rect.width/(camera.width||rect.width)+rect.left,y:p.y*rect.height/(camera.height||rect.height)+rect.top}) : null;
    }
    function hostPoint(pixel) {
      const host=$('drawingHost'),rect=host.getBoundingClientRect();
      if(!(rect.width>0&&rect.height>0))return null;
      const x=(pixel.x-rect.left)*(host.clientWidth||rect.width)/rect.width;
      const y=(pixel.y-rect.top)*(host.clientHeight||rect.height)/rect.height;
      return Number.isFinite(x)&&Number.isFinite(y)?{x,y}:null;
    }
    function svg(tag, attrs) { const node = document.createElementNS("http://www.w3.org/2000/svg",tag); for (const [key,value] of Object.entries(attrs)) node.setAttribute(key,String(value)); return node; }
    const populationOverlays=populationOverlayCache(),populationBounds=new WeakMap();
    let variantPreview=false,variantTextState=null;
    function syncVariantFields(canvas,path,records){
      const primitives=canvas?.primitives;
      if(!primitives)return new Map();
      if(variantTextState?.canvas===canvas&&variantTextState.primitives===primitives&&variantTextState.objects===objects&&variantTextState.path===path)return variantTextState.byPart;
      const values=new Map(),byPart=new Map();
      for(const {item,fields} of records){
        if(!fields.length||!item.uuid)continue;
        const owned=getPrimitiveUuidIndex(primitives)?.get(item.uuid)||[];
        const matching=owned.filter(p=>p.type==='text'&&!p.hidden&&fields.includes(p.property));
        if(!matching.length)continue;
        const resolver=matching.some(p=>String(item.properties[p.property]).includes('${'))?variableResolver(path).resolver:null;
        for(const primitive of matching){
          const value=String(item.properties[primitive.property]??'');
          const text=resolver?.resolve(value,item.properties)??value;
          values.set(primitive,text);
        }
        byPart.set(item.id,matching);
      }
      const hasPrevious=Boolean(canvas.variantFieldText?.size);
      canvas.variantFieldText=values;
      variantTextState={canvas,primitives,objects,path,byPart};
      if(hasPrevious||values.size)canvas.requestDraw?.();
      return byPart;
    }
    function drawVariantPreview(overlay,records,project,fieldsByPart,canvas){
      if(!variantPreview)return;
      const addBox=(part,points,round=false)=>{
        const corners=points.map(point=>project(point,part));
        if(corners.some(p=>!p))return;
        const xs=corners.map(p=>p.x),ys=corners.map(p=>p.y);
        const x=Math.min(...xs),y=Math.min(...ys),width=Math.max(...xs)-x,height=Math.max(...ys)-y;
        overlay.append(svg('rect',{x:x-4-(round?6:0),y:y-4-(round?6:0),width:width+8+(round?12:0),height:height+8+(round?12:0),rx:round?10:4,
          fill:'#ffab40','fill-opacity':'.12',stroke:'#ef9c28','stroke-width':'1.5','data-variant-change':part.id}));
      };
      for(const {item,fields,placementChanged} of records){
        if(!fields.length&&!placementChanged)continue;
        const visible=(fieldsByPart?.get(item.id)||[]).filter(p=>canvas.geometryVisible?.(p)!==false&&(!p.layer||canvas.visibleLayers?.has(p.layer)!==false));
        const boxes=visible.map(p=>canvas.textBounds?.(p)||root.KiCadOwnedCanvas?.bounds([{...p,text:canvas.variantFieldText?.get(p)??p.text}])).filter(box=>box?.w>0&&box.h>0);
        for(const box of boxes)addBox(item,[{x:box.x,y:box.y},{x:box.x+box.w,y:box.y},{x:box.x,y:box.y+box.h},{x:box.x+box.w,y:box.y+box.h}]);
        if(placementChanged||boxes.length<fields.length)addBox(item,[item.position],true);
      }
    }
    function populationMark(record,canvas,origin){
      const {item}=record,primitives=canvas?.primitives;
      let cached=populationBounds.get(record);
      if(!cached||cached.primitives!==primitives||cached.length!==primitives?.length){
        const owned=getPrimitiveUuidIndex(primitives)?.get(item.uuid)||[];
        const body=owned.filter(p=>!p.hidden&&!p.hole&&p.type!=='text'&&
          (item.kind==='symbol'?p.kind==='symbol'&&(p.stroke!==false||p.fill):item.kind==='sheet'?p.kind==='sheet'&&p.type==='polygon':p.kind==='footprint-hit'));
        const pinKind=item.kind==='symbol'?'pin':item.kind==='sheet'?'sheet-pin':'pad';
        const box=root.KiCadOwnedCanvas?.bounds(body.length?body:owned.filter(p=>p.kind===pinKind&&!p.hole));
        // Open symbols may have only a horizontal or vertical pin span.
        const width=Math.max(.6,box?.w||2.54),height=Math.max(.6,box?.h||2.54);
        const center=box&&{x:box.x+box.w/2,y:box.y+box.h/2};
        cached={primitives,length:primitives?.length,center,width,height};
        populationBounds.set(record,cached);
      }
      const center=cached.center||item.position,p=cached.center?screen(center):origin;
      const x=screen({x:center.x+cached.width/2,y:center.y}),y=screen({x:center.x,y:center.y+cached.height/2});
      if(!p||!x||!y)return null;
      const arm=.8*Math.min(Math.hypot(x.x-p.x,x.y-p.y),Math.hypot(y.x-p.x,y.y-p.y));
      const halfWidth=Math.abs(x.x-p.x)+Math.abs(y.x-p.x);
      const halfHeight=Math.abs(x.y-p.y)+Math.abs(y.y-p.y);
      return {p,arm,halfWidth,halfHeight};
    }
    const exclusionBadges=new WeakMap(),exclusionOutlines=new WeakMap();
    let hoveredExclusion=null,visibleExclusionBadge=null;
    const sheetExclusionBadges=new WeakMap();
    function buildExclusionChipGroup(item,exclusions){
      const icons=svg('g',{class:'schematic-exclusion-markers','data-symbol-exclusions':item.reference||item.label||item.id});
      for(const [index,key]of exclusions.entries()){
        const {label,name}=exclusionMarkers[key];
        const chip=svg('g',{class:'schematic-exclusion '+key,transform:'translate('+index*27+' 0)','data-exclusion':key});
        const title=svg('title',{});title.textContent=name;
        const text=svg('text',{x:12.5,y:10,'text-anchor':'middle'});text.textContent="−"+label;
        chip.append(title,svg('rect',{x:.5,y:.5,width:24,height:13,rx:3}),text);
        icons.append(chip);
      }
      return icons;
    }
    function drawExclusionOutlines(overlay,records,canvas){
      const host=$('drawingHost'),{width,height}=host.getBoundingClientRect();
      const viewW=host.clientWidth||width,viewH=host.clientHeight||height;
      for(const record of records){
        const hasSim=record.exclusions.includes('simulation');
        const isSheet=record.item.kind==='sheet';
        if(!hasSim&&!(isSheet&&record.exclusions.length))continue;
        const origin=screen(record.item.position),bounds=origin&&populationMark(record,canvas,origin);
        if(!bounds)continue;
        const {p,halfWidth,halfHeight}=bounds;
        if(p.x+halfWidth<0||p.y+halfHeight<0||p.x-halfWidth>viewW||p.y-halfHeight>viewH)continue;
        if(hasSim){
          let outline=exclusionOutlines.get(record);
          if(!outline){
            outline=svg('rect',{class:'schematic-exclusion-outline',rx:2});
            exclusionOutlines.set(record,outline);
          }
          for(const [key,value]of Object.entries({x:p.x-halfWidth-2,y:p.y-halfHeight-2,width:2*halfWidth+4,height:2*halfHeight+4})){
            outline.setAttribute(key,String(value));
          }
          overlay.append(outline);
        }
        if(isSheet&&record.exclusions.length&&halfWidth>=12){
          let badges=sheetExclusionBadges.get(record);
          if(!badges){
            badges=buildExclusionChipGroup(record.item,record.exclusions);
            badges.setAttribute('data-sheet-exclusions',record.item.label||record.item.id);
            sheetExclusionBadges.set(record,badges);
          }
          const span=record.exclusions.length*27-2;
          const left=Math.round(Math.max(4,Math.min(viewW-span-4,p.x+halfWidth-span-3)));
          const top=Math.round(Math.max(4,Math.min(viewH-18,p.y-halfHeight+3)));
          badges.setAttribute('transform','translate('+left+' '+top+')');
          overlay.append(badges);
        }
      }
    }
    function drawHoveredExclusion(overlay,records,canvas){
      visibleExclusionBadge?.remove();visibleExclusionBadge=null;
      if(!hoveredExclusion||measureMode||commentMode)return;
      const record=records.find(({item,exclusions})=>item.uuid===hoveredExclusion&&exclusions.length);
      if(!record)return;
      const {item,exclusions}=record,origin=screen(item.position),bounds=origin&&populationMark(record,canvas,origin);
      if(!bounds)return;
      const {p,halfWidth,halfHeight}=bounds,span=exclusions.length*27-2;
      const host=$('drawingHost'),rect=host.getBoundingClientRect(),width=host.clientWidth||rect.width,height=host.clientHeight||rect.height;
      if(p.x+halfWidth<0||p.y+halfHeight<0||p.x-halfWidth>width||p.y-halfHeight>height)return;
      const left=Math.round(Math.max(4,Math.min(width-span-4,p.x+halfWidth+4)));
      const top=Math.round(Math.max(4,Math.min(height-18,p.y+halfHeight+3)));
      let icons=exclusionBadges.get(record);
      if(!icons){
        icons=svg('g',{class:'schematic-exclusion-markers','data-symbol-exclusions':item.reference||item.id});
        for(const [index,key]of exclusions.entries()){
          const {label,name}=exclusionMarkers[key];
          const chip=svg('g',{class:'schematic-exclusion '+key,transform:'translate('+index*27+' 0)','data-exclusion':key});
          const title=svg('title',{});title.textContent=name;
          const text=svg('text',{x:12.5,y:10,'text-anchor':'middle'});text.textContent="−"+label;
          chip.append(title,svg('rect',{x:.5,y:.5,width:24,height:13,rx:3}),text);
          icons.append(chip);
        }
        exclusionBadges.set(record,icons);
      }
      icons.setAttribute('transform','translate('+left+' '+top+')');
      overlay.append(icons);visibleExclusionBadge=icons;
    }
    function setHoveredExclusion(canvas,uuid=null){
      if(pcb||hoveredExclusion===uuid)return;
      hoveredExclusion=uuid;
      drawHoveredExclusion($('reviewOverlay'),populationOverlays(objects,model,variant,currentFile()||rootFile),canvas);
    }
    function clearResultsOverlay(){
      clearTimeout(fastSIFollowTimer);fastSIFollowTimer=0;
      scene?.setPulsingNet?.(null);
      traceImpedanceView?.clearResults?.();
      fastSIView?.clearOverlay?.();
      setTraceResistance(null,currentFile(),true);
      scene?.setAnalysisOverlay?.(null);
      fastPISession?.clearOverlay?.();
      updateHighlights();
      draw();
    }
    function activeResultsOffer(){
      if(resistanceView&&resistanceView.path===currentFile()){
        const netLabel=resistanceView.route?.net||'Trace';
        const modeLabel=resistanceView.route?.siMode?'Interference':resistanceView.route?.dropCurrentA?'Drop heat map':'Resistance overlay';
        return {
          chip:resistanceView.route?.siMode?`Interference · ${netLabel}`:`${modeLabel} · ${netLabel}`,
          label:'Clear results',
          title:'Clear displayed analysis results overlay',
          action:clearResultsOverlay
        };
      }
      if(fastPISession?.hasOverlay?.()){
        return {
          chip:'Fast DC drop results',
          label:'Clear results',
          title:'Clear displayed Fast DC drop overlay',
          action:clearResultsOverlay
        };
      }
      return null;
    }
    let settingTraceResistance=false;
    function setTraceResistance(route,path,skipHighlightRefresh=false){
      if(!route&&!resistanceView&&!resistanceScene)return;
      if(settingTraceResistance)return;
      settingTraceResistance=true;
      try{
        const hadResults=Boolean(resistanceView),previousLabel=resistanceView?.route?.net;
        if(resistanceScene){resistanceScene.setTraceResistanceOverlay?.([]);resistanceScene=null;}
        resistanceView=null;
        if(route&&path===currentFile()){
          const surfaces=root.KiCadTraceImpedance.resistanceSurfaces(route);
          if(surfaces.length||route.zonePolygons?.length)resistanceView={path,route,surfaces,groups:null};
        }
        if(!skipHighlightRefresh&&(hadResults!==Boolean(resistanceView)||previousLabel!==resistanceView?.route?.net))updateHighlights();
        draw();
      }finally{
        settingTraceResistance=false;
      }
    }
    function drawTraceResistance(overlay,canvas){
      if(!resistanceView||resistanceView.path!==currentFile()){
        if(resistanceScene){resistanceScene.setTraceResistanceOverlay?.([]);resistanceScene=null;}
        return;
      }
      if(scene){
        if(resistanceScene!==scene){
          resistanceScene?.setTraceResistanceOverlay?.([]);
          resistanceScene=scene;
          scene.setTraceResistanceOverlay?.(resistanceView.surfaces,resistanceView.route);
          sync3DTraceDropHandles(scene,resistanceView.route);
        }
        return;
      }
      if(resistanceScene){resistanceScene.setTraceResistanceOverlay?.([]);resistanceScene=null;}
      if(!resistanceView.groups){
        const route=resistanceView.route;
        const totalR=route?.resistanceOhm||1;
        const fieldMode=route?.fieldMode||(Number.isFinite(route?.dropCurrentA)&&route.dropCurrentA>0?'drop':'resistance');
        const dropCurrentA=Number.isFinite(route?.dropCurrentA)&&route.dropCurrentA>0?route.dropCurrentA:1;
        const copperMmByLayer=new Map((route?.sections||[]).map(s=>[s.layer,Number.isFinite(s.copperThicknessMm)&&s.copperThicknessMm>0?s.copperThicknessMm:0.035]));
        const palette=route?.siMode
          ?[[59,111,216],[34,184,207],[245,184,65],[249,115,22],[239,68,68]]
          :[[22,52,168],[26,128,224],[22,198,202],[112,222,118],[246,214,68],[244,128,42],[216,36,48]];
        const colorAt=f=>{
          const c=Math.max(0,Math.min(1,f)),pos=c*(palette.length-1),idx=Math.min(palette.length-2,Math.floor(pos)),t=pos-idx;
          return 'rgb('+palette[idx].map((v,i)=>Math.round(v+t*(palette[idx+1][i]-v))).join(',')+')';
        };
        const layerGroups=new Map();
        const getGroup=layer=>{
          if(!layerGroups.has(layer))layerGroups.set(layer,svg('g',{'data-resistance-layer':layer,opacity:.94}));
          return layerGroups.get(layer);
        };
        // Smooth vector-exact zone gradients clipped to saved zone polygons.
        let gradIdx=0;
        // Fast SI Noise & Crosstalk: coalesce connected segments per (layer, severityBucket) into continuous
        // polylines and draw outer->mid->inner feathered layers so vertices never show cap-overlap knots.
        if(route?.siNoiseHalos?.length){
          const buckets=new Map();
          for(const h of route.siNoiseHalos){
            if(!h.start||!h.end||!h.layer)continue;
            const sev=Math.max(0.16,Math.min(1,h.severity||0.35));
            const bKey=`${h.layer}|${Math.round(sev*8)}`;
            const r=Math.max(h.widthMm*1.35,Math.min(1.5,h.haloRadiusMm||0.72));
            if(!buckets.has(bKey))buckets.set(bKey,{layer:h.layer,sev,w:h.widthMm||0.25,r,segs:[]});
            const entry=buckets.get(bKey);
            entry.segs.push([h.start[0],h.start[1],h.end[0],h.end[1]]);
            if(r>entry.r)entry.r=r;
          }
          const ptKey=(x,y)=>`${Math.round(x*50)}:${Math.round(y*50)}`;
          const chainsByLayer=[];
          for(const entry of buckets.values()){
            const list=entry.segs,used=new Uint8Array(list.length),byEnd=new Map();
            const addEnd=(pk,idx)=>{if(!byEnd.has(pk))byEnd.set(pk,[]);byEnd.get(pk).push(idx);};
            list.forEach((s,i)=>{addEnd(ptKey(s[0],s[1]),i);addEnd(ptKey(s[2],s[3]),i);});
            const dParts=[];
            for(let i=0;i<list.length;i++){
              if(used[i])continue;
              used[i]=1;
              const pts=[[list[i][0],list[i][1]],[list[i][2],list[i][3]]];
              let ext=true;
              while(ext){
                ext=false;const tail=pts[pts.length-1];
                for(const ni of (byEnd.get(ptKey(tail[0],tail[1]))||[])){
                  if(used[ni])continue;const ns=list[ni];
                  if(Math.hypot(ns[0]-tail[0],ns[1]-tail[1])<0.04){used[ni]=1;pts.push([ns[2],ns[3]]);ext=true;break;}
                  if(Math.hypot(ns[2]-tail[0],ns[3]-tail[1])<0.04){used[ni]=1;pts.push([ns[0],ns[1]]);ext=true;break;}
                }
              }
              ext=true;
              while(ext){
                ext=false;const head=pts[0];
                for(const ni of (byEnd.get(ptKey(head[0],head[1]))||[])){
                  if(used[ni])continue;const ns=list[ni];
                  if(Math.hypot(ns[2]-head[0],ns[3]-head[1])<0.04){used[ni]=1;pts.unshift([ns[0],ns[1]]);ext=true;break;}
                  if(Math.hypot(ns[0]-head[0],ns[1]-head[1])<0.04){used[ni]=1;pts.unshift([ns[2],ns[3]]);ext=true;break;}
                }
              }
              dParts.push('M'+pts.map(p=>p[0].toFixed(3)+' '+p[1].toFixed(3)).join('L'));
            }
            if(dParts.length)chainsByLayer.push({...entry,d:dParts.join(' ')});
          }
          // Render outer->mid->inner across all chains so outer halos never paint over inner cores
          const haloBands=[[2.1,0.055,0.45],[1.48,0.09,0.68],[0.95,0.14,0.86],[0.48,0.20,1.0]];
          for(const [wMul,op,colScale] of haloBands){
            for(const ch of chainsByLayer){
              getGroup(ch.layer).append(svg('path',{
                d:ch.d,fill:'none',
                stroke:colorAt(Math.max(0.08,ch.sev*colScale)),
                'stroke-width':(ch.w+ch.r*wMul).toFixed(3),
                'stroke-linecap':'round','stroke-linejoin':'round',
                'stroke-opacity':(op*(0.65+0.45*ch.sev)).toFixed(3)
              }));
            }
          }
        }
        // High-definition 2D harmonic zone field textures clipped to exact vector zone polygons
        let renderedHarmonicZones=false;
        const zoneFieldEntries=(resistanceView.surfaces||[]).flatMap(s=>Array.isArray(s.zoneFields)?s.zoneFields:[]);
        if(zoneFieldEntries.length&&typeof document!=='undefined'){
          for(const zf of zoneFieldEntries){
            if(!zf.points?.length||!zf.rgba||!(zf.width>0&&zf.height>0))continue;
            try{
              const c2d=document.createElement('canvas');
              c2d.width=zf.width;c2d.height=zf.height;
              const ctx2d=c2d.getContext?.('2d');
              if(!ctx2d||!c2d.toDataURL)continue;
              const imgData=ctx2d.createImageData(zf.width,zf.height);
              imgData.data.set(zf.rgba);
              ctx2d.putImageData(imgData,0,0);
              const href=c2d.toDataURL('image/png');
              const group=getGroup(zf.layer);
              const cid='res-zone-clip-'+(++gradIdx);
              const defs=svg('defs',{});
              const cp=svg('clipPath',{id:cid,clipPathUnits:'userSpaceOnUse'});
              const d='M'+zf.points.map(p=>p[0]+' '+p[1]).join('L')+'Z';
              cp.append(svg('path',{d}));
              defs.append(cp);group.append(defs);
              const b=zf.bounds;
              group.append(svg('image',{
                href,x:b.minX,y:b.minY,width:b.maxX-b.minX,height:b.maxY-b.minY,
                'clip-path':`url(#${cid})`,preserveAspectRatio:'none',
                opacity:route?.siMode?'.36':'.86'
              }));
              renderedHarmonicZones=true;
            }catch{}
          }
        }
        if(!renderedHarmonicZones){
          for(const zp of route?.zonePolygons||[]){
            if(!zp.points?.length)continue;
            const group=getGroup(zp.layer);
            const gid='res-zone-grad-'+(++gradIdx);
            const defs=svg('defs',{});
            const lg=svg('linearGradient',{id:gid,gradientUnits:'userSpaceOnUse',x1:zp.start[0],y1:zp.start[1],x2:zp.end[0],y2:zp.end[1]});
            const f0=zp.cumulativeStartOhm/totalR,f1=zp.cumulativeEndOhm/totalR;
            for(let s=0;s<=6;s++){
              const frac=s/6;
              lg.append(svg('stop',{offset:(frac*100)+'%', 'stop-color':colorAt(f0+(f1-f0)*frac)}));
            }
            defs.append(lg);group.append(defs);
            const d='M'+zp.points.map(p=>p[0]+' '+p[1]).join('L')+'Z';
            group.append(svg('path',{d,fill:`url(#${gid})`,'fill-opacity':route?.siMode?'.32':'.72'}));
          }
        }
        // Smooth round-capped trace segments across all layers (coalesced to <= ~160 SVG nodes).
        let maxTraceJ=0;
        if(fieldMode==='current-density'||fieldMode==='power-loss'||fieldMode==='bottleneck'){
          const bottleneckScale=Number.isFinite(route?.dropCurrentA)&&route.dropCurrentA>0?dropCurrentA:1;
          for(const step of route?.resistanceProfile||[]){
            if(step.isZone)continue;
            const tMm=copperMmByLayer.get(step.layer)||0.035;
            const segL=Math.max(1e-4,Math.hypot(step.end[0]-step.start[0],step.end[1]-step.start[1]));
            const m=fieldMode==='current-density'
              ?dropCurrentA/Math.max(1e-6,(step.widthMm||0.2)*tMm)
              :fieldMode==='bottleneck'
                ?bottleneckScale*(step.stepResistanceOhm/segL)*1000
                :dropCurrentA*dropCurrentA*(step.stepResistanceOhm/segL)*1000;
            if(m>maxTraceJ)maxTraceJ=m;
          }
          if(!(maxTraceJ>0))maxTraceJ=1;
        }
        const svgRuns=[];
        const bottleneckScale=Number.isFinite(route?.dropCurrentA)&&route.dropCurrentA>0?dropCurrentA:1;
        for(const step of route?.resistanceProfile||[]){
          if(step.isZone)continue;
          const [x,y]=step.start,[X,Y]=step.end;
          if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(X)||!Number.isFinite(Y))continue;
          const dx=X-x,dy=Y-y,len=Math.hypot(dx,dy);
          if(!(len>1e-6))continue;
          const ux=dx/len,uy=dy/len,w=step.widthMm||0.25;
          const startOhm=Number.isFinite(step.cumulativeStartOhm)?step.cumulativeStartOhm:Math.max(0,step.cumulativeOhm-step.stepResistanceOhm);
          const endOhm=step.cumulativeOhm;
          const tMm=copperMmByLayer.get(step.layer)||0.035;
          const metricFrac=fieldMode==='current-density'
            ?(dropCurrentA/Math.max(1e-6,w*tMm))/maxTraceJ
            :fieldMode==='bottleneck'
              ?(bottleneckScale*(step.stepResistanceOhm/len)*1000)/maxTraceJ
              :fieldMode==='power-loss'
                ?(dropCurrentA*dropCurrentA*(step.stepResistanceOhm/len)*1000)/maxTraceJ
                :((startOhm+endOhm)*0.5)/totalR;
          const prev=svgRuns.length?svgRuns[svgRuns.length-1]:null;
          if(prev&&prev.layer===step.layer&&Math.abs(prev.w-w)<1e-6&&
             prev.isAggressor===(step.siMeta?.kind==='aggressor')&&
             Math.abs(prev.X-x)<1e-4&&Math.abs(prev.Y-y)<1e-4&&
             (prev.ux*ux+prev.uy*uy)>0.9999&&
             Math.abs(metricFrac-prev.metricFrac)<0.008){
            prev.X=X;prev.Y=Y;prev.endOhm=endOhm;
          }else{
            svgRuns.push({layer:step.layer,x,y,X,Y,ux,uy,w,startOhm,endOhm,metricFrac,isAggressor:step.siMeta?.kind==='aggressor'});
          }
        }
        // Draw victim traces first, then aggressor spine with crisp contrast halo on top
        const aggRuns=[];
        for(const run of svgRuns){
          const isAgg=route?.siMode&&run.isAggressor;
          if(isAgg){aggRuns.push(run);continue;}
          getGroup(run.layer).append(svg('line',{
            x1:run.x,y1:run.y,x2:run.X,y2:run.Y,
            stroke:colorAt(run.metricFrac),
            'stroke-width':route?.siMode?(run.w*0.86):run.w,
            'stroke-opacity':route?.siMode?'0.88':'1',
            'stroke-linecap':'round','stroke-linejoin':'round'
          }));
        }
        for(const run of aggRuns){
          const g=getGroup(run.layer);
          const coreW=Math.max(run.w*0.78,0.14);
          g.append(svg('line',{
            x1:run.x,y1:run.y,x2:run.X,y2:run.Y,
            stroke:'rgba(7,24,38,0.68)',
            'stroke-width':coreW+0.11,
            'stroke-linecap':'round','stroke-linejoin':'round'
          }));
          g.append(svg('line',{
            x1:run.x,y1:run.y,x2:run.X,y2:run.Y,
            stroke:'#7ef3ff',
            'stroke-width':coreW,
            'stroke-linecap':'round','stroke-linejoin':'round'
          }));
        }
        // Colored via pads bridging every traversed layer.
        for(const via of route?.resistanceVias||[]){
          const [vx,vy]=via.at||[];
          if(!Number.isFinite(vx)||!Number.isFinite(vy))continue;
          const r=(via.sizeMm||via.drillMm*2||0.6)/2,drillR=(via.drillMm||0.3)/2;
          for(const [layer,ohm] of [[via.fromLayer,via.cumulativeStartOhm],[via.toLayer,via.cumulativeEndOhm]]){
            if(!layer)continue;
            const g=getGroup(layer);
            g.append(svg('circle',{cx:vx,cy:vy,r,fill:colorAt(ohm/totalR)}));
            if(drillR>0&&drillR<r)g.append(svg('circle',{cx:vx,cy:vy,r:drillR,fill:'#141820'}));
          }
        }
        // Crisp tiny current-direction arrows on zones & traces when Current Density is selected
        for(const surf of resistanceView.surfaces||[]){
          const arrows=Array.isArray(surf.currentArrows)?surf.currentArrows:[];
          if(!arrows.length||!surf.layer)continue;
          const g=getGroup(surf.layer);
          const dParts=[];
          for(const a of arrows){
            const s=Math.max(0.22,a.sizeMm||0.45)*(0.82+0.34*(a.strength||0.5));
            const ux=a.ux,uy=a.uy,nx=-uy,ny=ux;
            const tx=a.x+ux*s*0.58,ty=a.y+uy*s*0.58;
            const lx=a.x-ux*s*0.46+nx*s*0.34,ly=a.y-uy*s*0.46+ny*s*0.34;
            const mx=a.x-ux*s*0.22,my=a.y-uy*s*0.22;
            const rx=a.x-ux*s*0.46-nx*s*0.34,ry=a.y-uy*s*0.46-ny*s*0.34;
            dParts.push(`M ${tx.toFixed(3)} ${ty.toFixed(3)} L ${lx.toFixed(3)} ${ly.toFixed(3)} L ${mx.toFixed(3)} ${my.toFixed(3)} L ${rx.toFixed(3)} ${ry.toFixed(3)} Z`);
          }
          if(dParts.length){
            g.append(svg('path',{
              d:dParts.join(' '),fill:'#f8fafc',stroke:'rgba(9,16,28,0.82)',
              'stroke-width':'0.09','paint-order':'stroke',opacity:'0.95'
            }));
          }
        }
        // Fast SI Biot-Savart & Ampère magnetic flux rings (traces, zones, and vias) + E-field lines
        for(const ring of route?.siMagneticRings||[]){
          if(ring.kind==='via-ring'){
            const [vx,vy]=ring.at||[];
            if(!Number.isFinite(vx)||!Number.isFinite(vy))continue;
            const g=getGroup(ring.fromLayer||'F.Cu');
            const sev=Math.max(0.22,Math.min(1,ring.severity||0.55));
            (ring.radii||[]).forEach((rawRad,idx)=>{
              const rad=Math.max(0.14,Math.min(0.95,rawRad));
              const f=Math.max(0.15,sev*(1-idx*0.26));
              g.append(svg('circle',{
                cx:vx,cy:vy,r:rad,fill:'none',stroke:colorAt(f),
                'stroke-width':Math.max(0.035,0.085-idx*0.02),
                'stroke-dasharray':idx===0?'none':'0.18 0.12',
                'stroke-opacity':((0.72-idx*0.22)*(0.6+0.4*sev)).toFixed(2)
              }));
            });
          }else if(ring.kind==='trace-ring'||ring.kind==='zone-ring'){
            const [cx,cy]=ring.at||[],[nx,ny]=ring.normal||[0,1],[ux,uy]=ring.tangent||[1,0];
            if(!Number.isFinite(cx)||!Number.isFinite(cy))continue;
            const g=getGroup(ring.layer||'F.Cu');
            const effW=Math.max(0.10,Math.min(0.85,ring.widthMm||0.25));
            const halfW=effW*0.5;
            const hBase=Math.max(0.10,Math.min(0.36,ring.heightMm||0.16));
            const sev=Math.max(0.2,Math.min(1,ring.severity||0.58));
            (ring.shells||[0.5,0.95]).forEach((s,idx)=>{
              const rx=Math.min(1.15,halfW+hBase*s*1.15);
              const ry=Math.max(0.08,Math.min(0.32,rx*0.30));
              const f=Math.max(0.12,Math.min(1,sev*(1-idx*0.24)));
              const ax=cx-nx*rx,ay=cy-ny*rx,bx=cx+nx*rx,by=cy+ny*rx;
              const c1x=cx+ux*ry,c1y=cy+uy*ry,c2x=cx-ux*ry,c2y=cy-uy*ry;
              const d=`M ${ax.toFixed(3)} ${ay.toFixed(3)} Q ${c1x.toFixed(3)} ${c1y.toFixed(3)} ${bx.toFixed(3)} ${by.toFixed(3)} Q ${c2x.toFixed(3)} ${c2y.toFixed(3)} ${ax.toFixed(3)} ${ay.toFixed(3)}`;
              g.append(svg('path',{
                d,fill:'none',stroke:colorAt(f),
                'stroke-width':Math.max(0.035,0.085-idx*0.02),
                'stroke-opacity':((0.76-idx*0.22)*(0.6+0.4*sev)).toFixed(2)
              }));
            });
          }
        }
        for(const el of route?.siElectricLines||[]){
          if(!el.start||!el.end)continue;
          const g=getGroup(el.layer||'F.Cu');
          const sev=Math.max(0.2,Math.min(1,el.severity||0.5));
          g.append(svg('line',{
            x1:el.start[0],y1:el.start[1],x2:el.end[0],y2:el.end[1],
            stroke:colorAt(Math.min(1,0.45+sev*0.55)),
            'stroke-width':'0.045','stroke-dasharray':'0.12 0.08',
            'stroke-opacity':(0.45+0.4*sev).toFixed(2)
          }));
        }
        resistanceView.groups=[...layerGroups.entries()];
      }
      const origin=screen({x:0,y:0}),x=screen({x:1,y:0}),y=screen({x:0,y:1});
      if(!origin||!x||!y)return;
      const transform='matrix('+[x.x-origin.x,x.y-origin.y,y.x-origin.x,y.y-origin.y,origin.x,origin.y].join(' ')+')';
      for(const [layer,group]of resistanceView.groups){
        // Show all layers & vias of the active resistance/drop route continuously;
        // subtly soften non-focused layers rather than hiding them.
        const focused=!canvas?.focusedLayer||canvas.focusedLayer===layer;
        group.setAttribute('opacity',focused?'0.94':'0.55');
        group.setAttribute('transform',transform);overlay.append(group);
      }
      // 2 draggable Source (S) & Sink (L) balls color-coded per net, clamped to net copper.
      const {startPt,endPt}=resolveTraceDropEndpoints(resistanceView.route);
      if(startPt&&endPt&&traceImpedanceSource?.ast&&root.KiCadTraceImpedance?.clampPointToNet){
        const netColor=root.KiCadSheetHierarchyLinks?.netColor?.(resistanceView.route.net,true)||'#38bdf8';
        const handleLayer=svg('g',{class:'trace-drop-handles'});
        const makeBall=(which,pt,coreColor,tagText)=>{
          const sc=screen({x:pt.x,y:pt.y});
          if(!sc)return;
          const isActive=active2DDropDrag?.which===which;
          const g=svg('g',{class:'trace-drop-handle','data-handle':which,style:`cursor:${isActive?'grabbing':'grab'};pointer-events:all`});
          // Generous transparent hit target (r=18) so grabbing is effortless at any zoom.
          g.append(
            svg('circle',{cx:sc.x,cy:sc.y,r:18,fill:'transparent','pointer-events':'all'}),
            svg('circle',{cx:sc.x,cy:sc.y,r:isActive?11.5:9.5,fill:netColor,'fill-opacity':isActive?'0.38':'0.26',stroke:netColor,'stroke-width':isActive?'2.4':'2'}),
            svg('circle',{cx:sc.x,cy:sc.y,r:isActive?6.2:5.4,fill:coreColor,stroke:'#0b1220','stroke-width':'1.4'}),
            Object.assign(svg('text',{x:sc.x,y:sc.y+3,'text-anchor':'middle',fill:'#0b1220','font-size':'8.5','font-weight':'700','pointer-events':'none'}),{textContent:tagText})
          );
          g.addEventListener('pointerdown',ev=>{
            if(ev.button!==0)return;
            ev.stopPropagation();ev.preventDefault();
            start2DDropDrag(which,pt.layer,ev.pointerId);
          });
          handleLayer.append(g);
        };
        makeBall('start',startPt,'#22c55e','S');
        makeBall('end',endPt,'#f97316','L');
        // Live readout pill near the sink handle when endpoints were dragged
        if(resistanceView.route._dragged){
          const scEnd=screen({x:endPt.x,y:endPt.y});
          if(scEnd){
            const rOhm=resistanceView.route.resistanceOhm||0;
            const rText=rOhm<1?(rOhm*1e3).toFixed(2)+' mΩ':rOhm.toFixed(3)+' Ω';
            const amps=resistanceView.route.dropCurrentA;
            const label=amps?`${rText} · ${(rOhm*amps*1e3).toFixed(2)} mV @ ${amps} A`:rText;
            const pill=svg('g',{transform:`translate(${scEnd.x+14},${scEnd.y-10})`,'pointer-events':'none'});
            const tw=Math.max(72,label.length*6.2+14);
            pill.append(
              svg('rect',{x:0,y:-11,width:tw,height:18,rx:5,fill:'rgba(11,18,32,0.92)',stroke:netColor,'stroke-width':'1'}),
              Object.assign(svg('text',{x:7,y:1.5,fill:'#f8fafc','font-size':'10.5','font-weight':'600'}),{textContent:label})
            );
            handleLayer.append(pill);
          }
        }
        overlay.append(handleLayer);
      }
    }
    const getOverlayEl=()=>document.getElementById('reviewOverlay')||document.querySelector('#drawingHost svg');
    const safeRun=(label,fn,fallback)=>{
      if(root.KiCadStartupHealth?.guard)return root.KiCadStartupHealth.guard(label,fn,fallback);
      try{return fn();}catch(err){try{console.warn('[KiCad Online]',label,err);}catch{}return fallback;}
    };
    let active2DDropDrag=null;
    function start2DDropDrag(which,layer,pointerId){
      stop2DDropDrag(false);
      const prevCursor=document.body.style.cursor;
      document.body.style.cursor='grabbing';
      const state={which,layer,pointerId,pendingPt:null,rafId:0,prevCursor,onMove:null,onUp:null};
      const flush=(force)=>{
        state.rafId=0;
        const pt=state.pendingPt;
        if(!pt)return;
        state.pendingPt=null;
        safeRun('2D endpoint drag',()=>dragTraceDropHandle(state.which,pt,force));
      };
      state.onMove=mv=>{
        if(mv.pointerId!==state.pointerId)return;
        mv.stopPropagation();mv.preventDefault();
        safeRun('2D endpoint drag',()=>{
          const activeCanvas=getCanvas?.();
          const cam=activeCanvas?.viewport?.camera;
          const rect=activeCanvas?.canvas?.getBoundingClientRect?.()||getOverlayEl()?.getBoundingClientRect?.();
          if(!cam?.screen_to_world||!rect)return;
          const wpt=cam.screen_to_world({x:mv.clientX-rect.left,y:mv.clientY-rect.top});
          if(!wpt||!Number.isFinite(wpt.x)||!Number.isFinite(wpt.y))return;
          state.pendingPt={x:wpt.x,y:wpt.y};
          if(!state.rafId)state.rafId=requestAnimationFrame(()=>flush(false));
        });
      };
      state.onUp=up=>{
        if(up.pointerId!==state.pointerId)return;
        up.stopPropagation();
        stop2DDropDrag(true);
      };
      active2DDropDrag=state;
      window.addEventListener('pointermove',state.onMove,true);
      window.addEventListener('pointerup',state.onUp,true);
      window.addEventListener('pointercancel',state.onUp,true);
      safeRun('2D endpoint drag draw',()=>draw());
    }
    function stop2DDropDrag(flushPending){
      const state=active2DDropDrag;
      if(!state)return;
      active2DDropDrag=null;
      if(state.rafId)cancelAnimationFrame(state.rafId);
      window.removeEventListener('pointermove',state.onMove,true);
      window.removeEventListener('pointerup',state.onUp,true);
      window.removeEventListener('pointercancel',state.onUp,true);
      document.body.style.cursor=state.prevCursor||'';
      if(flushPending&&state.pendingPt)safeRun('2D endpoint drag',()=>dragTraceDropHandle(state.which,state.pendingPt,true));
      else if(!scene)safeRun('2D endpoint drag draw',()=>draw());
    }
    function resolveTraceDropEndpoints(route){
      if(!route||route.siMode)return {startPt:null,endPt:null};
      if(route.startPoint&&route.endPoint)return {startPt:route.startPoint,endPt:route.endPoint};
      const steps=route.resistanceProfile||[];
      if(steps.length){
        const first=steps[0],last=steps[steps.length-1];
        return {
          startPt:{x:first.start[0],y:first.start[1],layer:first.layer},
          endPt:{x:last.end[0],y:last.end[1],layer:last.layer}
        };
      }
      const zps=route.zonePolygons||[];
      if(zps.length){
        const first=zps[0],last=zps[zps.length-1];
        return {
          startPt:{x:first.start[0],y:first.start[1],layer:first.layer},
          endPt:{x:last.end[0],y:last.end[1],layer:last.layer}
        };
      }
      return {startPt:null,endPt:null};
    }
    let dropDragThrottle=0;
    function dragTraceDropHandle(which,rawWorldPt,force=false){
      if(!resistanceView?.route||!traceImpedanceSource?.ast)return;
      const now=performance.now();
      if(!force&&now-dropDragThrottle<16)return;
      dropDragThrottle=now;
      const ti=root.KiCadTraceImpedance;
      if(!ti?.clampPointToNet||!ti?.routeResistanceBetween)return;
      const route=resistanceView.route;
      const {startPt,endPt}=resolveTraceDropEndpoints(route);
      if(!startPt||!endPt)return;
      const clamped=ti.clampPointToNet(traceImpedanceSource.ast,route.net,rawWorldPt);
      if(!clamped)return;
      const nextStart=which==='start'?clamped:startPt;
      const nextEnd=which==='end'?clamped:endPt;
      if(Math.hypot(nextEnd.x-nextStart.x,nextEnd.y-nextStart.y)<0.05&&nextStart.layer===nextEnd.layer)return;
      const updated=ti.routeResistanceBetween(traceImpedanceSource.ast,route.net,nextStart,nextEnd,{
        dropCurrentA:route.dropCurrentA,fieldMode:route.fieldMode,elevationPlot3D:route.elevationPlot3D
      });
      if(!updated)return;
      updated._dragged=true;
      resistanceView.route=updated;
      resistanceView.surfaces=ti.resistanceSurfaces(updated,{fastPreview:!force});
      resistanceView.groups=null;
      if(scene){
        scene.setTraceResistanceOverlay?.(resistanceView.surfaces,updated);
        sync3DTraceDropHandles(scene,updated);
      }else{
        draw();
      }
    }
    function sync3DTraceDropHandles(targetScene,route){
      if(!targetScene?.setTraceDropHandles)return;
      const {startPt,endPt}=resolveTraceDropEndpoints(route);
      if(!startPt||!endPt){targetScene.setTraceDropHandles(null,null);return;}
      const netColor=root.KiCadSheetHierarchyLinks?.netColor?.(route.net,true)||'#38bdf8';
      targetScene.setTraceDropHandles(startPt,endPt,netColor,(which,pt,force)=>dragTraceDropHandle(which,pt,force));
    }
    function traceImpedanceVisible(){
      return Boolean(traceImpedanceView&&traceImpedancePane&&!traceImpedancePane.hidden&&rightDockApi?.isOpen());
    }
    let traceProbeViewport=null,tracePickGesture=null;
    function tracePicking(){
      return traceImpedanceVisible()&&traceImpedanceSource?.path===currentFile()&&traceImpedanceView.isPicking();
    }
    function tracePickMode(active){
      if(!active){
        traceProbeViewport?.setProbeMode?.(false);
        traceProbeViewport=tracePickGesture=null;
        return true;
      }
      if(!traceImpedanceVisible()||fastPISession?.isPicking())return false;
      if(commentMode)setCommentMode(null);
      if(measureMode)$('measureButton').click();
      if(scene?.measurementState?.().mode)scene.setMeasurementMode(false);
      if(!scene)return Boolean(getCanvas()?.canvas);
      traceProbeViewport=scene.getDCViewport?.()||null;
      if(!traceProbeViewport?.setProbeMode?.(true)){
        traceProbeViewport=null;
        notice('This 3D view cannot pick pads. Choose a saved pad or switch to Layout.');
        return false;
      }
      return true;
    }
    function pickTraceLayout(canvas,event){
      if(!tracePicking()||scene)return false;
      const at=point(event);
      const hits=at?canvas.query?.(at,event.pointerType==='mouse'?2:5,
        p=>p.kind==='pad'&&!p.hole&&p.layer?.endsWith('.Cu'),{ignoreSelectionMode:true}):[];
      return traceImpedanceView.pickPad(hits||[]);
    }
    function trace3DPointer(event){
      if(!tracePicking()||!traceProbeViewport)return;
      if(event.type==='pointercancel'){tracePickGesture=null;return;}
      const targetsCanvas=event.target===traceProbeViewport.canvas||event.composedPath?.().includes(traceProbeViewport.canvas);
      if(event.type==='pointerdown'){
        if(tracePickGesture){tracePickGesture.cancelled=true;return;}
        if(event.button!==0||!targetsCanvas)return;
        tracePickGesture={id:event.pointerId,x:event.clientX,y:event.clientY,cancelled:false};
        return;
      }
      const tap=tracePickGesture;
      if(!tap||event.pointerId!==tap.id)return;
      if(Math.hypot(event.clientX-tap.x,event.clientY-tap.y)>8)tap.cancelled=true;
      if(event.type!=='pointerup')return;
      tracePickGesture=null;
      if(tap.cancelled||!targetsCanvas)return;
      const hits=traceProbeViewport.pick(event.clientX,event.clientY);
      const first=hits.find(hit=>hit.record?.type==='Pad');
      const pads=first?hits.filter(hit=>hit.layer===first.layer&&hit.record?.type==='Pad').map(hit=>hit.record):[];
      traceImpedanceView.pickPad(pads);
    }
    for(const type of ['pointerdown','pointermove','pointerup','pointercancel']){
      $('drawingHost').addEventListener(type,trace3DPointer);
      resizeCleanups.push(()=>$('drawingHost').removeEventListener(type,trace3DPointer));
    }
    function traceSelection(path, source, primitive, pickedNet){
      const netPick=selectedNet&&tracePickedCopper?.net===selectedNet?tracePickedCopper.copper:null;
      const picks=primitive?[primitive]:scene?[netPick||nativePick,...highlightObjects]:[netPick||getCanvas()?.selected,...highlightObjects,selected];
      const tracks=[];
      const seen=new Set();
      for(const item of picks){
        const uuid=item?.uuid||item?.id;
        if(!uuid||seen.has(uuid)||(item.path&&item.path!==path))continue;
        const netName=source.trackNames.get(uuid);
        if(netName){seen.add(uuid);tracks.push({uuid,netName});}
      }
      const copper=primitive||getCanvas()?.selected;
      const viewNet=scene?savedNetFor3D(netModel.nets,path,nativePick):netForPrimitive(netModel,path,copper);
      const name=pickedNet?.name||(selectedNet?.path===path?selectedNet.name:null)||tracks[0]?.netName||viewNet?.name;
      const highlighted=[...new Set([
        ...[...pinnedNets.values()].filter(net=>net.path===path).map(net=>net.name),
        ...tracks.map(track=>track.netName)
      ])];
      const routedName=name||highlighted[0]||undefined;
      return {name:routedName,tracks,highlighted,key:JSON.stringify([routedName,highlighted,...tracks.map(track=>track.uuid)])};
    }
    function syncTraceImpedanceSelection(){
      const path=currentFile();
      if(traceImpedanceSource?.path!==path){openTraceImpedance();return;}
      if(tracePicking())return;
      const {name,tracks,highlighted,key}=traceSelection(path,traceImpedanceSource);
      if(key===traceSelectionKey)return;
      traceSelectionKey=key;
      traceImpedanceView.followSelection(name,tracks,highlighted);
    }
    function openTraceImpedance(primitive=null, pickedNet=null) {
      try {
        const path=currentFile(),file=files.find(entry=>entry.path===path);
        if(!pcb||!file)throw Error('Open a PCB layout or 3D board to analyze traces.');
        const panel=root.KiCadTraceImpedancePanel;
        if(!panel)throw Error('Trace analysis is unavailable in this viewer.');
        if(traceImpedanceSource?.path!==path||traceImpedanceSource.content!==file.content){
          const ast=root.KiCadDesignDiff.parse(file.content,{compactCopper:true});
          const atom=value=>value?.quoted??value;
          const names=new Map(root.KiCadTraceImpedance.listNets(ast).map(net=>[net.id,net.name]));
          const trackNames=new Map();
          for(const node of ast){
            if(!Array.isArray(node)||(node[0]!=='segment'&&node[0]!=='arc'))continue;
            const id=atom(node.find(item=>Array.isArray(item)&&(item[0]==='uuid'||item[0]==='tstamp'))?.[1]);
            const net=atom(node.find(item=>Array.isArray(item)&&item[0]==='net')?.[1]);
            if(id&&names.has(net))trackNames.set(id,names.get(net));
          }
          const design=getCanvas()?.design;
          const routeIndex=root.KiCadTraceImpedance.createRouteIndex(ast,design?.path===path?design:undefined);
          traceImpedanceSource={path,content:file.content,ast,trackNames,routeIndex};
        }
        const {name,tracks,highlighted,key}=traceSelection(path,traceImpedanceSource,primitive,pickedNet);
        const source=traceImpedanceSource;
        let pulsingNetNames=null,pulsingNetRaf=0,pulsingNetGroup=null;
        function stop2DPulse(){
          if(pulsingNetRaf){cancelAnimationFrame(pulsingNetRaf);pulsingNetRaf=0;}
          if(pulsingNetGroup){pulsingNetGroup.remove();pulsingNetGroup=null;}
        }
        function setPulsingNet(netOrList){
          safeRun('2D net hover highlight',()=>{
            const names=Array.isArray(netOrList)?netOrList.filter(Boolean):(netOrList?[netOrList]:[]);
            pulsingNetNames=names.length?names:null;
            scene?.setPulsingNet?.(pulsingNetNames);
            stop2DPulse();
            if(!pulsingNetNames||scene)return;
            const targetOverlay=getOverlayEl();
            const canvas=getCanvas?.();
            if(!targetOverlay||!canvas)return;
            const matchingNets=(netModel?.nets||[]).filter(n=>n.path===path&&pulsingNetNames.includes(n.name));
            if(!matchingNets.length)return;
            const origin=screen({x:0,y:0}),sx=screen({x:1,y:0}),sy=screen({x:0,y:1});
            if(!origin||!sx||!sy)return;
            const tf='matrix('+[sx.x-origin.x,sx.y-origin.y,sy.x-origin.x,sy.y-origin.y,origin.x,origin.y].join(' ')+')';
            const g=svg('g',{class:'kicad-net-pulse-overlay',transform:tf,'pointer-events':'none'});
            const colorFn=root.KiCadSheetHierarchyLinks?.netColor;
            for(const net of matchingNets){
              const col=colorFn?colorFn(net.name,true):'#facc15';
              for(const p of net.primitives||[]){
                if(p.hole||p.frame)continue;
                if(p.kind==='track'&&p.points?.length>=2){
                  const d='M'+p.points.map(q=>q.x+' '+q.y).join('L');
                  g.append(svg('path',{d,fill:'none',stroke:col,'stroke-width':Math.max(0.25,(p.width||0.25)*1.5),'stroke-linecap':'round','stroke-linejoin':'round'}));
                }else if((p.kind==='pad'||p.kind==='via')&&Number.isFinite(p.x)&&Number.isFinite(p.y)){
                  g.append(svg('circle',{cx:p.x,cy:p.y,r:Math.max(0.3,(p.r||p.width/2||0.4)*1.3),fill:col}));
                }else if(p.kind==='zone'&&p.points?.length>=3){
                  const d='M'+p.points.map(q=>q.x+' '+q.y).join('L')+'Z';
                  g.append(svg('path',{d,fill:col,'fill-opacity':'0.55',stroke:col,'stroke-width':'0.18'}));
                }
              }
            }
            if(!g.childNodes.length)return;
            targetOverlay.append(g);
            pulsingNetGroup=g;
            const tick=now=>{
              if(!pulsingNetGroup||!pulsingNetNames){stop2DPulse();return;}
              const pulse=0.18+0.68*(0.5+0.5*Math.sin(now*0.005));
              pulsingNetGroup.setAttribute('opacity',pulse.toFixed(3));
              pulsingNetRaf=requestAnimationFrame(tick);
            };
            pulsingNetRaf=requestAnimationFrame(tick);
          });
        }
        // Dispose previous Trace Impedance panel BEFORE opening the next one so the old
        // panel's clearResistanceProfile() never wipes out the newly rendered results overlay.
        const prevImpedanceView=traceImpedanceView;
        traceImpedanceView=null;
        prevImpedanceView?.dispose?.();
        let panelRef=null;
        const next=panel.open(document,{
          onResistanceProfile:route=>{if(panelRef&&traceImpedanceView&&traceImpedanceView!==panelRef)return;setTraceResistance(route,path);},
          onHoverNet:setPulsingNet,
          onFastPI:async payload=>{
            if(!fastPISession?.runTrace||path!==currentFile())throw Error('Open the source board to run Fast DC drop.');
            setTraceResistance(null,path);
            if(rightDockApi)rightDockApi.activate('power');
            else openFastPI();
            return fastPISession.runTrace({...payload,file:path,fileContent:source.content});
          },
          onFastSI:(netName,mate,protocol)=>{
            setTraceResistance(null,path);
            if(rightDockApi)rightDockApi.activate('si');
            else openFastSI();
            if(netName)fastSIView?.checkInterference?.(netName,mate,protocol);
          },
          ast:traceImpedanceSource.ast,routeIndex:traceImpedanceSource.routeIndex,file:path,netName:name,tracks,highlighted,
          host:rightDockApi?traceImpedancePane:null,onPickMode:rightDockApi?tracePickMode:undefined,
          findPartner:name=>pairForNet(netModel.nets.find(net=>net.kind==='pcb'&&net.path===path&&net.name===name))?.name,
          tuningProfile:name=>root.KiCadProjectSearch?.netTuningProfile?.(name,classConfig||savedTuningConfig)
        });
        panelRef=next;
        traceImpedanceView=next;
        traceSelectionKey=key;
        if(rightDockApi)rightDockApi.activate('impedance');
        loadSavedTuningProfiles();
      } catch(error){notice(error.message);}
    }
    function commentMarkerNumbers(){return commentMarkersVisible?new Map(drawingNotes().map((note,index)=>[note.id,index+1])):new Map();}
    function drawingNotes(){
      const file=currentFile()||rootFile,view=scene?'3d':pcb?'layout':'schematic';
      return visibleNotes().filter(note=>note.anchor.file===file&&(!note.anchor.view||note.anchor.view===view))
        .slice(0,KiCadReviewComments.commentsPerView);
    }
    function closeLocatedComment({keepFilter=false}={}){
      if(!locatedComment)return;
      locatedComment=null;
      commentFocus?.hide();
      if(!keepFilter&&commentMarkerFilter){commentMarkerFilter=null;renderThread();}
    }
    function linkedCommentThread(note){
      return note?.github
        ?{kind:note.github.source.startsWith('discussion')?'discussion':'issue',number:note.github.number,url:note.github.url}
        :note?.remoteRefs?.at(-1);
    }
    function showLocatedComment(location,label,note){
      if(!commentFocus||!commentMarkersVisible){
        inspector('comments','view');
        return;
      }
      locatedComment=location;
      commentMarkerFilter={anchor:note?.anchor||location,anchorNoteId:note?.id};
      commentFocus.show(location,label);
      const linked=linkedCommentThread(note);
      const matchesThread=loadedThread&&(!note||linked?.kind===loadedThread.kind&&linked.number===loadedThread.number);
      const wrapFocusContent=(node)=>{
        if(!note||!canDeleteCommentNote(note))return node;
        const container=make('div');
        container.className='comment-focus-wrapper';
        const bar=make('div');
        bar.className='comment-focus-toolbar';
        bar.style && (bar.style.display='flex',bar.style.justifyContent='flex-end',bar.style.marginBottom='6px');
        const del=button(note.anchor?.area?'Delete area & comment':'Delete marker & comment',async()=>{
          try{await deleteCommentNote(note);}catch(error){commentStatus(error.message,true);}
        });
        del.className='note-action-destructive';
        bar.append(del);
        container.append(bar,node);
        return container;
      };
      if(matchesThread&&!((loadedThread.warnings||[]).some(warning=>/truncat|pagination|incomplete|omitted|missing|not included/i.test(warning))&&linked&&remoteAvailable)){
        renderThread();
        commentFocus.setContent(wrapFocusContent(threadMessages),true);
      }else if(linked&&remoteAvailable){
        const status=make('p','Loading conversation…');
        status.className='comment-focus-status';status.setAttribute('role','status');
        commentFocus.setContent(wrapFocusContent(status));
        void readThread(linked.kind,linked.number,{atMarker:true}).then(thread=>{
          if(locatedComment!==location)return;
          if(!thread){status.textContent=threadStatus.textContent||'Conversation unavailable.';return;}
          commentFocus.setContent(wrapFocusContent(threadMessages),true);
          if(linked.url)chatPanel?.focusMessage?.(linked.url);
        });
      }else if(note){
        const card=make('article');card.className='comment-focus-note';
        const related=drawingNotes().filter(item=>item===note||item.id===note.id||KiCadReviewComments.anchorsRelated(note.anchor,item.anchor));
        for(const item of [note,...related.filter(item=>item.id!==note.id)]){
          const entry=make('section');
          entry.append(make('small',KiCadReviewComments.severityInfo(item.severity).label),make('p',item.text));
          const rowActions=make('div');
          rowActions.style && (rowActions.style.display='flex',rowActions.style.gap='6px',rowActions.style.marginTop='4px');
          if(!item.github)rowActions.append(button('Edit comment',()=>editComment(item)));
          if(canDeleteCommentNote(item)){
            const delBtn=button(item.anchor?.area?'Delete area':'Delete marker',async()=>{
              try{await deleteCommentNote(item);}catch(error){commentStatus(error.message,true);}
            });
            delBtn.className='note-action-destructive';
            rowActions.append(delBtn);
          }
          if(rowActions.children.length)entry.append(rowActions);
          card.append(entry);
        }
        commentFocus.setContent(card);
      }else{
        commentFocus.setContent(make('p',label));
      }
      draw();
    }
    function openDrawingComment(note){
      selectedCommentId=note.id;
      const anchor=note.anchor,position=root.KiCadCommentFocus.anchorPosition(anchor);
      if(!position&&(!scene||!anchor.uuid&&!anchor.reference)){
        inspector('comments','view');draw();
        const card=renderedNoteCards.find(entry=>entry.card.getAttribute('data-note-id')===note.id)?.card;
        card?.scrollIntoView?.({block:'nearest'});
        const linked=linkedCommentThread(note);
        if(remoteAvailable&&linked){commentMarkerFilter={anchor,anchorNoteId:note.id};void readThread(linked.kind,linked.number,{atMarker:true});}
        return;
      }
      showLocatedComment({...anchor,position,noteId:note.id},note.text.split(/\r?\n/)[0],note);
    }
    function commentProject(position,side){if(!scene)return screen(position);const pixel=scene.projectAnchor?.({position,side,clip:false});return pixel?hostPoint(pixel):null;}
    function drawCommentArea(area,color,project,noteId,{force=false}={}){if(!commentMarkersVisible&&!force)return;const points=root.KiCadCommentFocus.projectArea(area,project);if(points)$('reviewOverlay').append(svg('polygon',{points:points.map(p=>`${p.x},${p.y}`).join(' '),fill:color+'18',stroke:color,'stroke-width':noteId===selectedCommentId?3:1.5,'stroke-dasharray':noteId===selectedCommentId?'':'6 3','pointer-events':'none',...(noteId?{'data-note-id':noteId,'class':'comment-area'+(noteId===selectedCommentId?' selected':'')}:{})}));}
    function selectCommentArea(event){
      if(tracePicking()||!commentMarkersVisible||!(event.ctrlKey||event.metaKey)||event.altKey||event.shiftKey||event.button>0||commentMode||measureMode)return;
      for(let node=event.target;node&&node!==$('drawingHost');node=node.parentElement)if(['BUTTON','INPUT','SELECT','TEXTAREA','A'].includes(node.tagName))return;
      const rect=$('drawingHost').getBoundingClientRect(),pixel={x:event.clientX-rect.left,y:event.clientY-rect.top};
      const matches=drawingNotes().filter(note=>note.anchor.area&&root.KiCadCommentFocus.hitArea(note.anchor.area,p=>commentProject(p,note.anchor.side),pixel)).sort((a,b)=>a.anchor.area.width*a.anchor.area.height-b.anchor.area.width*b.anchor.area.height);
      if(!matches.length)return;event.preventDefault();event.stopImmediatePropagation();openDrawingComment(matches[0]);
    }
    $('drawingHost').addEventListener('click',selectCommentArea,true);resizeCleanups.push(()=>$('drawingHost').removeEventListener('click',selectCommentArea,true));
    const markerButtons=new Map();
    function drawCommentPins(project,notes){
      if(!commentMarkersVisible){
        for(const entry of markerButtons.values())entry.button.remove();
        markerButtons.clear();
        closeLocatedComment();commentFocus?.setVisibility(false,false);return;
      }
      const pins=$('commentPins');
      let drawingCount=0,hasSavedMarker=false;
      const placed=new Set();
      pins.setAttribute('aria-label','Comment anchors');
      notes.forEach((note,index)=>{
        const anchor=note.anchor, position=root.KiCadCommentFocus.anchorPosition(anchor);
        let p=project(note);
        const wholeDrawing=!p&&anchor.kind==='drawing'&&!position&&!anchor.uuid&&!anchor.reference;
        if(wholeDrawing)p={x:20,y:24+28*drawingCount++};
        if(!p)return;
        const at=locatedComment?.position;
        const focused=!!locatedComment&&(locatedComment.noteId
          ?note.id===locatedComment.noteId
          :position&&at&&position.x===at.x&&position.y===at.y&&(!anchor.side||anchor.side===locatedComment.side));
        hasSavedMarker ||= focused;
        let entry=markerButtons.get(note.id);
        if(!entry){
          const pin=button(String(index+1),()=>openDrawingComment(entry.note));
          entry={button:pin,note,index};markerButtons.set(note.id,entry);
          pin.addEventListener('pointerdown',event=>event.stopPropagation());
          pin.addEventListener('click',event=>event.stopPropagation());
          pins.append(pin);
        }else if(entry.index!==index){entry.button.textContent=String(index+1);entry.index=index;}
        placed.add(note.id);
        entry.note=note;
        const pin=entry.button;
        pin.className='pin'+(wholeDrawing?' drawing-comment-pin':'')+(focused||note.id===selectedCommentId?' selected':'')
          +(root.KiCadAndroidRuntime?' android-comment-pin '+(KiCadReviewComments.commentType(note)==='discussion'?'discussion':'issue'):'');
        pin.setAttribute('data-note-id',note.id);
        const severity=note.severity||'info';
        pin.setAttribute('data-severity',severity);
        pin.title=severity+' · '+(wholeDrawing?'Whole drawing · ':'')+note.text.split(/\r\n|\r|\n/)[0];
        pin.style.setProperty?.('--comment-marker-ink',severityColors[severity]);
        pin.setAttribute('aria-label',`${wholeDrawing?'Drawing comment':'Comment'} ${index+1}: ${note.text.slice(0,60)}`);
        pin.style.left=p.x+'px';pin.style.top=p.y+'px';
      });
      for(const [id,entry] of markerButtons)if(!placed.has(id)){entry.button.remove();markerButtons.delete(id);}
      commentFocus?.setVisibility(true,hasSavedMarker);
    }
    let schematicBadgeCache=null;
    function drawSchematicNetBadges(overlay,path,canvas){
      if(!canvas?.viewport?.camera)return;
      const host=$('drawingHost'),width=host.clientWidth,height=host.clientHeight;
      if(!width||!height)return;
      const config=classConfig||savedTuningConfig;
      if(schematicBadgeCache?.model!==netModel||schematicBadgeCache.path!==path||
         schematicBadgeCache.report!==simulationReport||schematicBadgeCache.objects!==objects||schematicBadgeCache.config!==config){
        schematicBadgeCache={model:netModel,path,report:simulationReport,objects,config,
          entries:schematicNetBadges(netModel.nets,path,simulationReport,objects,config),icons:new WeakMap(),callouts:new WeakMap(),
          layer:svg('g',{class:'schematic-signal-badges'})};
      }
      const {entries,layer,icons,callouts}=schematicBadgeCache;
      if(!entries.length)return;
      const camera=canvas.viewport.camera,rect=canvas.canvas.getBoundingClientRect(),hostRect=host.getBoundingClientRect();
      if(!rect.width||!rect.height||!hostRect.width||!hostRect.height)return;
      const project=at=>{
        const p=camera.world_to_screen(at);
        return {x:(p.x*rect.width/(camera.width||rect.width)+rect.left-hostRect.left)*width/hostRect.width,
          y:(p.y*rect.height/(camera.height||rect.height)+rect.top-hostRect.top)*height/hostRect.height};
      };
      const occupied=new Set(),visible=[],bucketStride=Math.ceil(width/8);
      function reserve(x,y,w,h){
        if(!Number.isFinite(x)||!Number.isFinite(y)||x<3||y<3||x+w>width-3||y+h>height-3)return false;
        const cells=[];
        for(let row=Math.floor(y/8);row<=Math.floor((y+h+1)/8);row++){
          for(let col=Math.floor(x/8);col<=Math.floor((x+w+1)/8);col++){
            const cell=row*bucketStride+col;
            if(occupied.has(cell))return false;
            cells.push(cell);
          }
        }
        for(const cell of cells)occupied.add(cell);
        return true;
      }
      function placeIcons(entry,key,x,y){
        const w=entry.simulation&&entry.partner?44:20;
        if(!reserve(x,y,w,17))return false;
        let group=icons.get(key);
        if(!group){
          group=svg('g',{'data-schematic-net':entry.net.name});
          const add=(kind,d,label)=>{
            const marker=svg('g',{class:'schematic-signal-badge '+kind,transform:'translate('+(group.children.length*24)+' 0)',role:'img','aria-label':label});
            const title=svg('title',{});title.textContent=label;
            marker.append(title,svg('rect',{x:.5,y:.5,width:19,height:16,rx:5}),svg('path',{d}));
            group.append(marker);
          };
          if(entry.simulation)add('waveform','M4 8.5h1 C7 8.5 6.5 4.5 9 4.5 S11 12.5 13 12.5 S14.5 8.5 16 8.5','Saved simulation waveform · '+entry.net.name);
          if(entry.partner)add('differential','M4 6h4l4 5h4 M4 11h4l4-5h4','Differential pair · '+entry.net.name+' / '+entry.partner.name);
          icons.set(key,group);
        }
        group.setAttribute('transform','translate('+Math.round(x)+' '+Math.round(y)+')');
        visible.push(group);
        return true;
      }
      function placeImpedance(entry,key,at,vertical){
        if(at.x<3||at.x>width-3||at.y<3||at.y>height-3)return false;
        const text=impedanceText(entry.profile),w=Math.ceil(12+text.length*6.4),h=18,gap=7;
        const positions=vertical?[[at.x+gap,at.y-h/2],[at.x-w-gap,at.y-h/2]]:
          [[at.x-w/2,at.y-h-gap],[at.x-w/2,at.y+gap]];
        const position=positions.find(([x,y])=>reserve(x,y,w,h));
        if(!position)return false;
        const [x,y]=position;
        let node=callouts.get(key);
        if(!node){
          const hint=entry.net.name+' · Saved tuning target · '+entry.profile.name+' · '+text;
          const group=svg('g',{class:'schematic-signal-badge impedance','data-schematic-net':entry.net.name,role:'img','aria-label':hint});
          const title=svg('title',{}),label=svg('text',{x:w/2,y:h/2,'text-anchor':'middle','dominant-baseline':'central'}),
            leader=svg('line',{'aria-hidden':'true'});
          title.textContent=hint;label.textContent=text;
          group.append(title,leader,svg('rect',{x:.5,y:.5,width:w-1,height:h-1,rx:4}),label);
          node={group,leader};callouts.set(key,node);
        }
        const px=at.x-x,py=at.y-y;
        node.group.setAttribute('transform','translate('+x+' '+y+')');
        for(const [name,value]of Object.entries({x1:px,y1:py,x2:Math.max(0,Math.min(w,px)),y2:Math.max(0,Math.min(h,py))}))node.leader.setAttribute(name,value);
        visible.push(node.group);
        return true;
      }
      for(const entry of entries){
        if(entry.simulation||entry.partner){
          let placed=false;
          for(const label of entry.labels){
            const at=project(label);
            if(at.x< -80||at.x>width+80||at.y< -80||at.y>height+80)continue;
            const box=canvas.textBounds?.(label);
            const a=box?project(box):at,b=box?project({x:box.x+box.w,y:box.y+box.h}):at;
            if(placeIcons(entry,label,Math.max(3,Math.min(a.x,b.x)),Math.min(a.y,b.y)-21))placed=true;
          }
          if(!placed)for(const wire of entry.wires){
            const at=project(wire);
            if(placeIcons(entry,wire,at.x-10,at.y-21))break;
          }
        }
        if(entry.profile&&!entry.wires.some(wire=>placeImpedance(entry,wire,project(wire),wire.vertical))){
          entry.labels.some(label=>placeImpedance(entry,label,project(label),false));
        }
      }
      if(visible.length!==layer.children.length||visible.some((node,index)=>node!==layer.children[index]))layer.replaceChildren(...visible);
      if(visible.length)overlay.append(layer);
    }
    function draw() {
      netQuickView?.refreshLinks?.();
      fastPISession?.draw();
      if(traceProbeViewport){
        if(tracePicking())traceProbeViewport.setProbeMode(true);
        else traceImpedanceView?.cancelPick();
      }
      if(locatedComment?.file!==currentFile())closeLocatedComment();
      const overlay=$("reviewOverlay"),pins=$("commentPins");
      overlay.replaceChildren();
      for(const marker of [...pins.children])if(!marker.getAttribute('data-note-id'))marker.remove();
      const activeDrawingNotes=commentMarkersVisible?drawingNotes():[];
      const active = currentFile() || rootFile, records=populationOverlays(objects,model,variant,active);
      if(pcb)drawTraceResistance(overlay,getCanvas());
      annotateOverlay?.render?.();
      if(scene&&(comparisonObjects.length||comparisonModifiedObjects.length))drawComparisonDiffOverlay(overlay,active,null);
      if(scene){const rect=$('drawingHost').getBoundingClientRect?.();if(rect){const project=(position,side,clip=true)=>{const p=scene.projectAnchor?.({position,side,clip});return p?hostPoint(p):null;};if(commentMarkersVisible)for(const note of activeDrawingNotes)if(note.anchor.area)drawCommentArea(note.anchor.area,severityColors[note.severity||'info'],p=>project(p,note.anchor.side,false),note.id);if(commentDelta?.isActive?.())commentDelta.renderOverlay(at=>project(at,undefined,false));drawVariantPreview(overlay,records,(at,part)=>project(at,String(part.layer||part.properties.Layer||'').startsWith('B.')?'back':'front'));drawCommentPins(note=>{const anchor=note.anchor,position=root.KiCadCommentFocus.anchorPosition(anchor);if(position)return project(position,anchor.side);const p=scene.projectAnchor?.(anchor.uuid?{uuid:anchor.uuid}:anchor.reference?{reference:anchor.reference}:{});return p?hostPoint(p):null;},activeDrawingNotes);}return;}
      if(!pcb)sheetVisits.visit(active);refreshNets();applyNetColors();
      const variableContext=JSON.stringify([active,options.getSheetInstance?.(active)]);
      if(variableContext!==lastVariableContext){lastVariableContext=variableContext;variableResolvers.clear();properties();if(!pcb)updateSheetNavigation();if(variableDialog?.open)variableDialog.close();}
      if(showRatsnest&&pcb&&root.KiCadRatsnest){for(const line of savedRouting(active).lines){if(selectedNet&&line.netId!==selectedNet.id)continue;const a=screen(line.a),b=screen(line.b);if(a&&b)overlay.append(svg('line',{x1:a.x,y1:a.y,x2:b.x,y2:b.y,stroke:'#53a9d1','stroke-width':1,'stroke-dasharray':'5 4',opacity:.8}));}}
      if (active !== lastFile) {
        const fixedThread=singleReviewIssue&&loadedThread?.kind==='issue'&&loadedThread.number===singleReviewIssue?loadedThread:null;
        lastFile = active;hoveredExclusion=null;commentMarkerFilter=null;threadTicket++;conversationTicket++;loadedThread=fixedThread;if(chatPanel)renderThread();else threadMessages.replaceChildren();browseConversations.disabled=moreConversations.disabled=false;threadStatus.textContent='';threadLoad.disabled=false;pointerWorld=null;measurePoints=[];measurePreview=rulerSnap=boardMeasure=null;refreshNets(); $("selectionStatus").textContent="Select a part or net to inspect"; remoteLoad++; remoteNotes=[]; $("refreshGitHub").disabled=false; $("activeSheet").textContent = active; $("activeSheet").title = active;
        $("sheetSelect").value = active;renderSheets();
        if (selected?.path !== active) {selected = null;nativePick = null;properties();}
        renderObjects(); renderBom(); refreshComments();
        if(fixedThread&&repository!=='local/workspace'){
          const target=scope();
          remoteNotes=KiCadReviewComments.threadAnnotations(fixedThread,target,{repository:options.pullRepository||repository});
          renderComments();
        }
        if(singleReviewIssue)annotationSync?.visibilityChanged();
      }
      let marks = 0;
      const canvas=getCanvas(),markerInk=canvas?.dark?'#ff3b5c':'#d1183b',markerHalo=canvas?.dark?'#0d131a':'#ffffff';
      const variantFields=syncVariantFields(canvas,active,records);
      drawVariantPreview(overlay,records,screen,variantFields,canvas);
      if(!pcb){drawExclusionOutlines(overlay,records,canvas);drawHoveredExclusion(overlay,records,canvas);}
      for (const record of records) {
        if(record.item.populated)continue;
        if(++marks>1000)break;
        const {item}=record,p=screen(item.position);
        if(!p)continue;
        if(!item.populated){
          const geometry=populationMark(record,canvas,p);
          if(geometry||dnpHighlight){
            const mark=svg('g',{'data-population-id':item.id,'aria-label':`${item.reference||item.label}: ${item.populationReason||'DNP'}`});
            const {p:center,arm}=geometry||{p,arm:0};
            const minArm=dnpHighlight?8:5.5;
            const rx=geometry?(item.kind==='sheet'?Math.max(minArm,arm,geometry.halfWidth-2):Math.max(minArm,arm)):minArm;
            const ry=geometry?(item.kind==='sheet'?Math.max(minArm,arm,geometry.halfHeight-2):Math.max(minArm,arm)):minArm;
            const {x,y}=center;
            const strokeW=Math.max(dnpHighlight?3.2:2.6,Math.min(5,Math.min(rx,ry)*.28));
            mark.append(svg('path',{class:'dnp-cross',d:`M ${x-rx} ${y-ry} L ${x+rx} ${y+ry} M ${x-rx} ${y+ry} L ${x+rx} ${y-ry}`,
              fill:'none',stroke:markerInk,'stroke-width':strokeW,'stroke-linecap':'round',
              style:`filter:drop-shadow(0 0 2px ${markerHalo}) drop-shadow(0 0 1px ${markerHalo})`}));
            mark.append(svg('rect',{class:'dnp-frame',x:x-rx-2,y:y-ry-2,width:(rx+2)*2,height:(ry+2)*2,rx:3,
              fill:markerInk,'fill-opacity':dnpHighlight?.22:.14,stroke:markerInk,'stroke-opacity':dnpHighlight?.9:.65,'stroke-width':dnpHighlight?1.8:1.3}));
            if(dnpHighlight){
              const label=svg('text',{x:center.x+Math.max(10,rx)+6,y:center.y-Math.max(6,ry),fill:markerInk,'font-size':12,'font-weight':700,
                'paint-order':'stroke',stroke:markerHalo,'stroke-width':3.5});
              label.textContent=`${item.reference||item.label} · ${item.populationReason||'DNP'}`;
              mark.append(label);
            }
            overlay.append(mark);
          }
        }
      }
      if(pcb&&!scene&&root.KiCadTraceImpedance?.detectTerminations&&root.KiCadDesignDiff?.parse){
        const activeNets=highlightedNets().filter(n=>n.path===currentFile());
        if(activeNets.length){
          const fileEntry=files.find(f=>f.path===currentFile());
          if(fileEntry?.content){
            let termAst=fileEntry._termAst;
            if(!termAst){try{termAst=fileEntry._termAst=root.KiCadDesignDiff.parse(fileEntry.content);}catch{termAst=null;}}
            if(termAst){
              const guessProto=name=>{
                if(root.KiCadTraceImpedancePanel?.guessProtocol)return root.KiCadTraceImpedancePanel.guessProtocol(name);
                const s=String(name||'').toUpperCase();
                if(/(?:^|[^A-Z0-9])(?:USB[ _-]?3[0-9]*[_ -](?:SS)?(?:TX|RX)|SSUSB|SSTX|SSRX)/.test(s))return 'usb3';
                if(/(?:^|[^A-Z0-9])PCIE[0-9]*[_ -](?:TX|RX|CLK|REFCLK)/.test(s))return 'pcie';
                if(/(?:^|[^A-Z0-9])(?:HDMI[0-9]*[_ -](?:TMDS|D[0-2]|CLK)|TMDS)/.test(s))return 'hdmi';
                if(/(?:^|[^A-Z0-9])(?:DP[0-9]*[_ -](?:LANE|TX|AUX|ML)|DISPLAYPORT)/.test(s))return 'dp';
                if(/(?:^|[^A-Z0-9])SATA[0-9]*[_ -](?:TX|RX)/.test(s))return 'sata';
                if(/(?:^|[^A-Z0-9])(?:MIPI[_ -])?(?:CSI|DSI)[0-9]*[_ -](?:DATA|CLK|D[0-9]|C[PN])/.test(s))return 'csi';
                if(/(?:^|[^A-Z0-9])(?:SGMII|QSGMII|MDI[0-3]?|ETH[0-9]*[_ -](?:TX|RX|MDI|TD|RD))/.test(s))return 'eth';
                if(/(?:^|[^A-Z0-9])(?:RGMII|RMII|GMII|MII)[0-9]*[_ -]/.test(s))return 'rgmii';
                if(/(?:^|[^A-Z0-9])(?:LVDS|SERDES|CML)[0-9]*[_ -]?/.test(s))return 'lvds';
                if(/(?:^|[^A-Z0-9])(?:LP)?DDR[0-9]*[_ -]/.test(s))return 'ddr';
                if(/(?:^|[^A-Z0-9])CAN[0-9]*(?:FD)?[_ -]?(?:H|L|P|N)(?:$|[^A-Z0-9])/.test(s))return 'can';
                if(/(?:^|[^A-Z0-9])RS[_-]?(?:485|422)[0-9]*[_ -]?/.test(s))return 'rs485';
                if(/(?:^|[^A-Z0-9])(?:I2C|I3C|SMB|TWI)[0-9]*[_ -]?(?:SDA|SCL|DAT|CLK)|(?:^|[^A-Z0-9])(?:SDA|SCL)[0-9]*(?:$|[^A-Z0-9])/.test(s))return 'i2c';
                if(/(?:^|[^A-Z0-9])(?:SDIO|SDMMC|EMMC)[0-9]*[_ -]?(?:CLK|CMD|D[0-7]|DAT[0-7])/.test(s))return 'sdio';
                if(/(?:^|[^A-Z0-9])(?:RF[_ -]?|ANT(?:ENNA)?[_ -]?|LNA[_ -]?|PA[_ -]?OUT)/.test(s))return 'rf';
                if(/(?:^|[^A-Z0-9])(?:SYS|REF|EXT|M|B|P)?CLK(?:OUT|IN|_?[PN])?(?:$|[^A-Z0-9])/.test(s))return 'clk';
                return '';
              };
              const cache=fileEntry._termStatusCache||(fileEntry._termStatusCache=new Map());
              let badges=0;
              for(const net of activeNets){
                if(badges>=12)break;
                const proto=guessProto(net.name);
                if(!proto)continue;
                const partner=pairForNet(net)?.name||null;
                const key=net.name+'|'+(partner||'')+'|'+proto;
                let term=cache.get(key);
                if(!term){term=root.KiCadTraceImpedance.detectTerminations(termAst,net.name,partner,proto);cache.set(key,term);}
                if(term.status!=='unterminated'&&term.status!=='missing-pull-up')continue;
                let bestSeg=null,bestLen=0;
                for(const prim of net.primitives||[]){
                  if(prim.type==='line'&&Number.isFinite(prim.x1)&&Number.isFinite(prim.x2)){
                    const l=Math.hypot(prim.x2-prim.x1,prim.y2-prim.y1);
                    if(l>bestLen){bestLen=l;bestSeg=prim;}
                  }
                }
                if(!bestSeg)continue;
                const mid=screen({x:(bestSeg.x1+bestSeg.x2)/2,y:(bestSeg.y1+bestSeg.y2)/2});
                if(!mid)continue;
                const shortText=term.status==='missing-pull-up'?'No PU':'Unterm';
                const w=shortText.length*5.8+12,h=15;
                const g=svg('g',{class:'unterminated-trace-badge','data-net':net.name,'aria-label':`${net.name}: ${term.label}`});
                const tip=svg('title',{});tip.textContent=`${net.name}: ${term.label}`;g.append(tip);
                g.append(svg('rect',{x:mid.x-w/2,y:mid.y-h/2,width:w,height:h,rx:7.5,fill:canvas?.dark?'rgba(28,22,8,0.88)':'rgba(255,251,235,0.94)',stroke:'#f59e0b','stroke-width':1}));
                const txt=svg('text',{x:mid.x,y:mid.y+3.2,'text-anchor':'middle',fill:canvas?.dark?'#fbbf24':'#b45309','font-size':9,'font-weight':700,'font-family':'system-ui, sans-serif'});
                txt.textContent=shortText;g.append(txt);overlay.append(g);badges++;
              }
            }
          }
        }
      }
      const angleMode=$('rulerKind').value==='angle',required=angleMode?3:2;
      const rulerPoints=measurePreview&&measurePoints.length&&measurePoints.length<required?[...measurePoints,measurePreview]:measurePoints;
      const labelBoxes=[];
      const label=(x,y,value)=>{const box=$('drawingHost').getBoundingClientRect(),width=value.length*7+12,height=24;
        x=Math.max(7,Math.min(x,box.width-width-1));y=Math.max(18,Math.min(y,box.height-9));
        for(let i=0;i<6&&labelBoxes.some(b=>x-6<b.x+b.width&&x+width-6>b.x&&y-16<b.y+height&&y+8>b.y);i++)y=Math.max(18,Math.min(y+(i<3?26:-52),box.height-9));
        labelBoxes.push({x:x-6,y:y-16,width});overlay.append(svg('rect',{x:x-6,y:y-16,width,height,rx:4,class:'ruler-label-background'}));
        const text=svg('text',{x,y,'font-size':12,'font-family':'system-ui, sans-serif',class:'ruler-label-text'});text.textContent=value;overlay.append(text);
      };
      if(angleMode&&rulerPoints.length>=2){const projected=rulerPoints.map(screen);if(projected.every(Boolean)){
        const [a,v,b]=projected;
        overlay.append(svg('path',{d:`M ${a.x} ${a.y} L ${v.x} ${v.y}`+(b?` L ${b.x} ${b.y}`:''),fill:'none',stroke:'#28a3cf','stroke-width':2,'stroke-dasharray':measurePoints.length<3?'5 3':'none'}));
        for(const p of projected)overlay.append(svg('circle',{cx:p.x,cy:p.y,r:4,fill:'none',stroke:'#28a3cf','stroke-width':2}));
        if(b){const result=KiCadReviewTools.angle(...rulerPoints);if(result){
          const start=Math.atan2(a.y-v.y,a.x-v.x),end=Math.atan2(b.y-v.y,b.x-v.x),delta=Math.atan2(Math.sin(end-start),Math.cos(end-start)),radius=Math.min(36,Math.hypot(a.x-v.x,a.y-v.y)*.35,Math.hypot(b.x-v.x,b.y-v.y)*.35);
          const at=t=>({x:v.x+radius*Math.cos(t),y:v.y+radius*Math.sin(t)}),from=at(start),to=at(start+delta);
          overlay.append(svg('path',{d:`M ${from.x} ${from.y} A ${radius} ${radius} 0 0 ${delta>=0?1:0} ${to.x} ${to.y}`,fill:'none',stroke:'#28a3cf','stroke-width':2}));
          const mid=start+delta/2;label(v.x+(radius+14)*Math.cos(mid),v.y+(radius+14)*Math.sin(mid),result.text);
          $('measurementStatus').textContent=(measurePoints.length<3?'Live angle - ':'Pinned angle - ')+result.text;
        }else $('measurementStatus').textContent='Angle needs two non-zero arms. Choose distinct points.';}
      }}
      if(!angleMode&&rulerPoints.length===2){const a=screen(rulerPoints[0]),b=screen(rulerPoints[1]);if(a&&b){
        if(boardMeasure)overlay.append(svg('rect',{x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(b.x-a.x),height:Math.abs(b.y-a.y),fill:'none',stroke:'#28a3cf','stroke-width':1,'stroke-dasharray':'4 4'}));
        overlay.append(svg('path',{d:`M ${a.x} ${a.y} L ${b.x} ${a.y} L ${b.x} ${b.y}`,fill:'none',stroke:'#28a3cf','stroke-width':1,'stroke-dasharray':'3 4'}));
        overlay.append(svg('line',{x1:a.x,y1:a.y,x2:b.x,y2:b.y,stroke:'#28a3cf','stroke-width':2,'stroke-dasharray':measurePoints.length===1?'5 3':'none'}));
        for(const p of [a,b])overlay.append(svg('path',{d:`M ${p.x-5} ${p.y} h 10 M ${p.x} ${p.y-5} v 10`,stroke:'#28a3cf','stroke-width':2}));

        const units=options.getRulerUnits?.()||'mm',result=KiCadReviewTools.ruler(...rulerPoints,units),factor=units==='mil'?1000/25.4:1;
        label((a.x+b.x)/2+8,(a.y+b.y)/2-8,boardMeasure?`${(boardMeasure.width*factor).toFixed(3)} x ${(boardMeasure.height*factor).toFixed(3)} ${units}`:`${(result.distance*factor).toFixed(3)} ${units} / ${result.angle.toFixed(1)} deg`);label((a.x+b.x)/2,a.y-12,`X: ${(Math.abs(result.dx)*factor).toFixed(3)} ${units}`);label(b.x+12,(a.y+b.y)/2,`Y: ${(Math.abs(result.dy)*factor).toFixed(3)} ${units}`);
        $('measurementStatus').textContent=(boardMeasure?'Board extents - ':measurePoints.length===1?'Live - ':'Pinned - ')+result.text;
      }}
      if(measureMode&&rulerSnap&&measurePoints.length<required){const p=screen(rulerSnap.point);if(p){overlay.append(svg('circle',{cx:p.x,cy:p.y,r:6,fill:'none',stroke:rulerSnap.kind==='free'?'#28a3cf':'#d48100','stroke-width':2}));}}
      function areaRect(value,color,noteId,opts){drawCommentArea(value,color,screen,noteId,opts);}
      if(commentMarkersVisible)for(const note of activeDrawingNotes)if(note.anchor.area)areaRect(note.anchor.area,severityColors[note.severity||'info'],note.id);
      if(commentMarkersVisible&&editor?.anchor.area&&editor.anchor.file===active&&!$('commentEditor').hidden)areaRect(editor.anchor.area,'#218bd0');
      if(areaStart&&areaEnd){try{areaRect(KiCadReviewTools.area(areaStart,areaEnd),'#218bd0',undefined,{force:true});}catch{}}
      if(boxSelectStart&&boxSelectEnd){const a=screen(boxSelectStart),b=screen(boxSelectEnd);if(a&&b)overlay.append(svg('rect',{x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),width:Math.abs(b.x-a.x),height:Math.abs(b.y-a.y),fill:'rgba(121,215,192,0.14)',stroke:'#79d7c0','stroke-width':1.5,'stroke-dasharray':'5 3'}));}

      if(activeConnection?.position){const p=screen(activeConnection.position);if(p)overlay.append(svg('circle',{cx:p.x,cy:p.y,r:12,fill:'none',stroke:'#39bce5','stroke-width':3}),svg('path',{d:`M ${p.x-18} ${p.y} h 36 M ${p.x} ${p.y-18} v 36`,stroke:'#39bce5','stroke-width':1}));}
      if(commentDelta?.isActive?.())commentDelta.renderOverlay(screen);
      if(!pcb)drawSchematicNetBadges(overlay,active,canvas);
      if(!pcb&&showBoardSides)drawSchematicBoardSideBadges(overlay,active,canvas);
      if(comparisonObjects.length||comparisonModifiedObjects.length)drawComparisonDiffOverlay(overlay,active,canvas);
      navigation?.draw(overlay,pins,screen,svg);
      drawCommentPins(note=>{const position=root.KiCadCommentFocus.anchorPosition(note.anchor);return position?screen(position):null;},activeDrawingNotes);
    }
    function drawingLinks(event){
      const canvas=getCanvas(),at=point(event);if(!at||pcb||scene)return [];
      const hits=typeof canvas.query==='function'?canvas.query(at,5,primitive=>primitive.links?.length):(canvas.layers?.query_point(at)||[]).map(hit=>hit.bbox?.primitive).filter(Boolean);
      for(const primitive of hits){const links=(primitive.links||[]).flatMap(link=>root.KiCadFileCompatibility?.textLinks?.('',link.target)||[]);if(links.length)return links;}
      return [];
    }
    function followTextLink(link){
      const safe=root.KiCadFileCompatibility?.textLinks?.('',link.target)?.[0];if(!safe)return;
      if(safe.kind==='web'){const anchor=make('a');anchor.href=safe.target;anchor.target='_blank';anchor.rel='noopener noreferrer';anchor.hidden=true;document.body.append(anchor);anchor.click();anchor.remove();return;}
      const home=rootSheetPath(rootFile,objects,files),pages=savedSheetPages(files,objects.filter(o=>o.kind==='sheet'),home,parseVariableSource),matches=[...pages].filter(([,numbers])=>numbers.has(safe.page));
      if(matches.length!==1){notice(matches.length?'This page number matches multiple saved sheets.':'The linked page is not loaded or has no saved page number.');return;}
      const path=matches[0][0],context=root.KiCadFileCompatibility.textContext(files,path,{rootFile:home,parse:parseVariableSource}),instances=(context.instances||[]).filter(item=>item.sheetNumber===safe.page);
      if(instances.length>1||!instances.length&&(context.instances||[]).length>1){notice('The linked page has an ambiguous sheet instance.');return;}
      followSheet(path,undefined,instances[0]?.instancePath?{instancePath:instances[0].instancePath}:undefined);
    }
    function showTextLinks(links,event){
      const holder=$('objectMenu');holder.replaceChildren();for(const link of links)holder.append(button(link.kind==='sheet'?'Go to page '+link.page:link.target,()=>{holder.hidden=true;followTextLink(link);}));
      holder.hidden=false;const bounds=holder.getBoundingClientRect();holder.style.left=Math.max(8,Math.min(event.clientX,innerWidth-bounds.width-8))+'px';holder.style.top=Math.max(8,Math.min(event.clientY,innerHeight-bounds.height-8))+'px';
    }
    let pinFunctionsDialog=null;
    function showPinFunctions(reference,pins){
      if(!pinFunctionsDialog){
        pinFunctionsDialog=make('dialog');
        pinFunctionsDialog.className='variable-viewer-dialog pin-functions-dialog';
        pinFunctionsDialog.setAttribute('aria-label','Alternate pin functions');
        pinFunctionsDialog.addEventListener('keydown',event=>{if(event.key==='Escape')event.stopPropagation();});
        pinFunctionsDialog.addEventListener('close',()=>getCanvas()?.canvas.focus?.());
        document.body.append(pinFunctionsDialog);
      }
      const heading=make('div');heading.className='variable-viewer-heading';
      const close=button('Close',()=>pinFunctionsDialog.close());
      heading.append(make('h2','Alternate pin functions'),close);
      const holder=make('div');holder.className='variable-viewer-table';
      const table=make('table');table.className='kicad-field-table';table.setAttribute('aria-label','Saved pin functions');
      const headers=make('thead'),headerRow=make('tr');
      for(const label of ['Pin','Function','Electrical type','Status'])headerRow.append(make('th',label));
      headers.append(headerRow);table.append(headers);
      const body=make('tbody');
      for(const pin of pins){
        const functions=[{name:pin.defaultName,electricalType:pin.defaultType,isDefault:true},...pin.alternates];
        if(!functions.some(fn=>fn.name===pin.active))functions.push({name:pin.active});
        for(const fn of functions){
          const row=make('tr'),active=fn.name===pin.active;
          if(active)row.className='active-pin-function';
          row.append(make('th',pin.number),make('td',fn.name&&fn.name!=='~'?fn.name:'Unnamed'),
            make('td',String(fn.electricalType||'—').replaceAll('_',' ')),make('td',active?(fn.isDefault?'Active · default':'Active'):(fn.isDefault?'Default':'')));
          body.append(row);
        }
      }
      table.append(body);holder.append(table);
      pinFunctionsDialog.replaceChildren(heading,make('p',reference||'Selected symbol'),holder);
      if(!pinFunctionsDialog.open)pinFunctionsDialog.showModal();
      close.focus();
    }
    let boxSelectMode=false,boxSelectStart=null,boxSelectEnd=null,selectAreaButton=null;
    let showBoardSides=false,boardPartSides=null,boardSidesPromise=null,boardSideToggle=null;
    async function ensureBoardPartSides(){
      if(boardPartSides)return boardPartSides;
      if(boardSidesPromise)return boardSidesPromise;
      boardSidesPromise=(async()=>{
        const allFiles=[...files];
        try{
          const cached=await options.sharedExportCache?.(rootFile)?.files;
          if(Array.isArray(cached))for(const f of cached)if(f&&!allFiles.some(x=>x.path===f.path))allFiles.push(f);
        }catch{}
        let pcbFile=allFiles.find(f=>typeof f?.content==='string'&&/\.kicad_pcb$/i.test(f.path||''));
        if(!pcbFile&&remoteAvailable){
          const candidates=[];
          if(typeof options.pairedFile==='string'&&/\.kicad_pcb$/i.test(options.pairedFile))candidates.push(options.pairedFile);
          if(/\.kicad_sch$/i.test(rootFile))candidates.push(rootFile.replace(/\.kicad_sch$/i,'.kicad_pcb'));
          try{
            const listing=await request(root.KiCadVSCodeContext?'project-inventory':'drawing-files',{repository,ref,file:rootFile});
            const listed=(listing?.files||[]).map(f=>typeof f==='string'?f:f?.path).filter(p=>typeof p==='string'&&/\.kicad_pcb$/i.test(p));
            const matched=KiCadBrowserData?.matchingDrawingPath?.(listed,rootFile);
            if(matched&&!candidates.includes(matched))candidates.unshift(matched);
            for(const p of listed)if(!candidates.includes(p))candidates.push(p);
          }catch{}
          for(const path of candidates){
            try{
              const res=await request('project-file',{repository,ref,file:path});
              const content=typeof res==='string'?res:res?.content;
              if(typeof content==='string'&&content.includes('kicad_pcb')){pcbFile={path,content};break;}
            }catch{}
          }
        }
        boardPartSides=pcbFile?extractBoardPartSides(pcbFile.content):{byRef:new Map(),byUuid:new Map()};
        return boardPartSides;
      })().finally(()=>{boardSidesPromise=null;});
      return boardSidesPromise;
    }
    function placeBoardSideBadge(partRect,obstacles,wireSegs,viewport,size=15){
      const pad=4,half=size/2,w=viewport.width,h=viewport.height;
      if(partRect.r<0||partRect.l>w||partRect.b<0||partRect.t>h)return null;
      const minCx=pad+half,maxCx=Math.max(minCx,w-pad-half);
      const minCy=pad+half,maxCy=Math.max(minCy,h-pad-half);
      const clampX=x=>Math.max(minCx,Math.min(maxCx,x));
      const clampY=y=>Math.max(minCy,Math.min(maxCy,y));
      // Visible slice of the component (keeps badge anchored to even a tiny visible corner).
      const vl=Math.max(pad,Math.min(w-pad,partRect.l)),vr=Math.max(pad,Math.min(w-pad,partRect.r));
      const vt=Math.max(pad,Math.min(h-pad,partRect.t)),vb=Math.max(pad,Math.min(h-pad,partRect.b));
      const vmx=(vl+vr)*0.5,vmy=(vt+vb)*0.5;
      const overlapArea=(al,at,ar,ab,bl,bt,br,bb)=>{
        const ox=Math.min(ar,br)-Math.max(al,bl);
        if(ox<=0)return 0;
        const oy=Math.min(ab,bb)-Math.max(at,bt);
        return oy>0?ox*oy:0;
      };
      // Exact segment-vs-expanded-AABB test so badges never sit on wires, leads, or buses.
      const segHitsBox=(ax,ay,bx,by,l,t,r,b)=>{
        if(Math.max(ax,bx)<l||Math.min(ax,bx)>r||Math.max(ay,by)<t||Math.min(ay,by)>b)return false;
        let t0=0,t1=1;
        const dx=bx-ax,dy=by-ay;
        const clip=(p,q)=>{
          if(Math.abs(p)<1e-9)return q>=0;
          const u=q/p;
          if(p<0){if(u>t1)return false;if(u>t0)t0=u;}
          else{if(u<t0)return false;if(u<t1)t1=u;}
          return true;
        };
        return clip(-dx,ax-l)&&clip(dx,r-ax)&&clip(-dy,ay-t)&&clip(dy,b-ay);
      };
      const distToVis=(cx,cy)=>{
        const dx=cx<vl?vl-cx:cx>vr?cx-vr:0;
        const dy=cy<vt?vt-cy:cy>vb?cy-vb:0;
        return Math.hypot(dx,dy);
      };
      const candidates=[];
      for(const gap of [4,10,18,28,40,56]){
        const d=half+gap;
        const q1x=vl+(vr-vl)*0.25,q3x=vl+(vr-vl)*0.75;
        const q1y=vt+(vb-vt)*0.25,q3y=vt+(vb-vt)*0.75;
        const pts=[
          [vr+d,vt-d],[vl-d,vt-d],[vr+d,vb+d],[vl-d,vb+d],
          [vr+d,vt+half],[vr+d,q1y],[vr+d,vmy],[vr+d,q3y],[vr+d,vb-half],
          [vl-d,vt+half],[vl-d,q1y],[vl-d,vmy],[vl-d,q3y],[vl-d,vb-half],
          [vr-half,vt-d],[q3x,vt-d],[vmx,vt-d],[q1x,vt-d],[vl+half,vt-d],
          [vr-half,vb+d],[q3x,vb+d],[vmx,vb+d],[q1x,vb+d],[vl+half,vb+d]
        ];
        for(const [rx,ry] of pts)candidates.push([clampX(rx),clampY(ry)]);
      }
      const reach=size+68;
      const localObs=[];
      for(let i=0;i<obstacles.length;i++){
        const o=obstacles[i];
        if(o.r<vl-reach||o.l>vr+reach||o.b<vt-reach||o.t>vb+reach)continue;
        localObs.push(o);
      }
      const localSegs=[];
      for(let i=0;i<wireSegs.length;i++){
        const s=wireSegs[i];
        if(s.maxX<vl-reach||s.minX>vr+reach||s.maxY<vt-reach||s.minY>vb+reach)continue;
        localSegs.push(s);
      }
      let best=null,bestScore=Infinity;
      for(let i=0;i<candidates.length;i++){
        const [cx,cy]=candidates[i];
        const l=cx-half,t=cy-half,r=cx+half,b=cy+half;
        let penalty=0;
        const selfOv=overlapArea(l-2,t-2,r+2,b+2,partRect.l,partRect.t,partRect.r,partRect.b);
        if(selfOv>0)penalty+=2e6+selfOv*2000;
        for(let j=0;j<localObs.length;j++){
          const o=localObs[j];
          const ov=overlapArea(l,t,r,b,o.l,o.t,o.r,o.b);
          if(ov>0)penalty+=(o.kind==='text'?4e5:o.kind==='body'?5e5:3e5)+ov*800;
        }
        for(let j=0;j<localSegs.length;j++){
          const s=localSegs[j];
          if(segHitsBox(s.ax,s.ay,s.bx,s.by,l-3,t-3,r+3,b+3))penalty+=3e5;
        }
        const dist=distToVis(cx,cy);
        const score=penalty+dist*10;
        if(score<bestScore){
          bestScore=score;best={cx,cy,l,t,r,b,dist,vl,vt,vr,vb};
          if(penalty===0&&dist<=half+6)break;
        }
      }
      return best;
    }
    function drawSchematicBoardSideBadges(overlay,path,canvas){
      if(!boardPartSides||(boardPartSides.byRef.size===0&&boardPartSides.byUuid.size===0))return;
      const host=$('drawingHost'),width=host?.clientWidth||0,height=host?.clientHeight||0;
      if(!width||!height||!canvas?.viewport?.camera)return;
      const ownedBounds=root.KiCadOwnedCanvas?.bounds;
      const dark=Boolean(canvas.dark),size=15,half=size/2;
      const layer=svg('g',{class:'schematic-board-side-badges','pointer-events':'none'});
      const sheetParts=objects.filter(o=>o.path===path&&o.kind==='symbol'&&o.reference&&!o.reference.startsWith('#'));
      const prims=canvas.design?.primitives||canvas.primitives||[];
      const bodyByUuid=new Map(),fullByUuid=new Map(),bodyByRef=new Map(),obstacles=[],wireSegs=[];
      const primBox=p=>{
        if(p.bbox&&Number.isFinite(p.bbox.x))return p.bbox;
        if(p.bounds&&Number.isFinite(p.bounds.x))return p.bounds;
        if(ownedBounds)return ownedBounds([p]);
        return null;
      };
      const toScreenRect=(b,padPx=0)=>{
        if(!b||!Number.isFinite(b.x)||!Number.isFinite(b.y))return null;
        const p1=screen({x:b.x,y:b.y}),p2=screen({x:b.x+(b.w||0),y:b.y+(b.h||0)});
        if(!p1||!p2)return null;
        return {l:Math.min(p1.x,p2.x)-padPx,t:Math.min(p1.y,p2.y)-padPx,r:Math.max(p1.x,p2.x)+padPx,b:Math.max(p1.y,p2.y)+padPx};
      };
      const mergeRect=(map,key,sr)=>{
        if(!key)return;
        const cur=map.get(key);
        if(!cur)map.set(key,{l:sr.l,t:sr.t,r:sr.r,b:sr.b});
        else{cur.l=Math.min(cur.l,sr.l);cur.t=Math.min(cur.t,sr.t);cur.r=Math.max(cur.r,sr.r);cur.b=Math.max(cur.b,sr.b);}
      };
      for(const p of prims){
        if(p.frame||p.hidden)continue;
        const isText=p.type==='text'||p.kind==='label'||p.kind==='global_label'||p.kind==='hierarchical_label';
        const isWire=p.kind==='wire'||p.kind==='bus'||p.kind==='bus_entry'||p.kind==='pin'||(p.type==='polyline'&&!p.fill&&!p.ownerUuid);
        if(isWire&&Array.isArray(p.points)&&p.points.length>=2){
          for(let k=0;k+1<p.points.length;k++){
            const a=screen(p.points[k]),b=screen(p.points[k+1]);
            if(!a||!b)continue;
            const minX=Math.min(a.x,b.x),maxX=Math.max(a.x,b.x),minY=Math.min(a.y,b.y),maxY=Math.max(a.y,b.y);
            if(maxX<-80||minX>width+80||maxY<-80||minY>height+80)continue;
            wireSegs.push({ax:a.x,ay:a.y,bx:b.x,by:b.y,minX,maxX,minY,maxY});
          }
        }
        const b=primBox(p);
        if(!b)continue;
        const sr=toScreenRect(b,isText?3:1);
        if(!sr)continue;
        const uid=p.ownerUuid||p.uuid;
        if(uid){
          const leaf=uid.includes('/')?uid.slice(uid.lastIndexOf('/')+1):uid;
          mergeRect(fullByUuid,uid,sr);
          if(leaf!==uid)mergeRect(fullByUuid,leaf,sr);
          if(!isText){
            mergeRect(bodyByUuid,uid,sr);
            if(leaf!==uid)mergeRect(bodyByUuid,leaf,sr);
          }
        }
        if(p.reference&&!isText)mergeRect(bodyByRef,p.reference,sr);
        if(sr.r<-80||sr.l>width+80||sr.b<-80||sr.t>height+80)continue;
        if(isText){
          obstacles.push({...sr,kind:'text'});
        }else if(!isWire&&p.kind!=='sheet'){
          if(!p.ownerUuid)obstacles.push({...sr,kind:'body'});
        }
      }
      for(const rect of bodyByUuid.values()){
        if(rect.r>=-80&&rect.l<=width+80&&rect.b>=-80&&rect.t<=height+80)obstacles.push({...rect,kind:'body'});
      }
      const viewport={width,height};
      let count=0;
      for(const part of sheetParts){
        const side=(part.uuid&&boardPartSides.byUuid.get(part.uuid))||boardPartSides.byRef.get(part.reference);
        if(!side)continue;
        const leaf=part.uuid&&part.uuid.includes('/')?part.uuid.slice(part.uuid.lastIndexOf('/')+1):part.uuid;
        let partRect=(part.uuid&&(bodyByUuid.get(part.uuid)||bodyByUuid.get(leaf)||fullByUuid.get(part.uuid)||fullByUuid.get(leaf)))||bodyByRef.get(part.reference)||null;
        if(!partRect&&part.position){
          const sp=screen(part.position);
          if(sp)partRect={l:sp.x-8,t:sp.y-8,r:sp.x+8,b:sp.y+8};
        }
        if(!partRect)continue;
        const placed=placeBoardSideBadge(partRect,obstacles,wireSegs,viewport,size);
        if(!placed)continue;
        const {cx,cy}=placed;
        obstacles.push({l:placed.l-2,t:placed.t-2,r:placed.r+2,b:placed.b+2,kind:'badge'});
        const isTop=side==='T';
        const stroke=isTop?(dark?'#ff6b6b':'#d92626'):(dark?'#4dabf7':'#1971c2');
        const fill=isTop?(dark?'rgba(255,107,107,0.18)':'rgba(217,38,38,0.12)'):(dark?'rgba(77,171,247,0.18)':'rgba(25,113,194,0.12)');
        const g=svg('g',{class:'board-side-badge','data-board-side':side,'data-ref':part.reference});
        const leader=boardSideLeader(placed,half);
        g.append(svg('line',{...leader,stroke,'stroke-width':1.4,'stroke-linecap':'round'}));
        g.append(
          svg('rect',{x:cx-half,y:cy-half,width:size,height:size,rx:2,fill,stroke,'stroke-width':1.4}),
          Object.assign(svg('text',{x:cx,y:cy+3.5,'text-anchor':'middle',fill:stroke,'font-size':10,'font-weight':700,'font-family':'system-ui, sans-serif'}),{textContent:side})
        );
        layer.append(g);
        if(++count>=1000)break;
      }
      if(count)overlay.append(layer);
    }
    function drawComparisonDiffOverlay(overlay,path,canvas){
      const host=$('drawingHost'),width=host?.clientWidth,height=host?.clientHeight;
      if(!width||!height||(!scene&&!canvas?.viewport?.camera))return;
      const layer=svg('g',{class:'comparison-diff-overlay','pointer-events':'none'});
      const items=[...comparisonObjects,...comparisonModifiedObjects].filter(o=>o.path===path);
      const modified=new Set(comparisonModifiedObjects);
      const ids=new Set(items.map(o=>o.uuid));
      const boxes=new Map();
      if(!scene)for(const p of canvas.design?.primitives||canvas.primitives||[]){
        if(p.frame||p.hidden||(!ids.has(p.uuid)&&!ids.has(p.ownerUuid)))continue;
        const b=p.bbox||p.bounds||root.KiCadOwnedCanvas?.bounds?.([p]);
        if(!b||![b.x,b.y,b.w,b.h].every(Number.isFinite))continue;
        for(const id of [p.uuid,p.ownerUuid]){
          if(!ids.has(id))continue;
          const r=boxes.get(id)||{x:Infinity,y:Infinity,right:-Infinity,bottom:-Infinity};
          r.x=Math.min(b.x,r.x);r.y=Math.min(b.y,r.y);
          r.right=Math.max(b.x+b.w,r.right);r.bottom=Math.max(b.y+b.h,r.bottom);
          boxes.set(id,r);
        }
      }
      const project=(at,side)=>at?commentProject(at,side):null;
      for(const obj of items){
        const kind=modified.has(obj)?'modified':comparisonChangeKind;
        const stroke={added:'#22c55e',removed:'#ef4444',modified:'#f59e0b'}[kind];
        const box=boxes.get(obj.uuid);
        const side=String(obj.layer||obj.properties?.layer||'').startsWith('B.')?'back':'front';
        const pts=box?[box,{x:box.right,y:box.y},{x:box.x,y:box.bottom},{x:box.right,y:box.bottom}].map(p=>screen(p)):[project(obj.position,side)];
        if(pts.some(p=>!p))continue;
        const xs=pts.map(p=>p.x),ys=pts.map(p=>p.y),pad=box?4:9;
        const x=Math.min(...xs)-pad,y=Math.min(...ys)-pad,w=Math.max(...xs)-x+pad,h=Math.max(...ys)-y+pad;
        if(x+w<0||y+h<0||x>width||y>height)continue;
        const g=svg('g',{'data-diff-kind':kind});
        g.append(svg('rect',{x,y,width:w,height:h,rx:box?3:9,fill:stroke,'fill-opacity':comparisonDiffOverlay?.22:.11,stroke,'stroke-width':2,'stroke-dasharray':modified.has(obj)?'4 2':'none'}));
        if(comparisonDiffOverlay){
          const tag={added:'+',removed:'−',modified:'~'}[kind];
          g.append(svg('rect',{x,y:y-13,width:14,height:13,rx:2,fill:stroke}),
            Object.assign(svg('text',{x:x+7,y:y-3,'text-anchor':'middle',fill:'#111827','font-size':11,'font-weight':700}),{textContent:tag}));
        }
        layer.append(g);
      }
      for(const move of comparisonMoves){
        if(!ids.has(move.uuid))continue;
        const a=project(move.from,move.from.side),b=project(move.to,move.to.side);
        if(!a||!b)continue;
        const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
        if(!Number.isFinite(len)||len<1)continue;
        const tip=Math.min(10,len*.55),angle=Math.atan2(dy,dx)*180/Math.PI;
        const g=svg('g',{transform:'translate('+a.x+' '+a.y+') rotate('+angle+')','data-diff-kind':'moved'});
        const d='M0 0 H'+len+' m-'+tip+' -'+tip*.6+' L'+len+' 0 l-'+tip+' '+tip*.6;
        for(const [stroke,size] of [['#142332',4],['#ffcb56',2]])g.append(svg('path',{d,stroke,'stroke-width':size,fill:'none','stroke-linejoin':'round','stroke-linecap':'round'}));
        g.append(svg('circle',{cx:0,cy:0,r:3,fill:'#142332',stroke:'#ffcb56','stroke-width':1.5}));
        layer.append(g);
      }
      if(layer.childNodes.length)overlay.append(layer);
    }
    function setBoxSelectMode(on){
      boxSelectMode=Boolean(on)&&!pcb&&!scene;
      boxSelectStart=boxSelectEnd=null;
      if(boxSelectMode){if(commentMode)setCommentMode(null);if(measureMode)$('measureButton').click();}
      selectAreaButton?.setAttribute('aria-pressed',String(boxSelectMode));
      getCanvas()?.canvas.classList?.toggle('box-select-mode',boxSelectMode);
      if(boxSelectMode)notice('Drag a box on the schematic to select parts and wires, then click Copy schematic or press Ctrl+C.');
      draw();
    }
    function selectObjectsInBox(a,b){
      if(!a||!b)return 0;
      const minX=Math.min(a.x,b.x),maxX=Math.max(a.x,b.x),minY=Math.min(a.y,b.y),maxY=Math.max(a.y,b.y);
      if(maxX-minX<0.1&&maxY-minY<0.1)return 0;
      const path=currentFile(),matched=[];
      const inside=pt=>pt&&Number.isFinite(pt.x)&&Number.isFinite(pt.y)&&pt.x>=minX&&pt.x<=maxX&&pt.y>=minY&&pt.y<=maxY;
      for(const o of objects){
        if(o.path!==path)continue;
        if(inside(o.position)){matched.push(o);continue;}
        const pList=o.uuid?primitivesForUuids(getCanvas()?.primitives||[],[o.uuid]):[];
        if(pList.some(p=>inside(p.start)||inside(p.end)||inside(p.connectPoint)||(Array.isArray(p.points)&&p.points.some(inside))))matched.push(o);
      }
      if(!matched.length){notice('No schematic objects found inside the selected box.');return 0;}
      pinnedNets.clear();pinnedClasses.clear();selectedNet=null;
      highlightObjects=matched.slice(0,200);
      selected=highlightObjects.find(o=>o.kind==='symbol')||highlightObjects[0]||null;
      updateHighlights();renderObjects();properties();draw();
      notice(`Selected ${highlightObjects.length} schematic object${highlightObjects.length===1?'':'s'} — click Copy schematic or press Ctrl+C to copy.`);
      return highlightObjects.length;
    }
    function downloadBinaryFile(filename,bytes,mime='application/octet-stream'){
      const blob=new Blob([bytes],{type:mime});
      const a=make('a');a.href=URL.createObjectURL(blob);a.download=filename;a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),1500);
    }
    function allProjectFilesForExport(){
      const map=new Map();
      for(const f of files||[])if(f?.path&&typeof f.content==='string')map.set(f.path,f);
      for(const f of companionSchematic?.files||[])if(f?.path&&typeof f.content==='string'&&!map.has(f.path))map.set(f.path,f);
      return [...map.values()];
    }
    async function extractPart3DModelForPart(part){
      const allFiles=allProjectFilesForExport();
      const fp=extractPartFootprint(part,allFiles);
      const atom=v=>v&&typeof v==='object'&&!Array.isArray(v)?v.quoted:v;
      const modelNode=fp?.tree?.find?.(c=>Array.isArray(c)&&c[0]==='model');
      const rawPath=modelNode?String(atom(modelNode[1])||''):'';
      if(!rawPath)return null;
      const cleanName=rawPath.replace(/\\/g,'/').split('/').at(-1)||'model.step';
      const mime=/\.wrl$/i.test(cleanName)?'model/vrml':'model/step';
      const pcbFile=allFiles.find(f=>/\.kicad_pcb$/i.test(f.path));
      if(pcbFile?.content&&root.KiCadEmbeddedModels?.extract){
        try{
          const embedded=root.KiCadEmbeddedModels.extract(pcbFile.content)||[];
          const match=embedded.find(e=>e.name===cleanName||rawPath.endsWith(e.name));
          if(match){const bytes=await root.KiCadEmbeddedModels.decode(match);return {filename:safeExportName(cleanName,'model.step'),bytes,mime};}
        }catch{}
      }
      const stripped=rawPath.replace(/^\$\{[^}]+\}\/?/,'').replace(/\\/g,'/');
      const loaded=allFiles.find(f=>f.path===stripped||f.path.endsWith('/'+cleanName)||f.path===cleanName);
      if(loaded&&typeof loaded.content==='string'){
        return {filename:safeExportName(cleanName,'model.step'),bytes:new TextEncoder().encode(loaded.content),mime};
      }
      if(typeof options.loadModelAsset==='function'){
        try{
          const asset=await options.loadModelAsset(stripped)||await options.loadModelAsset(cleanName);
          if(asset instanceof Uint8Array)return {filename:safeExportName(cleanName,'model.step'),bytes:asset,mime};
          if(asset?.bytes instanceof Uint8Array)return {filename:safeExportName(cleanName,'model.step'),bytes:asset.bytes,mime};
          if(typeof asset==='string')return {filename:safeExportName(cleanName,'model.step'),bytes:new TextEncoder().encode(asset),mime};
        }catch{}
      }
      return null;
    }
    async function downloadPartAsset(part,kind){
      const allFiles=allProjectFilesForExport();
      const label=part?.reference||part?.label||'part';
      if(kind==='symbol'){
        const sym=extractPartSymbol(part,allFiles);
        if(!sym){notice(`Symbol library definition for ${label} is not loaded in this view. Open the schematic to download its .kicad_sym.`);return false;}
        downloadBinaryFile(sym.filename,new TextEncoder().encode(sym.text),'text/plain;charset=utf-8');
        notice(`Downloaded symbol ${sym.filename}.`);return true;
      }
      if(kind==='footprint'){
        const fp=extractPartFootprint(part,allFiles);
        if(!fp){notice(`Footprint definition for ${label} is not loaded in this view. Open the PCB layout to download its .kicad_mod.`);return false;}
        downloadBinaryFile(fp.filename,new TextEncoder().encode(fp.text),'text/plain;charset=utf-8');
        notice(`Downloaded footprint ${fp.filename}.`);return true;
      }
      if(kind==='model3d'){
        const model3d=await extractPart3DModelForPart(part);
        if(!model3d){notice(`No embedded or repository 3D model file was found for ${label}.`);return false;}
        downloadBinaryFile(model3d.filename,model3d.bytes,model3d.mime);
        notice(`Downloaded 3D model ${model3d.filename}.`);return true;
      }
      if(kind==='library'){
        const sym=extractPartSymbol(part,allFiles);
        const fp=extractPartFootprint(part,allFiles);
        const model3d=await extractPart3DModelForPart(part);
        const entries=[],included=[],missing=[];
        if(sym){entries.push({name:sym.filename,text:sym.text});included.push('Symbol: '+sym.filename);}else missing.push('Symbol (.kicad_sym not in loaded schematic)');
        if(fp){entries.push({name:fp.filename,text:fp.text});included.push('Footprint: '+fp.filename);}else missing.push('Footprint (.kicad_mod not in loaded PCB)');
        if(model3d){entries.push({name:model3d.filename,bytes:model3d.bytes});included.push('3D Model: '+model3d.filename);}else missing.push('3D Model (not embedded or present in repository)');
        if(!entries.length){notice(`No symbol, footprint, or 3D model files are loaded for ${label}.`);return false;}
        const readme=`KiCad Online Part Library Package\nPart: ${label}${part?.properties?.Value?' ('+part.properties.Value+')':''}\n\nIncluded:\n${included.map(s=>'- '+s).join('\n')}\n${missing.length?'\nNot available in current loaded view:\n'+missing.map(s=>'- '+s).join('\n')+'\n':''}`;
        entries.push({name:'README.txt',text:readme});
        const zipBytes=buildStoreZip(entries);
        const zipName=safeExportName(`${label}${part?.properties?.Value?'_'+part.properties.Value:''}_library`,'part_library')+'.zip';
        downloadBinaryFile(zipName,zipBytes,'application/zip');
        notice(`Downloaded part library ${zipName} (${included.length}/3 assets included).`);return true;
      }
      return false;
    }
    function appendPartDownloadSubmenu(holder,part){
      if(!part||!['symbol','footprint','pad','pin'].includes(part.kind))return;
      const resolvedPart=part.kind==='pad'?objects.find(o=>o.path===part.path&&o.id===part.parentId)||part:part;
      const sub=make('details');sub.className='viewer-context-submenu viewer-context-divider';
      const sum=make('summary','Download part assets');
      sub.append(sum);
      const items=make('div');items.className='viewer-context-submenu-list';
      items.append(
        button('Download symbol (.kicad_sym)',()=>{holder.hidden=true;void downloadPartAsset(resolvedPart,'symbol');}),
        button('Download footprint (.kicad_mod)',()=>{holder.hidden=true;void downloadPartAsset(resolvedPart,'footprint');}),
        button('Download 3D model (.step / .wrl)',()=>{holder.hidden=true;void downloadPartAsset(resolvedPart,'model3d');}),
        button('Download part library (All 3 · ZIP)',()=>{holder.hidden=true;void downloadPartAsset(resolvedPart,'library');})
      );
      sub.append(items);holder.append(sub);
    }
    function positionContextMenu(holder,clientX,clientY){
      holder.hidden=false;
      const menuBounds=holder.getBoundingClientRect();
      holder.style.left=Math.max(8,Math.min(clientX,innerWidth-menuBounds.width-8))+"px";
      holder.style.top=Math.max(8,Math.min(clientY,innerHeight-menuBounds.height-8))+"px";
    }
    function open3DContextMenu(record,event,helpers={}){
      const holder=$('objectMenu');holder.replaceChildren();
      const picked=record?resolveObject(objects,currentFile(),record):null;
      const pickedPart=picked?.kind==='pad'?objects.find(o=>o.path===picked.path&&o.id===picked.parentId)||picked:picked;
      const pickedNet=record?savedNetFor3D(netModel.nets,currentFile(),record):null;
      const titleText=pickedPart?.reference||picked?.label||(pickedNet?'Net '+netDisplayName(pickedNet):record?.ref||record?.name||'3D Board');
      const subParts=[pickedPart?.properties?.Value,pickedPart?.properties?.Footprint?.split(':').at(-1),pickedNet?netDisplayName(pickedNet):null,record?.layer].filter(Boolean);
      const header=make('div');header.className='viewer-context-header';
      header.append(Object.assign(make('strong',titleText),{className:'viewer-context-title'}));
      if(subParts.length)header.append(Object.assign(make('small',subParts.join(' · ')),{className:'viewer-context-subtitle'}));
      holder.append(header);
      if(picked){
        holder.append(
          button('Inspect properties',()=>{selectObject(picked);inspector('properties',undefined,true);holder.hidden=true;}),
          button('Focus in 3D',()=>{helpers.focus?.();holder.hidden=true;}),
          button('Open Cross-Probe (P)',()=>{selectObject(picked);holder.hidden=true;openSelectedProbe();})
        );
      }else if(helpers.focus){
        holder.append(button('Focus point in 3D',()=>{helpers.focus?.();holder.hidden=true;}));
      }
      if(pickedNet){
        const netBtn=button('Highlight net '+netDisplayName(pickedNet),()=>{selectNet(pickedNet,false,true,undefined,false);holder.hidden=true;});
        if(picked)netBtn.className='viewer-context-divider';
        holder.append(netBtn,button('Inspect net properties',()=>{selectNet(pickedNet,false,false,false,false);inspector('properties',undefined,true);holder.hidden=true;}));
        const dp=pairForNet(pickedNet);
        if(dp)holder.append(button('Highlight differential pair',()=>{pinnedNets.set(pickedNet.id,pickedNet);pinnedNets.set(dp.id,dp);updateHighlights();renderNets();emitHighlightGroup();holder.hidden=true;}));
        const proto=protocolForNet(pickedNet);
        if(proto)holder.append(button(`Highlight ${proto.label} (${proto.nets.length} nets)`,()=>{for(const n of proto.nets)if(pinnedNets.size<200)pinnedNets.set(n.id,n);updateHighlights();renderNets();emitHighlightGroup();holder.hidden=true;}));
      }
      if(pickedPart){
        const copyBtn=button('Copy reference',()=>{copySelectionText(pickedPart.reference||titleText,'reference');holder.hidden=true;});
        copyBtn.className='viewer-context-divider';
        holder.append(copyBtn,button('Copy part (KiCad S-expr)',()=>{copySelectedPart(pickedPart);holder.hidden=true;}));
        appendPartDownloadSubmenu(holder,pickedPart);
      }
      if(commentingEnabled&&!options.bomCompanion&&record){
        const comment=button('Comment on '+titleText,()=>{comment3D(record);holder.hidden=true;});
        comment.className='viewer-context-divider';holder.append(comment);
      }
      const unselectAction=button('Unselect',()=>{clearSelection();holder.hidden=true;});
      unselectAction.className='viewer-context-divider';
      holder.append(unselectAction,button('Clear highlights',()=>{clearHighlights();holder.hidden=true;}));
      positionContextMenu(holder,event?.clientX??120,event?.clientY??120);
    }
    function copyCurrentSchematicOrSelection(){
      if(highlightObjects.length||highlightedNets().length){copySelectedCircuit();return;}
      const fileEntry=files.find(f=>f.path===currentFile());
      if(fileEntry?.content){copySelectionText(fileEntry.content,`schematic ${currentFile()}`);return;}
      if(selected){copySelectedPart(selected);return;}
      notice('No schematic content available to copy.');
    }
    function menu(event) {
      event.preventDefault(); if (scene || rightDown?.moved) return;
      const at = point(event), canvas = getCanvas(); if (!at) return;
      const precise=typeof canvas.query==='function',hits=precise?canvas.query(at,5):canvas.layers?.query_point(at)||[];
      const primitives=precise?hits:hits.map(hit=>hit.bbox?.primitive).filter(Boolean),nearest=primitives[0];
      const picked=precise?resolveObject(objects,currentFile(),nearest?{uuid:nearest.uuid,reference:nearest.reference,parent:nearest.ownerUuid?{uuid:nearest.ownerUuid}:null}:null):hits.map(entry=>resolveObject(objects,currentFile(),entry.bbox?.context)).find(Boolean);
      const netChoices=touchNetCandidates(nearest?[nearest]:primitives,touchNetIndex(netModel.nets,currentFile()));
      const pickedNet=netChoices.length===1?netChoices[0].net:null;
      const terminal=nearest&&selectionCandidates([nearest],new Map(),objects,currentFile(),'pin')[0];
      const targetAnchor=terminal?anchor(at,{...terminal.object,reference:terminal.object.reference+'.'+terminal.pinNumber,kind:nearest.kind==='pad'?'pad':'pin',uuid:nearest.uuid||terminal.object.uuid}):pickedNet&&!event.shiftKey?KiCadReviewComments.normalizeAnchor({...anchor(at,{kind:'drawing'}),kind:'net',netName:pickedNet.name,...(pickedNet.id?.length<=200?{objectId:pickedNet.id}:{})}):anchor(at,picked||{kind:nearest?.kind||'drawing',...(nearest?.uuid?{uuid:nearest.uuid}:{})});
      const targetName=terminal?terminal.object.reference+'.'+terminal.pinNumber:pickedNet&&!event.shiftKey?'net '+netDisplayName(pickedNet):picked?.reference||picked?.label||nearest?.kind||'this point';
      const holder = $("objectMenu"); holder.replaceChildren();
      const targetPart=picked?.kind==='pad'?objects.find(o=>o.path===picked.path&&o.id===picked.parentId)||picked:picked;
      const header=make('div');header.className='viewer-context-header';
      const contextTitle=make('strong',targetName==='this point'?'Drawing':targetName);
      contextTitle.className='viewer-context-title';header.append(contextTitle);
      const subBits=[targetPart?.properties?.Value,targetPart?.properties?.Footprint?.split(':').at(-1),pickedNet&&targetName!=='net '+netDisplayName(pickedNet)?netDisplayName(pickedNet):null].filter(Boolean);
      if(subBits.length)header.append(Object.assign(make('small',subBits.join(' · ')),{className:'viewer-context-subtitle'}));
      holder.append(header);
      for(const link of drawingLinks(event))holder.append(button(link.kind==='sheet'?'Go to page '+link.page:'Open '+link.target,()=>{holder.hidden=true;followTextLink(link);}));
      if (picked) {holder.append(button("Inspect properties",()=>{selectObject(picked);inspector("properties",undefined,true);holder.hidden=true;}),button("Focus object",()=>{focus(picked.position || at);holder.hidden=true;}));}
      if(pcb&&['track','arc','segment'].includes(nearest?.kind)){
        holder.append(button('Trace impedance…',()=>{holder.hidden=true;openTraceImpedance(nearest,pickedNet);}));
      }
      if(!pcb){
        const symbolId=nearest?.ownerUuid||(picked?.kind==='symbol'?picked.uuid:null),definitions=canvas.design?.pinFunctions;
        if(symbolId&&definitions&&Object.hasOwn(definitions,symbolId)){
          const pinNumbers=nearest?.pinNumber!=null?(nearest.pinNumbers||[nearest.pinNumber]):null;
          const pins=definitions[symbolId].filter(pin=>!pinNumbers||pinNumbers.map(String).includes(pin.number));
          if(pins.length)holder.append(button('Alternate pin functions…',()=>{
            holder.hidden=true;showPinFunctions(picked?.reference||nearest?.reference,pins);
          }));
        }
      }
      if(pickedNet)holder.append(button("Inspect net properties",()=>{selectNet(pickedNet,false,false,false,false);inspector('properties',undefined,true);holder.hidden=true;}),button("Highlight "+pickedNet.name,()=>{selectNet(pickedNet,false,true,undefined,false);holder.hidden=true;}));
      if(!pcb){
        const copySchBtn=button(highlightObjects.length||highlightedNets().length?'Copy selected circuit':'Copy schematic',()=>{holder.hidden=true;copyCurrentSchematicOrSelection();});
        copySchBtn.className='viewer-context-divider';
        holder.append(copySchBtn,button(boxSelectMode?'Exit box select':'Select area (box select)',()=>{holder.hidden=true;setBoxSelectMode(!boxSelectMode);}));
      }else if(targetPart){
        const copyBtn=button('Copy part (KiCad S-expr)',()=>{holder.hidden=true;copySelectedPart(targetPart);});
        copyBtn.className='viewer-context-divider';holder.append(copyBtn);
      }
      if(targetPart)appendPartDownloadSubmenu(holder,targetPart);
      if(commentingEnabled&&!options.bomCompanion){
        const comment=button('Comment on '+targetName,()=>{editComment(null,targetAnchor);holder.hidden=true;});
        comment.className='viewer-context-divider';holder.append(comment);
      }
      if(commentingEnabled&&!options.bomCompanion&&pickedNet&&terminal)holder.append(button('Comment on net '+netDisplayName(pickedNet),()=>{editComment(null,KiCadReviewComments.normalizeAnchor({...anchor(at,{kind:'drawing'}),kind:'net',netName:pickedNet.name}));holder.hidden=true;}));
      if(commentingEnabled&&!options.bomCompanion)holder.append(button('Draw comment area',()=>{holder.hidden=true;setCommentMode('area');canvas.canvas.focus?.();}));
      const unselectAction=button('Unselect',()=>{clearSelection();holder.hidden=true;});
      unselectAction.className='viewer-context-divider';
      holder.append(unselectAction,button('Clear highlights',()=>{clearHighlights();holder.hidden=true;}));
      if (picked?.kind === "sheet") holder.append(button("Open subsheet",()=>{openSubsheet(picked);holder.hidden=true;}));
      positionContextMenu(holder,event.clientX,event.clientY);
    }
    function openSubsheet(item = selected) {
      if(pcb||item?.kind!=='sheet')return;
      const loadedPaths = new Set(files.map(f => f.path));
      const path = sheetTarget(item, loadedPaths);
      if (path && loadedPaths.has(path)) {followSheet(path,undefined,{viaSheet:item});pointerWorld=null;}
      else notice("The referenced subsheet is missing from this revision.");
    }
    function sheetParent(){
      const path=currentFile(),instancePath=options.getSheetInstance?.(path),key=JSON.stringify([path,instancePath]);if(parentContexts.has(key))return parentContexts.get(key);
      const context=root.KiCadFileCompatibility?.textContext?.(files,path,{rootFile,instancePath,parse:parseVariableSource});
      let result;
      const loadedPaths=new Set(files.map(f=>f.path));
      const incoming=new Set(objects.filter(o=>o.kind==='sheet'&&sheetTarget(o,loadedPaths)===path&&loadedPaths.has(o.path)).map(o=>o.path));
      if(!instancePath&&incoming.size>1)result={error:'This sheet has multiple parents; choose the active sheet instance first.'};
      else if(context?.contextStatus==='resolved')result=context.parentPath?{path:context.parentPath,instancePath:context.parentInstancePath}:{error:'This is the root sheet.'};
      else if(context?.instances?.length){
        const parents=new Map(context.instances.map(item=>[JSON.stringify([item.parentPath,item.parentInstancePath]),item]));
        if(!instancePath&&parents.size===1){const parent=[...parents.values()][0];result=parent.parentPath?{path:parent.parentPath,instancePath:parent.parentInstancePath}:{error:'This is the root sheet.'};}
        else result={error:'This sheet has multiple parents or an unresolved instance; choose the active sheet instance first.'};
      }else{
        const parents=[...new Set(objects.filter(o=>o.kind==='sheet'&&sheetTarget(o,loadedPaths)===path&&loadedPaths.has(o.path)).map(o=>o.path))];
        result=parents.length===1&&!instancePath?{path:parents[0]}:{error:parents.length?'This sheet has multiple parents; choose one in the sheet browser.':'No loaded parent sheet. Choose a sheet in the sheet browser.'};
      }
      if(parentContexts.size>=1024)parentContexts.delete(parentContexts.keys().next().value);parentContexts.set(key,result);return result;
    }
    function parentSheet(){
      const parent=sheetParent();if(parent.path){followSheet(parent.path,undefined,parent.instancePath?{instancePath:parent.instancePath}:undefined);pointerWorld=null;}
      else {navigate('sheets');notice(parent.error);}
    }
    function hitsAt(at){return at?(getCanvas()?.layers?.query_point(at)||[]):[];}
    function objectAt(at){return hitsAt(at).map(hit=>resolveObject(objects,currentFile(),hit.bbox?.context)).find(Boolean);}
    function inspectPointer(){const object=objectAt(pointerWorld);if(object)selectObject(object);properties();inspector('properties',undefined,true);}
    function highlightPointerNet(multi=$('multiHighlight').checked){
      if(root.KiCadSheetOverview?.isOpen?.()){if(!root.KiCadSheetOverview.highlightPointerNet?.(multi))notice('Point at a saved wire, pin or label in the net map.');return;}
      if(scene){const record=scene.netAtPointer?.()||nativePick,net=savedNetFor3D(netModel.nets,currentFile(),record);if(net)selectNet(net,false,true,multi);else notice('Point at a pad, via or track, or select a net to highlight.');return;}
      const hits=hitsAt(pointerWorld),net=netModel.nets.find(n=>n.path===currentFile()&&hits.some(hit=>n.primitives.includes(hit.bbox?.primitive)));
      if(net)selectNet(net,false,true,multi,!root.KiCadAndroidRuntime,null,pointerWorld);else {const pointed=objectAt(pointerWorld)||selected,linked=netsForObject(pointed);if(linked.length===1)selectNet(linked[0],false,true,multi);else if(linked.length){netFilterObject=pointed.id;navigate('nets');}else notice('Point at a saved wire, pin, pad or copper item to highlight its net.');}
    }
    const rulerFilter=make('select');rulerFilter.id='rulerTargetFilter';rulerFilter.setAttribute('aria-label','Measurement selection filter');
    for(const [value,label]of [['all','All geometry'],['outline','Board outline'],['pads','Pads / pins'],['vias','Vias'],['tracks','Tracks / wires (centerlines)'],['graphics','Graphics'],['symbols','Parts / symbols']]){const option=make('option',label);option.value=value;rulerFilter.append(option);}rulerFilter.value='all';
    const filterLabel=make('label','Targets ');filterLabel.append(rulerFilter);$('rulerControls').append(filterLabel);
    for(const [value,label]of [['corners','Corners only'],['edges','Edges only']]){const option=make('option',label);option.value=value;$('rulerSnap').append(option);}
    const magnifierToggle=make('input');magnifierToggle.type='checkbox';magnifierToggle.checked=true;magnifierToggle.id='measureMagnifier';const magnifierLabel=make('label','Touch magnifier ');magnifierLabel.append(magnifierToggle);$('rulerControls').append(magnifierLabel);
    function rulerPoint(event){
      const c=getCanvas(),at=point(event);if(!at)return null;
      const pitch=Number($('rulerPitch').value);if(!Number.isFinite(pitch)||pitch<.001||pitch>100){$('rulerSnapStatus').textContent='Grid spacing must be 0.001-100 mm';return null;}
      const primitives=measurementCandidates(c,at,event.pointerType==='touch'?20:12,event.shiftKey);
      rulerSnap=KiCadReviewTools.snap(at,primitives,{includeHoles:true,circleCenters:true,mode:$('rulerSnap').value||'geometry-grid',filter:rulerFilter.value,tolerancePixels:event.pointerType==='touch'?20:12,pitch,zoom:c.viewport.camera.zoom,origin:measurePoints.length&&measurePoints.length<($('rulerKind').value==='angle'?3:2)?measurePoints.at(-1):null,constrain:event.shiftKey,bypass:event.altKey,arcThrough:KiCadOwnedCanvas.arcThrough});
      $('rulerSnapStatus').textContent=`${rulerSnap.kind} - ${rulerSnap.point.x.toFixed(4)}, ${rulerSnap.point.y.toFixed(4)} mm`+(rulerSnap.constrained?' - axis constrained':'');return rulerSnap.point;
    }
    let touchPicker=null,touchIndex=null,touchPcbNets=null,touchModel=null,touchPath=null;
    function dismissTouchPicker(){touchPicker?.remove();touchPicker=null;}
    const outsideTouchPicker=event=>{if(touchPicker&&!touchPicker.contains(event.target))dismissTouchPicker();};
    root.addEventListener('pointerdown',outsideTouchPicker,true);
    function updateTouchIndex(path){
      if(touchModel===netModel&&touchPath===path)return;
      touchIndex=touchNetIndex(netModel.nets,path);touchModel=netModel;touchPath=path;
      if(pcb)touchPcbNets=new Map(netModel.nets.filter(net=>net.path===path&&net.kind==="pcb").map(net=>[net.code,net]));
    }
    function touchNetPick(canvas,event){
      if(pickTraceLayout(canvas,event))return true;
      dismissTouchPicker();if(scene||measureMode||commentMode||ignoreClick)return false;
      const path=currentFile(),model=netModel;updateTouchIndex(path);
      const at=point(event);if(!at)return false;
      const touch=event.pointerType!=='mouse'&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey;
      const hits=canvas.query(at,touch?14:5),terminalPick=event.shiftKey&&!event.ctrlKey&&!event.metaKey;
      const isLabel=p=>p&&(p.powerSymbol||['label','global_label','hierarchical_label','sheet-pin'].includes(p.electricalKind||p.kind));
      const flag=hits[0],flagKind=flag?.electricalKind||flag?.kind,isFlag=isLabel(flag),flagOnly=terminalPick&&isFlag;
      if(!pcb&&!terminalPick&&!event.altKey&&['all','net'].includes(selectionMode.value)){
        const busIdx=sheetBusIndex(path),findBus=p=>p&&(busIdx.byPrimitive.get(p)||(p.uuid?busIdx.byUuid.get(p.uuid):null));
        const topBus=findBus(hits[0])||(!isFlag?hits.map(findBus).find(Boolean):null);
        if(topBus){selectBus(topBus,Boolean($('multiHighlight').checked||event.ctrlKey||event.metaKey));return true;}
      }
      if(isFlag&&!terminalPick&&!event.altKey&&['all','net'].includes(selectionMode.value)){const targets=canvas.pickDistance?hits.filter(p=>isLabel(p)&&canvas.pickDistance(p,at)<=.65):[flag],candidates=touchNetCandidates(targets.length?targets:[flag],touchIndex);if(candidates.length===1){selectNet(candidates[0].net,false,true,Boolean($('multiHighlight').checked||event.ctrlKey||event.metaKey),false,null,at);return true;}}
      if(flagOnly){const uuid=flagKind==='sheet-pin'?flag.pinUuid:flag.ownerUuid||flag.uuid;const canonical=uuid?{kind:'object',path,uuid}:null;if(canonical&&applyWindowSelection(canonical))publishSelection(canonical);return true;}
      const multi=Boolean(!terminalPick&&($('multiHighlight').checked||event.ctrlKey||event.metaKey));
      const choose=choice=>{if(currentFile()!==path||model!==netModel)return;if(choice.kind==='net')selectNet(choice.net,false,true,multi,false,null,at,pcb?hits.find(item=>touchIndex.get(item)?.includes(choice.net)):null);else if(choice.kind==='pin')chooseTerminal(choice);else if(multi)selectSearchObject(choice.object,true,undefined,false);else selectObject(choice.object,false,pcb&&choice.object.kind==='footprint');};
      if(!touch&&!multi&&!terminalPick&&!event.altKey&&selectionMode.value==='all'){
        const nearest=selectionCandidates(hits.slice(0,1),touchIndex,objects,path,'all'),nets=nearest.filter(choice=>choice.kind==='net'),parts=nearest.filter(choice=>choice.kind==='part');
        if(!nearest.length)return false;
        const first=hits[0],preferred=canvas.focusedLayer||(canvas.viewport.camera.flipped?'B.Cu':'F.Cu');
        const touching=canvas.pickDistance?hits.filter(p=>{
          if(p.kind==='zone'||p.kind==='zone-outline')return p===first;
          if(pcb&&first?.layer===preferred&&p.layer&&p.layer!==preferred)return false;
          return canvas.pickDistance(p,at)<=.65;
        }):hits.slice(0,1);
        const overlaps=touchNetCandidates(touching,touchIndex);
        if(nets.length===1&&overlaps.length<=1){choose(nets[0]);return true;}if(!nets.length&&parts.length===1){choose(parts[0]);return true;}
      }
      const choices=selectionCandidates(hits,touchIndex,objects,path,terminalPick?'pin':selectionMode.value);
      if(terminalPick&&!choices.length){const primitive=hits[0],canonical=primitive?.uuid?{kind:'object',path,uuid:primitive.uuid}:null;if(canonical&&applyWindowSelection(canonical))publishSelection(canonical);return true;}
      if(!choices.length)return selectionMode.value!=='all';
      if(choices.length===1||terminalPick){choose(choices[0]);return true;}
      const picker=make('div');touchPicker=picker;picker.className='touch-net-picker';picker.setAttribute('role','dialog');picker.setAttribute('aria-label','Choose part or net');
      Object.assign(picker.style,{position:'fixed',zIndex:'2000',width:'min(260px,calc(100vw - 16px))',maxHeight:'min(340px,60vh)',overflowY:'auto',padding:'6px',border:'1px solid #718394',borderRadius:'12px',background:'light-dark(#ffffff,#182630)',color:'light-dark(#152536,#edf3f8)',boxShadow:'0 6px 24px #0005'});
      const heading=make('div','Choose '+(selectionMode.value==='part'?'part':selectionMode.value==='net'?'net':selectionMode.value==='pin'?'pin or pad':'part or net'));heading.style.padding='6px 8px';picker.append(heading);
      for(const entry of choices){const {net,object,layers}=entry,label=net?netDisplayName(net):entry.kind==='pin'?(object.reference+' · '+entry.pinNumber+(entry.primitive.pinName?' '+entry.primitive.pinName:'')):object.reference||object.label,kind=net?'Net':entry.kind==='pin'?'Pin / pad':'Part';const choice=make('button');choice.type='button';choice.setAttribute('aria-label',kind+': '+label);
        Object.assign(choice.style,{display:'block',width:'100%',minHeight:'48px',textAlign:'left',padding:'8px',margin:'2px 0',overflowWrap:'anywhere'});
        choice.append(make('strong',kind+': '+label));const detail=make('small',net?[...layers].join(', '):object.properties?.Value||object.label);detail.style.display='block';choice.append(detail);
        choice.onclick=()=>{dismissTouchPicker();choose(entry);};picker.append(choice);
      }
      const close=make('button','Cancel');close.type='button';close.style.minHeight='40px';close.onclick=dismissTouchPicker;picker.append(close);document.body.append(picker);
      if(root.KiCadResponsiveControls?.place)root.KiCadResponsiveControls.place(picker,{x:event.clientX,y:event.clientY});else{const box=picker.getBoundingClientRect();picker.style.left=Math.max(8,Math.min(event.clientX+12,root.innerWidth-box.width-8))+'px';picker.style.top=Math.max(8,Math.min(event.clientY+12,root.innerHeight-box.height-8))+'px';}
      picker.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();dismissTouchPicker();canvas.canvas.focus();}});picker.querySelector('button')?.focus({preventScroll:true});return true;
    }
    const netHoverBubble=make('div');netHoverBubble.id='netHoverBubble';netHoverBubble.className='net-hover-bubble';netHoverBubble.hidden=true;netHoverBubble.setAttribute('aria-hidden','true');$('drawingHost')?.append(netHoverBubble);
    let lastHoverBubbleSig='';
    resizeCleanups.push(()=>netHoverBubble.remove());
    function renderNetHover(net,meta,layer,clientX,clientY,metrics){
      const fullName=netDisplayName(net)||net.name||'(unconnected)';
      const badges=netBadges(net,layer);
      const sig=JSON.stringify([fullName,meta,badges,metrics]);
      if(lastHoverBubbleSig!==sig){
        lastHoverBubbleSig=sig;
        netHoverBubble.replaceChildren(Object.assign(make('strong',fullName),{className:'net-hover-name'}));
        if(meta)netHoverBubble.append(Object.assign(make('span',meta),{className:'net-hover-meta'}));
        for(const badge of badges){
          const node=make('span',badge.label);node.className='net-popup-badge net-popup-badge-'+badge.kind;node.title=badge.title;
          netHoverBubble.append(node);
        }
        for(const metric of metrics)netHoverBubble.append(Object.assign(make('span',metric),{className:'net-hover-meta'}));
      }
      const bounds=$('drawingHost')?.getBoundingClientRect?.();
      if(!bounds?.width||!bounds.height)return;
      netHoverBubble.hidden=false;
      const width=netHoverBubble.offsetWidth||160,height=netHoverBubble.offsetHeight||28;
      netHoverBubble.style.left=Math.max(8,Math.min(clientX-bounds.left+14,bounds.width-width-8))+'px';
      netHoverBubble.style.top=Math.max(8,Math.min(clientY-bounds.top+14,bounds.height-height-8))+'px';
    }
    function previewSimulationAt(canvas,at,event,onLayer){
      if(!simulationReport||!root.KiCadSimulationResults?.match||!root.KiCadSimulationResults?.mountHover){
        simulationHoverView?.hide();return false;
      }
      const path=currentFile();
      updateTouchIndex(path);
      const direct=canvas.query?.(at,4,primitive=>onLayer(primitive)&&touchIndex.has(primitive)&&!['zone','zone-outline'].includes(primitive.kind),{ignoreSelectionMode:true})?.[0];
      let nets=direct?touchIndex.get(direct):null,component=null;
      if(!direct){
        if(simulationOwnerIndex?.model!==netModel||simulationOwnerIndex.objects!==objects||simulationOwnerIndex.path!==path){
          const owners=new Map(),references=new Map(),symbols=new Map();
          for(const object of objects){
            if(object.path!==path||!object.uuid||!['symbol','footprint'].includes(object.kind))continue;
            owners.set(object.uuid,[]);
            if(object.kind==='symbol')symbols.set(object.uuid,object);
            if(object.reference)references.set(object.reference,references.has(object.reference)?null:object.uuid);
          }
          for(const net of netModel.nets){
            if(net.path!==path)continue;
            for(const member of net.members||[]){
              if(member.kind!==(pcb?'pad':'pin'))continue;
              const uuid=pcb?references.get(member.reference):member.uuid;
              const linked=owners.get(uuid);
              if(linked&&!linked.includes(net))linked.push(net);
            }
          }
          simulationOwnerIndex={model:netModel,objects,path,owners,symbols};
        }
        const owners=simulationOwnerIndex.owners;
        const part=canvas.query?.(at,4,primitive=>onLayer(primitive)&&owners.has(primitive.ownerUuid||primitive.uuid),{ignoreSelectionMode:true})?.[0];
        if(part){
          const uuid=part.ownerUuid||part.uuid;
          nets=owners.get(uuid);
          component=simulationOwnerIndex.symbols.get(uuid);
        }
      }
      const reference=component?.reference;
      const qualifiedReference=reference&&root.KiCadPairedReview?.qualifiedNetName({kind:'schematic',path,name:reference},objects);
      const entries=reference?(root.KiCadSimulationResults.matchDevice?.(simulationReport,{reference,sourcePath:path,qualifiedReference})||[]).slice(0,4):[];
      const candidates=direct&&nets?.length!==1?[]:nets||[];
      for(const net of candidates){
        if(entries.length>=4)break;
        const qualifiedNetName=root.KiCadPairedReview?.qualifiedNetName(net,objects);
        for(const entry of root.KiCadSimulationResults.match(simulationReport,{sourcePath:path,netName:net.name,qualifiedNetName})){
          if(!entries.includes(entry))entries.push(entry);
          if(entries.length===4)break;
        }
        if(entries.length===4)break;
      }
      if(!entries.length){simulationHoverView?.hide();return false;}
      simulationHoverView??=root.KiCadSimulationResults.mountHover(document.body);
      simulationHoverView.show(entries,event.clientX,event.clientY);
      return true;
    }
    function attachCanvas(canvas) {
      canvas?.setSelectionMode?.($('selectionMode')?.value||'all');
      applyObjectVisibility();
      if (attach?.canvas === canvas) return;
      attach?.dispose();
      canvas.touchNetPick=event=>touchNetPick(canvas,event);canvas.dismissTouchPicker=dismissTouchPicker;
      let measureTouch=null,suppressTouchClickUntil=0,touchAborted=false;const measurementTouches=new Set();const lens=root.KiCadTouchCanvas?.magnifier?.(canvas);
      const selection = (event) => {if(programmaticPick)return;event.preventDefault?.();nativePick=event.detail?.item;if(!pcb){const busIdx=sheetBusIndex(currentFile()),prim=canvas.selected,grp=(prim&&busIdx.byPrimitive.get(prim))||(nativePick?.uuid&&busIdx.byUuid.get(nativePick.uuid));if(grp){selectBus(grp,Boolean($("multiHighlight").checked||event.detail?.multi));return;}}if(navigatorTab==="nets"){const primitive=canvas.selected,net=netForPrimitive(netModel,currentFile(),primitive);if(net){selectNet(net);return;}}const object=resolveObject(objects,currentFile(),nativePick);if(object&&($("multiHighlight").checked||event.detail?.multi))selectSearchObject(object,true,undefined,false);else selectObject(object,false,pcb&&object?.kind==='footprint');};
      const pick = (event) => {
        if(Date.now()<suppressTouchClickUntil){event.preventDefault();event.stopImmediatePropagation();return;}
        if(ignoreClick){ignoreClick=false;event.preventDefault();event.stopImmediatePropagation();return;}
        if(pickTraceLayout(canvas,event)){event.preventDefault();event.stopImmediatePropagation();return;}
        if(commentMode==='point'){event.preventDefault();event.stopImmediatePropagation();const at=point(event);if(at){setCommentMode(null);editComment(null,anchor(at,null));}return;}
        if(!measureMode&&!commentMode&&!scene&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!event.altKey){const links=drawingLinks(event);if(links.length){event.preventDefault();event.stopImmediatePropagation();if(links.length===1)followTextLink(links[0]);else showTextLinks(links,event);return;}}
        if (!measureMode) {if(!commentMode&&!scene&&touchNetPick(canvas,{clientX:event.clientX,clientY:event.clientY,pointerType:'mouse',ctrlKey:event.ctrlKey,metaKey:event.metaKey,shiftKey:event.shiftKey,altKey:event.altKey})){event.preventDefault();event.stopImmediatePropagation();}return;} event.preventDefault();event.stopImmediatePropagation();const at=rulerPoint(event);if(!at)return;
        const angleMode=$('rulerKind').value==='angle',required=angleMode?3:2;
        if(measurePoints.length>=required)measurePoints=[];measurePoints.push(at);measurePreview=null;boardMeasure=null;
        if(measurePoints.length===required)rememberMeasurement(angleMode?'angle':'distance');
        $('measurementStatus').textContent=angleMode?(measurePoints.length===1?'Choose the angle vertex.':measurePoints.length===2?'Choose the second arm endpoint.':''):'Choose the second measurement point.';draw();
      };
      const down=(event)=>{if(measureMode&&event.pointerType==='touch'){event.preventDefault();event.stopImmediatePropagation();measurementTouches.add(event.pointerId);if(measurementTouches.size>1||touchAborted){touchAborted=true;measureTouch=null;lens?.hide();return;}suppressTouchClickUntil=0;measureTouch=event.pointerId;canvas.canvas.setPointerCapture?.(event.pointerId);const at=rulerPoint(event);if(at&&magnifierToggle.checked)lens?.show(event,at,$('rulerSnapStatus').textContent);return;}if(event.button===0&&boxSelectMode&&!pcb&&!scene){event.preventDefault();event.stopImmediatePropagation();boxSelectStart=point(event);boxSelectEnd=boxSelectStart;canvas.canvas.setPointerCapture?.(event.pointerId);draw();return;}if(event.button===0&&commentMode==='area'){event.preventDefault();event.stopImmediatePropagation();areaStart=point(event);areaEnd=areaStart;canvas.canvas.setPointerCapture?.(event.pointerId);draw();}else if(event.button===2)rightDown={x:event.clientX,y:event.clientY,moved:false};};
      const move=(event)=>{if(measureTouch!==null&&event.pointerId!==measureTouch)return;pointerWorld=point(event);if(measureMode&&event.buttons!==2&&event.buttons!==4){const at=rulerPoint(event);if(at){measurePreview=measurePoints.length&&measurePoints.length<($('rulerKind').value==='angle'?3:2)?at:null;draw();if(measureTouch===event.pointerId){if(magnifierToggle.checked)lens?.show(event,at,$('rulerSnapStatus').textContent);else lens?.hide();}}}if(boxSelectStart&&boxSelectMode){boxSelectEnd=point(event);draw();}if(areaStart&&commentMode==='area'){areaEnd=point(event);draw();}if(rightDown&&event.buttons===2&&Math.hypot(event.clientX-rightDown.x,event.clientY-rightDown.y)>4)rightDown.moved=true;};
      const up=(event)=>{if(measurementTouches.has(event.pointerId)){measurementTouches.delete(event.pointerId);if(touchAborted){event.preventDefault();event.stopImmediatePropagation();lens?.hide();if(!measurementTouches.size)touchAborted=false;return;}}if(measureTouch===event.pointerId){measureTouch=null;canvas.canvas.releasePointerCapture?.(event.pointerId);lens?.hide();if(measureMode){pick(event);suppressTouchClickUntil=Date.now()+400;}return;}if(boxSelectStart&&boxSelectMode){event.preventDefault();event.stopImmediatePropagation();const a=boxSelectStart,b=point(event);boxSelectStart=boxSelectEnd=null;canvas.canvas.releasePointerCapture?.(event.pointerId);ignoreClick=true;selectObjectsInBox(a,b);setBoxSelectMode(false);return;}if(!areaStart||commentMode!=='area')return;event.preventDefault();event.stopImmediatePropagation();const a=areaStart,b=point(event);canvas.canvas.releasePointerCapture?.(event.pointerId);ignoreClick=true;try{const area=KiCadReviewTools.area(a,b);setCommentMode(null);editComment(null,{...anchor({x:area.x+area.width/2,y:area.y+area.height/2},null),area});}catch(error){areaStart=areaEnd=null;commentStatus(error.message,true);draw();}};
      const leave=()=>{if(measureTouch!==null)return;lens?.hide();pointerWorld=null;if(measureMode&&measurePoints.length<($('rulerKind').value==='angle'?3:2)){measurePreview=rulerSnap=null;$("rulerSnapStatus").textContent="Move over the drawing to preview";draw();}};
      const cancel=()=>{measurementTouches.clear();touchAborted=false;measureTouch=null;lens?.hide();measurePreview=null;rulerSnap=null;areaStart=areaEnd=null;ignoreClick=false;draw();};
      let hoverFrame=null,hoverEvent=null,hoverOwner=null;
      const clearPartHover=()=>{
        if(!hoverOwner)return;
        hoverOwner=null;canvas.setHoverParts?.(null);options.onBomHover?.(null);
      };
      const clearHover=()=>{
        hoverEvent=null;
        if(hoverFrame!==null){root.cancelAnimationFrame?.(hoverFrame);hoverFrame=null;}
        canvas.setHoverNet?.(null);
        netHoverBubble.hidden=true;activeHoverNet=null;simulationHoverView?.hide();
        clearPartHover();setHoveredExclusion(canvas);
        if(canvas.canvas.style.cursor)canvas.canvas.style.cursor='';
        if(canvas.canvas.title)canvas.canvas.title='';
      };
      const linkHover=event=>{
        if(event.buttons||event.pointerType==='touch'||measureMode||commentMode||scene||canvas.isMoving?.()){clearHover();return;}
        hoverEvent=event;
        if(hoverFrame!==null)return;
        const preview=()=>{
          hoverFrame=null;
          const latest=hoverEvent;hoverEvent=null;
          if(!latest||measureMode||commentMode||scene||canvas.isMoving?.()){clearHover();return;}
          const links=drawingLinks(latest);
          const at=point(latest),focusedLayer=pcb?canvas.focusedLayer:null;
          if(!pcb){
            const hit=at&&!links.length?canvas.query?.(at,3,p=>p.kind==='symbol'&&p.type!=='text',{ignoreSelectionMode:true})?.[0]:null;
            setHoveredExclusion(canvas,hit?.ownerUuid||hit?.uuid||null);
          }
          const onLayer=primitive=>!focusedLayer||primitive.layer===focusedLayer;
          let net=null,hoverCopper=null,bubbleNet=null;
          if(options.onBomHover){
            const hit=!links.length&&at?canvas.query?.(at,4,p=>onLayer(p)&&Boolean(p.ownerUuid||p.reference&&p.uuid),{ignoreSelectionMode:true})?.[0]:null;
            const id=hit?.ownerUuid||hit?.uuid||null;
            if(id!==hoverOwner){
              const part=id?objects.find(item=>item.path===currentFile()&&item.uuid===id&&['symbol','footprint'].includes(item.kind)):null;
              const selection=partSelection(part);
              if(selection){hoverOwner=id;paintBomHover([part]);options.onBomHover(selection);}
              else clearPartHover();
            }
          }
          const activeAnalysisRoute=pcb&&resistanceView&&resistanceView.path===currentFile()?resistanceView.route:null;
          const activeAnalysisNetName=activeAnalysisRoute?.net||null;
          const analysisSample=activeAnalysisRoute&&at?root.KiCadTraceImpedance?.sampleResistanceAt?.(activeAnalysisRoute,at):null;
          if(activeAnalysisRoute){
            if(analysisSample){
              bubbleNet=netModel.nets.find(n=>n.path===currentFile()&&n.kind==='pcb'&&n.name===activeAnalysisNetName)||{name:activeAnalysisNetName,kind:'pcb'};
              const onAnalyzedNet=p=>p.netName===activeAnalysisNetName||touchIndex.get(p)?.some(n=>n.name===activeAnalysisNetName);
              hoverCopper=at?canvas.query?.(at,4,p=>onAnalyzedNet(p)&&p.kind!=='zone'&&p.kind!=='zone-outline',{ignoreSelectionMode:true})?.[0]
                ||canvas.query?.(at,2,p=>onAnalyzedNet(p)&&p.kind==='zone',{ignoreSelectionMode:true})?.[0]||null:null;
            }else{
              bubbleNet=null;hoverCopper=null;net=null;
            }
          }else{
          if(!hoverOwner&&!links.length&&['all','net'].includes(selectionMode.value)){
            updateTouchIndex(currentFile());
            if(at&&touchIndex.size){
              const hit=canvas.query?.(at,4,p=>onLayer(p)&&touchIndex.has(p)&&p.kind!=='zone'&&p.kind!=='zone-outline')?.[0];
              const connected=touchIndex.get(hit);
              if(connected?.length===1){net=connected[0];hoverCopper=hit;bubbleNet=net;}
            }
          }
          if(pcb&&!links.length&&at&&!bubbleNet){
            updateTouchIndex(currentFile());
            if(touchIndex){
              hoverCopper=canvas.query?.(at,4,p=>onLayer(p)&&(touchIndex.has(p)||p.savedTrackWidthMm>0)&&p.kind!=='zone'&&p.kind!=='zone-outline',{ignoreSelectionMode:true})?.[0]
                ||canvas.query?.(at,2,p=>onLayer(p)&&p.kind==='zone',{ignoreSelectionMode:true})?.[0]
                ||canvas.query?.(at,2,p=>onLayer(p)&&p.kind==='zone-outline',{ignoreSelectionMode:true})?.[0]||null;
              const connected=hoverCopper?touchIndex.get(hoverCopper):null;
              if(connected?.length===1)bubbleNet=connected[0];
              else if(hoverCopper){
                bubbleNet=touchPcbNets?.get(hoverCopper.netCode);
                if(!bubbleNet&&(hoverCopper.netName||hoverCopper.zoneName))bubbleNet={name:hoverCopper.netName||hoverCopper.zoneName,kind:'pcb'};
              }
            }
          }
          }
          canvas.setHoverNet?.(net);
          const simulationHovered=at&&!links.length&&previewSimulationAt(canvas,at,latest,onLayer);
          if(!simulationHovered&&(!at||links.length))simulationHoverView?.hide();
          if(pcb&&bubbleNet&&!links.length&&!simulationHovered){
            const padRef=hoverCopper?.kind==='pad'&&hoverCopper.reference?`${hoverCopper.reference}.${hoverCopper.pinNumber??hoverCopper.name??''}`:'';
            const layerTag=analysisSample?.layer||(hoverCopper?.layer&&!hoverCopper.layer.includes('*')?hoverCopper.layer:'');
            const meta=[padRef,analysisSample?.via?'Via':analysisSample?.zone?'Zone':'',layerTag].filter(Boolean).join(' · ');
            const singleTrace=!selectedNet&&highlightObjects.length<=1&&hoverCopper?.uuid&&
              selected?.uuid===hoverCopper.uuid&&selected.path===currentFile()&&['segment','arc'].includes(selected.kind);
            const metrics=copperHoverMetrics(hoverCopper,bubbleNet,focusedLayer,singleTrace);
            if(analysisSample){
              const fmtOhm=v=>v<1?(v*1000).toPrecision(4)+' mΩ':v.toPrecision(4)+' Ω';
              if(Number.isFinite(analysisSample.dropMv)){
                metrics.unshift('Drop '+analysisSample.dropMv.toPrecision(4)+' mV'+(Number.isFinite(analysisSample.dropMvPerMm)?' ('+analysisSample.dropMvPerMm.toPrecision(3)+' mV/mm)':''));
              }
              if(Number.isFinite(analysisSample.cumulativeOhm)){
                metrics.unshift('R '+fmtOhm(analysisSample.cumulativeOhm)+(Number.isFinite(analysisSample.ohmPerMm)?' ('+fmtOhm(analysisSample.ohmPerMm)+'/mm)':''));
              }
              if(Number.isFinite(analysisSample.viaResistanceOhm)){
                metrics.push('Via R '+fmtOhm(analysisSample.viaResistanceOhm));
              }
            }
            activeHoverNet=[bubbleNet,meta,layerTag,latest.clientX,latest.clientY,metrics];
            renderNetHover(...activeHoverNet);
            if(analysisSample){
              const selEl=$('selectionStatus');
              if(selEl){
                if(selEl.dataset.savedStatus===undefined)selEl.dataset.savedStatus=selEl.textContent||'';
                const probeLine=['Probe',netDisplayName(bubbleNet),meta,...metrics.slice(0,3)].filter(Boolean).join(' · ');
                selEl.textContent=probeLine;selEl.title=probeLine;
              }
            }
            if(bubbleNet.id||hoverCopper?.netName)loadSavedTuningProfiles();
          }else{
            netHoverBubble.hidden=true;activeHoverNet=null;
            const selEl=$('selectionStatus');
            if(selEl&&selEl.dataset.savedStatus!==undefined){
              selEl.textContent=selEl.dataset.savedStatus;delete selEl.dataset.savedStatus;
            }
          }
          const cursor=links.length?'pointer':'';
          const title=links.length?links.map(link=>link.kind==='sheet'?'Go to page '+link.page:link.target).join('\n').slice(0,300):'';
          if(canvas.canvas.style.cursor!==cursor)canvas.canvas.style.cursor=cursor;
          if(canvas.canvas.title!==title)canvas.canvas.title=title;
        };
        if(root.requestAnimationFrame)hoverFrame=root.requestAnimationFrame(preview);else preview();
      };
      for(const type of ['pointerleave','pointerdown','pointercancel','wheel'])canvas.canvas.addEventListener(type,clearHover,{passive:true});
      canvas.canvas.addEventListener('pointermove',linkHover);
      const doubleClick=event=>{if(pcb||scene||measureMode||commentMode||event.button>0)return;const item=objectAt(point(event));if(item?.kind==='sheet'){event.preventDefault();openSubsheet(item);}};
      canvas.addEventListener("kicad:select",selection);canvas.canvas.addEventListener('dblclick',doubleClick);
      canvas.canvas.addEventListener("click",pick,true);canvas.canvas.addEventListener("contextmenu",menu);canvas.canvas.addEventListener("pointerdown",down,true);canvas.canvas.addEventListener("pointermove",move);canvas.canvas.addEventListener('pointerup',up,true);canvas.canvas.addEventListener('pointercancel',cancel);canvas.canvas.addEventListener('pointerleave',leave);
      let touchWarmHandle=null;
      if(typeof root.requestIdleCallback==='function')touchWarmHandle=root.requestIdleCallback(()=>{touchWarmHandle=null;if(!scene)updateTouchIndex(currentFile());},{timeout:500});
      attach={canvas,clearHover,hideMagnifier(){measureTouch=null;measurementTouches.clear();lens?.hide();},dispose(){if(touchWarmHandle!==null){root.cancelIdleCallback?.(touchWarmHandle);touchWarmHandle=null;}clearHover();for(const type of ['pointerleave','pointerdown','pointercancel','wheel'])canvas.canvas.removeEventListener(type,clearHover);canvas.canvas.removeEventListener('pointermove',linkHover);lens?.dispose();dismissTouchPicker();delete canvas.touchNetPick;delete canvas.dismissTouchPicker;canvas.canvas.removeEventListener('dblclick',doubleClick);canvas.removeEventListener("kicad:select",selection);canvas.canvas.removeEventListener("click",pick,true);canvas.canvas.removeEventListener("contextmenu",menu);canvas.canvas.removeEventListener("pointerdown",down,true);canvas.canvas.removeEventListener("pointermove",move);canvas.canvas.removeEventListener('pointerup',up,true);canvas.canvas.removeEventListener('pointercancel',cancel);canvas.canvas.removeEventListener('pointerleave',leave);}};
      if(canvas.document)draw();
    }
    $("projectButton").onclick=()=>request("open-project-overview",{repository,ref,file:rootFile}).catch(error=>notice(error.message));
    $("viewerKind").textContent=pcb?"PCB layout viewer":"Schematic viewer";
    $("navigatorHeading").textContent="Project explorer";

    $("navSheets").hidden=pcb;$("sheetSearch").oninput=renderSheets;$("sheetLabel").hidden=pcb;$("allSheets").parentElement.hidden=pcb;
    for(const sheet of model.sheets.filter(sheet=>sheet.kind==='schematic')){const option=make("option",sheet.label||sheet.path);option.value=sheet.path;$("sheetSelect").append(option);}
    $("sheetSelect").onchange=()=>followSheet($("sheetSelect").value);
    const selectionMode=make('select');selectionMode.id='selectionMode';selectionMode.setAttribute('aria-label','Selection mode');selectionMode.title=pcb?'Select parts and footprints, nets, or individual pads':'Select parts, nets, or smart selection of both';
    for(const [value,label]of [['all','All (smart)'],['part',pcb?'Part / footprint':'Part'],['net','Net'],['pin','Pin / pad']]){const option=make('option',label);option.value=value;selectionMode.append(option);}
    selectionMode.value='all';selectionMode.onchange=()=>{dismissTouchPicker();getCanvas()?.setSelectionMode?.(selectionMode.value);scene?.setSelectionMode?.(selectionMode.value);};$('frameControls').append(selectionMode);
    const powerPane=make('section');powerPane.id='powerPane';powerPane.className='navigator-pane power-tree-pane';powerPane.hidden=true;powerPane.setAttribute('aria-label','Extracted power tree');$('designInspector')?.append(powerPane);
    resizeCleanups.push(()=>powerPane.remove());
    let powerTreeCache=null;
    function renderPowerTree(force=false){
      if(!root.KiCadPowerTree?.extract||!root.KiCadPowerTree?.renderPanel)return;
      if(!force&&powerPane.hidden)return;
      refreshNets();
      if(!powerTreeCache||powerTreeCache.objects!==objects||powerTreeCache.netModel!==netModel){
        powerTreeCache={objects,netModel,tree:root.KiCadPowerTree.extract({objects,nets:netModel.nets,files})};
      }
      root.KiCadPowerTree.renderPanel(powerPane,powerTreeCache.tree,{
        selectedNetName:selectedNet?netDisplayName(selectedNet):'',
        onSelectRail:railName=>{
          const fold=String(railName||'').replace(/^\/+/,'').toLowerCase();
          const matchNet=n=>[n.name,netDisplayName(n),...(n.names||[]),...(n.globalNames||[])].filter(Boolean).some(nm=>nm===railName||nm.replace(/^\/+/,'').toLowerCase()===fold);
          const target=netModel.nets.find(n=>n.path===currentFile()&&matchNet(n))||netModel.nets.find(matchNet);
          if(!target){notice(`Rail ${railName} has no wired net geometry on loaded sheets.`);return;}
          if(target.path!==currentFile())openSheet(target.path);
          const live=netModel.nets.find(n=>n.id===target.id)||netModel.nets.find(n=>n.path===currentFile()&&matchNet(n))||target;
          selectNet(live,!scene,false,false,false);
        },
        onSelectPart:ref=>{
          const part=objects.find(o=>o.path===currentFile()&&o.reference===ref&&['symbol','footprint'].includes(o.kind))
            ||objects.find(o=>o.reference===ref&&['symbol','footprint'].includes(o.kind));
          if(part)selectObject(part,true,true,false,false,false,false);
          else notice(`Component ${ref} is not present in loaded drawings.`);
        }
      });
    }
    const filesPane=make('section'),filesTab=button('Files',()=>navigate('files')),projectFileSearch=make('input'),projectFileStatus=make('p'),projectFileTree=make('div'),projectFileFilters=make('div');filesPane.id='filesPane';filesPane.className='navigator-pane';filesPane.hidden=true;filesTab.id='navFiles';filesTab.setAttribute('role','tab');filesTab.setAttribute('aria-selected','false');filesTab.setAttribute('data-icon','folder');$('navParts').parentElement.insertBefore(filesTab,$('navParts'));projectFileSearch.type='search';projectFileSearch.placeholder='Find project file…';projectFileSearch.setAttribute('aria-label','Find project file');projectFileFilters.className='files-filter-pills';projectFileFilters.setAttribute('role','group');projectFileFilters.setAttribute('aria-label','Filter project files by type');let projectFileKindFilter='all';const fileFilterButtons=new Map();for(const [kind,label]of [['all','All'],['schematic','Schematics'],['board','Boards'],['report','Reports']]){const pill=button(label,()=>{projectFileKindFilter=kind;for(const [k,b]of fileFilterButtons)b.setAttribute('aria-pressed',String(k===kind));renderProjectFiles();});pill.className='files-filter-pill';pill.setAttribute('aria-pressed',String(kind==='all'));fileFilterButtons.set(kind,pill);projectFileFilters.append(pill);}projectFileTree.className='project-files-tree';projectFileTree.setAttribute('aria-label','Project directory tree');projectFileStatus.className='hint';filesPane.append(projectFileSearch,projectFileFilters,projectFileStatus,projectFileTree);$('designNavigator').append(filesPane);let projectFilePaths=files.map(f=>f.path),exportInventory=null,projectFilesLoaded=false,projectFilesDisposed=false;const projectFolders=new Map();
    function renderProjectFiles(){
      const query=projectFileSearch.value.trim().toLowerCase(),kindOf=p=>/\.(?:kicad_sch|sch|schdoc)$/i.test(p)?'schematic':/\.(?:kicad_pcb|brd|pcbdoc)$/i.test(p)?'board':/\.(?:json|csv|tsv|wbk|raw|pdf|gbr|gerber|drl)$/i.test(p)?'report':'other';
      const paths=[...new Set(projectFilePaths)].filter(path=>typeof path==='string'&&path.length<=2048&&path[0]!=='/'&&![...path].some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===92||c.charCodeAt(0)===127)&&path.split('/').every(p=>p&&p!=='.'&&p!=='..')&&(projectFileKindFilter==='all'||kindOf(path)===projectFileKindFilter)&&(!query||path.toLowerCase().includes(query))).sort(),tree={folders:new Map(),files:[]};
      for(const path of paths.slice(0,1000)){const parts=path.split('/'),name=parts.pop();let cursor=tree;for(const part of parts){if(!cursor.folders.has(part))cursor.folders.set(part,{folders:new Map(),files:[]});cursor=cursor.folders.get(part);}cursor.files.push({path,name});}
      projectFileTree.replaceChildren();const render=(node,parent,prefix='')=>{for(const [name,child]of node.folders){const key=prefix+name+'/',details=make('details'),summary=make('summary',name);details.open=Boolean(query)||projectFileKindFilter!=='all'||projectFolders.get(key)!==false;details.ontoggle=()=>{if(!query&&projectFileKindFilter==='all')projectFolders.set(key,details.open);};details.append(summary);render(child,details,key);parent.append(details);}for(const item of node.files){const current=item.path===currentFile(),supported=/\.(kicad_(sch|pcb|pro)|sch|pro|prjpcb|schdoc|pcbdoc|csv|tsv|wbk|raw|egres|s[1-9][0-9]?p|json|pdf|gbr|gerber|drl)$/i.test(item.path),action=button(item.name,async()=>{try{if(files.some(f=>f.path===item.path)&&/\.(?:kicad_sch|sch|schdoc)$/i.test(item.path)){followSheet(item.path);renderProjectFiles();return;}await request(root.KiCadVSCodeContext&&!root.KiCadAndroidRuntime?(/\.(?:kicad_(?:sch|pcb)|sch|schdoc|pcbdoc)$/i.test(item.path)?'open-project-drawing':'open-project-file'):'open-viewer-window',{repository,ref,file:item.path});}catch(error){projectFileStatus.textContent=error.message;}});action.className='project-file-tree-row';action.setAttribute('data-path',item.path);action.setAttribute('data-kind',kindOf(item.path));action.classList.toggle('net-occurrence',netSheetMatches().has(item.path));action.title=item.path+(supported?'':' · source asset');action.disabled=!supported;action.setAttribute('aria-current',current?'page':'false');parent.append(action);}};render(tree,projectFileTree);projectFileStatus.textContent=paths.length+' project files'+(paths.length>1000?' · first 1,000 shown':'');
    }
    async function loadProjectFiles(){renderProjectFiles();if(projectFilesLoaded)return;projectFilesLoaded=true;try{const inventory=await request('project-inventory',{repository,ref,file:rootFile});if(projectFilesDisposed)return;if(inventory.snapshotRef===ref)exportInventory=inventory;projectFilePaths=[...projectFilePaths,...(inventory.files||[]).map(f=>f.path)];renderProjectFiles();}catch(error){if(!projectFilesDisposed)projectFileStatus.textContent=error.message;}}
    projectFileSearch.oninput=renderProjectFiles;
    const topSheets=make("nav");topSheets.id="topSheetNavigation";topSheets.className="top-sheet-navigation";topSheets.setAttribute("aria-label","Active sheet and history");topSheets.hidden=pcb;
    topSheets.append($("sheetLabel"),...['sheetBack','sheetForward','sheetUp','sheetHome'].map(id=>{const node=$(id);node.classList.toggle("icon-only",true);return node;}));$("frameControls").append(topSheets);
    const variantRibbon=make('div');variantRibbon.className='variant-ribbon';variantRibbon.setAttribute('role','group');variantRibbon.setAttribute('aria-label','Assembly variants');
    const variantSelect=$('variantSelect');
    const variantToolbar=make('label');variantToolbar.className='quick-variant';variantToolbar.append(make('span','Variant'),variantSelect);
    variantSelect.hidden=false;
    variantSelect.title='Hover to highlight changes from the saved design';
    const showVariantChanges=event=>{if(event.pointerType==='touch')return;if(!variantPreview){variantPreview=true;draw();}};
    const hideVariantChanges=()=>{if(variantPreview){variantPreview=false;draw();}};
    const focusVariantChanges=()=>{if(variantSelect.matches?.(':focus-visible'))showVariantChanges({});};
    variantToolbar.addEventListener('pointerenter',showVariantChanges);
    variantToolbar.addEventListener('pointerleave',hideVariantChanges);
    variantSelect.addEventListener('focus',focusVariantChanges);
    variantSelect.addEventListener('blur',hideVariantChanges);
    root.addEventListener?.('blur',hideVariantChanges);
    resizeCleanups.push(()=>{variantToolbar.removeEventListener('pointerenter',showVariantChanges);variantToolbar.removeEventListener('pointerleave',hideVariantChanges);
      variantSelect.removeEventListener('focus',focusVariantChanges);variantSelect.removeEventListener('blur',hideVariantChanges);root.removeEventListener?.('blur',hideVariantChanges);});
    variantRibbon.append(variantToolbar);
    if(options.bomCompanion)$('frameControls').insertBefore(variantRibbon,selectionMode);
    else $('frameControls').append(variantRibbon);
    const extraControls=make("div");extraControls.id="extraReviewControls";extraControls.className="review-control-popover";extraControls.hidden=true;extraControls.setAttribute('role','dialog');extraControls.setAttribute('aria-labelledby','reviewOptionsTitle');
    extraControls.append($("highlightControls"),$("diagnostics"));document.body?.append(extraControls);
    resizeCleanups.push(()=>extraControls.remove());
    const highlightPanel=$('highlightControls'),highlightHeading=make('header'),highlightFields=make('div'),highlightChecks=make('div');
    highlightHeading.className='review-option-section-title';highlightHeading.append(make('h3','Highlights'),$('highlightSummary'));
    highlightFields.className='review-option-fields';
    const highlightColorControl=$('netHighlightColorControl');
    if(highlightColorControl)highlightFields.append(highlightColorControl);
    highlightChecks.className='review-option-checks';highlightChecks.append($('multiHighlight').parentElement);
    highlightMenuActions=make('div');highlightMenuActions.className='review-option-actions';highlightMenuActions.hidden=true;
    highlightMenuConnections=make('div');highlightMenuConnections.className='review-option-actions review-option-connections';highlightMenuConnections.hidden=true;
    highlightMenuActions.append($('fitHighlights'),$('clearHighlights'));
    highlightMenuConnections.append($('previousConnection'),$('nextConnection'));
    highlightPanel.insertBefore(highlightHeading,highlightPanel.firstChild||highlightPanel.children[0]);
    highlightPanel.append(highlightFields,highlightChecks,highlightMenuActions,highlightMenuConnections);
    const navigationHelp=options.bomCompanion?null:mountNavigationHelp(document,$('frameControls'),$('shortcutHelp'),[['Terms & disclaimers',showTerms],['About KiCad Online',()=>root.KiCadProductInfo?.showAbout?.()]]);
    const objectVisibilityKey='kicad-review-object-visibility-v1';let objectVisibility={hiddenTypes:[],side:'all',mounting:'all'},objectVisibilityDisposed=false,objectVisibilityEdited=false;
    const viewOptionsHeading=make('header'),viewOptionsTitle=make('h2','View options'),closeViewOptions=button('×',()=>dismissViewOptions(true));
    viewOptionsTitle.id='reviewOptionsTitle';viewOptionsHeading.className='object-view-options-heading';closeViewOptions.setAttribute('aria-label','Close view options');closeViewOptions.title='Close view options';
    viewOptionsHeading.append(viewOptionsTitle,closeViewOptions);extraControls.append(viewOptionsHeading);
    const objectChecks=new Map(),mountingButtons=new Map(),objectTypes=root.KiCadOwnedCanvas.objectTypes||[],objectFilter=make('details'),objectMaster=make('input');
    objectFilter.id='objectVisibilityFilter';objectFilter.className='object-visibility-filter';objectFilter.hidden=!pcb;
    const objectHeading=make('summary','Objects'),objectPanel=make('section'),mountingControls=make('div'),allObjects=make('label'),objectRows=make('div'),objectHint=make('small','Dimmed types are unavailable in this view. Object filters combine with layer visibility.');
    objectPanel.setAttribute('aria-label','Object visibility');objectMaster.type='checkbox';objectMaster.id='objectVisibilityAll';objectMaster.checked=true;objectMaster.setAttribute('aria-label','Show all supported objects');allObjects.append(objectMaster,make('span','All objects'));mountingControls.className='layer-mounting-controls';mountingControls.setAttribute('role','group');mountingControls.setAttribute('aria-label','Component mounting');
    const normalizeObjectVisibility=value=>({hiddenTypes:Array.isArray(value?.hiddenTypes)?[...new Set(value.hiddenTypes.filter(id=>objectTypes.some(type=>type.id===id)))]:[],side:'all',mounting:['smd','tht','none'].includes(value?.mounting)?value.mounting:'all'});
    function applyObjectVisibility(save=false){
      if(!pcb)return;getCanvas()?.setObjectVisibility?.(objectVisibility);const result=scene?.setObjectVisibility?.(objectVisibility),supported=new Set(scene?(result?.supportedTypes||['arcs','pads','vias','tracks','fills','polygons','bodies']):['arcs','pads','vias','tracks','texts','fills','polygons','regions','graphics']);
      for(const [id,{check,row}]of objectChecks){check.checked=!objectVisibility.hiddenTypes.includes(id);check.disabled=!supported.has(id);row.classList.toggle('unsupported',check.disabled);row.title=supported.has(id)?'Show or hide '+objectTypes.find(type=>type.id===id).label:id==='bodies'?'Available in 3D view':id==='rooms'?'Rooms are not a KiCad object type':id==='dimensions'?'Saved dimensions are not rendered by this viewer':'Not rendered in this view';}
      const enabled=[...objectChecks].filter(([id])=>supported.has(id));objectMaster.checked=enabled.every(([,value])=>value.check.checked);objectMaster.indeterminate=!objectMaster.checked&&enabled.some(([,value])=>value.check.checked);
      for(const [mounting,node]of mountingButtons)node.setAttribute('aria-pressed',String(objectVisibility.mounting==='all'||objectVisibility.mounting===mounting));
      if(save){objectVisibilityEdited=true;chrome.storage?.local?.set({[objectVisibilityKey]:objectVisibility}).catch(error=>notice(error.message));}
    }
    function setMountingFilter(mounting){
      if(!pcb||!['all','smd','tht','none'].includes(mounting)||objectVisibility.mounting===mounting)return;
      objectVisibility={...objectVisibility,mounting};
      applyObjectVisibility(true);
    }
    function toggleMounting(kind){
      const current=objectVisibility.mounting,other=kind==='smd'?'tht':'smd';
      setMountingFilter(current==='all'?other:current===kind?'none':current==='none'?kind:'all');
    }
    for(const [mounting,label,title]of [['smd','SMD','Show surface-mount footprints'],['tht','THT','Show through-hole footprints']]){
      const control=button(label,()=>toggleMounting(mounting));
      control.id='objectMounting-'+mounting;control.title=title;
      control.setAttribute('aria-pressed','true');
      mountingButtons.set(mounting,control);mountingControls.append(control);
    }
    if(pcb){
      const mountingHost=$('layerMounting')||objectPanel;
      mountingHost.append(make('span','Components'),mountingControls);
    }
    const glyphs={arcs:'M4 17a8 8 0 0 1 16 0 M4 15.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z M20 15.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z',pads:'M6 5h12a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',vias:'M12 5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z M12 9a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',tracks:'M4 18h5l6-12h5 M4 16.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z M20 4.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z',texts:'M4 6V4h16v2 M12 4v16 M8.5 20h7',fills:'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z M5 12l7-7 M5 18l13-13 M11 20l9-9',polygons:'m12 3.5 8.5 6.2-3.2 10.3H6.7L3.5 9.7z',regions:'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z M8.5 8.5h7v7h-7z',graphics:'M4 18.5 9.5 5.5 20 18.5z',bodies:'M12 2.5 20.5 7.2v9.6L12 21.5 3.5 16.8V7.2z M3.5 7.2 12 12l8.5-4.8 M12 12v9.5',dimensions:'M4 5v14 M20 5v14 M4 12h16 M7.5 9 4 12l3.5 3 M16.5 9 20 12l-3.5 3',rooms:'M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z M3 12h9V4 M12 12h9'};
    objectRows.className='object-visibility-rows';
    for(const type of objectTypes){const row=make('label'),check=make('input'),icon=document.createElementNS('http://www.w3.org/2000/svg','svg'),path=document.createElementNS('http://www.w3.org/2000/svg','path');check.type='checkbox';check.id='objectVisibility-'+type.id;check.checked=true;check.setAttribute('aria-label','Show '+type.label.toLowerCase());check.onchange=()=>{const hidden=new Set(objectVisibility.hiddenTypes);check.checked?hidden.delete(type.id):hidden.add(type.id);objectVisibility={...objectVisibility,hiddenTypes:[...hidden]};applyObjectVisibility(true);};icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');path.setAttribute('d',glyphs[type.id]||glyphs.graphics);icon.append(path);row.append(check,icon,make('span',type.label));objectChecks.set(type.id,{check,row});objectRows.append(row);}
    objectMaster.onchange=()=>{const hidden=new Set(objectVisibility.hiddenTypes);for(const [id,value]of objectChecks)if(!value.check.disabled)objectMaster.checked?hidden.delete(id):hidden.add(id);objectVisibility={...objectVisibility,hiddenTypes:[...hidden]};applyObjectVisibility(true);};
    const resetObjects=button('Reset objects',()=>{objectVisibility={hiddenTypes:[],side:'all',mounting:'all'};applyObjectVisibility(true);});resetObjects.className='quiet-button';objectPanel.append(allObjects,objectRows,objectHint,resetObjects);objectFilter.append(objectHeading,objectPanel);extraControls.insertBefore(objectFilter,extraControls.firstChild);extraControls.insertBefore(viewOptionsHeading,extraControls.firstChild);
    if(pcb)chrome.storage?.local?.get(objectVisibilityKey).then(saved=>{if(objectVisibilityDisposed||objectVisibilityEdited)return;objectVisibility=normalizeObjectVisibility(saved[objectVisibilityKey]);applyObjectVisibility();}).catch(error=>notice(error.message));
    const searchBox=make('div');searchBox.className='universal-search';
    const searchInput=make('input');searchInput.id='universalSearch';searchInput.type='search';searchInput.placeholder='Search parts, nets, buses, values, vars, props…';searchInput.setAttribute('aria-label','Search parts, nets, buses, values, variables and properties');searchInput.setAttribute('role','combobox');searchInput.setAttribute('aria-autocomplete','list');searchInput.setAttribute('aria-expanded','false');searchInput.setAttribute('aria-controls','universalSearchResults');
    const searchPopup=make('div');searchPopup.id='universalSearchResults';searchPopup.className='universal-search-popup';searchPopup.hidden=true;
    const searchList=make('div');searchList.setAttribute('role','listbox');searchList.setAttribute('aria-label','Drawing search results');
    const searchStatus=make('p');searchStatus.className='hint';searchStatus.setAttribute('role','status');
    const searchActions=make('div');searchActions.className='universal-search-actions';
    let searchTimer=null,searchRows=[],searchActive=-1,lastUniversalMatches=[];
    const highlightGroupBtn=button('Highlight group',event=>{if(!lastUniversalMatches.length)return;highlightSearchObjects(lastUniversalMatches,Boolean($('multiHighlight').checked||event?.ctrlKey||event?.metaKey||event?.shiftKey),true);closeSearch();});highlightGroupBtn.id='universalHighlightGroup';highlightGroupBtn.hidden=true;
    function closeSearch(){searchPopup.hidden=true;searchInput.setAttribute('aria-expanded','false');searchInput.removeAttribute?.('aria-activedescendant');}
    function positionSearch(){const box=searchInput.getBoundingClientRect(),vw=root.innerWidth||800,pw=Math.min(440,vw-8),preferRight=box.right>vw*.55;searchPopup.style.left=`${Math.max(4,Math.min(preferRight?box.right-pw:box.left,vw-pw-4))}px`;searchPopup.style.top=`${(box.bottom??box.top+30)+4}px`;}
    function activeSearch(index){searchActive=index;searchRows.forEach((row,i)=>row.setAttribute('aria-selected',String(i===index)));if(index>=0){searchInput.setAttribute('aria-activedescendant',searchRows[index].id);searchRows[index].scrollIntoView?.({block:'nearest'});}}
    function renderUniversalSearch(result,query){
      searchInput.value=query;if(searchPopup.hidden&&document.activeElement!==searchInput)return;searchList.replaceChildren();searchRows=[];searchActive=-1;searchInput.removeAttribute?.('aria-activedescendant');
      const kindBadge=(kind)=>({symbol:'PART',footprint:'PART',net:'NET',bus:'BUS',variable:'VAR',sheet:'SHEET',netclass:'CLASS',file:'FILE'}[kind]||String(kind||'ITEM').toUpperCase());
      const add=(label,kind,detail,snippet,action)=>{const row=button('',event=>{action(event);closeSearch();});row.id=`universalResult${searchRows.length}`;row.setAttribute('role','option');row.setAttribute('aria-selected','false');const head=make('span');head.className='search-result-head';const badge=make('span',kindBadge(kind));badge.className=`search-kind-badge kind-${kind}`;head.append(badge,make('strong',label));row.append(head,make('small',detail));if(snippet){const snip=make('small',snippet);snip.className='search-snippet';row.append(snip);}row.onpointerdown=event=>event.preventDefault();searchRows.push(row);searchList.append(row);};
      const term=query.trim().toLowerCase();
      lastUniversalMatches=(result.results||[]).map(m=>m.object);
      if(!pcb)for(const command of root.KiCadWorkspaceSearch?.toolResults?.(query)||[])add(command.label,'tool',command.detail,'',()=>$('showSheetTree')?.click());
      if(term){for(const file of files.filter(file=>file.path.toLowerCase().includes(term)).slice(0,4))add(file.path.split('/').pop(),'file',file.path,'',event=>openSheet(file.path));
        for(const match of result.results.slice(0,24-searchRows.length)){const object=match.object;const snip=(match.snippets||[]).map(s=>typeof s==='string'?s:`${s.field}: ${s.text}`).join(' · ').slice(0,120);add(object.label||object.reference||object.kind,object.kind,`${object.kind} · ${object.path}`,snip,event=>selectSearchObject(object,Boolean($('multiHighlight').checked),event));}}
      const localCount=lastUniversalMatches.filter(o=>o.path===currentFile()).length;
      highlightGroupBtn.hidden=!term||localCount===0;
      highlightGroupBtn.textContent=`Highlight group (${localCount})`;
      searchStatus.textContent=result.error||(!term?(root.KiCadProjectSearch?.queryHint||'Search parts, nets, values and fields.'):`${result.total} matches · ${searchRows.length} shown`);
      positionSearch();searchPopup.hidden=false;searchInput.setAttribute('aria-expanded','true');
    }
    function runSearch(){clearTimeout(searchTimer);searchTimer=null;searchPopup.hidden=false;if(!pcb&&root.KiCadWorkspaceSearch?.toolResults?.(searchInput.value).length){renderUniversalSearch({results:[],total:0},searchInput.value);return;}if(navigation)navigation.query(searchInput.value);else{searchStatus.textContent='Project search is unavailable in this viewer.';positionSearch();searchPopup.hidden=false;searchInput.setAttribute('aria-expanded','true');}}
    const searchAll=button('Search open KiCad project',async()=>{searchAll.disabled=true;searchStatus.textContent='Loading project drawings…';try{await navigation?.loadProject();searchStatus.textContent=$('projectSearchStatus').textContent;}finally{searchAll.disabled=false;}});searchAll.id='universalSearchAll';
    searchInput.oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(runSearch,120);};searchInput.onfocus=runSearch;
    searchInput.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();clearTimeout(searchTimer);closeSearch();}else if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();if(searchPopup.hidden||searchTimer)runSearch();if(searchRows.length)activeSearch((searchActive+(event.key==='ArrowDown'?1:-1)+searchRows.length)%searchRows.length);}else if(event.key==='Enter'){event.preventDefault();if(searchTimer){clearTimeout(searchTimer);searchTimer=null;runSearch();}searchRows[Math.max(0,searchActive)]?.onclick(event);}};
    searchPopup.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeSearch();searchInput.focus();closeSearch();}};
    const searchOutside=event=>{if(!searchBox.contains(event.target)&&!searchPopup.contains(event.target))closeSearch();};document.body.addEventListener('pointerdown',searchOutside);
    const searchBlur=()=>setTimeout(()=>{if(!searchBox.contains(document.activeElement)&&!searchPopup.contains(document.activeElement))closeSearch();},0);searchBox.addEventListener('focusout',searchBlur);searchPopup.addEventListener('focusout',searchBlur);
    searchBox.append(searchInput);searchActions.append(highlightGroupBtn,searchAll);searchPopup.append(searchStatus,searchActions,searchList);document.body.append(searchPopup);$('frameControls').insertBefore(searchBox,$('frameControls').firstChild||$('frameControls').children[0]);
    $('frameControls').addEventListener('scroll',closeSearch);root.addEventListener?.('resize',closeSearch);
    resizeCleanups.push(()=>{clearTimeout(searchTimer);document.body.removeEventListener('pointerdown',searchOutside);root.removeEventListener?.('resize',closeSearch);$('frameControls').removeEventListener('scroll',closeSearch);searchPopup.remove();searchBox.remove();});
    const controlsButton=button("View options",()=>{
      if(!extraControls.hidden){dismissViewOptions();return;}
      extraControls.hidden=false;controlsButton.setAttribute('aria-expanded','true');positionViewOptions();closeViewOptions.focus();
    });controlsButton.id="reviewToolsButton";controlsButton.title="Assembly variants and highlight controls";controlsButton.setAttribute("aria-controls",extraControls.id);controlsButton.setAttribute("aria-expanded","false");$("frameControls").append(controlsButton,netColorButton,netColorProject);
    function dismissViewOptions(restoreFocus=false){
      if(extraControls.hidden)return;
      extraControls.hidden=true;controlsButton.setAttribute('aria-expanded','false');
      if(restoreFocus)controlsButton.focus();
    }
    function positionViewOptions(){if(extraControls.hidden)return;const rect=controlsButton.getBoundingClientRect?.();if(!rect)return;const width=Math.min(420,root.innerWidth-16),below=root.innerHeight-rect.bottom-12,above=rect.top-12,up=below<240&&above>below;Object.assign(extraControls.style,{position:'fixed',width:width+'px',left:Math.max(8,Math.min(rect.right-width,root.innerWidth-width-8))+'px',right:'auto',top:up?'auto':(rect.bottom+6)+'px',bottom:up?(root.innerHeight-rect.top+6)+'px':'auto',maxHeight:Math.max(80,up?above:below)+'px'});extraControls.style.setProperty('max-height',Math.max(80,up?above:below)+'px','important');}
    const repositionViewOptions=()=>{positionViewOptions();root.requestAnimationFrame?.(positionViewOptions);};root.addEventListener?.('resize',repositionViewOptions);resizeCleanups.push(()=>root.removeEventListener?.('resize',repositionViewOptions));
    const updateReviewToolsHint=()=>{const hasNotes=!$("diagnostics").hidden;const caption=hasNotes?'View options · notes':'View options';if(root.KiCadUIIcons)root.KiCadUIIcons.label(controlsButton,caption);else controlsButton.textContent=caption;controlsButton.title='View options, object visibility, assembly variants and highlights'+(hasNotes?' · '+$("diagnosticCount").textContent:'');};
    const reviewToolsObserver=root.MutationObserver?new root.MutationObserver(updateReviewToolsHint):null;reviewToolsObserver?.observe($("diagnostics"),{attributes:true,childList:true,subtree:true,characterData:true});updateReviewToolsHint();
    const companionValid=path=>typeof path==='string'&&KiCadBrowserData.validPath(path)&&/\.(?:kicad_pcb|pcbdoc|alg|mcm|brd)$/i.test(path)!==pcb;
    const companionChooser=make("div");companionChooser.id="companionChooser";companionChooser.hidden=true;const companionSelect=make("select");companionSelect.id="oppositeDrawingSelect";companionSelect.setAttribute("aria-label",pcb?"Choose schematic drawing":"Choose PCB layout");
    const companionMessage=make("p");companionMessage.className="hint";
    const openCompanion=async path=>{if(!companionValid(path))throw new Error("Choose a saved drawing of the opposite type.");await request(root.KiCadVSCodeContext?"open-project-drawing":"open-viewer-window",{repository,ref,file:path});companionChooser.hidden=true;};
    const companionButton=button(pcb?"View schematic":"View layout",async()=>{companionButton.disabled=true;try{
      if(companionValid(options.pairedFile)){await openCompanion(options.pairedFile);return;}
      const loadedPaths=(companionSchematic?.files||files).map(file=>file.path).filter(companionValid);
      const loadedMatch=KiCadBrowserData.matchingDrawingPath(loadedPaths,rootFile);
      if(loadedMatch){await openCompanion(loadedMatch);return;}
      const listing=await request(root.KiCadVSCodeContext?"project-inventory":"drawing-files",{repository,ref,file:rootFile});
      if(!Array.isArray(listing?.files)||listing.files.length>1000)throw new Error("Invalid companion drawing listing.");
      const choices=[...new Set(listing.files.map(item=>typeof item==='string'?item:item?.path).filter(companionValid))];
      const match=KiCadBrowserData.matchingDrawingPath(choices,rootFile)||(choices.length===1?choices[0]:null);
      if(match){await openCompanion(match);return;}
      const loadedChoices=new Set(loadedPaths);
      if(pcb&&choices.length&&choices.every(path=>loadedChoices.has(path))){
        const sources=(companionSchematic?.files||files).filter(file=>loadedChoices.has(file.path));
        const schematicRoot=KiCadBrowserData.rootSheetPath(sources);
        if(choices.includes(schematicRoot)){await openCompanion(schematicRoot);return;}
      }
      companionSelect.replaceChildren(make("option",choices.length?"Choose a drawing…":"No companion drawing found"));companionSelect.children[0].value="";
      for(const path of choices){const node=make("option",path);node.value=path;companionSelect.append(node);}companionSelect.value="";companionSelect.disabled=!choices.length;companionChooser.hidden=false;
      companionMessage.textContent=(choices.length?"Choose the saved drawing to open.":"No opposite drawing is listed in this project directory.")+(listing.warnings?.length?' '+listing.warnings.slice(0,3).join(' '):'');
    }catch(error){notice(error.message);}finally{companionButton.disabled=false;}});companionButton.id="viewOppositeDrawing";$("frameControls").append(companionButton);
    companionSelect.onchange=()=>{if(companionSelect.value)openCompanion(companionSelect.value).catch(error=>notice(error.message));};const closeChooser=button("Close",()=>{companionChooser.hidden=true;});companionChooser.append(dismissHeading(make('strong','Companion drawing'),closeChooser,'Close drawing chooser'),companionSelect,companionMessage);document.body?.append(companionChooser);
    $("closeNavigator").onclick=()=>showNavigator(false);
    function focusCaption(text){const node=$('focusView');if(!node)return;node.setAttribute('data-icon',text==='Focus view'?'maximize':'restore');root.KiCadUIIcons?.decorate?.(node);if(root.KiCadUIIcons)root.KiCadUIIcons.label(node,text);else node.textContent=text;node.setAttribute('aria-label',text==='Focus view'?'Maximize drawing area':'Restore drawing controls');node.setAttribute('aria-pressed',String(text!=='Focus view'));}
    function restoreFocusView(){document.body?.classList?.remove('drawing-focused');focusCaption('Focus view');}
    const focusView=button('Focus view',()=>{const focused=document.body?.classList?.toggle('drawing-focused');if(!rightDockApi){showNavigator(false);hideInspector();}focusCaption(focused?'Restore controls':'Focus view');try{root.parent?.postMessage({type:'kicad-review:focus',focused:Boolean(focused)},location.origin);}catch{}});focusView.id='focusView';focusView.setAttribute('data-icon','maximize');focusView.className='icon-only';focusView.setAttribute('aria-label','Maximize drawing area');focusView.title='Maximize drawing area (Ctrl+Shift+F); Esc restores controls';$('frameControls').insertBefore(focusView,$('frameControls').firstChild);root.KiCadUIIcons?.decorate?.(focusView);
    if(pcb&&root.KiCadRatsnest){const ratsnestButton=button('Ratsnest',()=>{showRatsnest=!showRatsnest;ratsnestButton.setAttribute('aria-pressed',String(showRatsnest));draw();if(showRatsnest&&!scene){const routing=savedRouting(currentFile()||rootFile);const count=selectedNet?routing.lines.filter(line=>line.netId===selectedNet.id).length:routing.lines.length;notice(`${count} routing gaps shown. ${routing.warnings.join(' ')}`);}});ratsnestButton.id='ratsnestToggle';ratsnestButton.title='Show gaps between disconnected pads using saved copper';ratsnestButton.setAttribute('aria-pressed','false');$('frameControls').append(ratsnestButton);}
    if(!options.bomCompanion&&root.KiCadBomAnalytics&&root.KiCadProjectAnalyticsSession){
      const analyticsButton=button('Analytics',()=>{$('androidToolsSheet')?.close?.();openProjectAnalytics();});
      analyticsButton.id='openProjectAnalytics';analyticsButton.title='Open project analytics';
      analyticsButton.setAttribute('data-icon','analytics');analyticsButton.className='icon-only';$('drawingTools').append(analyticsButton);
    }
    for(const name of ["parts","sheets","nets","layers","search","rules","bom"])$("nav"+name[0].toUpperCase()+name.slice(1)).onclick=()=>navigate(name);
    const mainLayerBrowser=button('Layers',()=>{if(sidebarState.navigator&&navigatorTab==='layers')hideSidebar('navigator');else navigate('layers');mainLayerBrowser.setAttribute('aria-expanded',String(sidebarState.navigator&&navigatorTab==='layers'));});mainLayerBrowser.id='mainLayerBrowser';mainLayerBrowser.setAttribute('aria-label','Toggle layer browser');mainLayerBrowser.setAttribute('aria-controls','layersPane');mainLayerBrowser.setAttribute('aria-expanded','false');mainLayerBrowser.hidden=!pcb;$('partsButton').insertAdjacentElement?.('afterend',mainLayerBrowser);
    $("netSearch").oninput=()=>{netFilterObject=null;renderNets();};$("clearNet").onclick=()=>{netFilterObject=null;selectNet(null);};
    $("selectObjectNet").onclick=()=>{const linked=netsForObject(selected);if(linked.length===1)selectNet(linked[0]);else{netFilterObject=selected?.id;navigate("nets");}};
    $("partsButton").onclick=()=>showNavigator($("designNavigator").hidden);
    $("propertiesButton").onclick=()=>$("designInspector").hidden?inspector("properties",undefined,true):hideSidebar("properties");
    $("commentsButton").onclick=()=>commentsSidebar.hidden?inspector("comments"):hideSidebar("comments");
    $("showProperties").onclick=()=>inspector("properties");$("showComments").onclick=()=>inspector("comments","view");$("showGitHub").onclick=()=>inspector("github");$("closeInspector").onclick=()=>hideSidebar("properties");
    $("partSearch").oninput=renderObjects;$("objectFilter").onchange=renderObjects;$("allSheets").onchange=renderObjects;
    $("focusSelected").onclick=()=>{if(selectedNet)focusNet(selectedNet);else if(selectedPin&&selected)selectTerminal(selected,selectedPin.pinNumber,selectedPin.primitives,true,false);else if(selected)selectObject(selected,true,true);else if(selectedBus)focusDrawingGeometry(selectedBus.primitives,selectedBus.position);};$("openSelectedSheet").onclick=()=>openSubsheet();
    $("commentSelected").onclick=()=>editComment(null,selectedNet?anchor(selectedNet.members.find(m=>m.position)?.position,{path:selectedNet.path,id:selectedNet.id,kind:"net",reference:selectedNet.name.slice(0,100)}):null);$("newComment").onclick=()=>editComment();
    function destinationChanged(){const value=$("commentDestination").value;$("githubCommentType").value=provider==='gitlab'?$("githubCommentType").value:value.includes("discussion")?"discussion":"issue";$("threadNumberLabel").hidden=!value.startsWith("existing-");for(const id of ["discussionCategoryLabel","loadCategories"])$(id).hidden=value!=="discussion";$("threadNumber").placeholder=value.includes("discussion")?"Discussion number":"Issue number";if(remoteAvailable&&provider==='github'&&value==='discussion')void loadDiscussionCategories('settings');}
    const targetRepository=collaboration?.repository||options.pullRepository||repository;
    let discussionCategories=null,discussionCategoryRequest=null;const categoryUiTickets={editor:0,settings:0};
    const editorCategoryStatus=make('small');editorCategoryStatus.id='editorCategoryStatus';editorCategoryStatus.setAttribute('role','status');$('editorCategoryLabel').append(editorCategoryStatus);
    const settingsCategoryStatus=make('small');settingsCategoryStatus.id='discussionCategoryStatus';settingsCategoryStatus.setAttribute('role','status');$('discussionCategoryLabel').append(settingsCategoryStatus);
    async function loadDiscussionCategories(target='editor',force=false){
      if(provider!=='github'||!remoteAvailable)return false;
      const ticket=++categoryUiTickets[target],select=$(target==='editor'?'editorCategory':'discussionCategory'),action=$(target==='editor'?'editorLoadCategories':'loadCategories'),status=target==='editor'?editorCategoryStatus:settingsCategoryStatus,capturedEditor=editor,capturedSource=JSON.stringify(scope()),previous=select.value;
      const active=()=>!reviewStatesDisposed&&ticket===categoryUiTickets[target]&&JSON.stringify(scope())===capturedSource&&(target==='editor'?editor===capturedEditor&&!!editor&&$('editorDestination').value==='discussion':$('commentDestination').value==='discussion');
      action.disabled=true;status.textContent='Loading discussion categories…';if(discussionCategories===null){select.replaceChildren();const pending=make('option','Loading categories…');pending.value='';select.append(pending);select.value='';select.disabled=true;}
      try{
        if(!discussionCategoryRequest&&(force||discussionCategories===null))discussionCategoryRequest=requestComment('github-discussion-categories',{repository:targetRepository}).then(values=>{if(!Array.isArray(values)||values.length>100||values.some(value=>!value||typeof value.id!=='string'||!/^[A-Za-z0-9_+/=.-]{1,200}$/.test(value.id)||typeof value.name!=='string'||!value.name.trim()||value.name.length>200)||new Set(values.map(value=>value.id)).size!==values.length)throw Error('Provider returned invalid discussion categories.');discussionCategories=values.map(({id,name})=>({id,name}));return discussionCategories;}).finally(()=>{discussionCategoryRequest=null;});
        const categories=discussionCategoryRequest?await discussionCategoryRequest:discussionCategories;if(!active())return false;
        select.replaceChildren();if(categories.length!==1){const placeholder=make('option',categories.length?'Choose a discussion category…':'No discussion categories available');placeholder.value='';select.append(placeholder);}for(const category of categories){const option=make('option',category.name);option.value=category.id;select.append(option);}select.value=categories.some(category=>category.id===previous)?previous:categories.length===1?categories[0].id:'';select.disabled=false;status.textContent=categories.length>1?'Choose the category for this discussion before sending.':categories.length?'Category available.':'No existing categories are available. Retry or choose an Issue; categories are not created automatically.';if($('commentStatus').textContent.startsWith('Could not load categories.'))commentStatus('Discussion categories loaded. '+(categories.length>1?'Choose a category before sending.':''));return true;
      }catch(error){if(active()){select.disabled=false;status.textContent='Could not load categories. Use Load categories to retry. '+error.message;commentStatus(status.textContent,true);}return false;}finally{if(ticket===categoryUiTickets[target])action.disabled=false;}
    }
    function chooseCommentType(initial=false){const discussion=$("githubCommentType").value==="discussion", choices=discussion?(provider==='gitlab'?[["existing-issue","Discussion on an existing issue"]]:[["discussion","New discussion"],["existing-discussion","Existing discussion"]]):[["issue","New issue"],["existing-issue","Existing issue"],...(provider==='github'&&options.pullNumber?[["pull-request",`This pull request #${options.pullNumber}`]]:[])];
      $("commentDestination").replaceChildren();for(const [value,label]of choices){const item=make("option",label);item.value=value;$("commentDestination").append(item);}$("commentDestination").value=initial&&provider==='github'&&options.pullNumber?"pull-request":choices[0][0];if(editor){$("editorThreadType").value=$("githubCommentType").value;configureEditorDestination();const selected=$("editorDestination").value;if(choices.some(choice=>choice[0]===selected)){$("commentDestination").value=selected;$("threadNumber").value=$("editorThreadNumber").value;}}destinationChanged();if(editor)syncComposerAnchor();}
    $("githubCommentType").value="issue";$("githubCommentType").onchange=()=>{chooseCommentType();setCommentCategory($("githubCommentType").value,false);};$("commentDestination").onchange=destinationChanged;chooseCommentType(true);
    $("repositoryIssues").href=provider==='gitlab'?`${host}/${targetRepository}/-/issues`:`https://github.com/${targetRepository}/issues`;$("repositoryDiscussions").href=provider==='gitlab'?$("repositoryIssues").href:`https://github.com/${targetRepository}/discussions`;
    $("githubAvailability").textContent=remoteAvailable?`Repository: ${targetRepository}. Configure your account in settings to publish directly. ${providerName} repository permissions and review policy apply.${provider==='gitlab'?' GitLab discussions are conversations on an existing issue.':''}`:localCollaborationMessage;
    $("showGitHub").textContent=providerName;$("postComment").textContent="Send";$("postComment").setAttribute("aria-label","Send");$("editorAccount").textContent=`${providerName} account`;$("editorPreview").textContent=`Preview ${providerName} Markdown`;$("refreshGitHub").textContent=`Load ${providerName} annotations`;
    if(provider==='gitlab'){
      const labels=[["githubPane","h2","GitLab collaboration"],["commentsPane","p.hint","Save notes locally, create a GitLab issue, or post a discussion on an existing issue. Read status belongs to this browser user."],["githubPane",".collaboration-guide","Choose Issue for a new task or Discussion to comment on an existing GitLab issue. Set the issue number, add severity, tags and mentions, preview the note and captured screenshots, then Post to GitLab using your connected account. Private-media policy applies to uploads. Use View comments to read the issue and its replies here; notifications remain on GitLab. Local review state does not close an issue."]];
      for(const[id,selector,text]of labels){const node=id==='commentsPane'&&selector==='p.hint'?commentHelp:$(id).querySelector?.(selector);if(node)node.textContent=text;}
      $("repositoryDiscussions").textContent="Issue discussions";
    }
    $("githubAvailableControls").hidden=!remoteAvailable;
    $("refreshGitHub").onclick=async()=>{await loadGitHub();await loadConversations(false);};
    $("refreshCommentPolicy").onclick=refreshCommentPolicy;
    $("reviewSettings").onclick=async()=>{try{await request("open-options");await refreshCommentPolicy();}catch(error){commentStatus(error.message,true);}};
    $("loadCategories").onclick=()=>loadDiscussionCategories('settings',true);$("severityFilter").onchange=()=>{renderComments();draw();};
    $("cancelComment").onclick=()=>{sendOptions.open=false;$("commentEditor").hidden=true;editor=null;releasePastePreview();pasteGeneration++;pasteBusy=false;closeInlineMentions();showCommentTab("view");draw();};
    $("pointComment").onclick=()=>{setCommentMode('point');};$("areaComment").onclick=()=>{setCommentMode('area');};
    $("stateFilter").onchange=()=>{catalogState.value=$('stateFilter').value;unreadCursor=-1;renderConversations();renderComments();draw();};
    $("commentSort").onchange=()=>{unreadCursor=-1;renderConversations();renderComments();draw();};
    $("readFilter").onchange=$("commentSearch").oninput=()=>{unreadCursor=-1;renderComments();draw();};
    $("nextUnread").onclick=nextUnread;
    $("captureComment").onclick=()=>{try{const c=getCanvas();c.draw();editor.capture=KiCadReviewTools.capture(c.canvas,c.viewport.camera,editor.anchor.area);capturePreview();}catch(error){$("captureStatus").textContent=error.message;$("captureStatus").hidden=false;}};
    function configureEditorDestination(preserve=false){
      const discussion=$("editorThreadType").value==="discussion";
      const choices=discussion?(provider==='gitlab'?[["existing-issue","Discussion on an existing issue"]]:[["discussion","New discussion"],["existing-discussion","Existing discussion"]]):[["issue","New issue"],["existing-issue","Existing issue"],...(provider==='github'&&options.pullNumber?[["pull-request",`This pull request #${options.pullNumber}`]]:[])];
      let selected=preserve?$('editorDestination').value:null;if(!preserve){try{const previous=JSON.parse(localStorage.getItem(JSON.stringify(['kivi-post-destination',provider,host,targetRepository]))||'null');if(previous?.type===$('editorThreadType').value&&['issue','existing-issue','existing-discussion','pull-request'].includes(previous.destination)&&(!previous.destination.startsWith('existing-')||Number.isSafeInteger(previous.number)&&previous.number>0)){selected=previous.destination;$('editorThreadNumber').value=String(previous.number||'');}}catch{}}
      $("editorDestination").replaceChildren();for(const[value,label]of choices){const item=make("option",label);item.value=value;$("editorDestination").append(item);}$("editorDestination").value=choices.some(item=>item[0]===selected)?selected:choices[0][0];
      if(!preserve&&!selected)$("editorThreadNumber").value=$("threadNumber").value;editorDestinationChanged();
    }
    const inlineDestinations=provider==='gitlab'?[
      ['issue','New issue','issue','issue'],
      ['existing-issue','Existing issue #','issue','existing-issue'],
      ['issue-discussion','Discussion on an existing issue','discussion','existing-issue']
    ]:[
      ['issue','New issue','issue','issue'],
      ['existing-issue','Existing issue #','issue','existing-issue'],
      ['discussion','New discussion','discussion','discussion'],
      ['existing-discussion','Existing discussion #','discussion','existing-discussion'],
      ...(options.pullNumber?[['pull-request',`This PR #${options.pullNumber}`,'issue','pull-request']]:[])
    ];
    for(const [val,label]of inlineDestinations){const o=make('option',label);o.value=val;inlineDestinationSelect.append(o);}
    syncInlinePublishControls=()=>{
      const curDest=$('editorDestination').value||'issue';
      const visibleDestination=provider==='gitlab'&&curDest==='existing-issue'&&$('editorThreadType').value==='discussion'?'issue-discussion':curDest;
      if(inlineDestinations.some(([v])=>v===visibleDestination))inlineDestinationSelect.value=visibleDestination;
      inlineThreadNumber.hidden=!curDest.startsWith('existing-');
      inlineThreadNumber.placeholder=curDest.includes('discussion')?'Disc #':'Issue #';
      if(inlineThreadNumber.value!==$('editorThreadNumber').value)inlineThreadNumber.value=$('editorThreadNumber').value||'';
      inlineSeveritySelect.value=$('commentSeverity').value||'info';
      inlineSeveritySelect.className='comment-choice severity-'+inlineSeveritySelect.value;

    };
    inlineDestinationSelect.onchange=()=>{
      const picked=inlineDestinations.find(d=>d[0]===inlineDestinationSelect.value);
      if(!picked)return;
      const [,label,type,destVal]=picked;
      $('editorThreadType').value=type;if(editor)editor.threadType=type;$('githubCommentType').value=type;
      const opt=make('option',label);opt.value=destVal;$('editorDestination').replaceChildren(opt);$('editorDestination').value=destVal;
      editorDestinationChanged();colorCommentControls();
      if(destVal.startsWith('existing-'))inlineThreadNumber.focus?.();
    };
    inlineThreadNumber.oninput=()=>{$('editorThreadNumber').value=inlineThreadNumber.value;editorDestinationChanged();};
    inlineSeveritySelect.onchange=()=>{$('commentSeverity').value=inlineSeveritySelect.value;colorCommentControls();syncInlinePublishControls();};
    function applySingleIssueDestination(){
      inlineDestinationSelect.disabled=inlineThreadNumber.disabled=Boolean(singleReviewIssue);
      if(!singleReviewIssue)return;
      $('editorThreadType').value='issue';
      if(editor)editor.threadType='issue';
      const option=make('option',`Review issue #${singleReviewIssue}`);option.value='existing-issue';
      $('editorDestination').replaceChildren(option);
      $('editorDestination').value='existing-issue';
      $('editorThreadNumber').value=String(singleReviewIssue);
    }
    function editorDestinationChanged(){applySingleIssueDestination();const value=$("editorDestination").value;$("editorNumberLabel").hidden=!value.startsWith("existing-");$("editorTitleLabel").hidden=true;$("editorCategoryLabel").hidden=$("editorLoadCategories").hidden=value!=="discussion";$("editorThreadNumber").placeholder=value.includes("discussion")?"Discussion number":"Issue number";syncInlinePublishControls();if(remoteAvailable&&provider==='github'&&value==='discussion')void loadDiscussionCategories('editor');}
    const websiteHandoff=button('Export draft for '+providerName+' website',prepareWebsiteHandoff);websiteHandoff.id='commentWebsiteHandoff';websiteHandoff.title='Manual draft export. This does not publish a comment.';websiteHandoff.hidden=!websiteHandoffAvailable;composerExtras.append(websiteHandoff);
    async function prepareWebsiteHandoff(){
      if(!websiteHandoffAvailable){commentStatus('Website handoff is available in the browser extension viewer.',true);return;}
      if(pasteBusy){commentStatus('Wait for the pasted screenshot to finish preparing.',true);return;}
      applySingleIssueDestination();
      const active=editor,source=JSON.stringify(scope());websiteHandoff.disabled=true;
      try{
        const saved=editorNote(),value=$('editorDestination').value,number=Number($('editorThreadNumber').value);
        if(value.startsWith('existing-')&&(!Number.isSafeInteger(number)||number<=0))throw Error('Enter a positive '+providerName+' thread number.');
        const draft={websiteHandoff:true,comment:collaboration?{...saved,anchor:{...saved.anchor,repository:collaboration.repository,ref:collaboration.ref,file:collaboration.prefix?collaboration.prefix+'/'+saved.anchor.file:saved.anchor.file}}:saved,targetRepository};
        if(value.startsWith('existing-'))Object.assign(draft,{targetType:value.slice(9),targetNumber:number});
        else Object.assign(draft,{destination:value,...(value==='pull-request'?{pullNumber:options.pullNumber,pullRepository:targetRepository}:{})});
        await request('comment-save',{comment:saved,...(active.updatedAt?{expectedUpdatedAt:active.updatedAt}:{})});
        if(editor!==active||JSON.stringify(scope())!==source)throw Error('The source or draft changed. Open the saved draft again.');
        editor=saved;editorBaseline=JSON.stringify(KiCadReviewComments.validateComment(saved));
        const prepared=await request('open-comment-draft',draft);
        if(editor!==saved||JSON.stringify(scope())!==source)throw Error('The source or draft changed. Open the saved draft again.');
        const url=new URL(prepared.url);if(url.origin!==host||url.username||url.password||!url.pathname.toLowerCase().startsWith('/'+targetRepository.toLowerCase()+'/'))throw Error('Unexpected website draft URL.');
        document.getElementById('commentWebsiteReview')?.remove();
        const dialog=make('dialog');dialog.className='comment-post-review';dialog.id='commentWebsiteReview';dialog.setAttribute('aria-label','Website comment handoff');
        const text=make('textarea');text.id='websiteCommentMarkdown';text.value=prepared.body;text.readOnly=true;text.rows=12;text.style.width='100%';text.style.boxSizing='border-box';text.setAttribute('aria-label','Complete comment Markdown to copy');
        const status=make('p','Draft saved locally. Nothing has been posted. Screenshots and attachments are not uploaded; attach them manually on the website. Website posting uses your browser website session. In-viewer reading and sync still require provider API access; a website post is not confirmed here.');status.id='websiteCommentStatus';status.setAttribute('role','status');
        const copy=button('Copy Markdown',async()=>{try{if(!root.navigator?.clipboard?.writeText)throw Error('Clipboard unavailable');await root.navigator.clipboard.writeText(text.value);status.textContent='Markdown copied. Paste it on the website and submit there. Nothing posted here.';}catch{text.focus();text.select?.();status.textContent='Select and copy the Markdown below, then paste it on the website.';}});copy.id='copyWebsiteComment';
        const open=make('a',prepared.prefilled?'Open prefilled website composer':'Open website and paste Markdown');open.id='openWebsiteComment';open.href=url.href;open.target='_blank';open.rel='noopener noreferrer';
        const classicUrl=(()=>{try{const c=prepared.classicIssueUrl&&new URL(prepared.classicIssueUrl);return c&&c.origin===host&&!c.username&&!c.password&&c.pathname.toLowerCase().startsWith('/'+targetRepository.toLowerCase()+'/')?c.href:null;}catch{return null;}})();
        const classicLink=classicUrl&&classicUrl!==url.href?(()=>{const a=make('a','Open classic GitLab issue form');a.href=classicUrl;a.target='_blank';a.rel='noopener noreferrer';return a;})():null;
        dialog.append(dismissHeading(make('strong','Continue on '+providerName+' website'),button('Close',()=>{dialog.close?.();dialog.remove();}),'Close website handoff'),status,make('p',prepared.prefilled?'The new issue text is included in the link. Review it and submit on the website.':'Copy the complete Markdown, open the website, then paste and submit it there.'),copy,text,open,...(classicLink?[classicLink]:[]));document.body.append(dialog);if(dialog.showModal)dialog.showModal();else dialog.open=true;
        commentStatus('Local draft saved. Nothing published; submit the exported text on the website.');
        notes=KiCadReviewComments.mergeAnnotations(notes,[saved]);renderComments();draw();
      }catch(error){commentStatus(error.message,true);}finally{websiteHandoff.disabled=false;}
    }
    let postReview=null;
    function reviewPost(){
      sendOptions.open=false;
      try{
        if(pasteBusy)throw Error('Wait for the pasted screenshot to finish preparing.');
        if(!remoteAvailable)throw Error(`${providerName} publication is unavailable in this viewer.`);
        applySingleIssueDestination();
        const note=editorNote();
        if(hasAcceptedTerms()){
          const destination=$('editorDestination').value,number=Number($('editorThreadNumber').value);
          if(destination.startsWith('existing-')&&(!Number.isSafeInteger(number)||number<=0)){
            inlineThreadNumber.focus?.();
            throw Error(`Enter a positive ${providerName} thread number before sending.`);
          }
          if(destination==='discussion'&&!discussionCategories?.some(category=>category.id===$('editorCategory').value)){
            void loadDiscussionCategories('editor',true);
            $('editorCategory').focus?.();
            throw Error('Choose a discussion category before sending.');
          }
          return saveEditor(true);
        }
        if(!postReview){
          const dialog=make('dialog');dialog.id='commentPostReview';dialog.className='comment-post-review';dialog.setAttribute('aria-label','Review comment destination');
          const header=make('header'),body=make('section'),summary=make('p'),preview=make('p'),error=make('p'),actions=make('div');body.className='android-sheet-content';summary.className='hint';preview.className='comment-post-preview';error.setAttribute('role','status');error.className='error';actions.className='inspector-actions';
          const close=()=>{dialog.close?.();dialog.open=false;restore();};
          const restore=()=>{const destination=$('editorDestination').closest?.('label')||$('editorDestination');destination.hidden=false;legacyFields.append(destination,destinationDetails);inlinePublishBar.append($('editorCategoryLabel'),$('editorLoadCategories'));if(!rightDockApi)postRow.parentElement.insertBefore(composerExtras,markdownPreview);configureEditorDestination(true);};
          header.append(make('strong','Choose where to post'),button('Close',close));
          const destinationLabel=make('label','Destination '),destinationSelect=make('select');destinationSelect.id='commentPostDestination';destinationSelect.setAttribute('aria-label','Comment destination');
          const destinations=provider==='gitlab'?[
            ['issue','New issue','issue','issue'],['existing-issue','Comment on an existing issue','issue','existing-issue'],['issue-discussion','Discussion on an existing issue','discussion','existing-issue']
          ]:[['issue','New issue','issue','issue'],['existing-issue','Comment on an existing issue','issue','existing-issue'],['discussion','New discussion','discussion','discussion'],['existing-discussion','Comment on an existing discussion','discussion','existing-discussion'],...(options.pullNumber?[['pull-request',`This pull request #${options.pullNumber}`,'issue','pull-request']]:[])];
          for(const [value,label]of singleReviewIssue?[['existing-issue',`Review issue #${singleReviewIssue}`]]:destinations){const item=make('option',label);item.value=value;destinationSelect.append(item);}
          destinationSelect.onchange=()=>{const selected=destinations.find(item=>item[0]===destinationSelect.value);if(!selected)return;const [, ,type,value]=selected;
            $('editorThreadType').value=type;if(editor)editor.threadType=type;$('githubCommentType').value=type;
            // Keep the transport's provider-specific destinations, using one visible selector.
            const item=make('option',selected[1]);item.value=value;$('editorDestination').replaceChildren(item);$('editorDestination').value=value;editorDestinationChanged();colorCommentControls();
            summary.textContent=targetRepository;
          };
          destinationLabel.append(destinationSelect);body.append(destinationLabel);
          const rulesLabel=make('label'),acceptRules=make('input');rulesLabel.className='content-rules-acceptance';acceptRules.type='checkbox';acceptRules.id='acceptContentRules';acceptRules.checked=hasAcceptedTerms();rulesLabel.append(acceptRules,make('span',' I agree to the Terms of Service and content rules.'));const terms=button('Read Terms & disclaimers',showTerms);body.append(terms,rulesLabel);
          const confirm=button('Send',async()=>{if(confirm.disabled)return;if(!acceptRules.checked){error.textContent='Accept the content rules and Terms of Service before publishing.';return;}try{localStorage.setItem(rulesKey,'accepted');}catch{error.textContent='Unable to save terms acceptance. Nothing posted.';return;}confirm.disabled=true;error.textContent='';try{await saveEditor(true);if(!editor)close();else{
            error.textContent=$('commentStatus').textContent;
            const number=Number($('editorThreadNumber').value);
            if(provider==='github'&&$('editorDestination').value==='existing-issue'&&Number.isSafeInteger(number)&&number>0){
              const link=make('a','Open issue on GitHub');link.href='https://github.com/'+(options.pullRepository||repository)+'/issues/'+number;link.target='_blank';link.rel='noopener noreferrer';error.append(' ',link);
            }
          }}finally{confirm.disabled=false;}});confirm.id='confirmCommentPost';
          actions.append(button('Back to comment',close),confirm);body.append(summary,preview,error,actions);dialog.append(header,body);document.body.append(dialog);dialog.addEventListener('close',restore);dialog.addEventListener('cancel',event=>{event.preventDefault();close();});postReview={dialog,body,summary,preview,error,actions,destinationSelect,rulesLabel,terms,acceptRules,confirm};
        }
        const {dialog,body,summary,preview,error,actions,destinationSelect,acceptRules}=postReview;
        acceptRules.checked=hasAcceptedTerms();
        postReview.rulesLabel.hidden=postReview.terms.hidden=hasAcceptedTerms();
        destinationSelect.value=provider==='gitlab'&&note.threadType==='discussion'?'issue-discussion':$('editorDestination').value;
        summary.textContent=options.pullRepository||repository;
        preview.textContent=note.text;error.textContent='';
        const oldDestination=$('editorDestination').closest?.('label')||$('editorDestination');oldDestination.hidden=true;destinationDetails.insertBefore($('editorCategoryLabel'),destinationDetails.children[0]);destinationDetails.append($('editorLoadCategories'));body.insertBefore(oldDestination,actions);body.insertBefore(destinationDetails,actions);if(!rightDockApi)body.insertBefore(composerExtras,actions);editorDestinationChanged();
        $('commentText').blur?.();if(!dialog.open){if(dialog.showModal)dialog.showModal();else dialog.open=true;}
        destinationSelect.focus?.();
      }catch(error){commentStatus(error.message,true);}
    }
    function editorNote(text=$("commentText").value){if(!text.trim()&&editor?.capture)text="Screenshot";if(!editor)throw new Error("Create or select a note first.");const next=KiCadReviewComments.validateComment({...editor,threadType:remoteAvailable?$("editorThreadType").value||"issue":editor.threadType,text,severity:$("commentSeverity").value,state:$("commentState").value,tags:$("commentTags").value.split(",").map(tag=>tag.trim()).filter(Boolean),mentions:[...new Set([...$("commentMentions").value.split(/[\s,]+/).map(login=>login.trim()).filter(Boolean),...(root.KiCadCommentCompose?.extractMentions($("commentText").value,provider)||[])])],updatedAt:editor.updatedAt||editor.createdAt});if(editorBaseline&&JSON.stringify(next)===editorBaseline)return next;return KiCadReviewComments.validateComment({...next,updatedAt:new Date(Math.max(Date.now(),Date.parse(editor.updatedAt||editor.createdAt)+1)).toISOString()});}
    async function saveEditor(post=false){
      if(!commentingEnabled)return;

      if(pasteBusy){commentStatus("Wait for the pasted screenshot to finish preparing.",true);return;}if(!editor||$("saveComment").disabled)return;$("saveComment").disabled=$("postComment").disabled=true;
      try{if(post)applySingleIssueDestination();const saved=editorNote();let publication;
        if(post&&fileStore){
          if(!fileConnection)await chooseCommentFolder(true);
          await fileStore.save(saved,editorSharedUpdatedAt);
          $("commentEditor").hidden=true;editor=null;showCommentTab("view");
          await refreshComments();options.onCommentsChanged?.();
          commentStatus('Sent to the shared comment file.');
          return;
        }
        if(post){if(!remoteAvailable)throw new Error(`${providerName} publication is unavailable in this viewer.`);KiCadReviewComments.toMarkdown(saved,{pendingUpload:true});const value=$("editorDestination").value,number=Number($("editorThreadNumber").value),category=$("editorCategory").value,title=root.KiCadCommentCompose?.titleFromText(saved.text)||$("editorTitle").value.trim();
          if(value.startsWith("existing-")&&(!Number.isSafeInteger(number)||number<=0))throw new Error(`Enter a positive ${providerName} thread number.`);if(value==="discussion"&&!category)throw new Error("Load and select a discussion category.");publication={value,number,category,title};try{localStorage.setItem(JSON.stringify(['kivi-post-destination',provider,host,targetRepository]),JSON.stringify({type:saved.threadType,destination:value,number:Number.isSafeInteger(number)?number:0}));}catch{}}
        const target=scope(saved.anchor.file);
        await request("comment-save",{comment:saved,...(editor.updatedAt?{expectedUpdatedAt:editor.updatedAt}:{})});
        rememberSavedNote(saved,target);editor=saved;editorBaseline=JSON.stringify(KiCadReviewComments.validateComment(saved));await refreshComments();options.onCommentsChanged?.();
        if(post)commentStatus('Sending comment…');
        if(!post||await publishNote(saved,$("postComment"),publication)){$("commentEditor").hidden=true;editor=null;showCommentTab("view");if(!post)commentStatus(fileStore?'Draft saved on this device.':remoteAvailable?`Saved locally only. Open this draft and choose Send to publish it to ${providerName}.`:"Annotation saved in the configured review store.");}
      }catch(error){if(error.name!=='AbortError')commentStatus(error.message,true);}finally{$("saveComment").disabled=$("postComment").disabled=false;}
    }
    for(const [id,icon,label]of [['pointComment','pin','Place comment point'],['areaComment','area','Draw comment area'],['captureComment','camera','Capture drawing area'],['saveComment','save',remoteAvailable||fileStore?'Save draft':'Save comment'],['cancelComment','close','Close composer'],['postComment','send','Send']]){
      const control=$(id);control.classList.toggle('composer-tool',true);control.classList.toggle('icon-only',true);control.setAttribute('data-icon',icon);control.textContent=label;control.title=label;control.setAttribute('aria-label',label);root.KiCadUIIcons?.decorate?.(control);
    }
    postButton.title='Send (Ctrl+Enter)';
    $('commentPublishSettings').hidden=!remoteAvailable&&!fileStore;
    $("editorThreadType").onchange=()=>{if(editor)editor.threadType=$("editorThreadType").value;$("githubCommentType").value=$("editorThreadType").value;chooseCommentType();setCommentCategory($("editorThreadType").value,false);colorCommentControls();};$("editorDestination").onchange=editorDestinationChanged;
    $("editorAccount").onclick=$("reviewSettings").onclick;
    $("editorLoadCategories").onclick=()=>loadDiscussionCategories('editor',true);
    $("editorPreview").onclick=()=>{try{$("editorMarkdown").textContent=KiCadReviewComments.toMarkdown((()=>{const note=editorNote();return collaboration?{...note,anchor:{...note.anchor,repository:collaboration.repository,ref:collaboration.ref,file:collaboration.prefix?collaboration.prefix+'/'+note.anchor.file:note.anchor.file,...(provider==='gitlab'?{provider,host}:{})}}:note;})()).replace(/<!--[\s\S]*?-->/g,"").trim();$("editorMarkdown").hidden=false;}catch(error){commentStatus(error.message,true);}};
    $("saveComment").onclick=()=>{sendOptions.open=false;return saveEditor();};$("postComment").onclick=fileStore?()=>saveEditor(true):reviewPost;
    $("commentText")?.addEventListener?.('keydown',event=>{if((event.ctrlKey||event.metaKey)&&event.key==='Enter'&&!event.shiftKey&&!event.altKey&&!event.isComposing){event.preventDefault();if(remoteAvailable)reviewPost();else void saveEditor(Boolean(fileStore));}});
    const download=(name,text)=>{const link=make("a");link.download=name;link.href=URL.createObjectURL(new Blob([text],{type:"application/json"}));link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);};
    $("exportComments").onclick=()=>{try{
      const annotations=KiCadReviewComments.mergeAnnotations(notes,sharedNotes);
      const sidecar=Boolean(root.KiCadLocalRuntime);
      const content=sidecar?KiCadReviewComments.serializeSidecar(annotations):KiCadReviewComments.exportComments(annotations);
      if(sidecar&&new TextEncoder().encode(content).length>4*1024*1024)throw Error("Review file exceeds 4 MiB.");
      engineeringExport(sidecar?".kicad-review.json":"kicad-review-comments.json",content,'application/json');
    }catch(error){commentStatus(error.message,true);}};
    $("importComments").onclick=()=>{if(commentingEnabled)$("commentFile").click();};
    $("commentFile").onchange=async()=>{
      if(!commentingEnabled)return;
      const file=$("commentFile").files?.[0];if(!file)return;let saved=0;
      try{
        const sidecar=file.name===".kicad-review.json";
        const limit=sidecar?4:1;if(file.size>limit*1024*1024)throw new Error("Comment import exceeds "+limit+" MiB.");
        const text=await file.text();
        const matching=note=>(note.anchor.provider||'github')===provider&&(provider!=='gitlab'||note.anchor.host===host)&&note.anchor.repository===repository&&note.anchor.ref===ref&&files.some(source=>source.path===note.anchor.file);
        const parsed=sidecar?KiCadReviewComments.parseSidecar(text):KiCadReviewComments.parseComments(text);
        const imported=sidecar?parsed.filter(matching):parsed;
        if(sidecar?(parsed.length&&!imported.length):parsed.some(note=>!matching(note)))throw new Error("These comments belong to another repository, revision, or drawing.");
        for(const note of imported){await request("comment-save",{comment:note});saved++;}await refreshComments();if(saved)options.onCommentsChanged?.();commentStatus(`Imported ${saved} comments.`);
      }catch(error){await refreshComments();if(saved)options.onCommentsChanged?.();commentStatus(`${error.message}${saved?` ${saved} comments were saved before the error.`:""}`,true);}finally{$("commentFile").value="";}
    };
    function managementScope(){return JSON.stringify([provider,host,repository,ref,rootFile,...(variant==='default'?[]:[variant])]);}
    function openBomManager(){
      if(!root.KiCadBomManager){notice('BoM manager could not load.');return;}
      $('androidToolsSheet')?.close?.();
      if(bomManager?.open){bomManager.focus?.();return;}
      let manager;const onLocate=object=>{pinnedNets.clear();pinnedClasses.clear();highlightObjects=[];selectObject(object,true,true);highlightObjects=[object];updateHighlights();};
      let onEdit,onExport;try{if(root.top.KiCadAndroidPartEditor?.canEdit(root.top.KiCadAndroidProject))onEdit=object=>root.top.KiCadAndroidPartEditor.open(object);if((root.top.AndroidKiCad||root.top.KiViewIOS)?.exportText)onExport=(name,text,mime)=>{if(new TextEncoder().encode(text).length>4*1024*1024)throw Error('BoM export exceeds 4 MiB; narrow the filters.');(root.top.AndroidKiCad||root.top.KiViewIOS).exportText(name,text,mime.split(';')[0]);};}catch{}
      manager=root.KiCadBomManager.open({objects,modal:false,selectedId:selected?.id,scope:managementScope(),variants:model.variants,variant,onComment:commentingEnabled?(object,field,value,references)=>{manager?.close();commentOnField('bom',field,value,object,references);}:undefined,onVariant:id=>{manager?.close();$('variantSelect').value=id;$('variantSelect').onchange();openBomManager();},storage:root.localStorage,onLocate,...(onEdit?{onEdit}:{}),...(onExport?{onExport}:{})});
      bomManager=manager;manager.addEventListener('close',()=>{if(bomManager===manager)bomManager=null;},{once:true});
    }
    function openReviewHandoff(){
      if(!root.KiCadReviewHandoff){notice('Review transfer could not load.');return;}
      $('androidToolsSheet')?.close?.();const api=root.KiCadReviewHandoff;
      const metadataScope=id=>api.bomScope(scope(rootFile),id),storageKey=id=>'kicad-bom-manager:v1:'+metadataScope(id);
      const getTarget=id=>{if(scene)throw Error('Switch to the 2D drawing before importing a view.');return {scope:scope(rootFile),bomScope:metadataScope(id),activeFile:currentFile(),config};};
      api.open({getFiles:()=>files,getTarget,onExport:engineeringExport,getState:async()=>{
        const savedNotes=commentingEnabled?await request('comment-list',scope()):[],parts=root.KiCadBomManager.validateMetadata(root.localStorage.getItem(storageKey(variant))||JSON.stringify({version:1,scope:metadataScope(variant),parts:{}}),metadataScope(variant));
        const kind=$('rulerKind').value==='angle'?'angle':'distance',ruler=measureMode&&measurePoints.length===(kind==='angle'?3:2)?{kind,points:measurePoints.map(p=>({x:p.x,y:p.y}))}:null;
        return {scope:scope(rootFile),variant,config,bom:{scope:metadataScope(variant),parts},comments:savedNotes,view:{file:currentFile(),camera:root.KiCadViewState.read(getCanvas()?.viewport?.camera),selection:selectedNet?{kind:'net',netCode:String(selectedNet.code)}:selected?.uuid?{kind:selected.kind,uuid:selected.uuid}:null,ruler}};
      },onApply:async prepared=>{
        const {data}=prepared,key=storageKey(data.variant),previous=root.localStorage.getItem(key),previousConfig=chrome.storage?.local?(await chrome.storage.local.get(variantKey))[variantKey]:undefined,old=root.KiCadBomManager.validateMetadata(previous||JSON.stringify({version:1,scope:metadataScope(data.variant),parts:{}}),metadataScope(data.variant));
        const merged=Object.create(null);for(const [id,part]of Object.entries(prepared.parts))merged[id]={...part};for(const [id,part]of Object.entries(old)){merged[id]??={};for(const [field,value]of Object.entries(part))if(value!=='')merged[id][field]=value;}
        const incoming=[];let skipped=0;
        if(commentingEnabled)for(const file of new Set(prepared.comments.map(n=>n.anchor.file))){const existing=await request('comment-list',scope(file)),ids=new Set(existing.map(n=>n.id));const additions=prepared.comments.filter(n=>n.anchor.file===file&&!ids.has(n.id));skipped+=prepared.comments.filter(n=>n.anchor.file===file&&ids.has(n.id)).length;if(existing.length+additions.length>100)throw Error('Import would exceed 100 notes on '+file+'. Existing review was retained.');incoming.push(...additions);}
        try{root.localStorage.setItem(key,root.KiCadBomManager.metadataJSON(metadataScope(data.variant),merged));if(chrome.storage?.local)await chrome.storage.local.set({[variantKey]:prepared.config});}catch(error){try{if(previous===null)root.localStorage.removeItem(key);else root.localStorage.setItem(key,previous);if(chrome.storage?.local){if(previousConfig===undefined&&chrome.storage.local.remove)await chrome.storage.local.remove(variantKey);else await chrome.storage.local.set({[variantKey]:previousConfig??null});}}catch{}throw Error('Review storage failed: '+error.message);}
        installConfig(prepared.config);selectAssemblyVariant(data.variant,true);
        let saved=0;try{for(const note of incoming){await request('comment-save',{comment:note});saved++;}}catch(error){await refreshComments();if(saved)options.onCommentsChanged?.();throw Error(`${saved} notes and assembly metadata imported before the save failed: ${error.message}. Retry retains existing IDs.`);}
        root.KiCadViewState.apply(getCanvas()?.viewport?.camera,data.view.camera);getCanvas()?.draw();refreshNets();
        const pick=data.view.selection;if(pick?.netCode){const net=netModel.nets.find(n=>n.path===currentFile()&&String(n.code)===pick.netCode);if(net)selectNet(net,false,false);}else if(pick?.uuid){const matches=objects.filter(o=>o.path===currentFile()&&o.uuid===pick.uuid&&o.kind===pick.kind);if(matches.length===1)selectObject(matches[0],false,false);}
        if(data.view.ruler){measureMode=true;measurePoints=data.view.ruler.points;$('rulerKind').value=data.view.ruler.kind;measurePreview=rulerSnap=boardMeasure=null;$('rulerControls').hidden=false;$('measureButton').setAttribute('aria-pressed','true');getCanvas()?.canvas.classList?.toggle('ruler-mode',true);}else {measureMode=false;measurePoints=[];measurePreview=rulerSnap=boardMeasure=null;$('rulerControls').hidden=true;$('measureButton').setAttribute('aria-pressed','false');getCanvas()?.canvas.classList?.toggle('ruler-mode',false);}
        await refreshComments();if(saved)options.onCommentsChanged?.();draw();return `Imported ${saved} notes · ${skipped} existing note IDs retained · assembly fields merged · view restored. No issue or discussion was posted.`;
      }});
    }
    let schematicSourcePromise=null;
    async function schematicMatches(object,hostNode){
      if(!hostNode){hostNode=make('dialog');hostNode.className='bom-manager';hostNode.append(dismissHeading(make('h2','Schematic matches'),button('Close',()=>hostNode.close()),'Close schematic matches'));hostNode.addEventListener('close',()=>hostNode.remove());document.body.append(hostNode);hostNode.showModal();}
      const message=make('p','Loading saved schematic matches…');hostNode.append(message);
      try{
        if(!schematicSourcePromise)schematicSourcePromise=(async()=>{const inventory=await request('drawing-files',{repository,ref,file:rootFile});const paths=[...new Set((inventory.files||[]).map(f=>typeof f==='string'?f:f.path).filter(p=>/\.(?:kicad_sch|sch|schdoc)$/i.test(p)))];if(paths.length>64)throw Error('Schematic matching is limited to 64 source files; open a smaller project.');let bytes=0;const sources=[];for(const path of paths){const loaded=files.find(f=>f.path===path),content=loaded?.content??(await request('project-file',{repository,ref,file:path})).content;if(typeof content!=='string')throw Error('Schematic source unavailable: '+path);const size=new TextEncoder().encode(content).length;if(size>8*1024*1024||(bytes+=size)>32*1024*1024)throw Error('Schematic matching exceeds its 8 MiB/file or 32 MiB/project budget.');sources.push({path,content});}return KiCadDesignModel.buildProject(sources).objects;})().catch(e=>{schematicSourcePromise=null;throw e;});
        const linked=root.KiCadComponentLinks.matches(object,await schematicSourcePromise);message.textContent=linked.matches.length?`${linked.matches.length} schematic matches (${linked.method}${linked.ambiguous?' · choose the correct sheet/unit':''}).`:'No saved schematic match. Import the corresponding schematic sources.';
        for(const target of linked.matches){const b=button(`${target.reference} · ${target.path} · unit ${target.properties?.Unit||'1'}`,()=>{for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();const focus={x:target.position?.x,y:target.position?.y,uuid:target.uuid};try{if(root.top.KiCadAndroid){root.top.KiCadAndroid.openDrawing(target.path,focus);return;}}catch{}if(root.KiCadVSCodeContext){request('open-project-drawing',{repository,ref,file:target.path});return;}const q=new URLSearchParams({repository,ref,file:target.path,...providerContext,...(Number.isFinite(focus.x)&&Number.isFinite(focus.y)?{focusX:focus.x,focusY:focus.y}:{}),...(focus.uuid?{focusUuid:focus.uuid}:{})});root.open(chrome.runtime.getURL('schematic-viewer.html')+'?'+q,'_blank','noopener');});hostNode.append(b);}
      }catch(error){message.textContent=error.message;}
    }
    function engineeringExport(name,text,mime){let native;try{native=root.top.AndroidKiCad||root.top.KiViewIOS;}catch{}if(native?.exportText){if(new TextEncoder().encode(text).length>4*1024*1024)throw Error('Export exceeds 4 MiB.');native.exportText(name,text,mime.split(';')[0]);return true;}const payload=typeof text==='string'&&/^text\/csv\b/i.test(mime)&&!text.startsWith('\uFEFF')?'\uFEFF'+text:text;const a=make('a');a.href=URL.createObjectURL(new Blob([payload],{type:mime}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}
    const revisionScope=()=>({repository,provider,host,file:currentFile()});
    let hasDashboardHeader=false;try{hasDashboardHeader=root.parent!==root&&Boolean(root.parent.document.getElementById('workspaceTabs'));}catch{}
    if(!hasDashboardHeader&&!root.KiCadAndroidRuntime&&!root.KiCadVSCodeContext&&['chrome-extension:','moz-extension:'].includes(root.location?.protocol)){const home=button('Projects',()=>{
      const url=root.KiCadProjectLaunch?.repositoryProjectsURL({repository,ref,file:rootFile,...providerContext},p=>chrome.runtime.getURL(p));
      root.open(url||chrome.runtime.getURL('dashboard.html'),'_blank','noopener');
    });home.id='openProjectDashboard';home.setAttribute('data-icon','dashboard');home.setAttribute('aria-label','Projects in this repository');home.title='Projects in this repository';document.querySelector('#frameControls .frame-actions').prepend(home);}
    const nativeGit=Boolean(root.KiCadVSCodeContext?.canOpenHistorical&&!root.KiCadAndroidRuntime);
    async function openCommit(sha){
      if(!root.KiCadRevisionActions?.validSHA(sha))throw Error('Choose a saved commit.');
      if(nativeGit)return request('repository-open-file',{repository,ref,file:currentFile(),path:currentFile(),sha});
      if(root.KiCadAndroidRuntime){const api=provider==='gitlab'?root.top.KiCadAndroidGitLab:root.top.KiCadAndroidGitHub;await api.openProject({repository,host,ref:sha});const active=root.top.KiCadAndroidProject,identity=active?.remote||active?.github;if(!identity||identity.sha!==sha||identity.repository?.toLowerCase()!==repository.toLowerCase()||(identity.provider||'github')!==provider||(provider==='gitlab'&&new URL(identity.host).origin!==host))throw Error('The selected commit did not finish opening. No download or copy was created.');return;}
      return request('open-viewer-window',{repository,ref:sha,file:currentFile()});
    }
    async function compareCommit(sha){
      if(nativeGit)return request('repository-compare-current',{repository,ref,file:currentFile(),path:currentFile(),sha});
      let current=ref;if(!root.KiCadRevisionActions.validSHA(current)){const result=await request('revision-resolve',{repository,ref,file:currentFile()});current=result.sha;}
      const query=root.KiCadRevisionActions.comparisonQuery(revisionScope(),sha,current);
      if(root.KiCadAndroidRuntime){root.top.KiCadAndroid.openComparison(currentFile(),sha,current);return;}
      root.open(chrome.runtime.getURL('browser-viewer.html')+'?'+query,'_blank','noopener');
    }
    async function downloadCommit(sha){
      if(nativeGit)return request('repository-export-revision',{repository,ref,file:currentFile(),path:currentFile(),sha,copy:false});
      if(root.KiCadAndroidRuntime){await openCommit(sha);root.top.KiCadAndroidUI.downloadProject();return;}
      const link=make('a');link.href=root.KiCadRevisionActions.archiveURL(revisionScope(),sha);link.rel='noopener noreferrer';link.target='_blank';document.body.append(link);link.click();link.remove();
    }
    async function copyCommit(sha){
      if(nativeGit)return request('repository-export-revision',{repository,ref,file:currentFile(),path:currentFile(),sha,copy:true});
      if(root.KiCadAndroidRuntime){await openCommit(sha);await root.top.KiCadAndroidLibrary.saveCurrent(true);return;}
      const dialog=make('dialog');dialog.className='bom-manager revision-action-dialog';dialog.setAttribute('aria-label','Make a local project copy');
      const title=make('h2','Make a local copy'),text=make('p','Download the complete repository at '+sha.slice(0,12)+', extract it into a new folder, then open that folder in the local viewer. The source repository stays unchanged. Private projects may require sign-in at the provider.'),close=button('Close',()=>dialog.close());
      const download=button('Download copy ZIP',()=>{downloadCommit(sha).catch(error=>{text.textContent=error.message;});}),open=button('Open local workspace',()=>{root.open(chrome.runtime.getURL('local-viewer.html'),'_blank','noopener');});
      dialog.append(dismissHeading(title,close,'Close local copy'),text,download,open);dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.addEventListener('click',event=>{if(event.target===dialog)dialog.close();});document.body.append(dialog);dialog.addEventListener('keydown',event=>{if(event.key==='Escape')event.stopPropagation();});dialog.showModal();
    }
    function forkCommit(sha){
      const dialog=make('dialog');dialog.className='bom-manager revision-action-dialog';dialog.setAttribute('aria-label','Fork from selected commit');
      const sourceRepository=collaboration?.repository||repository;const title=make('h2','Fork from selected commit'),description=make('p',sourceRepository+' · '+sha.slice(0,12)+' → a new fork with a branch pinned to this exact commit. The source repository is unchanged.'),status=make('p');status.setAttribute('role','status');
      const field=(label,value,placeholder)=>{const row=make('label',label),input=make('input');input.value=value;input.placeholder=placeholder;input.maxLength=200;row.append(input);dialog.append(row);return input;};dialog.append(description);
      const destination=field(provider==='gitlab'?'Destination namespace ID (optional)':'Destination organization (optional)','','Your account when empty'),name=field('New repository name',sourceRepository.split('/').at(-1)+'-review','Repository name'),branch=field('Branch at selected commit','review/'+sha.slice(0,12),'Branch name');
      const close=button('Cancel',()=>dialog.close()),create=button('Create remote fork',async()=>{create.disabled=true;close.disabled=true;status.textContent='Creating fork and selected-commit branch…';try{
        const forkRef=root.KiCadAndroidRuntime?(root.top.KiCadAndroidProject?.remote?.sha||root.top.KiCadAndroidProject?.github?.sha||ref):ref;const result=await request('repository-fork-revision',{repository,ref:forkRef,file:currentFile(),path:currentFile(),sha,destinationNamespace:destination.value.trim(),name:name.value.trim(),branch:branch.value.trim(),confirmed:true});
        status.textContent=result.message||(result.partial?'Fork created, but the selected-commit branch needs attention.':'Fork and selected-commit branch created.');
        if(result.url){const url=new URL(result.url);if(url.protocol==='https:'&&url.origin===host&&!url.username&&!url.password){const link=make('a','Open fork');link.href=url.href;link.target='_blank';link.rel='noopener noreferrer';status.append(make('br'),link);}}
        close.disabled=false;
      }catch(error){status.textContent=error.message;create.disabled=false;close.disabled=false;}});
      dialog.addEventListener('cancel',event=>{if(close.disabled)event.preventDefault();});dialog.insertBefore(dismissHeading(title,close,'Close fork dialog'),description);dialog.append(status,create);dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.addEventListener('click',event=>{if(event.target===dialog&&!create.disabled)dialog.close();});document.body.append(dialog);dialog.addEventListener('keydown',event=>{if(event.key==='Escape')event.stopPropagation();});dialog.showModal();destination.focus();
    }
    const repositoryButton=button('Repository',()=>{if(!root.KiCadRepositoryExplorer)return;root.KiCadRepositoryExplorer.open({repository,ref,file:currentFile(),provider,host,local:Boolean(!root.KiCadAndroidOnline&&(root.KiCadVSCodeContext||root.KiCadLocalRuntime)),canOpenHistorical:Boolean(root.KiCadVSCodeContext?.canOpenHistorical||remoteAvailable),onOpenRevision:openCommit,onCompareCurrent:compareCommit,onDownloadRevision:downloadCommit,onCopyRevision:copyCommit,...(remoteAvailable?{onForkRevision:forkCommit}:{}),request,canOpenFile:path=>root.KiCadVSCodeContext&&!root.KiCadAndroidRuntime?true:root.KiCadAndroidRuntime||root.KiCadLocalRuntime?files.some(f=>f.path===path):/\.kicad_(sch|pcb|pro)$/i.test(path),onOpenFile:async(path,sha)=>{if(root.KiCadVSCodeContext?.canOpenHistorical&&sha){await request('repository-open-file',{repository,ref,file:currentFile(),path,sha});return;}if(root.KiCadAndroidRuntime&&sha){await openCommit(sha);root.top.KiCadAndroid.openDrawing(path);return;}await request(root.KiCadVSCodeContext&&!root.KiCadAndroidRuntime?(/\.(?:kicad_(?:sch|pcb)|sch)$/i.test(path)?'open-project-drawing':'open-project-file'):'open-viewer-window',{repository,ref:sha||ref,file:path});}});});repositoryButton.id='openRepositoryExplorer';repositoryButton.setAttribute('data-icon','repository');repositoryButton.className='icon-only';repositoryButton.setAttribute('aria-label','Repository files and commit history');repositoryButton.title='Repository tree, branches and commit graph';repositoryButton.disabled=!root.KiCadRepositoryExplorer;$('drawingTools').append(repositoryButton);
    let reportsDialog=null;
    const simulationProbeButton=button('Stop simulation probes',unlinkSimulation);
    simulationProbeButton.id='simulationProbeStatus';simulationProbeButton.title='Stop simulation hover probes';simulationProbeButton.hidden=true;
    $('frameControls').append(simulationProbeButton);
    resizeCleanups.push(()=>{reportsDialog?.close?.();simulationHoverView?.dispose();simulationProbeButton.remove();});
    const reportsButton=button('Simulation results',()=>{
      if(reportsDialog?.open)return;
      $('androidToolsSheet')?.close?.();
      reportsDialog=root.KiCadSimulationResults.openLibrary({
        document,storage:root.localStorage,
        loadInventory:()=>request('project-inventory',{repository,ref,file:currentFile(),analysisOnly:true}),
        classify:path=>root.KiCadAnalysisData.family(path),
        loadPreview:root.KiCadVSCodeContext?undefined:async(path,snapshot)=>{
          const result=await request('project-file',{repository,ref:snapshot||ref,file:path,previewOnly:true},{quiet:true});
          return root.KiCadSimulationResults.preview(path,root.KiCadAnalysisData.projectContent(result));
        },
        openLocal:!root.KiCadVSCodeContext&&!root.KiCadAndroidRuntime&&typeof root.open==='function'?()=>root.open(root.chrome.runtime.getURL('analysis-viewer.html'),'_blank','noopener'):undefined,
        openReport:(path,snapshot,resultView)=>root.KiCadEngineeringLauncher.open('analysis-viewer.html',{repository,ref:snapshot||ref,file:path,drawingFile:currentFile(),...providerContext,...(resultView?{resultView}:{})}),
        linkReport:bindSimulation,locateSignal:selectSavedSignal,
        openFastDrop:pcb?()=>$('openFastPI')?.click():undefined
      });
    });
    reportsButton.id='openSavedReports';reportsButton.setAttribute('data-icon','analytics');reportsButton.setAttribute('aria-label','Simulation results');reportsButton.title='Browse saved simulation results';reportsButton.className='icon-only';reportsButton.disabled=!root.KiCadEngineeringLauncher||!root.KiCadSimulationResults?.openLibrary;$('drawingTools').append(reportsButton);
    const testpointButton=button('Testpoints & nets',()=>{$('androidToolsSheet')?.close?.();refreshNets();let table;table=root.KiCadTestpointTools.open({sourceKind:pcb?'footprint':'symbol',model:{objects,nets:netModel.nets,designs:options.getDesigns?.()},onExport:content=>engineeringExport('testpoint-summary.csv',content,'text/csv;charset=utf-8'),onLocate:row=>{table.close();const object=objects.find(o=>o.id===row.objectId&&o.path===row.path);if(object)selectObject(object,true,true);if(row.position)focus(row.position);},onSchematic:row=>{const object=objects.find(o=>o.id===row.objectId&&o.path===row.path);if(object)schematicMatches(object);}});});testpointButton.id='openTestpoints';
    const highlightTestpoints=button('Highlight testpoints',()=>{
      refreshNets();const found=testpointsForPath(currentFile());
      if(!testpointHighlight&&!found.length){notice('No saved testpoints found on this drawing.');return;}
      testpointHighlight=!testpointHighlight;updateHighlights();renderObjects();
      if(testpointHighlight){const count=Math.min(200,found.length),nets=new Set(found.slice(0,200).flatMap(object=>netsForObject(object).map(net=>net.id)));notice(`${count} testpoint${count===1?'':'s'} highlighted on this drawing · linked to ${nets.size} saved net${nets.size===1?'':'s'}${found.length>200?' · first 200 of '+found.length:''}.`);}
      else notice('Testpoint highlighting off. Existing selections retained.');
    });highlightTestpoints.id='highlightTestpoints';highlightTestpoints.className='icon-only';highlightTestpoints.setAttribute('data-icon','pin');highlightTestpoints.setAttribute('aria-label','Highlight testpoints');highlightTestpoints.setAttribute('aria-pressed','false');highlightTestpoints.title='Highlight testpoints on this drawing';highlightTestpoints.disabled=!root.KiCadTestpointTools?.classify;
    const filterTestpoints=button('Testpoints',()=>{$('androidToolsSheet')?.close?.();$('objectFilter').value='testpoints';$('allSheets').checked=false;$('partSearch').value='';renderObjects();navigate('parts');$('partSearch').focus();});filterTestpoints.id='filterTestpoints';filterTestpoints.setAttribute('data-icon','search');filterTestpoints.setAttribute('aria-label','Filter to testpoints');filterTestpoints.title='Show testpoints on this drawing, then search by reference, value or net';filterTestpoints.disabled=!root.KiCadTestpointTools?.classify;$('partsPane').insertBefore(filterTestpoints,$('objectFilter'));
    const photoButton=button('Photo & AR review',()=>{refreshNets();root.KiCadPhotoReview.open({objects,files,variants:model.variants.map(v=>({...v,objects:KiCadDesignModel.applyVariant(model,v.id)})),selectedVariant:variant,onDiscussion:({report,capture,path})=>editComment({id:crypto.randomUUID(),createdAt:new Date().toISOString(),threadType:'discussion',text:report.markdown+'\n\nAttached: compressed top/bottom contact sheet. Export the JSON log separately for complete evidence.',severity:'info',tags:['assembly-inspection'],capture,anchor:{...anchor(null,null),file:path,uuid:null,reference:null,position:null,area:null,kind:'drawing'}}),scope:JSON.stringify([provider,host,repository,ref]),testpoints:root.KiCadTestpointTools.summarize({objects,nets:netModel.nets,designs:options.getDesigns?.()}).rows,onLocate:object=>selectObject(object,true,true),onSchematic:schematicMatches,onExport:engineeringExport});});photoButton.id='openPhotoReview';photoButton.disabled=!pcb;
    const engineeringButton=button('Engineering tools',()=>{$('androidToolsSheet')?.close?.();root.KiCadEngineeringLauncher?.openMenu({repository,ref,file:currentFile(),provider,host});});engineeringButton.id='openEngineeringTools';engineeringButton.setAttribute('data-icon','gear');engineeringButton.className='icon-only';engineeringButton.title='Open drawing and document tools';engineeringButton.disabled=!root.KiCadEngineeringLauncher;
    const handoffButton=button('Transfer review',openReviewHandoff);handoffButton.id='openReviewHandoff';handoffButton.setAttribute('data-icon','send');handoffButton.className='icon-only';handoffButton.title='Transfer verified review state between app and extension';handoffButton.disabled=!root.KiCadReviewHandoff;$('drawingTools').append(engineeringButton,handoffButton);
    testpointButton.title='Testpoints: filter saved nets and locate connected parts';testpointButton.setAttribute('aria-label','Testpoints and connected nets');testpointButton.setAttribute('data-icon','inspect');testpointButton.className='icon-only';testpointButton.disabled=!root.KiCadTestpointTools;
    let drawingDownloadDialog=null,downloadModule=null,downloadDisposed=false,exportSettings=null;
    resizeCleanups.push(()=>{downloadDisposed=true;drawingDownloadDialog?.close();drawingDownloadDialog=null;});
    async function openDrawingDownload(){
      if(drawingDownloadDialog?.open)return;
      $('androidToolsSheet')?.close?.();
      try{
        if(!root.KiCadProjectDownload){downloadModule??=import(chrome.runtime.getURL('project-download.js')).catch(error=>{downloadModule=null;throw error;});await downloadModule;}
        if(downloadDisposed||drawingDownloadDialog?.open)return;
        const common=options.sharedExportCache?.(rootFile);
        drawingDownloadDialog=root.KiCadProjectDownload.open({request,scope:{repository,ref,file:currentFile(),...providerContext},remote:remoteAvailable,rootFile,
          cachedFiles:async()=>[...(await common?.files||[]),...(exportSettings?[exportSettings]:[]),...files],
          cachedInventory:()=>exportInventory||common?.inventory,
          getCanvas,captureViewport:()=>root.KiCadReviewTools.currentViewportImage(getCanvas(),{host:$('drawingHost'),scene}),bomSource:()=>({objects,kind:pcb?'footprint':'symbol',file:rootFile,metadata:inlineMetadata.enabled?root.KiCadBomManager?.draftParts?.(root.localStorage,managementScope()):undefined}),focus:()=>downloadDrawingButton.focus()});
      }catch(error){notice(error.message);}
    }
    fastPISession=pcb?root.KiCadFastPIWorkspace?.mount({files,currentFile,getCanvas,getScene:()=>scene,getNets:()=>netModel.nets,getSelectedNet:()=>selectedNet}):null;
    if(pcb&&root.KiCadTraceImpedancePanel){
      traceImpedancePane=make('section');
      traceImpedancePane.id='traceImpedancePane';traceImpedancePane.hidden=true;
      traceImpedancePane.setAttribute('aria-label','Trace impedance & delay');
      $('designInspector').append(traceImpedancePane);
      const traceButton=button('Trace impedance',()=>openTraceImpedance());
      traceButton.id='openTraceImpedance';traceButton.title='Estimate impedance, skew and delay from saved copper';
      traceButton.setAttribute('data-icon','calculator');
      $('frameControls').append(traceButton);
      resizeCleanups.push(()=>{traceImpedanceView?.dispose();traceImpedancePane.remove();traceImpedanceSource=null;});
    }
    let fastSIView=null,fastSIHost=null,fastSIFollowTimer=0;
    function fastSIVisible(){
      return Boolean(fastSIView&&fastSIHost&&fastSIHost.isConnected&&!fastSIHost.hidden&&!fastSIHost.closest?.('[hidden]')&&rightDockApi?.isOpen?.());
    }
    function scheduleFastSIFollow(netName){
      clearTimeout(fastSIFollowTimer);
      fastSIFollowTimer=setTimeout(()=>{
        fastSIFollowTimer=0;
        if(fastSIVisible()&&netName)fastSIView.followNet(netName);
      },180);
    }
    function closeFastSI(){clearTimeout(fastSIFollowTimer);fastSIFollowTimer=0;fastSIView?.dispose?.();fastSIView=null;fastSIHost=null;}
    function openFastSI(host){
      try{
        const path=currentFile(),file=files.find(entry=>entry.path===path);
        if(!pcb||!file)throw Error('Fast Interference Check needs a PCB layout or 3D board.');
        if(!root.KiCadFastSIPanel||!root.KiCadFastSI)throw Error('Fast Interference Check is unavailable in this viewer.');
        if(host)fastSIHost=host;
        if(traceImpedanceSource?.path!==path||traceImpedanceSource.content!==file.content){
          const ast=root.KiCadDesignDiff.parse(file.content,{compactCopper:true});
          const design=getCanvas()?.design;
          const routeIndex=root.KiCadTraceImpedance?.createRouteIndex?.(ast,design?.path===path?design:undefined);
          traceImpedanceSource={path,content:file.content,ast,trackNames:new Map(),routeIndex};
        }
        const initialNet=highlightedNets()[0]?.name||selectedNet?.name||'';
        if(fastSIView){
          if(initialNet)fastSIView.followNet(initialNet);
          return;
        }
        let siPulseRaf=0,siPulseGroup=null;
        function stopSIPulse(){if(siPulseRaf){cancelAnimationFrame(siPulseRaf);siPulseRaf=0;}if(siPulseGroup){siPulseGroup.remove();siPulseGroup=null;}}
        function pulseSINet(netName){
          safeRun('Fast SI hover highlight',()=>{
            scene?.setPulsingNet?.(netName||null);
            stopSIPulse();
            if(!netName||scene)return;
            const targetOverlay=getOverlayEl();
            const canvas=getCanvas?.();
            if(!targetOverlay||!canvas)return;
            const matching=(netModel?.nets||[]).filter(n=>n.path===path&&n.name===netName);
            if(!matching.length)return;
            const origin=screen({x:0,y:0}),sx=screen({x:1,y:0}),sy=screen({x:0,y:1});
            if(!origin||!sx||!sy)return;
            const tf='matrix('+[sx.x-origin.x,sx.y-origin.y,sy.x-origin.x,sy.y-origin.y,origin.x,origin.y].join(' ')+')';
            const g=svg('g',{class:'kicad-net-pulse-overlay',transform:tf,'pointer-events':'none'});
            const col=root.KiCadSheetHierarchyLinks?.netColor?.(netName,true)||'#ff7b7b';
            for(const net of matching){
              for(const p of net.primitives||[]){
                if(p.hole||p.frame)continue;
                if(p.kind==='track'&&p.points?.length>=2){
                  g.append(svg('path',{d:'M'+p.points.map(q=>q.x+' '+q.y).join('L'),fill:'none',stroke:col,'stroke-width':Math.max(0.32,(p.width||0.25)*1.7),'stroke-linecap':'round','stroke-linejoin':'round'}));
                }else if((p.kind==='pad'||p.kind==='via')&&Number.isFinite(p.x)&&Number.isFinite(p.y)){
                  g.append(svg('circle',{cx:p.x,cy:p.y,r:Math.max(0.35,(p.r||0.4)*1.35),fill:col}));
                }else if(p.kind==='zone'&&p.points?.length>=3){
                  g.append(svg('path',{d:'M'+p.points.map(q=>q.x+' '+q.y).join('L')+'Z',fill:col,'fill-opacity':'0.55',stroke:col,'stroke-width':'0.2'}));
                }
              }
            }
            if(!g.childNodes.length)return;
            targetOverlay.append(g);
            siPulseGroup=g;
            const tick=now=>{
              if(!siPulseGroup){stopSIPulse();return;}
              siPulseGroup.setAttribute('opacity',(0.2+0.72*(0.5+0.5*Math.sin(now*0.006))).toFixed(3));
              siPulseRaf=requestAnimationFrame(tick);
            };
            siPulseRaf=requestAnimationFrame(tick);
          });
        }
        fastSIView=root.KiCadFastSIPanel.open(document,{
          host,
          ast:traceImpedanceSource.ast,
          initialNet,
          findPartner:name=>pairForNet(netModel.nets.find(net=>net.kind==='pcb'&&net.path===path&&net.name===name))?.name,
          tuningProfile:name=>root.KiCadProjectSearch?.netTuningProfile?.(name,classConfig||savedTuningConfig),
          onOverlay:route=>setTraceResistance(route,path),
          onClearOverlay:()=>{stopSIPulse();scene?.setPulsingNet?.(null);setTraceResistance(null,path);},
          onHoverNet:pulseSINet,
          onFocusHotspot:({x,y,layer,net})=>{
            if(!Number.isFinite(x)||!Number.isFinite(y))return;
            if(net)pulseSINet(net);
            if(scene)scene.focusPosition({x,y},{bounds:{w:12,h:12},layer});
            else focus({x,y});
          }
        });
      }catch(error){if(host)host.replaceChildren(make('p',error.message));else notice(error.message);}
    }
    function openFastPI(host){
      try{
        if(!fastPISession)throw Error('Fast DC drop needs a PCB layout.');
        fastPISession.open(host);
      }catch(error){if(host)host.replaceChildren(make('p',error.message));else notice(error.message);}
    }
    const fastPIButton=button('Fast DC drop',()=>{if(rightDockApi)rightDockApi.activate('power');else openFastPI();});fastPIButton.id='openFastPI';fastPIButton.title='Experimental DC copper screening with two picked contacts';fastPIButton.setAttribute('data-icon','fast-pi');fastPIButton.disabled=!root.KiCadFastPIWorkspace;$('drawingTools').append(fastPIButton);
    let draftsmanSession=null;
    async function openWorkspaceSearchResult(result){if(result?.kind==='command'&&result.action==='sheet-tree'){if(pcb)throw Error('Open the schematic to use its sheet browser.');$('showSheetTree')?.click();return;}
      if(!result||!root.KiCadWorkspaceSearch.safePath(result.path))throw Error('Invalid search location.');
      if(result.kind==='draft'){
        const source={provider:repository==='local/workspace'?'local':provider,host,repository,ref},document=root.KiCadDraftsmanModel.validate(result.document,source),paths=Object.keys(document.source.hashes||{});
        if(!paths.length)throw Error('This PrintView document has no saved-source fingerprints.');
        const sourceFiles=[];let bytes=0;
        for(const path of paths){let file=files.find(file=>file.path===path);if(!file){const loaded=await request('project-file',{repository,ref,file:path});file={path,content:loaded.content};}if(typeof file.content!=='string'||file.content.length>8*1024*1024)throw Error('Draft source exceeds the 8 MiB per-file budget.');bytes+=new TextEncoder().encode(file.content).length;if(bytes>96*1024*1024)throw Error('Draft sources exceed the 96 MiB project budget.');sourceFiles.push(file);}
        draftsmanSession?.close();draftsmanSession=await root.KiCadDraftsmanWorkspace.open({source,files:sourceFiles,currentFile:currentFile(),getDesigns:()=>options.getDesigns?.()||new Map(),getCanvas,objects:model.objects,request,initialDocument:document,onClose:()=>{draftsmanSession=null;}});return;
      }
      if(result.kind==='report'&&!/\.(?:kicad_pro|prjpcb)$/i.test(result.path)){await root.KiCadEngineeringLauncher.open('analysis-viewer.html',{repository,ref,file:result.path,...providerContext});return;}
      if(!/\.(?:kicad_(?:sch|pcb)|sch|schdoc|pcbdoc)$/i.test(result.path)){await request('open-project-overview',{repository,ref,file:result.path});return;}
      if(/\.(?:kicad_pcb|pcbdoc)$/i.test(result.path)!==pcb||!files.some(file=>file.path===result.path)){
        if(root.KiCadVSCodeContext||root.KiCadAndroidRuntime||root.KiCadLocalRuntime){await request(root.KiCadVSCodeContext?'open-project-drawing':'open-viewer-window',{repository,ref,file:result.path,searchResult:Object.fromEntries(['kind','path','id','uuid','reference','position','netName','view'].filter(key=>result[key]!==undefined).map(key=>[key,result[key]]))});return;}
        const query=new URLSearchParams({repository,ref,file:result.path,...providerContext});if(result.uuid)query.set('focusUuid',result.uuid);if(result.netName)query.set('focusNet',result.netName);if(Number.isFinite(result.position?.x)&&Number.isFinite(result.position?.y)){query.set('focusX',result.position.x);query.set('focusY',result.position.y);}if(result.view==='3d')query.set('view','3d');root.open(chrome.runtime.getURL(/\.(?:kicad_pcb|pcbdoc)$/i.test(result.path)?'pcb-viewer.html':'schematic-viewer.html')+'?'+query,'_blank','noopener');return;
      }
      if(result.path!==currentFile())followSheet(result.path);
      const matches=objects.filter(o=>o.path===result.path&&(result.uuid?o.uuid===result.uuid:result.id&&o.id===result.id));
      const object=matches.length===1?matches[0]:matches.find(o=>o.id===result.id);
      if(object)selectSearchObject(object,false,undefined,true);else if(result.netName)focusSignalNet(result.netName);else if([result.position?.x,result.position?.y].every(n=>Number.isFinite(n)&&Math.abs(n)<=1e6))focus(result.position);
      if(result.view==='3d'&&pcb&&!scene&&!$('mode3d').disabled)$('mode3d').click();
    }

    const downloadDrawingButton=button('Download',openDrawingDownload);downloadDrawingButton.id='downloadDrawing';downloadDrawingButton.title='Download project, selected files, interactive PDF or PNG';downloadDrawingButton.setAttribute('aria-label','Download project or drawing');downloadDrawingButton.setAttribute('aria-haspopup','dialog');downloadDrawingButton.setAttribute('data-icon','download');downloadDrawingButton.className='icon-only';$('drawingTools').append(downloadDrawingButton);
    if(!pcb){
      selectAreaButton=button('Select',()=>setBoxSelectMode(!boxSelectMode));
      selectAreaButton.id='selectAreaButton';selectAreaButton.title='Box-select schematic parts and wires to highlight or copy';selectAreaButton.setAttribute('aria-pressed','false');
      const copySchematicButton=button('Copy schematic',()=>copyCurrentSchematicOrSelection());
      copySchematicButton.id='copySchematicButton';copySchematicButton.title='Copy selected schematic circuit or entire sheet as KiCad S-expression';
      boardSideToggle=button('T/B',async()=>{
        showBoardSides=!showBoardSides;
        boardSideToggle.setAttribute('aria-pressed',String(showBoardSides));
        if(showBoardSides){
          const map=await ensureBoardPartSides();
          if(!map.byRef.size&&!map.byUuid.size)notice('No paired PCB footprints found for Top/Bottom indicators.');
          else notice(`Showing board side indicators (${map.byRef.size} parts: Top red T, Bottom blue B).`);
        }
        draw();
      });
      boardSideToggle.id='boardSideToggle';
      boardSideToggle.replaceChildren(make('span','T'),make('span','/'),make('span','B'));
      boardSideToggle.setAttribute('aria-label','Toggle top and bottom board side badges');
      boardSideToggle.title='Toggle Top (red T) / Bottom (blue B) board side badges on schematic parts';
      boardSideToggle.setAttribute('aria-pressed','false');
      $('drawingTools').append(selectAreaButton,copySchematicButton,boardSideToggle);
    }
    let annotateOverlay=null,annotateButton=null;
    if(root.KiCadAnnotateOverlay&&$('drawingHost')){
      annotateButton=button('Annotate',()=>{
        if(scene){notice('Switch to 2D Schematic or Layout to use Annotate.');return;}
        if(commentMode)setCommentMode(null);
        if(measureMode)$('measureButton').click();
        if(boxSelectMode)setBoxSelectMode(false);
        annotateOverlay?.toggle();
      });
      annotateButton.id='annotateButton';
      const annotateTitle='Annotate drawing with arrows, boxes, circles, pen & text (A)';
      annotateButton.title=annotateTitle;
      annotateButton.setAttribute('aria-pressed','false');
      // Branch names and local comparison refs can be reused for different content.
      const annotationKeys=new Map();
      function annotationKey(){
        const path=currentFile()||rootFile;
        const file=files.find(f=>f.path===path);
        if(annotationKeys.has(file))return annotationKeys.get(file);
        const text=file?.content||'';
        let a=2166136261,b=5381;
        for(let i=0;i<text.length;i++){
          const c=text.charCodeAt(i);
          a=Math.imul(a^c,16777619);
          b=Math.imul(b,33)^c;
        }
        const key=JSON.stringify([provider,host,repository,file?.snapshotRef||ref,path,text.length,a,b]);
        if(file)annotationKeys.set(file,key);
        return key;
      }
      annotateOverlay=root.KiCadAnnotateOverlay.mount({
        document,
        host:$('drawingHost'),
        getFileKey:annotationKey,
        worldToScreen:p=>screen(p),
        screenToWorld:p=>getCanvas()?.viewport?.camera?.screen_to_world?.(p),
        is3D:()=>Boolean(scene),
        onStatus:msg=>notice(msg),
        onChange:({count,active})=>{
          annotateButton.setAttribute('aria-pressed',String(active));
          const caption=count>0?`Annotate (${count})`:'Annotate';
          if(root.KiCadUIIcons?.label)root.KiCadUIIcons.label(annotateButton,caption);
          else annotateButton.textContent=caption;
          annotateButton.title=count>0?`${annotateTitle} - ${count} mark${count===1?'':'s'}`:annotateTitle;
          annotateButton.setAttribute('aria-label',annotateButton.title);
        },
        onCapture:async annotationLayer=>{
          const {canvas}=await root.KiCadReviewTools.currentViewportImage(getCanvas(),{host:$('drawingHost'),annotationLayer});
          return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('Could not encode the annotated PNG.')),'image/png'));
        },
        onComment:commentingEnabled&&!options.bomCompanion?async annotationLayer=>{
          if(reviewPanesHidden())throw Error('Show the review panes before attaching a screenshot.');
          const draft=editor,ticket=pasteGeneration,file=currentFile(),thread=loadedThread;
          if(pasteBusy||$('saveComment').disabled)throw Error('Wait for the current comment operation to finish.');
          if(draft?.anchor.file&&draft.anchor.file!==file)throw Error('Save or close the draft on the other drawing first.');
          if((draft?.capture||draft?.attachments?.length)&&!root.confirm('Replace the image in your draft with this annotated view?'))return false;
          const {canvas}=await root.KiCadReviewTools.currentViewportImage(getCanvas(),{host:$('drawingHost'),annotationLayer});
          if(reviewStatesDisposed||scene||!annotateOverlay?.isActive()||file!==currentFile()||editor!==draft||ticket!==pasteGeneration||thread!==loadedThread||$('saveComment').disabled)return false;
          const capture=root.KiCadCommentCompose.normalizeImage(canvas);
          if(!draft){
            editComment(null,anchor(null,null,false),{forceNewThread:true});
            if(!editor)return false;
            if(remoteAvailable){
              inlineDestinationSelect.value=thread?.kind==='discussion'?(provider==='gitlab'?'issue-discussion':'existing-discussion'):thread?'existing-issue':'issue';
              inlineDestinationSelect.onchange();
              if(thread){inlineThreadNumber.value=String(thread.number);inlineThreadNumber.oninput();}
            }
          }else inspector('comments','add');
          editor.capture=capture;
          delete editor.attachments;
          capturePreview();
          refreshEditorMetadata();
          composeBox.focus();
          return true;
        }:null
      });
      $('drawingTools').append(annotateButton);
      resizeCleanups.push(()=>{annotateOverlay?.dispose?.();annotateOverlay=null;});
    }
    const bomManagerButton=button('Assembly',openBomManager);bomManagerButton.id='openBomManager';bomManagerButton.title='BoM and assembly: quantities, variants and unfinished parts';bomManagerButton.setAttribute('aria-label','Open BoM and assembly');bomManagerButton.setAttribute('data-icon','assembly');bomManagerButton.className='icon-only';bomManagerButton.disabled=!root.KiCadBomManager;
    // Core bench actions stay one click away. Camera inspection is secondary.
    $('drawingTools').insertBefore(bomManagerButton,$('drawingTools').firstChild);$('drawingTools').insertBefore(testpointButton,bomManagerButton.nextSibling);$('drawingTools').insertBefore(highlightTestpoints,testpointButton.nextSibling);
    const inspectionTools=make('details');inspectionTools.id='assemblyInspectionTools';inspectionTools.append(make('summary','Photo inspection'),photoButton);$('bomPane').insertBefore(inspectionTools,$('bomSummary'));
    $("exportBom").onclick=()=>{if(!root.KiCadBomAnalytics)return;const csv=root.KiCadBomAnalytics.csv(root.KiCadBomAnalytics.bom(objects,$("bomAllSheets").checked?null:currentFile()));const url=URL.createObjectURL(new Blob([csv.startsWith("\uFEFF")?csv:"\uFEFF"+csv],{type:"text/csv;charset=utf-8"}));const a=make("a");a.href=url;a.download="kicad-review-bom.csv";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
    for(const id of ["bomAllSheets","bomDnpOnly","bomSearch"])$(id).oninput=()=>renderBom(true);
    function populationNotice(){const count=objects.filter(o=>o.path===currentFile()&&["symbol","footprint"].includes(o.kind)&&o.populated===false).length;$("selectionStatus").textContent=dnpHighlight?`${count} DNP / DNI components in the selected assembly${count>1000?" · first 1,000 markers shown":""}. Saved design remains unchanged.`:"DNP / DNI highlighting off.";}
    function populationHighlight(on){dnpHighlight=Boolean(on);$("highlightDnp").checked=dnpHighlight;updateHighlights();draw();populationNotice();}
    $("highlightDnp").onchange=()=>populationHighlight($("highlightDnp").checked);
    if($("populationHighlight")){$("populationHighlight").hidden=false;$("populationHighlight").disabled=Boolean(scene);$("populationHighlight").onclick=()=>populationHighlight(!dnpHighlight);}
    $("variantSelect").onchange=()=>selectAssemblyVariant($("variantSelect").value,true);
    $("measureButton").onclick=()=>{attach?.hideMagnifier?.();if(scene?.setMeasurementMode){const active=!scene.measurementState().mode;scene.setMeasurementMode(active);$("measureButton").setAttribute("aria-pressed",String(active));return;}if(commentMode)setCommentMode(null);measureMode=!measureMode;measurePoints=[];measurePreview=rulerSnap=boardMeasure=null;$("rulerControls").hidden=!measureMode;getCanvas()?.canvas.classList?.toggle("ruler-mode",measureMode);$("measureBoard").hidden=!pcb;if(measureMode)getCanvas().gridPitch=Number($("rulerPitch").value)||1;$("measureButton").setAttribute("aria-pressed",String(measureMode));$("measurementStatus").textContent=measureMode?($('rulerKind').value==='angle'?'Click first arm endpoint, vertex, then second arm endpoint.':'Click a start point, move to preview, then click to finish.'):"";draw();};
    $('rulerKind').onchange=()=>{measurePoints=[];measurePreview=rulerSnap=boardMeasure=null;$('measurementStatus').textContent=$('rulerKind').value==='angle'?'Click first arm endpoint, vertex, then second arm endpoint.':'Click a start point';draw();};
    $('clearRuler').onclick=()=>{attach?.hideMagnifier?.();measurePoints=[];measurePreview=rulerSnap=boardMeasure=null;$('measurementStatus').textContent='Click a start point';$('rulerSnapStatus').textContent='Click a start point';draw();};
    rulerFilter.onchange=()=>{attach?.hideMagnifier?.();measurePreview=rulerSnap=null;draw();};magnifierToggle.onchange=()=>{if(!magnifierToggle.checked)attach?.hideMagnifier?.();};
    $('rulerSnap').onchange=()=>{measurePreview=rulerSnap=null;draw();};$('rulerPitch').onchange=()=>{const pitch=Number($('rulerPitch').value);if(!Number.isFinite(pitch)||pitch<.001||pitch>100){$('rulerSnapStatus').textContent='Grid spacing must be 0.001-100 mm';return;}getCanvas().gridPitch=pitch;measurePreview=rulerSnap=null;getCanvas().draw();};
    $('measureBoard').onclick=()=>{$('rulerKind').value='distance';const extent=KiCadReviewTools.boardExtents(getCanvas()?.design?.primitives,KiCadOwnedCanvas.arcThrough);if(!extent){$('measurementStatus').textContent='No saved Edge.Cuts geometry to measure';return;}boardMeasure=extent;measurePoints=[{x:extent.x,y:extent.y},{x:extent.x+extent.width,y:extent.y+extent.height}];measurePreview=rulerSnap=null;rememberMeasurement('board');draw();$('rulerSnapStatus').textContent='Saved outline bounding extents (not DRC validation)';};
    function openSelectedDatasheet(){
      let part=selected;if(part?.kind==='pad')part=objects.find(o=>o.path===part.path&&o.id===part.parentId)||part;
      const raw=Object.entries(part?.properties||{}).find(([key])=>key.toLowerCase()==='datasheet')?.[1];
      let url;try{url=new URL(String(raw||''));}catch{}if(!url||!['https:','http:'].includes(url.protocol)||url.username||url.password){notice('Select a component with an HTTP or HTTPS datasheet link.');return false;}
      const link=make('a');link.href=url.href;link.target='_blank';link.rel='noopener noreferrer';document.body.append(link);link.click();link.remove();return true;
    }
    function rotateDrawing(direction){const canvas=getCanvas();if(scene)scene.rotate?.(direction*15);else canvas?.rotateDegrees?.(direction*15);}
    function openSelectedProbe(){const rows=root.KiCadNetQuickView?.occurrences?.(probeEntries())||[];if(rows.length===1)return netQuickView?.openProbe(rows[0],{mode:scene?'3d':pcb?'layout':'schematic'});if(!netQuickView?.open())notice('Select a saved part, pin or net first.');}
    for(const [id,label,icon,direction]of [['rotateViewCCW','Rotate view counterclockwise 15° (Shift+R)','rotate-ccw',-1],['rotateViewCW','Rotate view clockwise 15° (R)','rotate-cw',1]]){const control=button(label,()=>rotateDrawing(direction));control.id=id;control.className='icon-only';control.title=label;control.setAttribute('aria-label',label);control.setAttribute('data-icon',icon);$('drawingTools').append(control);root.KiCadUIIcons?.decorate?.(control);}
    const reviewKeydown=event=>{
      if(event.key==='Escape'&&traceImpedanceView?.cancelPick()){event.preventDefault();return;}
      if(event.defaultPrevented||event.repeat||event.isComposing||event.composedPath().some(node=>node?.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(node?.tagName||'')))return;
      if(event.key==='Escape'){if(annotateOverlay?.isActive?.()){event.preventDefault();annotateOverlay.setActive(false);return;}if(boxSelectMode){event.preventDefault();setBoxSelectMode(false);return;}if(!extraControls.hidden){event.preventDefault();dismissViewOptions(true);return;}if(navigationHelp?.isOpen()){event.preventDefault();navigationHelp.close();return;}if(scene?.measurementState?.().mode)scene.setMeasurementMode(false);$('objectMenu').hidden=true;extraControls.hidden=companionChooser.hidden=true;controlsButton.setAttribute('aria-expanded','false');document.body?.classList?.remove('drawing-focused');try{root.parent?.postMessage({type:'kicad-review:focus',focused:false},location.origin);}catch{}focusCaption('Focus view');if(commentMode)setCommentMode(null);if(selectedNet||pinnedNets.size||pinnedClasses.size||highlightObjects.length||testpointHighlight)clearHighlights();if(measureMode)$('measureButton').click();return;}
      if(event.ctrlKey&&event.shiftKey&&event.key.toLowerCase()==='f'&&!event.altKey&&!event.metaKey){event.preventDefault();const focused=document.body?.classList?.toggle('drawing-focused');focusCaption(focused?'Restore controls':'Focus view');try{root.parent?.postMessage({type:'kicad-review:focus',focused:Boolean(focused)},location.origin);}catch{}if(!rightDockApi){showNavigator(false);hideInspector();}return;}
      if(event.altKey&&!event.ctrlKey&&!event.metaKey&&!pcb&&!scene&&['ArrowLeft','ArrowRight','Home'].includes(event.key)){event.preventDefault();if(event.key==='Home')homeSheet();else historySheet(event.key==='ArrowLeft'?-1:1);return;}
      if(event.altKey&&event.key==='ArrowUp'&&!event.ctrlKey&&!event.metaKey&&!pcb&&!scene){event.preventDefault();parentSheet();return;}
      if((event.ctrlKey||event.metaKey)&&!event.altKey&&!event.shiftKey&&event.key.toLowerCase()==='c'&&!(root.getSelection?.()?.toString?.())){event.preventDefault();if(highlightObjects.length>1||highlightedNets().length)copySelectedCircuit();else if(selected)copySelectedPart(selected);return;}
      if(event.ctrlKey||event.altKey||event.metaKey)return;
      const key=event.key.toLowerCase();
      if(scene&&['x','y','z'].includes(key)){event.preventDefault();scene.setView?.(({x:event.shiftKey?'left':'right',y:event.shiftKey?'front':'back',z:event.shiftKey?'bottom':'top'})[key]);}
      else if(key==='f'&&!event.shiftKey){event.preventDefault();if(scene)scene.flip?.();else $('flipButton').click();}
      else if(key==='d'){event.preventDefault();openSelectedDatasheet();}
      else if(key==='p'){event.preventDefault();openSelectedProbe();}
      else if(key==='r'){event.preventDefault();rotateDrawing(event.shiftKey?-1:1);}
      else if(key==='e'){event.preventDefault();if(scene){properties();inspector('properties',undefined,true);}else inspectPointer();}
      else if(key==='/'){event.preventDefault();searchInput.focus();}
      else if(!pcb&&!scene&&(key==='~'||event.shiftKey&&(key==='`'||event.code==='Backquote'))){event.preventDefault();if(!highlightedNets().length&&!pinnedNets.size)highlightPointerNet();root.KiCadSheetOverview?.openNetMap?.();}
      else if(key==='h'||key==='`'||key==='~'||event.code==='Backquote'){event.preventDefault();highlightPointerNet(key==='h'&&event.shiftKey||$('multiHighlight').checked);}
      else if(key==='a'&&!event.shiftKey&&!scene&&annotateOverlay){event.preventDefault();annotateButton?.click();}
      else if(key==='c'&&commentingEnabled&&!reviewPanesHidden()){event.preventDefault();const item=selected||(!scene?objectAt(pointerWorld):null);editComment(null,item?anchor(item.position,item):!scene&&pointerWorld?anchor(pointerWorld,null):null);}
      else if(key==='m'&&(pcb||event.shiftKey||!root.KiCadSheetOverview)&&(!scene||scene.setMeasurementMode)){event.preventDefault();$('measureButton').click();}
      else if(event.key==='Enter'&&!measureMode&&!commentMode&&!scene&&event.target===getCanvas()?.canvas&&getCanvas()?.selected?.links?.length===1){event.preventDefault();followTextLink(getCanvas().selected.links[0]);}
      else if(event.key==='Enter'&&!pcb&&!scene&&selected?.kind==='sheet'&&!event.composedPath().some(node=>/^(BUTTON|A)$/.test(node?.tagName||''))){event.preventDefault();openSubsheet();}
      else if(event.key===' '&&!scene&&event.target===getCanvas()?.canvas&&pointerWorld){event.preventDefault();focus(pointerWorld);}
      else if(event.key==='?'){event.preventDefault();navigationHelp?.toggle();}
    };
    addEventListener('keydown',reviewKeydown);
    const dismissWorkspacePopups=event=>{
      const raw=event?.target,target=raw&&typeof raw.nodeType==='number'?raw:null;
      if(!target||!$("objectMenu").contains(target))$("objectMenu").hidden=true;
      if(!target||(!extraControls.contains(target)&&!controlsButton.contains(target)))dismissViewOptions();
      if(!searchPopup.hidden&&(!target||(!searchBox.contains(target)&&!searchPopup.contains(target))))closeSearch();
      if(!inlineMentions.hidden&&(!target||(!inlineMentions.contains(target)&&target!==$('commentText'))))closeInlineMentions();
    };
    addEventListener("pointerdown",dismissWorkspacePopups,true);
    root.addEventListener?.("kicad:outside-dismiss",dismissWorkspacePopups);
    resizeCleanups.push(()=>{removeEventListener("pointerdown",dismissWorkspacePopups,true);root.removeEventListener?.("kicad:outside-dismiss",dismissWorkspacePopups);});
    // A pane can become narrow after pairing, focusing or resizing the popup.
    const narrowPanels = matchMedia("(max-width:1000px)");
    const keepDrawingVisible = layoutSidebars;
    narrowPanels.addEventListener?.("change", keepDrawingVisible);
    if(root.KiCadReviewNavigation&&root.KiCadProjectSearch&&root.KiCadRuleReports)navigation=root.KiCadReviewNavigation.mount({
      repository,ref,rootFile,request,getFiles:()=>files,getObjects:()=>objects,getNets:()=>netModel.nets,currentFile,
      onSearchResults:renderUniversalSearch,is3D:()=>Boolean(scene),redraw:draw,showRules:showRuleWindow,onRuleReportLoaded:result=>{if(!result?.automatic){reportSources.open=false;showRuleWindow();}},onRuleSummaryChange:summary=>{ruleReportSummary=summary;syncRuleMarkers();},selectSearchObject,highlightSearchObjects,
      isHighlighted:o=>o.kind==='net'?highlightedNets().some(n=>n.path===o.path&&n.name===o.netName):o.kind==='netclass'?pinnedClasses.has(JSON.stringify([o.path,o.className])):highlightObjects.some(item=>item.id===o.id)||(testpointHighlight&&o.path===currentFile()&&testpointsForPath(o.path).slice(0,200).some(item=>item.id===o.id)),setMultiHighlight:on=>{if(!on){const keep=selectedNet||highlightedNets()[0]||netHighlightSources()[0];pinnedNets.clear();pinnedClasses.clear();followedNet=null;selectedNet=keep?.path===currentFile()?keep:null;if(keep&&!selectedNet)pinnedNets.set(keep.id,keep);highlightObjects=keep?[]:highlightObjects.slice(0,1);activeConnection=null;connectionCursor=-1;updateHighlights();renderObjects();emitHighlightGroup();renderNets();renderNetClasses();navigation?.renderSearch();}},
      setNetClasses:config=>{classConfig=config;if(activeHoverNet)renderNetHover(...activeHoverNet);traceImpedanceView?.refreshProfiles();pinnedClasses.clear();renderNetClasses();applyNetColors();updateNetColorToggle();updateHighlights();},
      followSheet,
      locateRule:target=>{if(!files.some(f=>f.path===target.file)){notice('Open the drawing associated with the report item first.');return false;}if(/\.(?:kicad_pcb|pcbdoc)$/i.test(target.file)!==pcb){notice('Open the matching drawing viewer to navigate this report item.');return false;}if(scene){notice('Rule arrows are available in 2D.');return false;}if(root.innerWidth<720||root.innerWidth<900&&root.innerHeight<500){ruleWindow.hidden=true;ruleButton.setAttribute('aria-expanded','false');}if(target.file!==currentFile())openSheet(target.file,target.position);else focus(target.position);return true;}
    });
    void navigation?.discoverReports?.();
    const copyDrawingText=()=>{const canvas=getCanvas(),lines=(canvas?.primitives||[]).filter(p=>p.type==='text'&&!p.hidden&&(!p.layer||!canvas.visibleLayers||canvas.visibleLayers.has(p.layer))).slice(0,5000).map(p=>canvas.drawingText?.(p)??String(p.text||'')).filter(Boolean);root.dispatchEvent?.(new CustomEvent('kicad:drawing-text-result',{detail:{text:lines.join('\n').slice(0,262144)}}));};
    root.addEventListener?.('kicad:request-drawing-text',copyDrawingText);resizeCleanups.push(()=>root.removeEventListener?.('kicad:request-drawing-text',copyDrawingText));
    const netColorSelect=$('netHighlightColor');
    if(netColorSelect){
      netColorSelect.value=netHighlightColor;
      highlightColorControl.hidden=!pcb;
      netColorSelect.onchange=()=>{netHighlightColor=netColorSelect.value==='layer'?'layer':'accent';try{root.localStorage?.setItem(netHighlightColorKey,netHighlightColor);}catch{}netQuickView?.setHighlightMode?.();updateHighlights();};
      const receiveNetColor=event=>{if(event.key!==netHighlightColorKey)return;netHighlightColor=event.newValue==='layer'?'layer':'accent';netColorSelect.value=netHighlightColor;netQuickView?.setHighlightMode?.();updateHighlights();};
      root.addEventListener?.('storage',receiveNetColor);resizeCleanups.push(()=>root.removeEventListener?.('storage',receiveNetColor));
    }
    $('highlightControls').hidden=false;$('clearHighlights').onclick=clearHighlights;
    const probeModels=new WeakMap(),probeAnchorCache=new WeakMap();
    function probeNets(entry){
      if(Array.isArray(entry.nets))return entry.nets;if(Array.isArray(entry.netModel?.nets))return entry.netModel.nets;
      let cached=probeModels.get(entry.design);if(!cached||cached.path!==entry.path){cached={path:entry.path,nets:root.KiCadNetModel.build(files.filter(f=>f.path===entry.path),new Map([[entry.path,entry.design]])).nets};probeModels.set(entry.design,cached);}return cached.nets;
    }
    function probeCanonical(choice,path,instanceId){
      if(choice.kind==='net'){const qualifiedNetName=root.KiCadPairedReview?.qualifiedNetName?.(choice.net,choice.objects||objects);return {kind:'net',path,netName:choice.net.name,...(qualifiedNetName?{qualifiedNetName}:{})};}
      const part=root.KiCadPairedReview?.partSelection?.(choice.object,{instancePath:instanceId})||partSelection(choice.object);if(!part)return null;
      if(choice.kind==='part')return part;
      return {kind:'pin',path,reference:choice.object.reference,ownerUuid:choice.object.uuid,pinNumber:String(choice.pinNumber),...(choice.primitive?.uuid?{uuid:choice.primitive.uuid}:{}),...(part.symbolUuid?{symbolUuid:part.symbolUuid}:{}),...(part.tstampPath?{tstampPath:part.tstampPath}:{}),...(part.rootUuid?{rootUuid:part.rootUuid}:{})};
    }
    function resolveProbeSelection(entry,primitive,filter='all'){
      if(!entry?.design?.primitives?.includes(primitive))return null;
      if(filter==='object'){
        if(['pin','pad','pin-marker','pin-number','pin-name'].includes(primitive.kind))return resolveProbeSelection(entry,primitive,'pin');
        if(!primitive.uuid||primitive.hidden||primitive.hole||primitive.frame)return null;
        const canonical={kind:'object',path:entry.path,uuid:primitive.uuid};if(!root.KiCadPairedReview?.validSelection(canonical))return null;
        return {kind:'object',canonical,primitive,primitives:entry.design.primitives.filter(p=>p.uuid===primitive.uuid&&!p.hidden&&!p.hole&&!p.frame),uuid:primitive.uuid};
      }
      const sourceObjects=entry.objects||objects,nets=probeNets(entry),index=touchNetIndex(nets,entry.path),modes=filter==='all'?(['pad','pin','pin-marker','pin-number','pin-name'].includes(primitive.kind)?['pin','part','net']:['part','net']):[filter];
      for(const mode of modes){const choices=selectionCandidates([primitive],index,sourceObjects,entry.path,mode);if(choices.length>1)return {error:'This saved geometry has ambiguous '+mode+' identity.'};if(!choices.length)continue;
        const choice={...choices[0],objects:sourceObjects},canonical=probeCanonical(choice,entry.path,entry.nativePath||options.getSheetInstance?.(entry.path));if(!root.KiCadPairedReview?.validSelection(canonical))return {error:'This selection has no unambiguous saved identity.'};
        const live=entry.design.primitives,owner=choice.object?.uuid,primitives=choice.kind==='net'?choice.net.primitives.filter(p=>live.includes(p)):live.filter(p=>(owner?p.uuid===owner||p.ownerUuid===owner:p.reference&&p.reference===choice.object?.reference)&&(choice.kind!=='pin'||String(p.pinNumber??p.name??'')===String(choice.pinNumber)&&['pad','pin','pin-marker','pin-number','pin-name'].includes(p.kind)));
        return {...choice,canonical,primitive,primitives:primitives.length?primitives:[primitive],...(choice.net?{group:choice.net,netName:choice.net.name}:{}),reference:choice.object?.reference,uuid:primitive.uuid,pinNumber:choice.pinNumber};
      }return null;
    }
    function probeEntries(){
      const graph=overviewConnectivity(),designs=options.getDesigns?.()||new Map([[currentFile(),getCanvas()?.design]]),chosen=highlightedNets(),entries=[],placements=sheetOverviewEntries(model.sheets.filter(s=>s.kind==='schematic'),objects.filter(o=>o.kind==='sheet')).flatMap(e=>e.placements||[]);
      for(const [path,design]of designs){if(!design)continue;const picked=[...highlightObjects,...(!selectedPin&&selected?[selected]:[])].filter(o=>o.path===path&&['symbol','footprint'].includes(o.kind)),matches=graph?.matches?.filter(m=>m.net.path===path)||[],matching=chosen.filter(n=>n.path===path);if(!picked.length&&!matches.length&&!matching.length&&selectedPin?.path!==path)continue;const base={path,label:path,design,objects},local=probeNets(base),groups=[];
        for(const object of new Map(picked.map(o=>[o.id,o])).values()){const primitives=design.primitives.filter(p=>object.uuid?p.uuid===object.uuid||p.ownerUuid===object.uuid:objects.filter(o=>o.path===path&&o.reference===object.reference&&!o.parentId).length===1&&p.reference===object.reference);if(primitives.length)groups.push({id:'part:'+object.id,kind:'part',name:object.reference,primitives,canonical:probeCanonical({kind:'part',object},path),selection:{kind:'part',object,primitives,canonical:probeCanonical({kind:'part',object},path)}});}
        if(selectedPin?.path===path){const primitives=selectedPin.primitives.filter(p=>design.primitives.includes(p));if(primitives.length){const {primitives:ignored,...canonical}=selectedPin;groups.push({id:'pin:'+selectedPin.ownerUuid+':'+selectedPin.pinNumber,kind:'pin',name:selectedPin.reference+'.'+selectedPin.pinNumber,primitives,canonical,selection:{kind:'pin',primitives,canonical}});}}
        if(matches.length){const byInstance=new Map();for(const match of matches){if(!byInstance.has(match.instanceId))byInstance.set(match.instanceId,[]);byInstance.get(match.instanceId).push(match.net);}for(const [instanceId,nets]of byInstance)entries.push({...base,nets:local,instanceId,nativePath:placements.find(p=>p.id===instanceId)?.nativePath,instanceLabel:placements.find(p=>p.id===instanceId)?.label||path,groups:[...groups,...local.filter(n=>nets.some(m=>m.id===n.id)).map(net=>({...net,kind:'net',canonical:probeCanonical({kind:'net',net},path,instanceId),selection:{kind:'net',net,group:net,primitives:net.primitives,canonical:probeCanonical({kind:'net',net},path,instanceId)}}))]});}
        else {groups.push(...local.filter(n=>matching.some(m=>m.id===n.id)).map(net=>({...net,kind:'net',canonical:probeCanonical({kind:'net',net},path),selection:{kind:'net',net,group:net,primitives:net.primitives,canonical:probeCanonical({kind:'net',net},path)}})));if(groups.length)entries.push({...base,nets:local,groups});}
      }return entries;
    }
    function probeParentNet(entry,selection){
      const canonical=selection?.canonical;if(canonical?.kind!=='net')return null;
      const local=netModel.nets.filter(n=>n.path===currentFile()),source=selection.net||selection.group;
      if(entry.path===currentFile()){const match=local.filter(n=>n.id===source?.id);if(match.length===1)return match[0];}
      const api=root.KiCadPairedReview,combined=[...new Map([...objects,...(selection.objects||entry.objects||[])].map(o=>[JSON.stringify([o.kind,o.path,o.uuid||o.id]),o])).values()],named=api?.relatedNet?.(local,combined,canonical,currentFile());
      return named?.net||api?.relatedNetByTerminals?.(local,combined,canonical,source,{instancePath:entry.nativePath||options.getSheetInstance?.(entry.path)})?.net||null;
    }
    function applyProbeSelection(entry,selection){return withCrossSelection(()=>applyProbeSelectionState(entry,selection));}
    function applyProbeSelectionState(entry,selection){
      const canonical=selection?.canonical;if(!root.KiCadPairedReview?.validSelection(canonical))return;
      if(selection.kind==='net'){const mapped=probeParentNet(entry,selection);if(mapped){selectNet(mapped,false,false,false,false,entry.instanceId||null);return;}}
      if(entry.path===currentFile()&&entry.design===getCanvas()?.design){
        if(selection.kind==='net'){const net=netModel.nets.find(n=>n.path===entry.path&&n.id===selection.net?.id);if(net){selectNet(net,false,false,false,false,entry.instanceId||null);return;}}
        if(selection.kind==='part'&&objects.includes(selection.object)){selectObject(selection.object,false,false,false,false,true,false);publishSelection(canonical);return;}
        if(selection.kind==='pin'&&objects.includes(selection.object)){selectTerminal(selection.object,selection.pinNumber,selection.primitives,false,false);publishSelection(canonical);return;}
      }
      // Publishing alone reaches detached siblings, not this workspace. Resolve
      // the popup's saved identity against the main drawing before broadcasting.
      applyWindowSelection(canonical);publishSelection(canonical);
    }
    netQuickView=root.KiCadNetQuickView?.mount({holder:document.body,getEntries:probeEntries,getHighlightMode:()=>highlightMode,getNetHighlightColor:()=>netHighlightColor,getLabelVisibility:()=>({showNumbers:getCanvas()?.showTerminalNumbers!==false,showNetNames:getCanvas()?.showNetNames===true}),resolveSelection:resolveProbeSelection,onSelect:applyProbeSelection,getSchematicRows:options.getSchematicProbeRows,
      resolveViews:async(row,selection,mode)=>{const current=selection||{kind:row.group.canonical?.kind,canonical:row.group.canonical,primitives:row.group.primitives};const resolved=await options.resolveProbeViews?.(row,current,mode);if(resolved)return resolved;const board=/\.(?:kicad_pcb|pcbdoc|alg|mcm|brd)$/i.test(row.entry.path);return (mode==='schematic'?!board:board)?row:[];},
      mount3D:async(holder,config)=>{const factory=options.mountProbe3D||(scene?.createProbeViewport?((host,value)=>{if(value.entry.path!==currentFile())throw Error('This board is not loaded in the active 3D scene.');return scene.createProbeViewport(host,{...value,selection:value.group});}):null);if(!factory)throw Error('3D probes are unavailable in this drawing host.');let filter='all';const viewport=await factory(holder,{...config,onSelect:(record,gesture={})=>{if(!record)return;const pickFilter=gesture.individual?'object':filter,entry=config.entry,nets=probeNets(entry),reference=record.reference||record.ref,pinNumber=record.pinNumber??(record.type==='Pad'?record.name:undefined),kind=record.kind||record.probeKind||(record.type==='Component'?'part':record.type==='Pad'?'pin':null);let selection;
        if(!gesture.individual&&(pickFilter==='net'||kind==='net'||!record.uuid&&!reference&&(record.net!==undefined||record.netName))){const matches=nets.filter(n=>(record.net!==undefined||record.netCode!==undefined)&&(String(n.code)===String(record.net??record.netCode)||n.name===String(record.net??record.netCode))||record.netName&&n.name===record.netName);if(matches.length===1){const net=matches[0];selection={kind:'net',net,group:net,netName:net.name,objects:entry.objects,primitives:net.primitives,canonical:probeCanonical({kind:'net',net,objects:entry.objects},entry.path)};}}
        else {const candidates=entry.design.primitives.filter(p=>pinNumber!==undefined?String(p.pinNumber??p.name??'')===String(pinNumber)&&(record.ownerUuid?p.ownerUuid===record.ownerUuid:record.uuid?p.uuid===record.uuid||p.ownerUuid===record.uuid:reference&&p.reference===reference):record.uuid?p.uuid===record.uuid||p.ownerUuid===record.uuid:reference&&p.reference===reference);if(candidates.length)selection=resolveProbeSelection(entry,candidates[0],gesture.individual?'object':pickFilter!=='all'?pickFilter:kind==='part'?'part':pinNumber!==undefined?'pin':'all');}
        if(selection)config.onSelect(selection);
      }});const setFilter=viewport.setSelectionFilter||viewport.setSelectionMode;viewport.setSelectionFilter=value=>{filter=['part','pin','net'].includes(value)?value:'all';setFilter?.call(viewport,filter);};return viewport;},
      getAnchor:(row,selection,targetRect)=>{
        const item=selection?.canonical||row.selection?.canonical||row.group?.canonical;
        if(scene){if(item?.kind==='net'){const mapped=probeParentNet(row.entry,selection||row.selection||{canonical:item,group:row.group});return mapped?scene.projectAnchor?.({net:mapped.name}):null;}return item?scene.projectAnchor?.(item.kind==='pin'?{reference:item.reference,pinNumber:item.pinNumber}:{reference:item.reference}):null;}
        const canvas=getCanvas(),rect=canvas?.canvas?.getBoundingClientRect?.(),live=canvas?.design?.primitives||[],key=selection||row.group,cached=probeAnchorCache.get(key);
        let entry=cached?.live===live&&cached.path===currentFile()&&cached.group===row.group?cached:null;
        if(!entry){
          const liveSet=new Set(live);let primitives=(selection?.primitives||[]).filter(p=>liveSet.has(p));
          if(!primitives.length)primitives=row.group.primitives.filter(p=>liveSet.has(p));
          // A cross-view row carries foreign coordinates. Resolve its saved
          // identity against this drawing rather than projecting foreign points.
          if(!primitives.length&&item?.reference){
            const owners=objects.filter(o=>o.path===currentFile()&&!o.parentId&&o.reference===item.reference);
            if(owners.length===1)primitives=live.filter(p=>(p.ownerUuid===owners[0].uuid||p.uuid===owners[0].uuid)&&(item.kind!=='pin'||String(p.pinNumber??p.name??'')===String(item.pinNumber)));
          }
          if(!primitives.length&&item?.kind==='net'){
            const net=probeParentNet(row.entry,selection||row.selection||{canonical:item,group:row.group});
            if(net)primitives=net.primitives.filter(p=>liveSet.has(p));
          }
          const kind=item?.kind||selection?.kind,bounds=root.KiCadOwnedCanvas.bounds(primitives);
          const fallback=bounds?{x:bounds.x+bounds.w/2,y:bounds.y+bounds.h/2}:null;
          const position=root.KiCadNetQuickView?.geometryAnchor?.(primitives,kind,fallback)||fallback;
          const candidates=root.KiCadNetQuickView?.geometryCandidates?.(primitives,kind,position)||[position].filter(Boolean);
          entry={live,path:currentFile(),position,candidates,primitives:new Set(primitives),group:row.group};
          probeAnchorCache.set(key,entry);
        }
        if(!entry.position||!rect)return null;
        const cam=canvas.viewport.camera,sx=rect.width>0&&cam.width>0?rect.width/cam.width:1,sy=rect.height>0&&cam.height>0?rect.height/cam.height:1;
        const toScreen=world=>{const p=cam.world_to_screen(world);if(!Number.isFinite(p?.x)||!Number.isFinite(p?.y))return null;const x=rect.left+p.x*sx,y=rect.top+p.y*sy;return{x,y,inCanvas:x>=rect.left+4&&x<=rect.left+rect.width-4&&y>=rect.top+4&&y<=rect.top+rect.height-4,underProbe:Boolean(targetRect&&x>=targetRect.left-2&&x<=targetRect.left+targetRect.width+2&&y>=targetRect.top-2&&y<=targetRect.top+targetRect.height+2)};};
        if(selected&&entry.primitives.has(selected)){const pt=selected.connectPoint||selected.padCenter||(Number.isFinite(selected.x)&&Number.isFinite(selected.y)?selected:selected.start||selected.points?.[0]);if(pt){const s=toScreen(pt);if(s?.inCanvas&&!s.underProbe)return{x:s.x,y:s.y};}}
        const targetX=targetRect?targetRect.left+targetRect.width/2:rect.left+rect.width/2,targetY=targetRect?targetRect.top+targetRect.height/2:rect.top+rect.height/2;
        let best=null,bestScore=Infinity;
        for(const candidate of entry.candidates){
          const s=toScreen(candidate.point||candidate);if(!s||!s.inCanvas)continue;
          const score=(s.underProbe?50000:0)+(candidate.priority||0)*600+Math.hypot(s.x-targetX,s.y-targetY);
          if(score<bestScore){bestScore=score;best=s;}
        }
        if(best)return{x:best.x,y:best.y};
        const fallbackScreen=toScreen(entry.position);
        return fallbackScreen?{x:fallbackScreen.x,y:fallbackScreen.y}:null;
      },
      onLocate:(entry,group)=>{const canonical=group.canonical;if(canonical?.kind==='part'||canonical?.kind==='pin'){const object=resolveObject(entry.objects||objects,entry.path,{...canonical,uuid:canonical.ownerUuid||canonical.uuid});if(object&&entry.path===currentFile()&&objects.includes(object)){if(canonical.kind==='pin')selectTerminal(object,canonical.pinNumber,group.primitives,true);else selectObject(object,false,true,false,false,false,false);}else if(root.KiCadPairedReview?.validSelection(canonical))publishSelection(canonical);return;}if(entry.path!==currentFile()&&files.some(f=>f.path===entry.path))openSheet(entry.path);const net=netModel.nets.find(n=>n.path===entry.path&&n.id===group.id);if(net)selectNet(net,!scene,false,false,false,entry.instanceId||null);else if(root.KiCadPairedReview?.validSelection(canonical))publishSelection(canonical);}});
    if(netQuickView){const quick=button('Probe views',()=>{if(!netQuickView.open())notice('Select a saved part, pin or net first. Probe views use saved drawing geometry.');});quick.id='netQuickViews';quick.setAttribute('data-icon','net-instances');$('frameControls').append(quick);resizeCleanups.push(()=>netQuickView.dispose());}
    const unselect=button('Unselect',clearSelection);unselect.id='unselect';unselect.setAttribute('aria-label','Unselect');unselect.title='Unselect objects; keep highlights';highlightMenuActions.insertBefore(unselect,$('clearHighlights'));
    function fitSelection(){
      if(root.KiCadSheetOverview?.isOpen?.())return Boolean(root.KiCadSheetOverview.fitHighlights?.());
      const path=currentFile(),nets=highlightedNets().filter(net=>net.path===path);
      const object=selected?.path===path?selected:null;
      let position=object?.position;
      if(!position)position=highlightObjects.find(o=>o.path===path&&o.position)?.position;
      if(!position)for(const net of nets){position=net.members?.find(member=>member.position)?.position;if(position)break;}
      const primitives=[...(getCanvas()?.netPrimitives||[])];
      if(!primitives.length&&!position)return false;
      const copper=primitives.filter(p=>!p.hole&&!p.hidden&&p.layer?.endsWith('.Cu'));
      const side=partBoardSide(object)||(copper.length&&copper.every(p=>p.layer==='B.Cu')?'back':copper.length&&copper.every(p=>p.layer==='F.Cu')?'front':undefined);
      return scene?focusSceneGeometry(primitives,position,!selectedPin&&object?object.reference:undefined,side):focusDrawingGeometry(primitives,position,side);
    }
    $('fitHighlights').onclick=fitSelection;
    $('previousConnection').onclick=()=>cycleConnection(-1);$('nextConnection').onclick=()=>cycleConnection(1);
    $('netClassSelect').onchange=renderNetClasses;
    if(!remoteAvailable){if(commentHelp)commentHelp.textContent=localCollaborationMessage;for(const id of ['reviewSettings','refreshCommentPolicy','refreshGitHub','loadCategories','discussionCategoryLabel','threadNumberLabel'])$(id).hidden=true;$('commentDestination').parentElement.hidden=true;}
    if(root.KiCadLocalRuntime){collaborationGroup.hidden=true;for(const id of ['githubPane','showGitHub'])$(id).hidden=true;$('postComment').hidden=!fileStore;}
    $('sheetBack').onclick=()=>historySheet(-1);$('sheetForward').onclick=()=>historySheet(1);$('sheetUp').onclick=parentSheet;$('sheetHome').onclick=homeSheet;
    $('highlightNetClass').onclick=()=>{const name=$('netClassSelect').value;if(!classOptionsCache?.names.has(name))return;const key=JSON.stringify([currentFile(),name]),existed=pinnedClasses.has(key);if(!$('multiHighlight').checked){pinnedNets.clear();pinnedClasses.clear();highlightObjects=[];selectedNet=null;}if(existed)pinnedClasses.delete(key);else if(pinnedClasses.size<64)pinnedClasses.set(key,{path:currentFile(),name});activeConnection=null;connectionCursor=-1;updateHighlights();renderNets();renderNetClasses();emitHighlightGroup();};
    root.KiCadUIIcons?.decorate();$("schematicLayersHint").hidden=pcb;navigate(pcb?"parts":"sheets",false);variants();
    const dockController={
      pcb,
      hasSheets:()=>effectiveSheetHierarchy().sheets.length>0,
      openFastPI,
      closeFastPI:()=>fastPISession?.close(),
      openFastSI,
      closeFastSI,
      isFastPIPicking:()=>fastPISession?.isPicking(),
      cancelTracePick:()=>traceImpedanceView?.cancelPick(),
      setRightDock(api){
        rightDockApi=api;
        if(api&&!commentsSidebar.classList.contains('compact-comments')){
          for(const name of hideTimers.keys())cancelAutoHide(name);
          commentsSidebar.classList.toggle('compact-comments',true);
          const filterLabel=(label,input)=>{const field=make('label',label);field.append(input);return field;};
          if(remoteAvailable&&provider!=='gitlab')catalogFilters.insertBefore(filterLabel('Type',catalogKind),conversationSearch);
          drawCommentAreaButton.classList.remove('icon-only');
          for(const [control,icon] of [[peopleToggleButton,'account'],[drawCommentAreaButton,'area'],[transportModeButton,'cloud']]){
            catalogTools.insertBefore(catalogAction(control,icon),catalogSettings);
          }
          root.KiCadUIIcons?.decorate?.(catalogMenu);
          catalogMenu.addEventListener('click',event=>{
            if([peopleToggleButton,transportModeButton,drawCommentAreaButton].some(control=>control.contains(event.target)))catalogMore.open=false;
          });
          conversationSearch.hidden=true;
          threadReader.hidden=false;
          conversationRows.hidden=manualThread.hidden=browseConversations.hidden=!remoteAvailable;
          inlineConversationSearch.hidden=false;
          inlineConversationSearch.placeholder=remoteAvailable?'Search comments…':'Search notes…';
          newConversation.classList.toggle('icon-only',true);
          newConversation.textContent='+';
          newConversation.setAttribute('data-icon','comment-add');
          root.KiCadUIIcons?.decorate?.(newConversation);
          catalogSummary.title='Comment filters and options';
          const headerNavigation=make('nav');headerNavigation.className='comment-header-navigation';
          headerNavigation.setAttribute('aria-label','Comment history');
          if(remoteAvailable){
            commentHome.title=singleReviewIssue?'See all comments in issue #'+singleReviewIssue:'Issues';commentHome.setAttribute('aria-label',commentHome.title);
            commentHome.classList.remove('icon-only');
            if(root.KiCadUIIcons?.label)root.KiCadUIIcons.label(commentHome,'Issues');
            else commentHome.textContent='Issues';
          }
          headerNavigation.append(commentBack,commentForward,commentHome);
          const sort=$('commentSort'),sortLabel=sort.closest('label');
          if(sortLabel)sortLabel.hidden=true;
          const sortLabels={severity:'Severity','severity-lowest':'Least severe',newest:'Newest',oldest:'Oldest',updated:'Updated','updated-oldest':'Old updates'};
          for(const option of sort.children)if(sortLabels[option.value])option.textContent=sortLabels[option.value];
          sort.setAttribute('aria-label','Rank comments');
          sort.title='Rank comments by severity, date, or activity';
          catalogState.title='Filter comments by state';
          catalogActions.replaceChildren(inlineConversationSearch,catalogState,sort,newConversation,catalogMore);
          $('commentsPane').insertBefore(catalogActions,commentSettings);
          api.setCommentHeaderControls?.(headerNavigation,...(commentSyncButton.hidden?[]:[commentSyncButton]));
          const panelTool=(label,action)=>button(label,()=>{catalogMore.open=false;action();});
          catalogTools.append(
            panelTool('Widen or restore panel',()=>document.getElementById('commentPanelWidth')?.click()),
            panelTool('Hide comments panel',()=>api.hide('comments'))
          );
          legacySeverity.hidden=true;
          $('editorAccount').hidden=true;
          $('editorPreview').textContent='Preview Markdown';
          websiteHandoff.textContent='Export draft';
          const reviewSummary=composerExtras.querySelector('summary');
          if(reviewSummary){
            const reviewLabel='Review details';
            reviewSummary.title=reviewLabel;
            reviewSummary.setAttribute('aria-label',reviewLabel);
            const reviewIcon=root.KiCadUIIcons?.icon?.('gear');
            if(reviewIcon)reviewSummary.replaceChildren(reviewIcon);
            else reviewSummary.textContent='⚙';
            const fields=make('div');fields.className='comment-review-details-fields';
            for(const child of [...composerExtras.children])if(child!==reviewSummary)fields.append(child);
            fields.append(drawingTools,inlinePublishBar,metadataPreview);
            composerExtras.append(fields);
            composerExtras.onkeydown=event=>{
              if(event.key!=='Escape'||!composerExtras.open)return;
              event.stopPropagation();composerExtras.open=false;reviewSummary.focus?.();
            };
          }
          composeTop.insertBefore(markdownEditor.tabs,formatting);
          composeTop.insertBefore(composerExtras,inlineSeveritySelect);
          $('commentEditor').insertBefore(markdownEditor.preview,inlineMentions);
          $('saveComment')?.classList.remove('icon-only');
          const saveLbl=$('saveComment')?.querySelector?.('.button-label');
          if(saveLbl)saveLbl.textContent=remoteAvailable||fileStore?'Save locally':'Save';
          syncInlinePublishControls();
          api.setCommentCount?.(allNotes().length||conversationItems.length);
        }
        renderSheets();
      },
      quickAddComment(){
        if(!commentingEnabled)return;
        rightDockApi?.activate?.('comments');
        editComment(null,selectedNet?anchor(selectedNet.members.find(m=>m.position)?.position,{path:selectedNet.path,id:selectedNet.id,kind:'net',reference:selectedNet.name.slice(0,100)}):null);
      },
      openRightTab(tab,sub){rightDockApi?.activate?.(tab,sub);},
      renderSheets:()=>renderSheets(),
      renderPowerTree:()=>renderPowerTree(true),
      renderBom:()=>renderBom(true),
      renderRules:()=>navigation?.renderRules?.(),
      renderSearch:()=>navigation?.renderSearch?.(),
      loadProjectFiles:()=>loadProjectFiles(),
      renderNets:()=>renderNets(),
      renderObjects:()=>renderObjects(),
      renderComments:()=>renderComments(),
      activateComments(){
        if(!commentingEnabled)return;
        sidebarState.comments=true;sidebarState.properties=false;
        $('commentsPane').hidden=false;
        renderComments();annotationSync?.visibilityChanged();
        if(commentTab==='view'&&remoteAvailable&&!loadedThread&&!conversationLoaded&&!browseConversations.disabled)void loadConversations(false);
      },
      deactivateComments(){
        if(!sidebarState.comments)return;
        sidebarState.comments=false;annotationSync?.visibilityChanged();
      },
      getCanvas,
      getScene:()=>scene
    };
    const workspaceChrome=root.KiCadWorkspaceChrome?.install(document,root,dockController);if(workspaceChrome)resizeCleanups.push(()=>workspaceChrome.dispose());
    let reviewImportSource=root;try{if(root.top?.location.origin===root.location.origin)reviewImportSource=root.top;}catch{}
    const refreshImportedReviews=()=>refreshComments().catch(error=>commentStatus(error.message,true));
    reviewImportSource.addEventListener?.('kicad-local-review-imported',refreshImportedReviews);
    resizeCleanups.push(()=>reviewImportSource.removeEventListener?.('kicad-local-review-imported',refreshImportedReviews));
    if(chrome.storage?.local)chrome.storage.local.get(variantKey).then((saved)=>{if(saved[variantKey])installConfig(saved[variantKey]);}).catch((error)=>notice(error.message));
    if(options.nativeVariantProjectFile)readSavedProjectSettings().then(file=>{
      if(!dockDisposed&&file){exportSettings=file;registerProjectVariants(KiCadDesignModel.projectVariantNames(file.content));}
    }).catch(()=>{});
    if(!pcb)loadSavedTuningProfiles();
    // Fetch the first bounded repository review page when a foreground project opens.
    // Later polling remains limited to the visible comments pane. Ordinary Issue
    // messages stay in conversations; only validated metadata creates drawing pins.
    let initialReviewsPending=true;
    if(!options.bomCompanion&&remoteAvailable&&root.KiCadReviewSync){annotationSync=root.KiCadReviewSync.create({intervalMs:15000,load:async()=>{if(loadedThread)return null;if(singleReviewIssue){
      const loaded=await loadConversations(false,true);
      if(!loaded&&!loadedThread)throw Error(`Could not load review issue #${singleReviewIssue}.`);
      return null;
    }const refreshCatalog=forceCatalogSync||Date.now()-lastCatalogSync>20000;forceCatalogSync=false;const catalog=refreshCatalog?loadConversations(false,true).then(applied=>{if(applied)lastCatalogSync=Date.now();}):Promise.resolve();const results=await Promise.allSettled([catalog,loadGitHub({apply:false})]);if(results[1].status==='rejected')throw results[1].reason;return {...results[1].value,...(results[0].status==='rejected'?{catalogError:results[0].reason}:{})};},onUpdate:(result,meta)=>{
      if(meta?.participants?.length)rememberPeople(meta.participants);
      if(result&&result.syncFile===currentFile()&&!readingIn($('commentList'))&&!readingIn(conversationRows)){
        const before=remoteNotes;applyRemoteAnnotations(result);
        if(JSON.stringify(before)!==JSON.stringify(remoteNotes)){
          renderConversations({preserveScroll:true});renderComments();draw();
        }
      }
      if(result?.catalogError)throw result.catalogError;
      initialReviewsPending=false;
    },onState:state=>{
      if(!manualCommentSync)updateCommentSync(state.status,state.error);
      if(state.status==='error'&&initialReviewsPending){initialReviewsPending=false;commentStatus(state.error?.message||'Repository reviews could not refresh.',true);}
    },isVisible:()=>!document.hidden&&commentSettings.hidden&&(initialReviewsPending||sidebarState.comments&&commentTab==='view')&&!loadedThread,isOnline:()=>root.navigator?.onLine!==false});annotationSync.start(scope());const resumeSync=()=>annotationSync.visibilityChanged();document.addEventListener('visibilitychange',resumeSync);root.addEventListener?.('online',resumeSync);resizeCleanups.push(()=>{annotationSync.dispose();document.removeEventListener('visibilitychange',resumeSync);root.removeEventListener?.('online',resumeSync);});}
    if(netColorsEnabled)loadNetColors();
    if(!options.bomCompanion&&root.KiCadWorkspaceSearch&&new URLSearchParams(root.KiCadVSCodeContext?.search||root.location?.search||'').get('headerSearch')!=='1'){
      const holder=make('div');holder.className='workspace-search-holder';searchBox.parentNode.insertBefore(holder,searchBox);searchBox.hidden=true;
      const searchScope={repository,ref,file:rootFile,provider:repository==='local/workspace'?'local':provider,host:host||'https://github.com'};
      const projectSearch=root.KiCadWorkspaceSearch.mount({document,holder,scope:searchScope,
        project:{loadDrawing:path=>files.some(file=>file.path===path)?files:request('project',{repository,ref,file:path}),
          loadInventory:()=>request('project-inventory',searchScope)},
        activePath:currentFile,activeView:()=>scene?'3d':(pcb?'2d':'schematic'),request:(type,extra)=>request(type,extra),open:openWorkspaceSearchResult});
      resizeCleanups.push(()=>{projectSearch.destroy();holder.remove();});
    }else if(root.KiCadWorkspaceSearch&&(options.bomCompanion||new URLSearchParams(root.location?.search||'').get('headerSearch')==='1')){
      searchBox.hidden=true;const forward=event=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'&&!event.altKey){event.preventDefault();root.parent?.postMessage({type:'kicad-review:focus-project-search'},location.origin);}};document.addEventListener('keydown',forward);resizeCleanups.push(()=>document.removeEventListener('keydown',forward));
    }
    function overviewConnectivity(networks){
      if(!root.KiCadOverviewConnectivity)return null;
      const sources=(networks||[...new Set([...netHighlightSources(),...localClassNets()])]).filter(n=>n.kind==='schematic').map(n=>{
        const instanceId=netInstances.get(n);
        const position=netOrigins.get(n);
        return instanceId||position?{netId:n.id,instanceId,position}:n.id;
      }),key=JSON.stringify(sources);
      if(overviewCache?.model===netModel&&overviewCache.objects===objects&&overviewCache.key===key)return overviewCache.result;
      const result=sources.length?root.KiCadOverviewConnectivity.resolve(netModel.busNets?netModel.nets.concat(netModel.busNets):netModel.nets,sources,sheetPlacements().placements):{matches:[],links:[],limits:[]};result.active=sources.length>0;
      overviewCache={model:netModel,objects,key,result};return result;
    }
    async function revealProjectComment({anchor,label,noteId,messageUrl,thread}){
      showAllComments();
      if(!locateChatAnchor(anchor,label,noteId,false))return false;
      if(thread&&(!loadedThread||loadedThread.kind!==thread.kind||loadedThread.number!==thread.number))
        await readThread(thread.kind,thread.number);
      if(messageUrl)chatPanel?.focusMessage?.(messageUrl);
      return true;
    }
    // Reproject cached analysis geometry without refreshing the inspector,
    // comment list or net model on every gesture frame.
    function drawAnalysisFrame(){
      if(!pcb||scene)return false;
      fastPISession?.draw();
      if(!resistanceView||resistanceView.path!==currentFile())return false;
      const overlay=$('reviewOverlay');
      overlay.replaceChildren();
      drawTraceResistance(overlay,getCanvas());
      return true;
    }
    return {drawAnalysisFrame,commentingEnabled,revealProjectComment,setMountingFilter,toggleMounting,getMountingFilter:()=>objectVisibility.mounting,openRightTab(tab,sub){if(tab!=='comments'||commentingEnabled)rightDockApi?.activate?.(tab,sub);},setCompanionSchematic,getBlockInventory,selectBlockItems,renderPowerTree,syncHighlightFitAvailability,fitSelection,open3DContextMenu,downloadPartAsset,highlightComparison(path,uuids,focusUuid,comparisonColor=false,variantLabels=[],changeKind='removed',modifiedUuids=[],colorDiffMode=false,moves=[]){const ids=new Set(uuids),modIds=new Set(modifiedUuids||[]);comparisonMoves=moves.filter(m=>modIds.has(m?.uuid)&&[m.from,m.to].every(p=>p&&['front','back'].includes(p.side)&&[p.x,p.y].every(v=>Number.isFinite(v)&&Math.abs(v)<=1e6)));
      if(comparisonColor){comparisonChangeKind=changeKind;comparisonDiffOverlay=Boolean(colorDiffMode);comparisonObjects=objects.filter(object=>object.path===path&&ids.has(object.uuid)&&!modIds.has(object.uuid));comparisonModifiedObjects=objects.filter(object=>object.path===path&&modIds.has(object.uuid));comparisonVariantLabels=new Map(variantLabels.filter(entry=>Array.isArray(entry)&&typeof entry[0]==='string'&&['added','removed'].includes(entry[1])));variants();updateHighlights();draw();
      if(focusUuid){const target=[...comparisonObjects,...comparisonModifiedObjects].find(o=>o.uuid===focusUuid);if(target?.position)focus(target.position);}
      return;}comparisonModifiedObjects=[];comparisonDiffOverlay=false;pinnedNets.clear();pinnedClasses.clear();selectedNet=null;selectedPin=null;highlightObjects=objects.filter(o=>o.path===path&&ids.has(o.uuid)&&!o.parentId);const focusedObject=highlightObjects.find(o=>o.uuid===focusUuid);if(focusedObject)selectObject(focusedObject,true,false,false,true,true,false);else selected=null;updateHighlights();draw();},syncTerminalVisibility(){netQuickView?.setTerminalVisibility?.();},openWorkspaceSearchResult,selectOverviewObject(path,uuid){const matches=objects.filter(o=>o.path===path&&o.uuid===uuid);let object=matches.find(o=>!o.parentId)||matches[0];if(!object)return false;if(object.parentId)object=objects.find(o=>o.path===path&&o.id===object.parentId);if(!object)return false;selectObject(object,true,false);return true;},positionSimulation(point){simulationView?.move?.(point);},sceneViewChanged(){if(scene)draw();},focusSignalNet,focusSaved(path,uuid){const matches=objects.filter(o=>o.path===path&&o.uuid===uuid&&!o.parentId);if(matches.length===1)selectObject(matches[0],true,true);},restoreFocusView,applyAssemblyVariant,refreshVariantInstance(){if(!pcb&&KiCadDesignModel.isNativeVariantId(variant)){updateVariantObjects(variant);variants();}},enableSimulationProbes,attachCanvas,clearDrawingHover:()=>attach?.clearHover(),draw,refreshNets,refreshComments,highlightRelated,applyWindowSelection,followSheet,clearSelection,clearHighlights,
      overviewNetworks(){refreshNets(true);return netModel.busNets?netModel.nets.concat(netModel.busNets):netModel.nets;},overviewSheets(){const hier=effectiveSheetHierarchy();return sheetOverviewEntries(hier.sheets,hier.links);},
      overviewSelection(path,instanceId){const partNames=[...(highlightedPartNames.get(path)||[])];if(pcb){const matches=pcbHighlightedSheetMatches();const hit=matches.has(path);const inv=hit?getBlockInventory(path,null):null;const hiPartIds=new Set(highlightObjects.map(o=>o.id));if(selected?.kind==='footprint')hiPartIds.add(selected.id);const matchedParts=inv?inv.parts.filter(p=>hiPartIds.has(p.id)):[];const partUuids=matchedParts.map(p=>p.uuid).filter(Boolean);const netRows=hit?(matches.get(path)||[]):[];const netIds=netRows.length?netRows.map(n=>n.id):(partUuids.length?['__parts__']:[]);const netNames=netRows.map(n=>netDisplayName(n)).filter(Boolean);return {partNames:matchedParts.map(p=>p.reference).filter(Boolean),netIds:netIds.length?netIds:(hit?['__parts__']:[]),netNames,instanceIds:[],limits:[],uuids:partUuids,mode:highlightedNets().length?highlightMode:'bright',netActive:highlightedNets().length>0};}const graph=overviewConnectivity();const matchedNets=graph?graph.matches.filter(m=>m.net.path===path&&(!instanceId||m.instanceId===instanceId)).map(m=>m.net):(netSheetMatches().get(path)||[]);const netNames=[...new Set(matchedNets.map(n=>netDisplayName(n)).filter(Boolean))];return {partNames,netIds:[...new Set(matchedNets.map(n=>n.id))],netNames,instanceIds:graph?[...new Set(graph.matches.filter(m=>m.net.path===path).map(m=>m.instanceId))]:[],limits:graph?.limits||[],uuids:highlightObjects.filter(o=>o.path===path).map(o=>o.uuid).filter(Boolean),mode:highlightMode,netActive:graph?graph.active:netSheetMatches().size>0};},
      selectOverviewNet(path,uuid,instanceId,multi=$('multiHighlight').checked,origin=null){const matches=netModel.nets.filter(n=>n.path===path&&n.uuids.includes(uuid));if(matches.length===1){selectNet(matches[0],false,multi,multi,false,instanceId,origin);return true;}return false;},
      overviewNetLinks(){return overviewConnectivity()?.links||overviewNetLinks(netModel.nets,netHighlightSources().filter(n=>n.kind==='schematic').map(n=>n.id),objects.filter(o=>o.kind==='sheet').map(o=>({path:o.path,target:sheetTarget(o),sheetId:o.uuid||o.id})));},
      inspect3D(record){nativePick=record;const object=resolveObject(objects,rootFile,record);if(object)selectObject(object,false,false,true);else if(record?.net!=null){const net=savedNetFor3D(netModel.nets,currentFile(),record);if(net)selectNet(net,false,false,false,false);}properties();inspector("properties",undefined,true);},
      select3D(record,gesture={}){
        if(tracePicking()){traceImpedanceView.pickPad(record?.type==='Pad'?record:null);return;}
        nativePick=record;
        let object=resolveObject(objects,rootFile,record);
        const pinNumber=record?.pinNumber||(record?.type==='Pad'?record.name:null);
        const individual=gesture.individual===true,mode=individual&&pinNumber!=null?'pin':$('selectionMode').value||'all';
        if(mode==='pin'){
          if(pinNumber==null||!select3DTerminal(object,pinNumber,record))updateHighlights();
          return;
        }
        if(individual){
          const canonical={kind:'object',path:currentFile(),uuid:record?.uuid||record?.id};
          if(applyWindowSelection(canonical))publishSelection(canonical);else updateHighlights();
          return;
        }
        if(mode==='part'&&record){
          if(object?.parentId)object=objects.find(part=>part.path===rootFile&&part.id===object.parentId);
          if(object?.kind!=='footprint'){updateHighlights();return;}
        }
        const net=savedNetFor3D(netModel.nets,currentFile(),record);
        if(net&&mode!=='part'&&(mode==='net'||!object?.reference||object?.kind==='pad'||record?.type==='Pad')){selectNet(net,false,false,undefined,undefined,null,null,record);nativePick=record;return;}
        if(mode==='net'&&record){updateHighlights();return;}
        if(mode!=='part'&&record?.type==='Pad'&&pinNumber!=null){
          if(!select3DTerminal(object,pinNumber,record))updateHighlights();
          return;
        }
        const multi=$('multiHighlight').checked;
        if(object&&multi){
          const index=highlightObjects.findIndex(o=>o.id===object.id);
          if(index<0)highlightObjects.push(object);else highlightObjects.splice(index,1);
        }
        selectObject(object,false,!multi&&object?.kind==='footprint',true);
      },
      hoverBomPart,
      comment3D(record){let object=resolveObject(objects,rootFile,record);const pinNumber=record?.pinNumber??(record?.type==='Pad'?record.name:null);if(object&&pinNumber!=null){const position=object.position;if(object.parentId)object=objects.find(o=>o.id===object.parentId&&o.path===rootFile);if(object)editComment(null,anchor(position,{...object,kind:'pad',reference:object.reference+'.'+pinNumber,uuid:record.uuid||object.uuid}));return;}if(object){editComment(null,anchor(object.position,object));return;}const net=savedNetFor3D(netModel.nets,rootFile,record);if(net){editComment(null,KiCadReviewComments.normalizeAnchor({...anchor(null,{path:rootFile,kind:'drawing'}),kind:'net',netName:net.name}));return;}notice("This 3D object has no unambiguous saved anchor; switch to 2D to place a comment.");},
      setScene(next){if(next)annotateOverlay?.setActive?.(false);traceImpedanceView?.cancelPick();attach?.hideMagnifier?.();scene=next;fastPISession?.viewportChanged?.();applyObjectVisibility();if(simulationNet)showSimulation(simulationNet);scene?.setSelectionMode?.($('selectionMode').value||'all');$("measureButton").setAttribute("aria-pressed","false");$("highlightControls").hidden=Boolean(scene&&!scene.setSelection);$("highlightDnp").disabled=Boolean(scene);$("measureButton").disabled=Boolean(scene&&!scene.setMeasurementMode);for(const id of ["navLayers","pointComment","areaComment","drawCommentArea"])$(id).disabled=Boolean(scene);$("navNets").disabled=Boolean(scene&&!scene.setSelection);if(scene&&!["parts","files","bom"].includes(navigatorTab))navigate("parts",!$("designNavigator").hidden);if(scene){setCommentMode(null);measureMode=false;measurePoints=[];getCanvas()?.canvas.classList?.toggle("ruler-mode",false);measurePreview=rulerSnap=boardMeasure=null;$("rulerControls").hidden=true;$("measureButton").setAttribute("aria-pressed","false");$("measurementStatus").textContent="";scene.setPopulation(objects.filter((item)=>item.kind==="footprint").map((item)=>({reference:item.reference,populated:item.populated})));}rightDockApi?.syncVisibility?.();updateHighlights();draw();},
      dispose(){closeFastSI();closeProjectAnalytics?.();closeProjectAnalytics=null;pinFunctionsDialog?.remove();variableDialog?.remove();variableButton?.remove();variableResolvers.clear();navigationHelp?.dispose();fastPISession?.dispose();traceImpedanceView?.dispose();resistanceScene?.setTraceResistanceOverlay?.([]);resistanceView=resistanceScene=null;draftsmanSession?.dispose();reviewStatesDisposed=true;reviewThreadStates.clear();commentFocus?.dispose();commentDelta?.dispose();deltaSourceCache.clear();projectFilesDisposed=true;objectVisibilityDisposed=true;root.removeEventListener?.('kicad-review:analysis-net-focus',analysisNetFocus);simulationTicket++;simulationView?.dispose();chatPanel?.dispose();conversationTicket++;if(root.KiCadChatDraft===chatDraftFacade){if(previousChatDraft)root.KiCadChatDraft=previousChatDraft;else delete root.KiCadChatDraft;}root.removeEventListener?.('pointerdown',outsideTouchPicker,true);dismissTouchPicker();netColorDisposed=true;netColorTicket++;threadTicket++;releasePastePreview();pasteGeneration++;mentionDisposed=true;mentionGeneration++;clearTimeout(mentionTimer);loadId++;remoteLoad++;netBuilder?.clear();reviewToolsObserver?.disconnect();sidebarObserver?.disconnect();root.removeEventListener?.('resize',layoutSidebars);root.removeEventListener?.('resize',ruleResize);ruleWindowObserver?.disconnect();for(const cleanup of resizeCleanups)cleanup();root.removeEventListener?.('keydown',reviewKeydown);narrowPanels.removeEventListener?.("change",keepDrawingVisible);navigation?.dispose();attach?.dispose();}}
  }
  function measurementCandidates(canvas,at,pixels=8,constrain=false){
    const radius=Math.max(4,Math.min(32,pixels))/Math.max(.001,canvas.viewport.camera.zoom),all=canvas.design?.primitives||canvas.primitives||[];
    const nearby=!constrain&&canvas.candidates?canvas.candidates({x:at.x-radius,y:at.y-radius,w:2*radius,h:2*radius}):all;
    return nearby.filter(p=>p.type!=='text'&&!p.frame&&canvas.geometryVisible?.(p)!==false&&(!p.layer||p.hole||canvas.visibleLayers.has(p.layer))&&(!canvas.focusedLayer||canvas.layerFocusMode!=='isolate'||p.hole||p.layer===canvas.focusedLayer||p.layer==='Edge.Cuts'));
  }
  root.KiCadReviewWorkspace={mountNavigationHelp,measurementCandidates,mount,objectNetLookup,populationOverlayCache,resolveObject,savedNetFor3D,touchNetIndex,touchNetCandidates,selectionCandidates,measurement,matchesSearch,sheetTarget,sheetEntries,sheetOverviewEntries,sheetHistory,rootSheetPath,sheetPageHighlights,overviewNetLinks,composeSheetOverview,refreshSheetOverview,differentialPartner,detectProtocolGroups,classifyProtocolNet,schematicNetBadges,copperHoverMetrics,parseBusLabel,serializeSexpr,buildStoreZip,extractPartSymbol,extractPartFootprint,extractBoardPartSides,boardSideLeader};
  if(typeof module==="object"&&module.exports)module.exports=root.KiCadReviewWorkspace;
})(globalThis);
