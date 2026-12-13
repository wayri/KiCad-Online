/* Worker-only metadata lookup. The dispatcher checks the viewer and repository. */
((root) => {
  'use strict';
  const validRepository = (value, provider) => root.KiCadBrowserData.validRepository(value, provider);
  const validNumber = n => Number.isSafeInteger(n) && n > 0 && n <= 999999999;
  const sha = value => typeof value === 'string' && /^[0-9a-f]{40}$/i.test(value);
  const text = value => typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 500) : '';

  async function scope({provider = 'github', repository, host}) {
    if (!validRepository(repository, provider) || repository.length > 300) throw Error('Invalid review repository.');
    const lab = provider === 'gitlab';
    host ??= lab ? 'https://gitlab.com' : 'https://github.com';
    if (lab ? root.KiCadGitLabHosts.normalize(host) !== host || !await root.KiCadGitLabHosts.allowed(host) :
        host !== 'https://github.com') throw Error('Invalid or unapproved review host.');
    const endpoint = lab ? host + '/api/v4/projects/' + encodeURIComponent(repository) + '/merge_requests' :
      'https://api.github.com/repos/' + repository + '/pulls';
    return {repository, host, lab, endpoint};
  }

  function summary({lab, repository, host}, row) {
    const number = lab ? row?.iid : row?.number;
    if (!validNumber(number) || row.state !== (lab ? 'opened' : 'open') || !text(row.title))
      throw Error('Review is closed or its metadata is unavailable. Refresh the list.');
    return {number, title:text(row.title), draft:row.draft === true || row.work_in_progress === true,
      sourceBranch:text(lab ? row.source_branch : row.head?.ref),
      targetBranch:text(lab ? row.target_branch : row.base?.ref),
      url:host + '/' + repository + (lab ? '/-/merge_requests/' : '/pull/') + number};
  }

  // Never follow links supplied in provider metadata or forward browser cookies.
  async function connection({lab, host}) {
    const auth = () => lab ? root.KiCadGitLabReviewApi.authorizationHeaders(host) :
      root.KiCadGitHubReviewApi.authorizationHeaders();
    const {Authorization} = await auth();
    const check = async () => {
      await root.KiCadManagedPolicy?.assertNetwork();
      if ((lab && !await root.KiCadGitLabHosts.allowed(host)) || (await auth()).Authorization !== Authorization)
        throw Error('Review account or server permission changed. Refresh and try again.');
    };
    async function read(url, limit = 4 * 1024 * 1024) {
      await check();
      const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 30000);
      try {
        const headers = {Accept:lab ? 'application/json' : 'application/vnd.github+json'};
        if (Authorization) headers.Authorization = Authorization;
        const response = await root.fetch(url, {method:'GET', headers, credentials:'omit', cache:'no-store',
          redirect:'error', signal:controller.signal});
        if (!response.ok) throw Object.assign(Error('Review lookup returned HTTP ' + response.status +
          '. Check repository and account access.'), {status:response.status});
        if (Number(response.headers.get('content-length')) > limit) throw Error('Review response exceeds its size limit.');
        const reader = response.body.getReader(), chunks = [];
        let length = 0;
        try {
          while (true) {
            const {done, value} = await reader.read();
            if (done) break;
            length += value.length;
            if (length > limit) { await reader.cancel(); throw Error('Review response exceeds its size limit.'); }
            chunks.push(value);
          }
        } finally { reader.releaseLock(); }
        await check();
        const bytes = new Uint8Array(length);
        let offset = 0;
        for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
        return {bytes, next:response.headers.get('x-next-page') || '',
          link:/rel="next"/.test(response.headers.get('link') || '') ? '<next>; rel="next"' : ''};
      } finally { clearTimeout(timer); controller.abort(); }
    }
    return {read, authenticated:Boolean(Authorization)};
  }

  const decode = result => JSON.parse(new TextDecoder().decode(result.bytes));
  async function list(message, {githubSessionRead, gitlab} = {}) {
    const {page = 1} = message;
    if (!validNumber(page) || page > 100) throw Error('Invalid review page.');
    const context = await scope(message), {repository, lab, endpoint} = context;
    const api = await connection(context);
    const query = lab ? 'state=opened&scope=all&order_by=updated_at&sort=desc' : 'state=open&sort=updated&direction=desc';
    let result;
    const url=endpoint + '?' + query + '&per_page=25&page=' + page;
    try {
      if(lab&&gitlab&&!api.authenticated)result=await gitlab.response(url);
      if(!result)result=await api.read(url);
    }
    catch (error) {
      if (lab || !githubSessionRead || page !== 1 || ![401,403,404,429].includes(error.status)) throw error;
      const session = await githubSessionRead(repository, 'HEAD', 'pulls');
      if (!session) throw error;
      return {repository, items:session.pulls.map(row => ({...row, sourceBranch:'', targetBranch:'', draft:false})),
        nextPage:null, warnings:session.warnings};
    }
    const rows = decode(result);
    if (!Array.isArray(rows) || rows.length > 25) throw Error('Invalid review listing.');
    const more = Boolean(result.next || result.link);
    return {repository, items:rows.map(row => summary(context, row)), nextPage:more && page < 100 ? page + 1 : null,
      warnings:more && page === 100 ? ['Review listing stopped at 2,500 entries.'] : []};
  }

  async function githubReview(context, number, githubFiles) {
    const {repository} = context;
    const reader = await root.KiCadGitHubReviewApi.createPullReader(repository, number);
    const pull = await reader.read('pull'), item = summary(context, pull);
    const baseTip = pull.base?.sha, head = pull.head?.sha, headRepository = pull.head?.repo?.full_name;
    if (item.number !== number || pull.base?.repo?.full_name?.toLowerCase() !== repository.toLowerCase() ||
        !validRepository(headRepository) || !sha(baseTip) || !sha(head))
      throw Error('Cannot verify the pull request target, source repository or revisions.');
    if (!reader.authenticated && (pull.base.repo.private !== false || pull.head.repo.private !== false))
      throw Error('Sign in with access to both repositories to compare this pull request.');
    const comparison = await reader.read('compare', {base:baseTip, head});
    const base = comparison.merge_base_commit?.sha;
    if (!sha(base) || comparison.base_commit?.sha !== baseTip ||
        (comparison.head_commit && comparison.head_commit.sha !== head))
      throw Error('GitHub did not confirm the pinned merge base and revisions.');
    const files = await githubFiles(repository, number, pull.changed_files, head, baseTip);
    return {...item, repository, headRepository, base, head, baseTip, files, warnings:[]};
  }

  async function gitlabReview(context, number, gitlab) {
    const {repository, host, endpoint} = context, api = await connection(context);
    let item;
    // Reuse the provider's pinned tree comparison, including source-project ID
    // resolution, pagination and the final check against moving revisions.
    const sessionRead = async (url, limit) => {
      const target = new URL(url);
      if (target.origin !== host || (url !== endpoint + '/' + number &&
          !/^\/api\/v4\/projects\/(?:[1-9]\d*|[^/]+\/repository\/tree)$/.test(target.pathname)))
        throw Error('Unexpected GitLab review metadata endpoint.');
      const result = !api.authenticated && gitlab ? await gitlab.response(url, limit) : await api.read(url, limit);
      if (url === endpoint + '/' + number && result) {
        const row = decode(result);
        item = summary(context, row);
        if (row.sha && row.sha !== row.diff_refs?.head_sha) throw Error('GitLab is preparing the new revision. Refresh the review.');
      }
      return result;
    };
    const provider = root.KiCadGitLabProvider.forHost(host, {foregroundOnly:true, sessionRead});
    const result = await provider.mergeRequest(repository, number);
    return {...item, repository, ...result};
  }

  async function resolve(message, {githubFiles, gitlab, githubSessionRead} = {}) {
    if (!validNumber(message.number)) throw Error('Invalid review number.');
    const context = await scope(message);
    if(context.lab)return gitlabReview(context,message.number,gitlab);
    const {repository}=context, {number}=message;
    if(githubSessionRead){
      const session=await githubSessionRead(repository,'HEAD','pull',String(number)).catch(error=>{
        if(error.code==='MANAGED_POLICY'||error.name==='AbortError')throw error;
        return null;
      });
      if(session?.comparison&&session.headRepository===repository&&session.pullNumber===number){
        const {base,head,baseTip,paths}=session.comparison;
        const files=paths.filter(file=>root.KiCadBrowserData.validPath(file)).map(file=>({file,oldFile:file,status:'modified'}));
        if(files.length)return {repository,headRepository:repository,number,base,head,baseTip,files,
          title:'Pull request #'+number,sourceBranch:session.headRef,targetBranch:'',url:session.url,
          warnings:['Showing drawings visible in the GitHub files view.']};
      }
    }
    return githubReview(context,number,githubFiles);
  }

  root.KiCadReviewRefs = {list, resolve};
  if (typeof module === 'object' && module.exports) module.exports = root.KiCadReviewRefs;
})(globalThis);
