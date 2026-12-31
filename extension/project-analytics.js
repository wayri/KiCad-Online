(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const make=(tag,value,css)=>{const node=document.createElement(tag);if(value!==undefined)node.textContent=value;if(css)node.className=css;return node;};
  const numberFormat=new Intl.NumberFormat(undefined,{maximumFractionDigits:3});
  const fineFormat=new Intl.NumberFormat(undefined,{maximumFractionDigits:6,useGrouping:false});
  const number=value=>Number.isFinite(value)?numberFormat.format(value):'—';
  const fine=value=>Number.isFinite(value)?fineFormat.format(value):'—';
  const unit=(value,suffix)=>Number.isFinite(value)?number(value)+' '+suffix:'—';
  let renderer=null,downloadURL=null,jsonDownloadURL=null;
  const status=message=>{$('status').hidden=!message;$('status').textContent=message||'';};
  function section(id,title){
    const panel=make('section',undefined,'report-section'),heading=make('div',undefined,'section-heading');
    const titleGroup=make('div',undefined,'section-title');
    titleGroup.append(make('h2',title));heading.append(titleGroup);
    panel.id=id;panel.append(heading);$('report').append(panel);
    return {panel,heading,titleGroup};
  }
  function setInfoOpen(notes,open){
    notes.hidden=!open;
    $(notes.getAttribute('aria-labelledby')).setAttribute('aria-expanded',String(open));
  }
  function addInfo({panel,heading,titleGroup},messages){
    if(!messages.length)return;
    const button=make('button',undefined,'report-info-toggle');
    const icon=make('span','i');icon.setAttribute('aria-hidden','true');
    const notes=make('div',undefined,'report-info');
    button.id=panel.id+'-info-toggle';button.type='button';button.append(icon);
    button.setAttribute('aria-label',titleGroup.textContent+' notes');
    notes.id=panel.id+'-info';
    button.setAttribute('aria-controls',notes.id);
    notes.setAttribute('role','region');
    notes.setAttribute('aria-labelledby',button.id);
    notes.append(...messages.map(message=>make('p',message)));
    titleGroup.append(button);heading.after(notes);
    setInfoOpen(notes,false);
    button.onclick=()=>setInfoOpen(notes,notes.hidden);
  }
  function metrics(parent,values){
    const list=make('dl',undefined,'metrics');
    for(const [label,value] of values){
      const cell=make('div');cell.append(make('dt',label),make('dd',value));list.append(cell);
    }
    parent.append(list);
  }
  function table(parent,columns,rows,numberColumns=[]){
    const wrap=make('div',undefined,'table-wrap'),grid=make('table'),head=make('thead'),labels=make('tr'),body=make('tbody');
    grid.setAttribute('aria-label',columns.join(', '));
    columns.forEach((label,index)=>{const cell=make('th',label,numberColumns.includes(index)?'numeric':undefined);cell.scope='col';labels.append(cell);});
    head.append(labels);
    const elements=rows.map(values=>{
      const row=make('tr');
      values.forEach((value,index)=>{
        const cell=make('td',undefined,numberColumns.includes(index)?'numeric':undefined);
        if(value instanceof Node)cell.append(value);else cell.textContent=value??'—';
        row.append(cell);
      });
      body.append(row);return row;
    });
    grid.append(head,body);wrap.append(grid);parent.append(wrap);
    return elements;
  }
  const savedColors={black:'#262a2f',white:'#f0eee0',red:'#bc534e',blue:'#4c70a6',green:'#3a9169',purple:'#805a9c',yellow:'#cea74b',orange:'#be7944',brown:'#935f48',silver:'#adb8bc',gold:'#bf9d46',gray:'#767e85',grey:'#767e85',clear:'#a9b5ae'};
  function displayColor(layer){
    const color=String(layer.color||'').trim().toLowerCase();
    if(/^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(color))return color.slice(0,7);
    return savedColors[color]||(/\.Cu$/i.test(layer.name)?'#c48452':/\.SilkS$/i.test(layer.name)?'#dedbc5':/\.Mask$/i.test(layer.name)?'#568771':'#a28b65');
  }
  function stackupLeaders(layout, details, layers, rows) {
    const svgNode = tag => document.createElementNS('http://www.w3.org/2000/svg', tag);
    const svg = svgNode('svg');
    svg.classList.add('stack-leaders');
    svg.setAttribute('aria-hidden', 'true');
    const leaders = layers.map((layer, index) => {
      const group = svgNode('g'), path = svgNode('path'), rowDot = svgNode('circle');
      group.dataset.layerIndex = String(index);
      group.style.setProperty('--leader-color', layer.displayColor);
      rowDot.setAttribute('r', '2.5');
      group.append(path, rowDot);
      svg.append(group);
      return { group, path, rowDot };
    });
    layout.append(svg);

    const wrap = details.querySelector('.table-wrap');
    const header = wrap.querySelector('th');
    const controller = new AbortController();
    const options = { signal: controller.signal };
    let canvas, anchors, frame = 0, selected = -1, hovered = -1, focused = -1;

    function draw() {
      if (!canvas) return;
      const origin = layout.getBoundingClientRect();
      const scene = canvas.getBoundingClientRect();
      const tableBounds = wrap.getBoundingClientRect();
      const headerBottom = header.getBoundingClientRect().bottom;
      const stacked = tableBounds.left < scene.right;
      const active = hovered >= 0 ? hovered : focused >= 0 ? focused : selected;
      svg.setAttribute('viewBox', '0 0 ' + origin.width + ' ' + origin.height);
      leaders.forEach(({ group, path, rowDot }, index) => {
        const anchor = anchors.get(index)?.[stacked ? 'left' : 'right'];
        const row = rows[index].getBoundingClientRect();
        const top = Math.max(row.top, headerBottom, tableBounds.top);
        const bottom = Math.min(row.bottom, tableBounds.bottom);
        const visible = anchor && bottom - top > 4 && (!stacked || index === active);
        group.style.display = visible ? '' : 'none';
        if (!visible) return;

        const x1 = scene.left - origin.left + anchor[0];
        const y1 = scene.top - origin.top + anchor[1];
        const x2 = tableBounds.left - origin.left;
        const y2 = (top + bottom) / 2 - origin.top;
        const bend = (x2 - x1) * 0.48;
        const control1 = stacked ? x2 - 8 : x1 + bend;
        const control2 = stacked ? x2 - 8 : x2 - bend;
        path.setAttribute('d', 'M ' + x1 + ' ' + y1 + ' C ' + control1 + ' ' + y1 +
          ' ' + control2 + ' ' + y2 + ' ' + x2 + ' ' + y2);
        rowDot.setAttribute('cx', x2);
        rowDot.setAttribute('cy', y2);
        group.classList.toggle('is-active', index === active);
      });
      if (active >= 0) svg.append(leaders[active].group);
    }

    function queueDraw() {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        draw();
      });
    }

    wrap.addEventListener('scroll', queueDraw, { ...options, passive: true });
    rows.forEach((row, index) => {
      row.addEventListener('pointerenter', () => { hovered = index; queueDraw(); }, options);
      row.addEventListener('pointerleave', () => { hovered = -1; queueDraw(); }, options);
      row.addEventListener('focusin', () => { focused = index; queueDraw(); }, options);
      row.addEventListener('focusout', () => { focused = -1; queueDraw(); }, options);
    });
    const resize = new ResizeObserver(queueDraw);
    resize.observe(layout);
    resize.observe(wrap);
    return {
      project(element, nextAnchors) { canvas = element; anchors = nextAnchors; draw(); },
      select(index) { selected = index; queueDraw(); },
      dispose() {
        controller.abort();
        resize.disconnect();
        if (frame) cancelAnimationFrame(frame);
      },
    };
  }

  function stackupView(data){
    const reportSection=section('stackup','Physical stackup'),{panel}=reportSection;
    if(!data.stackup?.layers.length){
      panel.append(make('p',data.stackupError||'This PCB has no saved physical stackup.', 'muted'));
      return;
    }
    const stack=data.stackup;
    const metadata=[['Copper finish',stack.copperFinish],['Dielectric constraints',stack.dielectricConstraints],['Edge connector',stack.edgeConnector],['Edge plating',stack.edgePlating],['Castellated pads',stack.castellatedPads]].filter(([,value])=>value!==null&&value!==undefined);
    if(metadata.length)metrics(panel,metadata);
    const layout=make('div',undefined,'stack-layout'),graphic=make('div'),details=make('div');
    layout.append(graphic,details);panel.append(layout);
    let rows=[],buttons=[];
    let diagram, leaders;
    const select=(index,fromCanvas=false)=>{
      if(!Number.isInteger(index))return;
      rows.forEach((row,i)=>{row.dataset.selected=String(i===index);buttons[i].setAttribute('aria-pressed',String(i===index));});
      if(fromCanvas)rows[index]?.scrollIntoView({block:'nearest',inline:'nearest'});
      else diagram?.select(index);
      leaders?.select(index);
    };
    const layers=stack.layers.map(layer=>({...layer,displayColor:displayColor(layer)}));
    const values=layers.map((layer,index)=>{
      const button=make('button',undefined,'stack-layer');button.type='button';button.setAttribute('aria-pressed','false');
      const swatch=make('span',undefined,'swatch');swatch.style.backgroundColor=layer.displayColor;button.append(swatch,make('span',layer.name));
      button.onclick=()=>select(index);buttons.push(button);
      const thickness=layer.thicknessMm===null&&layer.thicknessValuesMm?.length>1?layer.thicknessValuesMm.map(fine).join(' / '):fine(layer.thicknessMm);
      return [button,layer.type||'—',thickness,layer.material||'—',fine(layer.epsilonR),fine(layer.lossTangent),layer.color||'—'];
    });
    rows=table(details,['Layer','Type','mm','Material','εr','tan δ','Saved color'],values,[2,4,5]);
    leaders=stackupLeaders(layout,details,layers,rows);
    diagram=globalThis.KiCadAnalyticsStackup?.mount(graphic,{
      layers,onSelect:index=>select(index,true),onProjection:leaders.project,
    });
    renderer={dispose(){diagram?.dispose();leaders.dispose();}};
    addInfo(reportSection,['Thickness and material values are read from the saved PCB. Multiple thickness entries are shown individually. Display colors fill in where KiCad leaves color unspecified.']);
  }
  function coverageBar(percent){
    const group=make('div',undefined,'layer-bar'),track=make('span',undefined,'layer-bar-track'),fill=make('span');
    track.setAttribute('aria-hidden','true');
    fill.style.width=Math.min(100,Math.max(0,percent))+'%';
    track.append(fill);
    group.append(track,make('span',number(percent)+'%'));
    return group;
  }
  // Use only the bounded summaries already sent to this report.
  function screenProduction({board,bom,stackup}){
    const dfm=[],dfa=[];
    if(board){
      const {minDrillMm:drill,minAnnularRingMm:ring,viaKinds,sideCounts:sides}=board;
      const below=(mm,limit)=>Number.isFinite(mm)&&mm<limit-1e-9;
      if(below(drill,0.2))dfm.push(['Small drill',fine(drill)+' mm (< 0.2 mm)','Confirm drill size and plating tolerance with the fabricator.','#fabrication']);
      if(below(ring,0.1))dfm.push(['Narrow via ring',fine(ring)+' mm (< 0.1 mm)','Check registration tolerance and via diameter.','#fabrication']);
      const invalid=(board.viaSpecs||[]).reduce((sum,v)=>sum+(v.drillMm<=0||v.annularRingMm==null?v.count:0),0);
      if(invalid)dfm.push(['Via dimensions','Vias without a positive drill or ring · '+number(invalid),'Verify pad and drill diameters in KiCad.','#fabrication']);
      if(viaKinds?.micro||viaKinds?.blind)dfm.push(['Special vias',number(viaKinds.micro)+' micro / '+number(viaKinds.blind)+' blind','Confirm layer spans and lamination process.','#fabrication']);
      for(const trace of board.narrowestTracks||[]){
        if(below(trace.widthMm,0.1))dfm.push(['Fine trace',trace.layer+' · '+trace.net+' · '+fine(trace.widthMm)+' mm (< 0.1 mm)','Check minimum trace width for this copper weight.','#copper']);
      }
      if(board.omittedTracks)dfm.push(['Incomplete routing data','Omitted tracks · '+number(board.omittedTracks),'Inspect the original geometry in KiCad.','#copper']);
      if(board.unfilledZoneCount)dfm.push(['Missing saved fill','Zones · '+number(board.unfilledZoneCount),'Refill in KiCad and review the resulting copper.','#unfilled-zones']);
      if(!stackup?.layers?.length)dfm.push(['Stackup unavailable','No physical layers in report','Confirm the layer build and thickness with the fabricator.','#stackup']);
      if(sides?.frontSmd&&sides.backSmd)dfa.push(['Two-sided SMT',number(sides.frontSmd)+' top / '+number(sides.backSmd)+' bottom','Confirm second-side reflow and component retention.','#fabrication']);
      if(board.smdPads&&board.drillTable?.some(d=>d.source==='Pad'&&d.plated))dfa.push(['Mixed pad types','SMT and plated drilled pads','Identify leads requiring a separate soldering step.','#fabrication']);
      if(board.placementCount){
        const examples=board.placementCandidates.slice(0,4).map(p=>p.reference||p.uuid).filter(Boolean);
        dfa.push(['Footprint origins',['Candidates · '+number(board.placementCount),...examples].join(' · '),'Verify placement and intentional overhangs in Layout.','#placement-candidates']);
      }
      if(!board.edgeBounds)dfa.push(['Outline unavailable','No supported edge envelope','Check footprint positions against the actual board outline.','#overview']);
    }
    if(bom){
      if(bom.dnp||bom.excluded)dfa.push(['Population exceptions',number(bom.dnp)+' DNP / '+number(bom.excluded)+' excluded','Reconcile the selected variant with the placement file and assembly drawing.','#bom']);
      const missing=bom.groups.filter(g=>g.populated&&(!g.value.trim()||!g.footprint.trim()));
      if(missing.length)dfa.push(['Incomplete fitted groups','Displayed groups missing a value or footprint · '+number(missing.length),'Resolve empty fields before generating the assembly package.','#bom']);
    }
    return {dfm,dfa};
  }
  if(typeof module==='object'&&module.exports&&typeof document==='undefined'){module.exports={screenProduction};return;}
  function productionView(data,{dfm,dfa}){
    function show(id,title,rows,scope){
      const group=section(id,title),{panel}=group;
      addInfo(group,[scope]);
      if(!data.board)panel.append(make('p',data.boardError||'Open the associated PCB for board checks.','muted'));
      if(id==='dfa'&&!data.bom)panel.append(make('p',data.bomError||'BoM checks unavailable.','muted'));
      if(rows.length)table(panel,['Review','Saved evidence','Next step'],rows.map(([label,evidence,action,target])=>{
        const link=make('a',label);link.href=target;return [link,evidence,action];
      }));
      else if(data.board||(id==='dfa'&&data.bom))panel.append(make('p','No prompts from the available checks.','muted'));
    }
    show('dfm','Fast DFM · Manufacturing',dfm,'Screening thresholds in mm — drill < 0.2, via ring and trace width < 0.1. Confirm actual limits and slot dimensions with your fabricator. Run KiCad DRC for clearances and full geometry.');
    show('dfa','Fast DFA · Assembly',dfa,'SMT counts include DNP and omit footprints with drilled pads. Origin checks use a bounding box. Verify courtyards, height and polarity separately. BoM field checks cover displayed groups only.');
  }
  function insightsView(data,{dfm,dfa}){
    const {board,bom,copper}=data;
    const {panel}=section('insights','Review priorities');
    const grid=make('div',undefined,'insight-grid');
    function card(role,message,target,label){
      const article=make('article',undefined,'insight-card'),link=make('a',label);
      link.href=target;
      article.append(make('h3',role),make('p',message),link);
      grid.append(article);
    }
    const longest=board?.topNets.find(net=>net.name!=='Unassigned');
    card('Circuit design',longest?
      longest.name+' has the most routed copper ('+unit(longest.lengthMm,'mm')+'). Check branch topology and timing requirements in Layout.':
      'Open the associated PCB to identify nets with the most routed copper.',longest?'#routed-nets':'#copper','Inspect routed nets');
    const top=copper?.layers?.find(layer=>layer.layer==='F.Cu'),bottom=copper?.layers?.find(layer=>layer.layer==='B.Cu');
    const narrow=board?.narrowestTracks?.reduce((best,item)=>!best||item.widthMm<best.widthMm?item:best,null);
    const outer=Number.isFinite(top?.percent)&&Number.isFinite(bottom?.percent)?'Outer copper differs by '+number(Math.abs(top.percent-bottom.percent))+' percentage points. ':'';
    card('PCB layout',outer+(narrow?
      'The narrowest saved trace is '+fine(narrow.widthMm)+' mm on '+narrow.layer+' ('+narrow.net+'). Compare it with fabrication limits.':
      'Compare copper coverage across layers and check it against the fabricator’s requirements.'),'#copper','Inspect copper and widths');
    card('Assembly planning',bom?
      number(bom.fitted)+' fitted parts and '+number(bom.dnp)+' DNP in '+data.variantName+'. The fitted BoM has '+number(bom.fittedGroups)+' groups to plan and source.':
      'Open a PCB or schematic with saved parts to review assembly quantities.','#bom','Open BoM and CSV');
    card('Production review',board?'Manufacturing prompts · '+number(dfm.length)+' / Assembly prompts · '+number(dfa.length):
      'Open the associated PCB to include manufacturing and placement checks.',dfm.length||!dfa.length?'#dfm':'#dfa','Review Fast DFM & DFA');
    panel.append(grid);
  }
  function fabricationView(data){
    const reportSection=section('fabrication','Drills, vias & assembly'),{panel}=reportSection;
    const board=data.board;
    if(!board){panel.append(make('p',data.boardError||'Open Analytics from the associated PCB to view drill, via, and assembly breakdowns.','muted'));return;}
    const sc=board.sideCounts||{};
    const vk=board.viaKinds||{};
    const drillHits=(board.drillTable||[]).reduce((sum,d)=>sum+d.count,0);
    metrics(panel,[
      ['Top footprints (F.Cu)',number(sc.frontFootprints)],
      ['Bottom footprints (B.Cu)',number(sc.backFootprints)],
      ['Top / Bottom SMT',number(sc.frontSmd)+' / '+number(sc.backSmd)],
      ['Top / Bottom THT',number(sc.frontThru)+' / '+number(sc.backThru)],
      ['Total drill hits',number(drillHits)],
      ['Unique drill sizes',number((board.drillTable||[]).length)],
      ['Min drill diameter',Number.isFinite(board.minDrillMm)?fine(board.minDrillMm)+' mm':'—'],
      ['Min via annular ring',Number.isFinite(board.minAnnularRingMm)?fine(board.minAnnularRingMm)+' mm':'—'],
      ['Through / Blind / Micro vias',`${number(vk.through||0)} / ${number(vk.blind||0)} / ${number(vk.micro||0)}`]
    ]);
    const layout=make('div',undefined,'report-columns'),drillsCol=make('div'),viasCol=make('div');
    layout.append(drillsCol,viasCol);panel.append(layout);
    drillsCol.append(make('h3','Drill table'));
    if((board.drillTable||[]).length){
      table(drillsCol,['Diameter (mm)','Plating','Source','Hits'],
        board.drillTable.slice(0,40).map(d=>[fine(d.diameterMm),d.plated?'PTH':'NPTH',d.source,number(d.count)]),[0,3]);
    }else drillsCol.append(make('p','No drilled pads or vias found.','muted'));
    viasCol.append(make('h3','Via specifications'));
    if((board.viaSpecs||[]).length){
      table(viasCol,['Pad (mm)','Drill (mm)','Annular ring (mm)','Type','Count'],
        board.viaSpecs.slice(0,30).map(v=>[fine(v.sizeMm),fine(v.drillMm),fine(v.annularRingMm),v.kind,number(v.count)]),[0,1,2,4]);
    }else viasCol.append(make('p','No vias found in saved PCB.','muted'));
    if((board.traceWidthBuckets||[]).length){
      panel.append(make('h3','Trace width distribution'));
      const totalLen=board.traceWidthBuckets.reduce((s,b)=>s+b.lengthMm,0)||1;
      table(panel,['Width band','Segments / arcs','Length (mm)','Share'],
        board.traceWidthBuckets.map(b=>[b.label,number(b.count),number(b.lengthMm),coverageBar((b.lengthMm/totalLen)*100)]),[1,2,3]);
    }
    addInfo(reportSection,['Drill hits and via annular rings are extracted directly from saved pad drill and via size/drill declarations. Compare minimum drill and annular ring against your fabricator’s capabilities.']);
  }
  function copperView(board,error,copper){
    const reportSection=section('copper','Copper & routing'),{panel}=reportSection;
    const measured=copper?.layers||[];
    if(!board&&!measured.length){panel.append(make('p',error||copper?.message||'Open Analytics from a PCB to view copper and routing.','muted'));return;}
    const hasBoardArea=Number.isFinite(copper?.boardAreaMm2);
    if(measured.length&&Number.isFinite(copper.sampleMm)){
      const sample=['Sampling pitch',fine(copper.sampleMm)+' mm'];
      metrics(panel,hasBoardArea?[['Board area',unit(copper.boardAreaMm2,'mm²')],sample]:[sample]);
    }
    const omitted=measured.reduce((total,layer)=>total+layer.omitted,0);
    const notes=[];
    if(copper?.message)panel.append(make('p',copper.message,'muted'));
    if(measured.length)notes.push(hasBoardArea?
      'Estimated from saved zone fills, routed tracks, pads, vias and copper graphics. Overlaps are counted once, drills remove copper, and coverage uses the area inside Edge.Cuts, excluding cutouts.':
      'Saved copper area is shown before clipping to a board outline.',
      'Coverage follows the viewer’s supported geometry. It omits copper text and any unsupported pad or artwork features.');
    if(omitted)notes.push(number(omitted)+' copper shapes could not be measured. Check the saved artwork before using these estimates for fabrication.');
    if(!board&&error)panel.append(make('p',error,'muted'));
    board??={copperLayers:[],layerFill:[],layerTracks:[],trackArea:[],topNets:[],warnings:[]};
    const fill=new Map(board.layerFill.map(({layer,areaMm2})=>[layer,areaMm2]));
    const tracks=new Map(board.layerTracks.map(({layer,lengthMm})=>[layer,lengthMm]));
    const routedArea=new Map(board.trackArea.map(({layer,areaMm2})=>[layer,areaMm2]));
    const coverage=new Map(measured.map(item=>[item.layer,item]));
    const widths=new Map((board.narrowestTracks||[]).map(item=>[item.layer,item]));
    const widest=new Map((board.widestTracks||[]).map(item=>[item.layer,item]));
    const layers=[...new Set([...board.copperLayers,...coverage.keys(),...fill.keys(),...tracks.keys()])].filter(layer=>layer.endsWith('.Cu'));
    table(panel,['Layer','Total copper (mm²)','Board covered','Saved zone fill (mm²)','Routed area (mm²)','Track length (mm)','Narrowest (mm)','Widest (mm)'],
      layers.map(layer=>{
        const put=coverage.get(layer), narrow=widths.get(layer), wide=widest.get(layer);
        const percent=Number.isFinite(put?.percent)?coverageBar(put.percent):'—';
        const trace=narrow?make('span',fine(narrow.widthMm)):null;
        if(trace)trace.title=narrow.net;
        const maxTrace=wide?make('span',fine(wide.widthMm)):null;
        if(maxTrace)maxTrace.title=wide.net;
        return [layer,number(put?.areaMm2),percent,board.copperLayers.length?number(fill.get(layer)||0):'—',
          board.copperLayers.length?number(routedArea.get(layer)||0):'—',board.copperLayers.length?number(tracks.get(layer)||0):'—',trace||'—',maxTrace||'—'];
      }),[1,2,3,4,5,6,7]);
    if(board.copperLayers.length)notes.push('Routed area uses saved width × centreline length. The zone and routed columns are reported separately and can overlap.');
    if(board.unfilledZoneCount){
      const zones=make('details');
      zones.id='unfilled-zones';
      zones.append(make('summary',number(board.unfilledZoneCount)+' zones without saved fill'));
      const list=make('ul');
      for(const name of board.unfilledZones)list.append(make('li',name));
      zones.append(list);
      if(board.unfilledZoneCount>board.unfilledZones.length)zones.append(make('p','Showing the first '+number(board.unfilledZones.length)+' zones.'));
      panel.append(zones);
    }
    if(board.topNets.length){
      const heading=make('h3','Longest routed nets');heading.id='routed-nets';panel.append(heading);
      table(panel,['Net','Length (mm)','Segments','Arcs'],board.topNets.map(net=>[net.name,number(net.lengthMm),number(net.segments),number(net.arcs)]),[1,2,3]);
    }
    addInfo(reportSection,[...notes,...board.warnings]);
  }
  function bomView(bom,error){
    const reportSection=section('bom','BoM & assembly'),{panel,heading}=reportSection;
    if(!bom){panel.append(make('p',error||'BoM metrics are unavailable for this drawing.','muted'));return;}
    if(bom.csv){
      const csvPayload=bom.csv.startsWith('\uFEFF')?bom.csv:'\uFEFF'+bom.csv;
      downloadURL=URL.createObjectURL(new Blob([csvPayload],{type:'text/csv;charset=utf-8'}));
      const exportLink=make('a','Download BoM CSV','report-action');exportLink.href=downloadURL;exportLink.download='bom.csv';heading.append(exportLink);
    }
    metrics(panel,[['Parts',number(bom.total)],['Fitted',number(bom.fitted)],['DNP',number(bom.dnp)],['Excluded',number(bom.excluded)],['BoM groups',number(bom.groupCount)]]);
    const layout=make('div',undefined,'report-columns'),footprints=make('div'),groups=make('div');layout.append(footprints,groups);panel.append(layout);
    footprints.append(make('h3','Most used footprints'));groups.append(make('h3','Part groups'));
    table(footprints,['Footprint','Parts'],bom.footprints.map(([name,count])=>[name,number(count)]),[1]);
    table(groups,['Value','Footprint','Population','Qty'],bom.groups.map(group=>[group.value||'—',group.footprint||'—',group.populated?'Fitted':'DNP',number(group.count)]),[3]);
    if((bom.refPrefixes||[]).length||(bom.protocols||[]).length){
      const extra=make('div',undefined,'report-columns');
      if((bom.refPrefixes||[]).length){
        const col=make('div');col.append(make('h3','Component classes by designator'));
        table(col,['Prefix','Category','Total','Fitted','DNP'],
          bom.refPrefixes.map(p=>[p.prefix,p.category,number(p.total),number(p.fitted),number(p.dnp)]),[2,3,4]);
        extra.append(col);
      }
      if((bom.protocols||[]).length){
        const col=make('div');col.append(make('h3','Detected protocol net sets'));
        table(col,['Protocol','Group','Nets'],
          bom.protocols.map(p=>[p.label,p.instance||'—',number(p.nets)]),[2]);
        extra.append(col);
      }
      panel.append(extra);
    }
    const notes=[];
    if(bom.groupCount>bom.groups.length)notes.push('Showing the '+number(bom.groups.length)+' largest groups. The CSV includes all groups.');
    if(bom.kind==='symbol')notes.push('Schematic totals count saved sheet-file and reference pairs. Repeated instances are not expanded.');
    addInfo(reportSection,notes);
  }
  function overview(data){
    const {panel,heading}=section('overview','Board overview'),board=data.board;
    try{
      const payload=JSON.stringify({...data,bom:data.bom?{...data.bom,csv:undefined}:undefined},null,2);
      jsonDownloadURL=URL.createObjectURL(new Blob([payload],{type:'application/json;charset=utf-8'}));
      const exportJson=make('a','Download JSON','report-action');exportJson.href=jsonDownloadURL;exportJson.download='kicad-analytics.json';heading.append(exportJson);
    }catch{}
    if(!board){panel.append(make('p',data.boardError||'Open Analytics from the associated PCB to see board metrics.','muted'));return;}
    const bounds=board.edgeBounds;
    const areaCm2=Number.isFinite(board.envelopeAreaMm2)?board.envelopeAreaMm2/100:null;
    metrics(panel,[
      ['Board envelope',bounds?number(bounds.maxX-bounds.minX)+' × '+unit(bounds.maxY-bounds.minY,'mm'):'—'],
      ['Envelope area',areaCm2?unit(areaCm2,'cm²'):'—'],
      ['Board thickness',unit(board.boardThicknessMm,'mm')],
      ['Copper layers',number(board.copperLayers.length)],
      ['Routed length',unit(board.totalTrackLengthMm,'mm')],
      ['Footprints (Top / Bot)',board.sideCounts?`${number(board.footprints)} (${number(board.sideCounts.frontFootprints)} / ${number(board.sideCounts.backFootprints)})`:number(board.footprints)],
      ['Component density',board.density?number(board.density.footprintsPerCm2)+' /cm²':'—'],
      ['Pad density',board.density?number(board.density.padsPerCm2)+' /cm²':'—'],
      ['Pads (SMD / THT)',`${number(board.pads)} (${number(board.smdPads)} / ${number(board.throughHolePads)})`],
      ['Drilled pads',number(board.drilledPads)],
      ['Track segments / arcs',`${number(board.segments)} / ${number(board.arcs)}`],
      ['Vias',number(board.vias)],
      ['Min drill / annular ring',`${Number.isFinite(board.minDrillMm)?fine(board.minDrillMm)+' mm':'—'} / ${Number.isFinite(board.minAnnularRingMm)?fine(board.minAnnularRingMm)+' mm':'—'}`],
      ['Zones',number(board.zoneCount)],
      ['Routed nets',number(board.netCount)]
    ]);
    if(board.placementCount){
      const candidates=make('details');candidates.id='placement-candidates';candidates.append(make('summary',number(board.placementCount)+' footprint origins to review'));
      table(candidates,['Reference','Reason'],board.placementCandidates.map(item=>[item.reference||item.uuid||'—',item.reasons.join(', ')]));panel.append(candidates);
    }
  }
  const themeKey='kicad-project-analytics-theme';
  let preferredTheme=null;
  try{preferredTheme=localStorage.getItem(themeKey);}catch{/* The report can run in a restricted host. */}
  function setTheme(theme){
    const next=theme==='light'?'dark':'light';
    document.documentElement.dataset.theme=theme;
    $('reportTheme').title='Switch to '+next+' theme';
    $('reportTheme').setAttribute('aria-label',$('reportTheme').title);
  }
  setTheme(preferredTheme==='light'?'light':'dark');
  $('reportTheme').onclick=()=>{
    preferredTheme=document.documentElement.dataset.theme==='light'?'dark':'light';
    setTheme(preferredTheme);
    try{localStorage.setItem(themeKey,preferredTheme);}catch{/* Keep the choice for this report. */}
  };

  const query=$('reportQuery'), matchIndicator=$('reportMatches');
  const previous=$('previousMatch'), next=$('nextMatch');
  const fold=text=>text.normalize('NFKC').toLocaleLowerCase();
  let searchEntries=[], results=[], resultIndex=-1, activeResult=null;
  function updateSearchIndex(){
    const entries=[...document.querySelectorAll(
      '.report-title h1,.report-title p,#report :is(h2,h3,summary,li,p,thead tr,tbody tr,.metrics > div)'
    )];
    searchEntries=entries.map(element=>({element,text:fold(element.textContent.replace(/\s+/g,' '))}));
  }
  function showMatch(index){
    activeResult?.removeAttribute('data-search-match');activeResult=null;
    resultIndex=results.length?(index+results.length)%results.length:-1;
    const searching=Boolean(query.value.trim());
    matchIndicator.textContent=results.length?(resultIndex+1)+' / '+results.length:searching?'No matches':'';
    previous.hidden=next.hidden=!searching;
    previous.disabled=next.disabled=results.length<2;
    if(resultIndex<0)return;
    activeResult=results[resultIndex].element;
    activeResult.setAttribute('data-search-match','true');
    for(let parent=activeResult.parentElement;parent;parent=parent.parentElement){
      if(parent.tagName==='DETAILS')parent.open=true;
      if(parent.classList.contains('report-info')&&parent.hidden)setInfoOpen(parent,true);
    }
    activeResult.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  function findInReport(){
    const terms=fold(query.value).trim().split(/\s+/).filter(Boolean);
    results=terms.length?searchEntries.filter(entry=>terms.every(term=>entry.text.includes(term))):[];
    showMatch(0);
  }
  query.oninput=findInReport;
  query.onkeydown=event=>{
    if(event.key==='Escape'){
      event.preventDefault();query.value='';findInReport();
    }else if(event.key==='Enter'){
      event.preventDefault();showMatch(resultIndex+(event.shiftKey?-1:1));
    }
  };
  previous.onclick=()=>showMatch(resultIndex-1);
  next.onclick=()=>showMatch(resultIndex+1);
  document.addEventListener('keydown',event=>{
    if((event.ctrlKey||event.metaKey)&&!event.altKey&&event.key.toLowerCase()==='f'&&!$('reportSearch').hidden){
      event.preventDefault();query.focus();query.select();
    }
  });
  const header=document.querySelector('.report-header');
  const updateOffset=()=>document.documentElement.style.setProperty('--report-header-height',header.offsetHeight+'px');
  const headerResize=typeof ResizeObserver==='function'?new ResizeObserver(updateOffset):null;
  headerResize?.observe(header);updateOffset();

  function render(data){
    if(preferredTheme!=='light'&&preferredTheme!=='dark'&&(data.theme==='light'||data.theme==='dark'))setTheme(data.theme);
    const design=data.activePath.split('/').at(-1).replace(/\.[^.]+$/,'');
    $('title').textContent=design+' analytics';
    document.title=design+' analytics · KiCad Online';
    $('source').textContent=[data.activePath,data.boardPath&&data.boardPath!==data.activePath?data.boardPath:null,data.ref?.slice(0,12),data.variantName].filter(Boolean).join(' · ');
    $('sections').hidden=false;status('');
    const screens=screenProduction(data);
    overview(data);insightsView(data,screens);productionView(data,screens);stackupView(data);fabricationView(data);copperView(data.board,data.boardError,data.copper);bomView(data.bom,data.bomError);
    updateSearchIndex();
    $('reportSearch').hidden=false;findInReport();updateOffset();
  }
  $('closeReport').onclick=()=>{if(parent!==window)parent.postMessage({type:'kicad-analytics:close',id:location.hash.slice(1)},new URLSearchParams(location.search).get('parentOrigin')||location.origin);else window.close();};
  const close=KiCadProjectAnalyticsSession.receive(location.hash.slice(1),{onReport:render,onError:status});
  // Preserve the session identifier while navigating the sections.
  function followSection(event){
    const link=event.target.closest('a[href^="#"]');if(!link)return;
    const target=document.getElementById(link.hash.slice(1));if(!target)return;
    event.preventDefault();
    if(target.tagName==='DETAILS')target.open=true;
    target.scrollIntoView({block:'start'});
  }
  $('sections').addEventListener('click',followSection);
  $('report').addEventListener('click',followSection);
  addEventListener('pagehide',()=>{close();renderer?.dispose();headerResize?.disconnect();if(downloadURL)URL.revokeObjectURL(downloadURL);if(jsonDownloadURL)URL.revokeObjectURL(jsonDownloadURL);},{once:true});
})();
