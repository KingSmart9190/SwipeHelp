/* Supabase connection.
   Find both values in the Supabase dashboard: Project Settings → API (the "Project URL", and the
   "anon" or "publishable" key). The key is safe to publish: the security rules in
   supabase/migrations decide what it can read and change. Never put the service_role or
   secret key here.
   Leave both empty to run in demo mode: sample data, nothing saved. */
window.SWIPEHELP_CONFIG = {
  supabaseUrl: 'https://akqoknoqljgjhaolxiih.supabase.co',
  supabaseAnonKey: 'sb_publishable_CRknyGxmA2ypHli3GhvGpw_36MspEG7',
};
