/* Bundled parser worker: no repository requests, credentials or dynamic code. */
'use strict';
importScripts('legacy-kicad.js','design-diff.js','design-model.js','file-compatibility.js','worksheet.js','layer-colors.js','pcb-renderer.js','net-model.js');
const loadedExtra=new Set();
const ensureScripts=(...names)=>{const missing=names.filter(n=>!loadedExtra.has(n));if(missing.length){importScripts(...missing);for(const n of missing)loadedExtra.add(n);}};
onmessage=event=>{
  try{
    const {job,payload}=event.data||{};let result;let transfers=[];
    if(job==='settings'){
      ensureScripts('project-settings.js');
      postMessage({stage:'Reading saved board settings…'});
      result=KiCadProjectSettings.parse(payload.content,{file:payload.file});
    }else if(job==='workspace-search'){
      ensureScripts('schematic-renderer.js','project-settings.js','project-search.js','draftsman-model.js','workspace-search.js');
      result=KiCadWorkspaceSearch.buildRecords(payload);
    }else if(job==='drawing'){
      const {files,rootFile,pcb,projectRootFile=rootFile}=payload;
      if(!pcb)ensureScripts('schematic-renderer.js');
      const phased=pcb&&event.data.previewDrawing===true;
      postMessage({stage:phased?'Reading saved board…':'Indexing saved project objects…'});
      if(phased)KiCadDesignModel.validateProjectPaths(files);
      const snapshot=KiCadDesignDiff.prepareProject(files,{forConnectivity:true,compactCopper:pcb});
      let model=phased?null:KiCadDesignModel.buildProject(files,null,snapshot,{forConnectivity:true});
      const file=files.find(f=>f.path===rootFile);
      if(!file)throw Error('The requested drawing is absent.');
      postMessage({stage:'Building drawing geometry…'});
      const sheets=files.filter(f=>/\.(kicad_sch|sch|schdoc|dsn|edf)$/i.test(f.path));
      const design=(pcb?KiCadPCBRenderer:KiCadSchematicRenderer).build(KiCadDesignDiff.preparedFile(snapshot,rootFile),rootFile,{packedZones:pcb,textVariables:file.textVariables,sheetNumber:sheets.findIndex(f=>f.path===rootFile)+1,sheetCount:sheets.length,sheetName:'/',...(globalThis.KiCadFileCompatibility?.textContext?.(files,rootFile,{rootFile,parse:(content,file)=>KiCadDesignDiff.preparedFile(snapshot,file.path)})||{})});
      if(design.packedZones)transfers=[...new Set(design.primitives.flatMap(primitive=>primitive.zoneCoordinates?[primitive.zoneCoordinates.buffer]:[]))];
      const rootAst=projectRootFile!==rootFile&&KiCadDesignDiff.preparedFile(snapshot,projectRootFile);
      const projectFonts=rootAst?KiCadFileCompatibility.embeddedFonts(rootAst):design.embeddedFonts;
      if(phased){
        if(KiCadPCBRenderer.packPrimitivesForTransfer){
          const previewDesign={...design,primitives:design.primitives};
          const packedBufs=KiCadPCBRenderer.packPrimitivesForTransfer(previewDesign);
          postMessage({drawing:{design:previewDesign,projectFonts}},transfers.concat(packedBufs));
        }else{
          postMessage({drawing:{design,projectFonts}},transfers);
        }
        transfers=[];
        postMessage({stage:'Indexing saved project objects…'});
        model=KiCadDesignModel.buildProject(files,null,snapshot,{forConnectivity:true});
      }
      postMessage({stage:'Resolving saved connectivity…'});
      const nets=KiCadNetModel.build(files,new Map([[rootFile,design]]),snapshot);
      result={model,rules:[...model._rules],nets};
      if(pcb&&nets?.nets?.length){
        // PCB connectivity uses primitive indices for fast structured cloning.
        const indices=new Map(design.primitives.map((primitive,index)=>[primitive,index]));
        for(const net of nets.nets)net.primitives=net.primitives.map(primitive=>indices.get(primitive));
      }
      if(pcb&&!phased&&KiCadPCBRenderer.packPrimitivesForTransfer){
        const packedBufs=KiCadPCBRenderer.packPrimitivesForTransfer(design);
        if(packedBufs.length)transfers=transfers.concat(packedBufs);
      }
      if(!phased)Object.assign(result,{design,projectFonts});
    }else throw Error('Unknown preparation job.');
    postMessage({ok:true,result},transfers);
  }catch(error){postMessage({ok:false,error:error.message||'KiCad preparation failed.'});}
};
