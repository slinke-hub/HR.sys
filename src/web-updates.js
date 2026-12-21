// Included only in the hosted web build. Each tab decides independently
// when it can safely move to the already installed release.
(() => {
    const current = document.querySelector('meta[name="hr-release"]')?.content;
    if (!current || !window.fetch) return;
    const interval = 120000, idle = 12000;
    const retryKey = 'hr.web.lastReload';
    const edits = new WeakSet();
    const online = () => !document.hidden && navigator.onLine !== false;
    let lastActivity = Date.now(), lastCheck = 0;
    let checking = false, pending = false, reloading = false, writes = 0, timer;
    const touch = () => { lastActivity = Date.now(); };
    for (const type of ['keydown','pointerdown','touchstart','wheel','submit','dragstart','paste']) {
        document.addEventListener(type, touch, {capture:true, passive:true});
    }
    const editor = 'input:not([type=hidden]),textarea,select,[contenteditable=true]';
    function edit(event) {
        touch();
        const field = event.target.closest?.(editor);
        if (field && !field.matches('[type=search]')) edits.add(field);
    }
    document.addEventListener('input', edit, true);
    document.addEventListener('change', edit, true);
    const visible = node => node?.isConnected && node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden';
    function busy() {
        if (writes || Date.now()-lastActivity < idle || document.activeElement?.matches(editor)) return true;
        if (location.hash.match(/access_token|refresh_token|type=recovery/i) ||
            new URLSearchParams(location.search).has('code')) return true;
        if (document.querySelector('dialog[open],#peStatus,.pr-review,#taskSidePanel.active')) return true;
        const blockers = '.modal,[role=dialog],[aria-busy=true],.workspace-loading,video[src],.modal-overlay';
        if ([...document.querySelectorAll(blockers)].some(visible)) return true;
        for (const el of document.querySelectorAll(editor)) {
            if (edits.has(el) && (visible(el) || el.files?.length)) return true;
        }
        return false;
    }

    // Start before Supabase is initialized. Count writes and uploads without
    // inspecting, copying or storing request bodies or credentials.
    const request = window.fetch.bind(window);
    window.fetch = function(input, options) {
        const method = String(options?.method || input?.method || 'GET').toUpperCase();
        if (method === 'GET' || method === 'HEAD') return request(input, options);
        writes++;
        const finish = () => { writes--; };
        try { return request(input, options).finally(finish); }
        catch (error) { finish(); throw error; }
    };

    function releaseOf(worker) {
        return new Promise(resolve => {
            const channel = new MessageChannel();
            const finish = value => {
                clearTimeout(timeout);
                channel.port1.close();
                resolve(value);
            };
            const timeout = setTimeout(() => finish(null), 1800);
            channel.port1.onmessage = e => finish(e.data);
            try { worker.postMessage({type:'HR_RELEASE'}, [channel.port2]); }
            catch { finish(null); }
        });
    }

    async function prepared(release,signal) {
        const service = navigator.serviceWorker;
        const worker = service?.controller;
        if (!worker) {
            // Private browsing and unsupported browsers can still update.
            const page = await request('/index.html', {cache:'no-store',signal});
            return page.ok && !page.redirected && (await page.text()).includes('name="hr-release" content="' + release + '"');
        }
        if (await releaseOf(worker) === release) return service.controller === worker;
        const registration = await service.getRegistration();
        if (registration && !registration.installing) await registration.update();
        // The new worker takes control only after its shell is cached.
        return false;
    }

    function apply(release) {
        if (!online() || busy()) { pending = true; return; }
        // A stale intermediary or a partial rollout must not cause a reload loop.
        try {
            const previous = JSON.parse(sessionStorage.getItem(retryKey) || 'null');
            if (previous && Date.now()-previous.at < (previous.to===release ? 300000 : 30000)) return;
            sessionStorage.setItem(retryKey, JSON.stringify({to:release, at:Date.now()}));
        } catch { return; }
        reloading = true;
        location.reload();
    }

    function retry() {
        clearTimeout(timer);
        if (pending && online() && !reloading) timer = setTimeout(() => {
            if (busy()) retry();
            else check(true);
        }, 5000);
    }
    async function check(force=false) {
        if (checking || reloading || !online() || (!force && Date.now()-lastCheck<10000)) return;
        checking = true;
        pending = false;
        lastCheck = Date.now();
        const abort = new AbortController();
        const timeout = setTimeout(() => abort.abort(), 15000);
        try {
            const response = await request('/release.json', {cache:'no-store', signal:abort.signal});
            if (!response.ok || response.redirected) return;
            const {release} = await response.json();
            if (typeof release !== 'string' || !/^[a-f0-9]{24}$/.test(release) || release === current) return;
            if (await prepared(release,abort.signal)) apply(release);
        } catch {
            // Keep working on the current release. Retry on resume or next poll.
        } finally {
            clearTimeout(timeout);
            checking = false;
            retry();
        }
    }
    const resume = () => check(pending);
    window.addEventListener('online', () => check(true));
    window.addEventListener('pageshow', event => check(event.persisted));
    window.addEventListener('focus', resume);
    document.addEventListener('visibilitychange', resume);
    navigator.serviceWorker?.addEventListener('controllerchange', () => {
        if (checking) { pending = true; retry(); }
        else check(true);
    });
    setInterval(resume, interval);
    window.addEventListener('load', resume, {once:true});
})();
