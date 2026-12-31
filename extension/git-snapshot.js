/* Read-only snapshots from explicitly selected public Git forges. */
((root) => {
'use strict';
const local = root.KiCadLocalProject || (typeof require === 'function' ? require('./local-project.js') : null);
const MiB = 1024 * 1024;
const MAX_FILES = 2000;
const MAX_TREE_REQUESTS = 128;
const MAX_TREE_ENTRIES = 10000;
const MAX_METADATA = 32 * MiB;
const MAX_CONTENT = 96 * MiB;

// Remote downloads retain their own limits when user-selected local imports grow.
function sourceByteLimit(path) {
  if (/\.(?:kicad_pcb|pcbdoc)$/i.test(path)) return 64 * MiB;
  if (/\.schdoc$/i.test(path)) return 16 * MiB;
  if (/\.(?:kicad_sch|sch|lib)$/i.test(path)) return 8 * MiB;
  return 32 * MiB;
}

function parse(value, kind) {
  if (kind !== 'bitbucket' && kind !== 'gitea') return null;
  if (typeof value !== 'string' || value.length > 2048) return null;
  const match = /^https:\/\/([^/?#\\\s]+)\/([a-z\d_.-]+)\/([a-z\d_.-]+)\/?$/i.exec(value.trim());
  if (!match) return null;
  try {
    const url = new URL(value.trim());
    if (url.username || url.password || match[1].includes('@')) return null;
    if (kind === 'bitbucket' && url.origin !== 'https://bitbucket.org') return null;
    const owner = match[2];
    const repo = match[3].replace(/\.git$/i, '');
    if (![owner, repo].every(segment => segment && segment !== '.' && segment !== '..')) return null;
    const origin = kind === 'bitbucket' ? 'https://api.bitbucket.org' : url.origin;
    return Object.freeze({kind, origin, owner, repo, url: url.origin + '/' + owner + '/' + match[3]});
  } catch {
    return null;
  }
}

function pinnedHash(value) {
  if (typeof value !== 'string' || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(value)) {
    throw Error('The forge did not return a full commit hash.');
  }
  return value;
}

function branchPath(branch) {
  if (!local.pathOK(branch)) throw Error('The forge did not return a valid default branch.');
  return branch.split('/').map(encodeURIComponent).join('/');
}

async function boundedBlob(response, limit) {
  const reader = response.body?.getReader();
  if (!reader) throw Error('The forge did not return a readable response.');
  try {
    const length = response.headers.get('content-length');
    if (length !== null && Number(length) > limit) throw Error('Git snapshot exceeds its download size limit.');
    const chunks = [];
    let size = 0;
    for (;;) {
      const {done, value} = await reader.read();
      if (done) return new Blob(chunks);
      size += value.byteLength;
      if (size > limit) throw Error('Git snapshot exceeds its download size limit.');
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

async function load(source, {
  fetch = root.fetch,
  importFiles = (root.KiCadLocalImport || (typeof require === 'function' ? require('./local-import.js') : null))?.readFiles,
} = {}) {
  const repo = parse(source?.url, source?.kind);
  if (!repo || repo.origin !== source.origin) throw Error('Invalid public Git repository.');
  const bitbucket = repo.kind === 'bitbucket';
  const base = repo.origin + (bitbucket ? '/2.0/repositories/' : '/api/v1/repos/') + repo.owner + '/' + repo.repo;
  const signal = AbortSignal.timeout(120000);

  async function read(url, limit) {
    const response = await fetch(url, {
      method: 'GET',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal,
    });
    if (!response.ok || response.redirected || (response.url && response.url !== url)) {
      await response.body?.cancel().catch(() => {});
      throw Error('Public Git snapshot request failed (HTTP ' + response.status + ').');
    }
    return boundedBlob(response, limit);
  }

  let metadataBytes = 0;
  async function json(url) {
    const blob = await read(url, Math.min(2 * MiB, MAX_METADATA - metadataBytes));
    metadataBytes += blob.size;
    return JSON.parse(await blob.text());
  }

  const info = await json(base);
  if (bitbucket ? info.is_private !== false : info.private !== false) {
    throw Error('Choose a public Git repository.');
  }
  const branch = branchPath(bitbucket ? info.mainbranch?.name : info.default_branch);
  const commit = bitbucket
    ? pinnedHash((await json(base + '/refs/branches/' + branch)).target?.hash)
    : pinnedHash((await json(base + '/git/commits/' + branch + '?stat=false&verification=false&files=false')).sha);

  const selected = new Map();
  let visited = 0;
  let declaredBytes = 0;
  function select(path, size) {
    if (!local.pathOK(path)) throw Error('The forge returned an invalid repository path.');
    const limit = local.textFile(path) ? sourceByteLimit(path)
      : /\.(step|stp|wrl|vrml|glb|pdf)$/i.test(path) ? 32 * MiB : 0;
    if (!limit) return;
    if (selected.has(path)) throw Error('The forge returned a duplicate source path.');
    if (selected.size >= MAX_FILES) throw Error('Git snapshots allow up to 2000 source files.');
    if (!Number.isSafeInteger(size) || size < 0 || size > limit || (declaredBytes += size) > MAX_CONTENT) {
      throw Error('Git snapshot exceeds the local import size limits.');
    }
    selected.set(path, {limit, size});
  }

  if (bitbucket) {
    const rootPath = base + '/src/' + commit + '/';
    const directories = [''];
    const seenDirectories = new Set(directories);
    const seenPages = new Set();
    for (let i = 0; i < directories.length; i++) {
      const directory = directories[i];
      const endpoint = rootPath + (directory ? encodePath(directory) + '/' : '');
      let next = endpoint + '?pagelen=100';
      while (next) {
        if (seenPages.size >= MAX_TREE_REQUESTS || seenPages.has(next)) throw treeLimit();
        seenPages.add(next);
        const page = await json(next);
        if (!Array.isArray(page.values) || (visited += page.values.length) > MAX_TREE_ENTRIES) throw treeLimit();
        for (const entry of page.values) {
          const path = entry.path;
          const prefix = directory ? directory + '/' : '';
          if (!local.pathOK(path) || !path.startsWith(prefix) || path.slice(prefix.length).includes('/')) {
            throw Error('The forge returned an invalid directory entry.');
          }
          if (entry.type === 'commit_directory') {
            if (seenDirectories.has(path)) throw Error('The forge returned a duplicate directory.');
            seenDirectories.add(path);
            directories.push(path);
          } else if (entry.type === 'commit_file' && !entry.attributes?.some(
            attribute => attribute === 'link' || attribute === 'subrepository',
          )) {
            select(path, entry.size);
          }
        }
        next = page.next ? bitbucketNext(page.next, endpoint) : null;
      }
    }
  } else {
    for (let page = 1; ; page++) {
      if (page > MAX_TREE_REQUESTS) throw treeLimit();
      const result = await json(base + '/git/trees/' + commit + '?recursive=true&per_page=100&page=' + page);
      if (!Array.isArray(result.tree) || result.page !== page || (visited += result.tree.length) > MAX_TREE_ENTRIES
        || !Number.isSafeInteger(result.total_count) || result.total_count < visited
        || result.total_count > MAX_TREE_ENTRIES) throw treeLimit();
      for (const entry of result.tree) {
        if (entry.type === 'blob' && /^(100644|100755)$/.test(entry.mode)) select(entry.path, entry.size);
      }
      if (visited === result.total_count) break;
      if (!result.truncated || !result.tree.length) throw Error('The forge returned an incomplete source tree.');
    }
  }

  if (!selected.size) throw Error('This repository contains no supported source files.');
  const entries = [];
  let downloaded = 0;
  for (const [path, {limit, size}] of selected) {
    const encoded = encodePath(path);
    const url = bitbucket ? base + '/src/' + commit + '/' + encoded : base + '/raw/' + encoded + '?ref=' + commit;
    const file = await read(url, Math.min(size, limit, MAX_CONTENT - downloaded));
    if (file.size !== size) throw Error('Git snapshot file size differs from its tree entry.');
    downloaded += file.size;
    entries.push({path, file});
  }
  const result=await importFiles(entries);
  result.project.name=(repo.owner+'/'+repo.repo+' @ '+commit.slice(0,12)).slice(0,200);
  return result;
}

function encodePath(path) {
  return path.split('/').map(encodeURIComponent).join('/');
}

function bitbucketNext(value, endpoint) {
  const next = new URL(value, endpoint);
  if (next.origin + next.pathname !== endpoint || next.username || next.password || next.hash
    || [...next.searchParams.keys()].some(key => !['page', 'pagelen', 'ctx'].includes(key))) {
    throw Error('The forge returned an invalid pagination URL.');
  }
  return next.href;
}

function treeLimit() {
  return Error('The Git snapshot tree exceeds its traversal limits or could not be fully listed.');
}

const api = {parse, load};
root.KiCadGitSnapshot = api;
if (typeof module === 'object' && module.exports) module.exports = api;
})(globalThis);
