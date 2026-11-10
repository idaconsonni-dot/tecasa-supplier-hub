import { createClient } from '@supabase/supabase-js';

// Publishable key: safe in the browser, all access is enforced by RLS.
export const supabase = createClient(
  'https://kubxeorwsncccsofddlp.supabase.co',
  'sb_publishable_mnu7Q4MPfQ-e1q0deXBJ6w_bJCj8_6e',
);

export const JIULONG_SAP_CODE = 'P00010';
export const DOCS_BUCKET = 'shipment-documents';
