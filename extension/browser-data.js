/* Browser-only project retrieval helpers. No renderer or server dependency. */
((root) => {
  "use strict";
  const repositoryPattern = /^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+$/;
  const filePattern = /(?:\.kicad_(?:sch|pcb)|\.(?:sch|brd|schdoc|pcbdoc|dsn|edf|alg|mcm))$/i;
  const PROJECT_MAX_BYTES = 512 * 1024 * 1024;
  const PROJECT_MAX_FILES = 128, PARENT_MAX_CANDIDATES = 128, READ_CONCURRENCY = 4;
  const PREVIEW_BYTE_LIMIT = 512 * 1024;
  const ANALYSIS_INVENTORY_LIMIT = 1000;
  const analysisName = /(?:^|[/_. -])(?:sim(?:ulation)?s?|spice|ngspice|ltspice|waveforms?|transient|spectr(?:um|al)|analysis|emerge|egres|results?)(?=$|[/_. -])/i;
  function analysisPathRank(path) {
    if (/\.(?:kicad_(?:sch|pcb|pro)|sch|brd|pro|schdoc|pcbdoc|prjpcb|dsn|edf|alg|mcm|opj)$/i.test(path)) return 0;
    if (/\.(?:wbk|raw|qraw|fft|prn|csd|dat|out|sim|prb|mod|sub|asc|qsch|cir|net|sp|spi|spice|ckt|scs|plt|egres|s[1-9][0-9]?p)$/i.test(path)) return 1;
    if (/\.(?:csv|tsv)$/i.test(path)) return 2;
    if (/\.(?:json|txt|html?)$/i.test(path) && analysisName.test(path)) return 2;
    return Infinity;
  }
  const analysisPath = path => typeof path === 'string' && analysisPathRank(path) !== Infinity;
  const analysisDirectory = path => analysisName.test(path);
  function sortAnalysisFiles(files, source) {
    const directory = path => path.slice(0, path.lastIndexOf('/') + 1);
    const sourceDirectory = directory(source || '');
    return files.sort((a, b) => Number(b.path === source) - Number(a.path === source) ||
      Number(directory(b.path) === sourceDirectory) - Number(directory(a.path) === sourceDirectory) ||
      analysisPathRank(a.path) - analysisPathRank(b.path) || a.path.localeCompare(b.path));
  }
  const fileByteLimit = (path) => /\.(wbk|raw|qraw|fft|prn|csd|dat|out|sim|prb|mod|sub|asc|qsch|cir|net|sp|spi|spice|ckt|scs|plt|csv|tsv|json|html?|txt|egres|s[1-9][0-9]?p)$/i.test(path) ? 64 * 1024 * 1024 : (/\.(?:kicad_(?:pcb|sch)|schdoc|pcbdoc|dsn|edf|alg|mcm|brd)$/i.test(path) ? 256 : 8) * 1024 * 1024;

  function validRepository(value, provider = "github") {
    return typeof value === 'string' && value.length <= 500 && repositoryPattern.test(value) &&
      (provider === 'gitlab' || provider === 'github' && value.split('/').length === 2) &&
      value.split('/').every((part) => part !== '.' && part !== '..');
  }
  function validRef(value) {
    return typeof value === 'string' && !!value && value.length <= 200 && !/[\x00-\x1f\x7f]/.test(value);
  }

  function safePath(path) {
    return typeof path === "string" && !path.startsWith("/") &&
      path.split("/").every((part) => part && part !== "." && part !== ".." && !/[\\\x00-\x1f\x7f]/.test(part));
  }

  const validPath = path => safePath(path) && filePattern.test(path);
  function matchingDrawingPath(paths, source) {
    const stem = path => path.replace(/\.(?:kicad_(?:sch|pcb|pro)|sch|brd|pro|schdoc|pcbdoc|prjpcb|dsn|edf|alg|mcm|opj)$/i, '');
    const target = stem(source);
    const matches = paths.filter(path => validPath(path) && stem(path).toLowerCase() === target.toLowerCase());
    const exact = matches.filter(path => stem(path) === target);
    return exact.length === 1 ? exact[0] : matches.length === 1 ? matches[0] : null;
  }

  const validKiCadProjectPath = path => safePath(path) && /\.kicad_pro$/i.test(path);
  const simulationBinaryPath = path => safePath(path) && /\.(?:raw|qraw|fft|qsch|asc)$/i.test(path);
  function savedAnalysisPayload(bytes){
    let binary='';
    for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
    return {encoding:'base64',base64:root.btoa(binary)};
  }
  function simulationProbeOptions(params){
    const options={};
    for(const name of ['probePlot','probeSweep']){
      const value=params.get(name);
      if(/^\d{1,4}$/.test(value||''))options[name]=value;
    }
    const x=params.get('probeX');
    if(x&&x.length<=32&&/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(x)&&Number.isFinite(Number(x)))options.probeX=x;
    return options;
  }
  const validSimulationProbePath = path => safePath(path) && /\.(?:csv|tsv|raw|qraw|fft|prn|csd|dat|out|txt|json)$/i.test(path);

  function simulationProbeRequest(message, workspaceRef) {
    if(!message||typeof message.path!=='string'||message.path.length>1024||!validSimulationProbePath(message.path))return null;
    const snapshot=message.snapshot||workspaceRef,commit=/^[a-f0-9]{40}$/i;
    if(!validRef(snapshot)||snapshot!==workspaceRef&&(commit.test(workspaceRef)||!commit.test(snapshot)))return null;
    const file=message.file;
    if(file!==null&&file!==undefined&&(!validPath(file)||file.length>1024||!/\.(?:kicad_sch|sch|schdoc|dsn|edf)$/i.test(file)))return null;
    const options=new URLSearchParams();
    for(const key of ['probePlot','probeSweep','probeX'])if(typeof message.probe?.[key]==='string')options.set(key,message.probe[key]);
    const focusNet=message.focusNet;
    if(focusNet!==null&&focusNet!==undefined&&(typeof focusNet!=='string'||!focusNet||focusNet.length>500||/[\x00-\x1f\x7f]/.test(focusNet)))return null;
    return {path:message.path,snapshot,file:file||null,probe:simulationProbeOptions(options),focusNet:focusNet||null};
  }

  const schematicPattern = /(?:\.kicad_sch|\.sch|\.schdoc|\.dsn|\.edf)$/i;
  function normalizeSheetRef(name) {
    if (typeof name !== "string" || !name || /[\x00-\x1f\x7f:]/.test(name)) return null;
    if (name.startsWith("/") || name.startsWith("\\")) return null;
    const normalized = name.replace(/\\/g, "/");
    return schematicPattern.test(normalized) ? normalized : null;
  }

  function childPath(parent, name) {
    const normalized = normalizeSheetRef(name);
    if (!normalized) return null;
    const parts = parent.split("/").slice(0, -1);
    for (const part of normalized.split("/")) {
      if (part === "..") { if (!parts.length) return null; parts.pop(); }
      else if (part && part !== ".") parts.push(part);
    }
    const result = parts.join("/");
    return validPath(result) ? result : null;
  }

  function pathProximity(parentPath, candidatePath) {
    const parentDirs = String(parentPath || "").split("/").slice(0, -1);
    const candDirs = String(candidatePath || "").split("/").slice(0, -1);
    let common = 0;
    while (common < parentDirs.length && common < candDirs.length &&
      parentDirs[common].toLowerCase() === candDirs[common].toLowerCase()) common++;
    const hops = (parentDirs.length - common) + (candDirs.length - common);
    return { common, hops };
  }

  // Deterministic multi-tier subsheet resolver for messy repositories:
  // 1) exact path, 2) case-insensitive exact path, 3) unique suffix match,
  // 4) unique or strictly closest case-insensitive basename match.
  function resolveSheetPath(parentPath, rawName, availablePaths) {
    if (!availablePaths) return null;
    const list = Array.isArray(availablePaths)
      ? availablePaths
      : availablePaths instanceof Map
        ? [...availablePaths.keys()]
        : [...availablePaths];
    if (!list.length) return null;
    const schematics = list.filter(p => typeof p === "string" && validPath(p) && schematicPattern.test(p));
    if (!schematics.length) return null;
    const exact = childPath(parentPath, rawName);
    const exactSet = new Set(schematics);
    if (exact && exactSet.has(exact)) return exact;
    const normalizedRef = normalizeSheetRef(rawName);
    if (!exact && !normalizedRef) return null;
    const byLower = new Map();
    for (const p of schematics) {
      const key = p.toLowerCase();
      if (!byLower.has(key)) byLower.set(key, []);
      byLower.get(key).push(p);
    }
    if (exact) {
      const ciExact = byLower.get(exact.toLowerCase());
      if (ciExact?.length === 1) return ciExact[0];
      if (ciExact?.length > 1) return null;
    }
    const strippedRef = (normalizedRef || "").split("/").filter(seg => seg && seg !== "." && seg !== "..").join("/");
    for (const suffixTarget of [exact, strippedRef].filter(Boolean)) {
      const suffix = "/" + suffixTarget.toLowerCase();
      const matches = schematics.filter(p => p.toLowerCase() === suffixTarget.toLowerCase() || p.toLowerCase().endsWith(suffix));
      if (matches.length === 1) return matches[0];
    }
    const baseName = (exact || strippedRef).split("/").at(-1)?.toLowerCase();
    if (!baseName) return null;
    const baseMatches = schematics.filter(p => p.split("/").at(-1).toLowerCase() === baseName);
    if (baseMatches.length === 1) return baseMatches[0];
    if (baseMatches.length > 1) {
      const scored = baseMatches.map(p => ({ path: p, ...pathProximity(parentPath, p) }))
        .sort((a, b) => b.common - a.common || a.hops - b.hops);
      if (scored[0].common !== scored[1].common || scored[0].hops !== scored[1].hops) {
        return scored[0].path;
      }
    }
    return null;
  }

  function sheetFiles(source) {
  // Bounded S-expression context; only properties of top-level sheet objects
  // authorize child reads. Comments, text, and library properties are ignored.
  if (/^\s*EESchema Schematic File Version [24]\b/.test(source)) {
    const legacy=root.KiCadLegacy||(typeof module==='object'&&module.exports?require('./legacy-kicad.js'):null);
    if(!legacy)throw Error('Legacy schematic adapter is unavailable.');return legacy.sheetFiles(source);
  }
  const names=[],stack=[];let i=0,nodes=0,roots=0;
  while(i<source.length) {
    const c=source[i];if(/\s/.test(c)){i++;continue;}
    if((c==="<"||c===">")&&/^(?:<{7,}|>{7,})(?:\s|$)/.test(source.slice(i,i+120)))throw new Error("Unresolved Git merge conflict at line "+(source.slice(0,i).split("\n").length)+". Resolve the conflict in a separate copy before viewing.");
      if(c===";"){while(i<source.length&&source[i]!=="\n")i++;continue;}
    if(++nodes>1000000)throw new Error("KiCad source has too many S-expression nodes.");
    if(c==="(") {if(stack.length>=96)throw new Error("KiCad source is too deeply nested.");if(!stack.length)roots++;stack.push([]);i++;continue;}
    if(c===")") {
      if(!stack.length)throw new Error("Unexpected closing KiCad parenthesis.");
      const entry=stack.pop();i++;
      if(entry[0]==="property" && ["Sheetfile", "Sheet file"].includes(entry[1]) && typeof entry[2]==="string" &&
        stack.length===2 && stack[0][0]==="kicad_sch" && stack[1][0]==="sheet")names.push(entry[2]);
      continue;
    }
    if(!stack.length)throw new Error("Expected a KiCad S-expression.");
    let token="";
    if(c==='"') {
      i++;let closed=false;
      while(i<source.length) {
        const next=source[i++];if(next==='"'){closed=true;break;}
        if(next==="\\"){if(i>=source.length)break;const escaped=source[i++];token+=({n:"\n",r:"\r",t:"\t",'"':'"',"\\":"\\"})[escaped] ?? `\\${escaped}`;}
        else token+=next;
      }
      if(!closed)throw new Error("Unterminated quoted KiCad value.");
    } else {const start=i;while(i<source.length&&!/[\s();"]/.test(source[i]))i++;if(i===start)throw new Error("Invalid KiCad source token.");token=source.slice(start,i);}
    if(stack.at(-1).length<3)stack.at(-1).push(token);
  }
  if(stack.length || roots!==1)throw new Error("Incomplete KiCad S-expression.");
  return names;
}

  // Resolve saved sheet links, never names or directory proximity. Every ancestor
  // must be acyclic and all parent branches must converge on one root.
  function rootSheetPath(files, start = null) {
    if (files.length > PROJECT_MAX_FILES) return null;
    const sources = new Map(files.filter(file => schematicPattern.test(file.path)).map(file => [file.path, file.content]));
    if (start !== null && !sources.has(start)) return null;
    const parents = new Map([...sources.keys()].map(path => [path, new Set()]));
    for (const [path, content] of sources) for (const name of sheetFiles(content)) {
      const target = resolveSheetPath(path, name, sources);
      if (target && sources.has(target)) parents.get(target).add(path);
    }
    const state = new Map(), roots = new Set();
    function visit(path) {
      if (state.get(path) === 1) return false;
      if (state.get(path) === 2) return true;
      state.set(path, 1);
      const incoming = parents.get(path);
      if (!incoming.size) roots.add(path);
      for (const parent of incoming) if (!visit(parent)) return false;
      state.set(path, 2);
      return true;
    }
    const paths = start === null ? sources.keys() : [start];
    for (const path of paths) if (!visit(path)) return null;
    return roots.size === 1 ? [...roots][0] : null;
  }

  async function loadProject(repository, ref, file, readFile, listDirectory = null, provider = "github", listSchematics = null, listEntries = null) {
    if (!validRepository(repository, provider) || !validPath(file) || !validRef(ref)) {
      throw new Error("Invalid GitHub project location.");
    }
    const cache = new Map(), sizes = new Map(), inFlight = new Map(), sheetCache = new Map(), rawSheetCache = new Map(), encoder = new TextEncoder();
    const knownSchematics = new Set([file]), dirEntryCache = new Map();
    let totalBytes = 0, readCount = 0, probeCount = 0;
    const MAX_DIR_PROBES = 24;
    const sheetDirHint = /(?:^|[_./ -])(?:sub)?sheets?(?=$|[_./ -])|(?:^|[_./ -])schematics?(?=$|[_./ -])|(?:^|[_./ -])(?:sch|pages|blocks|modules)(?=$|[_./ -])/i;
    async function read(path, budget = PROJECT_MAX_BYTES) {
      if (cache.has(path)) return cache.get(path);
      if (inFlight.has(path)) return inFlight.get(path);
      if (readCount >= PROJECT_MAX_FILES + PARENT_MAX_CANDIDATES) throw new Error("Project discovery exceeds the bounded KiCad file count.");
      readCount++;
      const work = (async () => {
      const result = await readFile(repository, ref, path);
      let content = result;
      // A Capture file contains its own hierarchy. Keep generated sheets scoped
      // to this load and count them against the same limits as repository files.
      if (path === file && /\.(dsn|edf)$/i.test(path) && result?.path === path && typeof result.content === "string") {
        content = result.content;
        const pages = result.extraFiles || [];
        if (!Array.isArray(pages) || pages.length >= PROJECT_MAX_FILES) throw Error("OrCAD hierarchy exceeds the project file limit.");
        const targets = new Set(sheetFiles(content).map(name => childPath(path, name)));
        for (const page of pages) {
          if (!targets.has(page.path) || !validPath(page.path) || cache.has(page.path) || typeof page.content !== "string")
            throw Error("Invalid OrCAD page in project.");
          const size = encoder.encode(page.content).length;
          if (size > fileByteLimit(page.path) || totalBytes + size > budget) throw Error("OrCAD project exceeds the browser preview size limit.");
          cache.set(page.path, page.content);
          sizes.set(page.path, size);
          totalBytes += size;
        }
      }
      if (content !== null && typeof content !== "string") throw new Error("GitHub returned invalid KiCad file contents.");
      if (content !== null) {
        const size = encoder.encode(content).length;
        if (size > fileByteLimit(path) || totalBytes + size > budget) {
          throw new Error("Project discovery exceeds the browser preview size limit.");
        }
        totalBytes += size;
        sizes.set(path, size);
      }
      cache.set(path, content);
      return content;
      })();
      inFlight.set(path, work);
      try { return await work; } finally { inFlight.delete(path); }
    }
    async function fetchDirEntries(directory) {
      if (dirEntryCache.has(directory)) return dirEntryCache.get(directory);
      if (probeCount >= MAX_DIR_PROBES) return null;
      probeCount++;
      let entries = null;
      try {
        if (listEntries) {
          const raw = await listEntries(repository, ref, directory);
          if (Array.isArray(raw) && raw.length <= 1000) {
            const prefix = directory ? directory + "/" : "";
            entries = [];
            for (const entry of raw) {
              if (!entry || !safePath(entry.path) || !entry.path.startsWith(prefix)) continue;
              const [child, ...tail] = entry.path.slice(prefix.length).split("/");
              if (!child || entry.type !== "directory" && (entry.type !== "file" || tail.length)) continue;
              // The GitHub tree may collapse consecutive single-child directories.
              entries.push({ path: prefix + child, type: entry.type });
            }
          }
        } else if (listDirectory) {
          const raw = await listDirectory(repository, ref, directory);
          if (Array.isArray(raw) && raw.length <= 1000) {
            entries = raw.filter(p => typeof p === "string" && validPath(p) &&
              p.split("/").slice(0, -1).join("/") === directory).map(p => ({ path: p, type: "file" }));
          }
        }
      } catch { entries = null; }
      if (entries) {
        for (const e of entries) if (e.type === "file" && schematicPattern.test(e.path)) knownSchematics.add(e.path);
      }
      dirEntryCache.set(directory, entries);
      return entries;
    }
    async function resolveMissingChild(parentPath, rawName, expectedPath) {
      if (expectedPath && listEntries) {
        const segments = expectedPath.split("/");
        let directories = [""];
        for (const segment of segments.slice(0, -1)) {
          const next = new Set();
          for (const directory of directories) {
            const entries = await fetchDirEntries(directory);
            for (const entry of entries || []) {
              if (entry.type === "directory" && entry.path.split("/").at(-1).toLowerCase() === segment.toLowerCase()) {
                next.add(entry.path);
              }
            }
          }
          directories = [...next];
          if (!directories.length) break;
        }
        for (const directory of directories) await fetchDirEntries(directory);
      }
      const fromKnown = resolveSheetPath(parentPath, rawName, knownSchematics);
      if (fromKnown && fromKnown !== expectedPath) return fromKnown;
      if (listEntries) {
        const parentDir = parentPath.includes("/") ? parentPath.slice(0, parentPath.lastIndexOf("/")) : "";
        const dirsToCheck = [parentDir, ...(parentDir ? [""] : [])];
        for (const dir of dirsToCheck) {
          const entries = await fetchDirEntries(dir);
          if (!entries) continue;
          const subdirs = entries.filter(e => e.type === "directory");
          const prioritized = subdirs.filter(e => sheetDirHint.test(e.path.split("/").at(-1)));
          for (const sub of (prioritized.length ? prioritized : subdirs.slice(0, 4)).slice(0, 6)) {
            await fetchDirEntries(sub.path);
          }
          const found = resolveSheetPath(parentPath, rawName, knownSchematics);
          if (found && found !== expectedPath) return found;
        }
      }
      return null;
    }
    function rawDescendants(path, content) {
      if (!rawSheetCache.has(path)) rawSheetCache.set(path, content === null || !schematicPattern.test(path) ? [] :
        sheetFiles(content).map(rawName => ({ rawName, expected: childPath(path, rawName) })).filter(item => item.expected));
      return rawSheetCache.get(path);
    }
    function descendants(path, content, pool = null) {
      if (!pool) {
        if (!sheetCache.has(path)) sheetCache.set(path, rawDescendants(path, content).map(item => item.expected).filter(Boolean));
        return sheetCache.get(path);
      }
      return rawDescendants(path, content).map(item => resolveSheetPath(path, item.rawName, pool) || item.expected).filter(Boolean);
    }
    async function readBatch(paths, budget = PROJECT_MAX_BYTES) {
      let next = 0, failure = null;
      await Promise.all(Array.from({ length: Math.min(READ_CONCURRENCY, paths.length) }, async () => {
        while (next < paths.length && !failure) {
          const path = paths[next++];
          try { await read(path, budget); } catch (error) { failure ||= error; }
        }
      }));
      if (failure) throw failure;
    }
    function retain(paths) {
      for (const path of cache.keys()) if (!paths.has(path)) {
        totalBytes -= sizes.get(path) || 0; sizes.delete(path); cache.delete(path); sheetCache.delete(path);
      }
    }
    if (await read(file) === null) throw new Error(`KiCad file was not returned by ${provider === "gitlab" ? "GitLab" : "GitHub"} (HTTP 404): ${repository}, revision ${ref}, path ${file}. The file may be missing or repository access may be unavailable. ${provider === "gitlab" ? "Sign in to the matching GitLab server in extension settings and check your project access." : "Keep this repository open in a signed-in GitHub tab in the same browser profile and complete any organization website sign-in. Project viewing does not require a review-account token."}`);
    let roots = [file];
    let discoveryWarning = null;
    if (/(?:\.kicad_sch|\.sch|\.schdoc)$/i.test(file) && (listDirectory || listSchematics)) {
      try {
      const candidates = new Set([file]);
      if (listSchematics) {
        const listing = await listSchematics(repository, ref);
        if (!Array.isArray(listing)) throw new Error("Provider returned an incomplete schematic repository listing.");
        for (const path of listing.slice(0, 2000)) {
          if (validPath(path) && schematicPattern.test(path)) knownSchematics.add(path);
        }
        if (listing.length > PARENT_MAX_CANDIDATES) throw new Error("More than 128 parent-sheet candidates; open the project root directly.");
        for (const path of listing) {
          if (!validPath(path) || !schematicPattern.test(path)) throw new Error("Provider returned an unsafe schematic repository listing.");
          candidates.add(path);
          if (candidates.size > PARENT_MAX_CANDIDATES) throw new Error("More than 128 parent-sheet candidates; open the project root directly.");
        }
        if (!listing.includes(file)) throw new Error("The schematic repository listing omitted the requested drawing.");
      } else {
      const parts = file.split("/");
      if (parts.length > 9) throw new Error("Schematic path is too deep for bounded parent-sheet discovery.");
      for (let index = parts.length - 1; index >= 0; index--) {
        const directory = parts.slice(0, index).join("/");
        const listing = await listDirectory(repository, ref, directory);
        if (!Array.isArray(listing) || listing.length > 1000) {
          throw new Error("GitHub returned an incomplete schematic directory listing.");
        }
        for (const path of listing) {
          if (!validPath(path) || !schematicPattern.test(path) ||
              path.split("/").slice(0, -1).join("/") !== directory) {
            throw new Error("GitHub returned an unsafe schematic directory listing.");
          }
          knownSchematics.add(path);
          candidates.add(path);
          if (candidates.size > PARENT_MAX_CANDIDATES) throw new Error("More than 128 parent-sheet candidates; open the project root directly.");
        }
      }
      }
      await readBatch([...candidates], Math.max(totalBytes, 96 * 1024 * 1024));
      for (const path of candidates) if (cache.get(path) === null) throw new Error(`Parent-sheet source unavailable: ${path}`);
      const edges = new Map();
      for (const path of candidates) {
        const content = cache.get(path);
        edges.set(path, descendants(path, content, candidates));
      }
      const reachesLeaf = (path) => {
        const pending=[path],visited=new Set();
        while(pending.length){const current=pending.pop();if(current===file)return true;if(visited.has(current))continue;visited.add(current);for(const child of edges.get(current)||[])if(candidates.has(child)&&!visited.has(child))pending.push(child);}
        return false;
      };
      const ancestors = new Set([...candidates].filter((path) => cache.get(path) !== null && reachesLeaf(path)));
      const root = rootSheetPath([...ancestors].map(path => ({path, content: cache.get(path)})), file);
      if (root) roots = [root];
      else {
        // Keep discovery evidence and all parent branches available for explicit
        // navigation when there is no defensible single root.
        roots = [file, ...[...ancestors].filter(path => path !== file).sort()];
        discoveryWarning = "The saved schematic hierarchy has multiple roots or a parent cycle. No unambiguous root sheet could be selected; choose a sheet in the navigator.";
      }
      const reachable = new Set(), remaining = [...roots];
      while (remaining.length) {
        const path = remaining.pop(); if (reachable.has(path)) continue; reachable.add(path);
        for (const child of edges.get(path) || []) if (!reachable.has(child)) remaining.push(child);
      }
      // Unrelated candidates are discovery evidence, not retained project files.
      // Reclaim their byte budget before loading the actual hierarchy.
      retain(reachable);
      } catch (error) {
        roots = [file];
        retain(new Set([file]));
        discoveryWarning = `Parent-sheet discovery was incomplete (${error.message || "directory unavailable"}). Open the project root for its full hierarchy.`;
      }
    }
    const queue = roots.map(path => ({ path, parent: null, rawName: null })), seen = new Set(), files = [];
    while (queue.length) {
      const batch = [];
      for (const item of queue.splice(0)) {
        const path = item.path;
        if (seen.has(path)) continue;
        if (seen.size >= PROJECT_MAX_FILES) throw new Error(`Schematic hierarchy exceeds ${PROJECT_MAX_FILES} files; open a smaller subproject.`);
        seen.add(path); batch.push({ ...item, path });
      }
      await readBatch(batch.map(item => item.path));
      for (const item of batch) {
        let path = item.path;
        let content = cache.get(path);
        if (content === null && item.parent && item.rawName) {
          const recovered = await resolveMissingChild(item.parent, item.rawName, path);
          if (recovered && seen.has(recovered) && cache.get(recovered) != null) continue;
          if (recovered && !seen.has(recovered)) {
            if (seen.size >= PROJECT_MAX_FILES) throw new Error(`Schematic hierarchy exceeds ${PROJECT_MAX_FILES} files; open a smaller subproject.`);
            seen.add(recovered);
            content = await read(recovered);
            if (content !== null) path = recovered;
          }
        }
        if (content === null) {
          discoveryWarning=[discoveryWarning,'Referenced sheet unavailable at this revision: '+path+'.'].filter(Boolean).join(' ');
          continue;
        }
        files.push({ path, content });
        for (const child of rawDescendants(path, content)) {
          // A partially discovered tree can contain an unrelated same-name sheet.
          // Try the path saved by KiCad before attempting case or location recovery.
          if (!seen.has(child.expected)) queue.push({ path: child.expected, parent: path, rawName: child.rawName });
        }
      }
    }
    if (/\.sch$/i.test(file)) {
      const libraryPaths=[...new Set(roots.filter(path=>/\.sch$/i.test(path)).map(path=>path.replace(/\.sch$/i,'-cache.lib')))].slice(0,8),legacyLibraries=[];
      for(const path of libraryPaths){try{const content=await read(path);if(content!==null)legacyLibraries.push({path,content});}catch(error){if(error?.name==='AbortError'||/cancelled/i.test(error.message||''))throw error;discoveryWarning=[discoveryWarning,'Legacy cache library unavailable: '+path+' ('+error.message+').'].filter(Boolean).join(' ');}}
      for(const entry of files)if(/\.sch$/i.test(entry.path))entry.legacyLibraries=legacyLibraries;
    }
    if (/\.kicad_(?:sch|pcb)$/i.test(file) && files.some(entry=>entry.content.includes('${'))) {
      const projectPath=roots[0].replace(/\.kicad_(?:sch|pcb)$/i,'.kicad_pro');
      try {
        const content=await read(projectPath);
        if(content!==null){
          if(encoder.encode(content).length>1024*1024)throw Error('Project settings exceed the text-variable metadata limit.');
          const variables=JSON.parse(content)?.text_variables;
          if(variables&&typeof variables==='object'&&!Array.isArray(variables)){
            const entries=Object.entries(variables);let chars=0;
            if(entries.length>256)throw Error('Too many saved project text variables.');
            const textVariables=Object.create(null);
            for(const [name,text] of entries){if(name.length>200||typeof text!=='string'||text.length>16384||(chars+=name.length+text.length)>65536)throw Error('Saved project text variables exceed their metadata limits.');textVariables[name]=text;}
            for(const entry of files)entry.textVariables=textVariables;
          }
        }
      } catch(error){if(error?.name==='AbortError'||/cancelled/i.test(error.message||''))throw error;discoveryWarning=[discoveryWarning,'Saved project text variables unavailable ('+error.message+').'].filter(Boolean).join(' ');}
    }
    if (discoveryWarning && files.length) files[0].discoveryWarning = discoveryWarning;
    return files;
  }

  // Scope one cache to one repository revision/viewer. Cache transport successes,
  // never failures; the renderer still validates asset content before parsing.
  function createModelAssetCache(loadAsset, maxBytes = 24 * 1024 * 1024) {
    if (typeof loadAsset !== "function" || !Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 24 * 1024 * 1024) throw new Error("Invalid model asset cache configuration.");
    const cached = new Map(), inFlight = new Map(); let bytes = 0, generation = 0;
    async function load(path) {
      if (cached.has(path)) return cached.get(path);
      if (inFlight.has(path)) return inFlight.get(path);
      const current = generation;
      const work = (async () => {
        const result = await loadAsset(path), size = typeof result?.base64 === "string" ? result.base64.length * 2 : Infinity;
        // Account for UTF-16 storage, rather than only decoded model size.
        if (generation === current && size <= maxBytes - bytes && cached.size < 128) { cached.set(path, result); bytes += size; }
        return result;
      })();
      inFlight.set(path, work);
      try { return await work; } finally { if (inFlight.get(path) === work) inFlight.delete(path); }
    }
    function clear() { generation++; bytes = 0; cached.clear(); inFlight.clear(); }
    return { load, clear };
  }

  // A frame can still point at about:blank or an opaque document while it navigates.
  function postViewerMessage(target, message, origin) {
    if (!target || !origin || origin === 'null') return false;
    try {
      if (target.closed || target.origin !== origin || target.location?.protocol === 'about:') return false;
      target.postMessage(message, origin);
      return true;
    } catch {
      return false;
    }
  }

  const ALTIUM_PROJECT=/\.(?:prjpcb|schdoc|pcbdoc)$/i;
  const KICAD_PROJECT=/\.(?:kicad_pro|kicad_sch|kicad_pcb|pro|sch|brd)$/i;
  function projectFormat(files, hint) {
    let altium=hint==='altium'||hint==='mixed',kicad=hint==='kicad'||hint==='mixed';
    for(const file of files||[]){
      const path=typeof file==='string'?file:file?.path||file?.webkitRelativePath||file?.name||'';
      if(ALTIUM_PROJECT.test(path)||typeof file?.content==='string'&&file.content.slice(0,1024).includes('kicad-online-altium-experimental'))altium=true;
      else if(KICAD_PROJECT.test(path))kicad=true;
      if(altium&&kicad)return 'mixed';
    }
    return altium?'altium':kicad?'kicad':null;
  }
  function projectLoadingTitle(format){
    if(format==='mixed')return 'Loading a KiCad and Altium project…';
    if(format==='altium')return 'Loading an Altium project…';
    if(format==='kicad')return 'Loading a KiCad project…';
    return 'Opening your project';
  }
  function updateAltiumBadge(badge,format){
    if(!badge)return;
    badge.hidden=format!=='altium'&&format!=='mixed';
    if(badge.hidden)return;
    badge.textContent=format==='mixed'?'KiCad + A!':'A!';
    badge.title=format==='mixed'
      ?'This repository contains KiCad and Altium projects. Altium support is experimental.'
      :'Altium project. Altium support is experimental.';
    badge.setAttribute('role','img');
    badge.setAttribute('aria-label',badge.title);
    badge.tabIndex=0;
  }

  root.KiCadBrowserData = { postViewerMessage, projectFormat, projectLoadingTitle, updateAltiumBadge, PREVIEW_BYTE_LIMIT, ANALYSIS_INVENTORY_LIMIT, analysisPath, analysisDirectory, sortAnalysisFiles, validRepository, validRef, validPath, validKiCadProjectPath, matchingDrawingPath, validSimulationProbePath, simulationProbeOptions, simulationProbeRequest, simulationBinaryPath, savedAnalysisPayload, childPath, resolveSheetPath, sheetFiles, rootSheetPath, loadProject, createModelAssetCache, fileByteLimit, PROJECT_MAX_BYTES, PROJECT_MAX_FILES, READ_CONCURRENCY };
  if (typeof module === "object" && module.exports) module.exports = root.KiCadBrowserData;
})(typeof globalThis === "object" ? globalThis : this);
