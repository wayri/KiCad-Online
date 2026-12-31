/* Saved-source project exports. No desktop helper or launch action. */
(function(root){
  'use strict';
  const MAX_FILE=8*1024*1024,MAX_TOTAL=32*1024*1024;
  const nativePath=path=>/\.kicad_(sch|pcb|pro)$/i.test(path);
  const drawingPath=path=>/\.kicad_(sch|pcb)$/i.test(path);
  const commitRef=ref=>/^[a-f0-9]{40}$/i.test(ref||'');
  const sameRef=(a,b)=>a===b||commitRef(a)&&commitRef(b)&&a.toLowerCase()===b.toLowerCase();
  function inventory(result){
    if(!result||!Array.isArray(result.files))throw Error('Project file inventory is unavailable.');
    const warnings=(result.warnings||[]).filter(warning=>warning!=='Read through the GitHub website. Saved file sizes and API history are unavailable.');
    if(result.truncated||warnings.length)throw Error('A complete project inventory is required.'+(warnings.length?' '+warnings.join(' '):''));
    const paths=[...new Set(result.files.map(f=>typeof f==='string'?f:f.path))];
    if(paths.some(p=>typeof p!=='string'||!p||p.startsWith('/')||p.includes('\\')||p.split('/').some(s=>!s||s==='.'||s==='..')||/[\x00-\x1f:]/.test(p)))throw Error('Invalid project file path.');
    if(!result.snapshotRef)throw Error('The project revision could not be pinned.');
    return {paths:paths.sort(),ref:result.snapshotRef};
  }
  async function sources(paths,read,alive=()=>true,onFile=()=>{}){
    if(!paths.length)throw Error('Select at least one file.');
    if(paths.length>256)throw Error('Select at most 256 files.');
    const out=[];let total=0;
    for(const path of paths){
      if(!alive())throw Error('Download cancelled.');
      const result=await read(path),content=result?.content;
      if(!alive())throw Error('Download cancelled.');
      if(typeof content!=='string')throw Error('Saved source unavailable: '+path);
      const size=new TextEncoder().encode(content).length;
      if(size>MAX_FILE||(total+=size)>MAX_TOTAL)throw Error('Export exceeds 8 MiB per file or 32 MiB total.');
      out.push({...result,path,content});
      onFile(out.length,paths.length);
    }
    return out;
  }
  function bomDownload({objects,kind,file,metadata},api=root.KiCadBomManager){
    if(!api)throw Error('BoM manager could not load.');
    const parts=api.model(objects,kind,metadata).filter(part=>!part.excluded);
    if(!parts.length)throw Error('No eligible parts in the loaded drawings.');
    const stem=String(file||'project').split('/').pop().replace(/\.[^.]+$/,'').replace(/[^\w.-]+/g,'_');
    return {name:stem+'-bom.csv',text:api.csv(parts)};
  }
  function open(options){
    const {request,scope,getCanvas,captureViewport,bomSource,focus}=options,doc=root.document;
    const existing=doc.querySelector('dialog.project-download');if(existing?.open)return existing;
    const el=(tag,text)=>{const n=doc.createElement(tag);if(text)n.textContent=text;return n;};
    const dialog=el('dialog'),header=el('header'),body=el('section'),footer=el('footer'),status=el('p'),format=el('select'),extent=el('select'),pngExtent=el('select'),list=el('div'),details=el('details'),notes=el('p');
    dialog.className='project-download';dialog.setAttribute('aria-label','Download project');
    const button=(text,action)=>{const b=el('button',text);b.type='button';b.onclick=action;return b;};
    const close=button('×',()=>dialog.close());close.setAttribute('aria-label','Close download');header.append(el('h2','Download'),close);
    for(const [value,label]of [['project','Whole project · ZIP'],['files','Selected KiCad files · ZIP'],['pdf','Interactive PDF'],['png','Current drawing · PNG']]){const o=el('option',label);o.value=value;format.append(o);}
    for(const [value,label]of [['project','All schematic sheets and PCB layouts'],['schematic','All schematic sheets'],['selected','Selected drawings'],['loaded','Loaded drawings (no repository read)'],['current','Current drawing']]){const o=el('option',label);o.value=value;extent.append(o);}
    for(const [value,label]of [['viewport','Current viewport'],['full','Full drawing (2D)']]){const option=el('option',label);option.value=value;pngExtent.append(option);}
    pngExtent.setAttribute('aria-label','PNG drawing extent');
    format.setAttribute('aria-label','Download format');extent.setAttribute('aria-label','PDF drawings');list.className='project-download-files';status.setAttribute('role','status');
    const formatLabel=el('label'),formatCaption=el('span','Format'),formatIcon=el('span'),extentLabel=el('label','Include');formatCaption.append(formatIcon);formatLabel.append(formatCaption,format);extentLabel.append(extent);
    const pngLabel=el('label','Include');pngLabel.append(pngExtent);
    const progress=el('div'),bar=el('progress'),percentage=el('span'),summary=el('summary','Export details');
    progress.className='project-download-progress';progress.hidden=true;bar.max=100;bar.value=0;
    bar.setAttribute('aria-label','Export progress');percentage.setAttribute('aria-hidden','true');progress.append(bar,percentage);
    details.append(summary,notes);body.append(formatLabel,extentLabel,pngLabel,list,details,progress,status);
    let pending=null,busy=false,listTicket=0,selectionRef=scope.ref;
    const alive=()=>dialog.isConnected&&dialog.open;
    function advance(value,label){
      bar.value=Math.max(bar.value,Math.round(value));
      percentage.textContent=bar.value+'%';if(label)status.textContent=label;
    }
    async function paint(){
      await root.KiCadLoading?.paint?.();
      if(!alive())throw Error('Download cancelled.');
    }
    async function readInventory(){
      let cached;
      try{cached=await options.cachedInventory?.();}catch{/* Retry with this drawing's inventory scope. */}
      if(!cached||!sameRef(cached.snapshotRef,scope.ref))cached=await request('project-inventory',{...scope,file:options.rootFile||scope.file});
      const result=inventory(cached);
      if(commitRef(scope.ref)&&!sameRef(result.ref,scope.ref))throw Error('The inventory revision differs from the displayed drawing.');
      return result;
    }
    function load(){return pending||=(readInventory()).catch(error=>{pending=null;throw error;});}
    async function cachedFiles(){
      return new Map((await options.cachedFiles?.()||[]).filter(file=>typeof file?.content==='string').map(file=>[file.path,file]));
    }
    function save(blob,name){
      if(!alive())return;const a=el('a'),url=URL.createObjectURL(blob);a.href=url;a.download=name;doc.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
    }
    const selected=()=>Array.from(list.querySelectorAll('input:checked'),i=>i.value);
    async function update(){
      if(root.KiCadUIIcons){formatIcon.replaceChildren(root.KiCadUIIcons.icon(format.value==='project'?'folder':'sheet'));}
      pngLabel.hidden=format.value!=='png';extentLabel.hidden=format.value!=='pdf';list.hidden=!(format.value==='files'||format.value==='pdf'&&extent.value==='selected');
      notes.textContent=format.value==='pdf'?'Searchable vector drawings with part properties and net links. Right-click properties are supported in the app PDF viewer; other PDF readers vary. Browser rendering may differ from native KiCad.':format.value==='project'?'Downloads the complete saved repository revision, including project assets. Nothing opens automatically.':'Selected files contain saved KiCad sources. External libraries and other assets are included only in the whole-project archive.';
      const ticket=++listTicket;
      status.textContent='';progress.hidden=true;
      if(!list.hidden){
        list.replaceChildren();generate.disabled=true;
        status.textContent='Loading file list…';
        try{
          const cached=await cachedFiles();
          let value,knownOnly=false;
          try{value=await load();}catch(error){
            const paths=[...cached.keys()].filter(format.value==='files'?nativePath:drawingPath);
            if(!paths.length)throw error;
            value={paths:paths.sort(),ref:scope.ref};knownOnly=true;
          }
          if(!alive()||ticket!==listTicket)return;
          selectionRef=value.ref;
          const paths=value.paths.filter(format.value==='files'?nativePath:drawingPath);
          if(paths.length>256)throw Error('This selection has more than 256 files; choose a smaller project.');
          for(const path of paths){
            const label=el('label'),input=el('input');input.type='checkbox';input.value=path;input.checked=true;
            label.append(input);if(root.KiCadUIIcons)label.append(root.KiCadUIIcons.icon(/\.kicad_pcb$/i.test(path)?'board':'sheet'));
            label.append(doc.createTextNode(path));list.append(label);
          }
          status.textContent=knownOnly?paths.length+' loaded files · full listing unavailable':paths.length+' files';
        }catch(error){if(alive()&&ticket===listTicket)status.textContent=error.message;}
        finally{if(ticket===listTicket)generate.disabled=false;}
      }else generate.disabled=false;
    }
    format.onchange=update;extent.onchange=update;
    const generate=button('Download',async()=>{
      if(busy)return;busy=true;generate.disabled=true;format.disabled=true;extent.disabled=true;pngExtent.disabled=true;
      progress.hidden=false;bar.value=0;advance(0,'Preparing download…');
      try{
        await paint();
        if(format.value==='png'){
          advance(15,'Capturing drawing…');await paint();
          const image=pngExtent.value==='viewport'?await captureViewport():root.KiCadReviewTools.drawingImage(getCanvas());
          advance(75,'Encoding PNG…');await paint();
          const blob=await new Promise((resolve,reject)=>image.canvas.toBlob(b=>b?resolve(b):reject(Error('PNG encoding failed.')),'image/png'));
          save(blob,'drawing.png');
        }else if(format.value==='project'){
          if(!options.remote)throw Error('Whole-project archives are available for remote repositories. Use selected KiCad files for this local project.');
          advance(15,'Pinning the archive revision…');
          const ref=commitRef(scope.ref)?scope.ref:(await load()).ref;
          if(!alive())return;
          const a=el('a');a.href=root.KiCadRevisionActions.archiveURL(scope,ref);a.rel='noopener noreferrer';a.download='';doc.body.append(a);a.click();a.remove();
          advance(100,'Archive handed to your browser. Check browser downloads for transfer progress.');return;
        }else{
          const cache=await cachedFiles();
          const pdf=format.value==='pdf',localPDF=pdf&&['current','loaded'].includes(extent.value);
          let paths,ref=scope.ref,contextPaths=[...cache.keys()];
          if(localPDF)paths=extent.value==='current'?[scope.file]:contextPaths.filter(drawingPath).sort();
          else if(format.value==='files'||extent.value==='selected'){
            ref=selectionRef;paths=selected();
            if(pdf&&pending){const value=await pending;contextPaths=value.paths;}
          }else{
            advance(5,'Checking the saved project file list…');
            let value;
            try{value=await load();}catch(error){throw Error(error.message+' Choose Loaded drawings or Current drawing to export the files already open.');}
            ref=value.ref;contextPaths=value.paths;
            paths=value.paths.filter(extent.value==='schematic'?p=>/\.kicad_sch$/i.test(p):drawingPath);
          }
          const drawings=paths.filter(drawingPath);
          if(pdf&&(!drawings.length||drawings.length>64))throw Error('Choose between 1 and 64 drawings.');
          // Cached project settings and schematic sheets supply context even for a single PDF page.
          const projectPath=(options.rootFile||scope.file).replace(/\.kicad_(sch|pcb)$/i,'.kicad_pro');
          const wanted=pdf?[...new Set([...drawings,...contextPaths.filter(p=>/\.kicad_sch$/i.test(p)||p===projectPath)])]:paths;
          const reusable=sameRef(ref,scope.ref)?cache:new Map();
          let reused=0;
          advance(10,'Collecting saved source files…');
          const saved=await sources(wanted,path=>{
            if(reusable.has(path)){reused++;return reusable.get(path);}
            if(extent.value==='loaded'&&pdf)throw Error('Loaded source unavailable: '+path);
            return request('project-file',{...scope,ref,file:path});
          },alive,(count,total)=>advance(10+count/total*(pdf?35:65),'Sources '+count+' / '+total+' · '+reused+' reused'));
          if(!alive())return;
          if(!pdf){
            advance(80,'Packaging ZIP…');await paint();
            save(new Blob([root.KiCadReviewTools.zipFiles(saved)],{type:'application/zip'}),'kicad-files.zip');
          }else{
            advance(46,'Preparing PDF renderer…');await paint();
            const url=path=>root.chrome?.runtime?.getURL?root.chrome.runtime.getURL(path):new URL(path,doc.baseURI).href;
            if(!root.KiCadInteractivePDF)await import(url('interactive-pdf.js'));
            const response=await fetch(url('vendor/pdfjs/standard_fonts/LiberationSans-Regular.ttf'));if(!response.ok)throw Error('PDF font unavailable.');
            const fontBytes=new Uint8Array(await response.arrayBuffer()),designs=new Map(),warnings=[];
            const byPath=new Map(saved.map(file=>[file.path,file]));
            const settings=byPath.get(projectPath);
            let textVariables;
            if(settings)try{textVariables=JSON.parse(settings.content)?.text_variables;}catch{/* Report settings issues with the model warnings. */}
            for(let i=0;i<drawings.length;i++){
              const path=drawings[i],file=byPath.get(path),renderer=/\.kicad_pcb$/i.test(path)?root.KiCadPCBRenderer:root.KiCadSchematicRenderer;
              if(!renderer?.build)throw Error('Drawing renderer unavailable for '+path);
              advance(49+24*i/drawings.length,'Preparing drawing '+(i+1)+' / '+drawings.length+' · '+path);await paint();
              const design=renderer.build(root.KiCadDesignDiff.parse(file.content),path,{sheetNumber:i+1,sheetCount:drawings.length,sheetName:path,textVariables:file.textVariables||textVariables});
              designs.set(path,design);warnings.push(...(design.warnings||[]).map(w=>path+': '+(typeof w==='string'?w:JSON.stringify(w))));
            }
            advance(74,'Indexing saved parts and nets…');await paint();
            const modelSources=saved.filter(f=>drawingPath(f.path)),model=root.KiCadDesignModel.buildProject(modelSources),netModel=root.KiCadNetModel.build(modelSources,designs);
            if(settings&&root.KiCadProjectSearch){try{const classes=root.KiCadProjectSearch.parseNetClasses(settings.content);warnings.push(...classes.warnings);for(const net of netModel.nets)net.netclass=root.KiCadProjectSearch.netClasses(net.name,classes);}catch(error){warnings.push('Net classes unavailable: '+error.message);}}
            warnings.push(...(model.warnings||[]),...(netModel.warnings||[]));
            const pages=drawings.map(path=>({path,design:designs.get(path),...(/\.kicad_pcb$/i.test(path)?{visibleLayers:['F.Cu','B.Cu','F.SilkS','B.SilkS','Edge.Cuts']}:{}),objects:model.objects.filter(o=>o.path===path),nets:netModel.nets.filter(n=>n.path===path)}));
            advance(79,'Writing searchable PDF…');await paint();
            const pdfOptions={fontBytes,onWarning:warning=>warnings.push(warning)};
            const bytes=root.KiCadInteractivePDF.createAsync?
              await root.KiCadInteractivePDF.createAsync(pages,pdfOptions,async(done,total,label)=>{advance(79+20*done/total,label);await paint();}):
              root.KiCadInteractivePDF.create(pages,pdfOptions);
            if(!alive())return;save(new Blob([bytes],{type:'application/pdf'}),'kicad-project.pdf');
            if(warnings.length){
              notes.textContent+='\n'+warnings.slice(0,100).join('\n');details.open=true;
              advance(100,'PDF prepared with '+warnings.length+' rendering/model warnings. Review export details.');return;
            }
          }
        }
        if(alive())advance(100,'Download prepared. Your browser handles saving.');
      }catch(error){if(alive())status.textContent=error.message;}
      finally{busy=false;generate.disabled=false;format.disabled=false;extent.disabled=false;pngExtent.disabled=false;}
    });
    generate.setAttribute('data-icon','download');
    const quickBom=button('Download BoM CSV',()=>{
      if(busy)return;
      try{
        const {name,text}=bomDownload(bomSource());
        let bridge;
        try{bridge=root.top?.AndroidKiCad||root.top?.KiViewIOS;}catch{}
        if(bridge?.exportText){
          if(new TextEncoder().encode(text).length>4*1024*1024)throw Error('BoM exceeds the mobile 4 MiB limit.');
          bridge.exportText(name,text,'text/csv');
        }else save(new Blob([text.startsWith('\uFEFF')?text:'\uFEFF'+text],{type:'text/csv;charset=utf-8'}),name);
        dialog.close();
      }catch(error){status.textContent=error.message;}
    });
    quickBom.title='Loaded drawings and active variant, including DNP parts. BoM exclusions are omitted.';
    footer.append(quickBom,generate);dialog.append(header,body,footer);
    dialog.addEventListener('close',()=>{dialog.remove();focus?.();},{once:true});doc.body.append(dialog);root.KiCadUIIcons?.decorate(dialog);dialog.showModal();format.focus?.();update();return dialog;
  }
  const api={open,inventory,sources,bomDownload};root.KiCadProjectDownload=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
