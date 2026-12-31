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
