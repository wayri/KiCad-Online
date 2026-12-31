'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
require('../browser-data.js');
require('../gitlab-provider.js');
const refs = require('../review-refs.js');
const repository = 'team/board', host = 'https://git.example.org';
const gh = {repository, number:3};
const gl = {repository:'team/lab/board', provider:'gitlab', host, number:7};
const base = 'a'.repeat(40), head = 'b'.repeat(40), baseTip = 'c'.repeat(40);
const pull = {number:3, title:'Layout', state:'open', draft:true, changed_files:1,
  base:{ref:'main', sha:baseTip, repo:{full_name:repository, private:true}},
  head:{ref:'fix', sha:head, repo:{full_name:'fork/board', private:true}}};
const mr = {iid:7, title:'My MR', state:'opened', source_branch:'fix', target_branch:'main',
  source_project_id:42, target_project_id:11, sha:head, diff_refs:{base_sha:base, head_sha:head, start_sha:baseTip}};
const json = (value, headers) => Response.json(value, {headers});
function setup(t, fetcher, token = 'Bearer mock') {
  const auth = async () => token ? {Authorization:token} : {};
  t.mock.method(global, 'fetch', fetcher || (() => assert.fail('Unexpected network request')));
  global.KiCadGitLabHosts = {normalize:value => new URL(value).origin, allowed:async value => value === host};
  global.KiCadGitLabReviewApi = {authorizationHeaders:value => { assert.equal(value, host); return auth(); }};
  global.KiCadGitHubReviewApi = {authorizationHeaders:auth};
}

test('private GitHub open listing has bounded pagination and builds its own URLs', async t => {
  setup(t, (url, init) => {
    assert.equal(url, 'https://api.github.com/repos/team/board/pulls?state=open&sort=updated&direction=desc&per_page=25&page=2');
    assert.equal(init.method, 'GET');
    assert.equal(init.headers.Authorization, 'Bearer mock');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'error');
    return json([{...pull, html_url:'https://example.invalid'}], {link:'<https://example.invalid>; rel="next"'});
  });
  const page = await refs.list({...gh, page:2});
  assert.equal(page.nextPage, 3);
  assert.deepEqual(page.items, [{number:3, title:'Layout', url:'https://github.com/team/board/pull/3',
    draft:true, sourceBranch:'fix', targetBranch:'main'}]);
});

test('GitHub website fallback preserves partial-list warnings without fabricating a merge base', async t => {
  setup(t, () => new Response(null, {status:404}), '');
  const result = await refs.list(gh, {githubSessionRead:async (...args) => {
    assert.deepEqual(args, [repository, 'HEAD', 'pulls']);
    return {pulls:[{number:3, title:'Partial'}], warnings:['partial']};
  }});
  assert.equal(result.nextPage, null);
  assert.deepEqual(result.warnings, ['partial']);
  assert.equal(result.items[0].base, undefined);
});

test('GitHub compares the fork against the merge base, verifies file listing against target tip', async t => {
  setup(t);
  global.KiCadGitHubReviewApi.createPullReader = async (repo, number) => {
    assert.deepEqual([repo, number], [repository, 3]);
    return {authenticated:true, read:async (kind, args) => {
      if (kind === 'pull') return pull;
      assert.equal(kind, 'compare');
      assert.deepEqual(args, {base:baseTip, head});
      return {merge_base_commit:{sha:base}, base_commit:{sha:baseTip}};
    }};
  };
  const files = [{file:'new.kicad_pcb', oldFile:'old.kicad_pcb', status:'renamed'}];
  const result = await refs.resolve(gh, {githubFiles:async (...args) => {
    assert.deepEqual(args, [repository, 3, 1, head, baseTip]);
    return files;
  }});
  assert.deepEqual([result.base, result.head, result.headRepository, result.files], [base, head, 'fork/board', files]);
});

test('closed, inaccessible, mismatched and moving GitHub reviews fail closed', async t => {
  setup(t);
  for (const value of [{...pull, state:'closed'}, {...pull, number:4}, {...pull, head:{repo:null}}, pull]) {
    global.KiCadGitHubReviewApi.createPullReader = async () => ({authenticated:true, read:async kind =>
      kind === 'pull' ? value : {base_commit:{sha:baseTip}, head_commit:{sha:base}, merge_base_commit:{sha:base}}});
    await assert.rejects(refs.resolve(gh), /closed|Cannot verify|did not confirm/);
  }
});

test('GitLab lists all opened MRs in the exact approved project and server', async t => {
  setup(t, url => {
    assert.ok(url.startsWith(host + '/api/v4/projects/team%2Flab%2Fboard/merge_requests?state=opened&scope=all&'));
    return json([mr], {'x-next-page':'2'});
  });
  const result = await refs.list(gl);
  assert.equal(result.nextPage, 2);
  assert.equal(result.items[0].url, host + '/team/lab/board/-/merge_requests/7');
  assert.equal(result.items[0].sourceBranch, 'fix');
});

function metadata(url, value = mr) {
  const path = new URL(url).pathname;
  if (path.endsWith('/merge_requests/7')) return value;
  if (path.endsWith('/projects/42')) return {id:42, path_with_namespace:'source/board'};
  const target = path.endsWith('/team%2Flab%2Fboard/repository/tree');
  if (!target) assert.ok(path.endsWith('/source%2Fboard/repository/tree'));
  assert.equal(new URL(url).searchParams.get('ref'), target ? base : head);
  return [{id:base, type:'blob', path:(target ? 'old' : 'new') + '.kicad_sch'}];
}

test('GitLab reuses the pinned provider tree comparison for private forks and signed-in tabs', async t => {
  for (const token of ['Bearer mock', '']) {
    setup(t, (url, init) => {
      assert.ok(token);
      assert.equal(init.headers.Authorization, token);
      return json(metadata(url));
    }, token);
    const gitlab = {response:async url => {
      assert.equal(token, '');
      return {bytes:new TextEncoder().encode(JSON.stringify(metadata(url))), link:'', next:''};
    }};
    const result = await refs.resolve(gl, {gitlab});
    assert.deepEqual([result.base, result.head, result.headRepository, result.number], [base, head, 'source/board', 7]);
    assert.deepEqual(result.files, [{file:'new.kicad_sch', oldFile:'old.kicad_sch', status:'renamed'}]);
  }
});

test('GitLab rejects a stale diff and a changed source project during discovery', async t => {
  setup(t, () => json({...mr, sha:base}));
  await assert.rejects(refs.resolve(gl), /preparing/);
  let reads = 0;
  setup(t, url => json(metadata(url, url.endsWith('/merge_requests/7') && ++reads > 1 ? {...mr, source_project_id:43} : mr)));
  await assert.rejects(refs.resolve(gl), /changed during discovery/);
});

test('rejects invalid scopes and page values before contacting any provider', async t => {
  setup(t);
  for (const args of [{...gl, host:'https://evil.example'}, {...gl, host:host + '/path'}, {...gh, host},
    {...gh, repository:'../board'}, {...gh, page:101}, {...gh, provider:'other'}])
    await assert.rejects(refs.list(args), /Invalid/);
  await assert.rejects(refs.resolve({...gl, number:'7'}), /Invalid/);
});

test('rejects oversized responses and revoked credentials', async t => {
  setup(t, () => json([], {'content-length':'5000000'}));
  await assert.rejects(refs.list(gh), /size limit/);
  setup(t, () => {
    global.KiCadGitHubReviewApi.authorizationHeaders = async () => ({});
    return json([pull]);
  });
  await assert.rejects(refs.list(gh), /permission changed/);
});

test('GitLab open MR list works in the website session without a token',async t=>{
 setup(t,null,'');
 const gitlab={response:async url=>{
  assert.equal(url,host+'/api/v4/projects/team%2Flab%2Fboard/merge_requests?state=opened&scope=all&order_by=updated_at&sort=desc&per_page=25&page=1');
  return {bytes:new TextEncoder().encode(JSON.stringify([mr])),link:'',next:''};
 }};
 const result=await refs.list(gl,{gitlab});
 assert.equal(result.items[0].number,7);
});
