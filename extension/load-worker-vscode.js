/* Self-contained VS Code preparation worker. Regenerate with scripts/build_load_worker.py. */
/* Bounded read-only adapter for saved Eeschema v2/v4 schematics and cache libraries.
   Source remains unchanged; unsupported records produce visible diagnostics. */
((root)=>{'use strict';
 const MAX_BYTES=8*1024*1024,MAX_LINES=150000,MM=.0254;
 const q=quoted=>({quoted:String(quoted??'')}),mm=x=>{const n=Number(x);if(!Number.isFinite(n)||Math.abs(n)>1e8)throw Error('Invalid legacy schematic coordinate.');return Math.round(n*MM*1e8)/1e8;};
 const tokens=line=>[...line.matchAll(/"((?:\\.|[^"\\])*)"|([^\s]+)/g)].map(m=>m[1]!==undefined?m[1].replace(/\\(["\\])/g,'$1'):m[2]);
 const at=(x,y,angle=0)=>['at',mm(x),mm(y),angle],effects=(size=50,hide=false)=>['effects',['font',['size',mm(size),mm(size)]],...(hide?['hide']:[])];
 function lines(source){if(typeof source!=='string'||new TextEncoder().encode(source).length>MAX_BYTES)throw Error('Legacy schematic/library exceeds its size limit.');const result=source.replace(/^\uFEFF/,'').split(/\r?\n/);if(result.length>MAX_LINES)throw Error('Legacy schematic/library exceeds its line limit.');return result;}
 function bitmap(input,start,end){
  let position,scale=1,dataStarted=false,dataEnded=false,byteCount=0;
  const parts=[];
  for(let i=start;i<end;i++){
   const line=input[i].trim();
   if(!line)continue;
   if(line==='EndData'&&dataStarted&&!dataEnded){dataEnded=true;continue;}
   if(dataStarted&&!dataEnded){
    if(!/^[0-9a-f]{2}(?:\s+[0-9a-f]{2})*$/i.test(line))throw Error('Invalid saved bitmap bytes.');
    const bytes=line.match(/[0-9a-f]{2}/gi);
    byteCount+=bytes.length;
    if(byteCount>4*1024*1024)throw Error('Saved bitmap exceeds its 4 MiB limit.');
    for(let at=0;at<bytes.length;at+=8192)parts.push(String.fromCharCode(...bytes.slice(at,at+8192).map(byte=>parseInt(byte,16))));
    continue;
   }
   const [key,x,y]=tokens(line);
   if(key==='Pos'&&x!==undefined&&y!==undefined)position=at(x,y);
   if(key==='Scale'&&x!==undefined)scale=Number(x);
   if(key==='Data'&&!dataStarted)dataStarted=true;
  }
  if(!position||!parts.length||!dataEnded||!Number.isFinite(scale)||scale<=0)throw Error('Invalid saved bitmap placement or data.');
  return ['image',position,['scale',scale],['uuid',q('legacy-bitmap-'+start)],['data',q(btoa(parts.join('')))]];
 }
 function libraries(sources,warn){
  const result=new Map();let total=0;
  if(!Array.isArray(sources))return result;
  if(sources.length>16)throw Error('Too many legacy symbol libraries.');
  for(const entry of sources){const source=typeof entry==='string'?entry:entry?.content;if(typeof source!=='string')continue;total+=source.length;if(total>16*1024*1024)throw Error('Legacy symbol libraries exceed their combined limit.');
   let definition=null,aliases=[],drawing=false,units=new Map();
   for(const line of lines(source)){const t=tokens(line),type=t[0];if(!type||type[0]==='#')continue;
    if(type==='DEF'){
     // A leading tilde hides the value field and is not part of the library ID.
     if(t[1]?.startsWith('~'))t[1]=t[1].slice(1);
     definition=t;aliases=[];units=new Map();continue;}if(!definition)continue;
    if(type==='ALIAS'){aliases.push(...t.slice(1));continue;}if(type==='DRAW'){drawing=true;continue;}if(type==='ENDDRAW'){drawing=false;continue;}
    if(type==='ENDDEF'){const name=definition[1],body=['symbol',q(name),...(definition[9]==='P'?[['power']]:[]),...(definition[5]==='N'?[['pin_numbers','hide']]:[]),...(definition[6]==='N'?[['pin_names','hide']]:[]),...units.values()];for(const alias of [name,...aliases])if(!result.has(alias))result.set(alias,body);definition=null;continue;}
    if(!drawing)continue;
    const add=(unit,style,node)=>{const key=unit+'_'+style;if(!units.has(key))units.set(key,['symbol',q(definition[1]+'_'+key)]);units.get(key).push(node);};
    const stroke=width=>['stroke',['width',Math.max(mm(width||6),.01)]],fill=code=>['fill',['type',code==='F'?'outline':code==='f'?'background':'none']];
    if(type==='S')add(t[5],t[6],['rectangle',['start',mm(t[1]),mm(t[2])],['end',mm(t[3]),mm(t[4])],stroke(t[7]),fill(t[8])]);
    else if(type==='C')add(t[4],t[5],['circle',['center',mm(t[1]),mm(t[2])],['radius',mm(t[3])],stroke(t[6]),fill(t[7])]);
    else if(type==='P'){const count=Number(t[1]);if(!Number.isInteger(count)||count<2||count>10000||t.length<5+2*count)throw Error('Invalid legacy library polyline.');add(t[2],t[3],['polyline',['pts',...Array.from({length:count},(_,i)=>['xy',mm(t[5+i*2]),mm(t[6+i*2])])],stroke(t[4]),fill(t[5+count*2])]);}
    else if(type==='A'){
     const cx=mm(t[1]),cy=mm(t[2]),radius=mm(t[3]),start=Number(t[4])*Math.PI/1800,end=Number(t[5])*Math.PI/1800;
     let sweep=end-start;while(sweep<0)sweep+=Math.PI*2;
     const xy=a=>[cx+radius*Math.cos(a),cy+radius*Math.sin(a)];
     add(t[6],t[7],['arc',['start',...xy(start)],['mid',...xy(start+sweep/2)],['end',...xy(start+sweep)],stroke(t[8]),fill(t[9])]);
    }else if(type==='X'){
     const pinTypes={I:'input',O:'output',B:'bidirectional',T:'tri_state',P:'passive',U:'unspecified',W:'power_in',w:'power_out',C:'open_collector',E:'open_emitter',N:'no_connect'},angle={R:0,U:90,L:180,D:270}[t[6]];
     const styles={'':'line',I:'inverted',C:'clock',CI:'inverted_clock',L:'input_low',CL:'clock_low',V:'output_low',F:'edge_clock_high',X:'non_logic'},raw=t[12]||'',hidden=raw.includes('N'),style=styles[raw.replace(/N/g,'')];
     if(angle===undefined||!style){warn('Unsupported legacy pin orientation/style omitted: '+t[1]);continue;}
     add(t[9],t[10],['pin',pinTypes[t[11]]||'unspecified',style,at(t[3],t[4],angle),['length',mm(t[5])],['name',q(t[1]),effects(t[8])],['number',q(t[2]),effects(t[7])],...(hidden?['hide']:[])]);
    }else if(type==='T'){warn('Legacy library text is omitted; convert a copy in KiCad for complete typography.');}
    else warn('Unsupported legacy library graphic '+type+' omitted.');
   }
  }
  return result;
 }
 function parse(source,options={}){
  const input=lines(source);if(!/^EESchema Schematic File Version [24]\b/.test(input[0]))throw Error('Only legacy Eeschema v2/v4 schematics are supported.');
  const diagnostics=new Set(['Restricted legacy schematic preview: only recognized saved records and supplied cache-library graphics are rendered. Convert a separate copy in KiCad for a complete modern preview.']);
  const warn=text=>{if(diagnostics.size<200)diagnostics.add(text);},defs=libraries(options.libraries,warn),ast=['kicad_sch',['version',Number(input[0].match(/\d+$/)[0])],['legacy_source',q(input[0])]],embedded=['lib_symbols'],placed=[];
  const property=(name,text,x,y,size=50,hide=false,angle=0)=>['property',q(name),q(text),at(x,y,angle),effects(size,hide)];
  function block(start,end){const result=[];let i=start;for(;i<input.length&&input[i]!==end;i++)result.push(tokens(input[i]));if(i===input.length)throw Error('Incomplete legacy schematic '+end+' block.');return {records:result,end:i};}
  for(let i=1;i<input.length;i++){
   const t=tokens(input[i]),type=t[0];if(!type||type[0]==='#')continue;
   if(type==='$Descr'){ast.push(['paper',q(t[1])]);continue;}
   if(/^Comment[1-9]$/.test(type)){let title=ast.find(x=>Array.isArray(x)&&x[0]==='title_block');if(!title){title=['title_block'];ast.push(title);}title.push(['comment',Number(type.slice(7)),q(t[1])]);continue;}
   if(['Title','Date','Rev','Comp'].includes(type)){let title=ast.find(x=>Array.isArray(x)&&x[0]==='title_block');if(!title){title=['title_block'];ast.push(title);}title.push([{Title:'title',Date:'date',Rev:'rev',Comp:'company'}[type],q(t[1])]);continue;}
   if(type==='Wire'||type==='Entry'){
    const next=tokens(input[++i]||'');if(next.length!==4)throw Error('Invalid legacy wire record.');
    const [x,y,x2,y2]=next.map(mm);
    if(t[2]!=='Line'||!['Bus','Wire','Notes'].includes(t[1])||(type==='Entry'&&t[1]==='Notes')){warn('Unsupported legacy line omitted.');continue;}
    if(type==='Entry'&&t[1]==='Wire'){
     ast.push(['bus_entry',['at',x,y],['size',mm(next[2]-next[0]),mm(next[3]-next[1])]]);
     continue;
    }
    // Notes are graphical strokes. Treating them as wires creates false connectivity.
    const kind={Bus:'bus',Wire:'wire',Notes:'polyline'}[t[1]];
    ast.push([kind,['pts',['xy',x,y],['xy',x2,y2]]]);continue;
   }
   if(type==='Connection'||type==='NoConn'){ast.push([type==='Connection'?'junction':'no_connect',at(t[2],t[3])]);continue;}
   if(type==='Text'){
    const text=input[++i]??'',kind={Label:'label',GLabel:'global_label',HLabel:'hierarchical_label',Notes:'text'}[t[1]];
    if(!kind){warn('Unsupported legacy text record '+t[1]+' omitted.');continue;}
    // Legacy global and hierarchical connectors use 0 for left, 2 for right.
    // Plain labels and notes use the opposite horizontal convention.
    const connector=kind==='global_label'||kind==='hierarchical_label';
    const spin=Number(t[4]),angle=(connector?[180,90,0,270]:[0,90,180,270])[spin];
    if(angle===undefined){warn('Unsupported legacy text orientation omitted.');continue;}
    const shape={Input:'input',Output:'output',BiDi:'bidirectional',TriState:'tri_state',UnSpc:'passive'}[t[6]];
    if(!['text','label'].includes(kind)&&!shape)warn('Unknown legacy label shape '+t[6]+'; passive outline used.');
    const style=effects(t[5]);
    if(!connector)style.push(['justify',spin<2?'left':'right','bottom']);
    ast.push([kind,q(text.replace(/\\n/g,'\n')),at(t[2],t[3],connector?angle:angle%180),style,...(connector?[['shape',shape||'passive']]:[])]);continue;
   }
   if(type==='$Sheet'){
    const b=block(i+1,'$EndSheet');i=b.end;const r=b.records,S=r.find(x=>x[0]==='S'),U=r.find(x=>x[0]==='U');if(!S)throw Error('Legacy sheet has no bounds.');const sheet=['sheet',at(S[1],S[2]),['size',mm(S[3]),mm(S[4])],['uuid',q(U?.[1]||'legacy-sheet-'+i)]];
    for(const f of r.filter(x=>/^F\d+$/.test(x[0]))){
     if(f[0]==='F0'||f[0]==='F1'){
      // Legacy files store sizes only. Anchor the name above and file below the sheet.
      const name=f[0]==='F0',style=effects(f[2]);
      style.push(['justify','left',name?'bottom':'top']);
      sheet.push(['property',q(name?'Sheetname':'Sheetfile'),q(f[1]),at(S[1],name?S[2]:Number(S[2])+Number(S[4])),style]);
     }else{
      const side=f[3],angle={L:180,R:0,U:90,D:270}[side];
      sheet.push(['pin',q(f[1]),{I:'input',O:'output',B:'bidirectional',T:'tri_state',U:'passive'}[f[2]]||'passive',at(f[4],f[5],angle??0),effects(f[6])]);
     }
    }
    ast.push(sheet);continue;
   }
   if(type==='$Comp'){
    const b=block(i+1,'$EndComp');i=b.end;const r=b.records,L=r.find(x=>x[0]==='L'),U=r.find(x=>x[0]==='U'),P=r.find(x=>x[0]==='P');if(!L||!P)throw Error('Incomplete legacy component.');const id=L[1],matrix=r.find(x=>x.length===4&&x.every(n=>/^-?\d+$/.test(n)))?.map(Number)||[1,0,0,-1];let orientation=null;
    for(const angle of [0,90,180,270])for(const mirror of ['', 'x','y']){const rad=angle*Math.PI/180,c=Math.round(Math.cos(rad)),s=Math.round(Math.sin(rad)),sx=mirror==='y'?-1:1,sy=mirror==='x'?-1:1,actual=[sx*c,-sx*s,-sy*s,-sy*c];if(matrix.every((n,j)=>n===actual[j]))orientation={angle,mirror};}
    if(!orientation){warn('Legacy component '+id+' has an unsupported orientation and is omitted.');continue;}
    const node=['symbol',['lib_id',q(id)],at(P[1],P[2],orientation.angle),['unit',Number(U?.[1]||1)],['convert',Number(U?.[2]||1)],['uuid',q(U?.[3]||'legacy-component-'+i)],...(orientation.mirror?[['mirror',orientation.mirror]]:[])];
    for(const f of r.filter(x=>x[0]==='F')){const name=['Reference','Value','Footprint','Datasheet'][Number(f[1])]||f[11]||'Field'+f[1];node.push(property(name,f[2],f[4],f[5],f[6],f[7]!=='0000',(((f[3]==='V'?90:0)-orientation.angle)%180+180)%180));}
    const definition=defs.get(id)||defs.get(id.split(':').pop());if(definition){if(!placed.includes(id)){embedded.push(['symbol',q(id),...definition.slice(2)]);placed.push(id);}}else warn('Missing saved legacy library definition for '+id+': symbol body and pins omitted; fields remain visible.');ast.push(node);continue;
   }
   if(type==='$Bitmap'){
    const end=input.indexOf('$EndBitmap',i+1);
    if(end<0){warn('Legacy bitmap omitted: missing block terminator.');break;}
    try{ast.push(bitmap(input,i+1,end));}catch(error){warn('Legacy bitmap omitted: '+error.message);}
    i=end;
   }
  }
  if(!input.some(line=>line==='$EndSCHEMATC'))throw Error('Incomplete legacy schematic terminator.');
  ast.push(embedded,...[...diagnostics].map(text=>['legacy_diagnostic',q(text)]));return ast;
 }
 function sheetFiles(source){const input=lines(source),names=[];let sheet=false;for(const line of input){if(line==='$Sheet')sheet=true;else if(line==='$EndSheet')sheet=false;else if(sheet){const t=tokens(line);if(t[0]==='F1')names.push(t[1]);}}return names;}
 root.KiCadLegacy={parse,sheetFiles};if(typeof module==='object'&&module.exports)module.exports=root.KiCadLegacy;
})(globalThis);

;
/* Saved KiCad object comparison. Browser-only; no geometry renderer required. */
((root) => {
  "use strict";
  const MAX_FILE = 8 * 1024 * 1024;
  const MAX_PROJECT = 512 * 1024 * 1024;
  const MAX_MODERN_FILE = 256 * 1024 * 1024;
  const sourceByteLimit = path => /\.(?:kicad_(?:pcb|sch)|schdoc|pcbdoc)$/i.test(path) ? MAX_MODERN_FILE : MAX_FILE;
  const MAX_FILES = 128;
  const MAX_RENDER_PRIMITIVES = 1500000;
  const MAX_DEPTH = 96;
  const MAX_NODES = 1000000;
  const MAX_PACKED_FILL_POINTS = 8000000;
  const SCHEMATIC = new Set(["symbol", "sheet", "wire", "bus", "bus_entry", "label",
    "global_label", "hierarchical_label", "junction", "no_connect", "text", "text_box",
    "polyline", "rectangle", "circle", "arc", "bezier", "image", "rule_area",
    "netclass_flag", "directive_label"]);
  const BOARD = new Set(["module", "footprint", "segment", "arc", "via", "zone", "gr_line",
    "gr_rect", "gr_circle", "gr_arc", "gr_poly", "gr_curve", "gr_text", "gr_text_box",
    "gr_bitmap", "dimension", "target"]);
  const OMIT = new Set(["uuid", "tstamp", "filled_polygon", "fill_segments"]);
  const NUMBER = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/;

  // KiCad files are overwhelmingly ASCII. Keep the same ECMAScript whitespace
  // grammar without constructing/testing a regular expression for every byte.
  // Count source bytes without allocating a second full-size UTF-8 buffer.
  function sourceByteLength(source) {
    if(typeof source!=='string')throw new TypeError('KiCad source must be a string.');
    if(!/[^\x00-\x7f]/.test(source))return source.length;
    let bytes=source.length;
    for(let i=0;i<source.length;i++){
      const code=source.charCodeAt(i);if(code<128)continue;
      if(code<2048){bytes++;continue;}
      if(code>=0xd800&&code<=0xdbff&&i+1<source.length){const next=source.charCodeAt(i+1);if(next>=0xdc00&&next<=0xdfff){bytes+=2;i++;continue;}}
      bytes+=2;
    }
    return bytes;
  }

  const spaceCode=code=>code===32||(code>=9&&code<=13)||(code>127&&/\s/.test(String.fromCharCode(code)));
  const LEXICAL_TAGS=new Set(["uuid","tstamp","tedit","path","lib_id","host","generator","generator_version"]);
  const LEXICAL_FIRST_ARG=new Set(["module","footprint","symbol","gr_text","pad"]);
  const METADATA_FIELDS=new Set(["version","generator","generator_version","uuid","paper","title_block","property","sheet","symbol","footprint","module","sheet_instances","legacy_source","legacy_diagnostic"]);
  const BOM_FIELDS=new Set([...METADATA_FIELDS,"lib_symbols","variants"]);
  const BOM_RECORDS=new Set(["symbol","sheet","footprint","module"]);
  const METADATA_OBJECT_FIELDS=new Set(["property","uuid","path","instances"]);
  // Scan common saved contours directly into bounded numeric batches. Let the
  // ordinary parser handle unfamiliar forms without dropping their fields.
  function readPackedFill(source, start, point, remaining) {
    const len = source.length;
    let i = start, count = 0, batch;
    const batches = [], batchSize = 4096;
    while (i < len) {
      let code = source.charCodeAt(i);
      if (code === 32 || (code >= 9 && code <= 13) || (code > 127 && spaceCode(code))) { i++; continue; }
      if (code === 59) { const end = source.indexOf('\n', i); i = end < 0 ? len : end + 1; continue; }
      if (code === 41) {
        if (count < 3) return null;
        const points = new Float64Array(count * 2);
        for (let bi = 0; bi < batches.length; bi++) {
          const offset = bi * batchSize * 2;
          points.set(batches[bi].subarray(0, points.length - offset), offset);
        }
        return {points, end:i + 1, count};
      }
      let x, y, nextI = -1;
      // Fast zero-RegExp path for standard `(xy <num> <num>)` vertices.
      if (code === 40 && i + 5 < len && source.charCodeAt(i + 1) === 120 && source.charCodeAt(i + 2) === 121) {
        let j = i + 3;
        let c = source.charCodeAt(j);
        if (c === 32 || (c >= 9 && c <= 13)) {
          while (j < len && ((c = source.charCodeAt(j)) === 32 || (c >= 9 && c <= 13))) j++;
          const x0 = j;
          while (j < len && (c = source.charCodeAt(j)) !== 32 && c !== 41 && !(c >= 9 && c <= 13)) j++;
          const x1 = j;
          while (j < len && ((c = source.charCodeAt(j)) === 32 || (c >= 9 && c <= 13))) j++;
          const y0 = j;
          while (j < len && (c = source.charCodeAt(j)) !== 32 && c !== 41 && !(c >= 9 && c <= 13)) j++;
          const y1 = j;
          while (j < len && ((c = source.charCodeAt(j)) === 32 || (c >= 9 && c <= 13))) j++;
          if (j < len && source.charCodeAt(j) === 41 && x1 > x0 && y1 > y0) {
            const xs = source.slice(x0, x1), ys = source.slice(y0, y1);
            x = Number(xs); y = Number(ys);
            if (Number.isFinite(x) && Number.isFinite(y)) nextI = j + 1;
          }
        }
      }
      if (nextI < 0) {
        point.lastIndex = i;
        const match = point.exec(source);
        if (!match) return null;
        x = Number(match[1]); y = Number(match[2]);
        if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("Invalid numeric KiCad value.");
        nextI = point.lastIndex;
      }
      if (count >= remaining) throw new Error("KiCad board exceeds the saved copper limit of 8 million vertices.");
      const offset = count % batchSize;
      if (!offset) {
        batch = new Float64Array(Math.min(32, remaining - count) * 2);
        batches.push(batch);
      } else if (offset * 2 === batch.length) {
        const next = new Float64Array(Math.min(batch.length * 2, batchSize * 2, (remaining - count + offset) * 2));
        next.set(batch);
        batch = next;
        batches[batches.length - 1] = batch;
      }
      batch[offset * 2] = x;
      batch[offset * 2 + 1] = y;
      count++;
      i = nextI;
    }
    return null;
  }
  // Packed points are private to prepared viewer trees. Comparison keeps the saved AST shape.
  function packSavedFill(form) {
    if (form.length < 4) return 0;
    for (let i = 1; i < form.length; i++) {
      const point = form[i];
      if (!Array.isArray(point) || point.length !== 3 || point[0] !== 'xy' ||
          !Number.isFinite(point[1]) || !Number.isFinite(point[2])) return 0;
    }
    const coordinates = new Float64Array((form.length - 1) * 2);
    for (let i = 1; i < form.length; i++) {
      coordinates[(i - 1) * 2] = form[i][1];
      coordinates[(i - 1) * 2 + 1] = form[i][2];
    }
    form.length = 1;
    form.push(coordinates);
    return coordinates.length / 2;
  }
  function parse(source, options = {}) {
    if (typeof source !== "string") throw new TypeError("KiCad source must be a string.");
    if (/^\s*PCBNEW-BOARD/.test(source))throw Error('Legacy .brd boards are detected but this drawing format is not yet rendered. Open and save a separate .kicad_pcb copy in KiCad.');
    if (/^\s*EESchema Schematic File Version [24]\b/.test(source)) {
      const legacy=root.KiCadLegacy||(typeof module==='object'&&module.exports?require('./legacy-kicad.js'):null);
      if(!legacy)throw Error('Legacy schematic adapter is unavailable; reload the extension.');
      return legacy.parse(source,options);
    }
    const board = /^\s*\(kicad_pcb(?:\s|\))/.test(source);
    const modern = board || /^\s*\(kicad_sch(?:\s|\))/.test(source);
    const byteLimit=modern?MAX_MODERN_FILE:MAX_FILE;
    // UTF-8 uses at most three bytes per UTF-16 code unit. Avoid a full-size
    // temporary byte array when that upper bound already proves the input fits.
    if(source.length>byteLimit||source.length>byteLimit/3&&sourceByteLength(source)>byteLimit)throw new Error("KiCad file exceeds browser parser size limits.");
    const nodeLimit = modern ? 12000000 : MAX_NODES;
    const stack = [], roots = [];
    const coordinate = /\(\s*xy\s+([-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?)\s+([-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?)\s*\)/y;
    const pointsHeader = /\(\s*pts(?=\s|\(|\)|;)/y;
    let i = 0, nodes = 0, packedPoints = 0, skippedDepth=0;
    const isSavedZoneFill = () => board && options.compactCopper && !options.metadataOnly &&
      stack.length === 3 && stack[1][0] === 'zone' && stack[2][0] === 'filled_polygon';
    const append = (item) => {
      if(skippedDepth)return;
      if (++nodes > nodeLimit) throw new Error("KiCad file has too many S-expression nodes.");
      (stack.length ? stack[stack.length - 1] : roots).push(item);
    };
    const len = source.length;
    while (i < len) {
      const code = source.charCodeAt(i);
      if (code === 32 || (code >= 9 && code <= 13) || (code > 127 && spaceCode(code))) { i++; continue; }
      if((code===60||code===62)&&/^(?:<{7,}|>{7,})(?:\s|$)/.test(source.slice(i,i+120)))throw new Error("Unresolved Git merge conflict at line "+(source.slice(0,i).split("\n").length)+". Resolve the conflict in a separate copy before viewing.");
      if (code === 59) { const nl = source.indexOf("\n", i); i = nl < 0 ? len : nl + 1; continue; }
      if (code === 40) {
        if (stack.length >= MAX_DEPTH) throw new Error("KiCad S-expression is too deep.");
        if (isSavedZoneFill()) {
          pointsHeader.lastIndex = i;
          if (pointsHeader.test(source)) {
            const fill = readPackedFill(source, pointsHeader.lastIndex, coordinate, MAX_PACKED_FILL_POINTS - packedPoints);
            if (fill) {
              packedPoints += fill.count;
              nodes++; // The pts head plus the retained form.
              append(['pts', fill.points]);
              i = fill.end;
              continue;
            }
          }
        }
        if (!skippedDepth && !options.metadataOnly && stack.length && i + 2 < len && source.charCodeAt(i + 1) === 120 && source.charCodeAt(i + 2) === 121) {
          coordinate.lastIndex = i;
          const match = coordinate.exec(source);
          if (match) {
            const x = Number(match[1]), y = Number(match[2]);
            if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("Invalid numeric KiCad value.");
            nodes += 3; // Form name and both coordinates; append counts the form itself.
            append(['xy', x, y]);
            i = coordinate.lastIndex;
            continue;
          }
        }
        if((options.metadataOnly||options.forBom)&&!skippedDepth){let allowed=null;
          if(stack.length===1)allowed=options.forBom?BOM_FIELDS:METADATA_FIELDS;
          else if(options.metadataOnly&&stack.length===2&&['symbol','footprint','module'].includes(stack[stack.length-1]?.[0]))allowed=METADATA_OBJECT_FIELDS;
          else if(options.metadataOnly&&stack[stack.length-1]?.[0]==='property')allowed=new Set();
          if(allowed){let start=i+1;while(start<len&&spaceCode(source.charCodeAt(start)))start++;let end=start;while(end<len&&!spaceCode(source.charCodeAt(end))&&source.charCodeAt(end)!==40&&source.charCodeAt(end)!==41&&source.charCodeAt(end)!==59)end++;if(!allowed.has(source.slice(start,end)))skippedDepth=stack.length+1;}
        }
        const node = [];
        append(node); stack.push(node); i++; continue;
      }
      if (code === 41) {
        if (!stack.length) throw new Error("Unexpected closing parenthesis in KiCad file.");
        const node=stack.pop();
        if(node[0]==='pts'&&isSavedZoneFill()) {
          packedPoints += packSavedFill(node);
          if(packedPoints > MAX_PACKED_FILL_POINTS)throw new Error("KiCad board exceeds the saved copper limit of 8 million vertices.");
        }
        // Fixed-size small forms avoid retaining the spare capacity of millions
        // of growable coordinate/attribute arrays. The public tree shape stays
        // identical; replace only a completed child, never a live stack frame.
        if(!skippedDepth&&node.length>0&&node.length<=4){
          const compact=node.length===1?[node[0]]:node.length===2?[node[0],node[1]]:node.length===3?[node[0],node[1],node[2]]:[node[0],node[1],node[2],node[3]];
          const parent=stack.length?stack[stack.length-1]:roots;parent[parent.length-1]=compact;
        }
        if(skippedDepth&&stack.length<skippedDepth)skippedDepth=0; i++; continue;
      }
      if (!stack.length) throw new Error("Expected a KiCad S-expression.");
      if (code === 34) {
        let segments=null, chunkStart=++i, closed=false, text='';
        while(i<len){
          const next=source.charCodeAt(i++);
          if(next===34){
            closed=true;
            if(!skippedDepth){const tail=source.slice(chunkStart,i-1);if(segments){segments.push(tail);text=segments.join('');}else text=tail;}
            break;
          }
          if(next===92){
            if(i>=len)throw new Error("Unterminated KiCad escape sequence.");
            const escaped=source[i++];
            if(!skippedDepth){
              segments??=[];segments.push(source.slice(chunkStart,i-2));
              const decoded=({n:"\n",r:"\r",t:"\t",'"':'"',"\\":"\\"})[escaped];segments.push(decoded===undefined?'\\'+escaped:decoded);
            }
            chunkStart=i;
          }
        }
        if(!closed)throw new Error("Unterminated quoted KiCad string.");
        append(skippedDepth?null:{quoted:text});continue;
      }
      const start = i;
      while (i < len) { const c=source.charCodeAt(i);if(c===32||c===40||c===41||c===59||c===34||(c>=9&&c<=13)||(c>127&&spaceCode(c)))break;i++; }
      if (start === i) throw new Error("Unexpected KiCad source character.");
      if(skippedDepth){append(null);continue;}
      const token = source.slice(start, i);
      const c0 = token.charCodeAt(0);
      if ((c0 >= 48 && c0 <= 57) || c0 === 45 || c0 === 43 || c0 === 46) {
        // Legacy hexadecimal timestamps and unquoted names may look like
        // decimal exponents (e.g. 59E99999). Keep identity fields lexical.
        const parent = stack[stack.length - 1], tag = parent?.[0];
        const lexical = LEXICAL_TAGS.has(tag) ||
          (parent.length === 1 && LEXICAL_FIRST_ARG.has(tag)) ||
          (parent.length === 2 && (tag === "net" || tag === "fp_text"));
        if (!lexical && NUMBER.test(token)) {
          const number = Number(token);
          if (!Number.isFinite(number)) throw new Error("Invalid numeric KiCad value.");
          append(number);
          continue;
        }
      }
      append(token==='xy'?'xy':token);
    }
    if (stack.length || roots.length !== 1 || !Array.isArray(roots[0])) {
      throw new Error("Incomplete KiCad S-expression.");
    }
    return roots[0];
  }
  const value = (item) => item && typeof item === "object" && !Array.isArray(item) ? item.quoted : item;
  const kindOf = (form) => Array.isArray(form) ? (value(form[0]) === "module" ? "footprint" : String(value(form[0]))) : "";
  const children = (form, kind) => form.filter((item) => Array.isArray(item) && kindOf(item) === kind);
  const child = (form, kind) => form.find(item => Array.isArray(item) && kindOf(item) === kind);
  const second = (form, kind) => value(child(form, kind)?.[1]);
  function ruleAreaPoints(form) {
    const polygon = child(form, "polyline");
    const coordinates = polygon && child(polygon, "pts");
    if (!coordinates || coordinates.length < 4 || coordinates.length > 4097) return null;
    const points = [];
    for (const item of coordinates.slice(1)) {
      const x = value(item?.[1]), y = value(item?.[2]);
      if (!Array.isArray(item) || kindOf(item) !== "xy" || !Number.isFinite(x) || !Number.isFinite(y)) return null;
      const last = points.at(-1);
      if (last?.x !== x || last.y !== y) points.push({ x, y });
    }
    if (points[0].x === points.at(-1).x && points[0].y === points.at(-1).y) points.pop();
    if (points.length < 3) return null;
    const origin = points[0];
    let area = 0;
    for (let i = 1; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1];
      area += (a.x - origin.x) * (b.y - origin.y) - (a.y - origin.y) * (b.x - origin.x);
    }
    return Number.isFinite(area) && area !== 0 ? points : null;
  }
  function point(form) {
    for (const name of ["at", "start", "center", "end", "xy"]) {
      const item = child(form, name);
      if (item && Number.isFinite(value(item[1])) && Number.isFinite(value(item[2]))) {
        return { x: value(item[1]), y: value(item[2]) };
      }
    }
    for (const name of ["pts", "polygon"]) {
      const wrapper = child(form, name);
      const xy = wrapper && child(name === "polygon" ? child(wrapper, "pts") || wrapper : wrapper, "xy");
      if (xy && Number.isFinite(value(xy[1])) && Number.isFinite(value(xy[2]))) {
        return { x: value(xy[1]), y: value(xy[2]) };
      }
    }
    return null;
  }
  function properties(form, kind) {
    const entries = [];
    const fields = new Map(), legacyText = new Map();
    for (const field of form) {
      if (!Array.isArray(field)) continue;
      const name = kindOf(field);
      if (name === "property" && field.length >= 3) entries.push([String(value(field[1])), String(value(field[2]))]);
      if (!fields.has(name)) fields.set(name, field);
      if (kind === "footprint" && name === "fp_text") {
        const role = value(field[1]);
        if (!legacyText.has(role)) legacyText.set(role, field);
      }
    }
    if(kind==="footprint")for(const [role,name]of [["reference","Reference"],["value","Value"]]){
      const legacy=legacyText.get(role);
      if(legacy&&legacy.length>=3&&!entries.some(([key])=>key===name))entries.push([name,String(value(legacy[2]))]);
    }
    for (const key of ["lib_id", "layer", "width", "drill", "size", "unit"]) {
      const found = fields.get(key);
      if (found) entries.push([key, found.slice(1).map(value).join(", ")]);
    }
    const layers = fields.get("layers");
    if (layers) entries.push(["Layers", layers.slice(1).map(value).join(", ")]);
    const net = fields.get("net");
    if (net) entries.push(["Net", String(value(net[2] ?? net[1]))]);
    const at = fields.get("at");
    if (at && Number.isFinite(value(at[3]))) entries.push(["Angle", String(value(at[3]))]);
    if (["label", "global_label", "hierarchical_label", "text", "gr_text", "gr_text_box"].includes(kind)) {
      entries.push(["Text", String(value(form[1] ?? ""))]);
    }
    if (kind === "pad") {
      entries.push(["Number", String(value(form[1] ?? ""))]);
      entries.push(["Type", String(value(form[2] ?? ""))]);
      entries.push(["Shape", String(value(form[3] ?? ""))]);
    }
    return Object.fromEntries(entries);
  }
  function comparisonMetadata(record) {
    if (!record) return null;
    const { form, kind, metadata } = record;
    const entries = [];
    if (kind === "symbol" || kind === "footprint" || kind === "sheet") {
      const flagNames=[["dnp","DNP"],["in_bom","In BoM"],["on_board","On board"],["exclude_from_bom","Exclude from BoM"],["exclude_from_board","Exclude from board"],["exclude_from_sim","Exclude from simulation"],["in_pos_files","In position files"]];
      for(const [key,label] of flagNames){
        const flag=child(form,key);
        if(flag)entries.push([label,String(value(flag[1]??"yes"))]);
      }
      for(const [key,label] of [["dnp","DNP"],["exclude_from_bom","Exclude from BoM"],["exclude_from_board","Exclude from board"],["exclude_from_sim","Exclude from simulation"],["exclude_from_pos_files","Exclude from position files"]]){
        if(child(form,"attr")?.slice(1).some(item=>value(item)===key))entries.push([label,"yes"]);
      }
      const locations=[form,...children(child(form,"instances")||[],"project").flatMap(project=>children(project,"path"))];
      for(const location of locations)for(const variant of children(location,"variant")){
        const name=second(variant,"name");
        if(typeof name!=="string"||!name)continue;
        const instance=location===form?"":" · "+String(value(location[1]));
        const prefix="Variant · "+name+instance+" · ";
        for(const [key,label] of flagNames){
          const flag=child(variant,key);
          if(flag)entries.push([prefix+label,String(value(flag[1]??"yes"))]);
        }
        for(const field of children(variant,"field")){
          const key=second(field,"name"),val=second(field,"value");
          if(typeof key==="string"&&typeof val==="string")entries.push([prefix+key,val]);
        }
      }
    }
    return {...metadata,properties:{...metadata.properties,...Object.fromEntries(entries)}};
  }
  function structural(form) {
    if (!Array.isArray(form)) return form && typeof form === "object" ? ["quoted", form.quoted] : form;
    return form.filter((item) => !Array.isArray(item) || !OMIT.has(kindOf(item))).map(structural);
  }
  function hash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return (h >>> 0).toString(16).padStart(8, "0");
  }
  function identity(form, kind, props, signature) {
    const uuid = second(form, "uuid") ?? second(form, "tstamp") ??
      (kind === "rule_area" && child(form, "polyline") ? second(child(form, "polyline"), "uuid") : undefined);
    if (uuid !== undefined && uuid !== null && String(uuid)) return { key: `uuid:${uuid}`, uuid: String(uuid) };
    const anchor = kind === "pad" ? props.Number :
      kind === "sheet" ? props.Sheetfile :
      kind === "symbol" || kind === "footprint" ? props.Reference : undefined;
    return { key: anchor ? `fallback:${String(anchor)}` : `fallback:${hash(signature())}`, uuid: null };
  }
  function labelFor(form, kind, props, parentLabel) {
    if (kind === "pad") return `${parentLabel || "Footprint"} pad ${props.Number || ""}`.trim();
    return props.Reference || props.Sheetname || props['Sheet name'] || props.Text ||
      (kind === "footprint" ? String(value(form[1] ?? "Footprint")) :
        kind === "symbol" ? props.lib_id || "symbol" :
        kind === "netclass_flag" || kind === "directive_label" ? "Directive label" :
        kind === "rule_area" ? "Rule area" : kind.replace(/_/g, " "));
  }
  function padPosition(local, placement) {
    if (!local || !placement?.position) return null;
    const angle = Number(value(child(placement.form, "at")?.[3] ?? 0));
    const radians = (Number.isFinite(angle) ? angle : 0) * Math.PI / 180;
    const c = Math.cos(radians), s = Math.sin(radians);
    const x = placement.position.x + local.x * c + local.y * s;
    const y = placement.position.y - local.x * s + local.y * c;
    const rounded = (number) => Math.round(number * 1e6) / 1e6;
    return { x: rounded(x), y: rounded(y) };
  }
  function objectRecord(path, form, parent = null, librarySignature = null, forConnectivity = false) {
    const kind = kindOf(form);
    const props = properties(form, kind);
    const local = point(kind === "rule_area" ? child(form, "polyline") || form : form);
    const position = kind === "pad" ? padPosition(local, parent) : local;
    let retainedSignature;
    const signature = () => retainedSignature ??= JSON.stringify([
      structural(form), position, typeof librarySignature === 'function' ? librarySignature() : librarySignature
    ]);
    if (!forConnectivity) props["Source fingerprint"] = hash(signature());
    const identityValue = identity(form, kind, props, signature);
    const scope = parent ? `${parent.scope}/` : `${path}/`;
    const key = `${scope}${kind}:${identityValue.key}`;
    const label = labelFor(form, kind, props, parent?.label);
    return { key, scope: key, signature: forConnectivity ? null : signature(), metadata: {
      uuid: identityValue.uuid, position, properties: props }, path, kind, label, form };
  }
  function collect(path, content, onParsed = null, options = {}, preparedAst) {
    const { forConnectivity = false, parseOnly = false } = options;
    const rootForm = preparedAst || parse(content, options);
    onParsed?.(rootForm);
    const rootKind = kindOf(rootForm);
    if (rootKind !== "kicad_sch" && rootKind !== "kicad_pcb") throw new Error("Expected a KiCad schematic or board.");
    if (parseOnly) return [];
    const types = options.forBom ? BOM_RECORDS : rootKind === "kicad_sch" ? SCHEMATIC : BOARD;
    const definitions = new Map();
    if (rootKind === "kicad_sch") {
      const library = child(rootForm, "lib_symbols");
      if (library) for (const definition of children(library, "symbol")) {
        const name = value(definition[1]);
        if (typeof name === "string") definitions.set(name, forConnectivity ? definition : JSON.stringify(structural(definition)));
      }
    }
    const objects = [];
    for (const form of rootForm) {
      if (!Array.isArray(form) || !types.has(kindOf(form))) continue;
      const definition = kindOf(form) === "symbol" ? definitions.get(String(second(form, "lib_name") ?? second(form, "lib_id"))) : null;
      const record = objectRecord(path, form, null, forConnectivity && definition ? () => JSON.stringify(structural(definition)) : definition, forConnectivity);
      objects.push(record);
      if (!options.forBom && rootKind === "kicad_pcb" && ["footprint","module"].includes(record.kind)) {
        for (const pad of children(form, "pad")) objects.push(objectRecord(path, pad,
          { form, position: record.metadata.position, scope: record.scope, label: record.label }, null, forConnectivity));
      }
    }
    return objects;
  }
  function parseMetadata(source,options={}){
    const ast=parse(source,{...options,metadataOnly:true});
    return ast.filter((item,index)=>index===0||Array.isArray(item)&&METADATA_FIELDS.has(item[0])).map(item=>Array.isArray(item)&&['symbol','footprint','module'].includes(item[0])?item.filter((field,index)=>index===0||Array.isArray(field)&&METADATA_OBJECT_FIELDS.has(field[0])):item);
  }
  // Job-scoped snapshots reuse validated source without retaining projects globally.
  const preparedProjects = new WeakMap();
  function prepareProject(files, {forConnectivity = false, compactCopper = false, forBom = false} = {}) {
    const parsed = new Map(), records = projectObjects(files, (file, ast) => parsed.set(file.path, ast), null, {forConnectivity, parseOnly: forConnectivity, compactCopper: forConnectivity&&compactCopper, forBom});
    const snapshot = Object.freeze({});
    preparedProjects.set(snapshot, {files: files.map(file => ({path: file.path, content: file.content, libraries:JSON.stringify(file.legacyLibraries||[])})), parsed, records: forConnectivity ? null : records, compactCopper: forConnectivity&&compactCopper});
    return snapshot;
  }
  function preparedFile(snapshot, path) {
    const state = preparedProjects.get(snapshot);
    if (!state || !state.parsed.has(path)) throw new Error('Prepared KiCad file is unavailable.');
    return state.parsed.get(path);
  }
  function projectObjects(files, onParsed = null, snapshot = null, {forConnectivity = false, parseOnly = false, compactCopper = false, forBom = false} = {}) {
    if (snapshot) {
      const state = preparedProjects.get(snapshot);
      if (!state || !Array.isArray(files) || files.length !== state.files.length ||
          files.some((file, index) => file?.path !== state.files[index].path || file?.content !== state.files[index].content || JSON.stringify(file.legacyLibraries||[]) !== state.files[index].libraries)) {
        throw new Error('Prepared KiCad project differs from source.');
      }
      if(state.compactCopper&&!forConnectivity)return projectObjects(files,onParsed,null,{parseOnly});
      if (forConnectivity && !parseOnly) {
        // A drawing job builds both the review model and the electrical index.
        // Resolve saved identities once and keep each consumer's records local.
        state.connectivityRecords ??= files.flatMap(file =>
          collect(file.path, file.content, null, {forConnectivity}, state.parsed.get(file.path)));
        for (const file of files) onParsed?.(file, state.parsed.get(file.path));
        return state.connectivityRecords.map(record => {
          const {uuid, position, properties} = record.metadata;
          return {...record, metadata:{uuid, position:position && {...position}, properties:{...properties}}};
        });
      }
      if (forConnectivity || !state.records) {
        const records = [];
        for (const file of files) {
          for (const record of collect(file.path, file.content, ast => onParsed?.(file, ast),
              {forConnectivity, parseOnly}, state.parsed.get(file.path))) records.push(record);
        }
        return records;
      }
      for (const file of files) onParsed?.(file, state.parsed.get(file.path));
      // Consumers assign IDs to records; keep those assignments isolated.
      return state.records.map(record => ({...record}));
    }
    if (!Array.isArray(files) || files.length > MAX_FILES) throw new Error("Too many KiCad files to compare.");
    const paths = new Set(), objects = [];
    let total = 0;
    for (const file of files) {
      if (!file || typeof file.path !== "string" || typeof file.content !== "string" ||
        !/(?:\.kicad_(?:sch|pcb)|\.(?:sch|brd|schdoc|pcbdoc|dsn|edf|alg|mcm))$/i.test(file.path) || paths.has(file.path)) {
        throw new Error("Invalid or duplicate KiCad file entry.");
      }
      paths.add(file.path);
      const size = sourceByteLength(file.content);
      total += size;
      if (size > sourceByteLimit(file.path) || total > MAX_PROJECT) throw new Error("KiCad project exceeds browser comparison size limits.");
      for (const object of collect(file.path, file.content, ast => onParsed?.(file, ast), {libraries:file.legacyLibraries, forConnectivity, parseOnly, compactCopper, forBom})) objects.push(object);
    }
    return objects;
  }
  function compareProjects(baseFiles, headFiles) {
    const options = {compactCopper:true};
    const base = projectObjects(baseFiles,null,null,options), head = projectObjects(headFiles,null,null,options);
    const grouped = new Map();
    for (const record of base) {
      if (!grouped.has(record.key)) grouped.set(record.key, { before: [], after: [] });
      grouped.get(record.key).before.push(record);
    }
    for (const record of head) {
      if (!grouped.has(record.key)) grouped.set(record.key, { before: [], after: [] });
      grouped.get(record.key).after.push(record);
    }
    const changes = [], counts = { added: 0, removed: 0, modified: 0 };
    const emit = (record, status, before, after, id) => {
      changes.push({ id, path: record.path, kind: record.kind, label: record.label,
        status, before: comparisonMetadata(before), after: comparisonMetadata(after) });
      counts[status]++;
    };
    for (const [key, group] of grouped) {
      // Match exact duplicates first, then pair remaining objects deterministically.
      const before = [...group.before], after = [...group.after];
      for (let i = before.length - 1; i >= 0; i--) {
        const j = after.findIndex((record) => record.signature === before[i].signature);
        if (j >= 0) { before.splice(i, 1); after.splice(j, 1); }
      }
      before.sort((a, b) => a.signature.localeCompare(b.signature));
      after.sort((a, b) => a.signature.localeCompare(b.signature));
      const count = Math.max(before.length, after.length);
      for (let i = 0; i < count; i++) {
        const old = before[i] || null, current = after[i] || null;
        const status = old && current ? "modified" : old ? "removed" : "added";
        emit(current || old, status, old, current, count > 1 ? `${key}#${i + 1}` : key);
      }
    }
    changes.sort((a, b) => a.path.localeCompare(b.path) || a.id.localeCompare(b.id) || a.status.localeCompare(b.status));
    return { changes, counts };
  }
  // Draw from the saved old origin to the new one, in either revision's camera.
  function movement(change) {
    if (!['symbol','footprint','module'].includes(change.kind) || change.status !== 'modified') return null;
    const {before,after} = change;
    if (!before?.uuid || before.uuid !== after?.uuid) return null;
    const endpoint = item => {
      const {x,y} = item.position || {};
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      return {x,y,side:String(item.side || item.properties?.layer || '').startsWith('B.')?'back':'front'};
    };
    const from=endpoint(before),to=endpoint(after);
    if (!from || !to || Math.hypot(to.x-from.x,to.y-from.y)<1e-7) return null;
    return {uuid:before.uuid,from,to};
  }

  function movementArrows(changes, ids) {
    const moves = new Map();
    for (const change of changes) {
      const id=change.before?.uuid;
      if (!ids.has(id)) continue;
      // Ambiguous duplicate identities must never imply an invented direction.
      moves.set(id,moves.has(id)?null:movement(change));
    }
    return [...moves.values()].filter(Boolean);
  }

  root.KiCadDesignDiff = { comparisonMetadata, movementArrows, compareProjects, projectObjects, parse, parseMetadata, prepareProject, preparedFile, MAX_FILES, MAX_PROJECT, MAX_RENDER_PRIMITIVES, sourceByteLimit, sourceByteLength, ruleAreaPoints };
  if (typeof module === "object" && module.exports) module.exports = root.KiCadDesignDiff;
})(typeof globalThis === "object" ? globalThis : this);

;
/* Read-only saved KiCad design and assembly-variant review model. */
((root) => {
  "use strict";
  const diff = root.KiCadDesignDiff || (typeof require === "function" ? require("./design-diff.js") : null);
  const MAX_CONFIG = 1024 * 1024;
  const MAX_VARIANTS = 64;
  const MAX_RULES = 10000;
  const MAX_SAVED_OBJECT_NODES = 20000;
  const MAX_SAVED_OBJECT_CHARS = 512 * 1024;
  const MAX_SAVED_PROJECT_NODES = 300000;
  const MAX_SAVED_PROJECT_CHARS = 16 * 1024 * 1024;
  const MAX_SAVED_PROPERTIES = 512;
  const MAX_SAVED_PROPERTY_NAME_CHARS = 256;
  const MAX_SAVED_PROPERTY_VALUE_CHARS = 4096;
  const PARTS = new Set(["symbol", "footprint"]);
  const RESERVED = new Set(["reference", "uuid", "path", "dnp", "exclude from bom",
    "exclude from board", "unit", "source fingerprint"]);
  const validPath = (path) => typeof path === "string" && path.length <= 500 &&
    /(?:\.kicad_(?:sch|pcb)|\.(?:sch|brd|schdoc|pcbdoc|dsn|edf|alg|mcm))$/i.test(path) && !path.startsWith("/") &&
    path.split("/").every((part) => part && part !== "." && part !== ".." && !/[\\\x00-\x1f]/.test(part));
  // Variant rules also identify parts in inert imported BoM sources. Drawing
  // traversal continues to use validPath and accepts native KiCad files only.
  const validVariantPath = path => typeof path==='string' && path.length<=500 && /\.(?:kicad_sch|kicad_pcb|schdoc|pcbdoc|dsn|edf|alg|mcm|csv|tsv|json|html?)$/i.test(path) && !path.startsWith('/') && !/^[A-Za-z]:/.test(path) && path.split('/').every(p=>p&&p!=='.'&&p!=='..'&&!/[\\\x00-\x1f]/.test(p));
  const textValue = (item) => item && typeof item === "object" && !Array.isArray(item) ? item.quoted : item;
  const kindOf = (form) => Array.isArray(form) ? String(textValue(form[0])) : "";
  const child = (form, name) => form.find((item) => Array.isArray(item) && kindOf(item) === name);
  const children = (form, name) => Array.isArray(form) ? form.filter((item) => Array.isArray(item) && kindOf(item) === name) : [];
  const field = (form, name) => textValue(child(form, name)?.[1]);
  const yesNo = (flag) => flag ? "Yes" : "No";
  const safeText = (value, limit = 200) => typeof value === "string" && !!value &&
    value.length <= limit && !/[\x00-\x1f\x7f]/.test(value);

  function nativeFlag(form, name) {
    const flag = child(form, name);
    if (!flag) return null;
    if (flag.length === 1) return true;
    const raw = String(textValue(flag[1])).toLowerCase();
    if (["yes", "true", "1"].includes(raw)) return true;
    if (["no", "false", "0"].includes(raw)) return false;
    return null;
  }
  function partFlags(form) {
    const attributes = child(form, "attr")?.slice(1).map((item) => String(textValue(item))) || [];
    const nativeDnp = nativeFlag(form, "dnp") === true || attributes.includes("dnp");
    const affirmative = value => ["yes", "true", "1", "dnp", "dni", "do not populate", "do not install"].includes(String(value ?? "").trim().toLowerCase());
    const marked = names => children(form,"property").some(p => names.includes(String(textValue(p[1])).trim().toLowerCase()) && affirmative(textValue(p[2])));
    const dni = marked(["dni", "do not install"]), dnp = nativeDnp || marked(["dnp", "do not populate"]) || dni;
    const populationReason = nativeDnp ? "DNP" : dni ? "DNI" : dnp ? "DNP" : null;
    const excludeFromBom = nativeFlag(form, "in_bom") === false || nativeFlag(form, "exclude_from_bom") === true || attributes.includes("exclude_from_bom");
    const excludeFromBoard = nativeFlag(form, "on_board") === false || nativeFlag(form, "exclude_from_board") === true || attributes.includes("exclude_from_board");
    const excludeFromSim = nativeFlag(form, "exclude_from_sim") === true || attributes.includes("exclude_from_sim");
    const excludeFromPos = nativeFlag(form, "in_pos_files") === false || nativeFlag(form, "exclude_from_pos_files") === true || attributes.includes("exclude_from_pos_files");
    return { populated: !dnp, populationReason, excludeFromBom, excludeFromBoard, excludeFromSim, excludeFromPos };
  }
  function childPath(parent, name) {
    if (typeof name !== "string" || !/(?:\.kicad_sch|\.sch|\.schdoc)$/i.test(name) || /[\x00-\x1f\x7f:]/.test(name) || name.startsWith("/") || name.startsWith("\\")) return null;
    const parts = parent.split("/").slice(0, -1);
    for (const part of name.replace(/\\/g, "/").split("/")) {
      if (part === "..") { if (!parts.length) return null; parts.pop(); }
      else if (part && part !== ".") parts.push(part);
    }
    const resolved = parts.join("/");
    return validPath(resolved) ? resolved : null;
  }
  const nativeVariantId = (name) => 'native:' + name;
  const isNativeVariantId = (id) => typeof id === 'string' && id.startsWith('native:') && safeText(id.slice(7));
  function declareNativeVariants(model, names) {
    for (const name of names) {
      if (!safeText(name)) continue;
      const id = nativeVariantId(name);
      if (model._rules.has(id)) continue;
      if (model.variants.length >= 1 + MAX_VARIANTS * 2) break;
      model._rules.set(id, []);
      model.variants.push({ id, name });
    }
    return model;
  }
  function projectVariantNames(content) {
    if (typeof content !== 'string' || content.length > 4 * MAX_CONFIG) return [];
    try {
      const entries = JSON.parse(content).schematic?.variants;
      return Array.isArray(entries) ? entries.slice(0, MAX_VARIANTS).map(entry => entry?.name).filter(name => safeText(name)) : [];
    } catch { return []; }
  }
  function addNativePartRules(model, item, record) {
    const placements = (item.kind === 'symbol' || item.kind === 'sheet')
      ? children(child(item.form, 'instances'), 'project').flatMap(project => children(project, 'path'))
      : [];
    const rootPrefix = record.association?.rootUuid ? '/' + record.association.rootUuid : null;
    const scoped = rootPrefix ? placements.filter(placement => {
      const prefix = textValue(placement[1]);
      return typeof prefix === 'string' && (prefix === rootPrefix || prefix.startsWith(rootPrefix + '/'));
    }) : placements;
    const add = (source, instance, singleInstance) => {
      for (const variant of children(source, 'variant')) {
        const name = field(variant, 'name');
        if (!safeText(name)) continue;
        declareNativeVariants(model, [name]);
        const rules = model._rules.get(nativeVariantId(name));
        if (!rules) continue;
        const dnp = nativeFlag(variant, 'dnp'), inBom = nativeFlag(variant, 'in_bom');
        const onBoard = nativeFlag(variant, 'on_board'), inPosFiles = nativeFlag(variant, 'in_pos_files');
        const properties = Object.fromEntries(children(variant, 'field').flatMap(entry => {
          const key = field(entry, 'name'), value = field(entry, 'value');
          return safeText(key, MAX_SAVED_PROPERTY_NAME_CHARS) && !RESERVED.has(key.toLowerCase()) &&
            !["__proto__","constructor","prototype"].includes(key.toLowerCase()) &&
            typeof value === 'string' && value.length <= MAX_SAVED_PROPERTY_VALUE_CHARS ? [[key,value]] : [];
        }));
        rules.push({ ids:[record.id], properties, instance, singleInstance,
          populated:dnp===null?undefined:!dnp, excludeFromBom:inBom===null?nativeFlag(variant,'exclude_from_bom'):!inBom,
          excludeFromBoard:onBoard===null?null:!onBoard,
          excludeFromSimulation:nativeFlag(variant,'exclude_from_sim'), excludeFromPosition:inPosFiles===null?null:!inPosFiles });
      }
    };
    if(item.kind==='footprint'||item.kind==='sheet')add(item.form,null,false);
    for(const placement of scoped){
      const instance=textValue(placement[1]);
      if(safeText(instance,1800))add(placement,instance,scoped.length===1);
    }
  }
  function ownProps(source) { return Object.fromEntries(Object.entries(source || {})); }
  function frozenTree(node) {
    if (!node || typeof node !== "object" || Object.isFrozen(node)) return node;
    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) frozenTree(node[i]);
    } else {
      for (const k in node) if (Object.prototype.hasOwnProperty.call(node, k)) frozenTree(node[k]);
    }
    return Object.freeze(node);
  }
  function snapshotTree(form, total) {
    let nodes = 0, chars = 0, truncated = false;
    const omitted = (count = 1) => { truncated = true; return { omitted: count }; };
    function clone(item) {
      const scalar = Array.isArray(item) ? 0 : String(textValue(item) ?? "").length;
      if (nodes + 1 > MAX_SAVED_OBJECT_NODES || chars + scalar > MAX_SAVED_OBJECT_CHARS ||
        total.nodes + 1 > MAX_SAVED_PROJECT_NODES || total.chars + scalar > MAX_SAVED_PROJECT_CHARS) return omitted();
      nodes++; total.nodes++; chars += scalar; total.chars += scalar;
      if (Array.isArray(item)) {
        const result = [];
        for (let index = 0; index < item.length; index++) {
          if (nodes >= MAX_SAVED_OBJECT_NODES || total.nodes >= MAX_SAVED_PROJECT_NODES ||
            chars >= MAX_SAVED_OBJECT_CHARS || total.chars >= MAX_SAVED_PROJECT_CHARS) {
            result.push(omitted(item.length - index)); break;
          }
          result.push(clone(item[index]));
        }
        return result;
      }
      if (item && typeof item === "object") return { quoted: item.quoted };
      return item;
    }
    const tree = frozenTree(clone(form));
    return { tree, truncated };
  }
  function sourceProperties(form, tree) {
    const originals = children(form, "property");
    const captured = Array.isArray(tree) ? children(tree, "property") : [];
    return originals.slice(0, MAX_SAVED_PROPERTIES).map((property, index) => {
      const name = String(textValue(property[1] ?? "")), value = String(textValue(property[2] ?? ""));
      const effects=child(property,"effects");
      const hidden=nativeFlag(property,"hide")??(effects?(nativeFlag(effects,"hide")??effects.some(token=>textValue(token)==="hide")):false);
      return Object.freeze({
        visible:!hidden,
        name: name.length <= MAX_SAVED_PROPERTY_NAME_CHARS ? name : null,
        value: value.length <= MAX_SAVED_PROPERTY_VALUE_CHARS ? value : null,
        nameLength: name.length, valueLength: value.length,
        truncated: name.length > MAX_SAVED_PROPERTY_NAME_CHARS || value.length > MAX_SAVED_PROPERTY_VALUE_CHARS,
        tree: captured.length === originals.length ? captured[index] : null
      });
    });
  }
  function relevantLibrary(definition, unit) {
    if (!definition) return null;
    const selected = Number(unit);
    return definition.filter((item) => {
      if (kindOf(item) !== "symbol") return true;
      const match = String(textValue(item[1] ?? "")).match(/_(\d+)_\d+$/);
      return !match || Number(match[1]) === 0 || Number(match[1]) === selected;
    });
  }
  // Keep bounded electrical identity independent of the display snapshot budget.
  function sourceAssociation(form, rootUuid) {
    const instances = [], paths = children(form, "path");
    let complete = paths.length <= 1;
    const path = paths.length === 1 ? textValue(paths[0][1]) : null;
    if (path !== null && !safeText(path, 2000)) complete = false;
    for (const project of children(child(form, "instances"), "project")) {
      for (const placement of children(project, "path")) {
        if (instances.length >= 64) { complete = false; break; }
        const prefix = textValue(placement[1]), reference = field(placement, "reference");
        if (!safeText(prefix, 1800) || !safeText(reference)) { complete = false; continue; }
        instances.push({ prefix, reference });
      }
    }
    return frozenTree({ rootUuid: safeText(rootUuid) ? rootUuid : null,
      path: safeText(path, 2000) ? path : null, instances, complete });
  }
  const OMITTED_SAVED = Object.freeze({
    format: "kicad-sexpr",
    tree: Object.freeze({ omitted: 1 }),
    properties: Object.freeze([]),
    propertyCount: 0,
    truncated: true
  });
  const FAST_OMIT_KINDS = new Set(["segment", "arc", "via", "gr_line", "gr_arc", "gr_circle", "gr_rect", "gr_poly", "gr_curve", "gr_text"]);
  function savedSettings(item, definitions, total, libraryCache, denseBoard = false) {
    if (denseBoard && FAST_OMIT_KINDS.has(item.kind)) return OMITTED_SAVED;
    if ((total.nodes >= MAX_SAVED_PROJECT_NODES || total.chars >= MAX_SAVED_PROJECT_CHARS) && !PARTS.has(item.kind) && item.kind !== "sheet") {
      return OMITTED_SAVED;
    }
    const source = snapshotTree(item.form, total);
    const properties = sourceProperties(item.form, source.tree);
    const propertyCount = children(item.form, "property").length;
    const saved = { format: "kicad-sexpr", tree: source.tree,
      properties, propertyCount,
      truncated: source.truncated || propertyCount > MAX_SAVED_PROPERTIES || properties.some((field) => field.truncated) };
    if (item.kind === "symbol") {
      const id = String(field(item.form, "lib_name") || field(item.form, "lib_id") || ""), unit = Number(field(item.form, "unit") || 1);
      const definition = definitions?.get(id);
      if (definition) {
        const key = `${item.path}\0${id}\0${unit}`;
        if (!libraryCache.has(key)) {
          const library = snapshotTree(relevantLibrary(definition, unit), total);
          libraryCache.set(key, frozenTree({ id, unit, tree: library.tree, truncated: library.truncated }));
        }
        saved.library = libraryCache.get(key);
      }
    }
    return frozenTree(saved);
  }
  function componentClasses(form, kind) {
    const names = new Set();
    const add = (name) => {
      const text = textValue(name);
      if (safeText(text, MAX_SAVED_PROPERTY_VALUE_CHARS) && names.size < MAX_SAVED_PROPERTIES) names.add(text);
    };
    if (kind === "footprint") {
      for (const group of children(form, "component_classes")) {
        for (const entry of children(group, "class")) add(entry[1]);
      }
    } else if (kind === "symbol") {
      for (const property of children(form, "property")) {
        if (textValue(property[1]) === "Component Class") add(property[2]);
      }
    }
    return [...names].sort();
  }
  function validPropertyName(name) {
    return safeText(name, 100) && !["__proto__", "constructor", "prototype"].includes(name.toLowerCase()) &&
      !RESERVED.has(name.toLowerCase());
  }
  function normalizeConfig(config) {
    if (config == null) return { variants: [], warnings: [] };
    if (!config || typeof config !== "object" || Array.isArray(config) || config.schemaVersion !== 1 ||
      !Array.isArray(config.variants) || config.variants.length > MAX_VARIANTS) {
      throw new Error("Variant metadata requires schemaVersion 1 and a variants array (max 64).");
    }
    if (Object.keys(config).some((key) => !["schemaVersion", "variants", "warnings", "format"].includes(key)) ||
      (config.format !== undefined && config.format !== "csv")) {
      throw new Error("Variant metadata has unsupported fields.");
    }
    const csv = config.format === "csv";
    const ids = new Set(), variants = [];
    let ruleCount = 0;
    for (const variant of config.variants) {
      if (!variant || !safeText(variant.id, 64) || variant.id === "default" ||
        !/^[A-Za-z0-9_-]+$/.test(variant.id) ||
        !safeText(variant.name, 100) || !Array.isArray(variant.parts) || ids.has(variant.id) ||
        Object.keys(variant).some((key) => !["id", "name", "parts"].includes(key))) {
        throw new Error("Variant IDs/names must be unique and parts must be an array.");
      }
      ids.add(variant.id);
      const rules = [];
      for (const rule of variant.parts) {
        if (++ruleCount > MAX_RULES) throw new Error("Variant metadata has too many part rules.");
        if (!rule || typeof rule !== "object" || Array.isArray(rule) ||
          Object.keys(rule).some((key) => !["path", "reference", "uuid", "populated", "properties"].includes(key))) {
          throw new Error("Variant part rule has unsupported fields.");
        }
        if ((rule.path === undefined ? !csv : !validVariantPath(rule.path)) ||
          (rule.reference === undefined) === (rule.uuid === undefined) ||
          (rule.reference !== undefined && !safeText(rule.reference)) ||
          (rule.uuid !== undefined && !safeText(rule.uuid)) ||
          (rule.populated !== undefined && typeof rule.populated !== "boolean")) {
          throw new Error("Each variant part needs a safe file path, exactly one reference or UUID, and optional boolean populated.");
        }
        if (rule.properties !== undefined && (!rule.properties || typeof rule.properties !== "object" ||
          Array.isArray(rule.properties) || Object.keys(rule.properties).length > 128)) {
          throw new Error("Variant properties must be a small object.");
        }
        const properties = {};
        for (const [name, value] of Object.entries(rule.properties || {})) {
          if (!validPropertyName(name) || !["string", "number", "boolean"].includes(typeof value) ||
            (typeof value === "string" && value.length > 4096) ||
            (typeof value === "number" && !Number.isFinite(value))) {
            throw new Error(`Invalid variant property: ${name}.`);
          }
          Object.defineProperty(properties, name, { value: String(value), enumerable: true, writable: true });
        }
        if (rule.populated === undefined && !Object.keys(properties).length) {
          throw new Error("Variant part rule has no population or property override.");
        }
        rules.push({ path: rule.path ?? null, reference: rule.reference ?? null,
          uuid: rule.uuid ?? null, populated: rule.populated, properties });
      }
      variants.push({ id: variant.id, name: variant.name, parts: rules });
    }
    return { variants, warnings: Array.isArray(config.warnings) ? config.warnings.filter((item) => typeof item === "string").slice(0, 1000) : [] };
  }
  function parseCsv(text) {
    const rows = [], row = [];
    let cell = "", quoted = false, closed = false;
    function finishCell() { row.push(cell); cell = ""; closed = false; }
    function finishRow() { finishCell(); rows.push(row.splice(0)); if (rows.length > MAX_RULES + 1) throw new Error("CSV has too many rows."); }
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') { quoted = false; closed = true; }
        else cell += ch;
      } else if (ch === '"') {
        if (cell || closed) throw new Error(`Malformed quoted CSV field near row ${rows.length + 1}.`);
        quoted = true;
      } else if (ch === ",") finishCell();
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && text[i + 1] === "\n") i++;
        finishRow();
      } else if (closed && !/\s/.test(ch)) throw new Error(`Characters after quoted CSV field near row ${rows.length + 1}.`);
      else if (!closed) cell += ch;
    }
    if (quoted) throw new Error("Unterminated quoted CSV field.");
    if (cell || row.length || closed) finishRow();
    return rows.filter((fields) => fields.some((item) => item.trim()));
  }
  function csvBoolean(value) {
    if (!value) return null;
    const lower = value.trim().toLowerCase();
    if (["yes", "true", "1", "y"].includes(lower)) return true;
    if (["no", "false", "0", "n"].includes(lower)) return false;
    return undefined;
  }
  function csvConfig(text) {
    const rows = parseCsv(text.replace(/^\uFEFF/, ""));
    if (!rows.length) throw new Error("Variant CSV is empty.");
    const headers = rows.shift().map((item) => item.trim());
    const lower = headers.map((item) => item.toLowerCase());
    if (!lower.includes("variant") || !lower.includes("reference")) {
      throw new Error("Variant CSV requires Variant and Reference columns.");
    }
    if (new Set(lower).size !== lower.length) throw new Error("Variant CSV has duplicate headers.");
    const reserved = new Set(["variant", "reference", "file", "path", "file/path", "populated", "dnp"]);
    const variants = new Map(), warnings = [];
    for (let index = 0; index < rows.length; index++) {
      const cells = rows[index], line = index + 2;
      if (cells.length > headers.length) { warnings.push(`CSV row ${line}: too many fields; row skipped.`); continue; }
      const column = (name) => cells[lower.indexOf(name)]?.trim() || "";
      const name = column("variant"), references = column("reference").split(/[,\s]+/).filter(Boolean);
      if (!safeText(name, 100) || !references.length) { warnings.push(`CSV row ${line}: missing variant or reference; row skipped.`); continue; }
      const file = column("file/path") || column("file") || column("path");
      if (file && !validVariantPath(file)) { warnings.push(`CSV row ${line}: unsafe or unsupported file path; row skipped.`); continue; }
      const populated = csvBoolean(column("populated")), dnp = csvBoolean(column("dnp"));
      if (populated === undefined || dnp === undefined ||
        (populated !== null && dnp !== null && populated === dnp)) {
        warnings.push(`CSV row ${line}: invalid or conflicting Populated/DNP value; row skipped.`); continue;
      }
      const effective = populated !== null ? populated : dnp !== null ? !dnp : undefined;
      const properties = {};
      let invalid = false;
      for (let c = 0; c < headers.length; c++) {
        if (reserved.has(lower[c]) || !cells[c]?.trim()) continue;
        if (!validPropertyName(headers[c]) || cells[c].length > 4096) { invalid = true; break; }
        Object.defineProperty(properties, headers[c], { value: cells[c].trim(), enumerable: true, writable: true });
      }
      if (invalid || (effective === undefined && !Object.keys(properties).length)) {
        warnings.push(`CSV row ${line}: invalid or empty override; row skipped.`); continue;
      }
      if (!variants.has(name)) variants.set(name, { id: "", name, parts: [] });
      for (const reference of references) {
        if (!safeText(reference)) { warnings.push(`CSV row ${line}: invalid reference ${reference}; skipped.`); continue; }
        variants.get(name).parts.push({ ...(file ? { path: file } : {}), reference,
          ...(effective === undefined ? {} : { populated: effective }), properties });
      }
    }
    const used = new Set();
    for (const variant of variants.values()) {
      const base = variant.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "variant";
      let id = base.slice(0, 64), suffix = 2;
      while (id === "default" || used.has(id)) {
        const tail = `-${suffix++}`;
        id = `${base.slice(0, 64 - tail.length)}${tail}`;
      }
      variant.id = id; used.add(id);
    }
    return { schemaVersion: 1, format: "csv", variants: [...variants.values()], warnings };
  }
  function parseVariantConfig(text, filename) {
    if (typeof text !== "string" || new TextEncoder().encode(text).length > MAX_CONFIG) {
      throw new Error("Variant metadata must be text under 1 MiB.");
    }
    if (/\.csv$/i.test(filename || "")) return csvConfig(text);
    if (!/\.json$/i.test(filename || "")) throw new Error("Use a .json or .csv variant metadata file.");
    let config;
    try { config = JSON.parse(text); } catch { throw new Error("Variant JSON is malformed."); }
    normalizeConfig(config);
    return config;
  }
  function validateProjectPaths(files) {
    if (!Array.isArray(files) || files.some((file) => !validPath(file?.path))) {
      throw new Error("Project contains an unsafe or unsupported KiCad path.");
    }
  }
  function buildProject(files, variantConfig = null, snapshot = null, {forConnectivity = false} = {}) {
    if (!diff?.projectObjects || !diff.parse) throw new Error("Load design-diff.js before design-model.js.");
    validateProjectPaths(files);
    const config = normalizeConfig(variantConfig);
    const warnings = [...config.warnings];
    const sheets = [], labels = new Map(), paths = new Set(files.map((file) => file.path)), nativeNames = new Set();
    const definitionsByPath = new Map(), rootUuids = new Map();
    const raw = diff.projectObjects(files, (file, parsed) => {
      const kind = kindOf(parsed) === "kicad_sch" ? "schematic" : "board";
      sheets.push({ path: file.path, label: file.path.split("/").at(-1), kind, ...(kind === "schematic" && safeText(field(parsed, "uuid")) ? { rootUuid: field(parsed, "uuid") } : {}) });
      if (kind === "schematic") {
        rootUuids.set(file.path, field(parsed, "uuid"));
        const definitions = new Map();
        for (const definition of children(child(parsed, "lib_symbols"), "symbol")) {
          const id = textValue(definition[1]);
          if (typeof id === "string") definitions.set(id, definition);
        }
        definitionsByPath.set(file.path, definitions);
      }
      if(kind==='board')for(const entry of children(child(parsed,'variants'),'variant')){
        const name=field(entry,'name');
        if(safeText(name)&&nativeNames.size<MAX_VARIANTS)nativeNames.add(name);
      }
    },snapshot,{forConnectivity});
    const parentPaths = new Map();
    for (const item of raw) if (item.kind === "sheet") {
      const rawTarget = item.metadata.properties.Sheetfile ?? item.metadata.properties['Sheet file'];
      let target = childPath(item.path, rawTarget);
      if (target && !rootUuids.has(target)) {
        const lower = target.toLowerCase();
        const ci = [...rootUuids.keys()].filter(k => k.toLowerCase() === lower);
        if (ci.length === 1) target = ci[0];
        else if (root.KiCadBrowserData?.resolveSheetPath) target = root.KiCadBrowserData.resolveSheetPath(item.path, rawTarget, rootUuids) || target;
      }
      if (target && paths.has(target)) {
        labels.set(target, item.metadata.properties.Sheetname || item.metadata.properties['Sheet name'] || target.split("/").at(-1));
        if (!parentPaths.has(target)) parentPaths.set(target, []);
        parentPaths.get(target).push(item.path);
      }
    }
    const projectRootUuid = (startPath) => {
      const seen = new Set();
      let cur = startPath;
      while (cur && !seen.has(cur) && seen.size < 32) {
        seen.add(cur);
        const parents = parentPaths.get(cur);
        if (!parents || !parents.length) return rootUuids.get(cur);
        if (parents.length > 1 && new Set(parents).size > 1) {
          const roots = [...new Set(parents.map((p) => projectRootUuid(p)).filter(Boolean))];
          return roots.length === 1 ? roots[0] : rootUuids.get(startPath);
        }
        cur = parents[0];
      }
      return rootUuids.get(startPath);
    };
    for (const sheet of sheets) if (labels.has(sheet.path)) sheet.label = labels.get(sheet.path);
    const ids = new Map(), byRawKey = new Map(), objects = [];
    const rules = new Map([["default", []]]);
    const model = { sheets, objects, variants: [{ id:"default", name:"Saved design" },
      ...config.variants.map(({id,name})=>({id,name}))], warnings };
    Object.defineProperty(model, "_rules", { value: rules });
    declareNativeVariants(model, nativeNames);
    const savedBudget = { nodes: 0, chars: 0 }, libraryCache = new Map();
    const denseBoard = raw.length > 1500;
    for (const item of raw) {
      const number = (ids.get(item.key) || 0) + 1;
      ids.set(item.key, number);
      const id = number === 1 ? item.key : `${item.key}#${number}`;
      if (number > 1) warnings.push(`${item.path}: duplicate saved identity ${item.key}; object IDs were disambiguated.`);
      const props = ownProps(item.metadata.properties);
      const part = PARTS.has(item.kind);
      const isSheet = item.kind === "sheet";
      const flags = (part || isSheet) ? partFlags(item.form) : null;
      const parentKey = item.kind === "pad" ? item.key.slice(0, item.key.lastIndexOf("/pad:")) : null;
      const parent = parentKey ? byRawKey.get(parentKey) : null;
      const sheetTarget = isSheet ? childPath(item.path, props.Sheetfile ?? props['Sheet file']) : null;
      if (part || isSheet) {
        props.DNP = yesNo(!flags.populated);
        props["Exclude from BOM"] = yesNo(flags.excludeFromBom);
        props["Exclude from board"] = yesNo(flags.excludeFromBoard);
        if (flags.excludeFromSim) props["Exclude from simulation"] = "Yes";
        if (flags.excludeFromPos) props["Exclude from position files"] = "Yes";
        if (part) {
          const unit = field(item.form, "unit");
          if (unit !== undefined) props.Unit = String(unit);
          const library = item.kind === "symbol" ? field(item.form, "lib_id") : textValue(item.form[1]);
          if (library !== undefined) props["Library ID"] = String(library);
        }
      }
      const record = { id, path: item.path, kind: item.kind, label: item.label,
        uuid: item.metadata.uuid, position: item.metadata.position, properties: props,
        saved: savedSettings(item, definitionsByPath.get(item.path), savedBudget, libraryCache, denseBoard),
        reference: part ? props.Reference || null : parent?.reference || null,
        parentId: parent?.id || null,
        ...(sheetTarget ? { sheetTarget } : {}),
        populated: (part || isSheet) ? flags.populated : parent ? parent.populated : null,
        populationReason: (part || isSheet) ? flags.populationReason : parent?.populationReason || null,
        excludeFromBom: (part || isSheet) ? flags.excludeFromBom : parent ? parent.excludeFromBom : null,
        excludeFromBoard: (part || isSheet) ? flags.excludeFromBoard : parent ? parent.excludeFromBoard : null };
      if (part || isSheet) {
        const simulation = flags.excludeFromSim;
        const position = flags.excludeFromPos;
        if (simulation || position) record.bomExclusions = { simulation, position };
        if (part) {
          record.association = sourceAssociation(item.form, projectRootUuid(item.path));
          const names = componentClasses(item.form, item.kind);
          if (names.length) record.savedComponentClasses = Object.freeze(names);
        }
        addNativePartRules(model, item, record);
      }
      objects.push(record);
      if (!byRawKey.has(item.key)) byRawKey.set(item.key, record);
    }
    propagateSheetFlags(objects);
    for (const variant of config.variants) {
      const selected = [];
      for (const rule of variant.parts) {
        const candidates = objects.filter((item) => PARTS.has(item.kind) &&
          (!rule.path || item.path === rule.path) &&
          (rule.uuid ? item.uuid === rule.uuid : item.reference === rule.reference));
        const label = rule.reference || rule.uuid;
        if (!candidates.length) { warnings.push(`${variant.name}: ${label} was not found${rule.path ? ` in ${rule.path}` : ""}; override skipped.`); continue; }
        const candidatePaths = new Set(candidates.map((item) => item.path));
        if (candidatePaths.size > 1) { warnings.push(`${variant.name}: ${label} exists in multiple files; specify File/Path; override skipped.`); continue; }
        if (rule.uuid && candidates.length !== 1) { warnings.push(`${variant.name}: UUID ${label} is ambiguous; override skipped.`); continue; }
        if (rule.reference) {
          const units = candidates.map((item) => item.properties.Unit || "");
          if (new Set(units).size !== units.length) {
            warnings.push(`${variant.name}: ${label} repeats within a file without distinct units; use UUID; override skipped.`);
            continue;
          }
        }
        selected.push({ ids: candidates.map((item) => item.id), populated: rule.populated, properties: rule.properties });
      }
      rules.set(variant.id, selected);
    }
    return model;
  }
  function applyVariant(model, variantId, instancePath = () => undefined) {
    if (!model || !Array.isArray(model.objects)) throw new Error("Invalid design model.");
    const overlays = variantId == null ? [] : model._rules?.get(variantId);
    if (!overlays) throw new Error(`Unknown variant: ${variantId}.`);
    const records = model.objects.map((item) => ({ ...item, properties: ownProps(item.properties) }));
    const byId = new Map(records.map((item) => [item.id, item]));
    for (const overlay of overlays) for (const id of overlay.ids) {
      const record = byId.get(id);
      if (!record) continue;
      if (overlay.instance) {
        const current = instancePath(record.path);
        if (current ? current !== overlay.instance : !overlay.singleInstance) continue;
      }
      Object.assign(record.properties, overlay.properties);
      if(isNativeVariantId(variantId)&&Object.keys(overlay.properties).length)record.nativeVariantFields=Object.keys(overlay.properties);
      if (typeof overlay.excludeFromBom === 'boolean') {
        record.excludeFromBom = overlay.excludeFromBom;
        record.properties["Exclude from BOM"] = yesNo(overlay.excludeFromBom);
      }
      if (typeof overlay.excludeFromBoard === 'boolean') {
        record.excludeFromBoard = overlay.excludeFromBoard;
        record.properties["Exclude from board"] = yesNo(overlay.excludeFromBoard);
      }
      const {excludeFromSimulation,excludeFromPosition}=overlay;
      if(typeof excludeFromSimulation==='boolean'||typeof excludeFromPosition==='boolean'){
        record.bomExclusions={
          simulation:excludeFromSimulation??Boolean(record.bomExclusions?.simulation),
          position:excludeFromPosition??Boolean(record.bomExclusions?.position)
        };
        if(record.bomExclusions.simulation)record.properties["Exclude from simulation"]="Yes";
        if(record.bomExclusions.position)record.properties["Exclude from position files"]="Yes";
      }
      if (overlay.populated !== undefined) {
        record.populationReason = overlay.populated ? null : record.populationReason || "DNP";
        record.populated = overlay.populated;
        record.properties.DNP = yesNo(!overlay.populated);
      }
    }
    for (const record of records) if (record.kind === "pad" && record.parentId) {
      const parent = byId.get(record.parentId);
      if (parent) { record.populated = parent.populated; record.populationReason = parent.populationReason; record.excludeFromBom = parent.excludeFromBom; }
    }
    propagateSheetFlags(records);
    return records;
  }
  function propagateSheetFlags(records) {
    const recordPaths = [...new Set(records.map((r) => r.path).filter(Boolean))];
    const pathSet = new Set(recordPaths);
    const byLower = new Map();
    for (const p of recordPaths) {
      const key = p.toLowerCase();
      if (!byLower.has(key)) byLower.set(key, []);
      byLower.get(key).push(p);
    }
    const sheetsByTarget = new Map();
    for (const r of records) {
      if (r.kind !== "sheet" || !r.sheetTarget) continue;
      let target = r.sheetTarget;
      if (!pathSet.has(target)) {
        const ci = byLower.get(target.toLowerCase());
        if (ci?.length === 1) target = ci[0];
        else if (root.KiCadBrowserData?.resolveSheetPath) {
          const rawName = r.properties?.Sheetfile ?? r.properties?.["Sheet file"] ?? target;
          target = root.KiCadBrowserData.resolveSheetPath(r.path, rawName, recordPaths) || target;
        }
      }
      if (!sheetsByTarget.has(target)) sheetsByTarget.set(target, []);
      sheetsByTarget.get(target).push(r);
    }
    if (!sheetsByTarget.size) return;
    // Propagate sheet-level DNP and exclusions down the hierarchy when all parent instances agree.
    for (let pass = 0; pass < 8; pass++) {
      let changed = false;
      for (const [targetPath, parents] of sheetsByTarget) {
        const allDnp = parents.every((p) => p.populated === false);
        const allNoBom = parents.every((p) => p.excludeFromBom === true);
        const allNoBoard = parents.every((p) => p.excludeFromBoard === true || p.properties?.["Exclude from board"] === "Yes");
        const allNoSim = parents.every((p) => Boolean(p.bomExclusions?.simulation));
        const allNoPos = parents.every((p) => Boolean(p.bomExclusions?.position));
        if (!allDnp && !allNoBom && !allNoBoard && !allNoSim && !allNoPos) continue;
        for (const r of records) {
          if (r.path !== targetPath || (r.kind !== "symbol" && r.kind !== "sheet")) continue;
          if (allDnp && r.populated !== false) {
            r.populated = false;
            r.populationReason = r.populationReason || "Sheet DNP";
            r.properties.DNP = "Yes";
            r.inheritedFromSheet = true;
            changed = true;
          }
          if (allNoBom && !r.excludeFromBom) {
            r.excludeFromBom = true;
            r.properties["Exclude from BOM"] = "Yes";
            r.inheritedFromSheet = true;
            changed = true;
          }
          if (allNoBoard && !r.excludeFromBoard) {
            r.excludeFromBoard = true;
            r.properties["Exclude from board"] = "Yes";
            r.inheritedFromSheet = true;
            changed = true;
          }
          if (allNoSim && !r.bomExclusions?.simulation) {
            r.bomExclusions = { simulation: true, position: Boolean(r.bomExclusions?.position) };
            r.properties["Exclude from simulation"] = "Yes";
            r.inheritedFromSheet = true;
            changed = true;
          }
          if (allNoPos && !r.bomExclusions?.position) {
            r.bomExclusions = { simulation: Boolean(r.bomExclusions?.simulation), position: true };
            r.properties["Exclude from position files"] = "Yes";
            r.inheritedFromSheet = true;
            changed = true;
          }
        }
      }
      if (!changed) break;
    }
  }
  root.KiCadDesignModel = { buildProject, validateProjectPaths, applyVariant, parseVariantConfig, declareNativeVariants, projectVariantNames, isNativeVariantId };
  if (typeof module === "object" && module.exports) module.exports = root.KiCadDesignModel;
})(typeof globalThis === "object" ? globalThis : this);

;
/* Saved-format capability disclosure; never upgrades or rewrites a design. */
((root)=>{'use strict';
 const value=x=>x&&typeof x==='object'&&!Array.isArray(x)?x.quoted:x;
 // Keep only compressed font data. Decode during viewport use, after the drawing is visible.
 function embeddedFonts(ast){
  const entries=ast.find(node=>Array.isArray(node)&&node[0]==='embedded_files');
  if(!entries)return undefined;
  const fonts=new Map();let encodedBytes=0;
  for(const entry of entries){
   if(!Array.isArray(entry)||entry[0]!=='file')continue;
   const field=key=>entry.find(node=>Array.isArray(node)&&node[0]===key);
   const name=value(field('name')?.[1]);
   if(value(field('type')?.[1])!=='font'||typeof name!=='string'||name.length>255||!/[.](ttf|otf)$/i.test(name))continue;
   if(fonts.has(name)){fonts.set(name,null);continue;}
   const data=field('data');
   if(!data)continue;
   let length=0;
   for(let i=1;i<data.length&&length<=3000000;i++)length+=String(value(data[i])).length;
   if(length>3000000||encodedBytes+length>8000000||fonts.size>=16)continue;
   const encoded=data.slice(1).map(value).join('');
   if(!encoded.startsWith('|')||!encoded.endsWith('|'))continue;
   encodedBytes+=length;
   fonts.set(name,{name,base64:encoded.slice(1,-1),checksum:value(field('checksum')?.[1])});
  }
  const assets=[...fonts.values()].filter(Boolean);
  return assets.length?assets:undefined;
 }
 const common='version generator generator_version uuid paper title_block embedded_fonts embedded_files legacy_source legacy_diagnostic'.split(' ');
 const known={kicad_pcb:new Set([...common,...'general layers setup net footprint module host page net_class segment arc via zone gr_line gr_arc gr_rect gr_circle gr_poly gr_text gr_curve gr_text_box gr_bitmap dimension target property group image'.split(' ')]),kicad_sch:new Set([...common,...'lib_symbols symbol sheet wire bus bus_entry junction no_connect label global_label hierarchical_label netclass_flag directive_label text text_box table image rule_area polyline rectangle circle arc bezier sheet_instances symbol_instances group'.split(' ')])};
 // Deliberately bounded numeric subset of KiCad 10 text expressions. See
 // https://docs.kicad.org/10.0/en/eeschema/eeschema.html#text-expressions
 // Units, strings, logical/time/random functions and unknown syntax stay literal.
 function numericExpression(source){
  if(source.length>4096)throw Error('expression length limit');
  const tokens=[];let offset=0;
  while(offset<source.length){
   if(/\s/.test(source[offset])){offset++;continue;}
   const match=/^(?:(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[a-zA-Z_][a-zA-Z_0-9]*|[+*/%^(),-])/.exec(source.slice(offset));
   if(!match)throw Error('unsupported expression syntax, unit or function');
   tokens.push(match[0]);offset+=match[0].length;if(tokens.length>256)throw Error('expression token limit');
  }
  let cursor=0;
  const finite=value=>{if(!Number.isFinite(value))throw Error('non-finite expression result or invalid domain');return value;};
  const take=token=>tokens[cursor]===token?(cursor++,true):false;
  function primary(depth){
   if(depth>32)throw Error('expression nesting limit');
   if(take('(')){const result=expression(0,depth+1);if(!take(')'))throw Error('missing closing parenthesis');return result;}
   const token=tokens[cursor++];if(token===undefined)throw Error('missing expression operand');
   if(/^(?:\d|\.)/.test(token))return finite(Number(token));
   if(!/^[a-z]/.test(token)||!take('('))throw Error('unsupported expression syntax, unit or function');
   const args=[];if(!take(')')){do{args.push(expression(0,depth+1));}while(take(','));if(!take(')'))throw Error('missing closing parenthesis');}
   const one={abs:Math.abs,sqrt:Math.sqrt,floor:Math.floor,ceil:Math.ceil};
   if(Object.prototype.hasOwnProperty.call(one,token)){if(args.length!==1)throw Error('invalid function argument count');return finite(one[token](args[0]));}
   if(token==='pow'){if(args.length!==2)throw Error('invalid function argument count');return finite(Math.pow(args[0],args[1]));}
   if(['min','max','sum','avg'].includes(token)){if(!args.length)throw Error('invalid function argument count');return finite(token==='min'?Math.min(...args):token==='max'?Math.max(...args):args.reduce((sum,value)=>sum+value,0)/(token==='avg'?args.length:1));}
   throw Error('unsupported expression function '+token);
  }
  function expression(minimum,depth){
   if(depth>32)throw Error('expression nesting limit');
   // Exponentiation binds more tightly than a leading sign and associates right.
   let left=take('+')?expression(3,depth+1):take('-')?-expression(3,depth+1):primary(depth+1);
   const precedence={'+':1,'-':1,'*':2,'/':2,'%':2,'^':3};
   while(Object.prototype.hasOwnProperty.call(precedence,tokens[cursor])&&precedence[tokens[cursor]]>=minimum){
    const operator=tokens[cursor++],right=expression(precedence[operator]+(operator==='^'?0:1),depth+1);
    if((operator==='/'||operator==='%')&&right===0)throw Error('division or modulo by zero');
    left=finite(operator==='+'?left+right:operator==='-'?left-right:operator==='*'?left*right:operator==='/'?left/right:operator==='%'?left%right:Math.pow(left,right));
   }
   return finite(left);
  }
  const result=expression(0,0);if(cursor!==tokens.length)throw Error('unsupported expression syntax, unit or function');return String(Object.is(result,-0)?0:result);
 }
 function textExpressions(input,warn=()=>{}){
  const text=String(input??''),expressions=[];let count=0;
  if(!text.includes('@{'))return {value:text,expressions};
  if(text.length>65536){const reason='text expression input limit';warn(reason+'; preserved literally.');return {value:text,expressions:[{raw:text,value:text,status:'unresolved',reason}]};}
  const endOf=(source,start)=>{let depth=1,quote=null;for(let i=start+2;i<source.length;i++){const char=source[i];if(quote){if(char==='\\'){i++;continue;}if(char===quote)quote=null;continue;}if(char==='"'||char==="'"){quote=char;continue;}if(char==='{')depth++;else if(char==='}'&&!--depth)return i;}return -1;};
  function expand(source,depth,record){
   if(depth>16)throw Error('nested text expression limit');
   let result='',position=0,start;
   while((start=source.indexOf('@{',position))>=0){
    if(count>=128){const reason='text expression count limit';if(!record)throw Error(reason);const raw=source.slice(start);expressions.push({raw,value:raw,status:'unresolved',reason});warn(reason+'; remaining text preserved literally.');return result+source.slice(position);}
    result+=source.slice(position,start);const end=endOf(source,start),raw=source.slice(start,end<0?source.length:end+1);let value=raw,reason;
    try{if(++count>128)throw Error('text expression count limit');if(end<0)throw Error('unclosed text expression');if(raw.length>4099)throw Error('expression length limit');value=numericExpression(expand(raw.slice(2,-1),depth+1,false));}
    catch(error){reason=error.message;if(!record)throw error;warn('Unsupported or invalid text expression: '+reason+'; preserved literally.');}
    if(record)expressions.push({raw,value,status:reason?'unresolved':'resolved',...(reason?{reason}:{})});
    result+=value;position=end<0?source.length:end+1;
   }
   return result+source.slice(position);
  }
  return {value:expand(text,0,true),expressions};
 }
 // Resolve saved text only: no environment, filesystem access or dynamic code execution.
 function textLinks(text,href){
  const target=input=>{if(typeof input!=='string'||input.length>4096||/[\x00-\x20\x7f]/.test(input))return null;
   if(/^#[^#/?\\]{1,64}$/.test(input))return {kind:'sheet',page:input.slice(1),target:input};
   if(!/^https?:\/\//i.test(input))return null;
   try{const url=new URL(input);if(url.username||url.password||!url.hostname)return null;return {kind:'web',target:url.href};}catch{return null;}
  };
  if(href!==undefined&&href!=='')return [target(href)].filter(Boolean);
  const links=new Map();for(const match of String(text??'').slice(0,65536).matchAll(/https?:\/\/[^\s<>"\u0000-\u001f]+/gi)){const link=target(match[0].replace(/[.,;!]+$/,''));if(link)links.set(link.target,link);if(links.size>=32)break;}
  return [...links.values()];
 }
 function textResolver(ast,options={},warn=()=>{}){
  const fields=node=>{const result=Object.fromEntries((node||[]).filter(x=>Array.isArray(x)&&value(x[0])==='property').map(x=>[String(value(x[1])),String(value(x[2])??'')]));for(const key of ['Reference','Value','Footprint','Datasheet','Description'])if(Object.prototype.hasOwnProperty.call(result,key))result[key.toUpperCase()]=result[key];return result;};
  const sheetContexts=(options.sheetContexts||[]).map(context=>({...context,fields:Object.assign(Object.create(null),context.fields)})),blocked=new Set(options.unavailableVariables||[]);
  const saved=Object.create(null),sources=Object.create(null),title=(ast||[]).find(x=>Array.isArray(x)&&value(x[0])==='title_block');
  const save=(key,text,source)=>{saved[key]=text;sources[key]=source;};
  for(const entry of title||[]){if(!Array.isArray(entry))continue;const key=String(value(entry[0]));if(['title','date','rev','company'].includes(key))save({title:'TITLE',date:'ISSUE_DATE',rev:'REVISION',company:'COMPANY'}[key],String(value(entry[1])??''),'Title block');if(key==='comment')save('COMMENT'+value(entry[1]),String(value(entry[2])??''),'Title block');}
  const project=options.textVariables||options.project?.text_variables||options.projectSettings?.text_variables||{};
  const globals=Object.create(null);for(const [key,text] of Object.entries(project))if(typeof text==='string'&&key.length<=200&&text.length<=65536){globals[key]=text;if(!Object.prototype.hasOwnProperty.call(saved,key))save(key,text,'Project');}
  for(const [key,text] of Object.entries(fields(ast)))save(key,text,'Drawing field');
  if(typeof options.path==='string'){save('FILENAME',options.path.split('/').pop(),'Drawing context');save('FILEPATH',options.path,'Drawing context');}
  for(const [key,text] of [['#',options.sheetNumber],['##',options.sheetCount],['SHEETNAME',options.sheetName],['PROJECTNAME',options.projectName]])if(text!==undefined)save(key,String(text),'Sheet context');
  const references=new Map();
  for(const node of ast||[]){if(!Array.isArray(node)||!['symbol','footprint','module'].includes(value(node[0])))continue;const local=fields(node),ref=local.Reference;if(ref)references.set(ref,references.has(ref)?null:local);}
  // Symbol fields are case-insensitive in KiCad. Sheet and project bindings
  // retain their saved case; never fold the entire hierarchy into one map.
  const objectKey=(owner,key)=>{if(Object.prototype.hasOwnProperty.call(owner||{},key))return key;const matches=Object.keys(owner||{}).filter(name=>name.toUpperCase()===key.toUpperCase());return matches.length===1?matches[0]:null;};
  const reported=new Set();
  function inspectText(input,local={},scopeStart=0,projectOnly=false){
   const raw=String(input??''),variables=new Map(),unresolved=new Set();
   if(!raw.includes('${')&&!raw.includes('@{'))return {raw,value:raw,fromVariable:false,variables:[],unresolved:[],status:'literal'};
   local=Object.assign(Object.create(null),local);for(const key of ['Reference','Value','Footprint','Datasheet','Description'])if(Object.prototype.hasOwnProperty.call(local,key))local[key.toUpperCase()]=local[key];
   let count=0;
   const expand=(text,chain=[],owner=local,start=0,globalOnly=false)=>text.replace(/\$\{([^{}]{1,200})\}/g,(token,key)=>{
    const separator=key.lastIndexOf(':'),target=separator>0?references.get(key.slice(0,separator)):null,field=separator>0?key.slice(separator+1):key;
    let own,lookup=key,source,nextOwner=owner,nextStart=start,nextGlobal=globalOnly;
    if(!globalOnly&&separator>0&&references.has(key.slice(0,separator))){own=target;lookup=objectKey(target,field);source='Reference '+key.slice(0,separator);nextOwner=target||{};}
    else if(!globalOnly&&objectKey(owner,key)!==null){own=owner;lookup=objectKey(owner,key);source=owner===local?'Selected object field':'Referenced object field';}
    else if(!globalOnly&&blocked.has(key)){source='Ambiguous sheet instance';}
    else {
     let index=globalOnly?-1:sheetContexts.findIndex((context,i)=>i>=start&&Object.prototype.hasOwnProperty.call(context.fields,key));
     if(index>start&&Object.prototype.hasOwnProperty.call(saved,key)&&sources[key]!=='Project')index=-1;
     if(index>=0){own=sheetContexts[index].fields;source=sheetContexts[index].source||'Sheet field';nextOwner={};nextStart=index;}
     else {own=globalOnly?globals:saved;source=globalOnly?'Project':sources[key];if(source==='Project'||source==='Title block'){nextOwner={};nextGlobal=true;}}
    }
    if(!own||!Object.prototype.hasOwnProperty.call(own,lookup)||typeof own[lookup]!=='string'){unresolved.add(key);variables.set(key,{name:key,source:source==='Ambiguous sheet instance'?source:separator>0&&references.has(key.slice(0,separator))?'Ambiguous or missing reference field':'Unavailable',raw:token});if(!reported.has(key)){reported.add(key);warn('Unresolved saved text variable '+token+'; preserved literally.');}return token;}
    const identity=source+'\0'+key+'\0'+nextStart;
    if(++count>256||chain.length>=8||chain.includes(identity)){unresolved.add(key);if(!reported.has(key)){reported.add(key);warn('Text variable '+token+' is recursive or exceeds the substitution limit; preserved literally.');}return token;}
    variables.set(key,{name:key,source:source||'Saved field',raw:own[lookup]});
    return expand(own[lookup],chain.concat(identity),nextOwner,nextStart,nextGlobal);
   });
   let resolved=expand(raw,[],local,scopeStart,projectOnly);if(resolved.length>65536){warn('Expanded text exceeds the saved-text limit; preserved literally.');resolved=raw;unresolved.add('Expansion limit');}
   const evaluated=textExpressions(resolved,warn);resolved=evaluated.value;for(const item of evaluated.expressions)if(item.status==='unresolved')unresolved.add(item.raw);
   return {raw,value:resolved,fromVariable:raw.includes('${'),fromExpression:evaluated.expressions.length>0,expressions:evaluated.expressions,variables:[...variables.values()],unresolved:[...unresolved],status:unresolved.size?'unresolved':'resolved'};
  }
  const resolve=(input,local={})=>inspectText(input,local).value;
  function list(local={}, {includeShadowed=false}={}){
   const names=new Set([...Object.keys(saved),...sheetContexts.flatMap(context=>Object.keys(context.fields)),...blocked,...Object.keys(local)]);
   for(const text of [...Object.values(saved),...sheetContexts.flatMap(context=>Object.values(context.fields)),...Object.values(local)])if(typeof text==='string')for(const match of text.matchAll(/\$\{([^{}]{1,200})\}/g))names.add(match[1]);
   const rows=[...names].sort().slice(0,512).map(name=>{const detail=inspectText('${'+name+'}',local),binding=detail.variables.find(item=>item.name===name);return {name,source:binding?.source||'Unavailable',raw:binding?.raw??'${'+name+'}',value:detail.value,status:detail.status,unresolved:detail.unresolved};});
   if(includeShadowed){
    const append=(name,source,raw,detail,scope)=>{if(rows.some(row=>row.name===name&&row.source===source))return;rows.push({name,source,raw,value:detail.value,status:detail.status,unresolved:detail.unresolved,scope,shadowed:true});};
    for(const [name,raw]of Object.entries(globals))append(name,'Project',raw,inspectText('${'+name+'}',{},0,true),'project');
    for(const [index,context]of sheetContexts.entries())for(const [name,raw]of Object.entries(context.fields))append(name,context.source||'Sheet field',raw,inspectText('${'+name+'}',{},index),'sheet');
   }
   return rows.slice(0,1024);
  }
  function properties(entries){const values=Object.create(null),provenance=Object.create(null);for(const [key,text] of Object.entries(entries||{})){const detail=inspectText(text,entries);values[key]=detail.value;if(detail.fromVariable||detail.fromExpression)provenance[key]=detail;}return {values,provenance};}
  return {resolve,fields,inspect:inspectText,list,properties};
 }
 // Saved hierarchy instances, not filenames, own sheet fields. The caller supplies its
 // existing parser/cache; this helper performs no I/O and never reads the environment.
 function textContext(files,path,{rootFile=path,instancePath,parse}={}){
  const child=(node,name)=>(node||[]).find(item=>Array.isArray(item)&&value(item[0])===name),field=(node,name)=>value(child(node,name)?.[1]);
  const byPath=new Map((files||[]).map(file=>[file.path,file])),cache=new Map(),candidates=[];
  const read=name=>{if(cache.has(name))return cache.get(name);const file=byPath.get(name);let ast=file?.ast;try{if(!ast&&file&&parse)ast=parse(file.content,file);}catch{}cache.set(name,ast);return ast;};
  const props=node=>Object.fromEntries((node||[]).filter(item=>Array.isArray(item)&&value(item[0])==='property').map(item=>[String(value(item[1])),String(value(item[2])??'')]));
  const relative=(parent,name)=>{if(typeof name!=='string'||!name||/^(?:[a-z]+:|[\\/])/i.test(name)||name.includes('${'))return null;const parts=parent.split('/').slice(0,-1);for(const part of name.replace(/\\/g,'/').split('/')){if(part==='..'){if(!parts.length)return null;parts.pop();}else if(part&&part!=='.')parts.push(part);}return parts.join('/');};
  let visited=0,incomplete=false;
  function visit(file,contexts,ids,names,ancestors){
   if(++visited>512||ancestors.length>=32||ancestors.includes(file)){incomplete=true;return;}
   const ast=read(file);if(!ast)return;
   const id=ids.every(Boolean)?'/'+ids.join('/'):null,name=names.every(item=>typeof item==='string')?(names.length?'/'+names.join('/')+'/':'/'):undefined;
   if(file===path)candidates.push({instancePath:id,parentPath:ancestors.at(-1)||null,parentInstancePath:ids.length>1&&ids.every(Boolean)?'/'+ids.slice(0,-1).join('/'):null,sheetContexts:contexts,sheetName:names.length?names.at(-1):'/',sheetPath:name,...(pageNumbers.has(id)?{sheetNumber:pageNumbers.get(id)}:{})});
   for(const sheet of (ast||[]).filter(item=>Array.isArray(item)&&value(item[0])==='sheet')){
    const fields=props(sheet),target=relative(file,fields.Sheetfile??fields['Sheet file']),uuid=field(sheet,'uuid');if(!target||!byPath.has(target))continue;
    const sheetName=fields.Sheetname??fields['Sheet name'],nextIds=ids.concat(uuid),nextNames=names.concat(sheetName);
    const nextId=nextIds.every(Boolean)?'/'+nextIds.join('/'):null;
    for(const instances of (sheet||[]).filter(item=>Array.isArray(item)&&value(item[0])==='instances'))for(const project of instances.filter(item=>Array.isArray(item)&&value(item[0])==='project'))for(const entry of project.filter(item=>Array.isArray(item)&&value(item[0])==='path'))if(String(value(entry[1])).replace(/\/$/,'')===id){const page=field(entry,'page');if(nextId&&page!==undefined)pageNumbers.set(nextId,String(page));}
    const bindings={...fields,SHEETFILE:fields.Sheetfile??fields['Sheet file']};if(sheetName!==undefined)bindings.SHEETNAME=sheetName;
    if(nextNames.every(item=>typeof item==='string'))bindings.SHEETPATH='/'+nextNames.join('/')+'/';
    visit(target,[{fields:bindings,source:bindings.SHEETPATH?'Sheet '+bindings.SHEETPATH:'Sheet fields ('+target+')',instancePath:nextIds.every(Boolean)?'/'+nextIds.join('/'):null},...contexts],nextIds,nextNames,ancestors.concat(file));
   }
  }
  // A direct child-file view may still receive its loaded ancestors. Recover a
  // unique saved root instead of treating the child as a new hierarchy root.
  const parents=new Map();for(const file of (files||[]).slice(0,512))for(const sheet of (read(file.path)||[]).filter(item=>Array.isArray(item)&&value(item[0])==='sheet')){const fields=props(sheet),target=relative(file.path,fields.Sheetfile??fields['Sheet file']);if(target&&byPath.has(target)){if(!parents.has(target))parents.set(target,new Set());parents.get(target).add(file.path);}}
  const roots=new Set(),seen=new Set();function ascend(file){if(seen.has(file)){return;}seen.add(file);const incoming=parents.get(file);if(!incoming?.size)roots.add(file);else for(const parent of incoming)ascend(parent);}
  ascend(rootFile);if(roots.size===1)rootFile=[...roots][0];else if(roots.size!==1)incomplete=true;
  const rootAst=read(rootFile),rootId=field(rootAst,'uuid'),pageNumbers=new Map();
  for(const group of (rootAst||[]).filter(item=>Array.isArray(item)&&value(item[0])==='sheet_instances'))for(const entry of group.filter(item=>Array.isArray(item)&&value(item[0])==='path')){const parts=String(value(entry[1])).split('/').filter(Boolean);if(parts[0]!==rootId)parts.unshift(rootId);const page=field(entry,'page');if(parts.every(Boolean)&&page!==undefined)pageNumbers.set('/'+parts.join('/'),String(page));}
  visit(rootFile,[],[rootId],[],[]);
  const selected=instancePath?candidates.filter(item=>item.instancePath?.replace(/\/$/,'')===String(instancePath).replace(/\/$/,'')):candidates;
  if(selected.length===1&&!incomplete)return {...selected[0],contextStatus:'resolved',instances:candidates};
  const unavailableVariables=[...new Set([...candidates.flatMap(item=>item.sheetContexts.flatMap(context=>Object.keys(context.fields))),'SHEETNAME','SHEETPATH','#'])];
  return {sheetContexts:[],unavailableVariables,contextStatus:selected.length>1?'ambiguous':'unavailable',instances:candidates};
 }
 function inspect(ast){
  const kind=String(value(ast?.[0])),field=name=>value(ast.find(x=>Array.isArray(x)&&value(x[0])===name)?.[1]);
  if(!Array.isArray(ast)||!known[kind])throw Error('Unsupported KiCad drawing root.');
  const generatorVersion=String(field('generator_version')??''),formatVersion=field('version')??null,major=/^(\d+)(?:\.|$)/.exec(generatorVersion),warnings=[];
  if(major&&Number(major[1])>10)warnings.push(`KiCad ${generatorVersion} is a forward-compatibility preview: only recognized saved constructs are rendered; new version features are not verified.`);
  for(const node of ast.filter(x=>Array.isArray(x)&&value(x[0])==='legacy_diagnostic'))warnings.push(String(value(node[1])));
  if(kind==='kicad_pcb'&&formatVersion!==null&&Number(formatVersion)<20200000)warnings.push('Restricted legacy PCB preview: saved modules, pads, tracks and supported graphics are rendered; unsupported constructs are disclosed.');
  const restrictedPreview=Boolean(field('legacy_source')||major&&Number(major[1])<8||kind==='kicad_pcb'&&formatVersion!==null&&Number(formatVersion)<20200000);
  if(restrictedPreview&&!field('legacy_source')&&!(kind==='kicad_pcb'&&Number(formatVersion)<20200000))warnings.push('Restricted KiCad 4–7 preview: only recognized saved constructs are rendered.');
  const unknown=[...new Set(ast.filter(Array.isArray).map(x=>String(value(x[0]))).filter(x=>!known[kind].has(x)))];
  if(unknown.length)warnings.push('Unrecognized saved drawing constructs omitted: '+unknown.slice(0,40).join(', ')+(unknown.length>40?' …':''));
  return {legacy:Boolean(field('legacy_source')||kind==='kicad_pcb'&&formatVersion!==null&&Number(formatVersion)<20200000),restrictedPreview,majorVersion:major?Number(major[1]):null,kind,generatorVersion:generatorVersion||null,formatVersion,forwardPreview:Boolean(major&&Number(major[1])>10),unknown,warnings};
 }
 const features=Object.freeze([
  {id:'drawing',label:'Saved schematic / PCB geometry',since:4,implemented:true},
  {id:'review',label:'Selection, properties, comments and comparison',since:4,implemented:true},
  {id:'hierarchy',label:'Sheet navigation and cross-sheet highlighting',since:4,implemented:true},
  {id:'copper',label:'Saved copper fills and zone outlines',since:4,implemented:true},
  {id:'models',label:'Repository-linked 3D models',since:4,implemented:true},
  {id:'embeddedAssets',label:'Embedded fonts and 3D assets',since:9,implemented:true,limitation:'Uses saved TrueType or OpenType faces and supported embedded PCB models. Invalid or oversized assets are skipped.'},
  {id:'componentClasses',label:'Component classes',since:9,implemented:true,limitation:'Shows saved PCB and schematic classes and rule-area matches supported by drawing geometry. Dynamic PCB conditions and custom DRC expressions require native KiCad.'},
  {id:'netclassRuleAreas',label:'Schematic net-class rule areas',since:9,implemented:true,limitation:'Shows saved directives, rule areas and sheet-local net assignments. Bus expansion and cross-sheet rule resolution require native KiCad.'},
  {id:'schematicTables',label:'Native schematic tables (horizontal)',since:9,implemented:true,limitation:'Horizontal tables with saved cell geometry are rendered. Rotated tables are omitted with a drawing diagnostic; table-cell contextual variables are not implemented.'}
 ]);
 function capability(info,id){
  const feature=features.find(f=>f.id===id);
  if(!feature)return {available:false,reason:'This feature is not recognized by the viewer.',upgrade:false};
  const major=info?.majorVersion;
  if(Number.isInteger(major)&&major<feature.since)return {available:false,upgrade:true,reason:`${feature.label} requires KiCad ${feature.since} or later. This drawing identifies itself as KiCad ${info.generatorVersion||major}. Upgrade to the latest stable KiCad and save a separate project copy. `+(feature.implemented?'':'This viewer also needs support for this feature; upgrading the project alone will not enable it.')};
  if(!feature.implemented)return {available:false,upgrade:false,reason:`${feature.label} is not implemented in this viewer. Upgrading KiCad alone will not enable it.`};
  return {available:true,upgrade:false,reason:feature.limitation||'Available for recognized saved data; existing geometry and connectivity limits still apply.'};
 }
 root.KiCadFileCompatibility={embeddedFonts,textResolver,textContext,textExpressions,textLinks,inspect,features,capability};if(typeof module==='object'&&module.exports)module.exports=root.KiCadFileCompatibility;
})(typeof globalThis==='object'?globalThis:this);

;
/* KiCad's default drawing sheet in world millimetres. Custom .kicad_wks is not interpreted. */
((root) => {
  "use strict";
  function build(page, path = "", options = {}) {
    const { width, height } = page || {};
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 20 || height <= 20) return [];
    const primitives = [], title = page.titleBlock || {};
    const emit = (p) => primitives.push({ color: "#a0a0a0", width: 0.1524, frame: true, path, ...p });
    const line = (x1, y1, x2, y2, kind = "title-block") => emit({ type: "line", points: [{x:x1,y:y1},{x:x2,y:y2}], kind });
    const rect = (x1, y1, x2, y2, kind) => emit({ type: "polygon", points: [{x:x1,y:y1},{x:x2,y:y1},{x:x2,y:y2},{x:x1,y:y2}], kind });
    const text = (x, y, content, size = 1.5, extra = {}) => {
      if (content === undefined || content === null || content === "") return;
      emit({ type: "text", x, y, text: String(content), size, fontWidth: size, fontHeight: size,
        angle: 0, align: "left", baseline: "middle", kind: "title-block", ...extra });
    };
    // Source: KiCad 10 template/pagelayout_default.kicad_wks, independently checked
    // with kicad-cli sch export svg. Coordinates in that file are relative to the
    // 10 mm margins; default title-block coordinates count from the lower right.
    rect(0, 0, width, height, "page");
    rect(10, 10, width - 10, height - 10, "page-frame");
    rect(12, 12, width - 12, height - 12, "page-frame");
    for (let x = 60; x < width - 10; x += 50) {
      line(x, 10, x, 12, "page-zone"); line(x, height - 12, x, height - 10, "page-zone");
    }
    for (let x = 35, i = 1; x < width - 10; x += 50, i++) {
      text(x, 11, i, 1.3, {kind:"page-zone"});
      text(x, height - 11, i, 1.3, {kind:"page-zone"});
    }
    for (let y = 60; y < height - 10; y += 50) {
      line(10, y, 12, y, "page-zone"); line(width - 12, y, width - 10, y, "page-zone");
    }
    for (let y = 35, i = 0; y < height - 10; y += 50, i++) {
      // KiCad's repetition increments the character, including beyond Z.
      text(11, y, String.fromCharCode(65 + i), 1.3, {kind:"page-zone",align:"center"});
      text(width - 11, y, String.fromCharCode(65 + i), 1.3, {kind:"page-zone",align:"center"});
    }
    const right = width - 10, bottom = height - 10, left = right - 110;
    rect(left, bottom - 34, right - 2, bottom - 2, "title-block");
    for (const offset of [5.5, 8.5, 12.5, 18.5]) line(left, bottom - offset, right - 2, bottom - offset);
    line(right - 90, bottom - 8.5, right - 90, bottom - 5.5);
    line(right - 26, bottom - 8.5, right - 26, bottom - 2);
    text(right - 87, bottom - 6.9, `Date: ${title.date || ""}`);
    text(right - 109, bottom - 4.1, options.kicadVersion ? `KiCad E.D.A. ${options.kicadVersion}` : "KiCad E.D.A.");
    text(right - 24, bottom - 6.9, `Rev: ${title.rev || ""}`, 1.5, {bold:true});
    text(right - 109, bottom - 6.9, `Size: ${page.format || "User"}`);
    text(right - 24, bottom - 4.1, `Id: ${options.sheetNumber || 1}/${options.sheetCount || 1}`);
    text(right - 109, bottom - 10.7, `Title: ${title.title || ""}`, 2, {bold:true,italic:true});
    text(right - 109, bottom - 14.3, `File: ${String(path).split(/[\\/]/).pop() || ""}`);
    text(right - 109, bottom - 17, `Sheet: ${options.sheetName || "/"}`);
    text(right - 109, bottom - 20, title.company, 1.5, {bold:true});
    for (let i = 0; i < 4; i++) text(right - 109, bottom - 23 - i * 3, title.comments?.[i]);
    return primitives;
  }
  root.KiCadWorksheet = { build };
  if (typeof module === "object" && module.exports) module.exports = root.KiCadWorksheet;
})(typeof globalThis === "object" ? globalThis : this);

;
/* KiCad Default layer RGB/alpha data, checked against KiCad 10 and upstream defaults.
 * Reference: https://docs.kicad.org/doxygen/builtin__color__themes_8h_source.html
 * Independent lookup API; no KiCad executable or user configuration is required. */
((root)=>{'use strict';
 const entries = {"F.Cu":["#c83434",1],"B.Cu":["#4d7fc4",1],"In1.Cu":["#7fc87f",1],"In2.Cu":["#ce7d2c",1],"In3.Cu":["#4fcbcb",1],"In4.Cu":["#db628b",1],"In5.Cu":["#a7a5c6",1],"In6.Cu":["#28ccd9",1],"In7.Cu":["#e8b2a7",1],"In8.Cu":["#f2eda1",1],"In9.Cu":["#8dcb81",1],"In10.Cu":["#ed7c33",1],"In11.Cu":["#5bc3eb",1],"In12.Cu":["#f76f8e",1],"In13.Cu":["#a7a5c6",1],"In14.Cu":["#28ccd9",1],"In15.Cu":["#e8b2a7",1],"In16.Cu":["#f2eda1",1],"In17.Cu":["#ed7c33",1],"In18.Cu":["#5bc3eb",1],"In19.Cu":["#f76f8e",1],"In20.Cu":["#a7a5c6",1],"In21.Cu":["#28ccd9",1],"In22.Cu":["#e8b2a7",1],"In23.Cu":["#f2eda1",1],"In24.Cu":["#ed7c33",1],"In25.Cu":["#5bc3eb",1],"In26.Cu":["#f76f8e",1],"In27.Cu":["#a7a5c6",1],"In28.Cu":["#28ccd9",1],"In29.Cu":["#e8b2a7",1],"In30.Cu":["#f2eda1",1],"F.Adhes":["#840084",1],"B.Adhes":["#000084",1],"F.Paste":["#b4a09a",0.9],"B.Paste":["#00c2c2",0.9],"F.SilkS":["#f2eda1",1],"B.SilkS":["#e8b2a7",1],"F.Mask":["#d864ff",0.4],"B.Mask":["#02ffee",0.4],"F.Fab":["#afafaf",1],"B.Fab":["#585d84",1],"F.CrtYd":["#ff26e2",1],"B.CrtYd":["#26e9ff",1],"Edge.Cuts":["#d0d2cd",1],"Margin":["#ff26e2",1],"Dwgs.User":["#c2c2c2",1],"Cmts.User":["#5994dc",1],"Eco1.User":["#b4dbd2",1],"Eco2.User":["#d8c852",1],"User.1":["#c2c2c2",1],"User.2":["#5994dc",1],"User.3":["#b4dbd2",1],"User.4":["#d8c852",1],"User.5":["#c2c2c2",1],"User.6":["#5994dc",1],"User.7":["#b4dbd2",1],"User.8":["#d8c852",1],"User.9":["#e8b2a7",1],"User.10":["#5994dc",1],"User.11":["#b4dbd2",1],"User.12":["#d8c852",1],"User.13":["#c2c2c2",1],"User.14":["#5994dc",1],"User.15":["#b4dbd2",1],"User.16":["#d8c852",1],"User.17":["#c2c2c2",1],"User.18":["#5994dc",1],"User.19":["#b4dbd2",1],"User.20":["#d8c852",1],"User.21":["#c2c2c2",1],"User.22":["#5994dc",1],"User.23":["#b4dbd2",1],"User.24":["#d8c852",1],"User.25":["#c2c2c2",1],"User.26":["#5994dc",1],"User.27":["#b4dbd2",1],"User.28":["#d8c852",1],"User.29":["#c2c2c2",1],"User.30":["#5994dc",1],"User.31":["#b4dbd2",1],"User.32":["#d8c852",1],"User.33":["#c2c2c2",1],"User.34":["#5994dc",1],"User.35":["#b4dbd2",1],"User.36":["#d8c852",1],"User.37":["#c2c2c2",1],"User.38":["#5994dc",1],"User.39":["#b4dbd2",1],"User.40":["#d8c852",1],"User.41":["#c2c2c2",1],"User.42":["#5994dc",1],"User.43":["#b4dbd2",1],"User.44":["#d8c852",1],"User.45":["#c2c2c2",1]};
 for(const value of Object.values(entries))Object.freeze(value);Object.freeze(entries);
 const hexFor=layer=>entries[String(layer)]?.[0]||'#c2c2c2';
 const opacityFor=layer=>entries[String(layer)]?.[1]??1;
 const colorFor=layer=>{const hex=hexFor(layer),a=opacityFor(layer);return a===1?hex:`rgba(${parseInt(hex.slice(1,3),16)},${parseInt(hex.slice(3,5),16)},${parseInt(hex.slice(5,7),16)},${a})`;};
 // Presentation hues keep the familiar front-red/back-blue identities while
 // avoiding neon masks and muddy low-contrast copper on each canvas theme.
 // The native lookup above remains available for source/default comparisons.
 const reviewDark=Object.freeze({'F.Cu':'#fa6f68','B.Cu':'#63a5ff','F.SilkS':'#e8dcae','B.SilkS':'#b5c8df','F.Fab':'#b2bbc9','B.Fab':'#8d9ab0','F.CrtYd':'#c59be0','B.CrtYd':'#7bc6cf','Edge.Cuts':'#d6deea','F.Mask':'#b197d7','B.Mask':'#77bdb5','F.Paste':'#d2afa0','B.Paste':'#98c9ce'});
 const reviewLight=Object.freeze({'F.Cu':'#b9474c','B.Cu':'#3268ae','F.SilkS':'#766126','B.SilkS':'#596a87','F.Fab':'#647086','B.Fab':'#606c83','F.CrtYd':'#8c519e','B.CrtYd':'#257b85','Edge.Cuts':'#465368','F.Mask':'#9279b8','B.Mask':'#4d968a','F.Paste':'#9d796a','B.Paste':'#448b93'});
 function reviewColorFor(layer,dark=true){
  const hex=(dark?reviewDark:reviewLight)[String(layer)]||hexFor(layer),alpha=opacityFor(layer);
  return alpha===1?hex:`rgba(${parseInt(hex.slice(1,3),16)},${parseInt(hex.slice(3,5),16)},${parseInt(hex.slice(5,7),16)},${alpha})`;
 }
 // Context keeps only eight percent of the layer hue; selected copper uses
 // reviewColorFor unchanged. Fixed neutral anchors keep both themes readable.
 function contextColorFor(layer,dark=true){
  const hex=(dark?reviewDark:reviewLight)[String(layer)]||hexFor(layer),base=dark?[135,145,155]:[115,123,131];
  return '#'+base.map((value,index)=>Math.round(value*.92+parseInt(hex.slice(1+index*2,3+index*2),16)*.08).toString(16).padStart(2,'0')).join('');
 }
 function fabricationLayer(role){
  const text=String(role||'').toLowerCase(),bottom=/bottom|\bbot\b/.test(text),side=bottom?'B.':'F.';
  if(/drill|plated/.test(text))return null;
  if(/outline|profile/.test(text))return 'Edge.Cuts';
  if(/copper/.test(text)){if(/inner|inr/.test(text)){const match=/copper,\s*l(\d+),\s*inr/.exec(text),named=/inner copper\s*(\d+)/.exec(text);const n=match?Number(match[1])-1:named?Number(named[1]):0;return n>=1&&n<=30?'In'+n+'.Cu':null;}return side+'Cu';}
  if(/mask/.test(text))return side+'Mask';
  if(/silk|legend/.test(text))return side+'SilkS';
  if(/paste/.test(text))return side+'Paste';return null;
 }
 const api=Object.freeze({entries,hexFor,opacityFor,colorFor,reviewColorFor,contextColorFor,fabricationLayer});root.KiCadLayerColors=api;
 if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);

;
/* Independent, read-only KiCad PCB geometry extraction. All coordinates are mm. */
((root) => {
  "use strict";
  const Compatibility=root.KiCadFileCompatibility||(typeof module==="object"&&module.exports?require("./file-compatibility.js"):null);
  const Worksheet=root.KiCadWorksheet||(typeof module==="object"&&module.exports?require("./worksheet.js"):null);
  const MAX_PRIMITIVES = root.KiCadDesignDiff?.MAX_RENDER_PRIMITIVES || (typeof require==='function'?require('./design-diff.js').MAX_RENDER_PRIMITIVES:1500000);
  const value = (item) => item && typeof item === "object" && !Array.isArray(item) ? item.quoted : item;
  const kind = (node) => {
    if (!Array.isArray(node)) return "";
    const head = node[0];
    return typeof head === "string" ? head : String(value(head));
  };
  const children = (node, name) => {
    if (!Array.isArray(node)) return [];
    const out = [];
    for (let i = 1; i < node.length; i++) {
      const part = node[i];
      if (Array.isArray(part)) {
        const head = part[0];
        if ((typeof head === "string" ? head : String(value(head))) === name) out.push(part);
      }
    }
    return out;
  };
  const child = (node, name) => {
    if (!Array.isArray(node)) return undefined;
    for (let i = 1; i < node.length; i++) {
      const part = node[i];
      if (Array.isArray(part)) {
        const head = part[0];
        if ((typeof head === "string" ? head : String(value(head))) === name) return part;
      }
    }
    return undefined;
  };
  const field = (node, name) => {
    const entry = child(node, name);
    return entry ? value(entry[1]) : undefined;
  };
  const num = (item, fallback = 0) => { const result = Number(value(item)); return Number.isFinite(result) ? result : fallback; };
  const point = (node, name) => {
    const entry = child(node, name);
    if (!entry || !Number.isFinite(Number(value(entry[1]))) || !Number.isFinite(Number(value(entry[2])))) return null;
    return { x: num(entry[1]), y: num(entry[2]) };
  };
  const savedTrackWidth = node => {
    const width = num(field(node, "width"));
    return width > 0 ? width : undefined;
  };
  function polygonArea(points, coordinates) {
    let twiceArea = 0;
    if (coordinates) {
      const originX = coordinates[0], originY = coordinates[1];
      for (let i = 2; i + 3 < coordinates.length; i += 2) {
        twiceArea += (coordinates[i] - originX) * (coordinates[i + 3] - originY)
          - (coordinates[i + 1] - originY) * (coordinates[i + 2] - originX);
      }
    } else {
      const origin = points[0];
      for (let i = 1; i + 1 < points.length; i++) {
        const a = points[i], b = points[i + 1];
        twiceArea += (a.x - origin.x) * (b.y - origin.y) - (a.y - origin.y) * (b.x - origin.x);
      }
    }
    return Number.isFinite(twiceArea) ? Math.abs(twiceArea) / 2 : null;
  }
  function packedZone(coordinates) {
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    for(let i=0;i<coordinates.length;i+=2){
      const x=coordinates[i],y=coordinates[i+1];
      minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);
    }
    return {zoneCoordinates:coordinates,zoneBounds:{x:minX,y:minY,w:maxX-minX,h:maxY-minY}};
  }
  function unpackZone(coordinates) {
    const points=new Array(coordinates.length/2);
    for(let i=0;i<points.length;i++)points[i]={x:coordinates[i*2],y:coordinates[i*2+1]};
    return points;
  }
  function packPrimitivesForTransfer(design) {
    if (!design || !Array.isArray(design.primitives) || design.primitives.length < 2000 || design._packedPrims) return [];
    const prims = design.primitives;
    const n = prims.length;
    const strList = [''];
    const strMap = new Map([['', 0]]);
    const intern = s => {
      if (!s) return 0;
      let id = strMap.get(s);
      if (id === undefined) { id = strList.length; strMap.set(s, id); strList.push(s); }
      return id;
    };
    // Tag 1 = 2-pt line (x0,y0,x1,y1,width); Tag 2 = simple circle (x,y,r,width,0)
    const lineIdx = [], circIdx = [], rest = [], restIdx = [];
    for (let i = 0; i < n; i++) {
      const p = prims[i];
      if (!p || p.frame || p.hidden || p.lineStyle || p.fillColor || p.sourceColor || p.pinOne || p.connectPoint || p.padCenter || p.opacity !== undefined) {
        rest.push(p); restIdx.push(i); continue;
      }
      if (p.type === 'line' && !p.fill && !p.hole && Array.isArray(p.points) && p.points.length === 2 &&
          Number.isFinite(p.points[0]?.x) && Number.isFinite(p.points[0]?.y) &&
          Number.isFinite(p.points[1]?.x) && Number.isFinite(p.points[1]?.y)) {
        lineIdx.push(i);
      } else if (p.type === 'circle' && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.r)) {
        circIdx.push(i);
      } else {
        rest.push(p); restIdx.push(i);
      }
    }
    const lc = lineIdx.length, cc = circIdx.length;
    if (lc + cc < 1000) return [];
    const lineF = new Float32Array(lc * 5);
    const lineI = new Int32Array(lc * 11);
    for (let k = 0; k < lc; k++) {
      const orig = lineIdx[k], p = prims[orig];
      const fo = k * 5, io = k * 11;
      lineF[fo] = p.points[0].x; lineF[fo + 1] = p.points[0].y;
      lineF[fo + 2] = p.points[1].x; lineF[fo + 3] = p.points[1].y;
      lineF[fo + 4] = p.width || 0.15;
      lineI[io] = orig;
      lineI[io + 1] = intern(p.layer);
      lineI[io + 2] = intern(p.color);
      lineI[io + 3] = intern(p.kind);
      lineI[io + 4] = intern(p.uuid);
      lineI[io + 5] = intern(p.ownerUuid);
      lineI[io + 6] = intern(p.reference);
      lineI[io + 7] = intern(p.netName);
      lineI[io + 8] = intern(p.objectCategory);
      lineI[io + 9] = intern(p.footprintMounting);
      lineI[io + 10] = (p.stroke === false ? 1 : 0) | (Number.isInteger(p.netCode) ? ((p.netCode + 1) << 2) : 0);
    }
    const circF = new Float32Array(cc * 4);
    const circI = new Int32Array(cc * 11);
    for (let k = 0; k < cc; k++) {
      const orig = circIdx[k], p = prims[orig];
      const fo = k * 4, io = k * 11;
      circF[fo] = p.x; circF[fo + 1] = p.y; circF[fo + 2] = p.r; circF[fo + 3] = p.width || 0;
      circI[io] = orig;
      circI[io + 1] = intern(p.layer);
      circI[io + 2] = intern(p.color);
      circI[io + 3] = intern(p.kind);
      circI[io + 4] = intern(p.uuid);
      circI[io + 5] = intern(p.ownerUuid);
      circI[io + 6] = intern(p.reference);
      circI[io + 7] = intern(p.netName);
      circI[io + 8] = intern(p.objectCategory);
      circI[io + 9] = intern(p.footprintMounting);
      const bits = (p.fill ? 1 : 0) | (p.hole ? 2 : 0) | (p.stroke === false ? 4 : 0);
      circI[io + 10] = bits | (Number.isInteger(p.netCode) ? ((p.netCode + 1) << 4) : 0);
    }
    const restI = new Int32Array(restIdx);
    design._packedPrims = { total: n, strings: strList, lineF, lineI, circF, circI, restI };
    design.primitives = rest;
    return [lineF.buffer, lineI.buffer, circF.buffer, circI.buffer, restI.buffer];
  }
  function unpackPrimitivesFromTransfer(design) {
    const pk = design?._packedPrims;
    if (!pk) return;
    const { total, strings, lineF, lineI, circF, circI, restI } = pk;
    const rest = design.primitives;
    const out = new Array(total);
    for (let k = 0; k < rest.length; k++) out[restI[k]] = rest[k];
    const lc = lineF.length / 5;
    for (let k = 0; k < lc; k++) {
      const fo = k * 5, io = k * 11;
      const flags = lineI[io + 10];
      const nc = flags >> 2;
      out[lineI[io]] = {
        type: 'line',
        points: [{ x: lineF[fo], y: lineF[fo + 1] }, { x: lineF[fo + 2], y: lineF[fo + 3] }],
        width: lineF[fo + 4],
        layer: strings[lineI[io + 1]] || undefined,
        color: strings[lineI[io + 2]] || undefined,
        kind: strings[lineI[io + 3]] || undefined,
        uuid: strings[lineI[io + 4]] || undefined,
        ownerUuid: strings[lineI[io + 5]] || undefined,
        reference: strings[lineI[io + 6]] || undefined,
        netName: strings[lineI[io + 7]] || undefined,
        objectCategory: strings[lineI[io + 8]] || undefined,
        footprintMounting: strings[lineI[io + 9]] || undefined,
        stroke: (flags & 1) ? false : undefined,
        netCode: nc > 0 ? nc - 1 : undefined
      };
    }
    const cc = circF.length / 4;
    for (let k = 0; k < cc; k++) {
      const fo = k * 4, io = k * 11;
      const flags = circI[io + 10];
      const nc = flags >> 4;
      out[circI[io]] = {
        type: 'circle',
        x: circF[fo], y: circF[fo + 1], r: circF[fo + 2],
        width: circF[fo + 3] || undefined,
        layer: strings[circI[io + 1]] || undefined,
        color: strings[circI[io + 2]] || undefined,
        kind: strings[circI[io + 3]] || undefined,
        uuid: strings[circI[io + 4]] || undefined,
        ownerUuid: strings[circI[io + 5]] || undefined,
        reference: strings[circI[io + 6]] || undefined,
        netName: strings[circI[io + 7]] || undefined,
        objectCategory: strings[circI[io + 8]] || undefined,
        footprintMounting: strings[circI[io + 9]] || undefined,
        fill: (flags & 1) ? true : undefined,
        hole: (flags & 2) ? true : undefined,
        stroke: (flags & 4) ? false : undefined,
        netCode: nc > 0 ? nc - 1 : undefined
      };
    }
    design.primitives = out;
    delete design._packedPrims;
  }
  function hydrateZonePoints(design) {
    if(!design)return design;
    if(design._packedPrims)unpackPrimitivesFromTransfer(design);
    if(!design.packedZones||design.releaseZonePoints)return design;
    let cache=new WeakMap();
    for(const primitive of design.primitives)if(primitive.zoneCoordinates){
      Object.defineProperty(primitive,'points',{enumerable:true,get(){
        const coordinates=primitive.zoneCoordinates;
        let points=cache.get(coordinates);
        if(!points){points=unpackZone(coordinates);cache.set(coordinates,points);}
        return points;
      }});
    }
    Object.defineProperty(design,'releaseZonePoints',{value:()=>{cache=new WeakMap();}});
    return design;
  }
  const points = node => children(child(node, "pts"), "xy").map(xy => ({x:num(xy[1]),y:num(xy[2])}));
  const uuid = (node) => String(field(node, "uuid") || field(node, "tstamp") || "");
  const hasAtom = (node, atom) => Array.isArray(node) && node.some((part) => !Array.isArray(part) && value(part) === atom);
  const hasFlag = (node, name) => Array.isArray(node) && node.some((part) => {
    if (Array.isArray(part) && kind(part) === name) {
      const state = value(part[1]);
      return state === undefined || state === true || state === "yes" || state === "true" || state === 1;
    }
    return !Array.isArray(part) && !(part && typeof part === "object") && part === name;
  });
  const hidden = (node) => hasFlag(node, "hide") || hasFlag(child(node, "effects"), "hide") ||
    hasFlag(child(child(node, "effects"), "font"), "hide");
  const rotation = (node) => num(child(node, "at")?.[3]);
  const PI = Math.PI;
  const toRadians = (degrees) => degrees * PI / 180;
  const round = (n) => Math.round(n * 1e8) / 1e8;
  const Palette=root.KiCadLayerColors||(typeof module==='object'&&module.exports?require('./layer-colors.js'):null);
  const colorFor = layer => Palette.colorFor(layer);
  const paperSizes = { A0: [1189, 841], A1: [841, 594], A2: [594, 420], A3: [420, 297], A4: [297, 210], A5: [210, 148],
    A: [279.4, 215.9], B: [431.8, 279.4], C: [558.8, 431.8], D: [863.6, 558.8], E: [1117.6, 863.6],
    USLetter: [279.4, 215.9], USLegal: [355.6, 215.9], USLedger: [431.8, 279.4] };
  function pageOf(ast, warnings) {
    const paper = child(ast, "paper") || child(ast, "page");
    const name = String(value(paper?.[1]) || "A4");
    let size = paperSizes[name];
    if (name === "User") size = [num(paper?.[2]), num(paper?.[3])];
    if (!size || size.some((dimension) => dimension <= 0)) {
      warnings.push(`Unsupported PCB paper ${name}; using A4 page dimensions.`); size = paperSizes.A4;
    }
    const portrait = paper?.some((part) => value(part) === "portrait");
    const block = child(ast,"title_block");
    const comments = Array(9).fill("");
    for (const item of children(block,"comment")) { const index = num(item[1]); if (index >= 1 && index <= 9) comments[index-1] = String(value(item[2]) || ""); }
    return { width: portrait ? size[1] : size[0], height: portrait ? size[0] : size[1], name,
      title:String(field(block,"title") || ""), date:String(field(block,"date") || ""),
      revision:String(field(block,"rev") || ""), company:String(field(block,"company") || ""), comments,format:name,titleBlock:{title:String(field(block,"title")||""),date:String(field(block,"date")||""),rev:String(field(block,"rev")||""),company:String(field(block,"company")||""),comments} };
  }
  function transformed(origin, angle) {
    const c = Math.cos(toRadians(angle)), s = Math.sin(toRadians(angle));
    return (p) => ({ x: round(origin.x + p.x * c + p.y * s), y: round(origin.y - p.x * s + p.y * c) });
  }
  const identity = (p) => p;
  function roundedRect(width, height, radius) {
    const w = width / 2, h = height / 2, r = Math.max(0, Math.min(radius, w, h));
    if (r < 1e-6) return [{x:-w,y:-h},{x:w,y:-h},{x:w,y:h},{x:-w,y:h}];
    const result = [];
    for (const [cx, cy, start] of [[w-r,-h+r,-90],[w-r,h-r,0],[-w+r,h-r,90],[-w+r,-h+r,180]]) {
      for (let step = 0; step <= 6; step++) {
        const a = toRadians(start + step * 15);
        result.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
      }
    }
    return result;
  }
  function oval(width, height) {
    const radius = Math.min(width, height) / 2;
    if (Math.abs(width - height) < 1e-9) return null;
    if (width > height) {
      const half = width / 2 - radius, result = [];
      for (let i = 0; i <= 12; i++) { const a = toRadians(-90 + i * 15); result.push({x:half + radius*Math.cos(a),y:radius*Math.sin(a)}); }
      for (let i = 0; i <= 12; i++) { const a = toRadians(90 + i * 15); result.push({x:-half + radius*Math.cos(a),y:radius*Math.sin(a)}); }
      return result;
    }
    return oval(height, width).map((p) => ({x:p.y,y:p.x}));
  }
  const pinOneColor='#c477ff';
  function footprintMounting(footprint) {
    const attributes = child(footprint, "attr");
    const savedSmd = hasAtom(attributes, "smd"), savedTht = hasAtom(attributes, "through_hole");
    if (savedSmd || savedTht) return savedSmd && savedTht ? "mixed" : savedSmd ? "smd" : "tht";

    let hasSmd = false, hasTht = false;
    for (const pad of children(footprint, "pad")) {
      const type = value(pad[2]);
      if (type === "smd") hasSmd = true;
      else if (type === "thru_hole") hasTht = true;
    }
    if (hasSmd && hasTht) return "mixed";
    return hasSmd ? "smd" : hasTht ? "tht" : "unknown";
  }
  function firstCopperPadNumber(footprint){
    let ball=null;
    for(const pad of children(footprint,'pad')){
      if(value(pad[2])==='np_thru_hole'||!child(pad,'layers')?.slice(1).some(layer=>/^(?:F|B|F&B|In[0-9]+|\*)\.Cu$/.test(value(layer))))continue;
      const number=String(value(pad[1])??'');
      if(number==='1')return number;
      if(number==='A1')ball=number;
    }
    return ball;
  }

  function viaCopperLayers(ast, layers) {
    const order = layers.filter(layer => layer.endsWith('.Cu'));
    const flags = new Map([['remove_unused_layers','connected'],['keep_end_layers','connected-and-ends'],['start_end_only','ends']]);
    const vias = new Map(), contacts = new Map();
    const netAt = (node, at) => {
      const net = field(node,'net');
      return at && net && JSON.stringify([net, Math.round(at.x*1e6), Math.round(at.y*1e6)]);
    };
    for (const node of children(ast,'via')) {
      const endpoints = (child(node,'layers') || []).slice(1).map(value).filter(layer => typeof layer === 'string' && layer.endsWith('.Cu'));
      const first = order.indexOf(endpoints[0]), last = order.indexOf(endpoints.at(-1));
      const span = endpoints.length>=2 && first>=0 && last>=0
        ? order.slice(Math.min(first,last),Math.max(first,last)+1) : endpoints.length ? endpoints : ['F.Cu','B.Cu'];
      let mode = 'all';
      for (const entry of node) {
        const name = Array.isArray(entry)?kind(entry):value(entry);
        const enabled = !Array.isArray(entry) || entry.length===1 || ['yes','true'].includes(value(entry[1]));
        if (enabled && flags.has(name)) mode = flags.get(name);
      }
      const key = netAt(node, point(node,'at'));
      if (key && mode.startsWith('connected') && !contacts.has(key)) contacts.set(key,new Set());
      vias.set(node,{span,mode,key});
    }
    if (contacts.size) {
      for (const node of ast) {
        const type = kind(node);
        if (type==='segment' || type==='arc') {
          const layer = field(node,'layer');
          for (const end of ['start','end']) contacts.get(netAt(node,point(node,end)))?.add(layer);
        } else if (type==='footprint' || type==='module') {
          const origin = point(node,'at');
          if (!origin) continue;
          const transform = transformed(origin,rotation(node));
          for (const pad of children(node,'pad')) {
            if (value(pad[2])==='np_thru_hole' || !field(pad,'net')) continue;
            const at = point(pad,'at') || {x:0,y:0};
            const found = contacts.get(netAt(pad,transform(at)));
            if (!found) continue;
            for (const layer of (child(pad,'layers') || []).slice(1).map(value)) {
              if (layer==='*.Cu') for (const copper of order) found.add(copper);
              else if (layer==='F&B.Cu') {found.add('F.Cu');found.add('B.Cu');}
              else found.add(layer);
            }
          }
        }
      }
    }
    for (const [node, entry] of vias) {
      const {span,mode,key} = entry;
      const zoneLayers = new Set((child(node,'zone_layer_connections') || []).slice(1).map(value));
      const ends = layer => layer===span[0] || layer===span.at(-1);
      entry.annuli = mode==='all' ? span : span.filter(layer =>
        mode==='ends' ? ends(layer) : mode==='connected-and-ends' && ends(layer) || zoneLayers.has(layer) || contacts.get(key)?.has(layer));
    }
    return vias;
  }
  // Two parallel User.2 cuts define the ends of a flex section. The
  // saved board outline supplies the side walls. Never insert PCB objects.
  function flexRegions(ast, world = p => p) {
    const groups = [], result = [];
    let count = 0;
    for (const row of ast) {
      if (row?.[0] !== 'gr_line' || field(row, 'layer') !== 'User.2') continue;
      if (++count > 64) return [];
      const a = point(row, 'start'), b = point(row, 'end');
      if (!a || !b) continue;
      const p = world([a.x, a.y]), q = world([b.x, b.y]);
      const dx = q[0]-p[0], dy = q[1]-p[1], length = Math.hypot(dx,dy);
      if (!(length > 0.01)) continue;
      let group = groups.find(g => Math.abs(dx*g.n[0]+dy*g.n[1]) < 0.001);
      if (!group) {
        group = {d:[dx/length,dy/length],n:[-dy/length,dx/length],cuts:[]};
        groups.push(group);
      }
      const dot = (v,u) => v[0]*u[0]+v[1]*u[1];
      const x = dot(p,group.d), y = dot(q,group.d);
      group.cuts.push({offset:dot(p,group.n),lo:Math.min(x,y),hi:Math.max(x,y)});
    }
    for (const {d,n,cuts} of groups) {
      cuts.sort((a,b) => a.offset-b.offset);
      while (cuts.length > 1) {
        const a = cuts.shift();
        const j = cuts.findIndex(b => b.offset-a.offset > 0.01 && Math.min(a.hi,b.hi)-Math.max(a.lo,b.lo) > 0.01);
        if (j < 0) continue;
        const [b] = cuts.splice(j,1);
        const lo = Math.min(a.lo,b.lo), hi = Math.max(a.hi,b.hi);
        const mid = (a.offset+b.offset)/2, along = (lo+hi)/2;
        result.push({center:[n[0]*mid+d[0]*along,n[1]*mid+d[1]*along],
          normal:n, halfWidth:(b.offset-a.offset)/2, halfLength:(hi-lo)/2});
      }
    }
    return result;
  }

  function build(ast, path = "", options = {}) {
    const warnings = [], primitives = [];
    if (kind(ast) !== "kicad_pcb") throw new Error("Expected a KiCad PCB AST.");
    if (field(ast,"generator")==="kicad-online-allegro-binary")
      warnings.push("Partial Allegro preview. Pad shapes and via sizes use saved bounds. Pours, mask, text, stackup and unsupported records are omitted. Verify in the original design.");
    const compatibility=Compatibility?.inspect(ast);
    warnings.push(...(compatibility?.warnings||[]));
    const variableText=Compatibility?.textResolver(ast,{...options,path},message=>{if(!warnings.includes(message))warnings.push(message);}),variableFields=new Map();
    const page = pageOf(ast, warnings);
    const layerNames = (child(ast, "layers") || []).slice(1).filter(Array.isArray).map((part) => String(value(part[1])));
    const netNames=new Map(children(ast,'net').filter(n=>typeof value(n[1])==='number'&&typeof value(n[2])==='string').map(n=>[value(n[1]),value(n[2])])),modernNamedNets=Number(field(ast,'version'))>=20260206;
    // Format metadata belongs to the board, not each generated primitive. In
    // large boards most graphics have no net declaration at all.
    const viaLayers = options.silkscreenOnly ? new Map() : viaCopperLayers(ast,layerNames);
    function netMeta(node){const declaration=child(node,'net');if(!declaration)return{};const id=value(declaration[1]);if(typeof id==='number'&&Number.isSafeInteger(id)&&id>=0)return{netId:id,netCode:String(id),netName:String(value(declaration[2])??netNames.get(id)??'')};if(modernNamedNets&&declaration.length===2&&typeof id==='string'&&id)return{netId:id,netCode:'name:'+id,netName:id};return{};}
    const push = (primitive) => {
      if (primitives.length >= MAX_PRIMITIVES) throw new Error("PCB has too many render primitives.");
      primitives.push(primitive);
    };
    const warned = new Set();
    let unsupportedCoverageEdges = false;
    const warn = (label, node) => {
      if (field(node,"layer") === "Edge.Cuts" && /^(?:gr|fp)_(?!text|bitmap)/.test(kind(node))) unsupportedCoverageEdges = true;
      if (warned.has(label) || warnings.length >= 1000) return;
      warned.add(label);
      warnings.push(`${label}${uuid(node) ? ` (example ${uuid(node)})` : ""} is not drawn exactly.`);
    };
    if(!options.silkscreenOnly){
      if(Worksheet){for(const primitive of Worksheet.build(page,path))push({...primitive,layer:"Worksheet"});}
      else warnings.push("Default worksheet module is unavailable.");
    }
    warnings.push("Custom .kicad_wks templates are not resolved; the standard KiCad drawing sheet is shown.");
    function base(node, layer, owner = {}) {
      const lineStyle=field(child(node,"stroke"),"type");
      return { layer, color: colorFor(layer), ...(["dash","dot","dash_dot","dash_dot_dot"].includes(lineStyle)?{lineStyle}:{}), uuid: uuid(node) || owner.uuid || undefined,
        ownerUuid: owner.ownerUuid || owner.uuid || undefined,
        reference: owner.reference || undefined, kind: owner.kind || kind(node),...netMeta(node),
        ...(owner.footprintMounting ? { footprintMounting: owner.footprintMounting } : {}),
        ...(owner.kind==='pad'?{name:owner.name,pinNumber:owner.pinNumber,pinName:owner.pinName,netName:owner.netName,netId:owner.netId,netCode:owner.netCode,
          padCenter:owner.padCenter,padWidth:owner.padWidth,padHeight:owner.padHeight,padAngle:owner.padAngle,padShape:owner.padShape,...(owner.pinOne?{pinOne:true}:{})}:{}) };
    }
    function isFilled(node) {
      const fill = child(node,"fill");
      return ["yes","solid"].includes(value(fill?.[1])) || field(fill,"type") === "solid";
    }
    function strokeWidth(node) {
      const stroke = child(node, "stroke");
      return Math.max(0.01, num(child(stroke, "width")?.[1], num(field(node, "width"), .15)));
    }
    function drawShape(node, layer, transform = identity, owner = {}) {
      const type = kind(node), meta = base(node, layer, owner), width = strokeWidth(node);
      const withPoints = (typeName, pts, fill = false) => {
        if (pts.some((p) => !p)) { warn(type,node); return; }
        push({ type: typeName, points: pts.map(transform), width, fill, ...meta });
      };
      if (["gr_line", "fp_line"].includes(type)) withPoints("line", [point(node,"start"),point(node,"end")]);
      else if (["gr_arc", "fp_arc", "arc"].includes(type)) {
        let start = point(node,"start"), mid = point(node,"mid"), end = point(node,"end");
        if(start && end && !mid && child(node,"angle")){
          // KiCad 4/5 arcs store a centre and start point, with a signed sweep.
          const center=start,sweep=num(field(node,"angle"))*Math.PI/180,dx=end.x-center.x,dy=end.y-center.y;
          const at=theta=>({x:center.x+dx*Math.cos(theta)-dy*Math.sin(theta),y:center.y+dx*Math.sin(theta)+dy*Math.cos(theta)});
          start=end;mid=at(sweep/2);end=at(sweep);
        }
        if (start && mid && end) push({ type:"arc", start:transform(start), mid:transform(mid), end:transform(end), width, ...meta, ...(type==="arc"?{savedTrackWidthMm:savedTrackWidth(node)}:{}) });
        else warn(type, node);
      } else if (["gr_curve", "fp_curve"].includes(type)) {
        const controls=points(node);
        if (controls.length===4) withPoints("bezier",controls);
        else warn(type,node);
      } else if (["gr_rect", "fp_rect"].includes(type)) {
        const a = point(node,"start"), b = point(node,"end");
        if (a && b) withPoints("polygon", [{x:a.x,y:a.y},{x:b.x,y:a.y},{x:b.x,y:b.y},{x:a.x,y:b.y}], isFilled(node));
      } else if (["gr_circle", "fp_circle"].includes(type)) {
        const center = point(node,"center"), end = point(node,"end");
        if (center && end) {
          const c = transform(center), edge = transform(end);
          push({ type:"circle", x:c.x, y:c.y, r:Math.hypot(edge.x-c.x,edge.y-c.y), width,
            fill:isFilled(node), ...meta });
        }
      } else if (["gr_poly", "fp_poly"].includes(type)) {
        const pts = points(node);
        if (pts.length >= 3) withPoints("polygon", pts, isFilled(node));
      } else if (["gr_text", "fp_text", "property"].includes(type)) {
        if (hidden(node)) return;
        const at = point(node,"at");
        const content = type === "property" ? value(node[2]) : value(node[type === "fp_text" ? 2 : 1]);
        const effects = child(node,"effects"), font = child(effects,"font");
        const fontSize = child(font,"size"), justify = child(effects,"justify");
        const justification = justify?.slice(1).map((part) => String(value(part))) || [];
        if (at && content != null) push({ type:"text", text:variableText?.resolve(content,variableFields.get(owner.uuid)||{})??String(content), ...transform(at),
          size:num(fontSize?.[2],1), angle:-rotation(node), width:.15,
          property:type==="property"?String(value(node[1])):type==="fp_text"&&value(node[1])==="reference"?"Reference":type==="fp_text"&&value(node[1])==="value"?"Value":undefined,
          ...(justification.includes("mirror")?{mirror:true}:{}),
          fontFace:field(font,"face"),
          bold:hasAtom(font,"bold") || !!child(font,"bold"),
          italic:hasAtom(font,"italic") || !!child(font,"italic"),
          align:justification.includes("left") ? "left" : justification.includes("right") ? "right" : "center",
          baseline:justification.includes("top") ? "top" : justification.includes("bottom") ? "bottom" : "middle",
          ...meta });
      } else warn(type, node);
    }
    function pad(node, footprint, transform) {
      const at = point(node,"at") || {x:0,y:0}, center = transform(at), shape = String(value(node[3]) || "rect");
      const size = child(node,"size"), width = num(size?.[1]), height = num(size?.[2]);
      if (width <= 0 || height <= 0) { warn("Pad with invalid size",node); return; }
      const rawLayers = (child(node,"layers") || []).slice(1).map((part) => String(value(part)));
      const selected = [...new Set(rawLayers.flatMap((item) => item.startsWith("*.")
        ? layerNames.filter((layer) => layer.endsWith(item.slice(1))) : item==='F&B.Cu'?['F.Cu','B.Cu']:[item]))];
      if (!selected.length) { warn("Pad without renderable layers",node); return; }
      // KiCad serializes the pad angle in board coordinates, even though its
      // position is footprint-local. An omitted angle is therefore zero.
      const localAngle = rotation(node);
      const orient = transformed(center, localAngle);
      const padUUID = uuid(node) || footprint.uuid;
      const drillNode = child(node,"drill");
      const ovalDrill = value(drillNode?.[1]) === "oval";
      const drill = num(drillNode?.[ovalDrill ? 2 : 1]);
      const drillHeight = ovalDrill ? num(drillNode?.[3]) : drill;
      const offsetNode = child(drillNode,"offset");
      const drillOffset = offsetNode ? {x:num(offsetNode[1]),y:num(offsetNode[2])} : {x:0,y:0};
      const holeCenter = orient(drillOffset);
      for (const layer of selected) {
        const meta = { layer, color:colorFor(layer), uuid:padUUID, ownerUuid:footprint.uuid,
          reference:footprint.reference, footprintMounting:footprint.footprintMounting,
          kind:"pad", name:String(value(node[1]) || ""), pinNumber:String(value(node[1]) || ""),
          padCenter:{...center}, padWidth:width, padHeight:height, padAngle:-localAngle,padShape:shape,
          pinName:String(field(node,"pinfunction") || ""), ...netMeta(node), padType:String(value(node[2])||""), fill:true };
        if(meta.pinNumber===footprint.pinOneNumber&&meta.padType!=='np_thru_hole'&&layer.endsWith('.Cu'))meta.pinOne=true;
        if (shape === "circle") push({ type:"pad", x:center.x, y:center.y, r:width/2, ...meta });
        else if (shape === "custom") {
          const options = child(node,"options"), anchor = String(field(options,"anchor") || "");
          if (anchor === "rect") push({ type:"pad", points:roundedRect(width,height,0).map(orient), ...meta });
          else if (anchor === "circle") {
            if (Math.abs(width-height) > 1e-8) warn("Noncircular custom pad anchor",node);
            push({ type:"pad", x:center.x, y:center.y, r:Math.min(width,height)/2, ...meta });
          } else { warn(`Unsupported custom pad anchor ${anchor || "(missing)"}`,node); continue; }
          const shapes = child(node,"primitives");
          if (shapes) for (const primitive of shapes.slice(1)) {
            if (!Array.isArray(primitive)) continue;
            const primitiveKind = kind(primitive);
            if (!["gr_poly","gr_line","gr_arc","gr_circle","gr_rect"].includes(primitiveKind)) {
              warn(`Unsupported custom pad primitive ${primitiveKind}`,node); continue;
            }
            const explicitWidth = field(primitive,"width");
            if (["gr_line","gr_arc"].includes(primitiveKind) && explicitWidth !== undefined && num(explicitWidth) <= 0) {
              warn(`Zero-width custom pad ${primitiveKind}`,node); continue;
            }
            drawShape(primitive,layer,orient,meta);
          }
        }
        else {
          let outline;
          if (shape === "rect") outline = roundedRect(width,height,0);
          else if (shape === "roundrect") outline = roundedRect(width,height,Math.min(width,height)*num(field(node,"roundrect_rratio"),.25));
          else if (shape === "oval") outline = oval(width,height) || roundedRect(width,height,Math.min(width,height)/2);
          else { warn(`Unsupported ${shape} pad`,node); continue; }
          push({ type:"pad", points:outline.map(orient), ...meta });
        }
        if (drill > 0 && drillHeight > 0) {
          const holeMeta = { layer, color:"#111b25", fill:true, hole:true,
            uuid:padUUID, ownerUuid:footprint.uuid, reference:footprint.reference, kind:"drill",
            footprintMounting:footprint.footprintMounting, objectCategory:"pads",...netMeta(node) };
          if (ovalDrill && Math.abs(drill-drillHeight) > 1e-9) {
            const holeTransform = transformed(holeCenter,localAngle);
            push({ type:"polygon", points:oval(drill,drillHeight).map(holeTransform), ...holeMeta });
          } else push({ type:"circle", x:holeCenter.x, y:holeCenter.y, r:drill/2, ...holeMeta });
        }
      }
    }
    for (const node of ast.slice(1)) {
      if (!Array.isArray(node)) continue;
      const type = kind(node), layer = String(field(node,"layer") || "F.Cu");
      if(options.silkscreenOnly && !["footprint","module"].includes(type) && !["F.SilkS","B.SilkS"].includes(layer))continue;
      if (type === "segment") {
        const a = point(node,"start"), b = point(node,"end");
        if (a && b) push({ type:"line", points:[a,b], layer, color:colorFor(layer),
          width:num(field(node,"width"),.2), savedTrackWidthMm:savedTrackWidth(node), fill:false, uuid:uuid(node) || undefined, kind:"track",...netMeta(node) });
      } else if (type === "arc") {
        drawShape(node,layer);
      } else if (type === "via" && !options.silkscreenOnly) {
        const at = point(node,"at"), diameter = num(field(node,"size")), drill = num(field(node,"drill"));
        if (!at || diameter <= 0) { warn("Via with invalid dimensions",node); continue; }
        const {span,annuli} = viaLayers.get(node);
        const plated = new Set(annuli);
        for (const copper of span) {
          if (plated.has(copper)) push({ type:"circle", ...at, r:diameter/2, layer:copper, color:"#c5aa6c", fill:true,
            uuid:uuid(node) || undefined, kind:"via",...netMeta(node) });
          if (drill > 0) push({ type:"circle", ...at, r:drill/2, layer:copper, color:"#111b25", fill:true,
            hole:true, uuid:uuid(node) || undefined, kind:"drill", objectCategory:"vias",...netMeta(node) });
        }
      } else if (["footprint","module"].includes(type)) {
        const origin = point(node,"at");
        if (!origin) { warn("Footprint without placement",node); continue; }
        const angle = rotation(node);
        // Saved KiCad footprint-local coordinates already encode a back-side
        // flip. Applying another mirror places pads on the wrong side.
        const transform = transformed(origin,angle);
        const properties = children(node,"property");
        const local=variableText?.fields(node)||{};
        for(const sub of children(node,"fp_text")){const name=String(value(sub[1]));if(name==='reference')local.Reference=String(value(sub[2])??'');if(name==='value')local.Value=String(value(sub[2])??'');}
        if(local.Reference!==undefined)local.REFERENCE=local.Reference;if(local.Value!==undefined)local.VALUE=local.Value;
        if(uuid(node))variableFields.set(uuid(node),local);
        const reference = local.Reference||"";
        const owner = { uuid:uuid(node), reference, footprintMounting:footprintMounting(node),
          pinOneNumber:options.silkscreenOnly?null:firstCopperPadNumber(node) };
        const firstPrimitive = primitives.length;
        for (const sub of node.slice(1)) {
          if (!Array.isArray(sub)) continue;
          const subType = kind(sub), subLayer = String(field(sub,"layer") || layer);
          if(options.silkscreenOnly && !["F.SilkS","B.SilkS"].includes(subLayer))continue;
          if (subType === "pad") pad(sub,owner,transform);
          else if (["fp_line","fp_arc","fp_rect","fp_circle","fp_poly","fp_curve","fp_text"].includes(subType)) drawShape(sub,subLayer,transform,owner);
          else if (subType === "property") drawShape(sub,subLayer,transform,owner);
          else if (subLayer==="Edge.Cuts" && subType.startsWith("fp_")) warn(subType,sub);
        }
        const padPrimitives = primitives.slice(firstPrimitive).filter((part) => part.type === "pad");
        const coordinates = padPrimitives.flatMap((part) => part.points || (part.r ? [
          {x:part.x-part.r,y:part.y-part.r},{x:part.x+part.r,y:part.y+part.r}] : []));
        if (coordinates.length && owner.uuid && primitives.length < MAX_PRIMITIVES) {
          const xs = coordinates.map((p) => p.x), ys = coordinates.map((p) => p.y),
            minX = Math.min(...xs)-.3, maxX = Math.max(...xs)+.3,
            minY = Math.min(...ys)-.3, maxY = Math.max(...ys)+.3;
          primitives.splice(firstPrimitive,0,{ type:"polygon", points:[{x:minX,y:minY},{x:maxX,y:minY},
            {x:maxX,y:maxY},{x:minX,y:maxY}], layer, color:"#000000", fill:false, stroke:false,
            pick:true, uuid:owner.uuid, ownerUuid:owner.uuid, reference, kind:"footprint-hit",
            footprintMounting:owner.footprintMounting });
        }
      } else if (type === "zone") {
        const filled = children(node,"filled_polygon");
        const zoneName = String(field(node,"name") || "Zone");
        const fillByLayer = new Map(), fillPrimitives = [];
        if (filled.length) {
          for (const region of filled) {
            const regionLayer = String(field(region,"layer") || layer), coordinates=child(region,"pts")?.[1];
            const geometry=coordinates instanceof Float64Array
              ? options.packedZones?packedZone(coordinates):{points:unpackZone(coordinates)} : {points:points(region)};
            if (!geometry.zoneCoordinates && geometry.points.length < 3) continue;
            const area = polygonArea(geometry.points, geometry.zoneCoordinates);
            fillByLayer.set(regionLayer, area === null ? NaN : (fillByLayer.get(regionLayer) ?? 0) + area);
            // Doubled-back bridges across cut-outs cancel in the signed area.
            const primitive = {type:"polygon", ...geometry, layer:regionLayer, color:colorFor(regionLayer),
              fill:true, stroke:false, opacity:.22, uuid:uuid(node) || undefined, kind:"zone", zoneName, ...netMeta(node)};
            fillPrimitives.push(primitive);push(primitive);
          }
        } else {
          warn("Unfilled zone",node);
        }
        const outlineLayers=(child(node,'layers')||[]).slice(1).map(item=>String(value(item)));
        for (const primitive of fillPrimitives) {
          const area = fillByLayer.get(primitive.layer);
          if (Number.isFinite(area)) primitive.zoneFillAreaMm2 = area;
        }
        const outlines = children(node,'polygon').map(points).filter(pts => pts.length >= 3);
        const outlineAreas = outlines.map(pts => polygonArea(pts));
        const outlineArea = outlineAreas.every(Number.isFinite) ? outlineAreas.reduce((sum, area) => sum + area, 0) : undefined;
        for (const pts of outlines) {
          for (const outlineLayer of outlineLayers.length ? outlineLayers : [layer]) {
            push({type:'polygon',points:pts,layer:outlineLayer,color:colorFor(outlineLayer),fill:false,width:.15,
              uuid:uuid(node)||undefined,kind:'zone-outline',zoneName,zoneOutlineAreaMm2:outlineArea,...netMeta(node)});
          }
        }
      } else if (["gr_line","gr_arc","gr_rect","gr_circle","gr_poly","gr_curve","gr_text"].includes(type)) drawShape(node,layer);
      else if ((["gr_text_box","gr_bitmap","dimension","target"].includes(type)||layer==="Edge.Cuts"&&type.startsWith("gr_"))) warn(type,node);
    }
    const priority = (item) => item.frame ? -100 : item.kind === "footprint-hit" ? -20 :
      item.kind === "zone" ? -10 : item.kind === "zone-outline" ? -9 :
      item.kind === "track" ? 0 : item.kind === "via" ? 1 : item.kind === "pad" ? 2 :
      item.kind === "drill" ? 3 : 0;
    primitives.sort((a,b) => priority(a)-priority(b));
    const bands = options.silkscreenOnly ? [] : flexRegions(ast);
    return { primitives, page, warnings, compatibility, unsupportedCoverageEdges, ...(bands.length ? {flexRegions:bands} : {}), embeddedFonts:Compatibility?.embeddedFonts?.(ast), layers:layerNames.length ? layerNames : [...new Set(primitives.map((item) => item.layer))], path,
      ...(options.packedZones&&primitives.some(primitive=>primitive.zoneCoordinates)?{packedZones:true}:{}) };
  }
  root.KiCadPCBRenderer = { build, flexRegions, colorFor, firstCopperPadNumber, footprintMounting, pinOneColor, hydrateZonePoints, packPrimitivesForTransfer, viaCopperLayers };
  if (typeof module === "object" && module.exports) module.exports = root.KiCadPCBRenderer;
})(typeof globalThis === "object" ? globalThis : this);

;
/* Read-only saved PCB nets and per-file schematic source connectivity, in mm. */
((root) => {
  "use strict";
  const diff = root.KiCadDesignDiff || (typeof require === "function" ? require("./design-diff.js") : null);
  const value = (item) => item && typeof item === "object" && !Array.isArray(item) ? item.quoted : item;
  const kind = (node) => Array.isArray(node) ? String(value(node[0])) : "";
  const children = (node, name) => Array.isArray(node) ? node.filter((part) => kind(part) === name) : [];
  const child = (node, name) => children(node, name)[0];
  const field = (node, name) => value(child(node, name)?.[1]);
  const point = (node, name) => {
    const entry = child(node, name);
    return entry && Number.isFinite(value(entry[1])) && Number.isFinite(value(entry[2]))
      ? { x:value(entry[1]), y:value(entry[2]) } : null;
  };
  const validPoint = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y);
  const distance = (a, b) => Math.hypot(b.x-a.x, b.y-a.y);
  const EPS = 1e-7; // Sub-nanometre serialization tolerance, not a proximity connection.
  const LABELS = new Set(["label", "global_label", "hierarchical_label"]);
  const DIRECTIVES = new Set(["netclass_flag", "directive_label"]);
  const RULE_AREA_BORDER_MM = 0.000005; // KiCad tests directive attachments within 5 schematic internal units.
  const fresh = (path, code, name, type) => ({ id:`${path}/net:${code}`, path, code, name, displayName:name, kind:type,
    objectIds:[], uuids:[], primitives:[], stats:{ pads:0, tracks:0, vias:0, zones:0, lengthMm:0 }, members:[] });
  function displayName(net) {
    if(typeof net?.displayName==='string' && net.displayName)return net.displayName;
    // Older prepared models may contain a source UUID in their unnamed fallback.
    if(net?.kind==='schematic' && /^Unnamed network \(/.test(net.name||''))return 'Unnamed network';
    return typeof net?.name==='string' && net.name ? net.name : 'Unnamed network';
  }
  function arcLength(node) {
    return arcLengthBetween(point(node,"start"),point(node,"mid"),point(node,"end"));
  }
  function arcLengthBetween(a,b,c) {
    if(!validPoint(a)||!validPoint(b)||!validPoint(c))return null;
    // Translate to start to avoid precision loss for far-from-origin designs.
    const bx=b.x-a.x, by=b.y-a.y, cx=c.x-a.x, cy=c.y-a.y;
    const determinant=2*(bx*cy-by*cx);
    if (Math.abs(determinant) <= 1e-12 * Math.max(1,bx*bx+by*by,cx*cx+cy*cy)) return null;
    const bb=bx*bx+by*by, cc=cx*cx+cy*cy;
    const ox=(cy*bb-by*cc)/determinant, oy=(bx*cc-cx*bb)/determinant;
    const angle=(x,y)=>Math.atan2(y-oy,x-ox), turn=2*Math.PI;
    const positive=(r)=>(r%turn+turn)%turn;
    const start=angle(0,0), through=positive(angle(bx,by)-start), end=positive(angle(cx,cy)-start);
    const sweep=through <= end+1e-12 ? end : turn-end;
    return Math.hypot(ox,oy)*sweep;
  }
  function trackPrimitiveLength(primitive) {
    if(primitive?.kind==='arc'||primitive?.kind==='track'&&primitive.type==='arc'){
      return arcLengthBetween(primitive.start,primitive.mid,primitive.end);
    }
    const [start,end]=primitive?.kind==='track'?primitive.points||[]:[];
    return validPoint(start)&&validPoint(end)?distance(start,end):null;
  }
  function pcbPrimitiveMatches(kind, primitive) {
    switch (kind) {
      case 'pad': return primitive === 'pad' || primitive === 'drill';
      case 'zone': return primitive === 'zone' || primitive === 'zone-outline';
      case 'segment': return primitive === 'track';
      case 'arc': return primitive === 'arc' || primitive === 'track';
      default: return primitive === 'via' || primitive === 'drill';
    }
  }
  function pcb(path, ast, records, primitives, warn) {
    const nets=new Map(), names=new Map();
    const modernNamedNets=Number(field(ast,'version'))>=20260206;
    const codeOf=(form)=> {
      const raw=value(form?.[1]);
      if(modernNamedNets&&typeof raw==='string'&&raw&&form.length===2)return `name:${raw}`;
      return typeof raw === "number" && Number.isSafeInteger(raw) && raw >= 0 ? String(raw) : null;
    };
    const declare=(form)=> {
      const code=codeOf(form), name=code?.startsWith('name:')?value(form?.[1]):value(form?.[2]);
      if (!code || code === "0" || typeof name !== "string" || !name) return;
      if (names.has(code) && names.get(code) !== name) warn(`${path}: net code ${code} has conflicting saved names; using ${names.get(code)}.`);
      else names.set(code,name);
    };
    children(ast,"net").forEach(declare);
    for (const record of records) declare(child(record.form,"net"));
    const ensure=(code)=> {
      if (!nets.has(code)) nets.set(code,fresh(path,code,names.get(code) || `Net ${code} (name unavailable)`,"pcb"));
      return nets.get(code);
    };
    names.forEach((_,code)=>ensure(code));
    const byUuid=new Map(), padPrimitives=new Map(), footprints=new Map(records.filter((r)=>r.kind === "footprint").map((r)=>[r.key,r]));
    for (const p of primitives) if (p.uuid) {
      const existing = byUuid.get(p.uuid);
      if (!existing) byUuid.set(p.uuid, p);
      else if (Array.isArray(existing)) existing.push(p);
      else byUuid.set(p.uuid, [existing, p]);
      if (p.kind === "pad" && p.ownerUuid && p.name != null) {
        const key=JSON.stringify([p.ownerUuid,String(p.name)]);
        if (!padPrimitives.has(key)) padPrimitives.set(key,[]);
        padPrimitives.get(key).push(p);
      }
    }
    for (const record of records) {
      if (!["pad","segment","arc","via","zone"].includes(record.kind)) continue;
      const declaration=child(record.form,"net");
      if (!declaration) continue;
      const code=codeOf(declaration);
      if (code === "0") continue;
      if (code === null) { warn(`${path}: ${record.label} has an unsupported net code and was excluded.`); continue; }
      if (!names.has(code)) warn(`${path}: net code ${code} has no saved name declaration.`);
      const net=ensure(code), uuid=record.metadata.uuid;
      net.objectIds.push(record.id || record.key);
      if (uuid) net.uuids.push(uuid);
      // Pad primitives may have the footprint UUID only in older files. Never
      // highlight the entire footprint or a different pad sharing that owner.
      const parent=record.kind === "pad" ? footprints.get(record.key.slice(0,record.key.lastIndexOf("/pad:"))) : null;
      const candidates = uuid ? byUuid.get(uuid) : parent ? padPrimitives.get(JSON.stringify([
        parent.metadata.uuid, String(value(record.form[1]))])) : undefined;
      if (Array.isArray(candidates)) {
        for (const p of candidates) if (pcbPrimitiveMatches(record.kind, p.kind)) net.primitives.push(p);
      } else if (candidates && pcbPrimitiveMatches(record.kind, candidates.kind)) net.primitives.push(candidates);
      net.members.push({uuid, reference:parent?.metadata.properties.Reference || "", pad:record.kind === "pad" ? String(value(record.form[1])) : "",
        kind:record.kind, position:record.metadata.position});
      const stat=({pad:"pads",segment:"tracks",arc:"tracks",via:"vias",zone:"zones"})[record.kind];
      net.stats[stat]++;
      if(stat==='tracks'){
        const width=field(record.form,'width'),layer=field(record.form,'layer');
        const isArc=record.kind==='arc';
        const a=point(record.form,'start'),b=point(record.form,'end');
        const length=isArc?arcLength(record.form):a&&b?distance(a,b):null;
        const validWidth=Number.isFinite(width)&&width>0,validLength=Number.isFinite(length);
        if(validLength)net.stats.lengthMm+=length;
        else if(isArc)warn(`${path}: arc ${uuid || record.label} has unsupported or degenerate geometry; length omitted.`);
        else warn(`${path}: track ${uuid || record.label} has incomplete geometry; length omitted.`);
        const update=stats=>{
          if(validWidth)stats.minTrackWidthMm=Math.min(stats.minTrackWidthMm??Infinity,width);
          if(validLength)stats.maxTrackLengthMm=Math.max(stats.maxTrackLengthMm??0,length);
        };
        update(net.stats);
        if(typeof layer==='string'&&layer.endsWith('.Cu')){
          net.stats.traceByLayer??={};
          update(net.stats.traceByLayer[layer]??={});
        }
      }
    }
    return [...nets.values()];
  }
  function onSegment(p, edge, tolerance = EPS) {
    const {a,b}=edge, dx=b.x-a.x, dy=b.y-a.y, length=Math.hypot(dx,dy);
    if (!length) return distance(a,p)<=tolerance;
    return Math.abs((p.x-a.x)*dy-(p.y-a.y)*dx)<=tolerance*length &&
      p.x>=Math.min(a.x,b.x)-tolerance && p.x<=Math.max(a.x,b.x)+tolerance &&
      p.y>=Math.min(a.y,b.y)-tolerance && p.y<=Math.max(a.y,b.y)+tolerance;
  }
  // Balanced bounding-box index: attachment queries avoid scanning every wire.
  function spatialIndex(edges, depth=0) {
    if (!edges.length) return null;
    const minX=Math.min(...edges.map((e)=>Math.min(e.a.x,e.b.x))), maxX=Math.max(...edges.map((e)=>Math.max(e.a.x,e.b.x)));
    const minY=Math.min(...edges.map((e)=>Math.min(e.a.y,e.b.y))), maxY=Math.max(...edges.map((e)=>Math.max(e.a.y,e.b.y)));
    if (edges.length<=16) return {minX,maxX,minY,maxY,edges};
    const axis=depth%2 ? "y" : "x";
    edges.sort((a,b)=>(a.a[axis]+a.b[axis])-(b.a[axis]+b.b[axis]));
    const middle=Math.floor(edges.length/2);
    return {minX,maxX,minY,maxY,left:spatialIndex(edges.slice(0,middle),depth+1),right:spatialIndex(edges.slice(middle),depth+1)};
  }
  function pointInArea(p, edges) {
    let inside = false;
    for (const edge of edges) {
      const {a,b} = edge;
      if (onSegment(p, edge)) return true;
      if ((a.y > p.y) !== (b.y > p.y) && p.x < a.x + (b.x - a.x) * (p.y - a.y) / (b.y - a.y)) inside = !inside;
    }
    return inside;
  }
  const sideOf = (p, a, b) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  function segmentsIntersect(first, second) {
    const oppositeSides = (line, {a,b}) => {
      const sideA = sideOf(a, line.a, line.b), sideB = sideOf(b, line.a, line.b);
      return (sideA < 0 && sideB > 0) || (sideA > 0 && sideB < 0);
    };
    return oppositeSides(first, second) && oppositeSides(second, first) ||
      onSegment(first.a, second) || onSegment(first.b, second) ||
      onSegment(second.a, first) || onSegment(second.b, first);
  }
  function ruleClassEvidence(path, areas, directives, entries, edges, symbols, find, exact, coordinate, queryWires, warn) {
    const netClasses = new Map(), objectClasses = new Map();
    if (!directives.length) return {netClasses, objectClasses};
    if (directives.length > 10000 || areas.length > 10000) {
      warn(`${path}: schematic class assignments exceeded the rule area or directive limit and were omitted.`);
      return {netClasses, objectClasses};
    }
    let work = 0, links = 0;
    const check = (cost = 1) => {
      if ((work += cost) > 2000000) throw new Error("Rule geometry limit");
    };
    const add = (map, id, assignment) => {
      let row = map.get(id);
      if (!row) map.set(id, row = new Set());
      if (row.has(assignment)) return;
      if (++links > 100000) throw new Error("Class assignment link limit");
      row.add(assignment);
    };
    const areaItems = [];
    let vertices = 0;
    for (const record of areas) {
      const points = diff.ruleAreaPoints(record.form);
      if (!points) { warn(`${path}: a schematic rule area has invalid or oversized geometry.`); continue; }
      if ((vertices += points.length) > 50000) {
        warn(`${path}: schematic class assignments exceeded the rule area vertex limit and were omitted.`);
        return {netClasses, objectClasses};
      }
      const border = points.map((a,i) => ({a,b:points[(i + 1) % points.length]}));
      const a = {x:Math.min(...points.map(p => p.x)),y:Math.min(...points.map(p => p.y))};
      const b = {x:Math.max(...points.map(p => p.x)),y:Math.max(...points.map(p => p.y))};
      areaItems.push({a,b,border,record,net:[],component:[]});
    }
    const areaIndex = spatialIndex(areaItems);
    const forAreas = (edge, visit) => {
      const minX = Math.min(edge.a.x, edge.b.x), maxX = Math.max(edge.a.x, edge.b.x);
      const minY = Math.min(edge.a.y, edge.b.y), maxY = Math.max(edge.a.y, edge.b.y);
      function lookup(node) {
        if (!node || minX > node.maxX + RULE_AREA_BORDER_MM || maxX < node.minX - RULE_AREA_BORDER_MM ||
            minY > node.maxY + RULE_AREA_BORDER_MM || maxY < node.minY - RULE_AREA_BORDER_MM) return;
        if (!node.edges) { lookup(node.left); lookup(node.right); return; }
        for (const area of node.edges) {
          check();
          if (minX > area.b.x + RULE_AREA_BORDER_MM || maxX < area.a.x - RULE_AREA_BORDER_MM ||
              minY > area.b.y + RULE_AREA_BORDER_MM || maxY < area.a.y - RULE_AREA_BORDER_MM) continue;
          visit(area);
        }
      }
      lookup(areaIndex);
    };
    const assignmentsFor = (record) => {
      const seen = new Set(), assignments = [];
      for (const property of children(record.form, "property")) {
        const fieldName = value(property[1]), name = value(property[2]);
        const type = fieldName === "Component Class" ? "component" :
          ["Netclass", "Net Class"].includes(fieldName) ? "net" : null;
        if (!type || typeof name !== "string" || !name || name.length > 4096) continue;
        if (name.includes("${")) {
          warn(`${path}: schematic class fields with text variables require KiCad instance resolution.`);
          continue;
        }
        const key = JSON.stringify([type,name]);
        if (seen.has(key)) continue;
        if (assignments.length >= 512) throw new Error("Directive class field limit");
        seen.add(key);
        assignments.push(Object.freeze({name,type,directiveId:record.id,directiveUuid:record.metadata.uuid}));
      }
      return assignments;
    };
    try {
      for (const record of directives) {
        const p = point(record.form,"at");
        if (!p) continue;
        const assignments = assignmentsFor(record);
        if (!assignments.length) continue;
        forAreas({a:p,b:p}, (area) => {
          check(area.border.length);
          if (!area.border.some(edge => onSegment(p,edge,RULE_AREA_BORDER_MM))) return;
          for (const assignment of assignments) {
            const member = Object.freeze({...assignment,ruleAreaId:area.record.id,ruleAreaUuid:area.record.metadata.uuid});
            add(objectClasses,area.record.id,member);
            area[assignment.type].push(member);
          }
        });
        if (!assignments.some(assignment => assignment.type === "net")) continue;
        const hits = new Set();
        queryWires(p,hits);
        if (exact.has(coordinate(p))) hits.add(exact.get(coordinate(p)));
        const groups = new Set();
        for (const hit of hits) groups.add(find(hit));
        if (groups.size === 1) {
          for (const assignment of assignments) {
            if (assignment.type === "net") add(netClasses,groups.values().next().value,assignment);
          }
        } else if (groups.size > 1) warn(`${path}: a directive at an ambiguous electrical crossing has no direct net assignment.`);
      }
      // Account for repeat visits to existing assignments, not just entries retained.
      const apply = (map, id, assignments) => {
        check(assignments.length);
        for (const assignment of assignments) add(map,id,assignment);
      };
      const attach = (p, visit) => forAreas({a:p,b:p}, (area) => {
        if (!area.net.length && !area.component.length) return;
        check(area.border.length);
        if (pointInArea(p,area.border)) visit(area);
      });
      for (const entry of entries) {
        if (!LABELS.has(entry.kind) && entry.kind !== "pin") continue;
        attach(entry.position, (area) => {
          apply(netClasses,find(entry.index),area.net);
          if (entry.kind === "pin") apply(objectClasses,entry.record.id,area.component);
        });
      }
      for (const edge of edges) forAreas(edge, (area) => {
        if (!area.net.length) return;
        check(2 * area.border.length);
        if (pointInArea(edge.a,area.border) || area.border.some(border => segmentsIntersect(edge,border))) {
          apply(netClasses,find(edge.index),area.net);
        }
      });
      for (const record of symbols.values()) {
        if (!validPoint(record.metadata.position)) continue;
        attach(record.metadata.position, (area) => apply(objectClasses,record.id,area.component));
      }
    } catch {
      warn(`${path}: schematic class assignments exceeded the geometry or assignment limit and were omitted.`);
      netClasses.clear();
      objectClasses.clear();
    }
    return {netClasses,objectClasses};
  }
  function savedBusAliases(ast) {
    return children(ast,"bus_alias").map(node=>[value(node[1]),child(node,"members")?.slice(1).map(value)||[]])
      .filter(([name,members])=>typeof name==="string"&&members.every(member=>typeof member==="string"));
  }
  function projectBusAliases(sources) {
    const aliases=new Map();
    for (const source of sources) for (const [name,members] of source) {
      const ordered=[...new Set(members)].sort();
      if (!aliases.has(name)) aliases.set(name,ordered);
      else if (JSON.stringify(aliases.get(name))!==JSON.stringify(ordered)) aliases.set(name,[]);
    }
    return aliases;
  }
  // Bus lanes are graph nodes, separate from the scalar nets offered in the
  // picker. Every lane shares the trunk geometry but has its own port identity.
  function schematicBusLanes(path, records, primitivesByUuid, scalarAt, scalarByName, aliases, warn) {
    const buses=records.filter(record=>record.kind==="bus");
    if (!buses.length) return [];
    const entries=records.filter(record=>record.kind==="bus_entry");
    const edges=[], points=buses.map((record,index)=>{
      const vertices=children(child(record.form,"pts"),"xy").map(xy=>({x:value(xy[1]),y:value(xy[2])}));
      if (vertices.length<2 || !vertices.every(validPoint)) return [];
      for (let i=1;i<vertices.length;i++) edges.push({a:vertices[i-1],b:vertices[i],index});
      return vertices;
    });
    if (edges.length>30000) {warn(path+": bus geometry exceeds the connectivity limit."); return [];}
    const tree=spatialIndex(edges), parents=buses.map((_,index)=>index);
    function find(index) {
      while (parents[index]!==index) {parents[index]=parents[parents[index]];index=parents[index];}
      return index;
    }
    let checks=0, memberships=0;
    function busAt(position) {
      const hits=new Set();
      function visit(node) {
        if (!node || position.x<node.minX-EPS || position.x>node.maxX+EPS ||
          position.y<node.minY-EPS || position.y>node.maxY+EPS) return;
        if (!node.edges) {visit(node.left);visit(node.right);return;}
        for (const edge of node.edges) {
          if (++checks>2000000) throw new Error("bus attachment limit");
          if (onSegment(position,edge)) hits.add(find(edge.index));
        }
      }
      visit(tree);
      return hits;
    }
    function members(name) {
      if (/[$~^_]\{/.test(name)) return [];
      const vector=/^([^[\]{}]+)\[(\d+)\.\.(\d+)\]$/.exec(name);
      if (vector) {
        const first=Number(vector[2]), last=Number(vector[3]), count=Math.abs(last-first)+1;
        if (!Number.isSafeInteger(first)||!Number.isSafeInteger(last)||count>1024) return [];
        return Array.from({length:count},(_,i)=>vector[1]+(Math.min(first,last)+i));
      }
      const group=/^([^{}]*)\{([^{}]+)\}$/.exec(name);
      if (!group) return [];
      const result=new Set();
      for (const token of group[2].trim().split(/\s+/).flatMap(token=>aliases.get(token)||[token])) {
        const signals=token.includes("[") ? members(token) : [token];
        for (const signal of signals) {
          if (signal) result.add(group[1]?group[1]+"."+signal:signal);
          if (result.size>1024) return [];
        }
      }
      return [...result];
    }
    const shapes=(uuid,k)=> (primitivesByUuid.get(uuid)||[]).filter(p=>p.kind===k||p.electricalKind===k);
    try {
      points.forEach((vertices,index)=>{
        for (const position of vertices) for (const hit of busAt(position)) parents[find(hit)]=find(index);
      });
      const islands=new Map();
      function islandAt(position) {
        if (!position) return null;
        const hits=busAt(position);
        return hits.size===1?islands.get(hits.values().next().value):null;
      }
      buses.forEach((record,index)=>{
        if (!points[index].length) return;
        const id=find(index);
        if (!islands.has(id)) islands.set(id,{id,primitives:[],ports:[],taps:[]});
        islands.get(id).primitives.push(...shapes(record.metadata.uuid,"bus"));
      });
      function port(name,position,kind,uuid,sheetId,direction) {
        if (typeof name!=="string"||!name) return;
        const island=islandAt(position);
        if (!island) return;
        const signals=members(name);
        if (!signals.length) return;
        memberships+=signals.length;
        if (memberships>32768) throw new Error("bus membership limit");
        island.ports.push({name,position,kind,sheetId,direction,signals});
        island.primitives.push(...shapes(uuid,kind==="sheet_pin"?"sheet-pin":kind));
      }
      for (const record of records) {
        if (LABELS.has(record.kind)) port(value(record.form[1]),point(record.form,"at"),record.kind,record.metadata.uuid,null,field(record.form,"shape"));
        if (record.kind==="sheet") {
          const sheetId=record.metadata.uuid||record.id||record.key;
          for (const pin of children(record.form,"pin")) port(value(pin[1]),point(pin,"at"),"sheet_pin",field(pin,"uuid"),sheetId,value(pin[2]));
        }
      }
      for (const record of entries) {
        const start=point(record.form,"at"), size=point(record.form,"size");
        if (!start||!size) continue;
        const end={x:start.x+size.x,y:start.y+size.y}, left=islandAt(start), right=islandAt(end);
        if (Boolean(left)===Boolean(right)) continue;
        const net=scalarAt(left?end:start);
        if (net) (left||right).taps.push({net,primitives:shapes(record.metadata.uuid,"bus_entry")});
      }
      const lanes=[];
      for (const island of islands.values()) {
        const byName=new Map();
        for (const port of island.ports) for (const name of port.signals) {
          if (!byName.has(name)) byName.set(name,[]);
          byName.get(name).push(port);
        }
        const tapsByName=new Map(), localTaps=new Map();
        for (const tap of island.taps) {
          const matching=(tap.net.names||[]).filter(name=>byName.has(name));
          const name=matching.length===1?matching[0]:tap.net.id;
          const target=matching.length===1?tapsByName:localTaps;
          if (!target.has(name)) target.set(name,[]);
          target.get(name).push(tap);
        }
        const trunk=[...new Set(island.primitives)];
        function addLane(name,ports,taps,scalar) {
          if (lanes.length>=8192) throw new Error("bus lane limit");
          const lane=fresh(path,"bus-lane:"+JSON.stringify([island.id,name]),name,"schematic");
          lane.busLane=true;
          lane.localBusNames=[];
          lane.localNetIds=scalar?[scalar.id]:[...new Set(taps.map(tap=>tap.net.id))];
          lane.primitives=taps.length?[...trunk,...taps.flatMap(tap=>tap.primitives)]:trunk;
          lane.globalNames=[];lane.hierarchicalNames=[];lane.sheetPins=[];
          for (const {name:bus,kind,sheetId,position,direction} of ports) {
            const portName="\0bus:"+JSON.stringify([bus,name]);
            if (kind!=="sheet_pin") lane.localBusNames.push(portName);
            if (kind==="global_label") lane.globalNames.push(portName);
            if (kind==="hierarchical_label") lane.hierarchicalNames.push(portName);
            if (kind==="sheet_pin") lane.sheetPins.push({sheetId,name:portName});
            lane.members.push({name:portName,kind,sheetId,position,direction});
          }
          lanes.push(lane);
        }
        // KiCad connects members by label. A diagonal entry is optional
        // and only contributes the drawing geometry of the selected branch.
        for (const [name,ports] of byName) addLane(name,ports,tapsByName.get(name)||[],scalarByName.get(name));
        // An unmatched physical entry highlights its trunk locally.
        for (const [id,taps] of localTaps) addLane(id,[],taps);
      }
      return lanes;
    } catch {
      warn(path+": bus highlighting exceeded its connectivity limit and was omitted.");
      return [];
    }
  }
  function schematic(path, ast, records, primitives, warn, objectClasses, busNets, aliases) {
    warn(`${path}: schematic nets show per-file source connectivity only; hierarchy is resolved separately for highlighting; implicit hidden power pins are omitted. This is not a KiCad netlist.`);
    const entries=[], edges=[], anchors=[], areas=[], directives=[];
    const add=(entry)=> {entry.index=entries.length; entries.push(entry); return entry;};
    for (const record of records) {
      if (record.kind === "rule_area") areas.push(record);
      else if (DIRECTIVES.has(record.kind)) directives.push(record);
      else if (record.kind === "wire") {
        const pts=children(child(record.form,"pts"),"xy").map((xy)=>({x:value(xy[1]),y:value(xy[2])}));
        if (pts.length<2 || !pts.every(validPoint)) {warn(`${path}: wire with invalid geometry was excluded.`); continue;}
        const entry=add({record,kind:"wire",position:pts[0],length:0});
        for (let i=1;i<pts.length;i++) {edges.push({a:pts[i-1],b:pts[i],index:entry.index}); entry.length+=distance(pts[i-1],pts[i]);}
        for (const p of pts) anchors.push({p,index:entry.index,endpoint:true});
      } else if (record.kind === "sheet") {
        for (const pin of children(record.form,"pin")) {
          const p=point(pin,"at"), name=value(pin[1]);
          if (!p || typeof name!=="string" || !name) continue;
          const pinUuid=field(pin,"uuid"), sheetId=record.metadata.uuid || record.id || record.key;
          const pinRecord={...record,id:`${record.id || record.key}/pin:${pinUuid || name}`,metadata:{...record.metadata,uuid:pinUuid}};
          const entry=add({record:pinRecord,kind:"sheet_pin",position:p,sheetPin:{sheetId,name},direction:value(pin[2])});
          anchors.push({p,index:entry.index});
        }
      } else if (LABELS.has(record.kind) || record.kind === "junction") {
        const p=point(record.form,"at");
        if (!p) continue;
        const entry=add({record,kind:record.kind,position:p,name:LABELS.has(record.kind) ? String(value(record.form[1])) : null,
          direction:field(record.form,"shape"),namePriority:({global_label:0,label:2,hierarchical_label:3})[record.kind]});
        anchors.push({p,index:entry.index,junction:record.kind === "junction"});
      }
    }
    const symbols=new Map(records.filter((r)=>r.kind === "symbol" && r.metadata.uuid).map((r)=>[r.metadata.uuid,r]));
    const definitions=new Map(children(child(ast,"lib_symbols"),"symbol").map((s)=>[String(value(s[1])),s]));
    const powerSymbols=new Map(), powerFlags=new Set(), version=Number(field(ast,"version"));
    for (const [uuid, record] of symbols) {
      const definition=definitions.get(String(field(record.form,"lib_name") ?? field(record.form,"lib_id"))), power=child(definition,"power");
      if (!power) continue; // Names and #PWR reference conventions are not electrical evidence.
      const scope=value(power[1]);
      if (scope !== undefined && !["global","local"].includes(scope)) {
        warn(`${path}: unsupported explicit power-symbol scope ${scope}; naming omitted.`); continue;
      }
      const libraryPins=children(definition,"symbol").flatMap((body)=>children(body,"pin"));
      if (libraryPins.length===1 && value(libraryPins[0][1])==="power_out") {powerFlags.add(uuid);continue;} // ERC power flag, not a net-name source.
      if (libraryPins.length!==1 || value(libraryPins[0][1])!=="power_in") {
        warn(`${path}: explicit power symbol ${record.label} is not a supported single power-input pin; naming omitted.`);continue;
      }
      const pin=libraryPins[0], pinNumber=String(field(pin,"number") ?? "");
      let name;
      // KiCad 8 (20231120 schematic schema) changed explicit power-symbol net
      // naming to the placed Value. KiCad 7 and earlier used the hidden pin name.
      // https://docs.kicad.org/9.0/en/eeschema/eeschema.html#power-symbols
      if (Number.isSafeInteger(version) && version>=20231120) name=record.metadata.properties.Value;
      else if (Number.isSafeInteger(version) && version>0 && version<=20230121 &&
        (child(pin,"hide") || pin.some((part)=>value(part)==="hide"))) name=field(pin,"name");
      else {warn(`${path}: power symbol ${record.label} has an unproven schematic version; naming omitted.`);continue;}
      if (typeof name!=="string" || !name || name==="~") {
        warn(`${path}: power symbol ${record.label} has no usable saved net name; naming omitted.`);continue;
      }
      powerSymbols.set(uuid,{name,pinNumber,global:scope !== "local"});
    }
    const pins=new Map();
    for (const p of primitives) if (p.kind === "pin" && validPoint(p.connectPoint) && p.pinNumber != null) {
      const owner=p.ownerUuid || p.uuid, record=symbols.get(owner);
      if (!record) continue;
      const key=JSON.stringify([owner,String(p.pinNumber),p.connectPoint.x,p.connectPoint.y]);
      if (pins.has(key)) {pins.get(key).primitives.push(p); continue;}
      const power=powerSymbols.get(owner), isPower=power && power.pinNumber===String(p.pinNumber);
      const entry=add({record,kind:"pin",position:p.connectPoint,pin:String(p.pinNumber),pinName:typeof p.pinName==='string'?p.pinName.trim():'',primitives:[p],direction:p.pinType,
        name:isPower ? power.name : null,namePriority:isPower ? 1 : undefined,power:!!isPower,flag:powerFlags.has(owner),global:!!(isPower && power.global)});
      pins.set(key,entry); anchors.push({p:p.connectPoint,index:entry.index});
    }
    if (symbols.size && !pins.size) warn(`${path}: no conductive pin metadata is available; symbol pin membership was omitted.`);
    if (entries.length>30000 || edges.length>30000) {warn(`${path}: schematic connectivity exceeds the 30000-object limit and was omitted.`); return [];}
    const parent=entries.map((_,i)=>i), rank=entries.map(()=>0);
    const find=(i)=> {let n=i; while(parent[n]!==n) n=parent[n]; while(parent[i]!==i) {const next=parent[i];parent[i]=n;i=next;} return n;};
    const join=(a,b)=> {a=find(a);b=find(b);if(a===b)return;if(rank[a]<rank[b])[a,b]=[b,a];parent[b]=a;if(rank[a]===rank[b])rank[a]++;};
    const index=spatialIndex(edges.slice()), exact=new Map();
    const coordinate=(p)=>JSON.stringify([p.x,p.y]);
    // Exact common points join pins, labels, junctions and wire endpoints.
    for (const anchor of anchors) {
      const key=coordinate(anchor.p);
      if (exact.has(key)) join(anchor.index,exact.get(key)); else exact.set(key,anchor.index);
    }
    let checks=0;
    const query=(tree,p,hits)=> {
      if (!tree || p.x<tree.minX-EPS || p.x>tree.maxX+EPS || p.y<tree.minY-EPS || p.y>tree.maxY+EPS) return;
      if (tree.edges) for (const edge of tree.edges) {
        if (++checks>2000000) throw new Error("attachment limit");
        if (onSegment(p,edge)) hits.add(edge.index);
      } else {query(tree.left,p,hits);query(tree.right,p,hits);}
    };
    try {
      // Endpoints and explicit junctions make T connections and real crossings.
      for (const anchor of anchors.filter((a)=>a.endpoint || a.junction)) {
        const hits=new Set();query(index,anchor.p,hits);for(const hit of hits)join(anchor.index,hit);
      }
      for (const anchor of anchors.filter((a)=>!a.endpoint && !a.junction)) {
        const hits=new Set();query(index,anchor.p,hits);
        if (new Set([...hits].map(find)).size>1) {warn(`${path}: ambiguous label/pin at a wire crossing without a junction was not attached.`);continue;}
        for(const hit of hits)join(anchor.index,hit);
      }
    } catch {warn(`${path}: schematic connectivity exceeds the attachment-work limit and was omitted.`);return [];}
    const labels=new Map();
    for (const entry of entries) if (entry.name) {
      if (labels.has(entry.name)) join(entry.index,labels.get(entry.name));else labels.set(entry.name,entry.index);
    }
    const rules = ruleClassEvidence(path, areas, directives, entries, edges, symbols, find, exact, coordinate,
      (p,hits) => query(index,p,hits), warn);
    for (const [id, assignments] of rules.objectClasses) objectClasses.set(id, Object.freeze([...assignments]));
    const groups=new Map();
    for (const entry of entries) {const key=find(entry.index);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(entry);}
    const byUuid=new Map();
    for (const p of primitives) for(const id of new Set([p.uuid,p.pinUuid].filter(Boolean))) {if(!byUuid.has(id))byUuid.set(id,[]);byUuid.get(id).push(p);}
    const nets=[], netsByGroup=new Map(), scalarByName=new Map();
    for (const [groupId, group] of groups) {
      if (!group.some((e)=>e.kind === "wire" || e.name || e.sheetPin)) continue; // Isolated pins/junctions are not inferred nets.
      const names=[...new Set(group.map((e)=>e.name).filter(Boolean))].sort();
      const preferred=group.filter((e)=>e.name).sort((a,b)=>(a.namePriority ?? 4)-(b.namePriority ?? 4)||a.name.localeCompare(b.name))[0]?.name;
      const first=group.filter((e)=>e.kind === "wire" || e.sheetPin).map((e)=>e.record.id || e.record.key).sort()[0], code=names.length ? `label:${names[0]}` : `source:${first}`;
      const net=fresh(path,code,preferred || `Unnamed network (${group.find((e)=>e.kind === "wire")?.record.metadata.uuid || "wire"})`,"schematic");
      if (rules.netClasses.has(groupId)) net.classAssignments = Object.freeze([...rules.netClasses.get(groupId)]);
      // Endpoint names describe this network in the UI without affecting connectivity.
      const endpointNames=[...new Set(group.flatMap(e=>[e.sheetPin?.name,e.pinName]).filter(name=>name&&name!=='~'))].sort();
      const connections=[...new Set(group.filter(e=>e.kind==='pin' && e.record.metadata.properties.Reference)
        .map(e=>`${e.record.metadata.properties.Reference} pin ${e.pin}`))].sort();
      if(!preferred&&endpointNames.length)net.endpointNames=Object.freeze(endpointNames);
      net.displayName=preferred || (endpointNames.length?
        endpointNames.slice(0,3).join(' / ')+(endpointNames.length>3?' …':''):
        'Unnamed network'+(connections.length?' · '+connections.slice(0,2).join(', ')+(connections.length>2?' …':''):''));
      net.scope="file";net.names=names;
      net.globalNames=[...new Set(group.filter((e)=>e.kind === "global_label" || e.global).map((e)=>e.name).filter(Boolean))].sort();
      net.hierarchicalNames=[...new Set(group.filter((e)=>e.kind === "hierarchical_label").map((e)=>e.name))].sort();
      net.sheetPins=group.filter((e)=>e.sheetPin).map((e)=>({...e.sheetPin}));
      if (names.length>1) warn(`${path}: connected schematic source network has multiple labels: ${names.join(", ")}.`);
      for (const entry of group) {
        const r=entry.record, uuid=r.metadata.uuid;
        net.objectIds.push(r.id || r.key);if(uuid)net.uuids.push(uuid);
        net.primitives.push(...((entry.power||entry.flag) ? (byUuid.get(uuid) || []).filter((p)=>!p.frame) : entry.kind === "pin" ? entry.primitives :
          (byUuid.get(uuid) || []).filter((p)=>p.kind === entry.kind || entry.kind==="sheet_pin"&&p.kind==="sheet-pin" || p.kind==="text-overbar"&&(p.electricalKind===entry.kind||entry.kind==="sheet_pin"&&p.electricalKind==="sheet-pin"))));
        net.members.push({uuid,reference:entry.kind === "pin" ? r.metadata.properties.Reference || "" : "",
          pad:"",pin:entry.pin || "",kind:entry.kind,position:entry.position,...(entry.direction&&!entry.flag?{direction:entry.direction}:{}),...((entry.name||entry.sheetPin?.name)?{name:entry.name||entry.sheetPin.name}:{}),...(entry.sheetPin?{sheetId:entry.sheetPin.sheetId}:{})});
        net.stats.lengthMm+=entry.length || 0;
      }
      nets.push(net);
      netsByGroup.set(groupId,net);
      for (const entry of group) if (LABELS.has(entry.kind)&&entry.name) scalarByName.set(entry.name,net);
    }
    const scalarAt=position=>{
      const hits=new Set();
      query(index,position,hits);
      const anchor=exact.get(coordinate(position));
      if (anchor!==undefined) hits.add(anchor);
      const matches=new Set([...hits].map(index=>netsByGroup.get(find(index))).filter(Boolean));
      return matches.size===1?matches.values().next().value:null;
    };
    for (const lane of schematicBusLanes(path,records,byUuid,scalarAt,scalarByName,aliases,warn)) busNets.push(lane);
    return nets;
  }
  function build(files, designs=new Map(), snapshot=null, projectAliases=null) {
    if (!diff?.projectObjects || !diff?.parse) throw new Error("KiCadDesignDiff is required for net extraction.");
    const parsedFiles=new Map(),rawRecords=diff.projectObjects(files,(file,ast)=>parsedFiles.set(file.path,ast),snapshot,{forConnectivity:true}), counts=new Map(), recordsByPath=new Map();
    // Keep duplicate saved object IDs aligned with the design-model convention.
    for (const record of rawRecords) {
      if(!recordsByPath.has(record.path))recordsByPath.set(record.path,[]);
      recordsByPath.get(record.path).push(record);
      const count=(counts.get(record.key)||0)+1;counts.set(record.key,count);record.id=count===1 ? record.key : `${record.key}#${count}`;}
    counts.clear();
    const aliases=projectAliases||projectBusAliases([...parsedFiles.values()].map(savedBusAliases));
    const nets=[], busNets=[], warnings=[], seenWarnings=new Set(), objectClasses=new Map();
    const warn=(message)=> {if(warnings.length<1000 && !seenWarnings.has(message)){seenWarnings.add(message);warnings.push(message);}};
    for (const file of files) {
      const ast=parsedFiles.get(file.path), records=recordsByPath.get(file.path) || [];
      const design=designs instanceof Map ? designs.get(file.path) : designs?.[file.path];
      const primitives=Array.isArray(design?.primitives) ? design.primitives : [];
      if (primitives.length>diff.MAX_RENDER_PRIMITIVES) throw new Error("Too many render primitives for net selection.");
      nets.push(...(kind(ast)==="kicad_pcb" ? pcb(file.path,ast,records,primitives,warn) : schematic(file.path,ast,records,primitives,warn,objectClasses,busNets,aliases)));
    }
    for (const net of nets) {net.objectIds=[...new Set(net.objectIds)];net.uuids=[...new Set(net.uuids)];net.primitives=[...new Set(net.primitives)];}
    nets.sort((a,b)=>a.path.localeCompare(b.path)||a.name.localeCompare(b.name)||a.code.localeCompare(b.code));
    return {nets,warnings,...(busNets.length ? {busNets} : {}),...(aliases.size ? {busAliases:Object.fromEntries(aliases)} : {}),...(objectClasses.size ? {objectClasses} : {})};
  }
  // Only loaded files from one schematic project should be supplied. Local
  // names are never cross-sheet evidence, even when a global name matches them.
  function relatedSchematicNets(nets, selectedId, hierarchy=[]) {
    const limits=["Only loaded schematic files are searched.",
      "Only unambiguous resolved sheet links are searched; cyclic hierarchy, repeated sheet instances, implicit hidden power pins and buses are not resolved; this is not a KiCad netlist."];
    const selected=nets.find((net)=>net.id===selectedId && net.kind==="schematic");
    if (!selected) return {matches:[],paths:[],limits};
    const hasBusLanes=nets.some(net=>net.busLane);
    if(!hierarchy.length && !selected.globalNames?.length && !hasBusLanes)return {matches:[selected],paths:[selected.path],limits};
    const byName=new Map(), parentPins=new Map(), childNames=new Map(), byId=new Map(), localBus=new Map();
    const append=(map,key,item)=>{if(!map.has(key))map.set(key,[]);map.get(key).push(item);};
    const key=(...parts)=>JSON.stringify(parts);
    for (const net of nets) if(net.kind==="schematic") {
      byId.set(net.id,net);
      for(const name of net.globalNames || [])append(byName,name,net);
      for(const pin of hierarchy.length ? net.sheetPins || [] : [])append(parentPins,key(net.path,pin.sheetId),{net,name:pin.name});
      for(const name of hierarchy.length ? net.hierarchicalNames || [] : [])append(childNames,key(net.path,name),net);
      for(const name of net.localBusNames || [])append(localBus,key(net.path,name),net);
    }
    const links=[...new Map(hierarchy.map((link)=>[key(link.path,link.target,link.sheetId),link])).values()];
    const targetCounts=new Map(), outgoing=new Map();
    for(const link of links) {
      targetCounts.set(link.target,(targetCounts.get(link.target)||0)+1);
      append(outgoing,link.path,link.target);
    }
    const adjacent=new Map(),connect=(a,b)=> {
      append(adjacent,a.id,b);append(adjacent,b.id,a);
    };
    // Index edges once; memoize descendant queries instead of repeatedly
    // scanning every hierarchy link for every visited sheet.
    const descendants=new Map();
    const reachable=(start)=> {
      if(descendants.has(start))return descendants.get(start);
      const pending=[start],seen=new Set();
      for(let i=0;i<pending.length;i++) {
        const path=pending[i];if(seen.has(path))continue;seen.add(path);
        for(const target of outgoing.get(path)||[])pending.push(target);
      }
      descendants.set(start,seen);return seen;
    };
    const ambiguous=new Set();
    for(const [path,count] of targetCounts)if(count>1)
      for(const descendant of reachable(path))ambiguous.add(descendant);
    for(const link of links) if(targetCounts.get(link.target)===1 && !ambiguous.has(link.path) && !reachable(link.target).has(link.path)) {
      for(const parent of parentPins.get(key(link.path,link.sheetId)) || [])
        for(const childNet of childNames.get(key(link.target,parent.name)) || [])connect(parent.net,childNet);
    }
    for (const net of nets) if(net.kind==="schematic" && Array.isArray(net.localNetIds)) {
      for (const lid of net.localNetIds) { const target=byId.get(lid); if (target) connect(net,target); }
    }
    for (const group of localBus.values()) {
      for (let i=1;i<group.length;i++) connect(group[0],group[i]);
    }
    const found=new Map([[selected.id,selected]]),queue=[selected],expandedNames=new Set();
    for(let i=0;i<queue.length;i++) {
      const candidates=[...(adjacent.get(queue[i].id)||[])];
      for(const name of queue[i].globalNames || [])if(!expandedNames.has(name)) {
        expandedNames.add(name);candidates.push(...(byName.get(name)||[]));
      }
      for(const net of candidates)if(!found.has(net.id)){found.set(net.id,net);queue.push(net);}
    }
    const matches=[...found.values()].sort((a,b)=>a.path.localeCompare(b.path)||a.id.localeCompare(b.id));
    return {matches,paths:[...new Set(matches.map((net)=>net.path))],limits};
  }
  function createBuilder() {
    // Workspace-owned connectivity snapshots. No global AST retention: changing
    // one rendered sheet rebuilds that sheet rather than reparsing the project.
    const cache=new Map();
    let primitiveIds=new WeakMap(), nextPrimitiveId=0;
    const CACHE_LIMIT=96*1024*1024;
    function primitiveSignature(primitives) {
      if(primitives.length>diff.MAX_RENDER_PRIMITIVES)throw new Error("Too many render primitives for net selection.");
      const chunks=[];let chars=0;
      for(const p of primitives) {
        let entry;
        if(!p||typeof p!=="object")entry=[typeof p,String(p)];
        else {
        if(!primitiveIds.has(p))primitiveIds.set(p,++nextPrimitiveId);
          entry=[primitiveIds.get(p),p.kind,p.uuid,p.ownerUuid,p.name,p.pinNumber,p.pinName,p.connectPoint?.x,p.connectPoint?.y,Boolean(p.frame)];
        }
        const chunk=JSON.stringify(entry);chars+=chunk.length+1;
        if(chars>4*1024*1024)return null; // Large render metadata is processed without caching.
        chunks.push(chunk);
      }
      return '['+chunks.join(',')+']';
    }
    function cloneNet(net) {
      return {...net,objectIds:[...net.objectIds],uuids:[...net.uuids],primitives:[...net.primitives],stats:{...net.stats},
        members:net.members.map(member=>({...member,...(member.position?{position:{...member.position}}:{})})),...(net.names?{names:[...net.names]}:{}),...(net.globalNames?{globalNames:[...net.globalNames]}:{}),...(net.hierarchicalNames?{hierarchicalNames:[...net.hierarchicalNames]}:{}),...(net.sheetPins?{sheetPins:net.sheetPins.map(pin=>({...pin}))}:{})};
    }
    function cachedBuild(files,designs=new Map()) {
      // Use the source parser's current file-count contract without parsing its
      // sources just to validate the cache. Each changed file uses build below.
      if(!Array.isArray(files)||files.length>(diff.MAX_FILES||128))throw new Error("Too many KiCad files to compare.");
      const paths=new Set(), inputs=[];let sourceBytes=0;
      for(const file of files) {
        if(!file||typeof file.path!=="string"||typeof file.content!=="string"||!/(?:\.kicad_(?:sch|pcb)|\.(?:sch|brd|schdoc|pcbdoc|dsn|edf|alg|mcm))$/i.test(file.path)||paths.has(file.path))throw new Error("Invalid or duplicate KiCad file entry.");
        paths.add(file.path);
        const previous=cache.get(file.path),size=previous?.content===file.content?previous.sourceBytes:diff.sourceByteLength(file.content);
        sourceBytes+=size;
        if(size>diff.sourceByteLimit(file.path)||sourceBytes>diff.MAX_PROJECT)throw new Error("KiCad project exceeds browser comparison size limits.");
        const design=designs instanceof Map?designs.get(file.path):designs?.[file.path],primitives=Array.isArray(design?.primitives)?design.primitives:[];
        if(primitives.length>diff.MAX_RENDER_PRIMITIVES)throw new Error("Too many render primitives for net selection.");
        const aliasDefinitions=previous?.content===file.content?previous.aliasDefinitions:
          /\(\s*bus_alias(?=\s|\))/.test(file.content)?savedBusAliases(diff.parse(file.content,{libraries:file.legacyLibraries})):[];
        inputs.push({file,sourceBytes:size,primitives,design,aliasDefinitions});
      }
      for(const path of cache.keys())if(!paths.has(path))cache.delete(path);
      const aliases=projectBusAliases(inputs.map(input=>input.aliasDefinitions));
      const aliasSignature=JSON.stringify([...aliases]);
      const nets=[],busNets=[],warnings=[],seenWarnings=new Set(),objectClasses=new Map();let retainedBytes=0;
      for(const input of inputs) {
        const {file,primitives,design,aliasDefinitions}=input,signature=primitiveSignature(primitives),previous=cache.get(file.path);
        let snapshot;
        if(signature!==null&&previous?.content===file.content&&previous.signature===signature&&previous.aliasSignature===aliasSignature)snapshot=previous.snapshot;
        else snapshot=build([file],new Map([[file.path,design]]),null,aliases);
        const bytes=input.sourceBytes+(signature===null?Infinity:signature.length*2);
        if(retainedBytes+bytes<=CACHE_LIMIT) {
          cache.set(file.path,{content:file.content,sourceBytes:input.sourceBytes,signature,aliasSignature,aliasDefinitions,snapshot});retainedBytes+=bytes;
        }else cache.delete(file.path);
        nets.push(...snapshot.nets.map(cloneNet));
        for (const lane of snapshot.busNets||[]) busNets.push(lane);
        for (const [id, assignments] of snapshot.objectClasses || []) objectClasses.set(id, assignments);
        for(const warning of snapshot.warnings)if(warnings.length<1000&&!seenWarnings.has(warning)){seenWarnings.add(warning);warnings.push(warning);}
      }
      nets.sort((a,b)=>a.path.localeCompare(b.path)||a.name.localeCompare(b.name)||a.code.localeCompare(b.code));
      return {nets,warnings,...(busNets.length ? {busNets} : {}),...(aliases.size ? {busAliases:Object.fromEntries(aliases)} : {}),...(objectClasses.size ? {objectClasses} : {})};
    }
    function clear(){cache.clear();primitiveIds=new WeakMap();nextPrimitiveId=0;}
    return {build:cachedBuild,clear};
  }
  function selectedTrackLength(objects){
    const seen=new Set();let lengthMm=0,count=0,omitted=0;
    for(const object of objects||[]){if(!object||!['segment','arc'].includes(object.kind))continue;const key=JSON.stringify([object.path,object.uuid||object.id]);if(seen.has(key))continue;seen.add(key);
      const tree=object.saved?.tree;let length=null;
      if(object.kind==='arc')length=arcLength(tree);else{const a=point(tree,'start'),b=point(tree,'end');if(a&&b)length=distance(a,b);}
      if(Number.isFinite(length)&&length>=0){lengthMm+=length;count++;}else omitted++;
    }
    return {lengthMm,count,omitted};
  }
  root.KiCadNetModel={build,createBuilder,relatedSchematicNets,displayName,selectedTrackLength,trackPrimitiveLength};
  if(typeof module === "object" && module.exports)module.exports=root.KiCadNetModel;
})(typeof globalThis === "object" ? globalThis : this);

;
/* Bundled parser worker: no repository requests, credentials or dynamic code. */
'use strict';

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
