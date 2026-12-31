/* eslint-disable no-redeclare, no-global-assign */
/* exported db */
// Runtime target is selected only from a validated, explicit environment config.
const PRODUCTION_SUPABASE_URL = 'https://bbbetcdioiaozdjkvwxu.supabase.co';
const PRODUCTION_SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJiYmV0Y2Rpb2lhb3pkamt2d3h1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODYwMTM0NjQsImV4cCI6MjEwMTU4OTQ2NH0.GhV7HsGnAXA8Zb_IV3hxhwI9qmbM3qhcuWRMSXKUNcw';
const runtimeConfig = window.HR_RUNTIME_CONFIG;
const runtimeResolution = typeof window.hrResolveSupabaseRuntimeConfig === 'function'
    ? window.hrResolveSupabaseRuntimeConfig(runtimeConfig, {
        allowedModes: ['production', 'staging'],
        production: { projectRef: 'bbbetcdioiaozdjkvwxu', supabaseUrl: PRODUCTION_SUPABASE_URL, anonKey: PRODUCTION_SUPABASE_ANON_KEY },
        staging: { projectRef: 'jcfyyxsuspukcmybyhjj', supabaseUrl: 'https://jcfyyxsuspukcmybyhjj.supabase.co' }
    })
    : { valid: false, mode: null, supabaseUrl: null, anonKey: null, error: 'Runtime configuration validator is unavailable.' };
const runtimeMode = runtimeResolution.mode;
const SUPABASE_URL = runtimeResolution.valid ? runtimeResolution.supabaseUrl : null;
const SUPABASE_ANON_KEY = runtimeResolution.valid ? runtimeResolution.anonKey : null;
window.hrRuntimeMode = runtimeMode || 'unconfigured';
window.hrRuntimeConfigError = runtimeResolution.valid ? null : runtimeResolution.error;

function renderRuntimeIndicator() {
    if (typeof document === 'undefined' || !document.body) return;
    const existing = document.getElementById('hrRuntimeIndicator');
    existing?.remove();
    const indicator = document.createElement('div');
    indicator.id = 'hrRuntimeIndicator';
    indicator.className = window.hrRuntimeConfigError ? 'hr-runtime-indicator is-error' : 'hr-runtime-indicator';
    indicator.setAttribute('role', 'status');
    if (window.hrRuntimeConfigError) {
        indicator.textContent = `HR.sys CONFIGURATION ERROR: ${window.hrRuntimeConfigError}`;
    } else if (runtimeMode === 'staging') {
        // Keep the full label available to assistive technology while allowing
        // narrow screens to use the compact, unmistakable STAGING label.
        indicator.setAttribute('aria-label', 'STAGING · HR.sys Security Staging');
        indicator.innerHTML = '<span class="hr-runtime-indicator-full">STAGING · HR.sys Security Staging</span><span class="hr-runtime-indicator-short" aria-hidden="true">STAGING</span>';
    }
    if (indicator.textContent) document.body.appendChild(indicator);
}
renderRuntimeIndicator();

const SUPABASE_REQUEST_TIMEOUT_MS = 10000;
const SUPABASE_STORAGE_REQUEST_TIMEOUT_MS = 120000;
const SUPABASE_CONNECTIVITY_TIMEOUT_MS = 1800;
let supabaseNetworkAvailable = true;
let supabaseNetworkFailureAt = 0;

function getRiyadhDateISO(value = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Riyadh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
    }).formatToParts(value);
    const dateParts = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
}

function createSupabaseNetworkError(message = 'Supabase is temporarily unreachable.') {
    const error = new Error(message);
    error.name = 'SupabaseNetworkError';
    error.isNetworkError = true;
    return error;
}

function isSupabaseNetworkError(error) {
    const name = String(error?.name || '').toLowerCase();
    const message = String(error?.message || error || '').toLowerCase();
    return error?.isNetworkError === true
        || name.includes('retryablefetch')
        || name.includes('network')
        || message.includes('timed out')
        || message.includes('failed to fetch')
        || message.includes('network request failed');
}

function fetchSupabaseWithTimeout(input, init = {}) {
    const controller = new AbortController();
    const requestUrl = typeof input === 'string' ? input : input?.url || '';
    let isStorageRequest = false;
    try {
        isStorageRequest = new URL(requestUrl, SUPABASE_URL).pathname.startsWith('/storage/v1/object/');
    } catch (_) {
        isStorageRequest = false;
    }
    const timeoutMs = isStorageRequest ? SUPABASE_STORAGE_REQUEST_TIMEOUT_MS : SUPABASE_REQUEST_TIMEOUT_MS;
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    const upstreamSignal = init.signal;
    const abortFromUpstream = () => controller.abort(upstreamSignal.reason);
    if (upstreamSignal) {
        if (upstreamSignal.aborted) abortFromUpstream();
        else upstreamSignal.addEventListener('abort', abortFromUpstream, { once: true });
    }
    return fetch(input, { ...init, signal: controller.signal })
        .then(response => {
            supabaseNetworkAvailable = true;
            return response;
        })
        .catch(error => {
            supabaseNetworkAvailable = false;
            supabaseNetworkFailureAt = Date.now();
            if (error?.name === 'AbortError') throw createSupabaseNetworkError('Supabase request timed out.');
            throw error;
        })
        .finally(() => {
            clearTimeout(timeoutId);
            upstreamSignal?.removeEventListener('abort', abortFromUpstream);
        });
}

async function probeSupabaseConnectivity() {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        supabaseNetworkAvailable = false;
        supabaseNetworkFailureAt = Date.now();
        return false;
    }
    if (!supabaseNetworkAvailable && Date.now() - supabaseNetworkFailureAt < SUPABASE_CONNECTIVITY_TIMEOUT_MS) return false;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), SUPABASE_CONNECTIVITY_TIMEOUT_MS);
    try {
        // A public Auth settings probe avoids starting an Auth request that
        // would otherwise emit an SDK timeout stack trace when the project is
        // down. The REST root rejects HEAD requests with 401 even when the
        // project is healthy, so it is not a useful connectivity signal.
        const response = await fetch(`${SUPABASE_URL}/auth/v1/settings`, {
            method: 'GET',
            mode: 'cors',
            headers: { apikey: SUPABASE_ANON_KEY },
            signal: controller.signal
        });
        if (!response.ok && response.status >= 500) throw new Error(`Supabase unavailable (${response.status})`);
        supabaseNetworkAvailable = true;
        supabaseNetworkFailureAt = 0;
        return true;
    } catch (_) {
        supabaseNetworkAvailable = false;
        supabaseNetworkFailureAt = Date.now();
        return false;
    } finally {
        clearTimeout(timeoutId);
    }
}

function withSupabaseTimeout(promise, fallback, timeoutMs = SUPABASE_REQUEST_TIMEOUT_MS) {
    let timeoutId;
    const timeout = new Promise(resolve => {
        timeoutId = setTimeout(() => resolve(fallback), timeoutMs);
    });
    // Supabase query builders are thenable objects rather than native
    // Promises, so normalize them before attaching catch/finally handlers.
    const guardedPromise = Promise.resolve(promise).catch(() => fallback);
    return Promise.race([guardedPromise.finally(() => clearTimeout(timeoutId)), timeout]);
}

function toAuthSessionDto(session, state = null) {
    const accessToken = session?.access_token || null;
    const expiresAt = Number.isFinite(Number(session?.expires_at)) ? Number(session.expires_at) : null;
    const resolvedState = state || (session?.user ? 'SIGNED_IN' : 'SIGNED_OUT');
    return {
        state: resolvedState,
        userId: session?.user?.id || null,
        accessToken,
        expiresAt,
        refreshable: Boolean(session?.refresh_token && session?.user)
    };
}

function authErrorMessage(error, fallback = 'Authentication request failed.') {
    if (isSupabaseNetworkError(error)) return 'Unable to reach the authentication service. Please try again.';
    return error?.message || fallback;
}

// Initialize the Supabase client
// This uses the global supabase object loaded via the CDN in index.html
let supabaseClient = null;
const PRIVATE_STORAGE_BUCKETS = new Set([
    'task-attachments',
    'contract-documents',
    'crm-deal-files',
    'hr-documents'
]);
const MAX_STORAGE_UPLOAD_BYTES = 25 * 1024 * 1024;
const ALLOWED_STORAGE_MIME_TYPES = new Set([
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'text/plain',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
]);
const CRM_PRESENTATION_MIME_TYPES = new Set([
    'application/pdf',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'image/jpeg'
]);
const signedStorageUrlCache = new Map();
const isMissingRpcError = error => {
    const code = String(error?.code || '');
    const message = String(error?.message || error || '').toLowerCase();
    return error?.status === 404 || code === '42883' || code === 'PGRST202'
        || message.includes('function') && message.includes('does not exist');
};

function createStorageReference(bucket, path) {
    return `storage://${bucket}/${String(path || '').replace(/^\/+/, '')}`;
}

function parseStorageReference(value) {
    const raw = String(value || '').trim();
    const directMatch = raw.match(/^storage:\/\/([^/]+)\/(.+)$/);
    if (directMatch) return { bucket: directMatch[1], path: directMatch[2] };
    try {
        const parsed = new URL(raw);
        const marker = '/storage/v1/object/public/';
        const markerIndex = parsed.pathname.indexOf(marker);
        if (markerIndex < 0) return null;
        const remainder = decodeURIComponent(parsed.pathname.slice(markerIndex + marker.length));
        const separator = remainder.indexOf('/');
        if (separator < 1) return null;
        return { bucket: remainder.slice(0, separator), path: remainder.slice(separator + 1) };
    } catch (_) {
        return null;
    }
}

function getStorageUploadMimeType(file) {
    const type = String(file?.type || '').trim().toLowerCase();
    if (type && type !== 'application/octet-stream') return type;
    const extension = String(file?.name || '').match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() || '';
    return ({
        pdf: 'application/pdf',
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        xls: 'application/vnd.ms-excel',
        xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    })[extension] || type;
}

function validateStorageUploadFile(file, label = 'Attachment', additionalAllowedMimeTypes = []) {
    if (!file) return new Error(`${label} is required.`);
    const size = Number(file.size);
    if (Number.isFinite(size) && (size < 0 || size > MAX_STORAGE_UPLOAD_BYTES)) {
        return new Error(`${label} exceeds the 25 MB limit.`);
    }
    const name = String(file.name || '').trim();
    if (/\.(exe|com|bat|cmd|scr|js|vbs|ps1|sh|dll)(\.|$)/i.test(name)) {
        return new Error('Executable attachments are not allowed.');
    }
    const type = getStorageUploadMimeType(file);
    if (type && !ALLOWED_STORAGE_MIME_TYPES.has(type) && !additionalAllowedMimeTypes.includes(type)) {
        return new Error('This file type is not allowed.');
    }
    return null;
}

const CRM_RESUMABLE_UPLOAD_CHUNK_BYTES = 6 * 1024 * 1024;
const CRM_RESUMABLE_UPLOAD_RETRY_DELAYS_MS = [0, 1000, 3000, 7000, 15000];
const CRM_PRESENTATION_PARALLEL_UPLOADS = 2;

function encodeTusMetadataValue(value) {
    const bytes = new TextEncoder().encode(String(value ?? ''));
    let binary = '';
    bytes.forEach(byte => { binary += String.fromCharCode(byte); });
    return btoa(binary);
}

function getSupabaseStorageUploadUrl() {
    const projectUrl = new URL(SUPABASE_URL);
    const directStorageMatch = projectUrl.hostname.match(/^([a-z0-9-]+)\.supabase\.co$/i);
    if (directStorageMatch) projectUrl.hostname = `${directStorageMatch[1]}.storage.supabase.co`;
    projectUrl.pathname = '/storage/v1/upload/resumable';
    projectUrl.search = '';
    return projectUrl.toString();
}

async function fetchTusRequest(url, init = {}) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), SUPABASE_STORAGE_REQUEST_TIMEOUT_MS);
    try {
        return await fetch(url, { ...init, signal: controller.signal });
    } catch (error) {
        if (error?.name === 'AbortError') throw createSupabaseNetworkError('The file upload timed out. Check your connection and try again.');
        throw error;
    } finally {
        clearTimeout(timeoutId);
    }
}

async function getTusUploadOffset(uploadUrl, headers) {
    const response = await fetchTusRequest(uploadUrl, {
        method: 'HEAD',
        headers: { ...headers, 'Tus-Resumable': '1.0.0' }
    });
    if (!response.ok) {
        const details = await response.text().catch(() => '');
        throw new Error(details || `Unable to resume the file upload (HTTP ${response.status}).`);
    }
    const offset = Number(response.headers.get('Upload-Offset'));
    if (!Number.isFinite(offset) || offset < 0) throw new Error('The file upload server returned an invalid resume position.');
    return offset;
}

async function uploadCrmPresentationFileResumable(bucket, path, file, contentType, onProgress) {
    const { data: authData, error: authError } = await supabaseClient.auth.getSession();
    if (authError) throw authError;
    const accessToken = authData?.session?.access_token;
    if (!accessToken) throw new Error('Your session expired. Sign in again and retry the upload.');

    const headers = {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${accessToken}`,
        'x-upsert': 'false'
    };
    const metadata = [
        ['bucketName', bucket],
        ['objectName', path],
        ['contentType', contentType],
        ['cacheControl', '3600']
    ].map(([key, value]) => `${key} ${encodeTusMetadataValue(value)}`).join(',');
    const createResponse = await fetchTusRequest(getSupabaseStorageUploadUrl(), {
        method: 'POST',
        headers: {
            ...headers,
            'Tus-Resumable': '1.0.0',
            'Upload-Length': String(file.size),
            'Upload-Metadata': metadata
        }
    });
    if (!createResponse.ok) {
        const details = await createResponse.text().catch(() => '');
        throw new Error(details || `Unable to start the file upload (HTTP ${createResponse.status}).`);
    }
    const uploadLocation = createResponse.headers.get('Location');
    if (!uploadLocation) throw new Error('The file upload server did not return an upload location.');
    const uploadUrl = new URL(uploadLocation, getSupabaseStorageUploadUrl()).toString();

    let offset = 0;
    let retryIndex = 0;
    while (offset < file.size) {
        const chunkEnd = Math.min(offset + CRM_RESUMABLE_UPLOAD_CHUNK_BYTES, file.size);
        try {
            const response = await fetchTusRequest(uploadUrl, {
                method: 'PATCH',
                headers: {
                    ...headers,
                    'Tus-Resumable': '1.0.0',
                    'Upload-Offset': String(offset),
                    'Content-Type': 'application/offset+octet-stream'
                },
                body: file.slice(offset, chunkEnd)
            });
            if (!response.ok) {
                const details = await response.text().catch(() => '');
                throw new Error(details || `File upload failed (HTTP ${response.status}).`);
            }
            const nextOffset = Number(response.headers.get('Upload-Offset'));
            if (!Number.isFinite(nextOffset) || nextOffset <= offset || nextOffset > file.size) {
                throw new Error('The file upload server returned an invalid progress position.');
            }
            offset = nextOffset;
            retryIndex = 0;
            onProgress?.(offset, file.size);
        } catch (error) {
            if (retryIndex >= CRM_RESUMABLE_UPLOAD_RETRY_DELAYS_MS.length - 1) throw error;
            const delay = CRM_RESUMABLE_UPLOAD_RETRY_DELAYS_MS[++retryIndex];
            if (delay) await new Promise(resolve => setTimeout(resolve, delay));
            // A chunk can reach Storage even when its response is lost. Ask the
            // TUS server for the authoritative offset before retrying it.
            offset = await getTusUploadOffset(uploadUrl, headers);
            if (offset > file.size) throw new Error('The file upload server returned an invalid resume position.');
            onProgress?.(offset, file.size);
        }
    }

    return createStorageReference(bucket, path);
}

async function uploadCrmPresentationFile(bucket, path, file, contentType, onProgress) {
    // TUS adds a session-creation round trip before transferring bytes. For
    // small attachments, the Storage SDK's single request is faster; larger
    // files retain resumable uploads and their retry behavior.
    if (Number(file.size) <= CRM_RESUMABLE_UPLOAD_CHUNK_BYTES) {
        const { error } = await supabaseClient.storage.from(bucket).upload(path, file, {
            contentType,
            cacheControl: '3600',
            upsert: false
        });
        if (error) throw error;
        onProgress?.(Number(file.size) || 0, Number(file.size) || 0);
        return createStorageReference(bucket, path);
    }
    return uploadCrmPresentationFileResumable(bucket, path, file, contentType, onProgress);
}

if (window.hrRuntimeConfigError) {
    console.error(window.hrRuntimeConfigError);
} else if (SUPABASE_URL && SUPABASE_ANON_KEY) {
    supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        global: { fetch: fetchSupabaseWithTimeout },
        db: { timeout: SUPABASE_REQUEST_TIMEOUT_MS, retry: false },
        realtime: { params: { eventsPerSecond: 10 } }
    });
    window.supabaseClient = supabaseClient;
    console.log("Supabase client initialized successfully.");
} else {
    console.error("Supabase runtime configuration is invalid; data access is disabled.");
}

function applyI18nGetters(obj) {
    if (!obj) return obj;
    const origFullName = obj.full_name_en || obj.full_name;
    const origJobTitle = obj.job_title_en || obj.job_title;
    
    if (origFullName !== undefined) {
        obj.full_name_en = origFullName;
        Object.defineProperty(obj, 'full_name', {
            get: function() { return (window.currentLang === 'ar' && this.display_name_ar) ? this.display_name_ar : origFullName; },
            enumerable: true,
            configurable: true
        });
    }
    if (origJobTitle !== undefined) {
        obj.job_title_en = origJobTitle;
        Object.defineProperty(obj, 'job_title', {
            get: function() { return (window.currentLang === 'ar' && this.job_title_ar) ? this.job_title_ar : origJobTitle; },
            enumerable: true,
            configurable: true
        });
    }
    
    const origName = obj.name;
    if (origName !== undefined && obj.name_ar !== undefined) {
        Object.defineProperty(obj, 'name', {
            get: function() { return (window.currentLang === 'ar' && this.name_ar) ? this.name_ar : origName; },
            enumerable: true
        });
    }
    return obj;
}

function normalizeMarketingAccount(value) {
    if (value === 'Party') return 'Muqam.party';
    if (value === 'Main') return 'Muqamsa';
    return value || null;
}

// Global DB helper functions for the prototype
let appCache = {
    profiles: { data: null, time: 0 },
    departments: { data: null, time: 0 },
    departmentsAll: { data: null, time: 0 },
    jobTitles: { data: null, time: 0 }
};
const CACHE_TTL = 60000; // 60 seconds
const db = {

    async resolveStorageReference(value, expiresIn = 300) {
        if (!supabaseClient || !value) return value || '';
        const reference = parseStorageReference(value);
        if (!reference || !PRIVATE_STORAGE_BUCKETS.has(reference.bucket)) return value;
        const safeExpiresIn = Math.min(Math.max(Number(expiresIn) || 300, 60), 300);
        const cacheKey = `${reference.bucket}/${reference.path}`;
        const cached = signedStorageUrlCache.get(cacheKey);
        if (cached?.expiresAt > Date.now() + 60000) return cached.url;
        const { data, error } = await supabaseClient.functions.invoke('file-signed-url', {
            body: { bucket: reference.bucket, path: reference.path, expiresIn: safeExpiresIn }
        });
        if (error || !data?.signedUrl) {
            console.warn(`Unable to create a signed URL for ${reference.bucket}.`, error?.message || error || 'Unknown error');
            return '';
        }
        const signedUrl = data.signedUrl;
        signedStorageUrlCache.set(cacheKey, {
            url: signedUrl,
            expiresAt: Date.now() + Math.max(60, Math.min(Number(data.expiresIn) || safeExpiresIn, 300) - 60) * 1000
        });
        return signedUrl;
    },

    async resolveStorageReferences(values, expiresIn = 300) {
        return Promise.all((values || []).map(value => this.resolveStorageReference(value, expiresIn)));
    },


    // Translation API
    async fetchSystemTranslations() {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient.from('system_translations').select('*');
            if (error) throw error;
            return (Array.isArray(data) ? data.map(applyI18nGetters) : applyI18nGetters(data));
        } catch (error) {
            const message = String(error?.message || error || '').toLowerCase();
            if (!message.includes('supabase') && !message.includes('fetch') && !message.includes('timeout')) {
                console.error("Error fetching system translations:", error);
            }
            return [];
        }
    },
    async saveSystemTranslation(key, transEn, transAr) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const { data, error } = await supabaseClient
                .from('system_translations')
                .upsert({ trans_key: key, trans_en: transEn, trans_ar: transAr, updated_at: new Date().toISOString() })
                .select();
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error("Error saving system translation:", error);
            return { success: false, error };
        }
    },
    async saveSystemTranslationsBatch(translationsArray) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const { data, error } = await supabaseClient
                .from('system_translations')
                .upsert(translationsArray.map(t => ({...t, updated_at: new Date().toISOString()})))
                .select();
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error("Error saving system translations batch:", error);
            return { success: false, error };
        }
    },
    async deleteSystemTranslation(key) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const { error } = await supabaseClient
                .from('system_translations')
                .delete()
                .eq('trans_key', key);
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("Error deleting system translation:", error);
            return { success: false, error };
        }
    },
    subscribeToTranslations(callback) {
        if (!supabaseClient || !supabaseNetworkAvailable || (typeof navigator !== 'undefined' && navigator.onLine === false)) return null;
        const channel = supabaseClient.channel('system_translations_changes')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'system_translations' }, payload => {
                callback(payload);
            })
            .subscribe();
        return channel;
    },

    // User Management API
    async updateUserProfile(userId, updates) {
        if (!supabaseClient) return null;
        try {
            const { error } = await supabaseClient
                .from('profiles')
                .update(updates)
                .eq('id', userId);
            if (error) throw error;
            return { success: true, data: null };
        } catch (error) {
            console.error("Error updating user profile:", { message: error?.message, code: error?.code, details: error?.details, hint: error?.hint, status: error?.status });
            return { success: false, error };
        }
    },
    async employeeHandoff(userId, snapshot = null, tasksTo = null, dealsTo = null) {
        const { data, error } = await supabaseClient.rpc('admin_employee_handoff', {
            p_employee: userId, p_snapshot: snapshot, p_tasks_to: tasksTo, p_deals_to: dealsTo
        });
        if (error) throw error;
        return data;
    },
    async removeEmployee(userId, snapshot = null, tasksTo = null, dealsTo = null) {
        const { data, error } = await supabaseClient.rpc('admin_remove_employee', {
            p_employee: userId, p_snapshot: snapshot, p_tasks_to: tasksTo, p_deals_to: dealsTo
        });
        if (error) throw error;
        return data;
    },

    async incrementPasswordChangeCount(userId) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            // First get the current count
            const { data: profile, error: fetchError } = await supabaseClient
                .from('profiles')
                .select('password_changes_count')
                .eq('id', userId)
                .single();
            
            if (fetchError) throw fetchError;
            
            const currentCount = profile?.password_changes_count || 0;
            
            const { error: updateError } = await supabaseClient
                .from('profiles')
                .update({ password_changes_count: currentCount + 1 })
                .eq('id', userId);
                
            if (updateError) throw updateError;
            return { success: true };
        } catch (error) {
            console.error("incrementPasswordChangeCount Error:", error);
            return { success: false, error };
        }
    },
    async getUserLoginEmail(userId) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const { data, error } = await supabaseClient.rpc('admin_get_user_email', { target_user_id: userId });
            if (error) throw error;
            return { success: true, data: data || '' };
        } catch (error) {
            console.error('Error loading user login email:', error);
            return { success: false, error };
        }
    },
    async updateUserLoginCredentials(userId, email, password = null) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const { data, error } = await supabaseClient.rpc('admin_update_user_credentials', {
                target_user_id: userId,
                new_email: email,
                new_password: password
            });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error('Error updating user login credentials:', error);
            return { success: false, error };
        }
    },

    async resetUserPassword(userId, newPassword) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const { data, error } = await supabaseClient.rpc('admin_reset_user_password', {
                target_user_id: userId,
                new_password: newPassword
            });
            if (error) throw error;
            const success = data === true || data?.success === true || data?.reset === true;
            if (!success) throw new Error('Password reset failed');
            return { success: true, data };
        } catch (error) {
            console.error("Error resetting password:", error);
            let message = error?.message || 'Password reset failed';
            if (error?.context && typeof error.context.json === 'function') {
                try {
                    const errorBody = await error.context.json();
                    message = errorBody?.error || message;
                } catch (_) {
                    // Keep the original Functions error when no JSON body is available.
                }
            }
            return { success: false, error: new Error(message) };
        }
    },
    async syncEmployeeLoginAccounts(temporaryPassword, applyChanges = false) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const { data, error } = await supabaseClient.rpc('sync_employee_login_accounts', {
                temporary_password: temporaryPassword,
                apply_changes: applyChanges
            });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error('syncEmployeeLoginAccounts Error:', error);
            return { success: false, error };
        }
    },

    // Request API
    async fetchRequests(userObj = null) {
        if (!supabaseClient) return [];
        try {
            let query = supabaseClient.from('requests').select('*, profiles!requests_employee_id_fkey(full_name, manager_id)').order('created_at', { ascending: false });
            
            let userId = null;
            let role = null;
            if (typeof userObj === 'object' && userObj !== null) {
                userId = userObj.id;
                role = userObj.role;
            } else if (typeof userObj === 'string') {
                userId = userObj;
                role = 'EMPLOYEE';
            }

            // Only employees are hard-filtered at the DB query level to save bandwidth
            if (role === 'EMPLOYEE' && userId) {
                query = query.eq('employee_id', userId);
            }

            const { data, error } = await query;
            if (error) throw error;
            
            // Try to fetch workflow data if the new hierarchy migration is applied
            try {
                if (data && data.length > 0) {
                    const { data: workflows } = await supabaseClient
                        .from('request_approval_workflows')
                        .select('*, steps:request_approval_steps(*)');
                    
                    if (workflows && workflows.length > 0) {
                        data.forEach(req => {
                            const wf = workflows.find(w => w.source_table === 'requests' && w.source_id === req.id);
                            if (wf) {
                                // Sort steps by step_order
                                if (wf.steps) {
                                    wf.steps.sort((a, b) => a.step_order - b.step_order);
                                }
                                req.workflow = wf;
                            }
                        });
                    }
                }
            } catch (err) {
                console.warn("Workflow migration may not be applied yet:", err);
            }

            // Fallback filtering if migration hasn't enforced RLS yet
            if (role === 'MANAGER' && userId) {
                return data.filter(req => req.employee_id === userId || (req.profiles && req.profiles.manager_id === userId));
            }

            return (data || []).map(applyI18nGetters);
        } catch (error) {
            console.error("fetchRequests Error:", error);
            return [];
        }
    },

    async createRequest(employeeId, requestType, leaveType, loanAmount = null, numberOfDays = null, notes = null, startDate = null, endDate = null, loanReason = null) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase is not initialized') };
        try {
            let initialStatus = 'PENDING';
            if (requestType === 'Loan' || requestType === 'Loan Request') {
                initialStatus = 'PENDING_SUPERVISOR';
            }
            const { data, error } = await supabaseClient.from('requests').insert([{
                employee_id: employeeId,
                request_type: requestType,
                leave_type: leaveType,
                loan_amount: loanAmount,
                loan_reason: loanReason,
                number_of_days: numberOfDays,
                start_date: startDate,
                end_date: endDate,
                status: initialStatus
            }]).select();
            if (error) throw error;
            await this.flushTaskNotificationEmails();
            return { success: true, data };
        } catch (error) {
            console.error("Error creating request:", error?.message || error, error?.details || '', error?.hint || '');
            const missingAmountColumn = error?.code === 'PGRST204' && /loan_amount/i.test(error?.message || '') || /loan_amount.*(column|schema cache|does not exist)/i.test(error?.message || '');
            const missingDaysColumn = error?.code === 'PGRST204' && /number_of_days/i.test(error?.message || '') || /number_of_days.*(column|schema cache|does not exist)/i.test(error?.message || '');
            const missingReasonColumn = error?.code === 'PGRST204' && /loan_reason/i.test(error?.message || '') || /loan_reason.*(column|schema cache|does not exist)/i.test(error?.message || '');
            return {
                success: false,
                error: new Error(missingAmountColumn
                    ? 'The loan amount database migration has not been applied. Run loan_request_amount_migration.sql in Supabase, then refresh.'
                    : missingReasonColumn
                        ? 'The loan reason database migration has not been applied. Apply the latest HR.sys migration, then refresh.'
                        : missingDaysColumn
                        ? 'The leave days database migration has not been applied. Run leave_request_days_migration.sql in Supabase, then refresh.'
                        : (error?.message || 'Failed to create request'))
            };
        }
    },

    async fetchGenericRequests(employeeIds = null, { unavailable = [] } = {}) {
        if (!supabaseClient) return unavailable;
        try {
            let query = supabaseClient.from('requests').select('*').order('created_at', { ascending: false });
            const scopedIds = Array.isArray(employeeIds) ? employeeIds.filter(Boolean) : (employeeIds ? [employeeIds] : []);
            if (scopedIds.length) query = query.in('employee_id', scopedIds);
            else if (Array.isArray(employeeIds)) return [];
            const { data, error } = await query;
            if (error) throw error;
            return (data || []).map(applyI18nGetters);
        } catch (error) {
            console.error('fetchGenericRequests Error:', error);
            return unavailable;
        }
    },

    async deleteEmployeeRequest(sourceTable, sourceId) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase is not initialized') };
        try {
            const { data, error } = await supabaseClient.rpc('admin_delete_employee_request', {
                p_source_table: sourceTable,
                p_source_id: sourceId
            });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error('deleteEmployeeRequest Error:', error);
            return { success: false, error };
        }
    },

    async updateEmployeeRequest(sourceTable, sourceId, patch) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase is not initialized') };
        try {
            const { data, error } = await supabaseClient.rpc('admin_update_employee_request', {
                p_source_table: sourceTable,
                p_source_id: sourceId,
                p_patch: patch
            });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error('updateEmployeeRequest Error:', error);
            return { success: false, error };
        }
    },

    async returnApprovedRequest(sourceTable, sourceId, completedAt) {
        try {
            const { data, error } = await supabaseClient.rpc('return_approved_employee_request', {
                p_source_table: sourceTable,
                p_source_id: sourceId,
                p_completed_at: completedAt
            });
            return { success: !error && data?.status === 'PENDING', error };
        } catch (error) {
            return { success: false, error };
        }
    },

    async returnEmployeeRequestToApproval(sourceTable, sourceId, reason = null) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase is not initialized') };
        try {
            const { data, error } = await supabaseClient.rpc('admin_return_employee_request_to_approval', {
                p_source_table: sourceTable,
                p_source_id: sourceId,
                p_reason: reason
            });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error('returnEmployeeRequestToApproval Error:', error);
            return { success: false, error };
        }
    },

    async fetchEmployeeRequestApprovalCycles(sourceTable, sourceId) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase is not initialized'), data: [] };
        try {
            const { data, error } = await supabaseClient.rpc('get_employee_request_approval_cycles', {
                p_source_table: sourceTable,
                p_source_id: sourceId
            });
            if (error) throw error;
            return { success: true, data: data || [] };
        } catch (error) {
            console.error('fetchEmployeeRequestApprovalCycles Error:', error);
            return { success: false, error, data: [] };
        }
    },

    async fetchRequestApprovalWorkflows() {
        if (!supabaseClient) return [];
        try {
            const [{ data: workflows, error: workflowError }, { data: steps, error: stepsError }] = await Promise.all([
                supabaseClient.from('request_approval_workflows').select('*').order('created_at', { ascending: false }),
                supabaseClient.from('request_approval_steps').select('*').order('step_order', { ascending: true })
            ]);
            if (workflowError) throw workflowError;
            if (stepsError) throw stepsError;
            const stepsByWorkflow = (steps || []).reduce((map, step) => {
                (map[step.workflow_id] ||= []).push(step);
                return map;
            }, {});
            return (workflows || []).map(workflow => ({ ...workflow, steps: stepsByWorkflow[workflow.id] || [] }));
        } catch (error) {
            console.error('fetchRequestApprovalWorkflows Error:', error);
            return [];
        }
    },

    async fetchRequestDirectory() {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient.rpc('get_request_filter_directory');
            if (error) throw error;
            return (data || []).map(applyI18nGetters);
        } catch (error) {
            console.warn('Request directory is unavailable; using profile names without email.', error);
            const profiles = await this.fetchAllProfiles();
            return (profiles || []).map(profile => ({
                employee_id: profile.id,
                full_name: profile.full_name_en || profile.full_name || 'Unknown User',
                full_name_en: profile.full_name_en || profile.full_name || '',
                display_name_ar: profile.display_name_ar || '',
                email: profile.id === window.currentUser?.id ? (window.currentUser?.email || '') : '',
                department_id: profile.department_id || null
            }));
        }
    },

    async fetchMyRequestStatuses() {
        if (!supabaseClient) return null;
        try {
            const { data, error } = await supabaseClient.rpc('get_my_request_statuses');
            if (error) throw error;
            return (data || []).map(applyI18nGetters);
        } catch (error) {
            console.error('fetchMyRequestStatuses Error:', error);
            return null;
        }
    },

    async decideRequestApproval(sourceTable, sourceId, decision, note = null) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            if (sourceTable === 'requests') {
                const { data: req } = await supabaseClient.from('requests').select('*').eq('id', sourceId).single();
                const { data: workflow } = await supabaseClient.from('request_approval_workflows')
                    .select('id')
                    .eq('source_table', 'requests')
                    .eq('source_id', sourceId)
                    .maybeSingle();
                if (!workflow && req && (req.request_type === 'Loan' || req.request_type === 'Loan Request')) {
                    let nextStatus = req.status;
                    if (decision === 'REJECTED') {
                        nextStatus = 'REJECTED';
                    } else if (decision === 'APPROVED') {
                        if (req.status === 'PENDING_SUPERVISOR') nextStatus = 'PENDING_HR';
                        else if (req.status === 'PENDING_HR') nextStatus = 'PENDING_ACCOUNTING';
                        else if (req.status === 'PENDING_ACCOUNTING') nextStatus = 'PENDING_GM';
                        else if (req.status === 'PENDING_GM' || req.status === 'PENDING') nextStatus = 'APPROVED';
                        else nextStatus = 'APPROVED';
                    }
                    const { error } = await supabaseClient.from('requests').update({ status: nextStatus }).eq('id', sourceId);
                    if (error) throw error;
                    
                    if (nextStatus === 'APPROVED') {
                        const { data: existing } = await supabaseClient.from('employee_loans').select('id')
                            .eq('employee_id', req.employee_id)
                            .eq('requested_amount', req.loan_amount)
                            .order('created_at', { ascending: false }).limit(1);

                        if (!existing || existing.length === 0) {
                            const loanPayload = {
                                employee_id: req.employee_id,
                                requested_amount: req.loan_amount,
                                monthly_installment: req.loan_amount,
                                remaining_balance: req.loan_amount,
                                status: 'APPROVED'
                            };
                            await supabaseClient.from('employee_loans').insert([loanPayload]);
                        }
                    }

                    await this.flushTaskNotificationEmails();
                    return { success: true, data: { status: nextStatus } };
                }
            }
            const { data, error } = await supabaseClient.rpc('decide_request_approval', {
                p_source_table: sourceTable,
                p_source_id: sourceId,
                p_decision: decision,
                p_note: note
            });
            if (error) throw error;
            await this.flushTaskNotificationEmails();
            return { success: true, data };
        } catch (error) {
            console.error('decideRequestApproval Error:', error);
            return { success: false, error };
        }
    },

    // Login Lockout API
    async checkLoginLockout(email) {
        if (!supabaseClient) return null;
        try {
            const { data, error } = await supabaseClient.from('login_attempts').select('*').eq('email', email).maybeSingle();
            if (error) throw error;
            return (Array.isArray(data) ? data.map(applyI18nGetters) : applyI18nGetters(data));
        } catch (error) {
            console.error("Error checking login lockout:", error);
            return null;
        }
    },
    async recordFailedLogin(email) {
        if (!supabaseClient) return null;
        try {
            await withSupabaseTimeout(
                supabaseClient.rpc('record_failed_login', { user_email: email }),
                { data: null, error: createSupabaseNetworkError() },
                4000
            );
        } catch (error) {
            if (!error?.isNetworkError) console.error("Error recording failed login:", error);
        }
    },
    async resetLoginLockout(email) {
        if (!supabaseClient) return null;
        try {
            await withSupabaseTimeout(
                supabaseClient.rpc('reset_login_lockout', { user_email: email }),
                { data: null, error: createSupabaseNetworkError() },
                4000
            );
        } catch (error) {
            if (!error?.isNetworkError) console.error("Error resetting login lockout:", error);
        }
    },


    async fetchTimePunches(userId = null) {
        if (!supabaseClient) return null;
        try {
            let query = supabaseClient
                .from('attendance')
                .select('id, employee_id, date, clock_in_time, clock_out_time, clock_in_location, clock_out_location, clock_out_type, overtime_hours, clock_in_edited_by, clock_in_edited_at, clock_out_edited_by, clock_out_edited_at, created_at')
                .order('clock_in_time', { ascending: false })
                .limit(userId ? 250 : 1000);
            if (userId) {
                query = query.eq('employee_id', userId);
            }
            const { data, error } = await query;
            if (error) throw error;
            return (data || []).flatMap(record => {
                const punches = [{ id: `${record.id}-in`, attendance_id: record.id, attendance_date: record.date, employee_id: record.employee_id, punch_time: record.clock_in_time, punch_type: 'IN', location: record.clock_in_location, edited_by: record.clock_in_edited_by, edited_at: record.clock_in_edited_at }];
                if (record.clock_out_time) punches.push({ id: `${record.id}-out`, attendance_id: record.id, attendance_date: record.date, employee_id: record.employee_id, punch_time: record.clock_out_time, punch_type: 'OUT', location: record.clock_out_location, clock_out_type: record.clock_out_type, overtime_hours: record.overtime_hours, edited_by: record.clock_out_edited_by, edited_at: record.clock_out_edited_at });
                return punches;
            }).sort((a, b) => new Date(b.punch_time) - new Date(a.punch_time));
        } catch (error) {
            console.error("Error fetching time punches:", error.message);
            return null;
        }
    },

    async checkClockInStatus(userId) {
        if (!supabaseClient) return false;
        try {
            const { data, error } = await supabaseClient
                .from('time_punches')
                .select('punch_type')
                .eq('employee_id', userId)
                .order('punch_time', { ascending: false })
                .limit(1)
                .maybeSingle();
            if (error) throw error;
            return data?.punch_type === 'IN';
        } catch(e) {
            return false;
        }
    },

    async fetchAnnouncements() {
        if (!supabaseClient) {
            return null;
        }

        try {
            const { data, error } = await supabaseClient
                .from('announcements')
                .select('*')
                .order('created_at', { ascending: false });

            if (error) throw error;
            return (Array.isArray(data) ? data.map(applyI18nGetters) : applyI18nGetters(data));
        } catch (error) {
            console.error("Error fetching announcements:", error.message);
            return null;
        }
    },

    // --- Authentication ---
    async login(email, password) {
        const result = await this.signInSession({ email, password });
        return { user: result?.user || null, error: result?.error || null };
    },

    async signInSession({ email, password } = {}) {
        if (!supabaseClient) return { session: null, user: null, dto: toAuthSessionDto(null), error: new Error('Supabase not initialized') };
        try {
            // Let the actual Auth request determine connectivity. A short
            // settings preflight can time out on a slow connection while the
            // sign-in endpoint is still reachable, incorrectly blocking login.
            const { data, error } = await withSupabaseTimeout(
                supabaseClient.auth.signInWithPassword({ email: String(email || '').trim(), password: String(password || '') }),
                { data: null, error: createSupabaseNetworkError('Unable to reach the sign-in service. Please try again.') },
                10000
            );
            const normalizedError = isSupabaseNetworkError(error)
                ? createSupabaseNetworkError('Unable to reach the sign-in service. Please try again.')
                : error;
            return { session: data?.session || null, user: data?.user || null, dto: toAuthSessionDto(data?.session), error: normalizedError || null };
        } catch (error) {
            return { session: null, user: null, dto: toAuthSessionDto(null), error: isSupabaseNetworkError(error)
                ? createSupabaseNetworkError('Unable to reach the sign-in service. Please try again.')
                : error };
        }
    },

    async logout() {
        return this.signOut();
    },

    async signOut() {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const { error } = await withSupabaseTimeout(
                supabaseClient.auth.signOut(),
                { error: createSupabaseNetworkError('Unable to reach the authentication service.') },
                10000
            );
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error('Sign out failed:', authErrorMessage(error));
            return { success: false, error };
        }
    },

    async sendPasswordResetEmail(email) {
        if (!supabaseClient) return { error: { message: "Supabase not initialized." } };
        return await supabaseClient.auth.resetPasswordForEmail(email, {
            redirectTo: window.location.origin + window.location.pathname
        });
    },

    async updatePassword(newPassword) {
        if (!supabaseClient) return { error: { message: "Supabase not initialized." } };
        return await supabaseClient.auth.updateUser({
            password: newPassword
        });
    },

    async getCurrentUserProfile() {
        if (!supabaseClient) return { profile: null, user: null, error: new Error('Supabase not initialized') };
        try {
            const userResult = await withSupabaseTimeout(
                supabaseClient.auth.getUser(),
                { data: { user: null }, error: createSupabaseNetworkError('Unable to validate the current session.') },
                10000
            );
            const user = userResult?.data?.user || null;
            if (userResult?.error || !user?.id) {
                return { profile: null, user: null, error: userResult?.error || new Error('Authentication required') };
            }
            const profileResult = await withSupabaseTimeout(
                supabaseClient.from('profiles').select('*').eq('id', user.id).maybeSingle(),
                { data: null, error: createSupabaseNetworkError('Unable to load the authenticated profile.') },
                10000
            );
            if (profileResult?.error) return { profile: null, user, error: profileResult.error };
            if (!profileResult?.data) return { profile: null, user, error: Object.assign(new Error('Authenticated profile not found'), { code: 'PROFILE_NOT_FOUND' }) };
            if (profileResult.data.is_active === false) return { profile: null, user, error: Object.assign(new Error('This account is inactive'), { code: 'PROFILE_INACTIVE' }) };
            return { profile: applyI18nGetters(profileResult.data), user, error: null };
        } catch (error) {
            return { profile: null, user: null, error };
        }
    },

    async getUserProfile(userId) {
        if (!supabaseClient) {
            return { role: null, job_title: '', base_salary: null, annual_leave_allowance: null, sick_leave_allowance: null, manager_id: null, profileUnavailable: true };
        }

        for (let attempt = 1; attempt <= 3; attempt++) {
            try {
                const { data, error } = await supabaseClient
                    .from('profiles')
                    .select('*')
                    .eq('id', userId)
                    .single();
                
                if (error) throw error;
                return (Array.isArray(data) ? data.map(applyI18nGetters) : applyI18nGetters(data));
            } catch (error) {
                if (error.message && error.message.includes("JWT issued at future") && attempt < 3) {
                    console.warn(`JWT time drift, retrying in 1s (attempt ${attempt})...`);
                    await new Promise(r => setTimeout(r, 1000));
                    continue;
                }
                console.error("Error fetching profile:", error.message);
                return { role: null, job_title: '', base_salary: null, annual_leave_allowance: null, sick_leave_allowance: null, manager_id: null, profileUnavailable: true };
            }
        }
    },

    // --- Leave Management ---
    async submitLeaveRequest(userId, requestData) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const finalRequestData = { status: 'PENDING', ...requestData, employee_id: userId };
            const { error } = await supabaseClient
                .from('leave_requests')
                .insert([finalRequestData]);
            if (error) throw error;
            await this.flushTaskNotificationEmails();
            return { success: true };
        } catch (error) {
            console.error("Error submitting leave request:", error.message);
            return { success: false, error };
        }
    },

    // The calendar needs dates and routing, never medical reasons or loan details.
    async fetchLeaveLedger(employeeIds) {
        if (!supabaseClient || !Array.isArray(employeeIds) || !employeeIds.length) return null;
        const read = async (table, fields) => {
            const rows = [];
            for (let i = 0; i < employeeIds.length; i += 75) {
                const ids = employeeIds.slice(i, i + 75);
                for (let offset = 0; ; offset += 500) {
                    let query = supabaseClient.from(table).select(fields).in('employee_id', ids);
                    if (table === 'requests') query = query.eq('request_type', 'Leave Request');
                    const { data, error } = await query.order('id').range(offset, offset + 499);
                    if (error || !Array.isArray(data)) throw error || new Error('Leave data unavailable');
                    rows.push(...data);
                    if (data.length < 500) break;
                }
            }
            return rows;
        };
        try {
            const fields = 'id, employee_id, created_at, status, leave_type, start_date, end_date';
            const [leaves, requests] = await Promise.all([
                read('leave_requests', fields + ', short_leave_duration_minutes'),
                read('requests', fields + ', request_type, number_of_days')
            ]);
            return { leaves, requests };
        } catch { return null; }
    },
    async fetchLeaveAllowances() {
        if (!supabaseClient) return null;
        try {
            const { data, error } = await supabaseClient.from('profiles')
                .select('id, emp_index, full_name, display_name_ar, department_id, annual_leave_allowance, sick_leave_allowance')
                .eq('is_active', true).order('emp_index');
            return error || !Array.isArray(data) ? null : data.map(applyI18nGetters);
        } catch { return null; }
    },
    async fetchLeaveStages(ids) {
        if (!supabaseClient) return null;
        const workflows = [];
        try {
            for (let i = 0; i < ids.length; i += 75) {
                const { data, error } = await supabaseClient.from('request_approval_workflows')
                    .select('source_id, source_table, employee_id, status, current_step, steps:request_approval_steps(step_order, stage_key, status, approver_id)')
                    .in('source_id', ids.slice(i, i + 75)).in('source_table', ['requests', 'leave_requests'])
                    .eq('status', 'PENDING').is('archived_at', null);
                if (error || !Array.isArray(data)) return null;
                workflows.push(...data);
            }
            return workflows;
        } catch { return null; }
    },
    async fetchLeaveRequests(userId = null, { unavailable = [] } = {}) {
        if (!supabaseClient) return unavailable;
        try {
            let query = supabaseClient.from('leave_requests').select('*').order('created_at', { ascending: false });
            const scopedIds = Array.isArray(userId) ? userId.filter(Boolean) : (userId ? [userId] : []);
            if (scopedIds.length) query = query.in('employee_id', scopedIds);
            else if (Array.isArray(userId)) return [];
            const { data, error } = await query;
            if (error) throw error;
            return (Array.isArray(data) ? data.map(applyI18nGetters) : applyI18nGetters(data));
        } catch (error) {
            console.error("Error fetching leave requests:", error.message);
            return unavailable;
        }
    },

    async updateLeaveStatus(requestId, status) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient
                .from('leave_requests')
                .update({ status })
                .eq('id', requestId)
                .select();
            if (error) throw error;
            if (!data || data.length === 0) throw new Error("No rows updated. You might lack permissions (RLS).");
            return { success: true };
        } catch (error) {
            console.error("Error updating leave request:", error.message);
            return { success: false, error };
        }
    },

    async fetchPayroll(userId = null) {
        if (!supabaseClient) return [];
        try {
            let query = supabaseClient.from('payroll').select('*').order('created_at', { ascending: false });
            if (userId) {
                query = query.eq('employee_id', userId);
            }
            const { data, error } = await query;
            if (error) throw error;
            return (Array.isArray(data) ? data.map(applyI18nGetters) : applyI18nGetters(data));
        } catch (error) {
            console.error("Error fetching payroll:", error.message);
            return [];
        }
    },

    // --- Admin Hub ---
    async fetchAllEmployees() {
        if (!supabaseClient) return [];
        try {
            // Join auth.users if possible, or just profiles. 
            // Note: Cannot easily fetch auth.users from client safely without Admin API,
            // Profile records are the source of truth; failures are returned to callers.
            const { data, error } = await supabaseClient
                .from('profiles')
                .select('*')
                .eq('is_active', true);
            if (error) throw error;
            return (Array.isArray(data) ? data.map(applyI18nGetters) : applyI18nGetters(data));
        } catch(e) {
            return [];
        }
    },

    async fetchAllPendingLeaves() {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient
                .from('leave_requests')
                .select('*')
                .eq('status', 'PENDING')
                .order('created_at', { ascending: true });
            if (error) throw error;
            return (Array.isArray(data) ? data.map(applyI18nGetters) : applyI18nGetters(data));
        } catch(e) {
            return [];
        }
    },


    // USER MANAGEMENT (ADMIN)
    // ==========================================
    // Keep directory reads separate from user management and payroll queries.
    // The authenticated client still applies the database's row policies.
    async fetchEmployeeDirectory(viewerId, scope) {
        if (!supabaseClient || !viewerId || !['self', 'team', 'company'].includes(scope)) return null;
        const read = columns => {
            let query = supabaseClient.from('profiles').select(columns).eq('is_active', true);
            if (scope === 'self') query = query.eq('id', viewerId);
            if (scope === 'team') query = query.or(`id.eq.${viewerId},manager_id.eq.${viewerId}`);
            return query.order('emp_index', { ascending: true });
        };
        const basic = 'id, emp_index, full_name, department_id, job_title, manager_id, role';
        try {
            let result = await read(basic + ', display_name_ar, job_title_ar');
            if (['42703', 'PGRST204'].includes(result.error?.code)) result = await read(basic);
            if (result.error || !Array.isArray(result.data)) return null;
            return result.data.map(applyI18nGetters);
        } catch {
            return null;
        }
    },
    async fetchDirectoryExportContacts(ids) {
        if (!supabaseClient || !ids.length) return null;
        const rows = [];
        for (let offset = 0; offset < ids.length; offset += 75) {
            const { data, error } = await supabaseClient.from('profiles')
                .select('id, iqama_number, phone_number').eq('is_active', true).in('id', ids.slice(offset, offset + 75));
            if (error || !Array.isArray(data)) return null;
            rows.push(...data);
        }
        return rows;
    },
    async fetchUsers(includeInactive = false) {
        if (!supabaseClient) return [];
        try {
            const columns = 'id, emp_index, full_name, display_name_ar, nationality, iqama_number, phone_number, role, created_at, manager_id, base_salary, department_id, job_title, job_title_ar, avatar_url, last_login, is_active';
            let query = supabaseClient.from('profiles').select(columns);
            if (!includeInactive) query = query.eq('is_active', true);
            let { data, error } = await query.order('emp_index', { ascending: true });
            // Keep user management usable against older databases where one of
            // the newer profile columns has not been added yet.
            if (error) {
                let fallback = supabaseClient.from('profiles').select('id, emp_index, full_name, role, created_at, manager_id, department_id, job_title, avatar_url, last_login, is_active');
                if (!includeInactive) fallback = fallback.eq('is_active', true);
                const fallbackResult = await fallback.order('emp_index', { ascending: true });
                data = fallbackResult.data;
                error = fallbackResult.error;
            }
            if (error) throw error;
            if (includeInactive && Array.isArray(data)) {
                // Filter only management lists. Historical lookups still resolve the original profile.
                const removed = await supabaseClient.rpc('admin_removed_employee_ids');
                if (removed.error || !Array.isArray(removed.data)) {
                    data = data.filter(user => user.is_active === true);
                } else {
                    const ids = new Set(removed.data);
                    data = data.filter(user => !ids.has(user.id));
                }
            }
            return (Array.isArray(data) ? data.map(applyI18nGetters) : applyI18nGetters(data));
        } catch (error) {
            console.error("fetchUsers Error:", error);
            return [];
        }
    },
    async fetchProjectAssignmentEmployees() {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient.rpc('list_active_project_assignment_employees');
            if (error) throw error;
            return (data || []).map(applyI18nGetters);
        } catch (error) {
            console.warn('Project assignment directory unavailable; using the visible employee directory.', error?.message || error);
            return this.fetchUsers();
        }
    },
    async fetchAccessibleProjectProfiles() {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient.rpc('list_accessible_project_profiles');
            if (error) throw error;
            return (data || []).map(applyI18nGetters);
        } catch (error) {
            console.warn('Accessible project profile directory unavailable; using the visible employee directory.', error?.message || error);
            return this.fetchAllProfiles();
        }
    },
    async createUser(email, password, role, jobTitle = '', fullName = '', iqama = '', phone = '', departmentId = '', nationality = 'Saudi', fullNameAr = '', employeeId = '') {
        if (!supabaseClient) {
            return { data: null, error: new Error('Supabase is not initialized. The user account was not created.') };
        }
        try {
            const { data, error } = await supabaseClient.rpc('create_user_by_admin', {
                new_email: email,
                new_password: password,
                new_role: role,
                new_job_title: jobTitle,
                new_full_name: fullName,
                new_iqama: iqama,
                new_phone: phone,
                new_employee_id: employeeId
            });
            if (error) {
                if (error.code === '42P04' || error.status === 409 || error.message.includes('already exists')) {
                    console.warn("User already exists:", email);
                    return { data: null, error: new Error('User with this email already exists.') };
                }
                throw error;
            }
            
            const userId = data;
            
            if (data && fullNameAr) {
                await supabaseClient.from('profiles').update({ display_name_ar: fullNameAr }).eq('id', data);
            }
            
            if (departmentId || nationality) {
                const { error: updateError } = await supabaseClient
                    .from('profiles')
                    .update({
                        ...(departmentId ? { department_id: departmentId } : {}),
                        nationality
                    })
                    .eq('id', userId);
                if (updateError) {
                    console.error("Failed to update department_id:", updateError);
                }
            }
            const { data: createdProfile } = await supabaseClient
                .from('profiles')
                .select('id, emp_index')
                .eq('id', userId)
                .single();
            return { data: createdProfile || { id: userId }, error: null };
        } catch (error) {
            console.error("createUser Error:", error);
            const errMsg = error?.message || error?.details || error?.hint || (typeof error === 'string' ? error : "Unknown error occurred");
            return { data: null, error: new Error(errMsg) };
        }
    },
    async updateUserRole(userId, newRole) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient
                .from('profiles')
                .update({ role: newRole })
                .eq('id', userId);
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("updateUserRole Error:", error);
            return { success: false, error };
        }
    },
    async assignManager(userId, managerId) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient
                .from('profiles')
                .update({ manager_id: managerId || null })
                .eq('id', userId);
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("assignManager Error:", error);
            return { success: false, error };
        }
    },
    async updateUserJobTitle(userId, jobTitle, departmentId = null) {
        if (!supabaseClient) return { success: true };
        try {
            let resolvedDepartmentId = departmentId;
            if (!resolvedDepartmentId) {
                const { data: profile, error: profileLookupError } = await supabaseClient.from('profiles').select('department_id').eq('id', userId).single();
                if (profileLookupError) throw profileLookupError;
                resolvedDepartmentId = profile?.department_id || null;
            }
            const normalizedJobTitle = String(jobTitle || '').trim();
            let titleQuery = supabaseClient.from('job_titles').select('department_id').ilike('name', normalizedJobTitle).eq('is_active', true);
            if (resolvedDepartmentId) titleQuery = titleQuery.eq('department_id', resolvedDepartmentId);
            let { data: titleRecord, error: titleError } = await titleQuery.limit(1).maybeSingle();
            if (titleError) throw titleError;
            // Older databases may still have the former IT catalog rows under
            // the removed IT department. Accept those known titles when the
            // user selected Administrative and save the selected department;
            // the accompanying migration will normalize the catalog later.
            if (!titleRecord && resolvedDepartmentId) {
                const legacyTitles = new Set(['IT Manager', 'IT Support Specialist', 'System Administrator', 'Network Administrator', 'Technician']);
                if (legacyTitles.has(normalizedJobTitle)) {
                    const fallback = await supabaseClient.from('job_titles').select('department_id').ilike('name', normalizedJobTitle).eq('is_active', true).limit(1).maybeSingle();
                    if (fallback.error) throw fallback.error;
                    titleRecord = fallback.data;
                }
            }
            if (!titleRecord) throw new Error('This job title is not available for the selected department.');
            const { error: profileError } = await supabaseClient.from('profiles').update({ job_title: normalizedJobTitle, department_id: resolvedDepartmentId || titleRecord.department_id }).eq('id', userId);
            if (profileError) throw profileError;
            // Update contract if exists
            const { error: contractError } = await supabaseClient.from('contracts').update({ job_title_ar: jobTitle, job_title_en: jobTitle }).eq('employee_id', userId);
            if (contractError) console.warn('Contract job-title sync skipped:', contractError);
            return { success: true };
        } catch (error) {
            console.error("updateUserJobTitle Error:", error);
            return { success: false, error };
        }
    },
    // ==========================================
    async fetchAssistantSummary(topic, viewerId) {
        if (!supabaseClient || !viewerId || !['annual','sick','attendance','requests'].includes(topic)) return null;
        try {
            const {data,error} = await supabaseClient.rpc('my_assistant_summary',{p_topic:topic});
            if (error || data?.viewer !== viewerId || data.topic !== topic || data.day !== getRiyadhDateISO()) return null;
            return data;
        } catch { return null; }
    },
    // Recruitment lists deliberately omit contact details and interview notes.
    async fetchRecruitment(scope,viewerId) {
        if (!supabaseClient || !viewerId || !['company','own'].includes(scope)) return null;
        const read = async (table,fields,restrict)=>{
            const rows=[];
            for (;;) {
                const query=restrict(supabaseClient.from(table).select(fields,{count:'exact'}));
                const {data,error,count}=await query.order('created_at',{ascending:false}).order('id')
                    .range(rows.length,rows.length+249);
                if (error || !Array.isArray(data) || !Number.isInteger(count)) throw new Error('Recruitment unavailable');
                rows.push(...data);
                if (count===rows.length) return rows;
                if (!data.length || rows.length>count) throw new Error('Incomplete recruitment data');
            }
        };
        try {
            const {data:access,error}=await supabaseClient.rpc('recruitment_scope');
            if (error || access!==scope) return null;
            const jobs=await read('jobs','id,title,description,status,department_id,recruiter_id,closing_date,created_at,revision',
                q=>scope==='company'?q:q.eq('recruiter_id',viewerId));
            const candidates=[];
            for (let i=0;i<jobs.length;i+=75) {
                const ids=jobs.slice(i,i+75).map(j=>j.id);
                const rows=await read('candidates',
                    'id,job_id,first_name,last_name,status,created_at,revision,interview_at,rating,approval,requested_by,evaluated_by,start_date,hired_at,onboarding',
                    q=>q.in('job_id',ids));
                candidates.push(...rows);
            }
            return {jobs,candidates};
        } catch { return null; }
    },
    async fetchRecruitmentDetails(id,jobId,revision) {
        if (!supabaseClient || !id || !jobId || revision==null) return null;
        try {
            const {data,error}=await supabaseClient.from('candidates')
                .select('email,phone,interview_location,assessment,review_note,rejection_reason')
                .eq('id',id).eq('job_id',jobId).eq('revision',revision).single();
            return error?null:data;
        } catch { return null; }
    },
    async saveRecruitmentAction(action,payload) {
        if (!supabaseClient) return {success:false};
        try {
            const {data,error}=await supabaseClient.rpc('recruitment_action',{p_action:action,p_data:payload});
            if (!error && typeof data==='string' && data) return {success:true,id:data};
            const reason=error?.code==='23505'?'duplicate':error?.message==='Interview conflict'?'conflict':
                error?.message==='Refresh this record'?'stale':'unknown';
            return {success:false,reason};
        } catch { return {success:false}; }
    },
    // PERFORMANCE GOALS
    // ==========================================
    // Page-specific projections keep draft feedback, task contents and private
    // directory details out of unrelated views. RLS is still authoritative.
    async fetchPerformanceRows(kind, employeeIds, scope) {
        if (!supabaseClient || !Array.isArray(employeeIds) || !employeeIds.length) return null;
        if (kind==='people' && (employeeIds.length!==1 || !['company','team'].includes(scope))) return null;
        const sources = {
            people:['profiles','id,full_name,emp_index,manager_id',',display_name_ar'],
            goals:['performance_goals','id,employee_id,title,description,due_date,status,rating,created_at',
                ',target_value,current_value,metric_unit,revision'],
            reviews:['performance_reviews','id,employee_id,reviewer_id,review_period,rating,status,comments,created_at,employee_feedback,published_at,acknowledged_at,revision'],
            learning:['employee_training','id,employee_id,activity_title,learning_plan,required_training,due_date,status,completion_date,created_at,revision,training_courses(title,is_mandatory)'],
            tasks:['tasks','id,assignee_id,due_date,status']
        };
        if (!Object.hasOwn(sources,kind)) return null;
        const [table,fields,extra=''] = sources[kind];
        const read = async columns=>{
            const data = [];
            for (let i=0; i<employeeIds.length; i+=75) {
                const group=employeeIds.slice(i,i+75);
                let offset=0;
                for (;;) {
                    let query=supabaseClient.from(table).select(columns,{count:'exact'});
                    if (kind==='people') {
                        query=query.eq('is_active',true);
                        if (scope==='team') query=query.or(`id.eq.${group[0]},manager_id.eq.${group[0]}`);
                    } else query=query.in(kind==='tasks'?'assignee_id':'employee_id',group);
                    const page=await query.order('id').range(offset,offset+249);
                    if (page.error) throw page.error;
                    if (!Array.isArray(page.data) || !Number.isInteger(page.count)) return null;
                    data.push(...page.data);
                    offset+=page.data.length;
                    if (offset===page.count) break;
                    if (!page.data.length || offset>page.count) return null;
                }
            }
            return data;
        };
        try {
            return {rows:await read(fields+extra),legacy:false};
        } catch (error) {
            if (extra && ['42703','PGRST204'].includes(error?.code)) {
                try { return {rows:await read(fields),legacy:kind==='goals'}; } catch { return null; }
            }
            return null;
        }
    },
    async savePerformanceAction(action,employeeId,details) {
        if (!supabaseClient || !employeeId) return false;
        try {
            const {data,error} = await supabaseClient.rpc('record_performance_action',{
                p_action:action,p_employee:employeeId,p_data:details
            });
            return !error && typeof data==='string' && !!data;
        } catch { return false; }
    },
    // ==========================================
    // DOCUMENT REQUESTS
    // ==========================================
    async fetchDocuments(employeeId = null) {
        if (!supabaseClient) return [];
        try {
            let query = supabaseClient.from('document_requests').select('*').order('created_at', { ascending: false });
            const scopedIds = Array.isArray(employeeId) ? employeeId.filter(Boolean) : (employeeId ? [employeeId] : []);
            if (scopedIds.length) query = query.in('employee_id', scopedIds);
            else if (Array.isArray(employeeId)) return [];
            const { data, error } = await query;
            if (error) throw error;
            return (Array.isArray(data) ? data.map(applyI18nGetters) : applyI18nGetters(data));
        } catch (error) {
            console.error("fetchDocuments Error:", error);
            return [];
        }
    },
    async requestDocument(employeeId, docType, purpose) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient
                .from('document_requests')
                .insert([{ employee_id: employeeId, doc_type: docType, purpose }]);
            if (error) throw error;
            await this.flushTaskNotificationEmails();
            return { success: true };
        } catch (error) {
            console.error("requestDocument Error:", error);
            return { success: false, error };
        }
    },
    async updateDocumentStatus(docId, status) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient
                .from('document_requests')
                .update({ status })
                .eq('id', docId)
                .select();
            if (error) throw error;
            if (!data || data.length === 0) throw new Error("No rows updated. You might lack permissions (RLS).");
            return { success: true };
        } catch (error) {
            console.error("updateDocumentStatus Error:", error);
            return { success: false, error };
        }
    },
    // ==========================================
    // PROFILE MANAGEMENT
    // ==========================================
    async getSession() {
        if (!supabaseClient) return { data: { session: null } };
        if (!(await probeSupabaseConnectivity())) {
            return { data: { session: null }, error: createSupabaseNetworkError('Unable to reach Supabase. Please check your connection.') };
        }
        const result = await withSupabaseTimeout(
            supabaseClient.auth.getSession(),
            { data: { session: null }, error: createSupabaseNetworkError('Unable to reach Supabase. Please check your connection.') },
            7000
        );
        if (!result?.data?.session && isSupabaseNetworkError(result?.error)) {
            return { data: { session: null }, error: createSupabaseNetworkError('Unable to reach Supabase. Please check your connection.') };
        }
        return result?.data ? result : { data: { session: null }, error: result?.error || null };
    },

    async getAuthSession() {
        const result = await this.getSession();
        return toAuthSessionDto(result?.data?.session, result?.data?.session ? 'SIGNED_IN' : 'SIGNED_OUT');
    },

    async refreshAuthSession() {
        if (!supabaseClient) return toAuthSessionDto(null);
        try {
            const result = await withSupabaseTimeout(
                supabaseClient.auth.refreshSession(),
                { data: { session: null }, error: createSupabaseNetworkError('Unable to refresh the authentication session.') },
                10000
            );
            if (result?.error) throw result.error;
            return toAuthSessionDto(result?.data?.session, result?.data?.session ? 'SIGNED_IN' : 'EXPIRED');
        } catch (error) {
            return { ...toAuthSessionDto(null, 'EXPIRED'), error: authErrorMessage(error, 'Unable to refresh the authentication session.') };
        }
    },

    onAuthStateChange(callback) {
        if (!supabaseClient) return;
        return supabaseClient.auth.onAuthStateChange(callback);
    },

    async updateUserPassword(newPassword) {
        try {
            const { error } = await supabaseClient.auth.updateUser({ password: newPassword });
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("updateUserPassword Error:", error);
            return { success: false, error };
        }
    },
    async updateProfilePhoto(userId, base64Url) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const { data, error } = await supabaseClient
                .from('profiles')
                .update({ avatar_url: base64Url })
                .eq('id', userId)
                .select('id, avatar_url')
                .maybeSingle();
            if (error) throw error;
            if (!data?.id) throw new Error('The profile photo was not saved. Check the profile avatar update policy.');
            return { success: true, data };
        } catch (error) {
            console.error("updateProfilePhoto Error:", error);
            return { success: false, error };
        }
    },

    // ==========================================
    // DOCUMENT REQUESTS
    // ==========================================
    async fetchDocuments(employeeId = null) {
        if (!supabaseClient) return [];
        try {
            let query = supabaseClient.from('document_requests').select('*').order('created_at', { ascending: false });
            const scopedIds = Array.isArray(employeeId) ? employeeId.filter(Boolean) : (employeeId ? [employeeId] : []);
            if (scopedIds.length) query = query.in('employee_id', scopedIds);
            else if (Array.isArray(employeeId)) return [];
            const { data, error } = await query;
            if (error) throw error;
            return (Array.isArray(data) ? data.map(applyI18nGetters) : applyI18nGetters(data));
        } catch (error) {
            console.error("fetchDocuments Error:", error);
            return [];
        }
    },
    async fetchTasksWithProfiles() {
        if (!supabaseClient) return [];
        try {
            const secureResult = await supabaseClient.rpc('list_accessible_tasks_secure');
            if (!secureResult.error) {
                const secureTasks = Array.isArray(secureResult.data) ? secureResult.data : (secureResult.data ? [secureResult.data] : []);
                return secureTasks.map(applyI18nGetters);
            }
            if (!isMissingRpcError(secureResult.error)) throw secureResult.error;
            const { data, error } = await supabaseClient
                .from('tasks')
                .select('*, profiles:assignee_id(id, full_name, role), projects(project_name)')
                .order('created_at', { ascending: false });
            if (!error) {
                return (Array.isArray(data) ? data.map(applyI18nGetters) : applyI18nGetters(data));
            }
            // Fallback: join failed (e.g. FK not in schema cache) — fetch tasks plainly
            console.warn('fetchTasksWithProfiles: join query failed, falling back to plain fetch. Error:', error?.message);
            const { data: plainData, error: plainError } = await supabaseClient
                .from('tasks')
                .select('*')
                .order('created_at', { ascending: false });
            if (plainError) throw plainError;
            // Attach profile data from the local users cache if available
            const users = window.taskAllUsersCache || window.usersCache || [];
            const tasks = Array.isArray(plainData) ? plainData : (plainData ? [plainData] : []);
            tasks.forEach(task => {
                const user = users.find(u => u.id === task.assignee_id);
                if (user) task.profiles = {
                    id: user.id,
                    full_name: user.full_name,
                    display_name: user.display_name,
                    display_name_ar: user.display_name_ar,
                    job_title: user.job_title,
                    role: user.role
                };
            });
            return tasks.map(applyI18nGetters);
        } catch (error) {
            console.error("fetchTasksWithProfiles Error:", error);
            return [];
        }
    },
    async requestDocument(employeeId, docType, purpose) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient
                .from('document_requests')
                .insert([{ employee_id: employeeId, doc_type: docType, purpose }]);
            if (error) throw error;
            await this.flushTaskNotificationEmails();
            return { success: true };
        } catch (error) {
            console.error("requestDocument Error:", error);
            return { success: false, error };
        }
    },
    async updateDocumentStatus(docId, status) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient
                .from('document_requests')
                .update({ status })
                .eq('id', docId)
                .select();
            if (error) throw error;
            if (!data || data.length === 0) throw new Error("No rows updated. You might lack permissions (RLS).");
            return { success: true };
        } catch (error) {
            console.error("updateDocumentStatus Error:", error);
            return { success: false, error };
        }
    },
    // ==========================================
    // PROFILE MANAGEMENT
    // ==========================================
    async getSession() {
        if (!supabaseClient) return { data: { session: null } };
        if (!(await probeSupabaseConnectivity())) {
            return { data: { session: null }, error: createSupabaseNetworkError('Unable to reach Supabase. Please check your connection.') };
        }
        const result = await withSupabaseTimeout(
            supabaseClient.auth.getSession(),
            { data: { session: null }, error: createSupabaseNetworkError('Unable to reach Supabase. Please check your connection.') },
            7000
        );
        if (!result?.data?.session && isSupabaseNetworkError(result?.error)) {
            return { data: { session: null }, error: createSupabaseNetworkError('Unable to reach Supabase. Please check your connection.') };
        }
        return result?.data ? result : { data: { session: null }, error: result?.error || null };
    },

    onAuthStateChange(callback) {
        if (!supabaseClient) return;
        return supabaseClient.auth.onAuthStateChange(callback);
    },

    async updateUserPassword(newPassword) {
        try {
            const { error } = await supabaseClient.auth.updateUser({ password: newPassword });
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("updateUserPassword Error:", error);
            return { success: false, error };
        }
    },
    async updateProfilePhoto(userId, base64Url) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const { data, error } = await supabaseClient
                .from('profiles')
                .update({ avatar_url: base64Url })
                .eq('id', userId)
                .select('id, avatar_url')
                .maybeSingle();
            if (error) throw error;
            if (!data?.id) throw new Error('The profile photo was not saved. Check the profile avatar update policy.');
            return { success: true, data };
        } catch (error) {
            console.error("updateProfilePhoto Error:", error);
            return { success: false, error };
        }
    },

    async updateUserProfileDetails(userId, displayName, iqama, phone) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const { data, error } = await supabaseClient
                .from('profiles')
                .update({
                    display_name: displayName,
                    iqama_number: iqama,
                    phone_number: phone
                })
                .eq('id', userId)
                .select('id, display_name, full_name, iqama_number, phone_number, role')
                .single();
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error("updateUserProfileDetails Error:", JSON.stringify(error, null, 2));
            return { success: false, error };
        }
    },
    // ==========================================
    // PROJECT PORTFOLIO MANAGER (independent from Tasks Manager)
    // ==========================================
    async fetchProjects(userId = null) {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient.rpc('list_accessible_projects_secure');
            if (error) throw error;
            return (data || []).map(applyI18nGetters);
        } catch (error) {
            console.error("fetchProjects Error:", error);
            return [];
        }
    },
    async canViewBusinessFinancials() {
        if (!supabaseClient) return false;
        try {
            const { data, error } = await supabaseClient.rpc('can_view_business_financials');
            if (error) throw error;
            return data === true;
        } catch (error) {
            console.warn('Business financial access check failed; financial details will stay hidden.', error?.message || error);
            return false;
        }
    },
    async createProject(projectData) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.rpc('create_project_secure', { p_project: projectData || {} });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error("createProject Error:", error);
            return { success: false, error };
        }
    },
    async deleteProject(projectId) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.rpc('delete_project_secure', { p_project_id: projectId });
            if (error) throw error;
            if (data !== true) {
                return { success: false, error: new Error("Permission denied or project not found.") };
            }
            return { success: true };
        } catch (error) {
            console.error("deleteProject Error:", error);
            return { success: false, error };
        }
    },
    async updateProject(projectId, projectData) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.rpc('update_project_secure', {
                p_project_id: projectId,
                p_changes: projectData || {}
            });
            if (error) throw error;
            if (!data?.id) throw new Error('Permission denied or project not found.');
            return { success: true, data };
        } catch (error) {
            console.error("updateProject Error:", error);
            return { success: false, error };
        }
    },
    async fetchProjectSharedAttachments(projectId) {
        if (!supabaseClient || !projectId) return [];
        try {
            const { data, error } = await supabaseClient.rpc('list_project_shared_attachments', {
                p_project_id: projectId
            });
            if (error) throw error;
            return Promise.all((data || []).map(async attachment => ({
                ...attachment,
                storage_reference: attachment.file_url,
                file_url: await this.resolveStorageReference(attachment.file_url)
            })));
        } catch (error) {
            console.error('fetchProjectSharedAttachments Error:', error);
            return [];
        }
    },
    async changeProjectStatus(projectId, status) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const { data, error } = await supabaseClient.rpc('change_project_status', { p_project_id: projectId, p_status: status });
            if (error) throw error;
            if (data?.changed === false && data?.completion_readiness?.ready === false) {
                return { success: false, data, error: new Error('Project completion requirements are not yet satisfied.') };
            }
            return { success: true, data };
        } catch (error) {
            console.error('changeProjectStatus Error:', error);
            return { success: false, error };
        }
    },
    async assignProjectTeam(projectId, projectManagerId, assigneeIds = []) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const normalizedIds = [...new Set((Array.isArray(assigneeIds) ? assigneeIds : [assigneeIds]).filter(Boolean))];
            const { data, error } = await supabaseClient.rpc('assign_project_team', {
                p_project_id: projectId, p_project_manager_id: projectManagerId || null, p_assignee_ids: normalizedIds
            });
            if (error) throw error;
            await this.flushTaskNotificationEmails();
            return { success: true, data };
        } catch (error) {
            console.error('assignProjectTeam Error:', error);
            return { success: false, error };
        }
    },
    async updateProjectPortfolioItems(projectId, changes) {
        return this.updateProject(projectId, changes || {});
    },
    async fetchProjectDetails(projectId) {
        if (!supabaseClient || !projectId) return { success: false, error: new Error('Project is required.') };
        try {
            const { data, error } = await supabaseClient.rpc('get_project_detail_secure', { p_project_id: projectId });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error('fetchProjectDetails Error:', error);
            return { success: false, error };
        }
    },
    async fetchProjectUpdates(projectId) {
        if (!supabaseClient || !projectId) return [];
        try {
            const { data, error } = await supabaseClient.rpc('list_project_updates_secure', { p_project_id: projectId });
            if (error) throw error;
            return data || [];
        } catch (error) {
            console.error('fetchProjectUpdates Error:', error);
            return [];
        }
    },
    async createProjectUpdate(projectId, summary, updateType = 'UPDATE') {
        return this.createProjectUpdateSecure(projectId, summary, updateType);
    },
    async fetchProjectTodos(projectId) {
        if (!supabaseClient || !projectId) return [];
        try {
            const { data, error } = await supabaseClient.rpc('list_project_todos_secure', { p_project_id: projectId });
            if (error) throw error;
            return data || [];
        } catch (error) {
            console.error('fetchProjectTodos Error:', error);
            return [];
        }
    },
    async addProjectTodo(projectId, title, assigneeIds, dueAt) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const { data, error } = await supabaseClient.rpc('add_project_todo', {
                p_project_id: projectId,
                p_title: title,
                p_assignee_ids: assigneeIds,
                p_due_at: dueAt
            });
            if (error) throw error;
            await this.flushTaskNotificationEmails();
            return { success: true, data };
        } catch (error) {
            console.error('addProjectTodo Error:', error);
            return { success: false, error };
        }
    },
    async fetchAssignedProjectTodoContext(projectId, todoId = null) {
        if (!supabaseClient || !projectId) return { success: false, data: [], error: new Error('Supabase not initialized') };
        try {
            const { data, error } = await supabaseClient.rpc('fetch_assigned_project_todo_context', {
                p_project_id: projectId,
                p_todo_id: todoId || null
            });
            if (error) throw error;
            return { success: Array.isArray(data) && data.length > 0, data: data || [] };
        } catch (error) {
            console.error('fetchAssignedProjectTodoContext Error:', error);
            return { success: false, data: [], error };
        }
    },
    async setProjectTodoCompleted(todoId, completed) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const { data, error } = await supabaseClient.rpc('set_project_todo_completed', {
                p_todo_id: todoId,
                p_completed: completed
            });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error('setProjectTodoCompleted Error:', error);
            return { success: false, error };
        }
    },
    async deleteProjectTodo(todoId) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const { data, error } = await supabaseClient.rpc('delete_project_todo', { p_todo_id: todoId });
            if (error) throw error;
            return { success: data === true, data };
        } catch (error) {
            console.error('deleteProjectTodo Error:', error);
            return { success: false, error };
        }
    },
    async fetchTaskLists() {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient
                .from('task_lists')
                .select('*')
                .order('created_at', { ascending: true });
            if (error) throw error;
            return data || [];
        } catch (error) {
            const message = String(error?.message || error || '');
            if (!message.includes('task_lists')) console.error('fetchTaskLists Error:', error);
            return [];
        }
    },
    async saveUserDirectoryChanges(changes) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const { data, error } = await supabaseClient.rpc('save_user_directory_changes', { p_changes: changes });
            if (error) {
                const missingRpc = error.code === 'PGRST202' || error.code === '42883' || String(error.message || '').includes('save_user_directory_changes');
                if (!missingRpc) throw error;
                for (const change of changes) {
                    const { id, ...updates } = change;
                    const fallback = await this.updateUserProfile(id, updates);
                    if (!fallback.success) throw fallback.error || new Error('Failed to save user changes');
                }
                return { success: true, data: { updated_count: changes.length } };
            }
            return { success: true, data };
        } catch (error) {
            console.error('saveUserDirectoryChanges Error:', error);
            return { success: false, error };
        }
    },
    async fetchTaskWatcherDirectory() {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient.rpc('get_task_watcher_directory');
            if (error) throw error;
            return (data || []).map(applyI18nGetters);
        } catch (error) {
            console.warn('Company watcher directory unavailable; using the visible profile directory.', error?.message || error);
            return this.fetchAllProfiles(true);
        }
    },

    async fetchTaskListDepartmentDirectory() {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient.rpc('get_task_list_department_directory');
            if (error) throw error;
            return (data || []).map(applyI18nGetters);
        } catch (error) {
            console.warn('Department task-list directory unavailable; using visible profiles.', error?.message || error);
            const profiles = await this.fetchAllProfiles(true);
            const own = profiles.find(profile => profile.id === window.currentUser?.id);
            const accessValues = [own?.role, own?.job_title_en, own?.job_title]
                .map(value => String(value || '').trim().toUpperCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' '));
            if (accessValues.some(value => ['ADMIN', 'OWNER', 'ROLE SYSTEM ADMIN', 'SYSTEM ADMIN', 'GM', 'GENERAL MANAGER', 'CEO', 'CHIEF EXECUTIVE', 'CHIEF EXECUTIVE OFFICER'].includes(value))) {
                return profiles;
            }
            return profiles.filter(profile => own?.department_id && profile.department_id === own.department_id);
        }
    },

    async fetchTaskEmployeeAccessGrants() {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient.rpc('get_task_employee_access_grants');
            if (error) throw error;
            return data || [];
        } catch (error) {
            const missingRpc = error?.code === 'PGRST202' || error?.code === '42883' || String(error?.message || '').includes('get_task_employee_access_grants');
            if (!missingRpc) console.warn('Unable to load employee task access grants.', error?.message || error);
            return [];
        }
    },

    async setTaskEmployeeAccessGrant(viewerId, subjectId, enabled = true) {
        if (!supabaseClient) return { success: false, error: new Error('Not connected') };
        try {
            const { data, error } = await supabaseClient.rpc('set_task_employee_access_grant', {
                p_viewer_id: viewerId,
                p_subject_id: subjectId,
                p_enabled: !!enabled
            });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error('Unable to update employee task access.', error);
            return { success: false, error };
        }
    },

    async createTaskList(name, ownerId, sharedWith = [], payload = {}) {
        if (!supabaseClient) return { success: false, error: new Error('Not connected') };
        try {
            const { data, error } = await supabaseClient.rpc('create_task_list_for_user', {
                p_name: String(name || '').trim(),
                p_shared_with: sharedWith || [],
                p_department_id: payload.department_id || null,
                p_visible_to_all: !!payload.visible_to_all,
                p_can_add_users: payload.can_add_users || [],
                p_can_delete_users: payload.can_delete_users || [],
                p_description: payload.description || null,
                p_template: payload.template || 'none',
                p_notify_assignee: !!payload.notify_assignee,
                p_notify_complete: !!payload.notify_complete
            });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error('createTaskList Error:', error);
            return { success: false, error };
        }
    },
    async updateTaskList(listId, updates = {}) {
        if (!supabaseClient) return { success: false, error: new Error('Not connected') };
        try {
            const { data, error } = await supabaseClient.from('task_lists')
                .update({ ...updates, updated_at: new Date().toISOString() })
                .eq('id', listId).select();
            if (error) throw error;
            return { success: true, data: data?.[0] };
        } catch (error) {
            console.error('updateTaskList Error:', error);
            return { success: false, error };
        }
    },
    async deleteTaskList(listId) {
        if (!supabaseClient) return { success: false, error: { message: "Not connected" } };
        try {
            const { error } = await supabaseClient.from('task_lists').delete().eq('id', listId);
            return { error };
        } catch (error) {
            console.error("deleteTaskList Error:", error);
            return { success: false, error };
        }
    },
    async fetchTasks(_userId = null, { unavailable = [] } = {}) {
        if (!supabaseClient) return unavailable;
        try {
            const secureResult = await supabaseClient.rpc('list_accessible_tasks_secure');
            if (!secureResult.error) {
                const secureTasks = Array.isArray(secureResult.data) ? secureResult.data : (secureResult.data ? [secureResult.data] : []);
                return secureTasks.map(applyI18nGetters);
            }
            if (!isMissingRpcError(secureResult.error)) throw secureResult.error;
            // Row-level security is the single source of truth for task visibility.
            const { data, error } = await supabaseClient
                .from('tasks').select('*').order('created_at', { ascending: false });
            if (error) throw error;
            return (Array.isArray(data) ? data.map(applyI18nGetters) : applyI18nGetters(data));
        } catch (error) {
            console.error("fetchTasks Error:", error);
            return unavailable;
        }
    },
    async createTask(title, description, assigneeId, dueDate, createdBy, priority = 'medium', category = 'General', titleI18n = {}, descI18n = {}, startDate = null, endDate = null, estimatedTime = null, visibility = 'public', projectId = null, tags = [], visibleTo = [], contentType = null, sourceLink = null, uploadLink = null, status = 'todo', supervisorId = null, department = null, subType = null, watchers = [], parentTaskId = null, marketingDepartment = null, contentLinks = [], submissionLinks = [], deliveryStatus = null, taskListId = null, repeatType = 'NONE', repeatInterval = 1, notifyViaEmail = false) {
        if (!supabaseClient) return { success: false };
        try {
            // RLS policies validate created_by against auth.uid(). Read the
            // current session directly instead of trusting a possibly stale
            // profile/UI user object.
            const { data: authData } = await supabaseClient.auth.getUser();
            const authUserId = authData?.user?.id || createdBy || null;
            const newTask = { 
                title, 
                description, 
                assignee_id: assigneeId || null, 
                supervisor_id: supervisorId || null,
                due_date: dueDate,
                created_by: authUserId,
                status: status,
                priority: priority,
                category: category,
                title_i18n: titleI18n,
                description_i18n: descI18n,
                start_date: startDate,
                end_date: endDate,
                estimated_time: estimatedTime,
                visibility: visibility,
                project_id: projectId || null,
                tags: tags,
                visible_to: visibleTo,
                content_type: contentType,
                source_link: sourceLink,
                upload_link: uploadLink,
                department: department || null,
                sub_type: subType,
                watchers: watchers,
                parent_task_id: parentTaskId || null,
                marketing_department: normalizeMarketingAccount(marketingDepartment),
                content_links: contentLinks,
                submission_links: submissionLinks,
                delivery_status: deliveryStatus,
                task_list_id: taskListId || null
                ,repeat_type: repeatType || 'NONE'
                ,repeat_interval: Number(repeatInterval) || 1
                ,notify_via_email: notifyViaEmail === true
            };
            const secureCreate = await supabaseClient.rpc('create_task_secure', { p_payload: newTask });
            if (!secureCreate.error) {
                await this.flushTaskNotificationEmails();
                return { success: true, data: secureCreate.data };
            }
            if (!isMissingRpcError(secureCreate.error)) throw secureCreate.error;
            let currentTask = { ...newTask };
            let retryCount = 0;
            let lastError = null;

            while (retryCount < 10) {
                const { data, error } = await supabaseClient
                    .from('tasks')
                    .insert([currentTask])
                    .select()
                    .single();
                
                if (!error) {
                    await this.flushTaskNotificationEmails();
                    return { success: true, data };
                }

                lastError = error;
                const errorMessage = String(error.message || '');
                const isMissingColumn = error.code === 'PGRST204'
                    || error.code === '42703'
                    || errorMessage.includes('could not find the column')
                    || /could not find (?:the )?['"]?\w+['"]? column/i.test(errorMessage)
                    || /column [^ ]+ does not exist/i.test(errorMessage)
                    || (error.status === 400 && /could not find|does not exist/i.test(errorMessage))
                    || (error.status === 400 && retryCount === 0);

                if (!isMissingColumn) {
                    break;
                }

                let errorDetails = error.details ? String(error.details) : '';
                let errorHint = error.hint ? String(error.hint) : '';
                
                const missingColumn = errorMessage.match(/['"]([a-zA-Z0-9_]+)['"]\s*column/i)?.[1]
                    || errorMessage.match(/column\s*['"]?([a-zA-Z0-9_]+)['"]?/i)?.[1]
                    || errorDetails.match(/['"]([a-zA-Z0-9_]+)['"]\s*column/i)?.[1]
                    || errorDetails.match(/column\s*['"]?([a-zA-Z0-9_]+)['"]?/i)?.[1]
                    || errorHint.match(/['"]([a-zA-Z0-9_]+)['"]\s*column/i)?.[1]
                    || errorHint.match(/column\s*['"]?([a-zA-Z0-9_]+)['"]?/i)?.[1];

                console.warn(`Retrying createTask without new columns due to missing schema (attempt ${retryCount + 1})... matched column: ${missingColumn}. Error details: msg="${errorMessage}", details="${errorDetails}", hint="${errorHint}"`);

                if (missingColumn && Object.prototype.hasOwnProperty.call(currentTask, missingColumn)) {
                    delete currentTask[missingColumn];
                } else {
                    ['department', 'sub_type', 'watchers', 'title_i18n', 'description_i18n', 'visibility', 'tags', 'visible_to', 'content_type', 'source_link', 'upload_link', 'marketing_department', 'content_links', 'submission_links', 'delivery_status', 'parent_task_id', 'task_list_id', 'repeat_type', 'repeat_interval', 'notify_via_email'].forEach(field => delete currentTask[field]);
                    
                    if (retryCount > 0 && !missingColumn) {
                        break;
                    }
                }
                retryCount++;
            }
            throw lastError;
        } catch (error) {
            console.error("createTask Error:", error?.message || error, error?.details || '', error?.code || '');
            return { success: false, error };
        }
    },
    async updateTaskStatus(taskId, status) {
        if (!supabaseClient) return { success: false };
        // Guard against corrupted / non-UUID task IDs
        const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if (!taskId || !UUID_RE.test(String(taskId).trim())) {
            console.warn('updateTaskStatus: skipped — invalid taskId:', JSON.stringify(taskId));
            return { success: false, error: new Error('Invalid task ID') };
        }
        let lastError;
        for (let attempt = 0; attempt < 2; attempt += 1) {
            try {
                // Only request fields needed by the caller. Some installations
                // can briefly have a stale PostgREST schema cache while the
                // completion-approval columns are being deployed; selecting an
                // unrelated column would make an otherwise valid status update
                // fail with HTTP 400.
                const { data, error } = await supabaseClient.rpc('change_task_status', {
                    p_task_id: taskId,
                    p_status: status
                });
                if (error) throw error;
                await this.flushTaskNotificationEmails();
                return { success: true, data };
            } catch (error) {
                if (isMissingRpcError(error)) {
                    const { data, error: fallbackError } = await supabaseClient.from('tasks').update({ status }).eq('id', taskId).select('id,status').single();
                    if (!fallbackError) return { success: true, data, compatibilityFallback: true };
                }
                lastError = error;
                const message = String(error?.message || error || '').toLowerCase();
                const isTransient = message.includes('failed to fetch') || message.includes('network') || message.includes('connection') || message.includes('timeout');
                if (attempt > 0 || !isTransient) break;
                await new Promise(resolve => setTimeout(resolve, 300));
                try {
                    const { data: currentTask, error: checkError } = await supabaseClient.from('tasks').select('status').eq('id', taskId).maybeSingle();
                    if (!checkError && currentTask?.status === status) {
                        await this.flushTaskNotificationEmails();
                        return { success: true };
                    }
                } catch (_) { /* Retry the idempotent status update below. */ }
            }
        }
        console.error("updateTaskStatus Error:", lastError);
        return { success: false, error: lastError };
    },
    async completeTask(taskId) {
        return this.updateTaskStatus(taskId, 'completed');
    },
    async fetchMyDay() {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient.rpc('get_my_day');
            if (error) throw error;
            return Array.isArray(data) ? data : (data ? [data] : []);
        } catch (error) {
            console.error('fetchMyDay Error:', error);
            return [];
        }
    },
    async fetchProjectCommandCenter(options = {}) {
        if (!supabaseClient) return { success: false, data: [], error: new Error('Supabase not initialized') };
        try {
            const limit = Math.min(Math.max(Number(options.limit || 50), 1), 100);
            const { data, error } = await supabaseClient.rpc('list_project_command_center', {
                p_limit: limit,
                p_only_attention: options.onlyAttention === true,
                p_upcoming_days: options.upcomingDays == null ? null : Math.max(Number(options.upcomingDays) || 0, 0)
            });
            if (error) throw error;
            return { success: true, data: Array.isArray(data) ? data : [] };
        } catch (error) {
            console.error('fetchProjectCommandCenter Error:', error);
            return { success: false, data: [], error };
        }
    },
    async fetchProjectAttentionNeeded(limit = 20) {
        if (!supabaseClient) return { success: false, data: [], error: new Error('Supabase not initialized') };
        try {
            const { data, error } = await supabaseClient.rpc('list_attention_needed', { p_limit: Math.min(Math.max(Number(limit) || 20, 1), 100) });
            if (error) throw error;
            return { success: true, data: Array.isArray(data) ? data : [] };
        } catch (error) {
            console.error('fetchProjectAttentionNeeded Error:', error);
            return { success: false, data: [], error };
        }
    },
    async fetchProjectUpcomingEvents(days = 30, limit = 20) {
        if (!supabaseClient) return { success: false, data: [], error: new Error('Supabase not initialized') };
        try {
            const { data, error } = await supabaseClient.rpc('list_upcoming_events', {
                p_days: Math.min(Math.max(Number(days) || 30, 0), 365),
                p_limit: Math.min(Math.max(Number(limit) || 20, 1), 100)
            });
            if (error) throw error;
            return { success: true, data: Array.isArray(data) ? data : [] };
        } catch (error) {
            console.error('fetchProjectUpcomingEvents Error:', error);
            return { success: false, data: [], error };
        }
    },
    async fetchProjectHealth(projectId) {
        if (!supabaseClient || !projectId) return { success: false, error: new Error('Project is required.') };
        try {
            const { data, error } = await supabaseClient.rpc('get_project_health', { p_project_id: projectId });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error('fetchProjectHealth Error:', error);
            return { success: false, error };
        }
    },
    async fetchProjectOperationalSummary(projectId) {
        if (!supabaseClient || !projectId) return { success: false, error: new Error('Project is required.') };
        try {
            const { data, error } = await supabaseClient.rpc('get_project_operational_summary', { p_project_id: projectId });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error('fetchProjectOperationalSummary Error:', error);
            return { success: false, error };
        }
    },
    async fetchProjectCompletionReadiness(projectId) {
        if (!supabaseClient || !projectId) return { success: false, error: new Error('Project is required.') };
        try {
            const { data, error } = await supabaseClient.rpc('get_project_completion_readiness', { p_project_id: projectId });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error('fetchProjectCompletionReadiness Error:', error);
            return { success: false, error };
        }
    },
    async fetchMyCompletedToday() {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient.rpc('get_my_completed_today');
            if (error) throw error;
            return Array.isArray(data) ? data : (data ? [data] : []);
        } catch (error) {
            console.error('fetchMyCompletedToday Error:', error);
            return [];
        }
    },
    async executeCrmContactDiscussionTask(taskId, action, category = null, note = null) {
        if (!supabaseClient || !taskId) return { success: false, error: new Error('Task is required.') };
        try {
            const { data, error } = await supabaseClient.rpc('execute_crm_contact_discussion_task', {
                p_task_id: taskId,
                p_action: action,
                p_category: category,
                p_note: note
            });
            if (error) throw error;
            // This scoped RPC intentionally suppresses task notification emails.
            return { success: true, data };
        } catch (error) {
            console.error('executeCrmContactDiscussionTask Error:', error);
            return { success: false, error };
        }
    },
    async startTask(taskId) {
        if (!supabaseClient || !taskId) return { success: false, error: new Error('Task is required.') };
        try {
            const { data, error } = await supabaseClient.rpc('start_task', { p_task_id: taskId });
            if (error) throw error;
            await this.flushTaskNotificationEmails();
            return { success: true, data };
        } catch (error) {
            console.error('startTask Error:', error);
            return { success: false, error };
        }
    },
    async markTaskWaiting(taskId, category, relatedUserId = null, note = null) {
        if (!supabaseClient || !taskId) return { success: false, error: new Error('Task is required.') };
        try {
            const { data, error } = await supabaseClient.rpc('mark_task_waiting', {
                p_task_id: taskId,
                p_category: category,
                p_related_user_id: relatedUserId || null,
                p_note: note || null
            });
            if (error) throw error;
            await this.flushTaskNotificationEmails();
            return { success: true, data };
        } catch (error) {
            console.error('markTaskWaiting Error:', error);
            return { success: false, error };
        }
    },
    async markTaskBlocked(taskId, category, relatedUserId = null, note = null) {
        if (!supabaseClient || !taskId) return { success: false, error: new Error('Task is required.') };
        try {
            const { data, error } = await supabaseClient.rpc('mark_task_blocked', {
                p_task_id: taskId,
                p_category: category,
                p_related_user_id: relatedUserId || null,
                p_note: note || null
            });
            if (error) throw error;
            await this.flushTaskNotificationEmails();
            return { success: true, data };
        } catch (error) {
            console.error('markTaskBlocked Error:', error);
            return { success: false, error };
        }
    },
    async resumeTaskProductivity(taskId) {
        if (!supabaseClient || !taskId) return { success: false, error: new Error('Task is required.') };
        try {
            const { data, error } = await supabaseClient.rpc('resume_task', { p_task_id: taskId });
            if (error) throw error;
            await this.flushTaskNotificationEmails();
            return { success: true, data };
        } catch (error) {
            console.error('resumeTaskProductivity Error:', error);
            return { success: false, error };
        }
    },
    async completeTaskProductivity(taskId) {
        if (!supabaseClient || !taskId) return { success: false, error: new Error('Task is required.') };
        try {
            const { data, error } = await supabaseClient.rpc('complete_task_productivity', { p_task_id: taskId });
            if (error) throw error;
            await this.flushTaskNotificationEmails();
            return { success: true, data };
        } catch (error) {
            console.error('completeTaskProductivity Error:', error);
            return { success: false, error };
        }
    },
    async fetchTaskWorkStates() {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient.rpc('list_task_work_states_secure');
            if (error) throw error;
            return Array.isArray(data) ? data : (data ? [data] : []);
        } catch (error) {
            console.error('fetchTaskWorkStates Error:', error);
            return [];
        }
    },
    async fetchTaskWorkHistory(taskId) {
        if (!supabaseClient || !taskId) return [];
        try {
            const { data, error } = await supabaseClient.rpc('list_task_work_history_secure', { p_task_id: taskId });
            if (error) throw error;
            return Array.isArray(data) ? data : (data ? [data] : []);
        } catch (error) {
            console.error('fetchTaskWorkHistory Error:', error);
            return [];
        }
    },
    async fetchTaskDependencies(taskId) {
        if (!supabaseClient || !taskId) return [];
        try {
            const { data, error } = await supabaseClient.rpc('list_task_dependencies_secure', { p_task_id: taskId });
            if (error) throw error;
            return Array.isArray(data) ? data : (data ? [data] : []);
        } catch (error) {
            console.error('fetchTaskDependencies Error:', error);
            return [];
        }
    },
    async createTaskDependency(predecessorTaskId, successorTaskId) {
        if (!supabaseClient || !predecessorTaskId || !successorTaskId) return { success: false, error: new Error('Both tasks are required.') };
        try {
            const { data, error } = await supabaseClient.rpc('create_task_dependency', {
                p_predecessor_task_id: predecessorTaskId,
                p_successor_task_id: successorTaskId
            });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error('createTaskDependency Error:', error);
            return { success: false, error };
        }
    },
    async removeTaskDependency(dependencyId) {
        if (!supabaseClient || !dependencyId) return { success: false, error: new Error('Dependency is required.') };
        try {
            const { data, error } = await supabaseClient.rpc('remove_task_dependency', { p_dependency_id: dependencyId });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error('removeTaskDependency Error:', error);
            return { success: false, error };
        }
    },
    async fetchTaskDependencyHistory(taskId) {
        if (!supabaseClient || !taskId) return [];
        try {
            const { data, error } = await supabaseClient.rpc('list_task_dependency_history_secure', { p_task_id: taskId });
            if (error) throw error;
            return Array.isArray(data) ? data : (data ? [data] : []);
        } catch (error) {
            console.error('fetchTaskDependencyHistory Error:', error);
            return [];
        }
    },
    async fetchTaskDependencyBlockers() {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient.rpc('list_task_dependency_blockers_secure');
            if (error) throw error;
            return Array.isArray(data) ? data : (data ? [data] : []);
        } catch (error) {
            console.error('fetchTaskDependencyBlockers Error:', error);
            return [];
        }
    },
    async completeAndHandOffTask(taskId) {
        if (!supabaseClient || !taskId) return { success: false, error: new Error('Task is required.') };
        try {
            const { data, error } = await supabaseClient.rpc('complete_and_hand_off_task', { p_task_id: taskId });
            if (error) throw error;
            await this.flushTaskNotificationEmails();
            return { success: true, data };
        } catch (error) {
            console.error('completeAndHandOffTask Error:', error);
            return { success: false, error };
        }
    },
    async reopenTask(taskId, status = 'todo') {
        return this.updateTaskStatus(taskId, status);
    },
    async fetchTaskDetails(taskId) {
        if (!supabaseClient || !taskId) return null;
        try {
            const { data, error } = await supabaseClient.rpc('get_task_secure', { p_task_id: taskId });
            if (!error) return data || null;
            if (!isMissingRpcError(error)) throw error;
            const tasks = await this.fetchTasksWithProfiles();
            return (tasks || []).find(task => String(task.id) === String(taskId)) || null;
        } catch (error) {
            console.error('fetchTaskDetails Error:', error);
            return null;
        }
    },
    async assignTask(taskId, assigneeIds = []) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const normalizedIds = [...new Set((Array.isArray(assigneeIds) ? assigneeIds : [assigneeIds]).filter(Boolean))];
            const { data, error } = await supabaseClient.rpc('assign_task', { p_task_id: taskId, p_assignee_ids: normalizedIds });
            if (error) throw error;
            await this.flushTaskNotificationEmails();
            return { success: true, data };
        } catch (error) {
            if (isMissingRpcError(error)) {
                const { data, error: fallbackError } = await supabaseClient.from('tasks')
                    .update({ assignee_id: normalizedIds[0] || null, assignee_ids: normalizedIds })
                    .eq('id', taskId).select('id,assignee_id,assignee_ids').single();
                if (!fallbackError) return { success: true, data, compatibilityFallback: true };
            }
            console.error('assignTask Error:', error);
            return { success: false, error };
        }
    },
    async submitCrmQuoteProposalFiles(taskId, links) {
        if (!supabaseClient) return { success: false };
        const { error } = await supabaseClient.rpc('submit_crm_quote_proposal_files', {
            p_task_id: taskId, p_links: links
        });
        return error ? { success: false, error } : { success: true };
    },
    async updateTask(taskId, updates) {
        if (!supabaseClient) return { success: false };
        try {
            if (updates && Object.keys(updates).length === 1 && Object.prototype.hasOwnProperty.call(updates, 'status')) {
                return this.updateTaskStatus(taskId, updates.status);
            }
            // Postgres rejects empty strings for UUID/date columns. Several task
            // fields are optional in the editor, so normalize cleared controls
            // to SQL NULL before sending the PATCH request.
            const normalizedUpdates = { ...updates };
            const nullableFields = [
                'assignee_id', 'supervisor_id', 'project_id', 'parent_task_id',
                'task_list_id', 'task_department_id', 'created_by',
                'due_date', 'start_date', 'end_date', 'completion_requested_by',
                'completion_requested_at'
            ];
            nullableFields.forEach(field => {
                if (normalizedUpdates[field] === '') normalizedUpdates[field] = null;
            });
            if (Object.prototype.hasOwnProperty.call(normalizedUpdates, 'marketing_department')) {
                normalizedUpdates.marketing_department = normalizeMarketingAccount(normalizedUpdates.marketing_department);
            }

            [
                'assignee_ids', 'watchers', 'visible_to', 'tags', 'content_links',
                'submission_links', 'file_links'
            ].forEach(field => {
                if (normalizedUpdates[field] === null || normalizedUpdates[field] === '') {
                    normalizedUpdates[field] = [];
                } else if (Array.isArray(normalizedUpdates[field])) {
                    normalizedUpdates[field] = normalizedUpdates[field].filter(value => value !== null && value !== undefined && value !== '');
                }
            });
            const secureUpdate = await supabaseClient.rpc('update_task_secure', {
                p_task_id: taskId,
                p_patch: normalizedUpdates
            });
            if (!secureUpdate.error) {
                await this.flushTaskNotificationEmails();
                return { success: true, data: secureUpdate.data };
            }
            if (!isMissingRpcError(secureUpdate.error)) throw secureUpdate.error;
            let currentUpdates = { ...normalizedUpdates };
            let retryCount = 0;
            let lastError = null;

            while (retryCount < 10) {
                if (Object.keys(currentUpdates).length === 0) {
                    await this.flushTaskNotificationEmails();
                    return { success: true };
                }

                const { error } = await supabaseClient
                    .from('tasks')
                    .update(currentUpdates)
                    .eq('id', taskId);
                
                if (!error) {
                    await this.flushTaskNotificationEmails();
                    return { success: true };
                }

                lastError = error;
                const errorMessage = String(error.message || '');
                const isMissingColumn = error.code === 'PGRST204'
                    || error.code === '42703'
                    || /could not find (?:the )?['"]?\w+['"]? column/i.test(errorMessage)
                    || /column [^ ]+ does not exist/i.test(errorMessage);

                if (!isMissingColumn) {
                    break;
                }

                let errorDetails = error.details ? String(error.details) : '';
                let errorHint = error.hint ? String(error.hint) : '';
                
                const missingColumn = errorMessage.match(/['"]([a-zA-Z0-9_]+)['"]\s*column/i)?.[1]
                    || errorMessage.match(/column\s*['"]?([a-zA-Z0-9_]+)['"]?/i)?.[1]
                    || errorDetails.match(/['"]([a-zA-Z0-9_]+)['"]\s*column/i)?.[1]
                    || errorDetails.match(/column\s*['"]?([a-zA-Z0-9_]+)['"]?/i)?.[1]
                    || errorHint.match(/['"]([a-zA-Z0-9_]+)['"]\s*column/i)?.[1]
                    || errorHint.match(/column\s*['"]?([a-zA-Z0-9_]+)['"]?/i)?.[1];

                console.warn(`Retrying updateTask without new columns due to missing schema (attempt ${retryCount + 1})... matched column: ${missingColumn}. Error details: msg="${errorMessage}", details="${errorDetails}", hint="${errorHint}"`);

                if (missingColumn && Object.prototype.hasOwnProperty.call(currentUpdates, missingColumn)) {
                    delete currentUpdates[missingColumn];
                } else {
                    ['department', 'sub_type', 'task_department_id', 'task_sub_type', 'edited_by', 'title_i18n', 'description_i18n', 'content_type', 'marketing_department', 'content_links', 'submission_links', 'delivery_status', 'file_links', 'repeat_type', 'repeat_interval', 'parent_task_id', 'task_list_id', 'tags', 'visible_to', 'visibility', 'watchers', 'source_link', 'upload_link', 'assignee_ids'].forEach(field => delete currentUpdates[field]);
                    
                    if (retryCount > 0 && !missingColumn) {
                        break;
                    }
                }
                
                retryCount++;
            }
            
            throw lastError;
        } catch (error) {
            console.error("updateTask Error:", {
                code: error?.code,
                message: error?.message,
                details: error?.details,
                hint: error?.hint,
                status: error?.status
            });
            return { success: false, error };
        }
    },
    async uploadTaskAttachment(taskId, userId, file, visibleToProjectAssignee = false, attachmentScope = 'TASK') {
        if (!supabaseClient || !taskId || !userId || !file) {
            return { success: false, error: new Error('No file selected.') };
        }
        try {
            const validationError = validateStorageUploadFile(file, 'Task attachment');
            if (validationError) throw validationError;
            const safeName = String(file.name || 'attachment').replace(/[^a-zA-Z0-9._-]/g, '_');
            const path = `${taskId}/${userId}/${Date.now()}-${safeName}`;
            const { error: uploadError } = await supabaseClient.storage
                .from('task-attachments')
                .upload(path, file, { upsert: false });
            if (uploadError) throw uploadError;
            const storageUrl = createStorageReference('task-attachments', path);

            const scope = String(attachmentScope || 'TASK').toUpperCase() === 'COMMENT' ? 'COMMENT' : 'TASK';
            let { data: attachmentRow, error: attachmentError } = await supabaseClient.rpc('register_task_attachment', {
                p_task_id: taskId,
                p_file_url: storageUrl,
                p_file_name: file.name || safeName,
                p_file_type: file.type || null,
                p_file_size: file.size || null,
                p_attachment_scope: scope,
                p_visible: visibleToProjectAssignee === true
            });
            if (attachmentError) {
                await supabaseClient.storage.from('task-attachments').remove([path]);
                throw attachmentError;
            }

            return { success: true, url: storageUrl, name: file.name || safeName, data: attachmentRow };
        } catch (error) {
            console.error('uploadTaskAttachment Error:', error);
            return { success: false, error };
        }
    },
    async deleteTaskAttachmentObjects(references) {
        if (!supabaseClient) return { success: false, error: new Error('Not connected') };
        const pathsByBucket = {};
        (references || []).forEach(ref => {
            const parsed = parseStorageReference(ref);
            if (parsed?.bucket && parsed?.path) {
                pathsByBucket[parsed.bucket] = pathsByBucket[parsed.bucket] || [];
                pathsByBucket[parsed.bucket].push(parsed.path);
            }
        });
        const buckets = Object.keys(pathsByBucket);
        if (!buckets.length) return { success: true };
        try {
            await Promise.all(buckets.map(bucket =>
                supabaseClient.storage.from(bucket).remove(pathsByBucket[bucket])
            ));
            return { success: true };
        } catch (error) {
            console.error('deleteTaskAttachmentObjects Error:', error);
            return { success: false, error };
        }
    },
    async removeTransferredTasks(items) {
        try {
            const { data, error } = await supabaseClient.rpc('remove_transferred_tasks', { p_items: items });
            if (error || data !== items.length) throw error || new Error('Unexpected task count');
            return { success: true };
        } catch (error) {
            return { success: false, error };
        }
    },
    async removeTransferredTask(taskId, handoffId) {
        // Never fall back to the permanent delete path.
        try {
            const { data, error } = await supabaseClient.rpc('remove_transferred_task', {
                p_task_id: taskId, p_handoff: handoffId
            });
            if (error || data !== true) throw error || new Error('Task no longer eligible');
            return { success: true };
        } catch (error) {
            return { success: false, error };
        }
    },
    async deleteTask(taskId) {
        if (!supabaseClient) return { success: false, error: { message: "Not connected" } };
        try {
            const secureDelete = await supabaseClient.rpc('delete_task_secure', { p_task_id: taskId });
            if (!secureDelete.error) return { success: secureDelete.data === true, data: secureDelete.data };
            if (!isMissingRpcError(secureDelete.error)) throw secureDelete.error;
            // 1. Retrieve the task record before deletion to locate any storage files
            let taskRecord = null;
            try {
                const { data } = await supabaseClient
                    .from('tasks')
                    .select('id, title, file_links, submission_links, content_links, upload_link')
                    .eq('id', taskId)
                    .maybeSingle();
                taskRecord = data;
            } catch (err) {
                console.warn('Could not fetch task record prior to deletion:', err);
            }

            // 2. Retrieve comment attachments
            let commentAttachments = [];
            try {
                const { data: comments } = await supabaseClient
                    .from('task_comments')
                    .select('attachments')
                    .eq('task_id', taskId);
                if (Array.isArray(comments)) {
                    comments.forEach(c => {
                        if (Array.isArray(c.attachments)) {
                            c.attachments.forEach(a => {
                                const url = typeof a === 'string' ? a : (a?.url || a?.file_url);
                                if (url) commentAttachments.push(url);
                            });
                        }
                    });
                }
            } catch (err) {
                console.warn('Could not fetch comment attachments prior to deletion:', err);
            }

            // 3. Retrieve task_attachments rows
            let dbAttachmentUrls = [];
            try {
                const { data: dbRows } = await supabaseClient
                    .from('task_attachments')
                    .select('file_url')
                    .eq('task_id', taskId);
                if (Array.isArray(dbRows)) {
                    dbAttachmentUrls = dbRows.map(r => r.file_url).filter(Boolean);
                }
            } catch (err) {
                console.warn('Could not fetch task_attachments prior to deletion:', err);
            }

            // 4. Collect all storage references
            const allReferences = [
                ...(taskRecord?.file_links || []),
                ...(taskRecord?.submission_links || []),
                ...(taskRecord?.content_links || []),
                taskRecord?.upload_link,
                ...commentAttachments,
                ...dbAttachmentUrls
            ].filter(Boolean);

            const hrDocPaths = [];
            const taskAttachmentPaths = [];

            for (const ref of allReferences) {
                const parsed = parseStorageReference(ref);
                if (parsed?.bucket === 'hr-documents' && parsed.path) {
                    hrDocPaths.push(parsed.path);
                } else if (parsed?.bucket === 'task-attachments' && parsed.path) {
                    taskAttachmentPaths.push(parsed.path);
                }
            }

            // 5. Clean up physical objects in hr-documents
            if (hrDocPaths.length > 0) {
                try {
                    await supabaseClient.storage.from('hr-documents').remove([...new Set(hrDocPaths)]);
                } catch (storageErr) {
                    console.warn('Could not delete hr-documents storage objects:', storageErr);
                }
            }

            // 6. Clean up physical objects in task-attachments bucket
            if (taskAttachmentPaths.length > 0) {
                try {
                    await supabaseClient.storage.from('task-attachments').remove([...new Set(taskAttachmentPaths)]);
                } catch (storageErr) {
                    console.warn('Could not delete task-attachments storage objects:', storageErr);
                }
            }

            // 7. Purge entire directory for this task in task-attachments bucket (${taskId}/)
            try {
                const { data: rootItems } = await supabaseClient.storage
                    .from('task-attachments')
                    .list(taskId, { limit: 100 });

                if (Array.isArray(rootItems) && rootItems.length > 0) {
                    const folderFilePaths = [];
                    for (const item of rootItems) {
                        if (item.id) {
                            folderFilePaths.push(`${taskId}/${item.name}`);
                        } else {
                            const { data: subItems } = await supabaseClient.storage
                                .from('task-attachments')
                                .list(`${taskId}/${item.name}`, { limit: 100 });
                            if (Array.isArray(subItems)) {
                                subItems.forEach(sub => {
                                    if (sub.name) folderFilePaths.push(`${taskId}/${item.name}/${sub.name}`);
                                });
                            }
                        }
                    }
                    if (folderFilePaths.length > 0) {
                        await supabaseClient.storage.from('task-attachments').remove(folderFilePaths);
                    }
                }
            } catch (folderErr) {
                console.warn('Could not purge folder in task-attachments storage:', folderErr);
            }

            // 8. Explicitly delete dependent child records across tables
            try {
                await Promise.allSettled([
                    supabaseClient.from('task_attachments').delete().eq('task_id', taskId),
                    supabaseClient.from('task_comments').delete().eq('task_id', taskId),
                    supabaseClient.from('task_email_outbox').delete().eq('task_id', taskId),
                    supabaseClient.from('notifications').delete().eq('task_id', taskId),
                    taskRecord?.title
                        ? supabaseClient.from('notifications').delete().filter('metadata->>task_title', 'eq', taskRecord.title)
                        : Promise.resolve()
                ]);
            } catch (dbErr) {
                console.warn('Explicit child record deletion error:', dbErr);
            }

            // 9. Delete the task row
            const { error } = await supabaseClient.from('tasks').delete().eq('id', taskId);
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("deleteTask Error:", error);
            return { success: false, error };
        }
    },
    async fetchTaskComments(taskId) {
        if (!supabaseClient) return [];
        try {
            let { data, error } = await supabaseClient.rpc('list_task_comments_secure', { p_task_id: taskId });
            if (isMissingRpcError(error)) {
                ({ data, error } = await supabaseClient
                .from('task_comments')
                .select('*')
                .eq('task_id', taskId)
                .order('created_at', { ascending: true }));
            }
            if (error) throw error;

            const comments = Array.isArray(data) ? data : [];
            const userIds = [...new Set(comments.map(comment => comment.user_id).filter(Boolean))];
            const cachedProfiles = [
                ...Object.values(window.companyEmployeeNamesById || {}),
                ...(window.taskAllUsersCache || []),
                ...(window.usersCache || [])
            ];
            const profileMap = new Map(cachedProfiles.filter(profile => profile?.id).map(profile => [String(profile.id), profile]));

            if (userIds.length) {
                let profileResult = await supabaseClient
                    .from('profiles')
                    .select('id, full_name, display_name, display_name_ar, role, avatar_url')
                    .in('id', userIds);
                if (profileResult.error) {
                    profileResult = await supabaseClient
                        .from('profiles')
                        .select('id, full_name, role')
                        .in('id', userIds);
                }
                if (profileResult.error) console.warn('Task comment author names are unavailable:', profileResult.error?.message || profileResult.error);
                (profileResult.data || []).forEach(profile => {
                    const cached = profileMap.get(String(profile.id)) || {};
                    profileMap.set(String(profile.id), { ...cached, ...profile });
                });
            }

            return Promise.all(comments.map(async comment => {
                const attachments = Array.isArray(comment.attachments) ? comment.attachments : [];
                const resolvedAttachments = await Promise.all(attachments.map(async attachment => ({
                    ...attachment,
                    url: await this.resolveStorageReference(attachment?.url)
                })));
                const authorProfile = profileMap.get(String(comment.user_id)) || { id: comment.user_id };
                return {
                    ...comment,
                    user: applyI18nGetters({ ...authorProfile }),
                    attachments: resolvedAttachments.filter(attachment => attachment.url)
                };
            }));
        } catch (error) {
            console.error("fetchTaskComments Error:", error);
            return [];
        }
    },
    async addTaskComment(taskId, userId, content, attachments = []) {
        if (!supabaseClient) return { success: false };
        try {
            const normalizedContent = String(content || '').trim();
            const secure = await supabaseClient.rpc('add_task_comment', {
                p_task_id: taskId,
                p_content: normalizedContent,
                p_attachments: Array.isArray(attachments) ? attachments : []
            });
            if (!secure.error) {
                await this.flushTaskNotificationEmails();
                return { success: true, data: secure.data };
            }
            // Never fall back to a direct table write: the RPC is the authoritative
            // path that enforces task visibility, attachment references, and activity.
            throw secure.error;
        } catch (error) {
            console.error("addTaskComment Error:", error);
            return { success: false, error };
        }
    },
    // ==========================================
    // EMPLOYEE DOCUMENTS UPLOAD
    // ==========================================
    // Scope metadata at the database boundary. Binary files are fetched only on demand.
    async fetchDocumentRegister(source, employeeIds) {
        if (!supabaseClient || (employeeIds !== null && (!Array.isArray(employeeIds) || !employeeIds.length))) return null;
        const docFields = 'id,document_id,employee_id,doc_name,doc_type,owner_name,owner_email,responsible_name,responsible_email,expiration_date,owner_phone,last_notification_status,last_notified_at,last_notification_error';
        const configs = {
            documents: ['employee_documents', docFields, ',employee_document_reviews(id,decision,submitted_by,reviewed_at,reason)'],
            contracts: ['contracts', 'id,employee_id,end_date,contract_type', ',is_archived'],
            reminders: ['reminders', 'id,renewal_key,due_date,user_id', '']
        };
        if (!Object.hasOwn(configs,source)) return null;
        const [table,columns,extra] = configs[source];
        if (source==='reminders' && employeeIds?.length!==1) return null;
        const read = async extended=>{
            const result = [];
            const groups = [];
            if (employeeIds===null) groups.push(null);
            else for (let i=0;i<employeeIds.length;i+=75) groups.push(employeeIds.slice(i,i+75));
            for (const group of groups) {
                let offset = 0;
                for (;;) {
                    let query = supabaseClient.from(table).select(columns+(extended?extra:''),{count:'exact'}).order('id');
                    if (source==='reminders') query = query.eq('user_id',group[0]).eq('status','pending').not('renewal_key','is',null);
                    else if (group) query = query.in('employee_id',group);
                    if (extended && source==='documents') query = query.is('employee_document_reviews.superseded_at',null);
                    if (extended && source==='contracts') query = query.or('is_archived.is.null,is_archived.eq.false');
                    const {data,error,count} = await query.range(offset,offset+249);
                    if (error) throw error;
                    if (!Array.isArray(data) || !Number.isInteger(count)) return null;
                    result.push(...data);
                    offset += data.length;
                    if (offset===count) break;
                    if (!data.length || offset>count) return null;
                }
            }
            return result;
        };
        try { return await read(true); }
        catch (error) {
            // Older installations can still display the register without reviews.
            if (extra && ['PGRST200','PGRST204','42703','42P01'].includes(error?.code)) {
                try { return await read(false); } catch { return null; }
            }
            return null;
        }
    },
    async reviewEmployeeDocument(documentId,version,decision,reason) {
        try {
            const {data,error} = await supabaseClient.rpc('review_employee_document',{
                p_document:documentId,p_version:version,p_decision:decision,p_reason:reason
            });
            return !error && data===true;
        } catch { return false; }
    },
    async fetchEmployeeDocumentFile(documentId, employeeId) {
        if (!supabaseClient || !documentId || !employeeId) return {success:false};
        try {
            const {data,error} = await supabaseClient.from('employee_documents')
                .select('doc_base64,doc_type').eq('id',documentId).eq('employee_id',employeeId).single();
            return {success:!error && !!data,data};
        } catch { return {success:false}; }
    },
    async uploadEmployeeDocument(employeeId, documentRecord) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient
                .from('employee_documents')
                .insert([{ 
                    employee_id: employeeId,
                    doc_name: documentRecord.documentName,
                    owner_name: documentRecord.ownerName,
                    owner_email: documentRecord.ownerEmail || null,
                    responsible_name: documentRecord.responsibleName,
                    responsible_email: documentRecord.responsibleEmail,
                    expiration_date: documentRecord.expirationDate,
                    notified_30_days: true,
                    owner_phone: documentRecord.ownerPhone || null,
                    doc_type: documentRecord.fileType,
                    doc_base64: documentRecord.fileBase64
                }])
                .select('id')
                .single();
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error("uploadEmployeeDocument Error:", error);
            return { success: false, error };
        }
    },
    async notifyEmployeeDocumentExpiry(documentId) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const { data, error } = await supabaseClient.functions.invoke('document-expiry-notifier', {
                body: { documentId }
            });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error("notifyEmployeeDocumentExpiry Error:", error);
            return { success: false, error };
        }
    },
    async replaceEmployeeDocument(documentId, version, fields, fileType, fileBase64) {
        try {
            const { data, error } = await supabaseClient.rpc('replace_employee_document', {
                p_document: documentId, p_version: version, p_fields: fields, p_type: fileType, p_file: fileBase64
            });
            return { success: !error && data === true, code: error?.code };
        } catch {
            return { success: false };
        }
    },
    async updateEmployeeDocument(documentId, documentRecord) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const { data, error } = await supabaseClient
                .from('employee_documents')
                .update({
                    doc_name: documentRecord.documentName,
                    owner_name: documentRecord.ownerName,
                    owner_email: documentRecord.ownerEmail || null,
                    responsible_name: documentRecord.responsibleName,
                    responsible_email: documentRecord.responsibleEmail,
                    expiration_date: documentRecord.expirationDate,
                    owner_phone: documentRecord.ownerPhone || null
                })
                .eq('id', documentId)
                .select('id')
                .single();
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error("updateEmployeeDocument Error:", error);
            return { success: false, error };
        }
    },
    async deleteEmployeeDocument(documentId) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const { data, error } = await supabaseClient
                .from('employee_documents')
                .delete()
                .eq('id', documentId)
                .select('id')
                .single();
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error("deleteEmployeeDocument Error:", error);
            return { success: false, error };
        }
    },
    // ==========================================
    // EXPENSES
    // ==========================================
    async fetchExpenses(employeeId = null) {
        if (!supabaseClient) return [];
        try {
            let query = supabaseClient.from('expenses').select('*').order('created_at', { ascending: false });
            const scopedIds = Array.isArray(employeeId) ? employeeId.filter(Boolean) : (employeeId ? [employeeId] : []);
            if (scopedIds.length) query = query.in('employee_id', scopedIds);
            else if (Array.isArray(employeeId)) return [];
            const { data, error } = await query;
            if (error) throw error;
            return (Array.isArray(data) ? data.map(applyI18nGetters) : applyI18nGetters(data));
        } catch (error) {
            console.error("fetchExpenses Error:", error);
            return [];
        }
    },
    async submitExpense(employeeId, amount, description, receiptBase64) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient
                .from('expenses')
                .insert([{ employee_id: employeeId, amount, description, receipt_base64: receiptBase64 }]);
            if (error) throw error;
            await this.flushTaskNotificationEmails();
            return { success: true };
        } catch (error) {
            console.error("submitExpense Error:", error);
            return { success: false, error };
        }
    },
    async updateExpenseStatus(expenseId, status) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient
                .from('expenses')
                .update({ status })
                .eq('id', expenseId)
                .select();
            if (error) throw error;
            if (!data || data.length === 0) throw new Error("No rows updated. You might lack permissions (RLS).");
            return { success: true };
        } catch (error) {
            console.error("updateExpenseStatus Error:", error);
            return { success: false, error };
        }
    },
    // ==========================================
    // NOTIFICATIONS
    // ==========================================
    async getMyNotificationSoundPreference() {
        if (!supabaseClient) return { success: false, enabled: true, error: new Error('Not connected') };
        try {
            const { data, error } = await supabaseClient
                .from('user_notification_preferences')
                .select('sound_enabled')
                .maybeSingle();
            if (error) throw error;
            return { success: true, enabled: data?.sound_enabled !== false };
        } catch (error) {
            console.error('getMyNotificationSoundPreference Error:', error?.message || error);
            return { success: false, enabled: true, error };
        }
    },
    async setMyNotificationSoundPreference(enabled) {
        if (!supabaseClient) return { success: false, error: new Error('Not connected') };
        try {
            const { data: authData, error: authError } = await supabaseClient.auth.getUser();
            if (authError) throw authError;
            const userId = authData?.user?.id;
            if (!userId) throw new Error('Authentication required');
            const { data, error } = await supabaseClient
                .from('user_notification_preferences')
                .upsert({ user_id: userId, sound_enabled: enabled === true }, { onConflict: 'user_id' })
                .select('sound_enabled')
                .single();
            if (error) throw error;
            return { success: true, enabled: data.sound_enabled === true };
        } catch (error) {
            console.error('setMyNotificationSoundPreference Error:', error?.message || error);
            return { success: false, error };
        }
    },
    async getMyEmailNotificationPreference() {
        if (!supabaseClient) return { success: false, enabled: false, error: new Error('Not connected') };
        try {
            const { data, error } = await supabaseClient
                .from('user_notification_preferences')
                .select('email_enabled')
                .maybeSingle();
            if (error) throw error;
            return { success: true, enabled: data?.email_enabled === true };
        } catch (error) {
            console.error('getMyEmailNotificationPreference Error:', error?.message || error);
            return { success: false, enabled: false, error };
        }
    },
    async setMyEmailNotificationPreference(enabled) {
        if (!supabaseClient) return { success: false, error: new Error('Not connected') };
        try {
            const { data: authData, error: authError } = await supabaseClient.auth.getUser();
            if (authError) throw authError;
            const userId = authData?.user?.id;
            if (!userId) throw new Error('Authentication required');
            const { data, error } = await supabaseClient
                .from('user_notification_preferences')
                .upsert({ user_id: userId, email_enabled: enabled === true }, { onConflict: 'user_id' })
                .select('email_enabled')
                .single();
            if (error) throw error;
            return { success: true, enabled: data.email_enabled === true };
        } catch (error) {
            console.error('setMyEmailNotificationPreference Error:', error?.message || error);
            return { success: false, error };
        }
    },
    async fetchNotifications(userIdOrOptions = null) {
        const options = userIdOrOptions && typeof userIdOrOptions === 'object' ? userIdOrOptions : {};
        const unavailable = options.reportFailure ? null : [];
        if (!supabaseClient) return unavailable;
        try {
            // The backend derives the caller from auth.uid(). Keep accepting
            // the legacy user-id argument for web compatibility, but never
            // send it to Supabase as an authorization input.
            const { data, error } = await supabaseClient.rpc('list_my_notifications', {
                p_limit: options.limit || 20,
                p_before: options.before || null,
                p_unread_only: options.unreadOnly === true
            });
            if (error) throw error;
            if (!Array.isArray(data)) return unavailable;
            const notifications = data.map(applyI18nGetters);
            return await Promise.all(notifications.map(async notification => {
                const metadata = notification.metadata && typeof notification.metadata === 'object' ? notification.metadata : {};
                const attachmentLinks = Array.isArray(metadata.attachment_links) ? metadata.attachment_links : [];
                const resolvedLinks = attachmentLinks.length && options.resolveAttachments !== false
                    ? await this.resolveStorageReferences(attachmentLinks)
                    : [];
                return {
                    ...notification,
                    metadata: { ...metadata, attachment_links: resolvedLinks.filter(Boolean) }
                };
            }));
        } catch (error) {
            console.error("fetchNotifications Error:", error);
            return unavailable;
        }
    },
    async createNotification(userId, message, taskId = null) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient.rpc('create_notification_secure', {
                p_recipient_id: userId,
                p_message: message,
                p_task_id: taskId || null
            });
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("createNotification Error:", error);
            return { success: false, error };
        }
    },
    async flushTaskNotificationEmails() {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.functions.invoke('task-notification-email', { body: {} });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            // In-app notifications are already persisted by the database trigger.
            // Email delivery can be retried later from the outbox.
            console.warn('Task email delivery deferred:', error?.message || error);
            return { success: false, error };
        }
    },
    async markNotificationRead(id) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.rpc('mark_notification_read', { p_notification_id: id });
            if (error) throw error;
            return { success: data === true };
        } catch (error) {
            console.error("markNotificationRead Error:", error);
            return { success: false, error };
        }
    },
    async markNotificationsRead(userId) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.rpc('mark_all_notifications_read');
            if (error) throw error;
            return { success: true, count: Number(data || 0) };
        } catch (error) {
            console.error("markNotificationsRead Error:", error);
            return { success: false, error };
        }
    },
    async fetchNotification(id) {
        if (!supabaseClient) return null;
        try {
            const { data, error } = await supabaseClient.rpc('get_my_notification', { p_notification_id: id });
            if (error) throw error;
            const row = Array.isArray(data) ? data[0] : data;
            return row ? applyI18nGetters(row) : null;
        } catch (error) {
            console.error('fetchNotification Error:', error);
            return null;
        }
    },
    async getUnreadNotificationCount(unavailable = 0) {
        if (!supabaseClient) return unavailable;
        try {
            const { data, error } = await supabaseClient.rpc('get_my_unread_notification_count');
            if (error) throw error;
            return data != null && Number.isSafeInteger(Number(data)) && Number(data) >= 0 ? Number(data) : unavailable;
        } catch (error) {
            console.error('getUnreadNotificationCount Error:', error);
            return unavailable;
        }
    },
    async deleteNotification(id) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.rpc('delete_my_notification', { p_notification_id: id });
            if (error) throw error;
            return { success: data === true };
        } catch (error) {
            console.error('deleteNotification Error:', error);
            return { success: false, error };
        }
    },
    // ==========================================
    // ADVANCED PAYROLL
    // ==========================================
    async insertPayroll(employeeId, monthYear, baseSalary, overtimePay, deductions, netPay) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient
                .from('payroll')
                .insert([{ 
                    employee_id: employeeId, 
                    month_year: monthYear,
                    base_salary: baseSalary,
                    overtime_pay: overtimePay,
                    deductions: deductions,
                    net_pay: netPay
                }]);
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("insertPayroll Error:", error);
            return { success: false, error };
        }
    },
    // ==========================================
    // Contracts (New)
    // ==========================================
    async fetchContractByEmployeeId(employeeId) {
        if (!supabaseClient) return null;
        try {
            const { data, error } = await supabaseClient
                .from('contracts')
                .select('*')
                .eq('employee_id', employeeId)
                .order('created_at', { ascending: false })
                .limit(1)
                .maybeSingle();
            if (error) throw error;
            return data || null;
        } catch (error) {
            console.error("fetchContractByEmployeeId Error:", error);
            return null;
        }
    },
    async deleteContractByEmployeeId(employeeId) {
        if (!supabaseClient) return { success: false, error: { message: 'Database not initialized' } };
        try {
            const { error } = await supabaseClient.from('contracts').delete().eq('employee_id', employeeId);
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("deleteContractByEmployeeId Error:", error);
            return { success: false, error };
        }
    },
    async upsertContract(contractData) {
        if (!supabaseClient) return { success: false };
        try {
            let error, data;
            if (contractData.id) {
                const res = await supabaseClient.from('contracts').update(contractData).eq('id', contractData.id).select().single();
                error = res.error;
                data = res.data;
            } else {
                const res = await supabaseClient.from('contracts').insert([contractData]).select().single();
                error = res.error;
                data = res.data;
            }
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error("upsertContract Error:", error);
            return { success: false, error };
        }
    },
    async uploadContractPolicy(employeeId, file) {
        if (!supabaseClient || !file) return { success: false, error: new Error('No document selected') };
        try {
            const validationError = validateStorageUploadFile(file, 'Contract document');
            if (validationError) throw validationError;
            const safeName = String(file.name || 'policy-document').replace(/[^a-zA-Z0-9._-]/g, '_');
            const path = `${employeeId}/${Date.now()}-${safeName}`;
            const { error: uploadError } = await supabaseClient.storage.from('contract-documents').upload(path, file, { upsert: false });
            if (uploadError) throw uploadError;
            return { success: true, url: createStorageReference('contract-documents', path) };
        } catch (error) {
            console.error('uploadContractPolicy Error:', error);
            return { success: false, error };
        }
    },
    async fetchContractDocuments(contractId) {
        if (!supabaseClient || !contractId) return [];
        try {
            const { data, error } = await supabaseClient.rpc('list_contract_documents_secure', { p_contract_id: contractId });
            if (error) throw error;
            return (data || []).map(applyI18nGetters);
        } catch (error) {
            console.error('fetchContractDocuments Error:', error);
            return [];
        }
    },
    async addContractDocument(contractId, employeeId, fileUrl, fileName, documentType = 'policy', uploadedBy = null, fileType = null, fileSize = null) {
        if (!supabaseClient || !contractId || !employeeId || !fileUrl) return { success: false };
        try {
            const { data, error } = await supabaseClient.rpc('register_contract_document_secure', {
                p_contract_id: contractId,
                p_employee_id: employeeId,
                p_file_url: fileUrl,
                p_file_name: fileName || 'Contract document',
                p_document_type: documentType || 'contract_attachment',
                p_file_type: fileType || null,
                p_file_size: Number.isFinite(Number(fileSize)) ? Number(fileSize) : null
            });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error('addContractDocument Error:', error);
            return { success: false, error };
        }
    },
    // ==========================================
    // Messaging (New)
    // ==========================================
    async fetchAllProfiles(forceRefresh = false) {
        if (!supabaseClient) return [];
        if (!forceRefresh && appCache.profiles.data && (Date.now() - appCache.profiles.time < CACHE_TTL)) {
            return appCache.profiles.data;
        }
        try {
            const { data, error } = await supabaseClient
                .from('profiles')
                .select('id, emp_index, full_name, display_name_ar, role, avatar_url, job_title, job_title_ar, department_id, manager_id, last_login, is_active')
                .eq('is_active', true);
            if (error) throw error;
            const mapped = (data || []).map(applyI18nGetters);
            appCache.profiles = { data: mapped, time: Date.now() };
            return mapped;
        } catch (error) {
            console.error("fetchAllProfiles Error:", error);
            return [];
        }
    },
    async fetchReminders(userId) {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient
                .from('reminders')
                .select('*')
                .eq('user_id', userId)
                .order('due_date', { ascending: true });
            if (error) throw error;
            return (data || []).map(applyI18nGetters);
        } catch (error) {
            console.error("fetchReminders Error:", error);
            return [];
        }
    },
    async createReminder(reminderData) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient
                .from('reminders')
                .insert([reminderData]);
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("createReminder Error:", error);
            return { success: false, error };
        }
    },
    async updateReminderStatus(id, status) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient
                .from('reminders')
                .update({ status })
                .eq('id', id);
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("updateReminderStatus Error:", error);
            return { success: false, error };
        }
    },
    async deleteReminder(id) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient
                .from('reminders')
                .delete()
                .eq('id', id);
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("deleteReminder Error:", error);
            return { success: false, error };
        }
    },
    // ==========================================
    // Phase 2 Features
    // ==========================================
    async updateLastLogin(userId) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient.from('profiles').update({ last_login: new Date().toISOString() }).eq('id', userId);
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("updateLastLogin Error:", error);
            return { success: false, error };
        }
    },
    async fetchTodayAttendance(employeeId, { unavailable = null } = {}) {
        if (!supabaseClient) return unavailable;
        try {
            const today = getRiyadhDateISO();
            const { data, error } = await supabaseClient
                .from('attendance')
                .select('id, employee_id, date, clock_in_time, clock_out_time')
                .eq('employee_id', employeeId)
                .eq('date', today)
                .order('clock_out_time', { ascending: false, nullsFirst: true })
                .order('clock_in_time', { ascending: false })
                .limit(1)
                .maybeSingle();
            if (error) throw error;
            return data || null;
        } catch (error) {
            console.error("fetchTodayAttendance Error:", error);
            return unavailable;
        }
    },
    async fetchAttendanceByEmployee(employeeId) {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient
                .from('attendance')
                .select('*')
                .eq('employee_id', employeeId)
                .order('date', { ascending: false });
            if (error) throw error;
            return (data || []).map(applyI18nGetters);
        } catch (error) {
            console.error("fetchAttendanceByEmployee Error:", error);
            return [];
        }
    },
    async fetchAllAttendance() {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient
                .from('attendance')
                .select('*')
                .order('date', { ascending: false });
            if (error) throw error;
            return (data || []).map(applyI18nGetters);
        } catch (error) {
            console.error("fetchAllAttendance Error:", error);
            return [];
        }
    },
    async clockIn(employeeId, location) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.rpc('clock_in_with_previous_day_auto_clockout', {
                p_employee_id: employeeId,
                p_location: location
            });
            if (error) throw error;
            const attendance = Array.isArray(data) ? data[0] : data;
            if (!attendance) throw new Error('Clock-in was not saved.');
            return { success: true, data: attendance };
        } catch (error) {
            console.error("clockIn Error:", error);
            return { success: false, error };
        }
    },
    async uploadAttendanceClockOutPhoto(attendanceId, employeeId, photoBlob) {
        if (!supabaseClient || !photoBlob) return { success: false };
        try {
            const path = `${employeeId}/${attendanceId}/${Date.now()}.jpg`;
            const { error } = await supabaseClient.storage
                .from('attendance-clockout-photos')
                .upload(path, photoBlob, { contentType: 'image/jpeg', upsert: false });
            if (error) throw error;
            return { success: true, path };
        } catch (error) {
            console.error('uploadAttendanceClockOutPhoto Error:', error);
            return { success: false, error };
        }
    },

    async deleteAttendanceClockOutPhoto(path) {
        if (!supabaseClient || !path) return;
        try {
            await supabaseClient.storage.from('attendance-clockout-photos').remove([path]);
        } catch (error) {
            console.warn('deleteAttendanceClockOutPhoto Error:', error);
        }
    },

    async clockOut(attendanceId, location, type, overtimeHours, locationDetails = null) {
        if (!supabaseClient || !attendanceId || !locationDetails?.employeeId || !locationDetails.clockInTime) return { success: false };
        try {
            const updates = {
                clock_out_time: new Date().toISOString(),
                clock_out_location: location,
                clock_out_type: type,
                overtime_hours: overtimeHours
            };
            if (type === 'ORDER' && locationDetails) {
                updates.order_location_latitude = locationDetails.latitude;
                updates.order_location_longitude = locationDetails.longitude;
                updates.order_location_accuracy = locationDetails.accuracy;
                updates.order_location_shared_at = locationDetails.capturedAt;
                updates.order_location_photo_path = locationDetails.photoPath;
            }
            const { data, error } = await supabaseClient
                .from('attendance')
                .update(updates)
                .eq('id', attendanceId)
                .eq('employee_id', locationDetails.employeeId)
                .eq('clock_in_time', locationDetails.clockInTime)
                .eq('date', getRiyadhDateISO(new Date(updates.clock_out_time)))
                .is('clock_out_time', null)
                .select('id, employee_id, date, clock_in_time, clock_out_time, clock_out_type, overtime_hours')
                .maybeSingle();
            if (error) throw error;
            if (!data?.clock_out_time) return { success: false, stale: true };
            return { success: true, data };
        } catch (error) {
            console.error("clockOut Error:", error);
            return { success: false, error };
        }
    },

    async updateAttendancePunch(attendanceId, punchType, changes = {}) {
        if (!supabaseClient || !attendanceId) return { success: false };
        try {
            const type = String(punchType || '').toUpperCase();
            const punchTime = new Date(changes.punchTime);
            if (!['IN', 'OUT'].includes(type) || Number.isNaN(punchTime.getTime())) {
                throw new Error('A valid attendance time is required.');
            }
            const location = String(changes.location || '').trim();
            let isGoogleMapsLink = false;
            try {
                const url = new URL(location);
                const host = url.hostname.toLowerCase().replace(/^www\./, '');
                const googleDomain = host === 'google.com'
                    || host.endsWith('.google.com')
                    || /^google\.[a-z.]+$/.test(host)
                    || /^[a-z0-9-]+\.google\.[a-z.]+$/.test(host);
                isGoogleMapsLink = ['http:', 'https:'].includes(url.protocol) && (
                    host === 'maps.app.goo.gl'
                    || (host === 'goo.gl' && url.pathname.startsWith('/maps'))
                    || (googleDomain && (host.startsWith('maps.') || url.pathname.startsWith('/maps')))
                );
            } catch (_) {
                isGoogleMapsLink = false;
            }
            if (!isGoogleMapsLink) {
                throw new Error('Attendance location must be a valid Google Maps link.');
            }
            const updates = type === 'IN'
                ? {
                    date: String(changes.localDate || '').slice(0, 10),
                    clock_in_time: punchTime.toISOString(),
                    clock_in_location: location
                }
                : {
                    clock_out_time: punchTime.toISOString(),
                    clock_out_location: location,
                    clock_out_type: changes.clockOutType || null,
                    overtime_hours: Math.max(0, Number(changes.overtimeHours) || 0)
                };
            let updateQuery = supabaseClient
                .from('attendance')
                .update(updates)
                .eq('id', attendanceId);
            if (type === 'OUT' && changes.onlyIfOpen) {
                updateQuery = updateQuery.is('clock_out_time', null);
            }
            if (changes.originalTime) {
                updateQuery = updateQuery.eq(type === 'IN' ? 'clock_in_time' : 'clock_out_time', changes.originalTime);
                const editedColumn = type === 'IN' ? 'clock_in_edited_at' : 'clock_out_edited_at';
                updateQuery = changes.editedAt ? updateQuery.eq(editedColumn, changes.editedAt) : updateQuery.is(editedColumn, null);
                if (changes.pairedTime) updateQuery = updateQuery.eq(type === 'IN' ? 'clock_out_time' : 'clock_in_time', changes.pairedTime);
                else if (type === 'IN') updateQuery = updateQuery.is('clock_out_time', null);
            }
            const { data, error } = await updateQuery
                .select()
                .maybeSingle();
            if (error) throw error;
            if (!data && changes.originalTime) return { success: false, stale: true };
            if (!data) throw new Error('This employee has already been clocked out.');
            return { success: true, data };
        } catch (error) {
            console.error('updateAttendancePunch Error:', error);
            return { success: false, error };
        }
    },

    async postAnnouncement(adminId, title, content) {
        if (!supabaseClient) return { success: false };
        try {
            let { error } = await supabaseClient
                .from('announcements')
                .insert([{ admin_id: adminId, title, content }]);
            // Older installations created announcements without admin_id.
            // Keep posting functional until the compatibility migration is run.
            if (error && (error.code === 'PGRST204' || /admin_id.*(column|schema cache|does not exist)/i.test(error.message || ''))) {
                ({ error } = await supabaseClient.from('announcements').insert([{ title, content }]));
            }
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("postAnnouncement Error:", error);
            return { success: false, error };
        }
    },
    async fetchCommunityChat() {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient
                .from('community_chat')
                .select(`
                    *,
                    profiles:user_id(full_name, avatar_url)
                `)
                .order('created_at', { ascending: false });
            if (error) throw error;
            return (data || []).map(applyI18nGetters);
        } catch (error) {
            console.error("fetchCommunityChat Error:", error);
            return [];
        }
    },
    async postCommunityMessage(userId, message, isBirthdayAlert = false) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient
                .from('community_chat')
                .insert([{ user_id: userId, message, is_birthday_alert: isBirthdayAlert }]);
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("postCommunityMessage Error:", error);
            return { success: false, error };
        }
    },

    // ==========================================
    // Departments API
    // ==========================================
    async fetchMyDepartmentSupervisors() {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient.rpc('get_my_department_supervisors');
            if (error) {
                if (error.code === 'PGRST204' || error.code === '42883' || (error.status && (error.status === 404 || error.status === 400))) {
                    console.warn("RPC get_my_department_supervisors failed, falling back to client-side fetch...");
                    if (window.currentUser && window.currentUser.department_id) {
                        const { data: supervisors, error: supError } = await supabaseClient.from('profiles')
                            .select('id, role')
                            .eq('department_id', window.currentUser.department_id)
                            .in('role', ['MANAGER', 'SUPERVISOR']);
                        if (!supError && supervisors) {
                            return supervisors.map(s => ({ supervisor_id: s.id, role: s.role }));
                        }
                    }
                    return [];
                }
                throw error;
            }
            return (data || []).map(applyI18nGetters);
        } catch (error) {
            console.error("fetchMyDepartmentSupervisors Error:", error);
            return [];
        }
    },
    async importDepartmentsJobTitles(payload) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const { data, error } = await supabaseClient.rpc('import_departments_job_titles', { payload });
            if (error) throw error;
            appCache.departments = { data: null, time: 0 };
            appCache.jobTitles = { data: null, time: 0 };
            return { success: true, data };
        } catch (error) {
            console.error("importDepartmentsJobTitles Error:", error);
            return { success: false, error };
        }
    },
    async getPushPublicKey() {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.functions.invoke('push-notification-dispatcher', { body: { action: 'config' } });
            if (error) throw error;
            if (!data?.publicKey) throw new Error('Push notification service is not configured.');
            return { success: true, publicKey: data.publicKey };
        } catch (error) {
            console.error('getPushPublicKey Error:', error);
            return { success: false, error };
        }
    },
    async registerNotificationDevice(device = {}) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.rpc('register_notification_device', {
                p_platform: device.platform || 'web',
                p_push_token: device.push_token || device.pushToken || null,
                p_endpoint: device.endpoint || null,
                p_p256dh: device.p256dh || null,
                p_auth_key: device.auth_key || device.authKey || null,
                p_device_name: device.device_name || device.deviceName || null,
                p_app_version: device.app_version || device.appVersion || null,
                p_device_id: device.id || device.device_id || null
            });
            if (error) throw error;
            return { success: true, data: Array.isArray(data) ? data[0] : data };
        } catch (error) {
            console.error('registerNotificationDevice Error:', error);
            return { success: false, error };
        }
    },
    async updateNotificationDeviceToken(deviceId, pushToken) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.rpc('update_notification_device_token', { p_device_id: deviceId, p_push_token: pushToken });
            if (error) throw error;
            return { success: data === true };
        } catch (error) {
            console.error('updateNotificationDeviceToken Error:', error);
            return { success: false, error };
        }
    },
    async unregisterNotificationDevice(deviceId) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.rpc('unregister_notification_device', { p_device_id: deviceId });
            if (error) throw error;
            return { success: data === true };
        } catch (error) {
            console.error('unregisterNotificationDevice Error:', error);
            return { success: false, error };
        }
    },
    async listNotificationDevices() {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient.rpc('list_my_notification_devices');
            if (error) throw error;
            return Array.isArray(data) ? data : [];
        } catch (error) {
            console.error('listNotificationDevices Error:', error);
            return [];
        }
    },
    async savePushSubscription(userId, subscription) {
        if (!supabaseClient) return { success: false };
        try {
            const json = subscription.toJSON();
            return this.registerNotificationDevice({
                platform: 'web',
                endpoint: json.endpoint,
                p256dh: json.keys?.p256dh,
                auth_key: json.keys?.auth,
                device_name: typeof navigator !== 'undefined' ? navigator.userAgent : 'Web'
            });
        } catch (error) {
            console.error('savePushSubscription Error:', error);
            return { success: false, error };
        }
    },
    async dispatchPushNotifications() {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.functions.invoke('push-notification-dispatcher', { body: { action: 'dispatch' } });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.warn('Push delivery deferred:', error?.message || error);
            return { success: false, error };
        }
    },
    
    async fetchDepartments(forceRefresh = false, includeInactive = false) {
        if (!supabaseClient) return [];
        const cacheKey = includeInactive ? 'departmentsAll' : 'departments';
        if (!forceRefresh && appCache[cacheKey].data && (Date.now() - appCache[cacheKey].time < CACHE_TTL)) {
            return appCache[cacheKey].data;
        }
        try {
            let query = supabaseClient.from('departments').select('*');
            if (!includeInactive) query = query.eq('is_active', true);
            let { data, error } = await query.order('name');
            if (error && error.message?.includes('is_active')) {
                ({ data, error } = await supabaseClient.from('departments').select('*').order('name'));
            }
            if (error) throw error;
            const mapped = (data || []).map(applyI18nGetters);
            appCache[cacheKey] = { data: mapped, time: Date.now() };
            return mapped;
        } catch (error) {
            console.error("fetchDepartments Error:", error);
            return [];
        }
    },
    async fetchJobTitles(forceRefresh = false) {
        if (!supabaseClient) return [];
        if (!forceRefresh && appCache.jobTitles.data && (Date.now() - appCache.jobTitles.time < CACHE_TTL)) {
            return appCache.jobTitles.data;
        }
        try {
            const { data, error } = await supabaseClient.from('job_titles').select('*');
            if (error) throw error;
            const mapped = (data || []).map(applyI18nGetters);
            appCache.jobTitles = { data: mapped, time: Date.now() };
            return mapped;
        } catch (error) {
            console.error("fetchJobTitles Error:", error);
            return [];
        }
    },
    getJobTitlesMap() {
        const map = {};
        const depts = appCache.departments.data || [];
        const titles = appCache.jobTitles.data || [];
        
        depts.forEach(d => {
            map[d.name] = [];
        });
        
        titles.forEach(t => {
            const dept = depts.find(d => d.id === t.department_id);
            if (dept && t.is_active) {
                map[dept.name].push(t.name);
            }
        });

        // Older databases may have orphaned IT titles after the IT department
        // was merged/archived. Keep those titles available under
        // Administrative so user forms do not lose them.
        const administrativeKey = Object.keys(map).find(name => /administrative|administration/i.test(name));
        if (administrativeKey) {
            titles.filter(t => t.is_active && !t.department_id && /^(IT|Information Technology|Systems?|Network|Technical|Technician|Developer|Software|Support)/i.test(String(t.name || '').trim()))
                .forEach(t => { if (!map[administrativeKey].includes(t.name)) map[administrativeKey].push(t.name); });
        }
        
        return map;
    },
    async createJobTitle(titleData) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.from('job_titles').insert([titleData]).select().single();
            if (error) throw error;
            appCache.jobTitles = { data: null, time: 0 }; // Invalidate cache
            return { success: true, data };
        } catch (error) {
            console.error("createJobTitle Error:", error);
            return { success: false, error };
        }
    },
    async updateJobTitle(id, titleData) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient.from('job_titles').update(titleData).eq('id', id);
            if (error) throw error;
            appCache.jobTitles = { data: null, time: 0 }; // Invalidate cache
            return { success: true };
        } catch (error) {
            console.error("updateJobTitle Error:", error);
            return { success: false, error };
        }
    },
    async deleteJobTitle(id) {
        if (!supabaseClient) return { success: false };
        try {
            // We soft-delete by default or hard delete. Let's do a hard delete if there are no constraints, otherwise we might need soft-delete. The SQL setup uses ON DELETE CASCADE or just simple deletes.
            const { error } = await supabaseClient.from('job_titles').delete().eq('id', id);
            if (error) throw error;
            appCache.jobTitles = { data: null, time: 0 }; // Invalidate cache
            return { success: true };
        } catch (error) {
            console.error("deleteJobTitle Error:", error);
            return { success: false, error };
        }
    },
    async createDepartment(deptData, employeeIds = []) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.from('departments').insert([deptData]).select().single();
            if (error) throw error;
            
            if (data && employeeIds && employeeIds.length > 0) {
                const { error: profileError } = await supabaseClient.from('profiles').update({ department_id: data.id }).in('id', employeeIds);
                if (profileError) console.error("Error setting department for employees:", profileError);
            }
            
            return { success: true, data };
        } catch (error) {
            console.error("createDepartment Error:", error);
            return { success: false, error };
        }
    },
    async updateDepartment(id, deptData, employeeIds = null) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient.from('departments').update(deptData).eq('id', id);
            if (error) throw error;
            
            if (employeeIds !== null) {
                // Validate/assign the requested employees first. If a title belongs
                // to another department, the catalog trigger rejects this without
                // clearing the employee's existing assignment.
                if (employeeIds.length > 0) {
                    const { error: profileError } = await supabaseClient.from('profiles').update({ department_id: id }).in('id', employeeIds);
                    if (profileError) throw profileError;
                    const { error: unassignError } = await supabaseClient.from('profiles').update({ department_id: null }).eq('department_id', id).not('id', 'in', `(${employeeIds.join(',')})`);
                    if (unassignError) throw unassignError;
                } else {
                    const { error: unassignError } = await supabaseClient.from('profiles').update({ department_id: null }).eq('department_id', id);
                    if (unassignError) throw unassignError;
                }
            }
            
            return { success: true };
        } catch (error) {
            console.error("updateDepartment Error:", error?.message || error);
            return { success: false, error };
        }
    },
    async deleteDepartment(id) {
        if (!supabaseClient) return { success: false };
        try {
            const { error: rpcError } = await supabaseClient.rpc('archive_department', { p_department_id: id });
            if (rpcError) {
                const missingRpc = rpcError.code === 'PGRST202' || rpcError.code === '42883' || String(rpcError.message || '').includes('archive_department');
                if (!missingRpc) throw rpcError;
                // Compatibility fallback for environments where the migration has
                // not yet been applied. Archiving preserves referenced history.
                const { error: fallbackError } = await supabaseClient.from('departments').update({ is_active: false }).eq('id', id);
                if (fallbackError) throw fallbackError;
            }
            appCache.departments = { data: null, time: 0 };
            appCache.jobTitles = { data: null, time: 0 };
            return { success: true };
        } catch (error) {
            console.error("deleteDepartment Error:", error);
            return { success: false, error };
        }
    },

    // ==========================================
    // CRM API
    // ==========================================
    async fetchClients(search = '') {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient.rpc('list_crm_clients_secure', {
                p_search: String(search || '').trim() || null
            });
            if (error) throw error;
            return (data || []).map(applyI18nGetters);
        } catch (error) {
            console.error("fetchClients Error:", error);
            return [];
        }
    },
    async fetchClientGrowthScoreboard(periodStart, periodEnd, departmentId = null) {
        if (!supabaseClient) return { success: false, error: new Error('Database connection is unavailable.') };
        try {
            const { data, error } = await supabaseClient.rpc('get_crm_client_growth_scoreboard', {
                p_period_start: periodStart,
                p_period_end: periodEnd,
                p_department_id: departmentId || null
            });
            if (error) throw error;
            return { success: true, data: applyI18nGetters(data) };
        } catch (error) {
            console.error('fetchClientGrowthScoreboard Error:', error);
            return { success: false, error };
        }
    },
    async reviewClientVerification(clientId, status, checks = {}, note = '') {
        if (!supabaseClient || !clientId) return { success: false, error: new Error('Client is required') };
        try {
            const { data, error } = await supabaseClient.rpc('review_crm_client_verification', {
                p_client_id: clientId,
                p_status: status,
                p_name_confirmed: checks.nameConfirmed === true,
                p_contact_confirmed: checks.contactConfirmed === true,
                p_identity_confirmed: checks.identityConfirmed === true,
                p_note: String(note || '').trim() || null
            });
            if (error) throw error;
            return { success: true, data: applyI18nGetters(data) };
        } catch (error) {
            console.error('reviewClientVerification Error:', error);
            return { success: false, error };
        }
    },
    async fetchClientVerificationHistory(clientId) {
        if (!supabaseClient || !clientId) return { success: false, error: new Error('Client is required') };
        try {
            const { data, error } = await supabaseClient.rpc('get_crm_client_verification_history', {
                p_client_id: clientId
            });
            if (error) throw error;
            return { success: true, data: Array.isArray(data) ? data.map(applyI18nGetters) : [] };
        } catch (error) {
            console.error('fetchClientVerificationHistory Error:', error);
            return { success: false, error };
        }
    },
    async fetchContractDocument(documentId) {
        if (!supabaseClient || !documentId) return null;
        try {
            const { data, error } = await supabaseClient.rpc('get_contract_document_secure', { p_document_id: documentId });
            if (error) throw error;
            return applyI18nGetters(data);
        } catch (error) {
            console.error('fetchContractDocument Error:', error);
            return null;
        }
    },
    async deleteContractDocument(documentId) {
        if (!supabaseClient || !documentId) return { success: false, error: new Error('Document is required') };
        try {
            const { data, error } = await supabaseClient.rpc('delete_contract_document_secure', { p_document_id: documentId });
            if (error) throw error;
            return { success: data === true, data };
        } catch (error) {
            console.error('deleteContractDocument Error:', error);
            return { success: false, error };
        }
    },
    async fetchClientDetails(clientId) {
        if (!supabaseClient || !clientId) return null;
        try {
            const { data, error } = await supabaseClient.rpc('get_crm_client_secure', {
                p_client_id: clientId
            });
            if (error) throw error;
            return applyI18nGetters(data);
        } catch (error) {
            console.error('fetchClientDetails Error:', error);
            return null;
        }
    },
    async createClient(clientData) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.rpc('create_crm_client_secure', {
                p_client: clientData || {}
            });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error("createClient Error:", error);
            return { success: false, error };
        }
    },
    async updateClient(id, clientData) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.rpc('update_crm_client_secure', {
                p_client_id: id,
                p_patch: clientData || {}
            });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error("updateClient Error:", error);
            return { success: false, error };
        }
    },
    async deleteClient(id) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.rpc('delete_crm_client_secure', {
                p_client_id: id
            });
            if (error) throw error;
            return { success: data === true, data };
        } catch (error) {
            console.error("deleteClient Error:", error);
            return { success: false, error };
        }
    },
    async fetchDeals() {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient.rpc('list_crm_deals_secure');
            if (error) throw error;
            return (data || []).map(applyI18nGetters);
        } catch (error) {
            console.error("fetchDeals Error:", error);
            return [];
        }
    },
    async fetchDealDetails(dealId) {
        if (!supabaseClient || !dealId) return null;
        try {
            const { data, error } = await supabaseClient.rpc('get_crm_deal_secure', { p_deal_id: dealId });
            if (error) throw error;
            return applyI18nGetters(data);
        } catch (error) {
            console.error('fetchDealDetails Error:', error);
            return null;
        }
    },
    async fetchDealActivity(dealId) {
        if (!supabaseClient || !dealId) return [];
        try {
            const { data, error } = await supabaseClient.rpc('list_crm_deal_activity_secure', { p_deal_id: dealId });
            if (error) throw error;
            return data || [];
        } catch (error) {
            console.error('fetchDealActivity Error:', error);
            return [];
        }
    },
    async fetchDealAttachments(dealId) {
        if (!supabaseClient || !dealId) return [];
        try {
            const { data, error } = await supabaseClient.rpc('list_crm_deal_attachments_secure', { p_deal_id: dealId });
            if (error) throw error;
            return Promise.all((data || []).map(async attachment => ({
                ...attachment,
                storage_reference: attachment.file_url,
                file_url: await this.resolveStorageReference(attachment.file_url)
            })));
        } catch (error) {
            console.error('fetchDealAttachments Error:', error);
            return [];
        }
    },
    async fetchRecentCrmActivity(limit = 8) {
        if (!supabaseClient) return [];
        try {
            const safeLimit = Math.max(1, Math.min(Number(limit) || 8, 30));
            const { data, error } = await supabaseClient
                .from('crm_deal_activity')
                .select('id, action, note, created_at, profiles:actor_id(id, full_name, display_name_ar, avatar_url), crm_deals:deal_id(id, title, crm_clients(name))')
                .order('created_at', { ascending: false })
                .limit(safeLimit);
            if (error) throw error;
            return data || [];
        } catch (error) {
            console.warn('CRM activity feed unavailable:', error?.message || error);
            return [];
        }
    },
    async createDeal(dealData) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.rpc('create_crm_deal_secure', {
                p_deal: dealData || {}
            });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error("createDeal Error:", error);
            return { success: false, error };
        }
    },
    async updateDeal(id, dealData) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.rpc('update_crm_deal_secure', {
                p_deal_id: id,
                p_patch: dealData || {}
            });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error("updateDeal Error:", error);
            return { success: false, error };
        }
    },
    async deleteDeal(dealId) {
        if (!supabaseClient) return { success: false };
        try {
            const { data: attachments, error: attachmentError } = await supabaseClient
                .rpc('list_crm_deal_attachments_secure', { p_deal_id: dealId });
            if (attachmentError) throw attachmentError;
            const { data, error } = await supabaseClient.rpc('delete_crm_deal', { p_deal_id: dealId });
            if (error) throw error;
            const storagePaths = [...new Set((attachments || []).map(item => {
                const reference = parseStorageReference(item.file_url);
                return reference?.bucket === 'crm-deal-files' ? reference.path : '';
            }).filter(Boolean))];
            if (storagePaths.length) {
                const { error: storageError } = await supabaseClient.storage.from('crm-deal-files').remove(storagePaths);
                if (storageError) console.warn('CRM deal deleted, but attachment cleanup was incomplete:', storageError.message || storageError);
            }
            return { success: true, data };
        } catch (error) {
            console.error('deleteDeal Error:', error);
            return { success: false, error };
        }
    },
    async getDealFileIdsForMove(dealId) {
        if (!supabaseClient || !dealId) throw new Error('CRM unavailable');
        const { data, error } = await supabaseClient.rpc('list_crm_deal_attachments_secure', { p_deal_id: dealId });
        if (error || !Array.isArray(data)) throw error || new Error('Could not check deal files');
        return data.map(file => file.id);
    },
    async moveDealBack(dealId, expectedStage, fileIds) {
        const { data, error } = await supabaseClient.rpc('move_crm_deal_back', {
            p_deal_id: dealId, p_expected_stage: expectedStage, p_expected_file_ids: fileIds
        });
        return { success: !error && !!data, data, error };
    },
    async updateDealStage(dealId, newStage) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.rpc('change_crm_deal_stage', {
                p_deal_id: dealId,
                p_new_stage: newStage
            });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error("updateDealStage Error:", error);
            return { success: false, error };
        }
    },
    async assignDeal(dealId, assigneeId) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.rpc('assign_crm_deal_secure', {
                p_deal_id: dealId,
                p_assignee_id: assigneeId
            });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error('assignDeal Error:', error);
            return { success: false, error };
        }
    },
    async removeDealAttachment(attachmentId, storageReference = '') {
        if (!supabaseClient || !attachmentId) return { success: false };
        try {
            const { data, error } = await supabaseClient.rpc('delete_crm_deal_attachment_secure', {
                p_attachment_id: attachmentId
            });
            if (error) throw error;
            if (data !== true) return { success: false, data };
            const reference = parseStorageReference(storageReference);
            if (reference?.bucket === 'crm-deal-files') {
                const { error: storageError } = await supabaseClient.storage.from(reference.bucket).remove([reference.path]);
                if (storageError) {
                    console.warn('CRM attachment record deleted, but stored file cleanup failed:', storageError.message || storageError);
                    return { success: true, data, cleanupWarning: true };
                }
            }
            return { success: true, data };
        } catch (error) {
            console.error('removeDealAttachment Error:', error);
            return { success: false, error };
        }
    },
    async updateTaskComment(commentId, content, attachments = null) {
        if (!supabaseClient || !commentId) return { success: false, error: new Error('Comment is required.') };
        try {
            const { data, error } = await supabaseClient.rpc('update_task_comment', {
                p_comment_id: commentId, p_content: String(content || '').trim(), p_attachments: attachments
            });
            if (error) throw error;
            return { success: true, data };
        } catch (error) { console.error('updateTaskComment Error:', error); return { success: false, error }; }
    },
    async deleteTaskComment(commentId) {
        if (!supabaseClient || !commentId) return { success: false, error: new Error('Comment is required.') };
        try {
            const { data, error } = await supabaseClient.rpc('delete_task_comment', { p_comment_id: commentId });
            if (error) throw error;
            return { success: data === true, data };
        } catch (error) { console.error('deleteTaskComment Error:', error); return { success: false, error }; }
    },
    async createProjectUpdateSecure(projectId, summary, updateType = 'UPDATE') {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const { data, error } = await supabaseClient.rpc('create_project_update_secure', {
                p_project_id: projectId, p_summary: summary, p_update_type: updateType
            });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error('createProjectUpdateSecure Error:', error);
            return { success: false, error };
        }
    },
    async markDealLost(dealId, reason) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.rpc('mark_crm_deal_lost', {
                p_deal_id: dealId,
                p_reason: reason || null
            });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error('markDealLost Error:', error);
            return { success: false, error };
        }
    },
    async fetchPendingCrmApprovals() {
        if (!supabaseClient) return [];
        try {
            const [{ data: steps, error: stepsError }, { data: deals, error: dealsError }, { data: assigned, error: assignedError }] = await Promise.all([
                supabaseClient.from('crm_deal_approval_steps').select('*').eq('status', 'PENDING').order('step_order', { ascending: true }),
                supabaseClient.rpc('list_crm_deals_secure'),
                supabaseClient.rpc('list_my_pending_crm_approval_context')
            ]);
            if (stepsError) throw stepsError;
            if (dealsError) throw dealsError;
            // Preserve the existing approval list during a staged rollout before
            // the new RPC is installed. Other errors remain visible failures.
            if (assignedError && !['PGRST202', '42883'].includes(String(assignedError.code || ''))) throw assignedError;
            const dealMap = new Map((deals || []).filter(deal => deal.workflow_status === 'PENDING_APPROVAL').map(deal => [deal.id, deal]));
            const combined = new Map((steps || []).filter(step => dealMap.has(step.deal_id)).map(step => [step.id, { ...step, deal: dealMap.get(step.deal_id) }]));
            for (const step of assigned || []) if (step?.id && step?.deal?.id === step.deal_id && !combined.has(step.id)) combined.set(step.id, step);
            return [...combined.values()];
        } catch (error) {
            console.error('fetchPendingCrmApprovals Error:', error);
            return [];
        }
    },
    async fetchMyCrmApprovalDocuments() {
        if (!supabaseClient) return { success: false, data: [] };
        const { data, error } = await supabaseClient.rpc('list_my_pending_crm_approval_documents');
        return error ? { success: false, data: [], error } : { success: true, data: data || [] };
    },
    async downloadMyCrmApprovalDocument(documentId, source) {
        if (!supabaseClient) return { success: false };
        const { data, error } = await supabaseClient.functions.invoke('approval-document-stream', { body: { document_id: documentId, source } });
        return error || !(data instanceof Blob) ? { success: false, error } : { success: true, data };
    },
    async fetchPendingCrmDesignTaskApprovals() {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient
                .from('crm_design_task_approval_steps')
                .select('*, task:tasks(*), deal:crm_deals(id, title, stage, workflow_status, proposal_sent_at, client_id, crm_clients(*)), profiles:approver_id(full_name, display_name_ar, job_title, emp_index)')
                .eq('status', 'PENDING')
                .order('created_at', { ascending: false });
            if (error) throw error;
            return data || [];
        } catch (error) {
            console.error('fetchPendingCrmDesignTaskApprovals Error:', error);
            return [];
        }
    },
    async watchedTaskUpdates(taskId = null, content = null) {
        if (!supabaseClient) return null;
        try {
            const { data, error } = await supabaseClient.rpc('my_watched_task_updates', {
                p_task_id: taskId, p_content: content
            });
            return !error && Array.isArray(data) ? data : null;
        } catch { return null; }
    },
    async getDealCollaboration(dealId) {
        if (!supabaseClient || !dealId) return null;
        try {
            const { data, error } = await supabaseClient.rpc('get_crm_deal_collaboration_secure', { p_deal_id: dealId });
            return error ? null : data;
        } catch { return null; }
    },
    async fetchDealWorkflow(dealId) {
        if (!supabaseClient) return { approvals: [], designApprovals: [], attachments: [], designFiles: [], activity: [], collaboration: null, project: null };
        try {
            const [attachments, activity, collaboration, projects, designTask] = await Promise.all([
                supabaseClient.rpc('list_crm_deal_attachments_secure', { p_deal_id: dealId }),
                supabaseClient.rpc('list_crm_deal_activity_secure', { p_deal_id: dealId }),
                supabaseClient.rpc('get_crm_deal_collaboration_secure', { p_deal_id: dealId }),
                this.fetchProjects(),
                supabaseClient.from('tasks').select('id, title, status, submission_links, completion_requested_at, crm_workflow_kind, crm_deal_id, assignee_id, assignee_ids').eq('crm_deal_id', dealId).in('crm_workflow_kind', ['QUOTE_PROPOSAL_DESIGN', 'QUOTE_PROPOSAL']).order('created_at', { ascending: false }).limit(1).maybeSingle()
            ]);
            const firstError = attachments.error || activity.error || designTask.error;
            if (firstError) throw firstError;
            const resolvedAttachments = await Promise.all((attachments.data || []).map(async attachment => ({
                ...attachment,
                storage_reference: attachment.file_url,
                file_url: await this.resolveStorageReference(attachment.file_url)
            })));
            const submissionReferences = Array.isArray(designTask.data?.submission_links) ? designTask.data.submission_links.filter(Boolean) : [];
            let designAttachmentRows = [];
            if (designTask.data?.id && submissionReferences.length) {
                const attachmentRows = await supabaseClient
                    .from('task_attachments')
                    .select('file_url, file_name, file_type, file_size, created_at')
                    .eq('task_id', designTask.data.id)
                    .in('file_url', submissionReferences);
                if (!attachmentRows.error) designAttachmentRows = attachmentRows.data || [];
            }
            const attachmentByReference = new Map(designAttachmentRows.map(file => [file.file_url, file]));
            const designFiles = await Promise.all(submissionReferences.map(async reference => {
                const metadata = attachmentByReference.get(reference) || {};
                return {
                    ...metadata,
                    storage_reference: reference,
                    file_url: await this.resolveStorageReference(reference),
                    file_name: metadata.file_name || decodeURIComponent(String(reference).split('/').pop() || 'Design file')
                };
            }));
            return {
                approvals: [],
                designApprovals: [],
                attachments: resolvedAttachments,
                designTask: designTask.data || null,
                designFiles,
                activity: activity.data || [],
                collaboration: !collaboration.error && collaboration.data
                    ? collaboration.data
                    : { can_comment: false, can_manage_watchers: false, comments: [], watchers: [] },
                project: (projects || []).find(project => String(project.deal_id) === String(dealId)) || null
            };
        } catch (error) {
            console.error('fetchDealWorkflow Error:', error);
            return { approvals: [], designApprovals: [], attachments: [], designTask: null, designFiles: [], activity: [], collaboration: await this.getDealCollaboration(dealId), project: null, error };
        }
    },
    async addCrmDealComment(dealId, content, parentCommentId = null) {
        if (!supabaseClient || !dealId) return { success: false, error: new Error('Deal is required.') };
        try {
            const { data, error } = await supabaseClient.rpc('add_crm_deal_comment_secure', {
                p_deal_id: dealId,
                p_content: String(content || '').trim(),
                p_parent_comment_id: parentCommentId || null
            });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error('addCrmDealComment Error:', error);
            return { success: false, error };
        }
    },
    async setCrmDealWatcher(dealId, userId, isWatching) {
        if (!supabaseClient || !dealId || !userId) return { success: false, error: new Error('Deal and watcher are required.') };
        try {
            const { data, error } = await supabaseClient.rpc('set_crm_deal_watcher_secure', {
                p_deal_id: dealId,
                p_user_id: userId,
                p_is_watching: isWatching === true
            });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error('setCrmDealWatcher Error:', error);
            return { success: false, error };
        }
    },
    async fetchDealPresentationAttachments(dealId) {
        if (!supabaseClient || !dealId) return [];
        try {
            const { data, error } = await supabaseClient
                .rpc('list_crm_deal_attachments_secure', { p_deal_id: dealId });
            if (error) throw error;
            return Promise.all((data || []).map(async attachment => ({
                ...attachment,
                storage_reference: attachment.file_url,
                file_url: await this.resolveStorageReference(attachment.file_url)
            })));
        } catch (error) {
            console.error('fetchDealPresentationAttachments Error:', error);
            return [];
        }
    },
    async closeWonDealProject(projectId) {
        if (!supabaseClient) return { success: false };
        return this.changeProjectStatus(projectId, 'COMPLETED');
    },
    async startCrmQuoteProposal(dealId) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.rpc('start_crm_quote_proposal', { p_deal_id: dealId });
            if (error) throw error;
            return { success: true, taskId: data || null };
        } catch (error) {
            console.error('startCrmQuoteProposal Error:', {
                code: error?.code,
                message: error?.message,
                details: error?.details,
                hint: error?.hint,
                status: error?.status
            });
            return { success: false, error };
        }
    },
    async startCrmQuoteProposalAndAdvance(dealId) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.rpc('start_crm_quote_proposal_and_advance', { p_deal_id: dealId });
            if (error) throw error;
            return { success: true, taskId: data || null };
        } catch (error) {
            console.error('startCrmQuoteProposalAndAdvance Error:', {
                code: error?.code,
                message: error?.message,
                details: error?.details,
                hint: error?.hint,
                status: error?.status
            });
            return { success: false, error };
        }
    },
    async fetchTaskAttachments(taskId) {
        if (!supabaseClient || !taskId) return [];
        try {
            const { data, error } = await supabaseClient.rpc('list_task_attachments_secure', { p_task_id: taskId, p_scope: 'TASK' });
            if (error) throw error;
            return Promise.all((data || []).map(async attachment => ({
                ...attachment,
                storage_reference: attachment.file_url,
                file_url: await this.resolveStorageReference(attachment.file_url)
            })));
        } catch (error) {
            console.error('fetchTaskAttachments Error:', error);
            return [];
        }
    },
    async archiveTaskAttachments(taskId, keepIds = []) {
        if (!supabaseClient || !taskId) return { success: false, error: new Error('Task is required.') };
        try {
            const { data, error } = await supabaseClient.rpc('archive_task_attachments', {
                p_task_id: taskId,
                p_keep_ids: (keepIds || []).filter(Boolean)
            });
            if (error) throw error;
            return { success: true, count: Number(data || 0) };
        } catch (error) {
            console.error('archiveTaskAttachments Error:', error);
            return { success: false, error };
        }
    },
    async removeTaskAttachment(attachmentId) {
        if (!supabaseClient || !attachmentId) return { success: false, error: new Error('Attachment is required.') };
        try {
            const { data, error } = await supabaseClient.rpc('remove_task_attachment', { p_attachment_id: attachmentId });
            if (error) throw error;
            return { success: data === true, data };
        } catch (error) { console.error('removeTaskAttachment Error:', error); return { success: false, error }; }
    },
    async fetchTaskActivity(taskId) {
        if (!supabaseClient || !taskId) return [];
        try {
            const { data, error } = await supabaseClient.rpc('list_task_activity_secure', { p_task_id: taskId });
            if (error) throw error;
            return Array.isArray(data) ? data : [];
        } catch (error) { console.error('fetchTaskActivity Error:', error); return []; }
    },
    async setProjectAttachmentVisibility(attachmentType, attachmentId, visible) {
        if (!supabaseClient || !attachmentId) return { success: false };
        try {
            const { data, error } = await supabaseClient.rpc('set_project_attachment_visibility', {
                p_attachment_type: attachmentType,
                p_attachment_id: attachmentId,
                p_visible: visible === true
            });
            if (error) throw error;
            return { success: data === true };
        } catch (error) {
            console.error('setProjectAttachmentVisibility Error:', error);
            return { success: false, error };
        }
    },
    async decideCrmDesignTaskApprovals(stepIds, decision, note = '') {
        if (!supabaseClient) return { success: false };
        try {
            const uniqueStepIds = [...new Set((stepIds || []).filter(Boolean))];
            if (!uniqueStepIds.length) return { success: true, count: 0 };
            for (const stepId of uniqueStepIds) {
                const { error } = await supabaseClient.rpc('decide_crm_design_task_approval', {
                    p_step_id: stepId,
                    p_decision: decision,
                    p_note: note || null
                });
                if (error) throw error;
            }
            await this.flushTaskNotificationEmails();
            return { success: true, count: uniqueStepIds.length };
        } catch (error) {
            console.error('decideCrmDesignTaskApprovals Error:', error);
            return { success: false, error };
        }
    },
    async uploadDealAttachment(dealId, userId, file, category, description, visibleToProjectAssignee = false) {
        if (!supabaseClient) return { success: false };
        try {
            const validationError = validateStorageUploadFile(file, 'Deal attachment');
            if (validationError) throw validationError;
            const safeName = String(file.name || 'file').replace(/[^a-zA-Z0-9._-]/g, '_');
            const path = `${dealId}/${Date.now()}-${safeName}`;
            const { error: uploadError } = await supabaseClient.storage.from('crm-deal-files').upload(path, file, { upsert: false });
            if (uploadError) throw uploadError;
            const { data, error } = await supabaseClient.rpc('register_crm_deal_attachment_secure', {
                p_deal_id: dealId,
                p_category: category || 'OTHER',
                p_file_name: file.name,
                p_file_url: createStorageReference('crm-deal-files', path),
                p_description: description || null,
                p_file_type: file.type || null,
                p_file_size: Number(file.size) || null,
                p_visible_to_project_assignee: visibleToProjectAssignee === true
            });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error('uploadDealAttachment Error:', error);
            return { success: false, error };
        }
    },
    async replaceDealPresentationAttachments(dealId, userId, entries, options = {}) {
        if (!supabaseClient) return { success: false };
        const requestedCategories = Array.isArray(options.replaceCategories)
            ? options.replaceCategories
            : [
                'QUOTATION',
                ...(options.replaceClientIdentity === true ? ['CLIENT_IDENTITY'] : []),
                ...(options.replaceProposal !== false ? ['PROPOSAL'] : [])
            ];
        const replacementCategories = [...new Set(requestedCategories.map(value => String(value || '').toUpperCase()).filter(Boolean))];
        const uploadedPaths = [];
        let insertedRows = [];
        try {
            const uploadEntries = (entries || []).filter(entry => entry?.file
                && replacementCategories.includes(String(entry.category || '').toUpperCase()));
            const uploadPlans = uploadEntries.map((entry, fileIndex) => {
                const validationError = validateStorageUploadFile(entry.file, 'Deal attachment', [...CRM_PRESENTATION_MIME_TYPES]);
                if (validationError) throw validationError;
                const fileType = getStorageUploadMimeType(entry.file);
                if (!CRM_PRESENTATION_MIME_TYPES.has(fileType)) {
                    throw new Error('Quote and proposal files must be PDF, Excel, or JPEG.');
                }
                const safeName = String(entry.file.name || 'file').replace(/[^a-zA-Z0-9._-]/g, '_');
                const path = `${dealId}/${Date.now()}-${crypto.randomUUID()}-${safeName}`;
                return {
                    entry,
                    fileIndex,
                    path,
                    fileType,
                    row: {
                        deal_id: dealId,
                        category: String(entry.category || '').toUpperCase(),
                        file_name: entry.file.name,
                        file_url: createStorageReference('crm-deal-files', path),
                        file_type: fileType,
                        file_size: Number(entry.file.size) || null,
                        description: entry.description || null,
                        uploaded_by: userId,
                        visible_to_project_assignee: entry.visibleToProjectAssignee === true
                    }
                };
            });
            if (!uploadPlans.length) throw new Error('No presentation files were selected.');

            // Upload a small bounded batch in parallel. Track planned paths up
            // front so partial failures can clean up completed objects after
            // every in-flight request has settled.
            uploadedPaths.push(...uploadPlans.map(plan => plan.path));
            const uploadedBytes = uploadPlans.map(() => 0);
            const totalBytes = uploadPlans.reduce((total, plan) => total + (Number(plan.entry.file.size) || 0), 0);
            let nextUploadIndex = 0;
            let uploadFailure = null;
            const uploadWorker = async () => {
                while (!uploadFailure) {
                    const planIndex = nextUploadIndex++;
                    if (planIndex >= uploadPlans.length) return;
                    const plan = uploadPlans[planIndex];
                    try {
                        await uploadCrmPresentationFile('crm-deal-files', plan.path, plan.entry.file, plan.fileType, (bytesUploaded, bytesTotal) => {
                            uploadedBytes[planIndex] = Math.max(0, Math.min(Number(bytesUploaded) || 0, Number(bytesTotal) || 0));
                            const totalBytesUploaded = uploadedBytes.reduce((sum, value) => sum + value, 0);
                            options.onProgress?.({
                                fileIndex: plan.fileIndex + 1,
                                fileCount: uploadPlans.length,
                                fileName: plan.entry.file.name,
                                bytesUploaded,
                                bytesTotal,
                                totalBytesUploaded,
                                totalBytes,
                                percent: totalBytes ? Math.round((totalBytesUploaded / totalBytes) * 100) : 100
                            });
                        });
                    } catch (error) {
                        uploadFailure = error;
                    }
                }
            };
            await Promise.all(Array.from({ length: Math.min(CRM_PRESENTATION_PARALLEL_UPLOADS, uploadPlans.length) }, () => uploadWorker()));
            if (uploadFailure) throw uploadFailure;

            const rows = uploadPlans.map(plan => plan.row);
            if (!rows.length) throw new Error('No presentation files were selected.');

            if (options.enterDiscussion === true) {
                // A lost response may follow a successful commit. Never remove files in that case.
                const paths = uploadedPaths.splice(0);
                const { error, status } = await supabaseClient.rpc('submit_crm_discussion_quotation', {
                    p_deal_id: dealId, p_files: rows
                });
                if (error) {
                    if (status >= 400 && status < 500 && status !== 408) uploadedPaths.push(...paths);
                    throw error;
                }
                return { success: true, discussionSubmitted: true };
            }

            for (const row of rows) {
                const { data: createdRow, error: insertError } = await supabaseClient.rpc('register_crm_deal_attachment_secure', {
                    p_deal_id: row.deal_id,
                    p_category: row.category,
                    p_file_name: row.file_name,
                    p_file_url: row.file_url,
                    p_description: row.description,
                    p_file_type: row.file_type,
                    p_file_size: row.file_size,
                    p_visible_to_project_assignee: row.visible_to_project_assignee
                });
                if (insertError) throw insertError;
                insertedRows.push(createdRow);
            }

            if (options.preserveExisting !== true) {
                const { error: archiveError } = await supabaseClient.rpc('archive_crm_deal_attachments', {
                    p_deal_id: dealId,
                    p_categories: replacementCategories,
                    p_keep_ids: insertedRows.map(row => row.id).filter(Boolean)
                });
                if (archiveError) throw archiveError;
            }
            return { success: true, data: insertedRows };
        } catch (error) {
            if (insertedRows.length) {
                await Promise.all(insertedRows.map(row => supabaseClient.rpc('delete_crm_deal_attachment_secure', {
                    p_attachment_id: row.id
                })));
            }
            if (uploadedPaths.length) await supabaseClient.storage.from('crm-deal-files').remove(uploadedPaths);
            console.error('replaceDealPresentationAttachments Error:', error);
            return { success: false, error };
        }
    },
    async archiveDealAttachments(dealId, categories, keepIds = []) {
        if (!supabaseClient || !dealId) return { success: false };
        try {
            const { data, error } = await supabaseClient.rpc('archive_crm_deal_attachments', {
                p_deal_id: dealId,
                p_categories: (categories || []).map(value => String(value || '').toUpperCase()).filter(Boolean),
                p_keep_ids: (keepIds || []).filter(Boolean)
            });
            if (error) throw error;
            return { success: true, count: Number(data || 0) };
        } catch (error) {
            console.error('archiveDealAttachments Error:', error);
            return { success: false, error };
        }
    },
    async logDealActivity(dealId, action, fromStatus, toStatus, note) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient.rpc('log_crm_deal_activity_secure', {
                p_deal_id: dealId,
                p_action: action,
                p_from_status: fromStatus || null,
                p_to_status: toStatus || null,
                p_note: note || null
            });
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error('logDealActivity Error:', error);
            return { success: false, error };
        }
    },
    async createOrder(orderData, dealId) {
        if (!supabaseClient) return { success: false };
        try {
            // Establish WON only through the authoritative workflow RPC; direct
            // Deal table updates are intentionally unavailable to clients.
            const { error: dealError } = await supabaseClient.rpc('change_crm_deal_stage', {
                p_deal_id: dealId,
                p_new_stage: 'WON'
            });
            if (dealError) throw dealError;
            
            // Then insert order details
            const { error: orderError } = await supabaseClient.from('crm_orders').insert([{ ...orderData, deal_id: dealId }]);
            if (orderError) throw orderError;
            
            return { success: true };
        } catch (error) {
            console.error("createOrder Error:", error);
            return { success: false, error };
        }
    },
    async createProjectFromWonDeal(projectData, dealId) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.rpc('create_project_from_won_deal', {
                p_deal_id: dealId,
                p_event_date: projectData.event_date || null,
                p_start_date: projectData.start_date || null,
                p_end_date: projectData.end_date || null,
                p_uninstallation_date: projectData.uninstallation_date || null,
                p_event_location: projectData.event_location || null,
                p_project_amount: projectData.invoice_amount || 0,
                p_paid_amount: projectData.paid_amount || 0,
                p_project_status: projectData.project_status || 'Not Confirmed',
                p_notes: projectData.notes || null
            });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error('createProjectFromWonDeal Error:', error);
            return { success: false, error };
        }
    },
    async createProjectFromWonDealV2(orderData, dealId) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.rpc('create_project_from_won_deal_v2', {
                p_deal_id: dealId,
                p_order: orderData
            });
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error('createProjectFromWonDealV2 Error:', error);
            return { success: false, error };
        }
    },
    async fetchOrders() {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient.from('crm_orders')
                .select('*, crm_deals(title, crm_clients(name))')
                .order('created_at', { ascending: false });
            if (error) throw error;
            return (data || []).map(applyI18nGetters);
        } catch (error) {
            console.error("fetchOrders Error:", error);
            return [];
        }
    },
    async updateOrder(id, orderData) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient.from('crm_orders').update(orderData).eq('id', id);
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("updateOrder Error:", error);
            return { success: false, error };
        }
    },
    async deleteOrder(id) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient.from('crm_orders').delete().eq('id', id);
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("deleteOrder Error:", error);
            return { success: false, error };
        }
    },
    async deleteOrderByDealId(dealId) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient.from('crm_orders').delete().eq('deal_id', dealId);
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("deleteOrderByDealId Error:", error);
            return { success: false, error };
        }
    },

    // ==========================================
    // Integrations / Webhooks API
    // ==========================================
    async fetchWebhooks() {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient.from('webhooks').select('*').order('created_at', { ascending: false });
            if (error) throw error;
            return (data || []).map(applyI18nGetters);
        } catch (error) {
            console.error("fetchWebhooks Error:", error);
            return [];
        }
    },
    async createWebhook(webhookData) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient.from('webhooks').insert([webhookData]);
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("createWebhook Error:", error);
            return { success: false, error };
        }
    },
    async deleteWebhook(id) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient.from('webhooks').delete().eq('id', id);
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("deleteWebhook Error:", error);
            return { success: false, error };
        }
    },
    // Trigger webhooks helper function
    async triggerWebhooks(eventType, payload) {
        if (!supabaseClient) return;
        try {
            const webhooks = await this.fetchWebhooks();
            const activeWebhooks = webhooks.filter(w => w.is_active && (w.event_type === eventType || w.event_type === 'all'));
            
            for (const webhook of activeWebhooks) {
                try {
                    // Send POST request to external API
                    fetch(webhook.url, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            event: eventType,
                            timestamp: new Date().toISOString(),
                            data: payload
                        }),
                        mode: 'no-cors' // Prevent CORS errors when blindly firing webhooks
                    }).catch(err => console.error("Webhook trigger failed for", webhook.url, err));
                } catch (e) {
                    console.error("Failed to fire webhook", e);
                }
            }
        } catch(error) {
            console.error("Error triggering webhooks", error);
        }
    },

    // ==========================================
    // SAUDI LABOR LAW CONTRACTS
    // ==========================================
    async fetchEstablishmentSettings() {
        if (!supabaseClient) return null;
        try {
            const { data, error } = await supabaseClient.from('establishment_settings').select('*').limit(1).maybeSingle();
            if (error) throw error;
            return (Array.isArray(data) ? data.map(applyI18nGetters) : applyI18nGetters(data));
        } catch (error) {
            console.error("fetchEstablishmentSettings Error:", error);
            return null;
        }
    },
    async fetchContractSettings() {
        if (!supabaseClient) return null;
        try {
            const { data, error } = await supabaseClient.from('contract_settings').select('*').limit(1).maybeSingle();
            if (error) throw error;
            return (Array.isArray(data) ? data.map(applyI18nGetters) : applyI18nGetters(data));
        } catch (error) {
            console.error("fetchContractSettings Error:", error);
            return null;
        }
    },
    async fetchContracts(employeeId = null) {
        if (!supabaseClient) return [];
        try {
            let query = supabaseClient.from('contracts').select('*').eq('is_archived', false).order('created_at', { ascending: false });
            if (employeeId) {
                query = query.eq('employee_id', employeeId);
            }
            const { data, error } = await query;
            if (error) {
                // Older contract tables may not have the archive flag. Do not
                // hide every contract when that optional column is absent.
                const message = String(error.message || '').toLowerCase();
                if (error.code === 'PGRST204' || error.code === '42703' || message.includes('is_archived')) {
                    let fallback = supabaseClient.from('contracts').select('*').order('created_at', { ascending: false });
                    if (employeeId) fallback = fallback.eq('employee_id', employeeId);
                    const retry = await fallback;
                    if (retry.error) throw retry.error;
                    return (retry.data || []).map(applyI18nGetters);
                }
                throw error;
            }
            return await Promise.all((data || []).map(async document => {
                const normalized = applyI18nGetters(document);
                normalized.storage_reference = normalized.file_url;
                normalized.file_url = await this.resolveStorageReference(normalized.file_url);
                return normalized;
            }));
        } catch (error) {
            console.error("fetchContracts Error:", error);
            return [];
        }
    },
    async fetchArchivedContracts() {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient.from('contracts').select('*')
                .eq('is_archived', true).order('archived_at', { ascending: false });
            if (error) throw error;
            return (data || []).map(applyI18nGetters);
        } catch (error) {
            console.error('fetchArchivedContracts Error:', error);
            return [];
        }
    },
    async deleteArchivedContract(contractId) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const { error } = await supabaseClient.rpc('delete_archived_contract', { target_contract_id: contractId });
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error('deleteArchivedContract Error:', error);
            return { success: false, error };
        }
    },
    async createContract(contractData) {
        if (!supabaseClient) {
            return { success: false, error: new Error('Supabase is not initialized. The contract was not created.') };
        }
        try {
            const { data, error } = await supabaseClient.from('contracts').insert([contractData]).select().single();
            if (error) throw error;
            await this.logAudit('contract', data.id, 'created', { status: data.status });
            return { success: true, data };
        } catch (error) {
            console.error("createContract Error:", error);
            return { success: false, error };
        }
    },
    async updateContract(contractId, updates) {
        if (!supabaseClient) return { success: false };
        try {
            const { data, error } = await supabaseClient.from('contracts').update(updates).eq('id', contractId).select().single();
            if (error) throw error;
            await this.logAudit('contract', contractId, 'updated', updates);
            return { success: true, data };
        } catch (error) {
            console.error("updateContract Error:", error);
            return { success: false, error };
        }
    },
    async logAudit(entityType, entityId, action, details) {
        if (!supabaseClient) return;
        try {
            const { data: { session } } = await supabaseClient.auth.getSession();
            const userId = session?.user?.id;
            await supabaseClient.from('audit_logs').insert([{
                user_id: userId,
                entity_type: entityType,
                entity_id: entityId,
                action: action,
                details: details
            }]);
        } catch (error) {
            console.error("logAudit Error:", error);
        }
    }
,
    // --- Payroll Manager API Wrappers ---
    async fetchPayrollSettings() {
        if (!supabaseClient) return null;
        try {
            // A new installation may have no settings. Request an array so an empty read is valid.
            const { data, error } = await supabaseClient.from('payroll_settings')
                .select('is_overtime_enabled').eq('id',1);
            if (error || !Array.isArray(data) || data.length>1) return null;
            if (!data.length) return {is_overtime_enabled:null, missing:true};
            const value=data[0]?.is_overtime_enabled;
            return value===null || typeof value==='boolean' ? {is_overtime_enabled:value} : null;
        } catch {
            return null;
        }
    },
    async updatePayrollSettings(settings, missing=false) {
        const value=settings?.is_overtime_enabled;
        if (!supabaseClient || typeof value!=='boolean') return {success:false};
        try {
            const table=supabaseClient.from('payroll_settings');
            // Never overwrite a concurrent first save or a row hidden by read permissions.
            const write=missing ? table.insert({id:1,is_overtime_enabled:value})
                : table.update({is_overtime_enabled:value}).eq('id',1);
            const { data, error }=await write.select('is_overtime_enabled');
            return {success:!error && data?.length===1 && data[0].is_overtime_enabled===value};
        } catch {
            return {success:false};
        }
    },
    async fetchCommissionTiers() {
        if (!supabaseClient) return null;
        try {
            const { data, error } = await supabaseClient.from('commission_tiers').select('*').order('min_target_percentage', { ascending: true });
            if (error) throw error;
            return (data || []).map(applyI18nGetters);
        } catch (error) {
            console.error("fetchCommissionTiers Error:", error);
            return null;
        }
    },
    async fetchMonthlySales(monthYear) {
        if (!supabaseClient) return null;
        try {
            const { data, error } = await supabaseClient.from('monthly_sales').select('*, profiles!inner(full_name, display_name_ar)').eq('month_year', monthYear);
            if (error) throw error;
            return (data || []).map(applyI18nGetters);
        } catch (error) {
            console.error("fetchMonthlySales Error:", error);
            return null;
        }
    },
    async saveMonthlySales(salesData) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient.from('monthly_sales').upsert(salesData, { onConflict: 'employee_id, month_year' });
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("saveMonthlySales Error:", error);
            return { success: false, error };
        }
    },
    async fetchAbsences(monthYear) {
        if (!supabaseClient) return null;
        try {
            const startDate = `${monthYear}-01`;
            const year = parseInt(monthYear.split('-')[0]);
            const month = parseInt(monthYear.split('-')[1]);
            const endDate = new Date(Date.UTC(year, month, 0)).toISOString().split('T')[0];
            
            const { data, error } = await supabaseClient.from('absences').select('*')
                .gte('date_of_absence', startDate)
                .lte('date_of_absence', endDate);
            if (error) throw error;
            return (data || []).map(applyI18nGetters);
        } catch (error) {
            console.error("fetchAbsences Error:", error);
            return null;
        }
    },
    async saveAbsence(absenceData) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient.from('absences').insert([absenceData]);
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("saveAbsence Error:", error);
            return { success: false, error };
        }
    },
    async fetchEmployeeLoans() {
        if (!supabaseClient) return null;
        try {
            const { data, error } = await supabaseClient.from('employee_loans').select('*, profiles!inner(full_name, display_name_ar)').neq('status', 'PAID');
            if (error) throw error;
            return (data || []).map(applyI18nGetters);
        } catch (error) {
            console.error("fetchEmployeeLoans Error:", error);
            return null;
        }
    },
    async saveEmployeeLoan(loanData) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient.from('employee_loans').insert([loanData]);
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("saveEmployeeLoan Error:", error);
            return { success: false, error };
        }
    },
    async updateEmployeeLoan(id, loanData) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient.from('employee_loans').update(loanData).eq('id', id);
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("updateEmployeeLoan Error:", error);
            return { success: false, error };
        }
    },
    
    async fetchReleasedPayslips(monthYear = null, employeeId = null) {
        if (!supabaseClient || (!monthYear && !employeeId)) return null;
        try {
            const rows = [];
            for (;;) {
                let query = supabaseClient.from('released_payslips').select('*', { count: 'exact' })
                    .order('month_year', { ascending: false }).order('id');
                if (monthYear) query = query.eq('month_year', monthYear);
                if (employeeId) query = query.eq('employee_id', employeeId);
                const { data, error, count } = await query.range(rows.length, rows.length + 499);
                if (error || !Array.isArray(data) || !Number.isInteger(count)) return null;
                rows.push(...data);
                if (rows.length === count) return rows;
                if (!data.length || rows.length > count) return null;
            }
        } catch { return null; }
    },
    async fetchPayrollInputs(month) {
        const { data, error } = await supabaseClient.rpc('payroll_review_inputs', { p_month: month });
        if (error || !Array.isArray(data)) throw new Error('Payroll inputs unavailable');
        return data;
    },
    async addPayrollPeople(people) {
        const {data,error}=await supabaseClient.rpc('payroll_add_people',{p_people:people.map(({employee_name,source_code})=>({employee_name,source_code}))});
        if(error||!Array.isArray(data)||data.length!==people.length)throw new Error(
            error?.code==='23505'||error?.message==='PAYROLL_PERSON_EXISTS'?'PAYROLL_PERSON_EXISTS':'PAYROLL_PERSON_FAILED');
        return data;
    },
    async payrollDraft(month, action, revision = null, items = null) {
        const {data,error}=await supabaseClient.rpc('payroll_draft',{
            p_month:month,p_action:action,p_revision:revision,p_items:items
        });
        if (error || !data) throw new Error(error?.message==='DRAFT_CHANGED'?'DRAFT_CHANGED':'Draft unavailable');
        return data;
    },
    async releaseReviewedPayslips(month, rows) {
        const { data, error } = await supabaseClient.rpc('release_reviewed_payslips', {
            p_month: month, p_rows: rows
        });
        return !error && data === rows.length;
    },
    async fetchPayrollAdjustments(monthYear) {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient.from('payroll_adjustments').select('*').eq('month_year', monthYear);
            if (error) throw error;
            return (data || []).map(applyI18nGetters);
        } catch (error) {
            console.error("fetchPayrollAdjustments Error:", error);
            return [];
        }
    },
    async savePayrollAdjustment(adjustmentData) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient.from('payroll_adjustments').insert([adjustmentData]);
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("savePayrollAdjustment Error:", error);
            return { success: false, error };
        }
    },
    async updateProfileTranslations(userId, displayNameAr, jobTitleAr) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient
                .from('profiles')
                .update({ 
                    display_name_ar: displayNameAr,
                    job_title_ar: jobTitleAr
                })
                .eq('id', userId);
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("updateProfileTranslations Error:", error);
            return { success: false, error };
        }
    },
    async fetchContractPrintRequests(filters = {}) {
        if (!supabaseClient) return [];
        try {
            let query = supabaseClient.from('contract_print_requests').select('*').order('requested_at', { ascending: false });
            if (filters.employeeId) query = query.eq('employee_id', filters.employeeId);
            if (filters.managerId) query = query.eq('manager_id', filters.managerId);
            if (filters.status) query = query.eq('status', filters.status);
            const { data, error } = await query;
            if (error) throw error;
            return data || [];
        } catch (error) {
            console.error('fetchContractPrintRequests Error:', error);
            return [];
        }
    },
    // Return only today's attendance sessions that are still open. Keeping this
    // query server-side prevents historical, unclosed records from appearing
    // in live dashboards such as Employees Radar.
    async fetchCurrentClockedInAttendance() {
        if (!supabaseClient) return [];
        try {
            const now = new Date();
            const today = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
            const { data, error } = await supabaseClient
                .from('attendance')
                .select('*')
                .eq('date', today)
                .is('clock_out_time', null)
                .order('clock_in_time', { ascending: false });
            if (error) throw error;
            return (data || []).map(applyI18nGetters);
        } catch (error) {
            console.error("fetchCurrentClockedInAttendance Error:", error);
            return [];
        }
    },
    async fetchArchivePeople() {
        const { data, error } = await supabaseClient.from('profiles')
            .select('id,emp_index,full_name,display_name_ar').order('emp_index');
        if (error) return [];
        return (data || []).map(applyI18nGetters);
    },
    async fetchArchiveBin() {
        const { data, error } = await supabaseClient.rpc('admin_archive_bin');
        if (error || !Array.isArray(data)) throw error || new Error('Invalid archive response');
        return data;
    },
    async deleteArchivedTasks(items) {
        const { data, error } = await supabaseClient.rpc('admin_delete_archived_tasks', { p_items: items });
        if (error || data !== items.length) throw error || new Error('Archive batch was not confirmed');
        return data;
    },
    async changeArchiveEntry(taskId, archivedAt, action, removalId) {
        const { data, error } = await supabaseClient.rpc('admin_change_archived_task', {
            p_task_id: taskId, p_archived_at: archivedAt, p_action: action, p_removal_id: removalId
        });
        if (error || !data) throw error || new Error('Archive change was not confirmed');
        return data;
    },
    async fetchArchivedTasks() {
        if (!supabaseClient) return null;
        try {
            const rows = [];
            const pageSize = 1000;
            for (;;) {
                const { data, error } = await supabaseClient.from('tasks').select('*')
                    .not('archived_at', 'is', null)
                    .order('archived_at', { ascending: false }).order('id')
                    .range(rows.length, rows.length + pageSize - 1);
                if (error) throw error;
                rows.push(...data);
                if (data.length < pageSize) return rows.map(applyI18nGetters);
            }
        } catch (error) {
            console.error("fetchArchivedTasks Error:", error);
            return null;
        }
    },
    // The Radar RPC masks both times for status-only viewers.
    async fetchEmployeesRadarAttendance() {
        if (!supabaseClient) return [];
        try {
            const today = getRiyadhDateISO();
            const { data, error } = await supabaseClient.rpc('get_employees_radar', { p_date: today });
            if (error) throw error;
            return (data || []).map(applyI18nGetters);
        } catch (error) {
            console.error('fetchEmployeesRadarAttendance Error:', error);
            return [];
        }
    },
    async clockOutFromRadar(attendanceId, location) {
        if (!supabaseClient || !attendanceId) return { success: false };
        try {
            const { data, error } = await supabaseClient.rpc('radar_clock_out', {
                p_attendance_id: attendanceId, p_location: location
            });
            return { success: !error && data === true };
        } catch {
            return { success: false };
        }
    },
    async fetchDashboardKpiCounts() {
        if (!supabaseClient) return null;
        try {
            const today = getRiyadhDateISO();
            const [profilesResult, attendanceResult, tasksResult, requestsResult] = await Promise.all([
                supabaseClient.from('profiles').select('id', { count: 'exact', head: true }).eq('is_active', true),
                supabaseClient.from('attendance').select('id', { count: 'exact', head: true }).eq('date', today).is('clock_out_time', null),
                supabaseClient.from('tasks').select('status').is('archived_at', null),
                supabaseClient.from('requests').select('status')
            ]);
            const failedResult = [profilesResult, attendanceResult, tasksResult, requestsResult].find(result => result.error);
            if (failedResult) throw failedResult.error;
            return {
                totalEmployees: profilesResult.count || 0,
                clockedInNow: attendanceResult.count || 0,
                openTasks: (tasksResult.data || []).filter(task => {
                    const status = String(task.status || '').trim().toLowerCase().replace(/[_-]+/g, ' ');
                    return !['completed', 'approved', 'canceled', 'cancelled'].includes(status);
                }).length,
                pendingRequests: (requestsResult.data || []).filter(request => String(request.status || '').toUpperCase().startsWith('PENDING')).length
            };
        } catch (error) {
            console.error('fetchDashboardKpiCounts Error:', error);
            return null;
        }
    },
    async requestContractPrint(contractId, employeeId, managerId) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const { data, error } = await supabaseClient.from('contract_print_requests').insert([{
                contract_id: contractId, employee_id: employeeId, manager_id: managerId || null
            }]).select().single();
            if (error) throw error;
            if (managerId) await this.createNotification(managerId, 'An employee requested permission to print their contract.');
            return { success: true, data };
        } catch (error) {
            console.error('requestContractPrint Error:', error);
            return { success: false, error };
        }
    },
    async decideContractPrintRequest(requestId, status, managerNote = null) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const { data, error } = await supabaseClient.from('contract_print_requests').update({
                status, manager_note: managerNote, decided_at: new Date().toISOString()
            }).eq('id', requestId).select().single();
            if (error) throw error;
            await this.createNotification(data.employee_id, status === 'APPROVED' ? 'Your contract print request was approved.' : 'Your contract print request was rejected.');
            return { success: true, data };
        } catch (error) {
            console.error('decideContractPrintRequest Error:', error);
            return { success: false, error };
        }
    },
    async fetchHrSuiteBetaItems() {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient
                .from('hr_suite_beta_items')
                .select('*')
                .neq('status', 'ARCHIVED')
                .order('created_at', { ascending: false });
            if (error) throw error;
            return data || [];
        } catch (error) {
            console.error('fetchHrSuiteBetaItems Error:', error);
            return [];
        }
    },
    async saveHrSuiteBetaItem(item, itemId = null) {
        if (!supabaseClient) return { success: false, error: new Error('Supabase not initialized') };
        try {
            const payload = {
                category: item.category,
                title: item.title,
                title_ar: item.title_ar || null,
                employee_id: item.employee_id || null,
                owner_id: item.owner_id || null,
                status: item.status || 'DRAFT',
                priority: item.priority || 'MEDIUM',
                due_date: item.due_date || null,
                amount: item.amount === '' || item.amount == null ? null : Number(item.amount),
                notes: item.notes || null,
                metadata: item.metadata || {}
            };
            let query = itemId
                ? supabaseClient.from('hr_suite_beta_items').update(payload).eq('id', itemId)
                : supabaseClient.from('hr_suite_beta_items').insert([payload]);
            const { data, error } = await query.select().single();
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error('saveHrSuiteBetaItem Error:', error);
            return { success: false, error };
        }
    },
    async updateHrSuiteBetaItemStatus(itemId, status) {
        if (!supabaseClient || !itemId) return { success: false };
        try {
            const { data, error } = await supabaseClient
                .from('hr_suite_beta_items')
                .update({ status })
                .eq('id', itemId)
                .select()
                .single();
            if (error) throw error;
            return { success: true, data };
        } catch (error) {
            console.error('updateHrSuiteBetaItemStatus Error:', error);
            return { success: false, error };
        }
    },
    subscribeToHrSuiteBetaItems(callback) {
        if (!supabaseClient) return null;
        return supabaseClient.channel('hr-suite-beta-live')
            .on('postgres_changes', { event: '*', schema: 'public', table: 'hr_suite_beta_items' }, callback)
            .subscribe();
    },
    async updateJobTitleTranslation(jobTitleId, nameAr) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient.rpc('admin_update_job_title_translation', {
                p_job_title_id: jobTitleId,
                p_name_ar: nameAr
            });
            if (error) throw error;
            appCache.jobTitles = { data: null, time: 0 };
            return { success: true };
        } catch (error) {
            console.error('updateJobTitleTranslation Error:', error);
            return { success: false, error };
        }
    },
    async updateDepartmentTranslation(deptId, nameAr) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient
                .from('departments')
                .update({ name_ar: nameAr })
                .eq('id', deptId);
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("updateDepartmentTranslation Error:", error);
            return { success: false, error };
        }
    },
    async fetchRolePermissions(role) {
        if (!supabaseClient) return null;
        try {
            const { data, error } = await supabaseClient
                .from('role_permissions')
                .select('allowed_pages')
                .eq('role', role)
                .single();
            if (error && error.code !== 'PGRST116') throw error; // PGRST116 is no rows
            return data ? data.allowed_pages : null;
        } catch (error) {
            console.error("fetchRolePermissions Error:", error);
            return null;
        }
    },
    async fetchAllRolePermissions() {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient
                .from('role_permissions')
                .select('*')
                .order('role', { ascending: true });
            if (error) throw error;
            return data || [];
        } catch (error) {
            console.error("fetchAllRolePermissions Error:", error);
            return [];
        }
    },
    async updateRolePermissions(role, allowedPages, disabledFeatures = [], disabledPages = []) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient
                .from('role_permissions')
                .upsert({ role, allowed_pages: allowedPages, disabled_features: disabledFeatures, disabled_pages: disabledPages, updated_at: new Date().toISOString() }, { onConflict: 'role' });
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("updateRolePermissions Error:", error);
            return { success: false, error };
        }
    },
    async fetchUserPermissions(userId) {
        if (!supabaseClient || !userId) return null;
        try {
            const { data, error } = await supabaseClient
                .from('user_permissions')
                .select('*')
                .eq('user_id', userId)
                .maybeSingle();
            if (error) throw error;
            return data ? { allowedPages: data.allowed_pages || [], disabledFeatures: data.disabled_features || [], disabledPages: data.disabled_pages || [] } : null;
        } catch (error) {
            console.error("fetchUserPermissions Error:", error);
            return null;
        }
    },
    async fetchAllUserPermissions() {
        if (!supabaseClient) return [];
        try {
            const { data, error } = await supabaseClient
                .from('user_permissions')
                .select(`
                    *,
                    profiles:user_id(full_name, role)
                `);
            if (error) throw error;
            return data || [];
        } catch (error) {
            console.error("fetchAllUserPermissions Error:", error);
            return [];
        }
    },
    async updateUserPermissions(userId, allowedPages, disabledFeatures = [], disabledPages = []) {
        if (!supabaseClient) return { success: false };
        try {
            const { error } = await supabaseClient
                .from('user_permissions')
                .upsert({ user_id: userId, allowed_pages: allowedPages, disabled_features: disabledFeatures, disabled_pages: disabledPages, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
            if (error) throw error;
            return { success: true };
        } catch (error) {
            console.error("updateUserPermissions Error:", error);
            return { success: false, error };
        }
    }
};
