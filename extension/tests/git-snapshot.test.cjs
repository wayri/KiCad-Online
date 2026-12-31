const {test} = require('node:test');
const assert = require('node:assert/strict');
const {parse, load} = require('../git-snapshot.js');

const sha = 'a'.repeat(40);
const bitbucket = parse('https://bitbucket.org/team/board.git', 'bitbucket');
const gitea = parse('https://code.example.org/team/board', 'gitea');
const bb = bitbucket.origin + '/2.0/repositories/team/board';
const gt = gitea.origin + '/api/v1/repos/team/board';
const gitCommit = gt + '/git/commits/main?stat=false&verification=false&files=false';
const tree = page => gt + '/git/trees/' + sha + '?recursive=true&per_page=100&page=' + page;
const file = (path, size) => ({type: 'blob', mode: '100644', path, size});
const snapshot = '(kicad_sch (version 20250114))';
const gitRepo = {private: false, default_branch: 'main'};
const bbRepo = {is_private: false, mainbranch: {name: 'main'}};
const src = bb + '/src/' + sha + '/';

function fetchFrom(entries) {
  const responses = new Map(entries);
  return async (url, options) => {
    assert.equal(options.method, 'GET');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.equal(options.headers, undefined);
    assert.ok(options.signal instanceof AbortSignal);
    assert.ok(responses.has(url), 'unexpected request ' + url);
    const data = responses.get(url);
    responses.delete(url);
    if (data instanceof Response) return data;
    return typeof data === 'string' ? new Response(data) : Response.json(data);
  };
}

test('repository roots resolve explicit HTTPS API permissions', () => {
  assert.equal(bitbucket.origin, 'https://api.bitbucket.org');
  assert.equal(bitbucket.repo, 'board');
  assert.equal(gitea.origin, 'https://code.example.org');
  for (const url of [
    'http://code.example.org/team/board', 'https://a@code.example.org/team/board',
    'https://code.example.org/team/board/issues', 'https://code.example.org/team/board?a=b',
    'https://code.example.org/team/..', 'https://code.example.org/team/%2F',
    'https://code.example.org/team/board#ref', 'https://code.example.org/team/board\\',
  ]) assert.equal(parse(url, 'gitea'), null, url);
  assert.equal(parse('https://bitbucket.org.example.net/team/board', 'bitbucket'), null);
  assert.equal(parse('https://code.example.org/team/board', 'unknown'), null);
});

test('Bitbucket walks directories and pages and imports only pinned supported content', async () => {
  const path = 'design files/root #1.kicad_sch';
  const result = await load(bitbucket, {fetch: fetchFrom([
    [bb, bbRepo],
    [bb + '/refs/branches/main', {target: {hash: sha}}],
    [src + '?pagelen=100', {values: [{type: 'commit_directory', path: 'design files'}], next: src + '?page=2'}],
    [src + '?page=2', {values: [{type: 'commit_file', path: 'README.md', size: 8}]}],
    [src + 'design%20files/?pagelen=100', {values: [
      {type: 'commit_file', path, size: snapshot.length},
      {type: 'commit_file', path: 'design files/link.kicad_sch', attributes: ['link'], size: 4},
    ]}],
    [src + 'design%20files/root%20%231.kicad_sch', snapshot],
  ])});
  assert.deepEqual(result.project.files, [{path, content: snapshot}]);
});

test('Gitea and Forgejo page by tree response and read raw paths at the pinned commit', async () => {
  const path = 'design/root?.kicad_sch';
  const result = await load(gitea, {fetch: fetchFrom([
    [gt, gitRepo],
    [gitCommit, {sha}],
    [tree(1), {tree: [{...file('alias.kicad_sch', 4), mode: '120000'}], page: 1, total_count: 2, truncated: true}],
    [tree(2), {tree: [file(path, snapshot.length)], page: 2, total_count: 2, truncated: true}],
    [gt + '/raw/design/root%3F.kicad_sch?ref=' + sha, snapshot],
  ])});
  assert.deepEqual(result.project.files, [{path, content: snapshot}]);
});

test('Bitbucket rejects foreign, unrelated and repeated pagination targets', async () => {
  for (const [next, error] of [
    ['https://elsewhere.example.org/tree', /pagination URL/],
    [bb + '/src/' + 'b'.repeat(40) + '/?page=2', /pagination URL/],
    [src + '?access_token=secret', /pagination URL/],
    [src + '?pagelen=100', /traversal limits/],
  ]) {
    await assert.rejects(load(bitbucket, {fetch: fetchFrom([
      [bb, bbRepo], [bb + '/refs/branches/main', {target: {hash: sha}}],
      [src + '?pagelen=100', {values: [], next}],
    ])}), error);
  }
});

test('rejects private repositories, redirected responses and forged origins', async () => {
  await assert.rejects(load(gitea, {fetch: fetchFrom([[gt, {private: true}]])}), /public Git repository/);
  await assert.rejects(load(gitea, {fetch: fetchFrom([[gt, Response.redirect('https://outside.example.org')]])}),
    /request failed/);
  await assert.rejects(load({...gitea, origin: 'https://outside.example.org'}, {fetch: fetchFrom([])}),
    /invalid public Git repository/i);
});

test('rejects oversized tree entries before fetching and oversized streamed files without a content length', async () => {
  for (const size of [8 * 1024 * 1024 + 1, 2]) {
    let cancelled = false;
    const body = new ReadableStream({
      start(controller) { controller.enqueue(Uint8Array.of(1, 2, 3)); },
      cancel() { cancelled = true; },
    });
    const entries = [
      [gt, gitRepo], [gitCommit, {sha}],
      [tree(1), {tree: [file('root.kicad_sch', size)], page: 1, total_count: 1, truncated: false}],
    ];
    if (size === 2) entries.push([gt + '/raw/root.kicad_sch?ref=' + sha, new Response(body)]);
    await assert.rejects(load(gitea, {fetch: fetchFrom(entries)}), /size limit/);
    assert.equal(cancelled, size === 2);
  }
});
