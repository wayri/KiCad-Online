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
