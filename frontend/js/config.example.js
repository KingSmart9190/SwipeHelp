/* Supabase connection: copy this file to config.js and fill in both values.
   Find them in the Supabase dashboard: Project Settings → API (the "Project URL", and the
   "anon" or "publishable" key). The key is safe to publish: the security rules in
   supabase/migrations decide what it can read and change. Never put the service_role or
   secret key here.
   Leave both empty to run in demo mode: sample data, nothing saved.
   config.js is not committed; the GitHub Pages deployment writes it from repository variables. */
window.SWIPEHELP_CONFIG = {
  supabaseUrl: '',
  supabaseAnonKey: '',
};
