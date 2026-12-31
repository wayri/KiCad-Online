/* API-free GitHub drawing reads. Provider writes and issue actions are separate. */
((root) => {
  'use strict';
  const TYPES = new Set(['project','project-file','project-inventory','drawing-files','revision-resolve',
    'repository-tree','repo-model-index','repo-asset','pdf-file','project-search-files',
    'repository-branches','revision-branches','repository-history','revision-commits','rule-report']);
  function create({buffer,data=root.KiCadBrowserData,paths=root.KiCadGitHub}) {
    const SHA=/^[a-f0-9]{40}$/i;
    async function read(message,signal) {
      const {type,repository,ref='HEAD',file}=message;
      const formatOnly=type==='project-inventory'&&message.formatOnly===true;
      const analysisOnly=type==='project-inventory'&&!formatOnly&&message.analysisOnly===true;
      if(!TYPES.has(type)||!data.validRepository(repository)||!data.validRef(ref))throw Error('Invalid GitHub project read.');
      if(type==='repository-tree'){
        const directory=message.directory,page=message.page??1;
        if(directory!==undefined&&!root.KiCadGitHubSessionReader.safePath(directory,true))throw Error('Invalid repository directory.');
        if(!Number.isInteger(page)||page<1||page>100||directory===undefined&&page!==1)throw Error('Invalid repository page.');
      }
      if(type==='repo-model-index'){if(!SHA.test(ref))throw Error('Model discovery requires an immutable revision.');if(file!==undefined&&(!paths.filePath(file)||! /\.kicad_pcb$/i.test(file)))throw Error('Model discovery source must be a saved PCB path.');}
      if(type==='repository-history'&&message.page!==undefined&&(!Number.isInteger(message.page)||message.page<1||message.page>100))throw Error('Invalid repository page.');
      if(['project','project-file','project-inventory','drawing-files','project-search-files','revision-resolve','revision-commits','revision-branches'].includes(type)&&!paths.filePath(file))throw Error('Invalid GitHub project file.');
      if(type==='repository-history'||type==='revision-commits'){
        if(message.page!==undefined&&message.page!==1)throw Error('The GitHub website feed does not expose verified pagination. Enter a commit SHA to open older history.');
        const result=await buffer.history(repository,ref,signal);return {...result,...(type==='revision-commits'?{file,snapshotRef:SHA.test(ref)?ref.toLowerCase():result.commits[0]?.sha}: {})};
      }
      if(type==='repository-branches'||type==='revision-branches')return buffer.branches(repository,ref,signal);
      const snapshot=SHA.test(ref)?{sha:ref.toLowerCase()}:await buffer.resolve(repository,ref,signal);
      const sha=snapshot.sha;
      if(type==='revision-resolve')return {repository,ref,sha};
      const get=async(path,limit=data.fileByteLimit(path),withPages=false)=>{
        if(/\.(?:schdoc|pcbdoc)$/i.test(path)){
          const altium=root.KiCadAltiumImporter||(typeof require==='function'?require('./altium-importer.js'):null);
          if(!altium)throw Error('Experimental Altium importer is unavailable; reload the extension.');
          const asset=await buffer.asset(repository,sha,path,Math.min(limit,32*1024*1024),signal);
          if(!asset)return null;
          const bytes=root.atob?Uint8Array.from(root.atob(asset.base64),c=>c.charCodeAt(0)):new Uint8Array(Buffer.from(asset.base64,'base64'));
          return (/\.pcbdoc$/i.test(path)?altium.convertPcbDoc(bytes,path,{preservePaths:true}):altium.convertSchDoc(bytes,path,{preservePaths:true})).content;
        }
        if(/\.(?:dsn|edf|alg|mcm|brd)$/i.test(path)){
          const orcad=root.KiCadOrCadAllegroImporter||(typeof require==='function'?require('./orcad-allegro-importer.js'):null);
          if(orcad){
            const asset=await buffer.asset(repository,sha,path,Math.min(limit,32*1024*1024),signal);
            if(!asset)return null;
            const bytes=root.atob?Uint8Array.from(root.atob(asset.base64),c=>c.charCodeAt(0)):new Uint8Array(Buffer.from(asset.base64,'base64'));
            if(orcad.isOrCadSchematic(path)){
              const drawing=orcad.convertDsn(bytes,path,{preservePaths:true});
              return withPages ? drawing : drawing.content;
            }
            if(orcad.isAllegroBoard(path,bytes))return orcad.convertAllegroBoard(bytes,path,{preservePaths:true}).content;
            return new TextDecoder('utf-8').decode(bytes);
          }
        }
        return buffer.file(repository,sha,path,limit,signal);
      };
      if(type==='rule-report'){
        const path=message.reportPath;
        if(!paths.filePath(file)||!root.KiCadGitHubSessionReader.safePath(path)||!path.endsWith('.json'))throw Error('Invalid repository report path.');
        const content=await get(path,4*1024*1024);if(content===null)throw Error('Report was not found at this revision.');return {content,path};
      }
      if(type==='project-file'){
        let content;
        if(message.previewOnly===true){
          // Raw asset reads stay within the requested transfer limit. The
          // website text fallback may download a larger JSON blob envelope.
          if(/\.(?:schdoc|pcbdoc|dsn|edf|alg|mcm)$/i.test(file))throw Error('Converted Altium/OrCAD drawings do not support a bounded text preview.');
          const limit=data.PREVIEW_BYTE_LIMIT,asset=await buffer.asset(repository,sha,file,limit,signal);
          if(!asset)throw Error('Bounded project preview is unavailable at this commit.');
          const bytes=root.atob?Uint8Array.from(root.atob(asset.base64),c=>c.charCodeAt(0)):new Uint8Array(Buffer.from(asset.base64,'base64'));
          if(bytes.byteLength>limit)throw Error('Project preview exceeds 512 KiB.');
          content=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
        }else content=await get(file);
        if(content===null)throw Error('Project file is unavailable at this commit.');
        return {path:file,content,snapshotRef:sha};
      }
      if(type==='repo-asset'||type==='pdf-file'){
        const pdf=type==='pdf-file',path=message.file;
        if(!root.KiCadGitHubSessionReader.safePath(path)||!(pdf?/\.pdf$/i:/\.(?:step|stp|wrl|vrml|glb)$/i).test(path)||/[?%]/.test(path))throw Error('Invalid repository asset path.');
        const asset=await buffer.asset(repository,sha,path,pdf?24*1024*1024:8*1024*1024,signal);
        if(!asset)throw Error('Repository asset is unavailable at this commit.');
        const extension=path.split('.').pop().toLowerCase();return {...asset,mediaType:pdf?'application/pdf':extension==='glb'?'model/gltf-binary':['step','stp'].includes(extension)?'model/step':'model/vrml'};
      }
      if(type==='project'){
        // Follow saved Sheetfile references without first crawling unrelated repository folders.
        const listEntries=async(_repo,_sha,directory)=>(await buffer.directory(repository,sha,directory,signal)).items;
        const listDirectory=async(repo,ref,directory)=>(await listEntries(repo,ref,directory))
          .filter(item=>item.type==='file'&&/(?:\.kicad_sch|\.sch|\.schdoc)$/i.test(item.path)).map(item=>item.path);
        // Exact source reads and saved Sheetfile links do not require a usable
        // folder listing. Parent discovery below is optional and reports its own
        // omissions; a blocked/unhydrated tree must not prevent the file opening.
        let sources=await data.loadProject(repository,sha,file,(_repo,_sha,path)=>get(path,undefined,true),listDirectory,'github',null,listEntries);
        // A leaf may have its parent in a sibling folder. Only that unresolved
        // case needs wider discovery; opening a saved root follows its links first.
        if(/(?:\.kicad_sch|\.sch|\.schdoc)$/i.test(file)&&sources.length===1&&sources[0].path===file){
          try{
            const listing=await buffer.inventory(repository,sha,signal);
            const incomplete=listing.warnings?.some(warning=>/incomplete|limited|limit reached/i.test(warning));
            if(!incomplete)sources=await data.loadProject(repository,sha,file,(_repo,_sha,path)=>get(path,undefined,true),null,'github',async()=>listing.files.map(item=>item.path).filter(path=>/(?:\.kicad_sch|\.sch|\.schdoc)$/i.test(path)),listEntries);
            else sources[0].discoveryWarning='Parent-sheet discovery is incomplete. Open the saved root sheet to follow its full hierarchy.';
          }catch(error){if(signal?.aborted||/invalid|unsafe|different revision|mismatch/i.test(error.message))throw error;sources[0].discoveryWarning='Parent-sheet discovery is incomplete. Open the saved root sheet to follow its full hierarchy.';}
        }
        Object.defineProperty(sources,'recentSnapshotRef',{value:sha});return sources;
      }
      const scopedModels=type==='repo-model-index'&&file!==undefined&&typeof buffer.modelInventory==='function';
      let rawInventory;
      try{
        rawInventory=scopedModels?await buffer.modelInventory(repository,sha,file,signal):await buffer.inventory(repository,sha,signal,['project-inventory','drawing-files','project-search-files'].includes(type)?{directory:file.split('/').slice(0,-1).join('/'),scoped:!analysisOnly&&!formatOnly,...(analysisOnly?{analysisOnly,sourceFile:file}:{})}:{});
      }catch(error){
        // A known project can open without folder HTML. Probe only its exact
        // same-stem companions, at the already resolved commit, through the same
        // bounded session transport. Never turn an access denial into discovery.
        if(signal?.aborted||formatOnly||type!=='project-inventory'||!/(?:\.kicad_pro|\.pro)$/i.test(file)||!['GITHUB_PAGE_TOO_LARGE','GITHUB_TREE_UNAVAILABLE','GITHUB_TREE_INCOMPLETE','GITHUB_JSON_PAYLOAD_LIMIT'].includes(error?.code))throw error;
        if(await get(file)===null)throw Error('Project file is unavailable at this commit.');
        const verified=[{path:file,size:0}],modern=/\.kicad_pro$/i.test(file),stem=file.replace(modern?/\.kicad_pro$/i:/\.pro$/i,'');
        for(const suffix of modern?['.kicad_sch','.kicad_pcb']:['.sch','.brd']){
          if(signal?.aborted)throw Object.assign(Error('Project loading cancelled.'),{name:'AbortError'});
          const path=stem+suffix;
          if(await get(path)!==null)verified.push({path,size:0});
        }
        rawInventory={snapshotRef:sha,files:verified,warnings:['Project inventory is incomplete because GitHub folder metadata is unavailable. Only the project and verified same-name drawings are listed; saved subsheet references are followed when opening the schematic.']};
      }
      const normalize=root.KiCadGitHubProjectBuffer?.normalizeInventory||(typeof require==='function'?require('./github-project-buffer.js').normalizeInventory:null),inventory=normalize?normalize(rawInventory,sha):rawInventory,warnings=[...(inventory.warnings||[])];
      const files=inventory.files.filter(item=>paths.filePath(item.path));
      if(type==='project-inventory'){
        if(formatOnly)return {format:data.projectFormat([file,...files]),snapshotRef:sha};
        if(!analysisOnly)return {files,snapshotRef:sha,warnings};
        const candidates=data.sortAnalysisFiles(files.filter(item=>data.analysisPath(item.path)),file);
        const truncated=Boolean(inventory.truncated||warnings.some(warning=>/incomplete|limited|limit reached/i.test(warning)));
        return {files:candidates,snapshotRef:sha,warnings,truncated};
      }
      const incomplete=warnings.some(warning=>/incomplete|limited|limit reached/i.test(warning));
      if(type==='repo-model-index')return {paths:incomplete?[]:inventory.files.map(item=>item.path).filter(path=>/\.(step|stp|wrl|vrml|glb)$/i.test(path)),snapshotRef:sha,...(scopedModels?{scopeDirectory:inventory.scopeDirectory}:{}),warnings:incomplete?[...warnings,'Library model matching is disabled for an incomplete inventory; explicit saved paths remain available.']:warnings};
      if(type==='drawing-files'){
        const drawing=path=>/(?:\.kicad_(?:sch|pcb)|\.(?:sch|brd|schdoc|pcbdoc))$/i.test(path),board=path=>/\.(?:kicad_pcb|brd|pcbdoc)$/i.test(path),candidates=new Set(files.map(item=>item.path).filter(drawing));
        // Projects commonly keep their PCB and schematic in sibling folders.
        // Prefer the cheap local inventory; widen once only when it contains no
        // opposite drawing type. These are candidates, never identity matches.
        if(![...candidates].some(path=>board(path)!==board(file))){
          try{const raw=await buffer.inventory(repository,sha,signal,{directory:file.split('/').slice(0,-1).join('/')}),wide=normalize?normalize(raw,sha):raw;for(const item of wide.files)if(paths.filePath(item.path)&&drawing(item.path))candidates.add(item.path);warnings.push(...(wide.warnings||[]));}
          catch(error){if(signal?.aborted||/invalid|unsafe|different revision|mismatch/i.test(error.message))throw error;warnings.push('Companion drawing discovery is incomplete ('+error.message+'). Select the paired drawing explicitly.');}
        }
        return {files:[...candidates].sort(),snapshotRef:sha,warnings:[...new Set(warnings)]};
      }
      if(type==='repository-tree'){
        const directory=message.directory;
        if(directory!==undefined&&!root.KiCadGitHubSessionReader.safePath(directory,true))throw Error('Invalid repository directory.');
        const page=message.page??1;
        if(!Number.isInteger(page)||page<1||page>100||directory===undefined&&page!==1)throw Error('Invalid repository page.');
        const all=(inventory.entries||inventory.files.map(item=>({...item,type:'file'})))
          .filter(item=>directory===undefined||item.path.split('/').slice(0,-1).join('/')===directory)
          .map(item=>({path:item.path,type:item.type==='directory'?'tree':item.type==='submodule'?'commit':'blob',mode:item.type==='symlink'?'120000':item.type==='directory'?'040000':item.type==='submodule'?'160000':'100644',size:0}));
        const entries=directory===undefined?all:all.slice((page-1)*100,page*100),hasMore=directory!==undefined&&page*100<all.length;
        return {repository,ref,sha,snapshotRef:sha,directory:directory||'',entries,truncated:incomplete,hasMore,nextPage:hasMore?page+1:null,warnings};
      }
      const sources=[],settings=[],limit=64*1024*1024,budget=96*1024*1024;let bytes=0;
      const drawings=files.filter(item=>data.validPath(item.path)).sort((a,b)=>(b.path===file?1:0)-(a.path===file?1:0));
      for(const item of drawings.slice(0,32)){
        if(item.size>limit){warnings.push(`${item.path}: exceeds the 64 MiB search size limit.`);continue;}
        if(bytes>=budget){warnings.push('Project search reached its source byte budget.');break;}
        try{const content=await get(item.path,Math.min(limit,budget-bytes));if(content===null){warnings.push(`${item.path}: source unavailable.`);continue;}const size=new TextEncoder().encode(content).byteLength;
          if(bytes+size>budget){warnings.push('Project search reached its source byte budget.');break;}bytes+=size;sources.push({path:item.path,content});
        }catch(error){if(signal?.aborted)throw error;warnings.push(`${item.path}: ${error.message}`);}
      }
      for(const item of files.filter(item=>/\.kicad_pro$/i.test(item.path)).slice(0,8)){try{const content=await get(item.path,1024*1024);if(content!==null)settings.push({path:item.path,content});}catch(error){if(signal?.aborted)throw error;warnings.push(`${item.path}: ${error.message}`);}}
      if(drawings.length>32)warnings.push('Search loads at most 32 drawing files.');
      return {files:sources,settings,inventory:files,snapshotRef:sha,totalDrawings:drawings.length,warnings};
    }
    return {read};
  }
  root.KiCadGitHubProjectView={create,types:TYPES};
  if(typeof module==='object'&&module.exports)module.exports=root.KiCadGitHubProjectView;
})(typeof globalThis==='object'?globalThis:this);
