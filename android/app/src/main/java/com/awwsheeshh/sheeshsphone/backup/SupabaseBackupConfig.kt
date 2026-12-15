package com.awwsheeshh.sheeshsphone.backup

/**
 * Public Supabase client configuration for optional cloud backups.
 *
 * The publishable key is intentionally client-visible. Authorization is enforced by
 * Supabase Auth + owner-scoped RLS; never replace this with a service-role key.
 */
internal object SupabaseBackupConfig {
    const val PROJECT_URL = "https://brodixnlinnprfhfqjys.supabase.co"
    const val PUBLISHABLE_KEY = "sb_publishable__NtxBR_2SaX9F9aYSsOCCw_4zbTykpS"
    const val STORAGE_BUCKET = "sheesh-cloud-backups"
    const val METADATA_TABLE = "sheesh_cloud_backups"
}
