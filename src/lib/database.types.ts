
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "analyse_reservations": {
                  Row: {
                    "expire_le": string,"prise_le": string,"project_id": string,"tache": string
                  }
                  ComputedFields: never
                  Insert: {
                    "expire_le": string,"prise_le": string,"project_id": string,"tache": string
                  }
                  Update: {
                    "expire_le"?: string,"prise_le"?: string,"project_id"?: string,"tache"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "analyse_reservations_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["project_id"]
    },{
      foreignKeyName: "analyse_reservations_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "analyse_reservations_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "projects_to_analyze"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "analyse_reservations_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "triage_candidates"
      referencedColumns: ["project_id"]
    }
                  ]
                },"app_settings": {
                  Row: {
                    "calendar_token": string | null,"coordonnees_budget_change_le": string | null,"coordonnees_budget_change_par": string | null,"coordonnees_budget_usd": number,"daily_collect_changed_at": string | null,"daily_collect_changed_by": string | null,"daily_collect_enabled": boolean,"devis_recus_budget_change_le": string | null,"devis_recus_budget_change_par": string | null,"devis_recus_budget_usd": number,"digest_enabled": boolean,"digest_last_sent_at": string | null,"digest_recipients": (string)[],"digest_sender_company_id": string | null,"id": boolean,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "calendar_token"?: string | null,"coordonnees_budget_change_le"?: string | null,"coordonnees_budget_change_par"?: string | null,"coordonnees_budget_usd"?: number,"daily_collect_changed_at"?: string | null,"daily_collect_changed_by"?: string | null,"daily_collect_enabled"?: boolean,"devis_recus_budget_change_le"?: string | null,"devis_recus_budget_change_par"?: string | null,"devis_recus_budget_usd"?: number,"digest_enabled"?: boolean,"digest_last_sent_at"?: string | null,"digest_recipients"?: (string)[],"digest_sender_company_id"?: string | null,"id"?: boolean,"updated_at"?: string
                  }
                  Update: {
                    "calendar_token"?: string | null,"coordonnees_budget_change_le"?: string | null,"coordonnees_budget_change_par"?: string | null,"coordonnees_budget_usd"?: number,"daily_collect_changed_at"?: string | null,"daily_collect_changed_by"?: string | null,"daily_collect_enabled"?: boolean,"devis_recus_budget_change_le"?: string | null,"devis_recus_budget_change_par"?: string | null,"devis_recus_budget_usd"?: number,"digest_enabled"?: boolean,"digest_last_sent_at"?: string | null,"digest_recipients"?: (string)[],"digest_sender_company_id"?: string | null,"id"?: boolean,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "app_settings_digest_sender_company_id_fkey"
      columns: ["digest_sender_company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "app_settings_digest_sender_company_id_fkey"
      columns: ["digest_sender_company_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "app_settings_digest_sender_company_id_fkey"
      columns: ["digest_sender_company_id"]
isOneToOne: false
      referencedRelation: "project_matches"
      referencedColumns: ["company_id"]
    }
                  ]
                },"architectes_dossiers": {
                  Row: {
                    "architect_id": string,"cherche_le": string,"cout_usd": number,"id": string,"rapport": NonNullable<Json>,"recherche_id": string | null,"sources": (string)[]
                  }
                  ComputedFields: never
                  Insert: {
                    "architect_id": string,"cherche_le"?: string,"cout_usd"?: number,"id"?: string,"rapport": NonNullable<Json>,"recherche_id"?: string | null,"sources"?: (string)[]
                  }
                  Update: {
                    "architect_id"?: string,"cherche_le"?: string,"cout_usd"?: number,"id"?: string,"rapport"?: NonNullable<Json>,"recherche_id"?: string | null,"sources"?: (string)[]
                  }
                  Relationships: [
                    {
      foreignKeyName: "architectes_dossiers_architect_id_fkey"
      columns: ["architect_id"]
isOneToOne: false
      referencedRelation: "architect_overview"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "architectes_dossiers_architect_id_fkey"
      columns: ["architect_id"]
isOneToOne: false
      referencedRelation: "architects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "architectes_dossiers_recherche_id_fkey"
      columns: ["recherche_id"]
isOneToOne: false
      referencedRelation: "architectes_recherches"
      referencedColumns: ["id"]
    }
                  ]
                },"architectes_ne_plus_contacter_journal": {
                  Row: {
                    "action": string,"architect_id": string,"id": string,"le": string,"n": number,"nom": string,"par": string | null,"raison": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"architect_id": string,"id"?: string,"le"?: string,"n"?: never,"nom": string,"par"?: string | null,"raison"?: string | null
                  }
                  Update: {
                    "action"?: string,"architect_id"?: string,"id"?: string,"le"?: string,"n"?: never,"nom"?: string,"par"?: string | null,"raison"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"architectes_propositions": {
                  Row: {
                    "architect_id": string,"cree_le": string,"decide_le": string | null,"decide_par": string | null,"etat": string,"id": string,"raison": string,"recherche_id": string | null,"sorte": string,"source_url": string,"valeur": string,"valeur_cle": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "architect_id": string,"cree_le"?: string,"decide_le"?: string | null,"decide_par"?: string | null,"etat"?: string,"id"?: string,"raison": string,"recherche_id"?: string | null,"sorte": string,"source_url": string,"valeur": string,"valeur_cle"?: never
                  }
                  Update: {
                    "architect_id"?: string,"cree_le"?: string,"decide_le"?: string | null,"decide_par"?: string | null,"etat"?: string,"id"?: string,"raison"?: string,"recherche_id"?: string | null,"sorte"?: string,"source_url"?: string,"valeur"?: string,"valeur_cle"?: never
                  }
                  Relationships: [
                    {
      foreignKeyName: "architectes_propositions_architect_id_fkey"
      columns: ["architect_id"]
isOneToOne: false
      referencedRelation: "architect_overview"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "architectes_propositions_architect_id_fkey"
      columns: ["architect_id"]
isOneToOne: false
      referencedRelation: "architects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "architectes_propositions_recherche_id_fkey"
      columns: ["recherche_id"]
isOneToOne: false
      referencedRelation: "architectes_recherches"
      referencedColumns: ["id"]
    }
                  ]
                },"architectes_recherches": {
                  Row: {
                    "architect_id": string | null,"cherche_le": string,"cout_reserve_usd": number | null,"cout_usd": number,"declenchee_par": string,"demande": (string)[],"email_trouve": boolean,"erreur": string | null,"etat": string,"id": string,"jetons_entree": number,"jetons_sortie": number,"modele": string | null,"motifs": (string)[] | null,"recherches_web": number,"resultat": string | null,"site_trouve": boolean,"solde_le": string | null,"telephone_trouve": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "architect_id"?: string | null,"cherche_le"?: string,"cout_reserve_usd"?: number | null,"cout_usd"?: number,"declenchee_par"?: string,"demande": (string)[],"email_trouve"?: boolean,"erreur"?: string | null,"etat"?: string,"id"?: string,"jetons_entree"?: number,"jetons_sortie"?: number,"modele"?: string | null,"motifs"?: (string)[] | null,"recherches_web"?: number,"resultat"?: string | null,"site_trouve"?: boolean,"solde_le"?: string | null,"telephone_trouve"?: boolean
                  }
                  Update: {
                    "architect_id"?: string | null,"cherche_le"?: string,"cout_reserve_usd"?: number | null,"cout_usd"?: number,"declenchee_par"?: string,"demande"?: (string)[],"email_trouve"?: boolean,"erreur"?: string | null,"etat"?: string,"id"?: string,"jetons_entree"?: number,"jetons_sortie"?: number,"modele"?: string | null,"motifs"?: (string)[] | null,"recherches_web"?: number,"resultat"?: string | null,"site_trouve"?: boolean,"solde_le"?: string | null,"telephone_trouve"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "architectes_recherches_architect_id_fkey"
      columns: ["architect_id"]
isOneToOne: false
      referencedRelation: "architect_overview"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "architectes_recherches_architect_id_fkey"
      columns: ["architect_id"]
isOneToOne: false
      referencedRelation: "architects"
      referencedColumns: ["id"]
    }
                  ]
                },"architects": {
                  Row: {
                    "address": string | null,"ajoute_le": string | null,"ajoute_par": string | null,"bureau_id": string | null,"canton": string | null,"canton_source": string | null,"created_at": string,"email": string | null,"email_checked_at": string | null,"email_confidence": string | null,"email_search_failed_at": string | null,"email_source_url": string | null,"id": string,"name": string,"name_key": string,"nature": string | null,"ne_plus_contacter": boolean,"ne_plus_contacter_le": string | null,"ne_plus_contacter_par": string | null,"ne_plus_contacter_raison": string | null,"notes": string | null,"origine": string,"phone": string | null,"phone_confidence": string | null,"phone_source_url": string | null,"source_id": string | null,"source_lu_le": string | null,"source_nom": string | null,"source_url": string | null,"updated_at": string,"website": string | null,"website_provenance": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"ajoute_le"?: string | null,"ajoute_par"?: string | null,"bureau_id"?: string | null,"canton"?: string | null,"canton_source"?: string | null,"created_at"?: string,"email"?: string | null,"email_checked_at"?: string | null,"email_confidence"?: string | null,"email_search_failed_at"?: string | null,"email_source_url"?: string | null,"id"?: string,"name": string,"name_key": string,"nature"?: string | null,"ne_plus_contacter"?: boolean,"ne_plus_contacter_le"?: string | null,"ne_plus_contacter_par"?: string | null,"ne_plus_contacter_raison"?: string | null,"notes"?: string | null,"origine"?: string,"phone"?: string | null,"phone_confidence"?: string | null,"phone_source_url"?: string | null,"source_id"?: string | null,"source_lu_le"?: string | null,"source_nom"?: string | null,"source_url"?: string | null,"updated_at"?: string,"website"?: string | null,"website_provenance"?: string | null
                  }
                  Update: {
                    "address"?: string | null,"ajoute_le"?: string | null,"ajoute_par"?: string | null,"bureau_id"?: string | null,"canton"?: string | null,"canton_source"?: string | null,"created_at"?: string,"email"?: string | null,"email_checked_at"?: string | null,"email_confidence"?: string | null,"email_search_failed_at"?: string | null,"email_source_url"?: string | null,"id"?: string,"name"?: string,"name_key"?: string,"nature"?: string | null,"ne_plus_contacter"?: boolean,"ne_plus_contacter_le"?: string | null,"ne_plus_contacter_par"?: string | null,"ne_plus_contacter_raison"?: string | null,"notes"?: string | null,"origine"?: string,"phone"?: string | null,"phone_confidence"?: string | null,"phone_source_url"?: string | null,"source_id"?: string | null,"source_lu_le"?: string | null,"source_nom"?: string | null,"source_url"?: string | null,"updated_at"?: string,"website"?: string | null,"website_provenance"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "architects_bureau_id_fkey"
      columns: ["bureau_id"]
isOneToOne: false
      referencedRelation: "architect_overview"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "architects_bureau_id_fkey"
      columns: ["bureau_id"]
isOneToOne: false
      referencedRelation: "architects"
      referencedColumns: ["id"]
    }
                  ]
                },"clients": {
                  Row: {
                    "address": string | null,"architect_id": string | null,"created_at": string,"created_by": string | null,"email": string | null,"id": string,"kind": string | null,"name": string,"notes": string | null,"phone": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"architect_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"id"?: string,"kind"?: string | null,"name": string,"notes"?: string | null,"phone"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "address"?: string | null,"architect_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"email"?: string | null,"id"?: string,"kind"?: string | null,"name"?: string,"notes"?: string | null,"phone"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "clients_architect_id_fkey"
      columns: ["architect_id"]
isOneToOne: true
      referencedRelation: "architect_overview"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "clients_architect_id_fkey"
      columns: ["architect_id"]
isOneToOne: true
      referencedRelation: "architects"
      referencedColumns: ["id"]
    }
                  ]
                },"collector_runs": {
                  Row: {
                    "error": string | null,"fetched_count": number | null,"finished_at": string | null,"id": string,"new_count": number | null,"source": string,"started_at": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "error"?: string | null,"fetched_count"?: number | null,"finished_at"?: string | null,"id"?: string,"new_count"?: number | null,"source": string,"started_at"?: string,"status"?: string
                  }
                  Update: {
                    "error"?: string | null,"fetched_count"?: number | null,"finished_at"?: string | null,"id"?: string,"new_count"?: number | null,"source"?: string,"started_at"?: string,"status"?: string
                  }
                  Relationships: [
                    
                  ]
                },"companies": {
                  Row: {
                    "activity_description": string | null,"address": string | null,"base_east": number | null,"base_label": string | null,"base_locality": string | null,"base_north": number | null,"brand_color": string | null,"cantons": (string)[],"certifications": string | null,"cfc_codes": (string)[],"communes": (string)[],"contact_name": string | null,"created_at": string,"email": string | null,"employees_count": number | null,"founded_year": number | null,"id": string,"insurance_rc": string | null,"is_active": boolean,"legal_name": string | null,"letter_template": string | null,"logo_path": string | null,"mark_letters": string | null,"name": string,"phone": string | null,"presentation": string | null,"project_sizes": (string)[],"quote_domain": string | null,"quote_domain_verified_at": string | null,"quote_payment_terms": string | null,"quote_validity_days": number,"radius_km": number | null,"reference_projects": string | null,"short_name": string | null,"signatory_name": string | null,"signatory_role": string | null,"signature": string | null,"uid_number": string | null,"updated_at": string,"wants_public_tenders": boolean,"website": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "activity_description"?: string | null,"address"?: string | null,"base_east"?: number | null,"base_label"?: string | null,"base_locality"?: string | null,"base_north"?: number | null,"brand_color"?: string | null,"cantons"?: (string)[],"certifications"?: string | null,"cfc_codes"?: (string)[],"communes"?: (string)[],"contact_name"?: string | null,"created_at"?: string,"email"?: string | null,"employees_count"?: number | null,"founded_year"?: number | null,"id"?: string,"insurance_rc"?: string | null,"is_active"?: boolean,"legal_name"?: string | null,"letter_template"?: string | null,"logo_path"?: string | null,"mark_letters"?: string | null,"name": string,"phone"?: string | null,"presentation"?: string | null,"project_sizes"?: (string)[],"quote_domain"?: string | null,"quote_domain_verified_at"?: string | null,"quote_payment_terms"?: string | null,"quote_validity_days"?: number,"radius_km"?: number | null,"reference_projects"?: string | null,"short_name"?: string | null,"signatory_name"?: string | null,"signatory_role"?: string | null,"signature"?: string | null,"uid_number"?: string | null,"updated_at"?: string,"wants_public_tenders"?: boolean,"website"?: string | null
                  }
                  Update: {
                    "activity_description"?: string | null,"address"?: string | null,"base_east"?: number | null,"base_label"?: string | null,"base_locality"?: string | null,"base_north"?: number | null,"brand_color"?: string | null,"cantons"?: (string)[],"certifications"?: string | null,"cfc_codes"?: (string)[],"communes"?: (string)[],"contact_name"?: string | null,"created_at"?: string,"email"?: string | null,"employees_count"?: number | null,"founded_year"?: number | null,"id"?: string,"insurance_rc"?: string | null,"is_active"?: boolean,"legal_name"?: string | null,"letter_template"?: string | null,"logo_path"?: string | null,"mark_letters"?: string | null,"name"?: string,"phone"?: string | null,"presentation"?: string | null,"project_sizes"?: (string)[],"quote_domain"?: string | null,"quote_domain_verified_at"?: string | null,"quote_payment_terms"?: string | null,"quote_validity_days"?: number,"radius_km"?: number | null,"reference_projects"?: string | null,"short_name"?: string | null,"signatory_name"?: string | null,"signatory_role"?: string | null,"signature"?: string | null,"uid_number"?: string | null,"updated_at"?: string,"wants_public_tenders"?: boolean,"website"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"company_documents": {
                  Row: {
                    "company_id": string,"created_at": string,"doc_type": string,"expires_on": string | null,"file_name": string,"id": string,"issued_on": string | null,"label": string | null,"notes": string | null,"storage_path": string,"uploaded_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"created_at"?: string,"doc_type": string,"expires_on"?: string | null,"file_name": string,"id"?: string,"issued_on"?: string | null,"label"?: string | null,"notes"?: string | null,"storage_path": string,"uploaded_by"?: string | null
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"doc_type"?: string,"expires_on"?: string | null,"file_name"?: string,"id"?: string,"issued_on"?: string | null,"label"?: string | null,"notes"?: string | null,"storage_path"?: string,"uploaded_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "company_documents_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "company_documents_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "company_documents_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "project_matches"
      referencedColumns: ["company_id"]
    }
                  ]
                },"company_mail_settings": {
                  Row: {
                    "company_id": string,"from_name": string | null,"password_encrypted": string,"smtp_host": string,"smtp_port": number,"smtp_user": string,"updated_at": string,"verified_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"from_name"?: string | null,"password_encrypted": string,"smtp_host"?: string,"smtp_port"?: number,"smtp_user": string,"updated_at"?: string,"verified_at"?: string | null
                  }
                  Update: {
                    "company_id"?: string,"from_name"?: string | null,"password_encrypted"?: string,"smtp_host"?: string,"smtp_port"?: number,"smtp_user"?: string,"updated_at"?: string,"verified_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "company_mail_settings_company_id_fkey"
      columns: ["company_id"]
isOneToOne: true
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "company_mail_settings_company_id_fkey"
      columns: ["company_id"]
isOneToOne: true
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "company_mail_settings_company_id_fkey"
      columns: ["company_id"]
isOneToOne: true
      referencedRelation: "project_matches"
      referencedColumns: ["company_id"]
    }
                  ]
                },"company_quote_domains_anciens": {
                  Row: {
                    "company_id": string,"domaine": string,"retire_le": string,"verifie_le": string
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"domaine": string,"retire_le"?: string,"verifie_le": string
                  }
                  Update: {
                    "company_id"?: string,"domaine"?: string,"retire_le"?: string,"verifie_le"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "company_quote_domains_anciens_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "company_quote_domains_anciens_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "company_quote_domains_anciens_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "project_matches"
      referencedColumns: ["company_id"]
    }
                  ]
                },"company_references": {
                  Row: {
                    "annee": number | null,"company_id": string,"contact": string | null,"created_at": string,"created_by": string | null,"id": string,"lieu": string | null,"maitre_ouvrage": string | null,"objet": string,"ordre": number,"updated_at": string,"volume": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "annee"?: number | null,"company_id": string,"contact"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"lieu"?: string | null,"maitre_ouvrage"?: string | null,"objet": string,"ordre"?: number,"updated_at"?: string,"volume"?: string | null
                  }
                  Update: {
                    "annee"?: number | null,"company_id"?: string,"contact"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"lieu"?: string | null,"maitre_ouvrage"?: string | null,"objet"?: string,"ordre"?: number,"updated_at"?: string,"volume"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "company_references_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "company_references_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "company_references_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "project_matches"
      referencedColumns: ["company_id"]
    }
                  ]
                },"company_signatures": {
                  Row: {
                    "company_id": string,"png": string,"presign_quotes": boolean,"signer_name": string,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"png": string,"presign_quotes"?: boolean,"signer_name": string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "company_id"?: string,"png"?: string,"presign_quotes"?: boolean,"signer_name"?: string,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "company_signatures_company_id_fkey"
      columns: ["company_id"]
isOneToOne: true
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "company_signatures_company_id_fkey"
      columns: ["company_id"]
isOneToOne: true
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "company_signatures_company_id_fkey"
      columns: ["company_id"]
isOneToOne: true
      referencedRelation: "project_matches"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "company_signatures_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"devis_recus": {
                  Row: {
                    "architect_id": string | null,"arrondi": number | null,"chemin_fichier": string,"commune": string | null,"controles": NonNullable<Json>,"cout_usd": number | null,"date_devis": string | null,"depose_le": string,"depose_par": string | null,"empreinte_fichier": string,"entreprise": string,"escompte_pct": number | null,"facteur_net": number | null,"id": string,"informations": NonNullable<Json>,"lignes_ttc": boolean,"localite": string | null,"modele": string | null,"monnaie": string,"nature": (string)[],"nombre_elements": number,"notes": NonNullable<Json>,"numero": string | null,"project_id": string | null,"rabais_montant": number | null,"rabais_pct": number | null,"somme_brute": number,"somme_lignes": number,"total_ht": number | null,"total_lignes": number | null,"total_ttc": number | null,"tva_montant": number | null,"tva_pct": number | null,"verdict_totaux": string
                  }
                  ComputedFields: never
                  Insert: {
                    "architect_id"?: string | null,"arrondi"?: number | null,"chemin_fichier": string,"commune"?: string | null,"controles"?: NonNullable<Json>,"cout_usd"?: number | null,"date_devis"?: string | null,"depose_le"?: string,"depose_par"?: string | null,"empreinte_fichier": string,"entreprise": string,"escompte_pct"?: number | null,"facteur_net"?: number | null,"id"?: string,"informations"?: NonNullable<Json>,"lignes_ttc"?: boolean,"localite"?: string | null,"modele"?: string | null,"monnaie"?: string,"nature"?: (string)[],"nombre_elements": number,"notes"?: NonNullable<Json>,"numero"?: string | null,"project_id"?: string | null,"rabais_montant"?: number | null,"rabais_pct"?: number | null,"somme_brute": number,"somme_lignes": number,"total_ht"?: number | null,"total_lignes"?: number | null,"total_ttc"?: number | null,"tva_montant"?: number | null,"tva_pct"?: number | null,"verdict_totaux": string
                  }
                  Update: {
                    "architect_id"?: string | null,"arrondi"?: number | null,"chemin_fichier"?: string,"commune"?: string | null,"controles"?: NonNullable<Json>,"cout_usd"?: number | null,"date_devis"?: string | null,"depose_le"?: string,"depose_par"?: string | null,"empreinte_fichier"?: string,"entreprise"?: string,"escompte_pct"?: number | null,"facteur_net"?: number | null,"id"?: string,"informations"?: NonNullable<Json>,"lignes_ttc"?: boolean,"localite"?: string | null,"modele"?: string | null,"monnaie"?: string,"nature"?: (string)[],"nombre_elements"?: number,"notes"?: NonNullable<Json>,"numero"?: string | null,"project_id"?: string | null,"rabais_montant"?: number | null,"rabais_pct"?: number | null,"somme_brute"?: number,"somme_lignes"?: number,"total_ht"?: number | null,"total_lignes"?: number | null,"total_ttc"?: number | null,"tva_montant"?: number | null,"tva_pct"?: number | null,"verdict_totaux"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "devis_recus_architect_id_fkey"
      columns: ["architect_id"]
isOneToOne: false
      referencedRelation: "architect_overview"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "devis_recus_architect_id_fkey"
      columns: ["architect_id"]
isOneToOne: false
      referencedRelation: "architects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "devis_recus_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["project_id"]
    },{
      foreignKeyName: "devis_recus_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "devis_recus_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects_to_analyze"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "devis_recus_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "triage_candidates"
      referencedColumns: ["project_id"]
    }
                  ]
                },"devis_recus_chapitres": {
                  Row: {
                    "controle": string | null,"devis_id": string,"forfait": boolean,"hors_total": boolean,"montant": number | null,"numero": string | null,"rang": number,"titre": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "controle"?: string | null,"devis_id": string,"forfait"?: boolean,"hors_total"?: boolean,"montant"?: number | null,"numero"?: string | null,"rang": number,"titre"?: string | null
                  }
                  Update: {
                    "controle"?: string | null,"devis_id"?: string,"forfait"?: boolean,"hors_total"?: boolean,"montant"?: number | null,"numero"?: string | null,"rang"?: number,"titre"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "devis_recus_chapitres_devis_id_fkey"
      columns: ["devis_id"]
isOneToOne: false
      referencedRelation: "devis_recus"
      referencedColumns: ["id"]
    }
                  ]
                },"devis_recus_comparaisons": {
                  Row: {
                    "cible": string,"company_id": string,"cree_le": string,"cree_par": string | null,"devis_efface_le": string | null,"devis_id": string,"id": string,"ordre": number,"quote_id": string | null,"resume": Json | null,"resume_le": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cible": string,"company_id": string,"cree_le"?: string,"cree_par"?: string | null,"devis_efface_le"?: string | null,"devis_id": string,"id"?: string,"ordre"?: never,"quote_id"?: string | null,"resume"?: Json | null,"resume_le"?: string | null
                  }
                  Update: {
                    "cible"?: string,"company_id"?: string,"cree_le"?: string,"cree_par"?: string | null,"devis_efface_le"?: string | null,"devis_id"?: string,"id"?: string,"ordre"?: never,"quote_id"?: string | null,"resume"?: Json | null,"resume_le"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "devis_recus_comparaisons_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "devis_recus_comparaisons_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "devis_recus_comparaisons_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "project_matches"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "devis_recus_comparaisons_devis_id_fkey"
      columns: ["devis_id"]
isOneToOne: false
      referencedRelation: "devis_recus"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "devis_recus_comparaisons_quote_id_fkey"
      columns: ["quote_id"]
isOneToOne: false
      referencedRelation: "quotes"
      referencedColumns: ["id"]
    }
                  ]
                },"devis_recus_depenses": {
                  Row: {
                    "cout_reserve_usd": number,"cout_usd": number,"devis_id": string | null,"etat": string,"id": string,"jetons_entree": number,"jetons_sortie": number,"modele": string,"reserve_le": string,"resultat": string | null,"solde_le": string | null,"sorte": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cout_reserve_usd": number,"cout_usd": number,"devis_id"?: string | null,"etat"?: string,"id"?: string,"jetons_entree"?: number,"jetons_sortie"?: number,"modele": string,"reserve_le"?: string,"resultat"?: string | null,"solde_le"?: string | null,"sorte": string
                  }
                  Update: {
                    "cout_reserve_usd"?: number,"cout_usd"?: number,"devis_id"?: string | null,"etat"?: string,"id"?: string,"jetons_entree"?: number,"jetons_sortie"?: number,"modele"?: string,"reserve_le"?: string,"resultat"?: string | null,"solde_le"?: string | null,"sorte"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "devis_recus_depenses_devis_id_fkey"
      columns: ["devis_id"]
isOneToOne: false
      referencedRelation: "devis_recus"
      referencedColumns: ["id"]
    }
                  ]
                },"devis_recus_gestes": {
                  Row: {
                    "article_id": string | null,"comparaison_id": string,"designation": string | null,"id": string,"poste_designation": string | null,"poste_id": string | null,"poste_prix": number | null,"postes": Json | null,"price_item_id": string | null,"prix": number | null,"prix_poses": boolean,"rang": number,"saisi_le": string,"saisi_par": string | null,"sorte": string,"unite": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "article_id"?: string | null,"comparaison_id": string,"designation"?: string | null,"id"?: string,"poste_designation"?: string | null,"poste_id"?: string | null,"poste_prix"?: number | null,"postes"?: Json | null,"price_item_id"?: string | null,"prix"?: number | null,"prix_poses"?: boolean,"rang": number,"saisi_le"?: string,"saisi_par"?: string | null,"sorte": string,"unite"?: string | null
                  }
                  Update: {
                    "article_id"?: string | null,"comparaison_id"?: string,"designation"?: string | null,"id"?: string,"poste_designation"?: string | null,"poste_id"?: string | null,"poste_prix"?: number | null,"postes"?: Json | null,"price_item_id"?: string | null,"prix"?: number | null,"prix_poses"?: boolean,"rang"?: number,"saisi_le"?: string,"saisi_par"?: string | null,"sorte"?: string,"unite"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "devis_recus_gestes_comparaison_id_fkey"
      columns: ["comparaison_id"]
isOneToOne: false
      referencedRelation: "devis_recus_comparaisons"
      referencedColumns: ["id"]
    }
                  ]
                },"devis_recus_lignes": {
                  Row: {
                    "chapitre_rang": number | null,"complement": string | null,"controle": string,"designation": string,"devis_id": string,"explication": string | null,"hauteur_mm": number | null,"hors_total": boolean,"largeur_mm": number | null,"montant": number | null,"niveau": string,"numero": string | null,"prix_unitaire": number | null,"quantite": number | null,"rang": number,"sorte": string,"surface_m2": number | null,"travaux": (string)[],"unite": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "chapitre_rang"?: number | null,"complement"?: string | null,"controle": string,"designation": string,"devis_id": string,"explication"?: string | null,"hauteur_mm"?: number | null,"hors_total"?: boolean,"largeur_mm"?: number | null,"montant"?: number | null,"niveau": string,"numero"?: string | null,"prix_unitaire"?: number | null,"quantite"?: number | null,"rang": number,"sorte": string,"surface_m2"?: number | null,"travaux"?: (string)[],"unite"?: string | null
                  }
                  Update: {
                    "chapitre_rang"?: number | null,"complement"?: string | null,"controle"?: string,"designation"?: string,"devis_id"?: string,"explication"?: string | null,"hauteur_mm"?: number | null,"hors_total"?: boolean,"largeur_mm"?: number | null,"montant"?: number | null,"niveau"?: string,"numero"?: string | null,"prix_unitaire"?: number | null,"quantite"?: number | null,"rang"?: number,"sorte"?: string,"surface_m2"?: number | null,"travaux"?: (string)[],"unite"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "devis_recus_lignes_devis_id_chapitre_rang_fkey"
      columns: ["devis_id","chapitre_rang"]
isOneToOne: false
      referencedRelation: "devis_recus_chapitres"
      referencedColumns: ["devis_id","rang"]
    },{
      foreignKeyName: "devis_recus_lignes_devis_id_fkey"
      columns: ["devis_id"]
isOneToOne: false
      referencedRelation: "devis_recus"
      referencedColumns: ["id"]
    }
                  ]
                },"devis_recus_rapprochements": {
                  Row: {
                    "article_id": string | null,"comparaison_id": string,"confiance": string,"cree_le": string,"note": string | null,"origine": string,"poste_designation": string | null,"poste_id": string | null,"poste_prix": number | null,"postes": Json | null,"rang": number
                  }
                  ComputedFields: never
                  Insert: {
                    "article_id"?: string | null,"comparaison_id": string,"confiance": string,"cree_le"?: string,"note"?: string | null,"origine": string,"poste_designation"?: string | null,"poste_id"?: string | null,"poste_prix"?: number | null,"postes"?: Json | null,"rang": number
                  }
                  Update: {
                    "article_id"?: string | null,"comparaison_id"?: string,"confiance"?: string,"cree_le"?: string,"note"?: string | null,"origine"?: string,"poste_designation"?: string | null,"poste_id"?: string | null,"poste_prix"?: number | null,"postes"?: Json | null,"rang"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "devis_recus_rapprochements_comparaison_id_fkey"
      columns: ["comparaison_id"]
isOneToOne: false
      referencedRelation: "devis_recus_comparaisons"
      referencedColumns: ["id"]
    }
                  ]
                },"dossier_series": {
                  Row: {
                    "company_id": string | null,"deposee_le": string,"deposee_par": string | null,"empreinte": string,"feuilles": NonNullable<Json>,"format": string,"id": string,"lisible": boolean,"name": string,"path": string,"postes": number,"project_id": string,"raison": string | null,"remplissable": boolean,"taille": number
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id"?: string | null,"deposee_le"?: string,"deposee_par"?: string | null,"empreinte": string,"feuilles"?: NonNullable<Json>,"format": string,"id"?: string,"lisible": boolean,"name": string,"path": string,"postes"?: number,"project_id": string,"raison"?: string | null,"remplissable"?: boolean,"taille": number
                  }
                  Update: {
                    "company_id"?: string | null,"deposee_le"?: string,"deposee_par"?: string | null,"empreinte"?: string,"feuilles"?: NonNullable<Json>,"format"?: string,"id"?: string,"lisible"?: boolean,"name"?: string,"path"?: string,"postes"?: number,"project_id"?: string,"raison"?: string | null,"remplissable"?: boolean,"taille"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "dossier_series_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "dossier_series_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "dossier_series_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "project_matches"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "dossier_series_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["project_id"]
    },{
      foreignKeyName: "dossier_series_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "dossier_series_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects_to_analyze"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "dossier_series_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "triage_candidates"
      referencedColumns: ["project_id"]
    }
                  ]
                },"dossier_series_choix": {
                  Row: {
                    "choisie_le": string,"choisie_par": string | null,"company_id": string,"project_id": string,"serie_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "choisie_le"?: string,"choisie_par"?: string | null,"company_id": string,"project_id": string,"serie_id": string
                  }
                  Update: {
                    "choisie_le"?: string,"choisie_par"?: string | null,"company_id"?: string,"project_id"?: string,"serie_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "dossier_series_choix_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "dossier_series_choix_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "dossier_series_choix_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "project_matches"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "dossier_series_choix_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["project_id"]
    },{
      foreignKeyName: "dossier_series_choix_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "dossier_series_choix_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects_to_analyze"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "dossier_series_choix_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "triage_candidates"
      referencedColumns: ["project_id"]
    },{
      foreignKeyName: "dossier_series_choix_serie_id_project_id_fkey"
      columns: ["serie_id","project_id"]
isOneToOne: false
      referencedRelation: "dossier_series"
      referencedColumns: ["id","project_id"]
    }
                  ]
                },"estimates": {
                  Row: {
                    "bordereau_telecharge_le": string | null,"bordereau_telecharge_prix": number | null,"bordereau_telecharge_version": number | null,"company_id": string,"confirmation": Json | null,"created_at": string,"created_by": string | null,"error": string | null,"file_name": string | null,"id": string,"input_tokens": number | null,"lecture": Json | null,"model": string | null,"output_tokens": number | null,"positions": NonNullable<Json>,"project_id": string,"reserve_empreinte": string | null,"reserve_le": string | null,"serie_id": string | null,"source": string | null,"source_empreinte": string | null,"status": string,"total": number | null,"truncated": boolean,"updated_at": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "bordereau_telecharge_le"?: string | null,"bordereau_telecharge_prix"?: number | null,"bordereau_telecharge_version"?: number | null,"company_id": string,"confirmation"?: Json | null,"created_at"?: string,"created_by"?: string | null,"error"?: string | null,"file_name"?: string | null,"id"?: string,"input_tokens"?: number | null,"lecture"?: Json | null,"model"?: string | null,"output_tokens"?: number | null,"positions"?: NonNullable<Json>,"project_id": string,"reserve_empreinte"?: string | null,"reserve_le"?: string | null,"serie_id"?: string | null,"source"?: string | null,"source_empreinte"?: string | null,"status"?: string,"total"?: number | null,"truncated"?: boolean,"updated_at"?: string,"version"?: number
                  }
                  Update: {
                    "bordereau_telecharge_le"?: string | null,"bordereau_telecharge_prix"?: number | null,"bordereau_telecharge_version"?: number | null,"company_id"?: string,"confirmation"?: Json | null,"created_at"?: string,"created_by"?: string | null,"error"?: string | null,"file_name"?: string | null,"id"?: string,"input_tokens"?: number | null,"lecture"?: Json | null,"model"?: string | null,"output_tokens"?: number | null,"positions"?: NonNullable<Json>,"project_id"?: string,"reserve_empreinte"?: string | null,"reserve_le"?: string | null,"serie_id"?: string | null,"source"?: string | null,"source_empreinte"?: string | null,"status"?: string,"total"?: number | null,"truncated"?: boolean,"updated_at"?: string,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "estimates_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estimates_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "estimates_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "project_matches"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "estimates_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["project_id"]
    },{
      foreignKeyName: "estimates_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estimates_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects_to_analyze"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "estimates_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "triage_candidates"
      referencedColumns: ["project_id"]
    },{
      foreignKeyName: "estimates_serie_id_fkey"
      columns: ["serie_id"]
isOneToOne: false
      referencedRelation: "dossier_series"
      referencedColumns: ["id"]
    }
                  ]
                },"follow_ups": {
                  Row: {
                    "body": string,"created_at": string,"draft_id": string | null,"ecartee_le": string | null,"ecartee_par": string | null,"id": string,"model": string | null,"quote_id": string | null,"reason": string,"recipient_email": string | null,"send_error": string | null,"sent_at": string | null,"status": string,"subject": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"created_at"?: string,"draft_id"?: string | null,"ecartee_le"?: string | null,"ecartee_par"?: string | null,"id"?: string,"model"?: string | null,"quote_id"?: string | null,"reason": string,"recipient_email"?: string | null,"send_error"?: string | null,"sent_at"?: string | null,"status"?: string,"subject": string,"updated_at"?: string
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"draft_id"?: string | null,"ecartee_le"?: string | null,"ecartee_par"?: string | null,"id"?: string,"model"?: string | null,"quote_id"?: string | null,"reason"?: string,"recipient_email"?: string | null,"send_error"?: string | null,"sent_at"?: string | null,"status"?: string,"subject"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "follow_ups_draft_id_fkey"
      columns: ["draft_id"]
isOneToOne: false
      referencedRelation: "offer_drafts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "follow_ups_quote_id_fkey"
      columns: ["quote_id"]
isOneToOne: false
      referencedRelation: "quotes"
      referencedColumns: ["id"]
    }
                  ]
                },"jobs": {
                  Row: {
                    "alerted_at": string | null,"created_at": string,"created_by": string | null,"error": string | null,"finished_at": string | null,"id": string,"payload": NonNullable<Json>,"result": Json | null,"started_at": string | null,"status": string,"type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "alerted_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"error"?: string | null,"finished_at"?: string | null,"id"?: string,"payload"?: NonNullable<Json>,"result"?: Json | null,"started_at"?: string | null,"status"?: string,"type": string
                  }
                  Update: {
                    "alerted_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"error"?: string | null,"finished_at"?: string | null,"id"?: string,"payload"?: NonNullable<Json>,"result"?: Json | null,"started_at"?: string | null,"status"?: string,"type"?: string
                  }
                  Relationships: [
                    
                  ]
                },"notes_des_paires": {
                  Row: {
                    "code": string | null,"company_id": string,"confiance": string | null,"departage": number | null,"hors_choix": boolean | null,"hors_zone": boolean | null,"mention": string | null,"motif": string | null,"note": number | null,"project_id": string,"raison": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "code"?: string | null,"company_id": string,"confiance"?: string | null,"departage"?: number | null,"hors_choix"?: boolean | null,"hors_zone"?: boolean | null,"mention"?: string | null,"motif"?: string | null,"note"?: number | null,"project_id": string,"raison"?: string | null
                  }
                  Update: {
                    "code"?: string | null,"company_id"?: string,"confiance"?: string | null,"departage"?: number | null,"hors_choix"?: boolean | null,"hors_zone"?: boolean | null,"mention"?: string | null,"motif"?: string | null,"note"?: number | null,"project_id"?: string,"raison"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "notes_des_paires_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notes_des_paires_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "notes_des_paires_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "project_matches"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "notes_des_paires_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["project_id"]
    },{
      foreignKeyName: "notes_des_paires_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notes_des_paires_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects_to_analyze"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notes_des_paires_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "triage_candidates"
      referencedColumns: ["project_id"]
    }
                  ]
                },"npa_localites": {
                  Row: {
                    "canton": string,"etat_du": string | null,"localite": string,"localite_cle": string | null,"npa": number,"part_adresses": number | null,"source": string
                  }
                  ComputedFields: never
                  Insert: {
                    "canton": string,"etat_du"?: string | null,"localite": string,"localite_cle"?: never,"npa": number,"part_adresses"?: number | null,"source": string
                  }
                  Update: {
                    "canton"?: string,"etat_du"?: string | null,"localite"?: string,"localite_cle"?: never,"npa"?: number,"part_adresses"?: number | null,"source"?: string
                  }
                  Relationships: [
                    
                  ]
                },"offer_drafts": {
                  Row: {
                    "assigned_to": string | null,"channel": string | null,"company_id": string,"contact_id": string | null,"content": NonNullable<Json>,"created_at": string,"created_by": string | null,"depart_appel": string | null,"depart_date_lettre": string | null,"depart_politesse": string | null,"depose_by": string | null,"depose_le": string | null,"depose_manques": Json | null,"depose_par": string | null,"destinataire_corrige_le": string | null,"exportee_le": string | null,"group_member": boolean,"id": string,"input_tokens": number | null,"kind": string,"lettre_imprimee_le": string | null,"model": string | null,"next_action_on": string | null,"outcome": string | null,"outcome_amount": number | null,"outcome_note": string | null,"outcome_updated_at": string | null,"output_tokens": number | null,"ouverte_messagerie_le": string | null,"project_id": string,"quoted_at": string | null,"recipient_address": string | null,"recipient_civilite": string | null,"recipient_email": string | null,"recipient_kind": string | null,"recipient_name": string | null,"recipient_phone": string | null,"replied_at": string | null,"repris_de_la_carte": NonNullable<Json>,"send_error": string | null,"sent_at": string | null,"sent_via": string | null,"status": string,"updated_at": string,"works_start_on": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_to"?: string | null,"channel"?: string | null,"company_id": string,"contact_id"?: string | null,"content"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"depart_appel"?: string | null,"depart_date_lettre"?: string | null,"depart_politesse"?: string | null,"depose_by"?: string | null,"depose_le"?: string | null,"depose_manques"?: Json | null,"depose_par"?: string | null,"destinataire_corrige_le"?: string | null,"exportee_le"?: string | null,"group_member"?: boolean,"id"?: string,"input_tokens"?: number | null,"kind": string,"lettre_imprimee_le"?: string | null,"model"?: string | null,"next_action_on"?: string | null,"outcome"?: string | null,"outcome_amount"?: number | null,"outcome_note"?: string | null,"outcome_updated_at"?: string | null,"output_tokens"?: number | null,"ouverte_messagerie_le"?: string | null,"project_id": string,"quoted_at"?: string | null,"recipient_address"?: string | null,"recipient_civilite"?: string | null,"recipient_email"?: string | null,"recipient_kind"?: string | null,"recipient_name"?: string | null,"recipient_phone"?: string | null,"replied_at"?: string | null,"repris_de_la_carte"?: NonNullable<Json>,"send_error"?: string | null,"sent_at"?: string | null,"sent_via"?: string | null,"status"?: string,"updated_at"?: string,"works_start_on"?: string | null
                  }
                  Update: {
                    "assigned_to"?: string | null,"channel"?: string | null,"company_id"?: string,"contact_id"?: string | null,"content"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"depart_appel"?: string | null,"depart_date_lettre"?: string | null,"depart_politesse"?: string | null,"depose_by"?: string | null,"depose_le"?: string | null,"depose_manques"?: Json | null,"depose_par"?: string | null,"destinataire_corrige_le"?: string | null,"exportee_le"?: string | null,"group_member"?: boolean,"id"?: string,"input_tokens"?: number | null,"kind"?: string,"lettre_imprimee_le"?: string | null,"model"?: string | null,"next_action_on"?: string | null,"outcome"?: string | null,"outcome_amount"?: number | null,"outcome_note"?: string | null,"outcome_updated_at"?: string | null,"output_tokens"?: number | null,"ouverte_messagerie_le"?: string | null,"project_id"?: string,"quoted_at"?: string | null,"recipient_address"?: string | null,"recipient_civilite"?: string | null,"recipient_email"?: string | null,"recipient_kind"?: string | null,"recipient_name"?: string | null,"recipient_phone"?: string | null,"replied_at"?: string | null,"repris_de_la_carte"?: NonNullable<Json>,"send_error"?: string | null,"sent_at"?: string | null,"sent_via"?: string | null,"status"?: string,"updated_at"?: string,"works_start_on"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "offer_drafts_assigned_to_fkey"
      columns: ["assigned_to"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "offer_drafts_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "offer_drafts_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "offer_drafts_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "project_matches"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "offer_drafts_contact_id_fkey"
      columns: ["contact_id"]
isOneToOne: false
      referencedRelation: "project_contacts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "offer_drafts_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["project_id"]
    },{
      foreignKeyName: "offer_drafts_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "offer_drafts_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects_to_analyze"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "offer_drafts_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "triage_candidates"
      referencedColumns: ["project_id"]
    }
                  ]
                },"poste_materiel_liens": {
                  Row: {
                    "article_complement": string | null,"article_designation": string | null,"article_fournisseur": string,"article_numero": string | null,"article_unite": string | null,"cle_article": string,"cle_fournisseur": string,"cle_unite": string,"company_id": string,"confirme_le": string,"confirme_par": string | null,"id": string,"monnaie": string,"poste_cle_designation": string | null,"poste_cle_unite": string | null,"poste_designation": string,"poste_id": string | null,"poste_unite": string,"quantite_par_unite": number
                  }
                  ComputedFields: never
                  Insert: {
                    "article_complement"?: string | null,"article_designation"?: string | null,"article_fournisseur": string,"article_numero"?: string | null,"article_unite"?: string | null,"cle_article": string,"cle_fournisseur": string,"cle_unite": string,"company_id": string,"confirme_le"?: string,"confirme_par"?: string | null,"id"?: string,"monnaie": string,"poste_cle_designation"?: never,"poste_cle_unite"?: never,"poste_designation": string,"poste_id"?: string | null,"poste_unite": string,"quantite_par_unite"?: number
                  }
                  Update: {
                    "article_complement"?: string | null,"article_designation"?: string | null,"article_fournisseur"?: string,"article_numero"?: string | null,"article_unite"?: string | null,"cle_article"?: string,"cle_fournisseur"?: string,"cle_unite"?: string,"company_id"?: string,"confirme_le"?: string,"confirme_par"?: string | null,"id"?: string,"monnaie"?: string,"poste_cle_designation"?: never,"poste_cle_unite"?: never,"poste_designation"?: string,"poste_id"?: string | null,"poste_unite"?: string,"quantite_par_unite"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "poste_materiel_liens_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "poste_materiel_liens_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "poste_materiel_liens_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "project_matches"
      referencedColumns: ["company_id"]
    }
                  ]
                },"price_items": {
                  Row: {
                    "cfc": string | null,"company_id": string,"created_at": string,"designation": string,"id": string,"notes": string | null,"unit": string | null,"unit_price": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cfc"?: string | null,"company_id": string,"created_at"?: string,"designation": string,"id"?: string,"notes"?: string | null,"unit"?: string | null,"unit_price": number,"updated_at"?: string
                  }
                  Update: {
                    "cfc"?: string | null,"company_id"?: string,"created_at"?: string,"designation"?: string,"id"?: string,"notes"?: string | null,"unit"?: string | null,"unit_price"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "price_items_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "price_items_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "price_items_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "project_matches"
      referencedColumns: ["company_id"]
    }
                  ]
                },"prix_achat_documents": {
                  Row: {
                    "a_regarder": boolean | null,"chemin_fichier": string | null,"cle_contenu": string,"cle_fournisseur": string | null,"company_id": string | null,"compte": boolean,"date_document": string | null,"depose_le": string,"depose_par": string | null,"doute": string | null,"ecart": number | null,"empreinte_fichier": string,"explication": string | null,"fournisseur": string,"garde_le": string | null,"garde_par": string | null,"id": string,"lignes_de_cote": NonNullable<Json>,"lignes_non_lues": number,"monnaie": string,"nombre_lignes": number,"numero_document": string | null,"remplace_le": string | null,"somme_des_lignes": number,"total_ht_imprime": number | null,"type_document": string,"verdict": string,"version": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "a_regarder"?: never,"chemin_fichier"?: string | null,"cle_contenu": string,"cle_fournisseur"?: never,"company_id"?: string | null,"compte": boolean,"date_document"?: string | null,"depose_le"?: string,"depose_par"?: string | null,"doute"?: string | null,"ecart"?: never,"empreinte_fichier": string,"explication"?: string | null,"fournisseur": string,"garde_le"?: string | null,"garde_par"?: string | null,"id"?: string,"lignes_de_cote"?: NonNullable<Json>,"lignes_non_lues"?: number,"monnaie"?: string,"nombre_lignes"?: number,"numero_document"?: string | null,"remplace_le"?: string | null,"somme_des_lignes"?: number,"total_ht_imprime"?: number | null,"type_document": string,"verdict": string,"version"?: string | null
                  }
                  Update: {
                    "a_regarder"?: never,"chemin_fichier"?: string | null,"cle_contenu"?: string,"cle_fournisseur"?: never,"company_id"?: string | null,"compte"?: boolean,"date_document"?: string | null,"depose_le"?: string,"depose_par"?: string | null,"doute"?: string | null,"ecart"?: never,"empreinte_fichier"?: string,"explication"?: string | null,"fournisseur"?: string,"garde_le"?: string | null,"garde_par"?: string | null,"id"?: string,"lignes_de_cote"?: NonNullable<Json>,"lignes_non_lues"?: number,"monnaie"?: string,"nombre_lignes"?: number,"numero_document"?: string | null,"remplace_le"?: string | null,"somme_des_lignes"?: number,"total_ht_imprime"?: number | null,"type_document"?: string,"verdict"?: string,"version"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "prix_achat_documents_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "prix_achat_documents_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "prix_achat_documents_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "project_matches"
      referencedColumns: ["company_id"]
    }
                  ]
                },"prix_achat_lignes": {
                  Row: {
                    "article": string | null,"cle_article": string | null,"cle_recherche": string | null,"commande": string | null,"complement": string | null,"controle": string,"designation": string | null,"document_id": string,"ecart": number | null,"explication": string | null,"hors_total": boolean,"id": string,"majoration_pct": number | null,"montant": number,"nature": string,"position": string | null,"prix_brut": number | null,"prix_net": number | null,"prix_net_unitaire": number,"prix_pour": number,"quantite": number,"rabais_pct": number | null,"rang": number,"rubrique": string | null,"saisie_main": boolean,"unite": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "article"?: string | null,"cle_article"?: never,"cle_recherche"?: never,"commande"?: string | null,"complement"?: string | null,"controle": string,"designation"?: string | null,"document_id": string,"ecart"?: never,"explication"?: string | null,"hors_total"?: boolean,"id"?: string,"majoration_pct"?: number | null,"montant": number,"nature": string,"position"?: string | null,"prix_brut"?: number | null,"prix_net"?: number | null,"prix_net_unitaire": number,"prix_pour"?: number,"quantite": number,"rabais_pct"?: number | null,"rang": number,"rubrique"?: string | null,"saisie_main"?: boolean,"unite"?: string | null
                  }
                  Update: {
                    "article"?: string | null,"cle_article"?: never,"cle_recherche"?: never,"commande"?: string | null,"complement"?: string | null,"controle"?: string,"designation"?: string | null,"document_id"?: string,"ecart"?: never,"explication"?: string | null,"hors_total"?: boolean,"id"?: string,"majoration_pct"?: number | null,"montant"?: number,"nature"?: string,"position"?: string | null,"prix_brut"?: number | null,"prix_net"?: number | null,"prix_net_unitaire"?: number,"prix_pour"?: number,"quantite"?: number,"rabais_pct"?: number | null,"rang"?: number,"rubrique"?: string | null,"saisie_main"?: boolean,"unite"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "prix_achat_lignes_document_id_fkey"
      columns: ["document_id"]
isOneToOne: false
      referencedRelation: "prix_achat_documents"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"full_name": string | null,"id": string,"role": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"full_name"?: string | null,"id": string,"role"?: string
                  }
                  Update: {
                    "created_at"?: string,"full_name"?: string | null,"id"?: string,"role"?: string
                  }
                  Relationships: [
                    
                  ]
                },"project_analyses": {
                  Row: {
                    "analyzed_at": string,"cle_resume": string | null,"error": string | null,"input_tokens": number | null,"is_relevant_work": boolean | null,"model": string,"output_tokens": number | null,"project_id": string,"size": string | null,"summary": string | null,"trades": NonNullable<Json>,"work_type": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "analyzed_at"?: string,"cle_resume"?: never,"error"?: string | null,"input_tokens"?: number | null,"is_relevant_work"?: boolean | null,"model": string,"output_tokens"?: number | null,"project_id": string,"size"?: string | null,"summary"?: string | null,"trades"?: NonNullable<Json>,"work_type"?: string | null
                  }
                  Update: {
                    "analyzed_at"?: string,"cle_resume"?: never,"error"?: string | null,"input_tokens"?: number | null,"is_relevant_work"?: boolean | null,"model"?: string,"output_tokens"?: number | null,"project_id"?: string,"size"?: string | null,"summary"?: string | null,"trades"?: NonNullable<Json>,"work_type"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_analyses_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["project_id"]
    },{
      foreignKeyName: "project_analyses_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_analyses_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "projects_to_analyze"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_analyses_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "triage_candidates"
      referencedColumns: ["project_id"]
    }
                  ]
                },"project_company_triage": {
                  Row: {
                    "avant": Json | null,"brouillons": NonNullable<Json>,"cochees": (string)[],"company_id": string | null,"decided_at": string,"decided_by": string | null,"decision": string,"geste": string,"geste_n": number,"id": string,"liasse": string | null,"liasse_regle": string | null,"note": string | null,"origine": string,"project_id": string,"reason": string | null,"snooze_until": string | null,"snooze_until_permit": boolean,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "avant"?: Json | null,"brouillons"?: NonNullable<Json>,"cochees"?: (string)[],"company_id"?: string | null,"decided_at"?: string,"decided_by"?: string | null,"decision": string,"geste": string,"geste_n"?: number,"id"?: string,"liasse"?: string | null,"liasse_regle"?: string | null,"note"?: string | null,"origine": string,"project_id": string,"reason"?: string | null,"snooze_until"?: string | null,"snooze_until_permit"?: boolean,"updated_at"?: string
                  }
                  Update: {
                    "avant"?: Json | null,"brouillons"?: NonNullable<Json>,"cochees"?: (string)[],"company_id"?: string | null,"decided_at"?: string,"decided_by"?: string | null,"decision"?: string,"geste"?: string,"geste_n"?: number,"id"?: string,"liasse"?: string | null,"liasse_regle"?: string | null,"note"?: string | null,"origine"?: string,"project_id"?: string,"reason"?: string | null,"snooze_until"?: string | null,"snooze_until_permit"?: boolean,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_company_triage_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_company_triage_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "project_company_triage_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "project_matches"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "project_company_triage_liasse_fkey"
      columns: ["liasse"]
isOneToOne: false
      referencedRelation: "triage_visas"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_company_triage_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["project_id"]
    },{
      foreignKeyName: "project_company_triage_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_company_triage_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects_to_analyze"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_company_triage_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "triage_candidates"
      referencedColumns: ["project_id"]
    }
                  ]
                },"project_contacts": {
                  Row: {
                    "channel": string | null,"company_ids": (string)[],"content": NonNullable<Json>,"created_at": string,"created_by": string | null,"error": string | null,"id": string,"input_tokens": number | null,"lead_company_id": string,"model": string | null,"output_tokens": number | null,"project_id": string,"recipient_address": string | null,"recipient_email": string | null,"recipient_kind": string | null,"recipient_name": string | null,"recipient_phone": string | null,"recipient_source": string | null,"sent_at": string | null,"sent_via": string | null,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "channel"?: string | null,"company_ids": (string)[],"content"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"error"?: string | null,"id"?: string,"input_tokens"?: number | null,"lead_company_id": string,"model"?: string | null,"output_tokens"?: number | null,"project_id": string,"recipient_address"?: string | null,"recipient_email"?: string | null,"recipient_kind"?: string | null,"recipient_name"?: string | null,"recipient_phone"?: string | null,"recipient_source"?: string | null,"sent_at"?: string | null,"sent_via"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "channel"?: string | null,"company_ids"?: (string)[],"content"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string | null,"error"?: string | null,"id"?: string,"input_tokens"?: number | null,"lead_company_id"?: string,"model"?: string | null,"output_tokens"?: number | null,"project_id"?: string,"recipient_address"?: string | null,"recipient_email"?: string | null,"recipient_kind"?: string | null,"recipient_name"?: string | null,"recipient_phone"?: string | null,"recipient_source"?: string | null,"sent_at"?: string | null,"sent_via"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_contacts_lead_company_id_fkey"
      columns: ["lead_company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_contacts_lead_company_id_fkey"
      columns: ["lead_company_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "project_contacts_lead_company_id_fkey"
      columns: ["lead_company_id"]
isOneToOne: false
      referencedRelation: "project_matches"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "project_contacts_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["project_id"]
    },{
      foreignKeyName: "project_contacts_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_contacts_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "projects_to_analyze"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_contacts_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "triage_candidates"
      referencedColumns: ["project_id"]
    }
                  ]
                },"project_notes": {
                  Row: {
                    "author_id": string | null,"body": string,"created_at": string,"id": string,"project_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "author_id"?: string | null,"body": string,"created_at"?: string,"id"?: string,"project_id": string
                  }
                  Update: {
                    "author_id"?: string | null,"body"?: string,"created_at"?: string,"id"?: string,"project_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_notes_author_id_fkey"
      columns: ["author_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_notes_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["project_id"]
    },{
      foreignKeyName: "project_notes_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_notes_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects_to_analyze"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_notes_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "triage_candidates"
      referencedColumns: ["project_id"]
    }
                  ]
                },"project_places": {
                  Row: {
                    "building": Json | null,"errors": (string)[],"fetched_at": string,"lv95_east": number,"lv95_north": number,"parcel": Json | null,"project_id": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "building"?: Json | null,"errors"?: (string)[],"fetched_at"?: string,"lv95_east": number,"lv95_north": number,"parcel"?: Json | null,"project_id": string,"status": string
                  }
                  Update: {
                    "building"?: Json | null,"errors"?: (string)[],"fetched_at"?: string,"lv95_east"?: number,"lv95_north"?: number,"parcel"?: Json | null,"project_id"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_places_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["project_id"]
    },{
      foreignKeyName: "project_places_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_places_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "projects_to_analyze"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_places_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "triage_candidates"
      referencedColumns: ["project_id"]
    }
                  ]
                },"project_plan_files": {
                  Row: {
                    "created_at": string,"id": string,"media_type": string,"name": string,"path": string,"project_id": string,"size": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"media_type": string,"name": string,"path": string,"project_id": string,"size": number
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"media_type"?: string,"name"?: string,"path"?: string,"project_id"?: string,"size"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_plan_files_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["project_id"]
    },{
      foreignKeyName: "project_plan_files_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_plan_files_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects_to_analyze"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_plan_files_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "triage_candidates"
      referencedColumns: ["project_id"]
    }
                  ]
                },"project_triage": {
                  Row: {
                    "company_ids": (string)[],"decided_at": string,"decided_by": string | null,"decision": string,"liasse": string | null,"liasse_regle": string | null,"note": string | null,"project_id": string,"reason": string | null,"snooze_until": string | null,"snooze_until_permit": boolean,"undo": Json | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "company_ids"?: (string)[],"decided_at"?: string,"decided_by"?: string | null,"decision": string,"liasse"?: string | null,"liasse_regle"?: string | null,"note"?: string | null,"project_id": string,"reason"?: string | null,"snooze_until"?: string | null,"snooze_until_permit"?: boolean,"undo"?: Json | null,"updated_at"?: string
                  }
                  Update: {
                    "company_ids"?: (string)[],"decided_at"?: string,"decided_by"?: string | null,"decision"?: string,"liasse"?: string | null,"liasse_regle"?: string | null,"note"?: string | null,"project_id"?: string,"reason"?: string | null,"snooze_until"?: string | null,"snooze_until_permit"?: boolean,"undo"?: Json | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_triage_liasse_fkey"
      columns: ["liasse"]
isOneToOne: false
      referencedRelation: "triage_visas"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_triage_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["project_id"]
    },{
      foreignKeyName: "project_triage_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_triage_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "projects_to_analyze"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_triage_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "triage_candidates"
      referencedColumns: ["project_id"]
    }
                  ]
                },"projects": {
                  Row: {
                    "address": string | null,"applicant": string | null,"architect": string | null,"architect_contact": string | null,"architect_id": string | null,"canton": string,"cle_recherche": string | null,"commune": string | null,"contact_email": string | null,"contracting_authority": string | null,"created_at": string,"decision": string | null,"decision_checked_at": string | null,"decision_on": string | null,"description": string | null,"id": string,"inquiry_end": string | null,"inquiry_start": string | null,"kind": string,"lat": number | null,"lon": number | null,"lots_cfc": (string)[] | null,"lv95_east": number | null,"lv95_north": number | null,"nature": string | null,"offer_deadline": string | null,"official_url": string | null,"owner": string | null,"parcel": string | null,"published_on": string | null,"raw": Json | null,"source": string,"source_ref": string,"title": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"applicant"?: string | null,"architect"?: string | null,"architect_contact"?: string | null,"architect_id"?: string | null,"canton": string,"cle_recherche"?: never,"commune"?: string | null,"contact_email"?: string | null,"contracting_authority"?: string | null,"created_at"?: string,"decision"?: string | null,"decision_checked_at"?: string | null,"decision_on"?: string | null,"description"?: string | null,"id"?: string,"inquiry_end"?: string | null,"inquiry_start"?: string | null,"kind": string,"lat"?: never,"lon"?: never,"lots_cfc"?: never,"lv95_east"?: number | null,"lv95_north"?: number | null,"nature"?: string | null,"offer_deadline"?: string | null,"official_url"?: string | null,"owner"?: string | null,"parcel"?: string | null,"published_on"?: string | null,"raw"?: Json | null,"source": string,"source_ref": string,"title"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "address"?: string | null,"applicant"?: string | null,"architect"?: string | null,"architect_contact"?: string | null,"architect_id"?: string | null,"canton"?: string,"cle_recherche"?: never,"commune"?: string | null,"contact_email"?: string | null,"contracting_authority"?: string | null,"created_at"?: string,"decision"?: string | null,"decision_checked_at"?: string | null,"decision_on"?: string | null,"description"?: string | null,"id"?: string,"inquiry_end"?: string | null,"inquiry_start"?: string | null,"kind"?: string,"lat"?: never,"lon"?: never,"lots_cfc"?: never,"lv95_east"?: number | null,"lv95_north"?: number | null,"nature"?: string | null,"offer_deadline"?: string | null,"official_url"?: string | null,"owner"?: string | null,"parcel"?: string | null,"published_on"?: string | null,"raw"?: Json | null,"source"?: string,"source_ref"?: string,"title"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "projects_architect_id_fkey"
      columns: ["architect_id"]
isOneToOne: false
      referencedRelation: "architect_overview"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "projects_architect_id_fkey"
      columns: ["architect_id"]
isOneToOne: false
      referencedRelation: "architects"
      referencedColumns: ["id"]
    }
                  ]
                },"push_subscriptions": {
                  Row: {
                    "auth": string,"created_at": string,"endpoint": string,"id": string,"p256dh": string,"user_agent": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "auth": string,"created_at"?: string,"endpoint": string,"id"?: string,"p256dh": string,"user_agent"?: string | null,"user_id"?: string
                  }
                  Update: {
                    "auth"?: string,"created_at"?: string,"endpoint"?: string,"id"?: string,"p256dh"?: string,"user_agent"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"quote_accept_tokens": {
                  Row: {
                    "accept_token_hash": string,"created_at": string,"quote_id": string,"token_encrypted": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accept_token_hash": string,"created_at"?: string,"quote_id": string,"token_encrypted": string
                  }
                  Update: {
                    "accept_token_hash"?: string,"created_at"?: string,"quote_id"?: string,"token_encrypted"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "quote_accept_tokens_quote_id_fkey"
      columns: ["quote_id"]
isOneToOne: true
      referencedRelation: "quotes"
      referencedColumns: ["id"]
    }
                  ]
                },"quote_acceptances": {
                  Row: {
                    "accept_token_hash": string,"accepted_at": string,"accepted_name": string,"chosen_options": NonNullable<Json>,"confirmation_sent_at": string | null,"consent_text": string,"id": string,"ip_hash": string | null,"pdf_sha256": string | null,"quote_id": string,"quote_version": number,"signature_png": string,"user_agent_hash": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accept_token_hash": string,"accepted_at"?: string,"accepted_name": string,"chosen_options"?: NonNullable<Json>,"confirmation_sent_at"?: string | null,"consent_text": string,"id"?: string,"ip_hash"?: string | null,"pdf_sha256"?: string | null,"quote_id": string,"quote_version": number,"signature_png": string,"user_agent_hash"?: string | null
                  }
                  Update: {
                    "accept_token_hash"?: string,"accepted_at"?: string,"accepted_name"?: string,"chosen_options"?: NonNullable<Json>,"confirmation_sent_at"?: string | null,"consent_text"?: string,"id"?: string,"ip_hash"?: string | null,"pdf_sha256"?: string | null,"quote_id"?: string,"quote_version"?: number,"signature_png"?: string,"user_agent_hash"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "quote_acceptances_quote_id_fkey"
      columns: ["quote_id"]
isOneToOne: false
      referencedRelation: "quotes"
      referencedColumns: ["id"]
    }
                  ]
                },"quote_counters": {
                  Row: {
                    "company_id": string,"last_number": number,"year": number
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"last_number": number,"year": number
                  }
                  Update: {
                    "company_id"?: string,"last_number"?: number,"year"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "quote_counters_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quote_counters_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "quote_counters_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "project_matches"
      referencedColumns: ["company_id"]
    }
                  ]
                },"quote_envois": {
                  Row: {
                    "accept_token_hash": string | null,"accept_until": string | null,"cash_discount_days": number | null,"cash_discount_percent": number | null,"channel": string | null,"client_address": string | null,"client_email": string | null,"client_id": string | null,"client_name": string | null,"client_phone": string | null,"contenu_garde": boolean,"created_at": string,"discount_kind": string | null,"discount_value": number | null,"file_name": string | null,"id": string,"intro_text": string | null,"pdf": string | null,"positions": Json | null,"quote_id": string,"remarks": string | null,"sent_at": string,"sent_to": string | null,"subject": string | null,"terms_text": string | null,"title": string | null,"total": number | null,"validity_days": number | null,"version": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accept_token_hash"?: string | null,"accept_until"?: string | null,"cash_discount_days"?: number | null,"cash_discount_percent"?: number | null,"channel"?: string | null,"client_address"?: string | null,"client_email"?: string | null,"client_id"?: string | null,"client_name"?: string | null,"client_phone"?: string | null,"contenu_garde"?: boolean,"created_at"?: string,"discount_kind"?: string | null,"discount_value"?: number | null,"file_name"?: string | null,"id"?: string,"intro_text"?: string | null,"pdf"?: string | null,"positions"?: Json | null,"quote_id": string,"remarks"?: string | null,"sent_at": string,"sent_to"?: string | null,"subject"?: string | null,"terms_text"?: string | null,"title"?: string | null,"total"?: number | null,"validity_days"?: number | null,"version"?: number | null
                  }
                  Update: {
                    "accept_token_hash"?: string | null,"accept_until"?: string | null,"cash_discount_days"?: number | null,"cash_discount_percent"?: number | null,"channel"?: string | null,"client_address"?: string | null,"client_email"?: string | null,"client_id"?: string | null,"client_name"?: string | null,"client_phone"?: string | null,"contenu_garde"?: boolean,"created_at"?: string,"discount_kind"?: string | null,"discount_value"?: number | null,"file_name"?: string | null,"id"?: string,"intro_text"?: string | null,"pdf"?: string | null,"positions"?: Json | null,"quote_id"?: string,"remarks"?: string | null,"sent_at"?: string,"sent_to"?: string | null,"subject"?: string | null,"terms_text"?: string | null,"title"?: string | null,"total"?: number | null,"validity_days"?: number | null,"version"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "quote_envois_quote_id_fkey"
      columns: ["quote_id"]
isOneToOne: false
      referencedRelation: "quotes"
      referencedColumns: ["id"]
    }
                  ]
                },"quote_message_replies": {
                  Row: {
                    "body": string,"created_at": string,"created_by": string | null,"id": string,"message_id": string,"quote_id": string,"recipient_email": string | null,"send_error": string | null,"sent_at": string | null,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"message_id": string,"quote_id": string,"recipient_email"?: string | null,"send_error"?: string | null,"sent_at"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"message_id"?: string,"quote_id"?: string,"recipient_email"?: string | null,"send_error"?: string | null,"sent_at"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "quote_message_replies_message_fkey"
      columns: ["message_id","quote_id"]
isOneToOne: false
      referencedRelation: "quote_messages"
      referencedColumns: ["id","quote_id"]
    },{
      foreignKeyName: "quote_message_replies_quote_id_fkey"
      columns: ["quote_id"]
isOneToOne: false
      referencedRelation: "quotes"
      referencedColumns: ["id"]
    }
                  ]
                },"quote_messages": {
                  Row: {
                    "body": string | null,"created_at": string,"handled_at": string | null,"handled_by": string | null,"id": string,"kind": string,"phone": string | null,"quote_id": string,"quote_version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "body"?: string | null,"created_at"?: string,"handled_at"?: string | null,"handled_by"?: string | null,"id"?: string,"kind": string,"phone"?: string | null,"quote_id": string,"quote_version": number
                  }
                  Update: {
                    "body"?: string | null,"created_at"?: string,"handled_at"?: string | null,"handled_by"?: string | null,"id"?: string,"kind"?: string,"phone"?: string | null,"quote_id"?: string,"quote_version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "quote_messages_handled_by_fkey"
      columns: ["handled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quote_messages_quote_id_fkey"
      columns: ["quote_id"]
isOneToOne: false
      referencedRelation: "quotes"
      referencedColumns: ["id"]
    }
                  ]
                },"quote_send_reservations": {
                  Row: {
                    "accept_token_hash": string | null,"accept_until": string | null,"channel": string,"dated_at": string,"file_name": string | null,"html_body": string | null,"pdf": string | null,"presign_at": string | null,"presign_name": string | null,"presign_png": string | null,"presign_role": string | null,"quote_id": string,"recipient": string | null,"reserved_at": string,"subject": string | null,"text_body": string | null,"token_encrypted": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "accept_token_hash"?: string | null,"accept_until"?: string | null,"channel"?: string,"dated_at"?: string,"file_name"?: string | null,"html_body"?: string | null,"pdf"?: string | null,"presign_at"?: string | null,"presign_name"?: string | null,"presign_png"?: string | null,"presign_role"?: string | null,"quote_id": string,"recipient"?: string | null,"reserved_at"?: string,"subject"?: string | null,"text_body"?: string | null,"token_encrypted"?: string | null,"version": number
                  }
                  Update: {
                    "accept_token_hash"?: string | null,"accept_until"?: string | null,"channel"?: string,"dated_at"?: string,"file_name"?: string | null,"html_body"?: string | null,"pdf"?: string | null,"presign_at"?: string | null,"presign_name"?: string | null,"presign_png"?: string | null,"presign_role"?: string | null,"quote_id"?: string,"recipient"?: string | null,"reserved_at"?: string,"subject"?: string | null,"text_body"?: string | null,"token_encrypted"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "quote_send_reservations_quote_id_fkey"
      columns: ["quote_id"]
isOneToOne: true
      referencedRelation: "quotes"
      referencedColumns: ["id"]
    }
                  ]
                },"quote_sent_pdfs": {
                  Row: {
                    "accept_token_hash": string,"created_at": string,"file_name": string,"pdf": string,"presign_at": string | null,"presign_name": string | null,"presign_png": string | null,"presign_role": string | null,"quote_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accept_token_hash": string,"created_at"?: string,"file_name": string,"pdf": string,"presign_at"?: string | null,"presign_name"?: string | null,"presign_png"?: string | null,"presign_role"?: string | null,"quote_id": string
                  }
                  Update: {
                    "accept_token_hash"?: string,"created_at"?: string,"file_name"?: string,"pdf"?: string,"presign_at"?: string | null,"presign_name"?: string | null,"presign_png"?: string | null,"presign_role"?: string | null,"quote_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "quote_sent_pdfs_quote_id_fkey"
      columns: ["quote_id"]
isOneToOne: true
      referencedRelation: "quotes"
      referencedColumns: ["id"]
    }
                  ]
                },"quote_sent_tokens": {
                  Row: {
                    "accept_token_hash": string,"created_at": string,"quote_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accept_token_hash": string,"created_at"?: string,"quote_id": string
                  }
                  Update: {
                    "accept_token_hash"?: string,"created_at"?: string,"quote_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "quote_sent_tokens_quote_id_fkey"
      columns: ["quote_id"]
isOneToOne: false
      referencedRelation: "quotes"
      referencedColumns: ["id"]
    }
                  ]
                },"quotes": {
                  Row: {
                    "accept_token_hash": string | null,"accept_until": string | null,"accepted_at": string | null,"accepted_gross": number | null,"accepted_name": string | null,"accepted_net": number | null,"accepted_title": string | null,"accepted_version": number | null,"cash_discount_days": number | null,"cash_discount_percent": number | null,"client_address": string | null,"client_email": string | null,"client_id": string | null,"client_name": string | null,"client_phone": string | null,"company_id": string,"copied_from": string | null,"created_at": string,"created_by": string | null,"description": string,"discount_kind": string | null,"discount_value": number | null,"error": string | null,"files": NonNullable<Json>,"first_viewed_at": string | null,"group_id": string | null,"id": string,"input_tokens": number | null,"intro_text": string | null,"laisse_le": string | null,"laisse_par": string | null,"last_viewed_at": string | null,"lost_reason": string | null,"model": string | null,"next_action_on": string | null,"number": string,"outcome": string | null,"outcome_amount": number | null,"outcome_amount_origine": string | null,"outcome_amount_saisi_le": string | null,"outcome_note": string | null,"outcome_updated_at": string | null,"output_tokens": number | null,"pdf_download_count": number,"pdf_downloaded_at": string | null,"plans_folder": string | null,"positions": NonNullable<Json>,"project_id": string | null,"quoted_at": string | null,"remarks": string | null,"replied_at": string | null,"send_error": string | null,"sent_at": string | null,"sent_channel": string | null,"sent_message_id": string | null,"sent_subject": string | null,"sent_to": string | null,"sent_version": number | null,"show_site": boolean,"signed_on_paper_by": string | null,"signed_on_paper_on": string | null,"site_label": string | null,"site_lat": number | null,"site_located_at": string | null,"site_lon": number | null,"status": string,"terms_text": string | null,"title": string,"total": number | null,"updated_at": string,"validity_days": number | null,"version": number,"view_alerted_at": string | null,"view_count": number,"views_tracked_since": string | null,"works_start_on": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accept_token_hash"?: string | null,"accept_until"?: string | null,"accepted_at"?: string | null,"accepted_gross"?: number | null,"accepted_name"?: string | null,"accepted_net"?: number | null,"accepted_title"?: string | null,"accepted_version"?: number | null,"cash_discount_days"?: number | null,"cash_discount_percent"?: number | null,"client_address"?: string | null,"client_email"?: string | null,"client_id"?: string | null,"client_name"?: string | null,"client_phone"?: string | null,"company_id": string,"copied_from"?: string | null,"created_at"?: string,"created_by"?: string | null,"description": string,"discount_kind"?: string | null,"discount_value"?: number | null,"error"?: string | null,"files"?: NonNullable<Json>,"first_viewed_at"?: string | null,"group_id"?: string | null,"id"?: string,"input_tokens"?: number | null,"intro_text"?: string | null,"laisse_le"?: string | null,"laisse_par"?: string | null,"last_viewed_at"?: string | null,"lost_reason"?: string | null,"model"?: string | null,"next_action_on"?: string | null,"number"?: string,"outcome"?: string | null,"outcome_amount"?: number | null,"outcome_amount_origine"?: string | null,"outcome_amount_saisi_le"?: string | null,"outcome_note"?: string | null,"outcome_updated_at"?: string | null,"output_tokens"?: number | null,"pdf_download_count"?: number,"pdf_downloaded_at"?: string | null,"plans_folder"?: string | null,"positions"?: NonNullable<Json>,"project_id"?: string | null,"quoted_at"?: string | null,"remarks"?: string | null,"replied_at"?: string | null,"send_error"?: string | null,"sent_at"?: string | null,"sent_channel"?: string | null,"sent_message_id"?: string | null,"sent_subject"?: string | null,"sent_to"?: string | null,"sent_version"?: number | null,"show_site"?: boolean,"signed_on_paper_by"?: string | null,"signed_on_paper_on"?: string | null,"site_label"?: string | null,"site_lat"?: number | null,"site_located_at"?: string | null,"site_lon"?: number | null,"status"?: string,"terms_text"?: string | null,"title": string,"total"?: number | null,"updated_at"?: string,"validity_days"?: number | null,"version"?: number,"view_alerted_at"?: string | null,"view_count"?: number,"views_tracked_since"?: string | null,"works_start_on"?: string | null
                  }
                  Update: {
                    "accept_token_hash"?: string | null,"accept_until"?: string | null,"accepted_at"?: string | null,"accepted_gross"?: number | null,"accepted_name"?: string | null,"accepted_net"?: number | null,"accepted_title"?: string | null,"accepted_version"?: number | null,"cash_discount_days"?: number | null,"cash_discount_percent"?: number | null,"client_address"?: string | null,"client_email"?: string | null,"client_id"?: string | null,"client_name"?: string | null,"client_phone"?: string | null,"company_id"?: string,"copied_from"?: string | null,"created_at"?: string,"created_by"?: string | null,"description"?: string,"discount_kind"?: string | null,"discount_value"?: number | null,"error"?: string | null,"files"?: NonNullable<Json>,"first_viewed_at"?: string | null,"group_id"?: string | null,"id"?: string,"input_tokens"?: number | null,"intro_text"?: string | null,"laisse_le"?: string | null,"laisse_par"?: string | null,"last_viewed_at"?: string | null,"lost_reason"?: string | null,"model"?: string | null,"next_action_on"?: string | null,"number"?: string,"outcome"?: string | null,"outcome_amount"?: number | null,"outcome_amount_origine"?: string | null,"outcome_amount_saisi_le"?: string | null,"outcome_note"?: string | null,"outcome_updated_at"?: string | null,"output_tokens"?: number | null,"pdf_download_count"?: number,"pdf_downloaded_at"?: string | null,"plans_folder"?: string | null,"positions"?: NonNullable<Json>,"project_id"?: string | null,"quoted_at"?: string | null,"remarks"?: string | null,"replied_at"?: string | null,"send_error"?: string | null,"sent_at"?: string | null,"sent_channel"?: string | null,"sent_message_id"?: string | null,"sent_subject"?: string | null,"sent_to"?: string | null,"sent_version"?: number | null,"show_site"?: boolean,"signed_on_paper_by"?: string | null,"signed_on_paper_on"?: string | null,"site_label"?: string | null,"site_lat"?: number | null,"site_located_at"?: string | null,"site_lon"?: number | null,"status"?: string,"terms_text"?: string | null,"title"?: string,"total"?: number | null,"updated_at"?: string,"validity_days"?: number | null,"version"?: number,"view_alerted_at"?: string | null,"view_count"?: number,"views_tracked_since"?: string | null,"works_start_on"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "quotes_client_id_fkey"
      columns: ["client_id"]
isOneToOne: false
      referencedRelation: "clients"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quotes_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quotes_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "quotes_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "project_matches"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "quotes_copied_from_fkey"
      columns: ["copied_from"]
isOneToOne: false
      referencedRelation: "quotes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quotes_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["project_id"]
    },{
      foreignKeyName: "quotes_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quotes_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects_to_analyze"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quotes_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "triage_candidates"
      referencedColumns: ["project_id"]
    }
                  ]
                },"relances_postales": {
                  Row: {
                    "annulee_le": string | null,"annulee_raison": string | null,"date_lettre": string | null,"draft_id": string,"formule_appel": string | null,"formule_politesse": string | null,"id": string,"imprimee_le": string | null,"objet": string | null,"postee_le": string | null,"postee_par": string | null,"prepare_le": string,"prepare_par": string | null,"prochaine_relance_le": string | null,"rang": number,"recipient_address": string | null,"recipient_civilite": string | null,"recipient_name": string | null,"statut": string,"texte": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "annulee_le"?: string | null,"annulee_raison"?: string | null,"date_lettre"?: string | null,"draft_id": string,"formule_appel"?: string | null,"formule_politesse"?: string | null,"id"?: string,"imprimee_le"?: string | null,"objet"?: string | null,"postee_le"?: string | null,"postee_par"?: string | null,"prepare_le"?: string,"prepare_par"?: string | null,"prochaine_relance_le"?: string | null,"rang": number,"recipient_address"?: string | null,"recipient_civilite"?: string | null,"recipient_name"?: string | null,"statut"?: string,"texte": string,"updated_at"?: string
                  }
                  Update: {
                    "annulee_le"?: string | null,"annulee_raison"?: string | null,"date_lettre"?: string | null,"draft_id"?: string,"formule_appel"?: string | null,"formule_politesse"?: string | null,"id"?: string,"imprimee_le"?: string | null,"objet"?: string | null,"postee_le"?: string | null,"postee_par"?: string | null,"prepare_le"?: string,"prepare_par"?: string | null,"prochaine_relance_le"?: string | null,"rang"?: number,"recipient_address"?: string | null,"recipient_civilite"?: string | null,"recipient_name"?: string | null,"statut"?: string,"texte"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "relances_postales_draft_id_fkey"
      columns: ["draft_id"]
isOneToOne: false
      referencedRelation: "offer_drafts"
      referencedColumns: ["id"]
    }
                  ]
                },"tender_dossiers": {
                  Row: {
                    "created_at": string,"error": string | null,"extraction": Json | null,"files": NonNullable<Json>,"input_tokens": number | null,"model": string | null,"output_tokens": number | null,"project_id": string,"status": string,"updated_at": string,"uploaded_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"error"?: string | null,"extraction"?: Json | null,"files"?: NonNullable<Json>,"input_tokens"?: number | null,"model"?: string | null,"output_tokens"?: number | null,"project_id": string,"status"?: string,"updated_at"?: string,"uploaded_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"error"?: string | null,"extraction"?: Json | null,"files"?: NonNullable<Json>,"input_tokens"?: number | null,"model"?: string | null,"output_tokens"?: number | null,"project_id"?: string,"status"?: string,"updated_at"?: string,"uploaded_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "tender_dossiers_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["project_id"]
    },{
      foreignKeyName: "tender_dossiers_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tender_dossiers_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "projects_to_analyze"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tender_dossiers_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "triage_candidates"
      referencedColumns: ["project_id"]
    }
                  ]
                },"triage_ecarts_en_bloc": {
                  Row: {
                    "company_id": string,"decided_at": string,"decided_by": string | null,"geste": string,"n": number,"note": number
                  }
                  ComputedFields: never
                  Insert: {
                    "company_id": string,"decided_at"?: string,"decided_by"?: string | null,"geste": string,"n": number,"note": number
                  }
                  Update: {
                    "company_id"?: string,"decided_at"?: string,"decided_by"?: string | null,"geste"?: string,"n"?: number,"note"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "triage_ecarts_en_bloc_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "triage_ecarts_en_bloc_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "triage_ecarts_en_bloc_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "project_matches"
      referencedColumns: ["company_id"]
    }
                  ]
                },"triage_visas": {
                  Row: {
                    "annule_at": string | null,"decided_at": string,"decided_by": string | null,"id": string,"n": number,"regle": string
                  }
                  ComputedFields: never
                  Insert: {
                    "annule_at"?: string | null,"decided_at"?: string,"decided_by"?: string | null,"id"?: string,"n": number,"regle": string
                  }
                  Update: {
                    "annule_at"?: string | null,"decided_at"?: string,"decided_by"?: string | null,"id"?: string,"n"?: number,"regle"?: string
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            "architect_overview": {
                  Row: {
                    "address": string | null,"created_at": string,"drafts_sent": number | null,"email": string | null,"email_checked_at": string | null,"email_confidence": string | null,"email_source_url": string | null,"id": string,"last_project_on": string | null,"name": string,"name_key": string,"notes": string | null,"phone": string | null,"projects_total": number | null,"relevant_90d": number | null,"replies": number | null,"updated_at": string,"website": string | null,"won": number | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"notes_par_entreprise": {
                  Row: {
                    "code": string | null,"company_id": string,"confiance": string | null,"departage": number | null,"hors_choix": boolean | null,"hors_zone": boolean | null,"mention": string | null,"motif": string | null,"note": number | null,"project_id": string,"raison": string | null
                  }
                  ComputedFields: never
                  Insert: {
                           "code"?: string | null,"company_id"?: string | null,"confiance"?: string | null,"departage"?: number | null,"hors_choix"?: boolean | null,"hors_zone"?: boolean | null,"mention"?: string | null,"motif"?: string | null,"note"?: number | null,"project_id"?: string | null,"raison"?: string | null
                         }
                        Update: {
                           "code"?: string | null,"company_id"?: string | null,"confiance"?: string | null,"departage"?: number | null,"hors_choix"?: boolean | null,"hors_zone"?: boolean | null,"mention"?: string | null,"motif"?: string | null,"note"?: number | null,"project_id"?: string | null,"raison"?: string | null
                         }
                        Relationships: [
                    {
      foreignKeyName: "notes_des_paires_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notes_des_paires_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "notes_des_paires_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "project_matches"
      referencedColumns: ["company_id"]
    },{
      foreignKeyName: "notes_des_paires_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["project_id"]
    },{
      foreignKeyName: "notes_des_paires_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notes_des_paires_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects_to_analyze"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notes_des_paires_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "triage_candidates"
      referencedColumns: ["project_id"]
    }
                  ]
                },"notes_par_entreprise_calcul": {
                  Row: {
                    "code": string | null,"company_id": string,"confiance": string | null,"departage": number | null,"hors_choix": boolean | null,"hors_zone": boolean | null,"mention": string | null,"motif": string | null,"note": number | null,"project_id": string,"raison": string | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"nouveaux_par_entreprise": {
                  Row: {
                    "company_id": string | null,"created_at": string,"entre_le": string | null,"kind": string,"project_id": string | null,"revenu": boolean | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"project_matches": {
                  Row: {
                    "canton": string,"company_id": string,"kind": string,"matched_cfc": (string)[] | null,"priority": boolean | null,"project_id": string,"published_on": string | null,"reason": string | null,"score": number | null
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "project_analyses_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "notes_par_entreprise_calcul"
      referencedColumns: ["project_id"]
    },{
      foreignKeyName: "project_analyses_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_analyses_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "projects_to_analyze"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_analyses_project_id_fkey"
      columns: ["project_id"]
isOneToOne: true
      referencedRelation: "triage_candidates"
      referencedColumns: ["project_id"]
    }
                  ]
                },"projects_to_analyze": {
                  Row: {
                    "address": string | null,"applicant": string | null,"architect": string | null,"architect_contact": string | null,"canton": string,"commune": string | null,"contact_email": string | null,"contracting_authority": string | null,"created_at": string,"description": string | null,"id": string,"inquiry_end": string | null,"inquiry_start": string | null,"kind": string,"lv95_east": number | null,"lv95_north": number | null,"nature": string | null,"offer_deadline": string | null,"official_url": string | null,"owner": string | null,"parcel": string | null,"published_on": string | null,"raw": Json | null,"source": string,"source_ref": string,"title": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                           "address"?: string | null,"applicant"?: string | null,"architect"?: string | null,"architect_contact"?: string | null,"canton"?: string | null,"commune"?: string | null,"contact_email"?: string | null,"contracting_authority"?: string | null,"created_at"?: string | null,"description"?: string | null,"id"?: string | null,"inquiry_end"?: string | null,"inquiry_start"?: string | null,"kind"?: string | null,"lv95_east"?: number | null,"lv95_north"?: number | null,"nature"?: string | null,"offer_deadline"?: string | null,"official_url"?: string | null,"owner"?: string | null,"parcel"?: string | null,"published_on"?: string | null,"raw"?: Json | null,"source"?: string | null,"source_ref"?: string | null,"title"?: string | null,"updated_at"?: string | null
                         }
                        Update: {
                           "address"?: string | null,"applicant"?: string | null,"architect"?: string | null,"architect_contact"?: string | null,"canton"?: string | null,"commune"?: string | null,"contact_email"?: string | null,"contracting_authority"?: string | null,"created_at"?: string | null,"description"?: string | null,"id"?: string | null,"inquiry_end"?: string | null,"inquiry_start"?: string | null,"kind"?: string | null,"lv95_east"?: number | null,"lv95_north"?: number | null,"nature"?: string | null,"offer_deadline"?: string | null,"official_url"?: string | null,"owner"?: string | null,"parcel"?: string | null,"published_on"?: string | null,"raw"?: Json | null,"source"?: string | null,"source_ref"?: string | null,"title"?: string | null,"updated_at"?: string | null
                         }
                        Relationships: [
                    
                  ]
                },"triage_candidates": {
                  Row: {
                    "architect_last_sent_at": string | null,"architect_relevant_90d": number | null,"architect_replies": number | null,"best_score": number | null,"canton": string,"commune": string | null,"companies_count": number | null,"company_ids": (string)[] | null,"created_at": string,"decision": string | null,"due_today": boolean | null,"has_applicant_address": boolean | null,"has_architect_address": boolean | null,"has_architect_name": boolean | null,"has_email": boolean | null,"has_phone": boolean | null,"inquiry_end": string | null,"kind": string,"offer_deadline": string | null,"project_id": string,"published_on": string | null,"size": string | null,"snooze_until": string | null,"snooze_until_permit": boolean | null,"source": string,"window_end": string | null,"work_type": string | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                }
          }
          Functions: {
            "accept_quote_signed":
{ Args: { "p_accepted_at": string,"p_chosen_options"?: Json,"p_consent_text": string,"p_gross": number,"p_ip_hash"?: string,"p_name": string,"p_net"?: number,"p_pdf_sha256"?: string,"p_quote_id": string,"p_quoted_at"?: string,"p_replied_at"?: string,"p_signature_png": string,"p_title": string,"p_token_hash": string,"p_user_agent_hash"?: string,"p_version": number }; Returns: string
                           },
"accueil":
{ Args: { "p_a_trier"?: number,"p_companies"?: (string)[],"p_depuis"?: string,"p_limite"?: number,"p_par_entreprise"?: boolean }; Returns: Json
                           },
"analyse_rendre":
{ Args: { "p_projets"?: (string)[],"p_tache": string }; Returns: number
                           },
"analyse_reserver":
{ Args: { "p_limite": number,"p_sources"?: (string)[],"p_tache": string }; Returns: {
              "address": string | null,
"applicant": string | null,
"architect": string | null,
"architect_contact": string | null,
"architect_id": string | null,
"canton": string,
"cle_recherche": string | null,
"commune": string | null,
"contact_email": string | null,
"contracting_authority": string | null,
"created_at": string,
"decision": string | null,
"decision_checked_at": string | null,
"decision_on": string | null,
"description": string | null,
"id": string,
"inquiry_end": string | null,
"inquiry_start": string | null,
"kind": string,
"lat": number | null,
"lon": number | null,
"lots_cfc": (string)[] | null,
"lv95_east": number | null,
"lv95_north": number | null,
"nature": string | null,
"offer_deadline": string | null,
"official_url": string | null,
"owner": string | null,
"parcel": string | null,
"published_on": string | null,
"raw": Json | null,
"source": string,
"source_ref": string,
"title": string | null,
"updated_at": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "projects"
        isOneToOne: false
        isSetofReturn: true
      } },
"architecte_ajouter":
{ Args: { "p_adresse"?: string,"p_bureau_id"?: string,"p_canton"?: string,"p_cle": string,"p_email"?: string,"p_nature"?: string,"p_nom": string,"p_notes"?: string,"p_site"?: string,"p_telephone"?: string }; Returns: Json
                           },
"architectes_canton_recalculer":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"architectes_chercher":
{ Args: { "p_apres"?: number,"p_canton"?: string,"p_cle"?: string,"p_limite"?: number,"p_nature"?: string,"p_ne_plus_contacter"?: boolean,"p_origine"?: string,"p_tri"?: string }; Returns: Json
                           },
"architectes_proposition_ecarter":
{ Args: { "p_proposition": string }; Returns: Json
                           },
"architectes_proposition_garder":
{ Args: { "p_proposition": string }; Returns: Json
                           },
"attestations_a_renouveler":
{ Args: { "p_companies"?: (string)[],"p_jour"?: string }; Returns: {
              "document_id": string,"entreprise": string,"jours": number,"libelle": string,"nom_court": string,"offre_project_id": string,"offre_remise": string,"raison": string,"sorte": string,"valable_jusquau": string
            }[]
                           },
"attestations_de":
{ Args: { "p_date"?: string,"p_entreprise": string }; Returns: {
              "chemin": string,"depose_le": string,"depose_par": string,"document_id": string,"etat": string,"fichier": string,"jours": number,"libelle": string,"ordre": number,"sorte": string,"valable_jusquau": string
            }[]
                           },
"attestations_demandees":
{ Args: Record<PropertyKey, never>; Returns: {
              "libelle": string,"ordre": number,"sorte": string
            }[]
                           },
"bibliotheque_remplacer":
{ Args: { "p_company": string,"p_lignes": Json }; Returns: number
                           },
"bordereau_confirmer":
{ Args: { "p_empreinte": string,"p_estimate": string,"p_feuille": number,"p_lu"?: string,"p_reponse": string }; Returns: Json
                           },
"bordereau_telecharge":
{ Args: { "p_estimate": string,"p_prix": number,"p_version"?: number }; Returns: Json
                           },
"canton_de_adresse":
{ Args: { "p_adresse": string }; Returns: string
                           },
"canton_de_adresse_detail":
{ Args: { "p_adresse": string }; Returns: Json
                           },
"cantons_suisses":
{ Args: Record<PropertyKey, never>; Returns: (string)[]
                           },
"chantiers_chiffres":
{ Args: { "p_companies"?: (string)[],"p_depuis"?: string,"p_note_min"?: number }; Returns: Json
                           },
"chantiers_chiffres_par_entreprise":
{ Args: { "p_depuis"?: string,"p_note_min"?: number }; Returns: Json
                           },
"chantiers_ecran":
{ Args: { "p_apres"?: number,"p_apres_cle"?: string,"p_companies"?: (string)[],"p_decomptes"?: boolean,"p_decomptes_entreprise"?: string,"p_depart_note"?: string,"p_depuis"?: string,"p_devis_par_etat"?: boolean,"p_limite"?: number,"p_limite_etapes"?: number,"p_note_min"?: number,"p_par_entreprise"?: boolean,"p_sorte"?: string }; Returns: Json
                           },
"chantiers_page":
{ Args: { "p_apres"?: number,"p_apres_cle"?: string,"p_canton"?: string,"p_chiffres"?: boolean,"p_cle"?: string,"p_cles"?: (string)[],"p_commune"?: string,"p_companies"?: (string)[],"p_depuis"?: string,"p_limite"?: number,"p_liste"?: string,"p_note_min"?: number,"p_sorte"?: string }; Returns: Json
                           },
"chantiers_page_sur":
{ Args: { "p_apres"?: number,"p_apres_cle"?: string,"p_canton"?: string,"p_chiffres"?: boolean,"p_cle"?: string,"p_cles"?: (string)[],"p_commune"?: string,"p_companies"?: (string)[],"p_depuis"?: string,"p_limite"?: number,"p_liste"?: string,"p_note_min"?: number,"p_rail": (Database["public"]['CompositeTypes']["ligne_du_rail"])[],"p_sorte"?: string }; Returns: Json
                           },
"chantiers_rail":
{ Args: { "p_companies"?: (string)[] }; Returns: {
              "a_relire": boolean,"a_rendre": boolean,"architecte": string,"blocage": string,"canton": string,"cle": string,"client": string,"commune": string,"company_ids": (string)[],"delai_offre_heure": string,"delai_offre_jour": string,"devis_a_completer": boolean,"devis_a_envoyer": boolean,"devis_ht": number,"devis_numero": string,"devis_prix_manquants": number,"devis_statut": string,"devis_ttc": number,"echeance_at": string,"echeance_on": string,"echeance_type": string,"en_attente_infos": boolean,"encore_a_trier": boolean,"encore_a_trier_pour": (string)[],"entre_le": string,"etape": string,"fin_proche": boolean,"hors_rail": string,"inquiry_end": string,"lettre_id": string,"lettre_sorte": string,"liasse_regle": string,"listes": (string)[],"manque_destinataire": boolean,"manque_fiche": number,"manque_texte": number,"message_client": boolean,"message_client_depuis": string,"message_client_devis": string,"messages_clients": number,"note_tri": number,"nouveau_du_matin": boolean,"offer_deadline": string,"offre_gardee": boolean,"prix_manquants": number,"prochain_delai": string,"project_id": string,"questions_a_envoyer": boolean,"questions_on": string,"quote_id": string,"rang": number,"relance_a_faire": boolean,"relance_on": string,"sent_via": string,"sorte": string,"sous_etat": string,"taille": string,"titre": string,"tri": string,"trous": number
            }[]
                           },
"chantiers_rail_choix":
{ Args: { "p_avances": boolean,"p_companies": (string)[],"p_depuis"?: string,"p_groupe": string,"p_par_entreprise": (string)[],"p_principal": boolean,"p_projets": (string)[] }; Returns: {
              "choix": number,"ligne": Database["public"]['CompositeTypes']["ligne_du_rail"]
            }[]
                           },
"chantiers_rail_partiel":
{ Args: { "p_avances": boolean,"p_companies": (string)[],"p_depuis"?: string,"p_groupe": string,"p_projets": (string)[] }; Returns: {
              "a_relire": boolean,"a_rendre": boolean,"architecte": string,"blocage": string,"canton": string,"cle": string,"client": string,"commune": string,"company_ids": (string)[],"delai_offre_heure": string,"delai_offre_jour": string,"devis_a_completer": boolean,"devis_a_envoyer": boolean,"devis_ht": number,"devis_numero": string,"devis_prix_manquants": number,"devis_statut": string,"devis_ttc": number,"echeance_at": string,"echeance_on": string,"echeance_type": string,"en_attente_infos": boolean,"encore_a_trier": boolean,"encore_a_trier_pour": (string)[],"entre_le": string,"etape": string,"fin_proche": boolean,"hors_rail": string,"inquiry_end": string,"lettre_id": string,"lettre_sorte": string,"liasse_regle": string,"listes": (string)[],"manque_destinataire": boolean,"manque_fiche": number,"manque_texte": number,"message_client": boolean,"message_client_depuis": string,"message_client_devis": string,"messages_clients": number,"note_tri": number,"nouveau_du_matin": boolean,"offer_deadline": string,"offre_gardee": boolean,"prix_manquants": number,"prochain_delai": string,"project_id": string,"questions_a_envoyer": boolean,"questions_on": string,"quote_id": string,"rang": number,"relance_a_faire": boolean,"relance_on": string,"sent_via": string,"sorte": string,"sous_etat": string,"taille": string,"titre": string,"tri": string,"trous": number
            }[]
                           },
"chiffrage_delai":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"chiffrage_reserver":
{ Args: { "p_company": string,"p_project": string,"p_serie_empreinte"?: string }; Returns: boolean
                           },
"cle_texte":
{ Args: { "p_texte": string }; Returns: string
                           },
"collecte_du_matin":
{ Args: Record<PropertyKey, never>; Returns: {
              "debut": string,"etat": string
            }[]
                           },
"commune_cle":
{ Args: { "p_commune": string }; Returns: string
                           },
"commune_key":
{ Args: { "value": string }; Returns: string
                           },
"content_holes":
{ Args: { "p_canal"?: string,"p_content": Json,"p_kind": string,"p_metier"?: string,"p_noms"?: (string)[] }; Returns: {
              "bloque": string,"champ": string,"champ_fiche": string,"contexte": string,"indice": number,"jeton": string,"libelle": string,"ordre": number,"rang": number,"zone": string
            }[]
                           },
"content_texts":
{ Args: { "p_canal"?: string,"p_content": Json,"p_kind": string }; Returns: {
              "champ": string,"indice": number,"ord_champ": number,"texte": string
            }[]
                           },
"coordonnees_a_chercher":
{ Args: { "p_limite"?: number,"p_reessai_jours"?: number,"p_revoir_jours"?: number }; Returns: Json
                           },
"coordonnees_budget":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"coordonnees_delai_perime":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"coordonnees_reserver":
{ Args: { "p_cout_au_pire": number,"p_declenchee_par": string,"p_demande"?: (string)[],"p_fiche": string,"p_modele": string }; Returns: Json
                           },
"coordonnees_reserver_sans_ia":
{ Args: { "p_demande"?: (string)[],"p_fiche": string }; Returns: Json
                           },
"coordonnees_reserver_session":
{ Args: { "p_demande"?: (string)[],"p_fiche": string }; Returns: Json
                           },
"coordonnees_solder":
{ Args: { "p_cout_usd": number,"p_email_trouve"?: boolean,"p_erreur"?: string,"p_jetons_entree"?: number,"p_jetons_sortie"?: number,"p_modele"?: string,"p_motifs"?: (string)[],"p_recherche": string,"p_recherches_web"?: number,"p_resultat": string,"p_site_trouve"?: boolean,"p_telephone_trouve"?: boolean }; Returns: Json
                           },
"coordonnees_solder_perimees":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"day_counts":
{ Args: { "p_company"?: string,"p_today": string }; Returns: Json
                           },
"day_gestures":
{ Args: { "p_company"?: string,"p_today": string }; Returns: {
              "amount_ht": number,"amount_ttc": number,"company_id": string,"company_ids": (string)[],"due_on": string,"event_at": string,"id": string,"kind": string,"project_id": string,"ref": string
            }[]
                           },
"day_stakes":
{ Args: { "p_company"?: string,"p_today": string }; Returns: Json
                           },
"debut_derniere_collecte":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"deposant_du_projet":
{ Args: { "p_project": string }; Returns: Json
                           },
"devis_annuler_laisser":
{ Args: { "p_devis": string,"p_entreprise": string,"p_laisse_le": string }; Returns: Json
                           },
"devis_en_preparation":
{ Args: { "p_description": string }; Returns: boolean
                           },
"devis_laisser":
{ Args: { "p_devis": string,"p_entreprise": string }; Returns: Json
                           },
"devis_postes_de_base":
{ Args: { "p_positions": Json }; Returns: number
                           },
"devis_prix_manquants":
{ Args: { "p_positions": Json }; Returns: number
                           },
"devis_question_en_attente":
{ Args: { "p_quote": string }; Returns: boolean
                           },
"devis_recu_comparaison":
{ Args: { "p_auteur"?: string,"p_cible": string,"p_company": string,"p_devis": string,"p_quote"?: string }; Returns: Json
                           },
"devis_recu_comparaison_retirer":
{ Args: { "p_auteur"?: string,"p_comparaison": string }; Returns: boolean
                           },
"devis_recu_enregistrer":
{ Args: { "p_auteur"?: string,"p_chapitres": Json,"p_document": Json,"p_lignes": Json }; Returns: Json
                           },
"devis_recu_geste":
{ Args: { "p_auteur"?: string,"p_comparaison": string,"p_geste": Json,"p_rang": number }; Returns: Json
                           },
"devis_recu_rapprocher":
{ Args: { "p_auteur"?: string,"p_comparaison": string,"p_lignes": Json }; Returns: Json
                           },
"devis_recu_relier":
{ Args: { "p_architecte"?: string,"p_auteur"?: string,"p_devis": string,"p_lien"?: string,"p_project"?: string }; Returns: Json
                           },
"devis_recu_resume_poser":
{ Args: { "p_auteur"?: string,"p_comparaison": string,"p_resume": Json }; Returns: Json
                           },
"devis_recu_retirer":
{ Args: { "p_auteur"?: string,"p_devis": string }; Returns: string
                           },
"devis_recus_auteur":
{ Args: { "p_auteur": string }; Returns: string
                           },
"devis_recus_budget":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"devis_recus_choix":
{ Args: { "p_article": string,"p_poste": string,"p_poste_designation": string,"p_poste_prix": number,"p_postes": Json,"p_prix": number,"p_sorte": string,"p_unite": string }; Returns: Json
                           },
"devis_recus_composition":
{ Args: { "p_company": string,"p_postes": Json }; Returns: Json
                           },
"devis_recus_depenses_relier":
{ Args: { "p_depenses": (string)[],"p_devis": string }; Returns: number
                           },
"devis_recus_entreprises_comparees":
{ Args: Record<PropertyKey, never>; Returns: {
              "company_id": string,"comparaisons": number,"derniere": string,"devis": number
            }[]
                           },
"devis_recus_fichiers_orphelins":
{ Args: { "p_age"?: string }; Returns: string[]
                           },
"devis_recus_natures":
{ Args: Record<PropertyKey, never>; Returns: (string)[]
                           },
"devis_recus_nombre_de_mots":
{ Args: { "p_texte": string }; Returns: number
                           },
"devis_recus_poste_controle":
{ Args: { "p_article": string,"p_company": string,"p_designation": string,"p_poste": string,"p_prix": number }; Returns: Json
                           },
"devis_recus_prix_par_travail":
{ Args: { "p_company": string,"p_decalage"?: number,"p_limite"?: number,"p_recherche"?: string }; Returns: {
              "article_id": string,"dernier_le": string,"designation": string,"devis": number,"facteur_inconnu": number,"lignes": number,"monnaie": string,"premier_le": string,"prix_max": number,"prix_median": number,"prix_min": number,"total": number,"unite": string
            }[]
                           },
"devis_recus_regler_budget":
{ Args: { "p_auteur"?: string,"p_budget_usd": number }; Returns: Json
                           },
"devis_recus_reserver":
{ Args: { "p_cout_au_pire": number,"p_modele": string,"p_sorte": string }; Returns: Json
                           },
"devis_recus_resume_valide":
{ Args: { "p_resume": Json }; Returns: boolean
                           },
"devis_recus_serveur_seulement":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"devis_recus_solder":
{ Args: { "p_cout_usd": number,"p_depense": string,"p_devis"?: string,"p_jetons_entree"?: number,"p_jetons_sortie"?: number,"p_modele"?: string,"p_resultat": string }; Returns: Json
                           },
"devis_recus_texte_sur":
{ Args: { "p_max": number,"p_texte": string }; Returns: boolean
                           },
"devis_recus_unite_commune":
{ Args: { "p_unite": string }; Returns: string
                           },
"dossier_series_a_nettoyer":
{ Args: { "p_jours"?: number }; Returns: {
              "id": string,"path": string,"project_id": string
            }[]
                           },
"dossier_series_orphelins":
{ Args: { "p_age"?: string }; Returns: {
              "depose_le": string,"path": string,"project_id": string
            }[]
                           },
"draft_holes":
{ Args: { "p_draft"?: string }; Returns: {
              "bloque": string,"champ": string,"champ_fiche": string,"company_id": string,"contexte": string,"draft_id": string,"indice": number,"jeton": string,"libelle": string,"ordre": number,"project_id": string,"rang": number,"zone": string
            }[]
                           },
"draft_readiness":
{ Args: { "p_draft"?: string,"p_today": string }; Returns: {
              "carte_manques": (string)[],"common_message": boolean,"company_id": string,"draft_id": string,"empty_text": boolean,"fiche_manques": number,"holes": number,"holes_depart": number,"holes_lettre": number,"kind": string,"letter_ready": boolean,"missing_recipient": boolean,"placeholders": number,"project_id": string,"questions_ready": boolean,"sendable": boolean,"window_closed_on": string
            }[]
                           },
"draft_readiness_de":
{ Args: { "p_drafts": (string)[],"p_today": string }; Returns: {
              "carte_manques": (string)[],"common_message": boolean,"company_id": string,"draft_id": string,"empty_text": boolean,"fiche_manques": number,"holes": number,"holes_depart": number,"holes_lettre": number,"kind": string,"letter_ready": boolean,"missing_recipient": boolean,"placeholders": number,"project_id": string,"questions_ready": boolean,"sendable": boolean,"window_closed_on": string
            }[]
                           },
"equipe_ou_service":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"file_commune":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"index_price_items":
{ Args: { "p_company_id": string,"p_percent": number }; Returns: number
                           },
"is_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_team_member":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"jour_limite":
{ Args: { "p_instant": string }; Returns: string
                           },
"jour_ou_nul":
{ Args: { "p_texte": string }; Returns: string
                           },
"lettre_a_pu_partir":
{ Args: { "p_channel": string,"p_exportee_le": string,"p_imprimee_le": string,"p_kind": string,"p_outcome": string,"p_ouverte_le": string,"p_send_error": string,"p_status": string }; Returns: boolean
                           },
"lettre_a_pu_partir_du_chantier":
{ Args: { "p_company": string,"p_project": string }; Returns: boolean
                           },
"lettre_exportee":
{ Args: { "p_draft": string }; Returns: Json
                           },
"lettre_exportee_remettre":
{ Args: { "p_draft": string,"p_le": string }; Returns: Json
                           },
"lettre_imprimee":
{ Args: { "p_draft": string }; Returns: Json
                           },
"lettre_ouverte_messagerie":
{ Args: { "p_draft": string,"p_ouverte"?: boolean }; Returns: Json
                           },
"lettre_peut_etre_partie":
{ Args: { "p_channel": string,"p_kind": string,"p_outcome": string,"p_ouverte_le": string,"p_send_error": string,"p_status": string }; Returns: boolean
                           },
"lettres_a_relancer_du_jour":
{ Args: { "p_company"?: string }; Returns: Json
                           },
"lettres_a_suivre":
{ Args: { "p_companies"?: (string)[] }; Returns: {
              "company_id": string,"draft_id": string,"envoi_non_confirme": boolean,"famille": string,"famille_ordre": number,"ouverte_le": string,"rp_derniere": string,"rp_id": string,"rp_numero": number,"rp_prete": boolean,"rp_sans_dest": boolean,"rp_trous": number,"urgence": string
            }[]
                           },
"lettres_et_offres":
{ Args: { "p_companies"?: (string)[] }; Returns: {
              "bordereau": string,"bordereau_raison": string,"bordereau_telecharge_le": string,"bordereau_telecharge_perime": boolean,"bordereau_telecharge_prix": number,"canal": string,"carte_manques": (string)[],"commune": string,"company_id": string,"depose_le": string,"derniere_lettre_le": string,"devis_numero": string,"dossier": string,"draft_id": string,"envoi_non_confirme": boolean,"envoye_le": string,"envoye_par": string,"famille": string,"famille_ordre": number,"fiche_manques": number,"kind": string,"manque": (string)[],"nom_court": string,"ouverte_le": string,"partie_sorte": string,"passages_lettre": number,"pieces": (string)[],"pieces_manquantes": number,"prete": boolean,"prix_postes": number,"prix_sans_valeur": number,"project_id": string,"questions_parties": boolean,"quote_id": string,"rang": number,"relance_le": string,"relance_postale_id": string,"relance_postale_numero": number,"relance_proposee": boolean,"relance_sorte": string,"relire_sorte": string,"remise": string,"resultat": string,"sans_destinataire": boolean,"texte_vide": boolean,"titre_court": string,"trous": number,"urgence": string
            }[]
                           },
"lettres_et_offres_comptes":
{ Args: { "p_companies"?: (string)[] }; Returns: {
              "devis": number,"famille": string,"famille_ordre": number,"nombre": number
            }[]
                           },
"localite_adresse":
{ Args: { "p_adresse": string }; Returns: string
                           },
"logements_du_texte":
{ Args: { "p_texte": string }; Returns: number
                           },
"lots_cfc_of":
{ Args: { "p_raw": Json }; Returns: (string)[]
                           },
"lots_en_clair":
{ Args: { "p_raw": Json }; Returns: (string)[]
                           },
"lv95_to_lat":
{ Args: { "e": number,"n": number }; Returns: number
                           },
"lv95_to_lon":
{ Args: { "e": number,"n": number }; Returns: number
                           },
"map_points":
{ Args: { "p_canton"?: string,"p_companies": (string)[],"p_kind"?: string,"p_liste"?: string,"p_note_min"?: number,"p_since": string }; Returns: {
              "canton": string,"commune": string,"etape": string,"fin": string,"hors_rail": string,"id": string,"kind": string,"lat": number,"lon": number,"note": number
            }[]
                           } |
{ Args: { "p_canton"?: string,"p_company"?: string,"p_kind"?: string,"p_limit"?: number,"p_min_score"?: number,"p_since": string }; Returns: {
              "canton": string,"commune": string,"heading": string,"id": string,"kind": string,"lat": number,"lon": number,"score": number,"window_end": string
            }[]
                           },
"motifs_valides":
{ Args: { "p_motifs": (string)[] }; Returns: boolean
                           },
"nature_de_nom":
{ Args: { "p_nom": string }; Returns: string
                           },
"note_code_batiment":
{ Args: { "p_lot": string }; Returns: string
                           },
"note_codes_larges":
{ Args: Record<PropertyKey, never>; Returns: (string)[]
                           },
"note_exclusions":
{ Args: Record<PropertyKey, never>; Returns: {
              "code": string,"fiche": string,"motif": string,"sauf": string,"sur": string
            }[]
                           },
"note_familles":
{ Args: Record<PropertyKey, never>; Returns: {
              "codes": (string)[],"fiche": string,"nom": string
            }[]
                           },
"note_lot_exclu_par_texte":
{ Args: { "p_exclusions": Json,"p_lot": string,"p_lot_officiel": string,"p_raw": Json,"p_resume": string,"p_titre": string }; Returns: boolean
                           },
"note_lots_larges":
{ Args: Record<PropertyKey, never>; Returns: (string)[]
                           },
"note_metier":
{ Args: { "p_code": string }; Returns: {
              "code": string,"genre": string,"libelle": string,"nom": string,"partitif": string
            }[]
                           },
"note_metiers":
{ Args: Record<PropertyKey, never>; Returns: {
              "code": string,"genre": string,"libelle": string,"nom": string,"partitif": string
            }[]
                           },
"note_partitif_sous":
{ Args: { "p_codes": (string)[],"p_large": string }; Returns: string
                           },
"note_pas_de":
{ Args: { "p_genre": string,"p_nom": string }; Returns: string
                           },
"note_raison":
{ Args: { "p_prefixe": string,"p_texte0": string }; Returns: string
                           },
"note_raison_coupe":
{ Args: { "p_max": number,"p_texte": string }; Returns: string
                           },
"note_raison_degres":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"note_raison_large":
{ Args: { "p_code": string,"p_codes": (string)[] }; Returns: string
                           },
"note_raison_lot":
{ Args: { "p_lot": string,"p_suite": string,"p_suite_courte"?: string }; Returns: string
                           },
"note_raison_texte":
{ Args: { "p_texte": string }; Returns: string
                           },
"note_raison_voisin":
{ Args: { "p_code": string,"p_codes": (string)[],"p_texte": string }; Returns: string
                           },
"notes_des_chantiers":
{ Args: { "p_entreprises"?: (string)[],"p_projets": (string)[] }; Returns: {
              "company_id": string,"hors_choix": boolean,"hors_zone": boolean,"nom_court": string,"note": number,"ordre": number,"project_id": string,"raison": string
            }[]
                           },
"notes_recalculer":
{ Args: { "p_entreprises": (string)[],"p_projets": (string)[] }; Returns: undefined
                           },
"notes_verifier":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"notes_verifier_tranche":
{ Args: { "p_tranche": number,"p_tranches": number }; Returns: Json
                           },
"offre_deposer":
{ Args: { "p_draft": string,"p_le"?: string,"p_manques"?: Json,"p_par": string }; Returns: Json
                           },
"offre_retirer_depot":
{ Args: { "p_draft": string }; Returns: Json
                           },
"outcome_stats":
{ Args: { "p_since": string }; Returns: {
              "dimension": string,"key": string,"lost": number,"prepared": number,"quotes": number,"replies": number,"sent": number,"won": number,"won_amount": number
            }[]
                           },
"outcome_top":
{ Args: { "p_dimension": string,"p_limit": number,"p_since": string }; Returns: {
              "key": string,"replies": number,"won": number,"won_amount": number
            }[]
                           },
"pastille":
{ Args: { "p_decomptes"?: boolean,"p_jour"?: string }; Returns: Json
                           },
"place_nearby":
{ Args: { "p_project": string,"p_today": string }; Returns: Json
                           },
"poste_materiel_de_article":
{ Args: { "p_cle_article": string,"p_cle_fournisseur": string,"p_cle_unite": string,"p_monnaie": string }; Returns: {
              "company_id": string,"confirme_le": string,"confirme_par": string,"entreprise": string,"etat": string,"lien_designation": string,"lien_id": string,"lien_unite": string,"poste_designation": string,"poste_id": string,"poste_prix": number,"poste_unite": string,"quantite_par_unite": number
            }[]
                           },
"poste_materiel_de_entreprise":
{ Args: { "p_company": string,"p_poste"?: string }; Returns: {
              "article_complement": string,"article_designation": string,"article_etat": string,"article_fournisseur": string,"article_numero": string,"article_unite": string,"cle_article": string,"cle_fournisseur": string,"cle_unite": string,"confirme_le": string,"confirme_par": string,"dernier_paye_le": string,"dernier_prix_paye": number,"etat": string,"lien_designation": string,"lien_id": string,"lien_unite": string,"monnaie": string,"poste_cfc": string,"poste_designation": string,"poste_id": string,"poste_prix": number,"poste_unite": string,"quantite_par_unite": number
            }[]
                           },
"poste_materiel_delier":
{ Args: { "p_lien": string }; Returns: Json
                           },
"poste_materiel_lier":
{ Args: { "p_cle_article": string,"p_cle_fournisseur": string,"p_cle_unite": string,"p_monnaie": string,"p_poste": string,"p_quantite_par_unite"?: number }; Returns: Json
                           },
"poste_materiel_prix_payes":
{ Args: { "p_articles": Json }; Returns: {
              "achats": number,"article": string,"cle_article": string,"cle_fournisseur": string,"cle_unite": string,"complement": string,"controle": string,"date_document": string,"depose_le": string,"designation": string,"document_id": string,"fournisseur": string,"ligne_id": string,"lignes": number,"majoration_pct": number,"monnaie": string,"montant": number,"numero_document": string,"prix_brut": number,"prix_max": number,"prix_min": number,"prix_net": number,"prix_net_unitaire": number,"prix_pour": number,"quantite": number,"rabais_pct": number,"recent": number,"unite": string
            }[]
                           },
"poste_materiel_rattachement":
{ Args: { "p_company": string }; Returns: {
              "etat": string,"lien_id": string,"poste_id": string
            }[]
                           },
"prix_achat_articles":
{ Args: { "p_decalage"?: number,"p_limite"?: number,"p_recherche"?: string,"p_sorte"?: string }; Returns: {
              "achats": number,"article": string,"cle_article": string,"cle_fournisseur": string,"cle_unite": string,"complement": string,"dernier_document_id": string,"dernier_le": string,"dernier_numero": string,"dernier_prix": number,"dernier_type": string,"designation": string,"fournisseur": string,"lignes": number,"lignes_expliquees": number,"monnaie": string,"prix_max": number,"prix_min": number,"quantite_totale": number,"total": number,"unite": string
            }[]
                           },
"prix_achat_enregistrer":
{ Args: { "p_document": Json,"p_lignes": Json }; Returns: Json
                           },
"prix_achat_garder":
{ Args: { "p_document": string }; Returns: Json
                           },
"prix_achat_ligne_controler":
{ Args: { "p_libelle": string,"p_ligne": Json }; Returns: string
                           },
"prix_achat_ligne_de_cote":
{ Args: { "p_action": string,"p_document": string,"p_ligne"?: Json,"p_rang": number }; Returns: Json
                           },
"prix_achat_ligne_ecrire":
{ Args: { "p_document": string,"p_ligne": Json,"p_rang": number,"p_saisie_main": boolean }; Returns: undefined
                           },
"prix_achat_retirer":
{ Args: { "p_document": string }; Returns: string
                           },
"prix_achat_verdict":
{ Args: { "p_lignes": number,"p_monnaie": string,"p_somme": number,"p_total": number }; Returns: string
                           },
"project_overview":
{ Args: { "p_canton"?: string,"p_commune"?: string,"p_company"?: string,"p_etat"?: string,"p_kind"?: string,"p_limit"?: number,"p_q"?: string,"p_registre"?: boolean,"p_today": string,"p_view"?: string }; Returns: Json
                           },
"quote_domain_verrou":
{ Args: { "p_domaine": string }; Returns: undefined
                           },
"rail_fin_suivie":
{ Args: { "p_created_at": string,"p_inquiry_end": string,"p_kind": string,"p_offer_deadline": string,"p_published_on": string }; Returns: string
                           },
"rail_jours_delai_passe":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"recherche_en_cours":
{ Args: { "p_cherche_le": string,"p_etat": string }; Returns: boolean
                           },
"recherche_generale":
{ Args: { "p_companies"?: (string)[],"p_limite"?: number,"p_q": string }; Returns: {
              "canton": string,"commune": string,"company_ids": (string)[],"detail": string,"famille": string,"id": string,"project_id": string,"quand": string,"sorte": string,"titre": string,"total": number
            }[]
                           },
"record_quote_signal":
{ Args: { "p_alertable": boolean,"p_kind": string,"p_quote_id": string }; Returns: {
              "alert": boolean,"views": number
            }[]
                           },
"refuser":
{ Args: { "p_code": string,"p_message": string,"p_statut": number }; Returns: undefined
                           },
"regler_budget_coordonnees":
{ Args: { "p_auteur"?: string,"p_budget_usd": number }; Returns: Json
                           },
"regler_collecte_du_matin":
{ Args: { "p_active": boolean,"p_auteur": string }; Returns: Json
                           },
"relance_ecarter":
{ Args: { "p_entreprise": string,"p_relance": string }; Returns: Json
                           },
"relance_postale_equipe":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           },
"relance_postale_imprimee":
{ Args: { "p_appel"?: string,"p_politesse"?: string,"p_relance": string }; Returns: Json
                           },
"relance_postale_manque":
{ Args: { "p_id": string }; Returns: string
                           },
"relance_postale_modifier":
{ Args: { "p_modifs": Json,"p_relance": string }; Returns: Json
                           },
"relance_postale_postee":
{ Args: { "p_prochaine"?: string,"p_relance": string }; Returns: Json
                           },
"relance_postale_preparer":
{ Args: { "p_draft": string,"p_objet"?: string,"p_texte": string }; Returns: Json
                           },
"relance_postale_retirer":
{ Args: { "p_relance": string }; Returns: Json
                           },
"relance_postale_trous":
{ Args: { "p_relance"?: string }; Returns: {
              "bloque": string,"champ": string,"champ_fiche": string,"company_id": string,"contexte": string,"draft_id": string,"indice": number,"jeton": string,"libelle": string,"ordre": number,"project_id": string,"rang": number,"relance_id": string,"zone": string
            }[]
                           },
"reserver_envoi_devis":
{ Args: { "p_accept_token_hash"?: string,"p_accept_until"?: string,"p_channel"?: string,"p_dated_at"?: string,"p_file_name"?: string,"p_html_body"?: string,"p_pdf"?: string,"p_presign_at"?: string,"p_presign_name"?: string,"p_presign_png"?: string,"p_presign_role"?: string,"p_quote_id": string,"p_recipient"?: string,"p_subject"?: string,"p_text_body"?: string,"p_token_encrypted"?: string,"p_version": number }; Returns: string
                           },
"rouvrir_question":
{ Args: { "p_marque": string,"p_message": string }; Returns: string
                           },
"search_communes":
{ Args: { "p_limit"?: number,"p_term": string }; Returns: {
              "canton": string,"commune": string,"projects": number,"relevant": number
            }[]
                           },
"serie_choisir":
{ Args: { "p_company": string,"p_project": string,"p_serie": string }; Returns: Json
                           },
"titre_court":
{ Args: { "p_commune": string,"p_resume": string }; Returns: string
                           },
"tour_du_jour":
{ Args: { "p_companies"?: (string)[],"p_decalage"?: number,"p_jours"?: number,"p_limite"?: number,"p_limite_mal_notes"?: number }; Returns: Json
                           },
"tour_du_jour_sur":
{ Args: { "p_companies"?: (string)[],"p_decalage"?: number,"p_jours"?: number,"p_limite"?: number,"p_limite_mal_notes"?: number,"p_rail": (Database["public"]['CompositeTypes']["ligne_du_rail"])[] }; Returns: Json
                           },
"tour_empreinte":
{ Args: { "p_parts": (string)[] }; Returns: string
                           },
"tour_ensembles":
{ Args: { "p_companies"?: (string)[],"p_jours"?: number }; Returns: {
              "cle": string,"empreinte": string,"entreprises": (string)[],"groupe": string,"listes": (string)[],"note_max": number,"note_tri": number,"project_id": string,"rang": number,"sans_note": boolean
            }[]
                           },
"tour_ensembles_sur":
{ Args: { "p_companies"?: (string)[],"p_jours"?: number,"p_rail": (Database["public"]['CompositeTypes']["ligne_du_rail"])[] }; Returns: {
              "cle": string,"empreinte": string,"entreprises": (string)[],"groupe": string,"listes": (string)[],"note_max": number,"note_tri": number,"project_id": string,"rang": number,"sans_note": boolean
            }[]
                           },
"tour_lettres_a_pu_partir":
{ Args: { "p_companies": (string)[],"p_ligne": Json }; Returns: Json
                           },
"tri_a_trier":
{ Args: { "p_company_id": string,"p_project_id": string }; Returns: boolean
                           },
"tri_ancien_garde_pour":
{ Args: { "p_company_id": string,"p_project_id": string }; Returns: boolean
                           },
"tri_annuler_geste":
{ Args: { "p_geste": string }; Returns: Json
                           },
"tri_annuler_gestes":
{ Args: { "p_gestes": (string)[] }; Returns: Json
                           },
"tri_cibles_sous_note":
{ Args: { "p_entreprise": string,"p_note": number }; Returns: {
              "brouillons": (string)[],"note": number,"project_id": string
            }[]
                           },
"tri_compter_sous_note":
{ Args: { "p_entreprise": string,"p_note": number }; Returns: Json
                           },
"tri_decider":
{ Args: { "p_attendu"?: Json,"p_company_ids": (string)[],"p_decision": string,"p_note"?: string,"p_project_id": string,"p_reason"?: string,"p_sans_ecraser"?: boolean,"p_snooze_permit"?: boolean,"p_snooze_until"?: string }; Returns: Json
                           },
"tri_decision_de":
{ Args: { "p_company_id": string,"p_project_id": string }; Returns: {
              "decision": string,"geste": string,"liasse_regle": string,"ligne": string,"pour_tout_le_chantier": boolean,"snooze_until": string,"snooze_until_permit": boolean
            }[]
                           },
"tri_ecarter_mal_notes":
{ Args: { "p_companies": (string)[],"p_empreinte": string,"p_jours": number,"p_nombre": number }; Returns: Json
                           },
"tri_ecarter_sous_note":
{ Args: { "p_empreinte": string,"p_entreprise": string,"p_note": number }; Returns: Json
                           },
"tri_ecarts_en_bloc":
{ Args: { "p_entreprise"?: string,"p_jours"?: number }; Returns: {
              "decide_le": string,"decide_par": string,"decide_par_nom": string,"entreprise": string,"geste": string,"n": number,"note": number,"restants": number
            }[]
                           },
"tri_empreinte_cibles":
{ Args: { "p_brouillons": (string)[],"p_notes": (number)[],"p_projets": (string)[] }; Returns: string
                           },
"tri_paquet":
{ Args: { "p_project_id": string }; Returns: number
                           },
"tri_recopier":
{ Args: { "p_origine": string,"r": Omit<Database["public"]['Tables']["project_triage"]['Row'], Database["public"]['Tables']["project_triage"]['ComputedFields']> }; Returns: undefined
                           },
"tri_resumer":
{ Args: { "p_project_id": string }; Returns: undefined
                           },
"tri_retirer_decision":
{ Args: { "p_entreprise"?: string,"p_projet": string }; Returns: Json
                           },
"tri_verrouiller":
{ Args: { "p_project_ids": (string)[] }; Returns: undefined
                           },
"triage_missed":
{ Args: { "p_company"?: string,"p_from": string,"p_to": string }; Returns: number
                           },
"won_wall":
{ Args: { "p_year": number }; Returns: {
              "amount_ht": number,"company_id": string,"id": string,"kind": string,"month": number,"project_id": string,"signed": boolean,"title": string,"won_at": string
            }[]
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            "ligne_du_rail": {
                        "cle": string | null,"project_id": string | null,"quote_id": string | null,"etape": string | null,"hors_rail": string | null,"rang": number | null,"sous_etat": string | null,"blocage": string | null,"company_ids": (string)[] | null,"sorte": string | null,"canton": string | null,"commune": string | null,"titre": string | null,"architecte": string | null,"client": string | null,"echeance_type": string | null,"echeance_on": string | null,"echeance_at": string | null,"inquiry_end": string | null,"offer_deadline": string | null,"questions_on": string | null,"relance_on": string | null,"sent_via": string | null,"entre_le": string | null,"trous": number | null,"prix_manquants": number | null,"liasse_regle": string | null,"tri": string | null,"a_rendre": boolean | null,"a_relire": boolean | null,"questions_a_envoyer": boolean | null,"en_attente_infos": boolean | null,"devis_a_envoyer": boolean | null,"devis_a_completer": boolean | null,"relance_a_faire": boolean | null,"listes": (string)[] | null,"offre_gardee": boolean | null,"delai_offre_jour": string | null,"delai_offre_heure": string | null,"prochain_delai": string | null,"taille": string | null,"devis_numero": string | null,"devis_statut": string | null,"devis_ht": number | null,"devis_ttc": number | null,"devis_prix_manquants": number | null,"lettre_id": string | null,"lettre_sorte": string | null,"manque_destinataire": boolean | null,"manque_fiche": number | null,"manque_texte": number | null,"message_client": boolean | null,"messages_clients": number | null,"message_client_depuis": string | null,"message_client_devis": string | null,"encore_a_trier": boolean | null,"encore_a_trier_pour": (string)[] | null,"note_tri": number | null,"fin_proche": boolean | null,"nouveau_du_matin": boolean | null
                      }
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            
          }
        }
} as const
