export type RuntimeMode = 'development' | 'staging';

export type RuntimeInput = {
  mode?: string;
  supabaseUrl?: string;
  anonKey?: string;
};

export type RuntimeEnvironment =
  | { ready: true; mode: RuntimeMode; supabaseUrl: string; anonKey: string; projectRef: string }
  | { ready: false; mode: null; message: 'environment' | 'url' | 'key' | 'project' | 'mismatch' };

const STAGING_PROJECT_REF = 'jcfyyxsuspukcmybyhjj';
const LOCAL_DEVELOPMENT_REF = 'hr-sys';

function projectRefFromUrl(value: string): string | null {
  try {
    const parsed = new URL(value);
    const remote = parsed.hostname.match(/^([a-z0-9]+)\.supabase\.co$/i);
    if (remote && parsed.protocol === 'https:') return remote[1].toLowerCase();
    if (parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') && parsed.port === '54321') {
      return LOCAL_DEVELOPMENT_REF;
    }
  } catch {
    return null;
  }
  return null;
}

export function resolveRuntimeEnvironment(input: RuntimeInput): RuntimeEnvironment {
  const mode = input.mode?.trim().toLowerCase();
  if (mode !== 'development' && mode !== 'staging') return { ready: false, mode: null, message: 'environment' };

  const supabaseUrl = input.supabaseUrl?.trim();
  if (!supabaseUrl) return { ready: false, mode: null, message: 'url' };
  const anonKey = input.anonKey?.trim();
  if (!anonKey) return { ready: false, mode: null, message: 'key' };

  const urlProjectRef = projectRefFromUrl(supabaseUrl);
  // Phase 1 allows Development only on the local Supabase stack. A remote
  // Development project has not yet been identified, so fail closed.
  const configuredProjectRef = mode === 'staging' ? STAGING_PROJECT_REF : LOCAL_DEVELOPMENT_REF;
  if (mode === 'development' && urlProjectRef !== LOCAL_DEVELOPMENT_REF) {
    return { ready: false, mode: null, message: 'project' };
  }
  if (!urlProjectRef || urlProjectRef !== configuredProjectRef) {
    return { ready: false, mode: null, message: 'mismatch' };
  }

  return { ready: true, mode, supabaseUrl, anonKey, projectRef: configuredProjectRef };
}

