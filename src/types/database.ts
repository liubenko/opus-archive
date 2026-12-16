export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "14.18";
  };
  public: {
    Tables: {
      catalog_suggestions: {
        Row: {
          composer_avatar_url: string | null;
          composer_birth_place: string | null;
          composer_birth_year: number | null;
          composer_death_year: number | null;
          composer_era: string | null;
          composer_imslp_url: string | null;
          composer_nationality: string | null;
          composer_short_bio: string | null;
          created_at: string;
          dedup_key: string;
          id: number;
          matched_composer_id: number | null;
          occurrence_count: number;
          resolved_composer_id: number | null;
          resolved_work_id: number | null;
          sample_event_id: number | null;
          source_context: string | null;
          source_type: string;
          source_url: string | null;
          status: string;
          submitted_by_user_id: string | null;
          submitter_note: string | null;
          suggested_catalog_display: string | null;
          suggested_composer_name: string;
          suggested_description: string | null;
          suggested_duration_minutes: number | null;
          suggested_genre: string | null;
          suggested_imslp_url: string | null;
          suggested_instrumentation: string | null;
          suggested_key_signature: string | null;
          suggested_work_title: string;
          suggested_year: number | null;
          suggestion_type: string;
          updated_at: string;
        };
        Insert: {
          composer_avatar_url?: string | null;
          composer_birth_place?: string | null;
          composer_birth_year?: number | null;
          composer_death_year?: number | null;
          composer_era?: string | null;
          composer_imslp_url?: string | null;
          composer_nationality?: string | null;
          composer_short_bio?: string | null;
          created_at?: string;
          dedup_key: string;
          id?: never;
          matched_composer_id?: number | null;
          occurrence_count?: number;
          resolved_composer_id?: number | null;
          resolved_work_id?: number | null;
          sample_event_id?: number | null;
          source_context?: string | null;
          source_type?: string;
          source_url?: string | null;
          status?: string;
          submitted_by_user_id?: string | null;
          submitter_note?: string | null;
          suggested_catalog_display?: string | null;
          suggested_composer_name: string;
          suggested_description?: string | null;
          suggested_duration_minutes?: number | null;
          suggested_genre?: string | null;
          suggested_imslp_url?: string | null;
          suggested_instrumentation?: string | null;
          suggested_key_signature?: string | null;
          suggested_work_title: string;
          suggested_year?: number | null;
          suggestion_type?: string;
          updated_at?: string;
        };
        Update: {
          composer_avatar_url?: string | null;
          composer_birth_place?: string | null;
          composer_birth_year?: number | null;
          composer_death_year?: number | null;
          composer_era?: string | null;
          composer_imslp_url?: string | null;
          composer_nationality?: string | null;
          composer_short_bio?: string | null;
          created_at?: string;
          dedup_key?: string;
          id?: never;
          matched_composer_id?: number | null;
          occurrence_count?: number;
          resolved_composer_id?: number | null;
          resolved_work_id?: number | null;
          sample_event_id?: number | null;
          source_context?: string | null;
          source_type?: string;
          source_url?: string | null;
          status?: string;
          submitted_by_user_id?: string | null;
          submitter_note?: string | null;
          suggested_catalog_display?: string | null;
          suggested_composer_name?: string;
          suggested_description?: string | null;
          suggested_duration_minutes?: number | null;
          suggested_genre?: string | null;
          suggested_imslp_url?: string | null;
          suggested_instrumentation?: string | null;
          suggested_key_signature?: string | null;
          suggested_work_title?: string;
          suggested_year?: number | null;
          suggestion_type?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      concert_event_performers: {
        Row: {
          billing_role: string;
          created_at: string;
          display_order: number;
          event_id: number;
          id: number;
          instrument_label: string | null;
          performer_id: number;
        };
        Insert: {
          billing_role?: string;
          created_at?: string;
          display_order?: number;
          event_id: number;
          id?: never;
          instrument_label?: string | null;
          performer_id: number;
        };
        Update: {
          billing_role?: string;
          created_at?: string;
          display_order?: number;
          event_id?: number;
          id?: never;
          instrument_label?: string | null;
          performer_id?: number;
        };
        Relationships: [];
      };
      concert_event_works: {
        Row: {
          composer_id: number | null;
          created_at: string;
          display_order: number;
          event_id: number;
          id: number;
          is_world_premiere: boolean;
          program_note: string | null;
          raw_composer_name: string;
          raw_work_title: string;
          suggestion_id: number | null;
          work_id: number | null;
        };
        Insert: {
          composer_id?: number | null;
          created_at?: string;
          display_order?: number;
          event_id: number;
          id?: never;
          is_world_premiere?: boolean;
          program_note?: string | null;
          raw_composer_name: string;
          raw_work_title: string;
          suggestion_id?: number | null;
          work_id?: number | null;
        };
        Update: {
          composer_id?: number | null;
          created_at?: string;
          display_order?: number;
          event_id?: number;
          id?: never;
          is_world_premiere?: boolean;
          program_note?: string | null;
          raw_composer_name?: string;
          raw_work_title?: string;
          suggestion_id?: number | null;
          work_id?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "concert_event_works_work_id_fkey";
            columns: ["work_id"];
            isOneToOne: false;
            referencedRelation: "works";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "concert_event_works_composer_id_fkey";
            columns: ["composer_id"];
            isOneToOne: false;
            referencedRelation: "composers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "concert_event_works_event_id_fkey";
            columns: ["event_id"];
            isOneToOne: false;
            referencedRelation: "concert_events";
            referencedColumns: ["id"];
          },
        ];
      };
      concert_events: {
        Row: {
          canonical_fingerprint: string | null;
          conductor_id: number | null;
          created_at: string;
          ends_at: string | null;
          external_key: string | null;
          id: number;
          notes: string | null;
          primary_orchestra_id: number | null;
          season: string;
          slug: string;
          source_url: string | null;
          starts_at: string;
          status: string;
          subtitle: string | null;
          ticket_url: string | null;
          title: string;
          updated_at: string;
          venue_id: number;
        };
        Insert: {
          canonical_fingerprint?: string | null;
          conductor_id?: number | null;
          created_at?: string;
          ends_at?: string | null;
          external_key?: string | null;
          id?: never;
          notes?: string | null;
          primary_orchestra_id?: number | null;
          season?: string;
          slug: string;
          source_url?: string | null;
          starts_at: string;
          status?: string;
          subtitle?: string | null;
          ticket_url?: string | null;
          title: string;
          updated_at?: string;
          venue_id: number;
        };
        Update: {
          canonical_fingerprint?: string | null;
          conductor_id?: number | null;
          created_at?: string;
          ends_at?: string | null;
          external_key?: string | null;
          id?: never;
          notes?: string | null;
          primary_orchestra_id?: number | null;
          season?: string;
          slug?: string;
          source_url?: string | null;
          starts_at?: string;
          status?: string;
          subtitle?: string | null;
          ticket_url?: string | null;
          title?: string;
          updated_at?: string;
          venue_id?: number;
        };
        Relationships: [
          {
            foreignKeyName: "concert_events_venue_id_fkey";
            columns: ["venue_id"];
            isOneToOne: false;
            referencedRelation: "venues";
            referencedColumns: ["id"];
          },
        ];
      };
      concert_event_proposals: {
        Row: {
          canonical_fingerprint: string;
          created_at: string;
          dedup_key: string;
          duplicate_of_event_id: number | null;
          ends_at: string | null;
          id: number;
          match_confidence: number;
          match_summary: string | null;
          matched_venue_id: number | null;
          performers_payload: Json;
          proposed_venue_id: number | null;
          raw_city: string | null;
          raw_country: string | null;
          raw_venue_name: string | null;
          resolved_event_id: number | null;
          season: string;
          source_kind: string;
          source_label: string | null;
          source_url: string | null;
          starts_at: string;
          status: string;
          subtitle: string | null;
          ticket_url: string | null;
          title: string;
          updated_at: string;
          works_payload: Json;
        };
        Insert: {
          canonical_fingerprint: string;
          created_at?: string;
          dedup_key: string;
          duplicate_of_event_id?: number | null;
          ends_at?: string | null;
          id?: never;
          match_confidence?: number;
          match_summary?: string | null;
          matched_venue_id?: number | null;
          performers_payload?: Json;
          proposed_venue_id?: number | null;
          raw_city?: string | null;
          raw_country?: string | null;
          raw_venue_name?: string | null;
          resolved_event_id?: number | null;
          season?: string;
          source_kind?: string;
          source_label?: string | null;
          source_url?: string | null;
          starts_at: string;
          status?: string;
          subtitle?: string | null;
          ticket_url?: string | null;
          title: string;
          updated_at?: string;
          works_payload?: Json;
        };
        Update: {
          canonical_fingerprint?: string;
          created_at?: string;
          dedup_key?: string;
          duplicate_of_event_id?: number | null;
          ends_at?: string | null;
          id?: never;
          match_confidence?: number;
          match_summary?: string | null;
          matched_venue_id?: number | null;
          performers_payload?: Json;
          proposed_venue_id?: number | null;
          raw_city?: string | null;
          raw_country?: string | null;
          raw_venue_name?: string | null;
          resolved_event_id?: number | null;
          season?: string;
          source_kind?: string;
          source_label?: string | null;
          source_url?: string | null;
          starts_at?: string;
          status?: string;
          subtitle?: string | null;
          ticket_url?: string | null;
          title?: string;
          updated_at?: string;
          works_payload?: Json;
        };
        Relationships: [];
      };
      opera_details: {
        Row: {
          acts_count: number | null;
          act_synopses: Json;
          created_at: string;
          cycle_name: string | null;
          full_libretto_url: string | null;
          librettist: string | null;
          literary_source: string | null;
          original_language: string | null;
          premiere_venue: string | null;
          setting_place: string | null;
          setting_time: string | null;
          updated_at: string;
          work_id: number;
        };
        Insert: {
          acts_count?: number | null;
          act_synopses?: Json;
          created_at?: string;
          cycle_name?: string | null;
          full_libretto_url?: string | null;
          librettist?: string | null;
          literary_source?: string | null;
          original_language?: string | null;
          premiere_venue?: string | null;
          setting_place?: string | null;
          setting_time?: string | null;
          updated_at?: string;
          work_id: number;
        };
        Update: {
          acts_count?: number | null;
          act_synopses?: Json;
          created_at?: string;
          cycle_name?: string | null;
          full_libretto_url?: string | null;
          librettist?: string | null;
          literary_source?: string | null;
          original_language?: string | null;
          premiere_venue?: string | null;
          setting_place?: string | null;
          setting_time?: string | null;
          updated_at?: string;
          work_id?: number;
        };
        Relationships: [
          {
            foreignKeyName: "opera_details_work_id_fkey";
            columns: ["work_id"];
            isOneToOne: true;
            referencedRelation: "works";
            referencedColumns: ["id"];
          },
        ];
      };
      opera_numbers: {
        Row: {
          act_label: string | null;
          character_names: string[];
          created_at: string;
          dramatic_context: string | null;
          duration_seconds: number | null;
          fach: string | null;
          id: number;
          key_signature: string | null;
          libretto_original: string | null;
          libretto_translation: string | null;
          linked_movement_id: number | null;
          number_type: string;
          sort_order: number;
          title: string;
          voice_types: string[];
          work_id: number;
        };
        Insert: {
          act_label?: string | null;
          character_names?: string[];
          created_at?: string;
          dramatic_context?: string | null;
          duration_seconds?: number | null;
          fach?: string | null;
          id?: never;
          key_signature?: string | null;
          libretto_original?: string | null;
          libretto_translation?: string | null;
          linked_movement_id?: number | null;
          number_type?: string;
          sort_order?: number;
          title: string;
          voice_types?: string[];
          work_id: number;
        };
        Update: {
          act_label?: string | null;
          character_names?: string[];
          created_at?: string;
          dramatic_context?: string | null;
          duration_seconds?: number | null;
          fach?: string | null;
          id?: never;
          key_signature?: string | null;
          libretto_original?: string | null;
          libretto_translation?: string | null;
          linked_movement_id?: number | null;
          number_type?: string;
          sort_order?: number;
          title?: string;
          voice_types?: string[];
          work_id?: number;
        };
        Relationships: [
          {
            foreignKeyName: "opera_numbers_work_id_fkey";
            columns: ["work_id"];
            isOneToOne: false;
            referencedRelation: "works";
            referencedColumns: ["id"];
          },
        ];
      };
      opera_roles: {
        Row: {
          created_at: string;
          description: string | null;
          fach: string | null;
          id: number;
          is_lead: boolean;
          premiere_singer: string | null;
          role_name: string;
          sort_order: number;
          voice_type: string;
          work_id: number;
        };
        Insert: {
          created_at?: string;
          description?: string | null;
          fach?: string | null;
          id?: never;
          is_lead?: boolean;
          premiere_singer?: string | null;
          role_name: string;
          sort_order?: number;
          voice_type: string;
          work_id: number;
        };
        Update: {
          created_at?: string;
          description?: string | null;
          fach?: string | null;
          id?: never;
          is_lead?: boolean;
          premiere_singer?: string | null;
          role_name?: string;
          sort_order?: number;
          voice_type?: string;
          work_id?: number;
        };
        Relationships: [
          {
            foreignKeyName: "opera_roles_work_id_fkey";
            columns: ["work_id"];
            isOneToOne: false;
            referencedRelation: "works";
            referencedColumns: ["id"];
          },
        ];
      };
      performers: {
        Row: {
          avatar_url: string | null;
          calendar_url: string | null;
          created_at: string;
          feed_type: string;
          home_city: string | null;
          id: number;
          instrument_or_role: string | null;
          is_featured: boolean;
          last_synced_at: string | null;
          name: string;
          nationality: string | null;
          performer_type: string;
          resident_venue_id: number | null;
          short_bio: string | null;
          slug: string;
          updated_at: string;
          website_url: string | null;
          wikidata_qid: string | null;
        };
        Insert: {
          avatar_url?: string | null;
          calendar_url?: string | null;
          created_at?: string;
          feed_type?: string;
          home_city?: string | null;
          id?: never;
          instrument_or_role?: string | null;
          is_featured?: boolean;
          last_synced_at?: string | null;
          name: string;
          nationality?: string | null;
          performer_type: string;
          resident_venue_id?: number | null;
          short_bio?: string | null;
          slug: string;
          updated_at?: string;
          website_url?: string | null;
          wikidata_qid?: string | null;
        };
        Update: {
          avatar_url?: string | null;
          calendar_url?: string | null;
          created_at?: string;
          feed_type?: string;
          home_city?: string | null;
          id?: never;
          instrument_or_role?: string | null;
          is_featured?: boolean;
          last_synced_at?: string | null;
          name?: string;
          nationality?: string | null;
          performer_type?: string;
          resident_venue_id?: number | null;
          short_bio?: string | null;
          slug?: string;
          updated_at?: string;
          website_url?: string | null;
          wikidata_qid?: string | null;
        };
        Relationships: [];
      };
      stage_entity_proposals: {
        Row: {
          architect_or_acoustics: string | null;
          calendar_url: string | null;
          capacity: number | null;
          city: string | null;
          country: string | null;
          country_code: string | null;
          created_at: string;
          dedup_key: string;
          entity_type: string;
          id: number;
          instrument_or_role: string | null;
          latitude: number | null;
          longitude: number | null;
          name: string;
          nationality: string | null;
          occurrence_count: number;
          opened_year: number | null;
          performer_type: string | null;
          photo_url: string | null;
          resolved_performer_id: number | null;
          resolved_venue_id: number | null;
          short_bio: string | null;
          short_name: string | null;
          source_context: string | null;
          source_type: string;
          source_url: string | null;
          status: string;
          updated_at: string;
          website_url: string | null;
          wikidata_qid: string | null;
        };
        Insert: {
          architect_or_acoustics?: string | null;
          calendar_url?: string | null;
          capacity?: number | null;
          city?: string | null;
          country?: string | null;
          country_code?: string | null;
          created_at?: string;
          dedup_key: string;
          entity_type: string;
          id?: never;
          instrument_or_role?: string | null;
          latitude?: number | null;
          longitude?: number | null;
          name: string;
          nationality?: string | null;
          occurrence_count?: number;
          opened_year?: number | null;
          performer_type?: string | null;
          photo_url?: string | null;
          resolved_performer_id?: number | null;
          resolved_venue_id?: number | null;
          short_bio?: string | null;
          short_name?: string | null;
          source_context?: string | null;
          source_type?: string;
          source_url?: string | null;
          status?: string;
          updated_at?: string;
          website_url?: string | null;
          wikidata_qid?: string | null;
        };
        Update: {
          architect_or_acoustics?: string | null;
          calendar_url?: string | null;
          capacity?: number | null;
          city?: string | null;
          country?: string | null;
          country_code?: string | null;
          created_at?: string;
          dedup_key?: string;
          entity_type?: string;
          id?: never;
          instrument_or_role?: string | null;
          latitude?: number | null;
          longitude?: number | null;
          name?: string;
          nationality?: string | null;
          occurrence_count?: number;
          opened_year?: number | null;
          performer_type?: string | null;
          photo_url?: string | null;
          resolved_performer_id?: number | null;
          resolved_venue_id?: number | null;
          short_bio?: string | null;
          short_name?: string | null;
          source_context?: string | null;
          source_type?: string;
          source_url?: string | null;
          status?: string;
          updated_at?: string;
          website_url?: string | null;
          wikidata_qid?: string | null;
        };
        Relationships: [];
      };
      venues: {
        Row: {
          address: string | null;
          architect_or_acoustics: string | null;
          calendar_url: string | null;
          capacity: number | null;
          city: string;
          country: string;
          country_code: string | null;
          created_at: string;
          description: string | null;
          feed_type: string;
          id: number;
          last_synced_at: string | null;
          latitude: number;
          longitude: number;
          name: string;
          opened_year: number | null;
          photo_url: string | null;
          short_name: string | null;
          slug: string;
          tier: number;
          updated_at: string;
          website_url: string | null;
          wikidata_qid: string | null;
        };
        Insert: {
          address?: string | null;
          architect_or_acoustics?: string | null;
          calendar_url?: string | null;
          capacity?: number | null;
          city: string;
          country: string;
          country_code?: string | null;
          created_at?: string;
          description?: string | null;
          feed_type?: string;
          id?: never;
          last_synced_at?: string | null;
          latitude: number;
          longitude: number;
          name: string;
          opened_year?: number | null;
          photo_url?: string | null;
          short_name?: string | null;
          slug: string;
          tier?: number;
          updated_at?: string;
          website_url?: string | null;
          wikidata_qid?: string | null;
        };
        Update: {
          address?: string | null;
          architect_or_acoustics?: string | null;
          calendar_url?: string | null;
          capacity?: number | null;
          city?: string;
          country?: string;
          country_code?: string | null;
          created_at?: string;
          description?: string | null;
          feed_type?: string;
          id?: never;
          last_synced_at?: string | null;
          latitude?: number;
          longitude?: number;
          name?: string;
          opened_year?: number | null;
          photo_url?: string | null;
          short_name?: string | null;
          slug?: string;
          tier?: number;
          updated_at?: string;
          website_url?: string | null;
          wikidata_qid?: string | null;
        };
        Relationships: [];
      };
      composer_journeys: {
        Row: {
          composer_id: number;
          created_at: string;
          end_date: string | null;
          id: number;
          kind: string;
          latitude: number;
          longitude: number;
          note: string | null;
          place: string;
          start_date: string;
          updated_at: string;
        };
        Insert: {
          composer_id: number;
          created_at?: string;
          end_date?: string | null;
          id?: never;
          kind?: string;
          latitude: number;
          longitude: number;
          note?: string | null;
          place: string;
          start_date: string;
          updated_at?: string;
        };
        Update: {
          composer_id?: number;
          created_at?: string;
          end_date?: string | null;
          id?: never;
          kind?: string;
          latitude?: number;
          longitude?: number;
          note?: string | null;
          place?: string;
          start_date?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "composer_journeys_composer_id_fkey";
            columns: ["composer_id"];
            isOneToOne: false;
            referencedRelation: "composers";
            referencedColumns: ["id"];
          },
        ];
      };
      composer_moments: {
        Row: {
          body: string;
          composer_id: number;
          created_at: string;
          date_precision: string;
          id: number;
          is_paraphrase: boolean;
          kind: string;
          moment_date: string;
          place: string | null;
          recipient: string | null;
          sort_order: number;
          source: string | null;
          source_url: string | null;
          updated_at: string;
        };
        Insert: {
          body: string;
          composer_id: number;
          created_at?: string;
          date_precision?: string;
          id?: never;
          is_paraphrase?: boolean;
          kind: string;
          moment_date: string;
          place?: string | null;
          recipient?: string | null;
          sort_order?: number;
          source?: string | null;
          source_url?: string | null;
          updated_at?: string;
        };
        Update: {
          body?: string;
          composer_id?: number;
          created_at?: string;
          date_precision?: string;
          id?: never;
          is_paraphrase?: boolean;
          kind?: string;
          moment_date?: string;
          place?: string | null;
          recipient?: string | null;
          sort_order?: number;
          source?: string | null;
          source_url?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "composer_moments_composer_id_fkey";
            columns: ["composer_id"];
            isOneToOne: false;
            referencedRelation: "composers";
            referencedColumns: ["id"];
          },
        ];
      };
      composer_relations: {
        Row: {
          created_at: string;
          description: string | null;
          id: number;
          relation_type: string;
          source_composer_id: number;
          strength: number;
          target_composer_id: number;
        };
        Insert: {
          created_at?: string;
          description?: string | null;
          id?: never;
          relation_type: string;
          source_composer_id: number;
          strength?: number;
          target_composer_id: number;
        };
        Update: {
          created_at?: string;
          description?: string | null;
          id?: never;
          relation_type?: string;
          source_composer_id?: number;
          strength?: number;
          target_composer_id?: number;
        };
        Relationships: [
          {
            foreignKeyName: "composer_relations_source_composer_id_fkey";
            columns: ["source_composer_id"];
            isOneToOne: false;
            referencedRelation: "composers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "composer_relations_target_composer_id_fkey";
            columns: ["target_composer_id"];
            isOneToOne: false;
            referencedRelation: "composers";
            referencedColumns: ["id"];
          },
        ];
      };
      composers: {
        Row: {
          avatar_url: string | null;
          birth_date: string | null;
          birth_place: string | null;
          birth_year: number;
          created_at: string;
          death_date: string | null;
          death_year: number | null;
          era: string;
          full_name: string;
          gender: string | null;
          id: number;
          imslp_synced_at: string | null;
          imslp_url: string | null;
          is_underrepresented: boolean;
          name: string;
          nationality: string;
          notable_for: string | null;
          rank_order: number | null;
          search_vector: unknown;
          short_bio: string;
          slug: string;
          sort_name: string;
          updated_at: string;
        };
        Insert: {
          avatar_url?: string | null;
          birth_date?: string | null;
          birth_place?: string | null;
          birth_year: number;
          created_at?: string;
          death_date?: string | null;
          death_year?: number | null;
          era: string;
          full_name: string;
          gender?: string | null;
          id?: never;
          imslp_synced_at?: string | null;
          imslp_url?: string | null;
          is_underrepresented?: boolean;
          name: string;
          nationality: string;
          notable_for?: string | null;
          rank_order?: number | null;
          search_vector?: unknown;
          short_bio: string;
          slug: string;
          sort_name: string;
          updated_at?: string;
        };
        Update: {
          avatar_url?: string | null;
          birth_date?: string | null;
          birth_place?: string | null;
          birth_year?: number;
          created_at?: string;
          death_date?: string | null;
          death_year?: number | null;
          era?: string;
          full_name?: string;
          gender?: string | null;
          id?: never;
          imslp_synced_at?: string | null;
          imslp_url?: string | null;
          is_underrepresented?: boolean;
          name?: string;
          nationality?: string;
          notable_for?: string | null;
          rank_order?: number | null;
          search_vector?: unknown;
          short_bio?: string;
          slug?: string;
          sort_name?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      practice_sessions: {
        Row: {
          created_at: string;
          duration_minutes: number;
          focus_notes: string | null;
          id: number;
          practiced_on: string;
          user_id: string;
          work_id: number;
        };
        Insert: {
          created_at?: string;
          duration_minutes: number;
          focus_notes?: string | null;
          id?: never;
          practiced_on?: string;
          user_id?: string;
          work_id: number;
        };
        Update: {
          created_at?: string;
          duration_minutes?: number;
          focus_notes?: string | null;
          id?: never;
          practiced_on?: string;
          user_id?: string;
          work_id?: number;
        };
        Relationships: [
          {
            foreignKeyName: "practice_sessions_work_id_fkey";
            columns: ["work_id"];
            isOneToOne: false;
            referencedRelation: "works";
            referencedColumns: ["id"];
          },
        ];
      };
      recital_program_items: {
        Row: {
          created_at: string;
          custom_duration_minutes: number | null;
          custom_duration_seconds: number | null;
          half: number;
          id: number;
          movement_id: number | null;
          position: number;
          program_id: number;
          program_note: string | null;
          user_id: string;
          work_id: number;
        };
        Insert: {
          created_at?: string;
          custom_duration_minutes?: number | null;
          custom_duration_seconds?: number | null;
          half?: number;
          id?: never;
          movement_id?: number | null;
          position?: number;
          program_id: number;
          program_note?: string | null;
          user_id?: string;
          work_id: number;
        };
        Update: {
          created_at?: string;
          custom_duration_minutes?: number | null;
          custom_duration_seconds?: number | null;
          half?: number;
          id?: never;
          movement_id?: number | null;
          position?: number;
          program_id?: number;
          program_note?: string | null;
          user_id?: string;
          work_id?: number;
        };
        Relationships: [
          {
            foreignKeyName: "recital_program_items_program_id_fkey";
            columns: ["program_id"];
            isOneToOne: false;
            referencedRelation: "recital_programs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "recital_program_items_work_id_fkey";
            columns: ["work_id"];
            isOneToOne: false;
            referencedRelation: "works";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "recital_program_items_movement_id_fkey";
            columns: ["movement_id"];
            isOneToOne: false;
            referencedRelation: "work_movements";
            referencedColumns: ["id"];
          },
        ];
      };
      recital_programs: {
        Row: {
          created_at: string;
          event_date: string | null;
          id: number;
          intermission_minutes: number;
          is_public: boolean;
          notes: string | null;
          performer_name: string | null;
          share_slug: string | null;
          title: string;
          updated_at: string;
          user_id: string;
          venue: string | null;
        };
        Insert: {
          created_at?: string;
          event_date?: string | null;
          id?: never;
          intermission_minutes?: number;
          is_public?: boolean;
          notes?: string | null;
          performer_name?: string | null;
          share_slug?: string | null;
          title: string;
          updated_at?: string;
          user_id?: string;
          venue?: string | null;
        };
        Update: {
          created_at?: string;
          event_date?: string | null;
          id?: never;
          intermission_minutes?: number;
          is_public?: boolean;
          notes?: string | null;
          performer_name?: string | null;
          share_slug?: string | null;
          title?: string;
          updated_at?: string;
          user_id?: string;
          venue?: string | null;
        };
        Relationships: [];
      };
      recording_reflections: {
        Row: {
          body: string;
          category: string;
          created_at: string;
          end_timestamp_seconds: number | null;
          id: number;
          instrument_tag: string | null;
          is_hidden: boolean;
          movement_id: number | null;
          parent_id: number | null;
          recording_id: number | null;
          report_count: number;
          timestamp_seconds: number;
          updated_at: string;
          user_id: string;
          work_id: number;
        };
        Insert: {
          body: string;
          category?: string;
          created_at?: string;
          end_timestamp_seconds?: number | null;
          id?: never;
          instrument_tag?: string | null;
          is_hidden?: boolean;
          movement_id?: number | null;
          parent_id?: number | null;
          recording_id?: number | null;
          report_count?: number;
          timestamp_seconds: number;
          updated_at?: string;
          user_id?: string;
          work_id: number;
        };
        Update: {
          body?: string;
          category?: string;
          created_at?: string;
          end_timestamp_seconds?: number | null;
          id?: never;
          instrument_tag?: string | null;
          is_hidden?: boolean;
          movement_id?: number | null;
          parent_id?: number | null;
          recording_id?: number | null;
          report_count?: number;
          timestamp_seconds?: number;
          updated_at?: string;
          user_id?: string;
          work_id?: number;
        };
        Relationships: [
          {
            foreignKeyName: "recording_reflections_work_id_fkey";
            columns: ["work_id"];
            isOneToOne: false;
            referencedRelation: "works";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "recording_reflections_recording_id_fkey";
            columns: ["recording_id"];
            isOneToOne: false;
            referencedRelation: "work_recordings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "recording_reflections_movement_id_fkey";
            columns: ["movement_id"];
            isOneToOne: false;
            referencedRelation: "work_movements";
            referencedColumns: ["id"];
          },
        ];
      };
      reflection_likes: {
        Row: {
          created_at: string;
          reflection_id: number;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          reflection_id: number;
          user_id?: string;
        };
        Update: {
          created_at?: string;
          reflection_id?: number;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "reflection_likes_reflection_id_fkey";
            columns: ["reflection_id"];
            isOneToOne: false;
            referencedRelation: "recording_reflections";
            referencedColumns: ["id"];
          },
        ];
      };
      site_settings: {
        Row: {
          footer_note: string;
          hero_badge: string;
          hero_subtitle: string;
          hero_title: string;
          id: number;
          site_name: string;
          site_tagline: string;
          updated_at: string;
        };
        Insert: {
          footer_note?: string;
          hero_badge?: string;
          hero_subtitle?: string;
          hero_title?: string;
          id?: number;
          site_name?: string;
          site_tagline?: string;
          updated_at?: string;
        };
        Update: {
          footer_note?: string;
          hero_badge?: string;
          hero_subtitle?: string;
          hero_title?: string;
          id?: number;
          site_name?: string;
          site_tagline?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      user_profiles: {
        Row: {
          avatar_url: string | null;
          bio: string | null;
          created_at: string;
          display_name: string | null;
          favorite_eras: string[];
          handle: string | null;
          is_public: boolean;
          location: string | null;
          onboarding_completed: boolean;
          primary_instruments: string[];
          role: string;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          avatar_url?: string | null;
          bio?: string | null;
          created_at?: string;
          display_name?: string | null;
          favorite_eras?: string[];
          handle?: string | null;
          is_public?: boolean;
          location?: string | null;
          onboarding_completed?: boolean;
          primary_instruments?: string[];
          role?: string;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          avatar_url?: string | null;
          bio?: string | null;
          created_at?: string;
          display_name?: string | null;
          favorite_eras?: string[];
          handle?: string | null;
          is_public?: boolean;
          location?: string | null;
          onboarding_completed?: boolean;
          primary_instruments?: string[];
          role?: string;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      user_repertoire: {
        Row: {
          created_at: string;
          difficulty: number | null;
          id: number;
          last_practiced_at: string | null;
          movement_id: number | null;
          notes: string | null;
          status: string;
          updated_at: string;
          user_id: string;
          work_id: number;
        };
        Insert: {
          created_at?: string;
          difficulty?: number | null;
          id?: never;
          last_practiced_at?: string | null;
          movement_id?: number | null;
          notes?: string | null;
          status?: string;
          updated_at?: string;
          user_id?: string;
          work_id: number;
        };
        Update: {
          created_at?: string;
          difficulty?: number | null;
          id?: never;
          last_practiced_at?: string | null;
          movement_id?: number | null;
          notes?: string | null;
          status?: string;
          updated_at?: string;
          user_id?: string;
          work_id?: number;
        };
        Relationships: [
          {
            foreignKeyName: "user_repertoire_work_id_fkey";
            columns: ["work_id"];
            isOneToOne: false;
            referencedRelation: "works";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "user_repertoire_movement_id_fkey";
            columns: ["movement_id"];
            isOneToOne: false;
            referencedRelation: "work_movements";
            referencedColumns: ["id"];
          },
        ];
      };
      work_edition_votes: {
        Row: {
          created_at: string;
          id: number;
          item_key: string;
          item_type: string;
          user_id: string;
          work_id: number;
        };
        Insert: {
          created_at?: string;
          id?: never;
          item_key: string;
          item_type: string;
          user_id?: string;
          work_id: number;
        };
        Update: {
          created_at?: string;
          id?: never;
          item_key?: string;
          item_type?: string;
          user_id?: string;
          work_id?: number;
        };
        Relationships: [
          {
            foreignKeyName: "work_edition_votes_work_id_fkey";
            columns: ["work_id"];
            isOneToOne: false;
            referencedRelation: "works";
            referencedColumns: ["id"];
          },
        ];
      };
      movement_edit_suggestions: {
        Row: {
          created_at: string;
          id: number;
          movement_id: number;
          proposed_fields: Json;
          rationale: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: string;
          submitted_by: string | null;
          submitter_name: string | null;
          work_id: number;
        };
        Insert: {
          created_at?: string;
          id?: never;
          movement_id: number;
          proposed_fields?: Json;
          rationale?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: string;
          submitted_by?: string | null;
          submitter_name?: string | null;
          work_id: number;
        };
        Update: {
          created_at?: string;
          id?: never;
          movement_id?: number;
          proposed_fields?: Json;
          rationale?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: string;
          submitted_by?: string | null;
          submitter_name?: string | null;
          work_id?: number;
        };
        Relationships: [];
      };
      work_movements: {
        Row: {
          analysis_sources: Json | null;
          attacca_next: boolean;
          composition_city: string | null;
          created_at: string;
          date_completed: string | null;
          duration_no_repeats_seconds: number | null;
          duration_seconds: number | null;
          form_sections: Json | null;
          historical_context: string | null;
          id: number;
          key_signature: string | null;
          label: string | null;
          measure_count: number | null;
          metronome_marking: string | null;
          movement_number: number;
          musicological_analysis: string | null;
          notes: string | null;
          parent_movement_id: number | null;
          tempo_marking: string | null;
          time_signature: string | null;
          title: string;
          work_id: number;
          year_composed: number | null;
        };
        Insert: {
          analysis_sources?: Json | null;
          attacca_next?: boolean;
          composition_city?: string | null;
          created_at?: string;
          date_completed?: string | null;
          duration_no_repeats_seconds?: number | null;
          duration_seconds?: number | null;
          form_sections?: Json | null;
          historical_context?: string | null;
          id?: never;
          key_signature?: string | null;
          label?: string | null;
          measure_count?: number | null;
          metronome_marking?: string | null;
          movement_number: number;
          musicological_analysis?: string | null;
          notes?: string | null;
          parent_movement_id?: number | null;
          tempo_marking?: string | null;
          time_signature?: string | null;
          title: string;
          work_id: number;
          year_composed?: number | null;
        };
        Update: {
          analysis_sources?: Json | null;
          attacca_next?: boolean;
          composition_city?: string | null;
          created_at?: string;
          date_completed?: string | null;
          duration_no_repeats_seconds?: number | null;
          duration_seconds?: number | null;
          form_sections?: Json | null;
          historical_context?: string | null;
          id?: never;
          key_signature?: string | null;
          label?: string | null;
          measure_count?: number | null;
          metronome_marking?: string | null;
          movement_number?: number;
          musicological_analysis?: string | null;
          notes?: string | null;
          parent_movement_id?: number | null;
          tempo_marking?: string | null;
          time_signature?: string | null;
          title?: string;
          work_id?: number;
          year_composed?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "work_movements_work_id_fkey";
            columns: ["work_id"];
            isOneToOne: false;
            referencedRelation: "works";
            referencedColumns: ["id"];
          },
        ];
      };
      works: {
        Row: {
          apple_music_url: string | null;
          arrangement_notes: string | null;
          arrangement_type: string | null;
          arranger_composer_id: number | null;
          arranger_name: string | null;
          arranger_performer_id: number | null;
          catalog_display: string | null;
          catalog_number: string | null;
          catalog_sort_key: string | null;
          catalog_system: string | null;
          composer_id: number;
          created_at: string;
          curatorial_tags: string[];
          description: string | null;
          difficulty_grade: string | null;
          duration_minutes: number | null;
          ensemble_size_category: string | null;
          external_ids: Json;
          featured_instruments: string[];
          form: string | null;
          genre: string;
          id: number;
          imslp_synced_at: string | null;
          imslp_url: string | null;
          instrumentation: string | null;
          is_arrangement: boolean;
          is_popular: boolean;
          key_signature: string | null;
          mood_tags: string[];
          movements_count: number | null;
          multilingual_titles: Json;
          musicbrainz_id: string | null;
          nickname: string | null;
          original_title: string | null;
          original_work_id: number | null;
          premiere_date: string | null;
          premiere_location_text: string | null;
          program_roles: string[];
          recording_notes: string | null;
          search_vector: unknown;
          slug: string | null;
          spotify_url: string | null;
          title: string;
          year_composed: number | null;
          youtube_url: string | null;
        };
        Insert: {
          apple_music_url?: string | null;
          arrangement_notes?: string | null;
          arrangement_type?: string | null;
          arranger_composer_id?: number | null;
          arranger_name?: string | null;
          arranger_performer_id?: number | null;
          catalog_display?: never;
          catalog_number?: string | null;
          catalog_sort_key?: string | null;
          catalog_system?: string | null;
          composer_id: number;
          created_at?: string;
          curatorial_tags?: string[];
          description?: string | null;
          difficulty_grade?: string | null;
          duration_minutes?: number | null;
          ensemble_size_category?: string | null;
          external_ids?: Json;
          featured_instruments?: string[];
          form?: string | null;
          genre: string;
          id?: never;
          imslp_synced_at?: string | null;
          imslp_url?: string | null;
          instrumentation?: string | null;
          is_arrangement?: boolean;
          is_popular?: boolean;
          key_signature?: string | null;
          mood_tags?: string[];
          movements_count?: number | null;
          multilingual_titles?: Json;
          musicbrainz_id?: string | null;
          nickname?: string | null;
          original_title?: string | null;
          original_work_id?: number | null;
          premiere_date?: string | null;
          premiere_location_text?: string | null;
          program_roles?: string[];
          recording_notes?: string | null;
          search_vector?: unknown;
          slug?: string | null;
          spotify_url?: string | null;
          title: string;
          year_composed?: number | null;
          youtube_url?: string | null;
        };
        Update: {
          apple_music_url?: string | null;
          arrangement_notes?: string | null;
          arrangement_type?: string | null;
          arranger_composer_id?: number | null;
          arranger_name?: string | null;
          arranger_performer_id?: number | null;
          catalog_display?: never;
          catalog_number?: string | null;
          catalog_sort_key?: string | null;
          catalog_system?: string | null;
          composer_id?: number;
          created_at?: string;
          curatorial_tags?: string[];
          description?: string | null;
          difficulty_grade?: string | null;
          duration_minutes?: number | null;
          ensemble_size_category?: string | null;
          external_ids?: Json;
          featured_instruments?: string[];
          form?: string | null;
          genre?: string;
          id?: never;
          imslp_synced_at?: string | null;
          imslp_url?: string | null;
          instrumentation?: string | null;
          is_arrangement?: boolean;
          is_popular?: boolean;
          key_signature?: string | null;
          mood_tags?: string[];
          movements_count?: number | null;
          multilingual_titles?: Json;
          musicbrainz_id?: string | null;
          nickname?: string | null;
          original_title?: string | null;
          original_work_id?: number | null;
          premiere_date?: string | null;
          premiere_location_text?: string | null;
          program_roles?: string[];
          recording_notes?: string | null;
          search_vector?: unknown;
          slug?: string | null;
          spotify_url?: string | null;
          title?: string;
          year_composed?: number | null;
          youtube_url?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "works_composer_id_fkey";
            columns: ["composer_id"];
            isOneToOne: false;
            referencedRelation: "composers";
            referencedColumns: ["id"];
          },
        ];
      };
      instruments: {
        Row: {
          abbreviation: string | null;
          created_at: string;
          family: string;
          id: number;
          name: string;
          slug: string;
          sort_order: number;
        };
        Insert: {
          abbreviation?: string | null;
          created_at?: string;
          family: string;
          id?: never;
          name: string;
          slug: string;
          sort_order?: number;
        };
        Update: {
          abbreviation?: string | null;
          created_at?: string;
          family?: string;
          id?: never;
          name?: string;
          slug?: string;
          sort_order?: number;
        };
        Relationships: [];
      };
      work_instrumentation: {
        Row: {
          chair_order: number;
          created_at: string;
          doubling_notes: string | null;
          id: number;
          instrument_id: number;
          quantity: number;
          role: string;
          work_id: number;
        };
        Insert: {
          chair_order?: number;
          created_at?: string;
          doubling_notes?: string | null;
          id?: never;
          instrument_id: number;
          quantity?: number;
          role?: string;
          work_id: number;
        };
        Update: {
          chair_order?: number;
          created_at?: string;
          doubling_notes?: string | null;
          id?: never;
          instrument_id?: number;
          quantity?: number;
          role?: string;
          work_id?: number;
        };
        Relationships: [
          {
            foreignKeyName: "work_instrumentation_work_id_fkey";
            columns: ["work_id"];
            isOneToOne: false;
            referencedRelation: "works";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_instrumentation_instrument_id_fkey";
            columns: ["instrument_id"];
            isOneToOne: false;
            referencedRelation: "instruments";
            referencedColumns: ["id"];
          },
        ];
      };
      work_landmarks: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: number;
          label: string;
          landmark_type: string;
          measure_number: number | null;
          movement_id: number | null;
          rehearsal_mark: string | null;
          sort_order: number;
          work_id: number;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id?: never;
          label: string;
          landmark_type?: string;
          measure_number?: number | null;
          movement_id?: number | null;
          rehearsal_mark?: string | null;
          sort_order?: number;
          work_id: number;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: never;
          label?: string;
          landmark_type?: string;
          measure_number?: number | null;
          movement_id?: number | null;
          rehearsal_mark?: string | null;
          sort_order?: number;
          work_id?: number;
        };
        Relationships: [];
      };
      recording_landmark_times: {
        Row: {
          created_at: string;
          id: number;
          landmark_id: number;
          recording_id: number;
          timestamp_seconds: number;
          updated_by: string | null;
        };
        Insert: {
          created_at?: string;
          id?: never;
          landmark_id: number;
          recording_id: number;
          timestamp_seconds: number;
          updated_by?: string | null;
        };
        Update: {
          created_at?: string;
          id?: never;
          landmark_id?: number;
          recording_id?: number;
          timestamp_seconds?: number;
          updated_by?: string | null;
        };
        Relationships: [];
      };
      score_file_landmarks: {
        Row: {
          created_at: string;
          id: number;
          landmark_id: number;
          page_number: number;
          score_file_id: number;
          updated_by: string | null;
          x_ratio: number;
          y_ratio: number;
        };
        Insert: {
          created_at?: string;
          id?: never;
          landmark_id: number;
          page_number: number;
          score_file_id: number;
          updated_by?: string | null;
          x_ratio?: number;
          y_ratio?: number;
        };
        Update: {
          created_at?: string;
          id?: never;
          landmark_id?: number;
          page_number?: number;
          score_file_id?: number;
          updated_by?: string | null;
          x_ratio?: number;
          y_ratio?: number;
        };
        Relationships: [];
      };
      work_recording_performers: {
        Row: {
          billing_role: string;
          created_at: string;
          display_order: number;
          id: number;
          performer_id: number;
          recording_id: number;
        };
        Insert: {
          billing_role?: string;
          created_at?: string;
          display_order?: number;
          id?: never;
          performer_id: number;
          recording_id: number;
        };
        Update: {
          billing_role?: string;
          created_at?: string;
          display_order?: number;
          id?: never;
          performer_id?: number;
          recording_id?: number;
        };
        Relationships: [
          {
            foreignKeyName: "work_recording_performers_recording_id_fkey";
            columns: ["recording_id"];
            isOneToOne: false;
            referencedRelation: "work_recordings";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_recording_performers_performer_id_fkey";
            columns: ["performer_id"];
            isOneToOne: false;
            referencedRelation: "performers";
            referencedColumns: ["id"];
          },
        ];
      };
      work_recordings: {
        Row: {
          apple_music_url: string | null;
          conductor: string | null;
          created_at: string;
          duration_seconds: number | null;
          id: number;
          is_reference: boolean;
          label: string | null;
          movement_timestamps: Json | null;
          notes: string | null;
          orchestra_or_ensemble: string | null;
          performers_text: string;
          recording_year: number | null;
          spotify_url: string | null;
          work_id: number;
          youtube_url: string | null;
        };
        Insert: {
          apple_music_url?: string | null;
          conductor?: string | null;
          created_at?: string;
          duration_seconds?: number | null;
          id?: never;
          is_reference?: boolean;
          label?: string | null;
          movement_timestamps?: Json | null;
          notes?: string | null;
          orchestra_or_ensemble?: string | null;
          performers_text: string;
          recording_year?: number | null;
          spotify_url?: string | null;
          work_id: number;
          youtube_url?: string | null;
        };
        Update: {
          apple_music_url?: string | null;
          conductor?: string | null;
          created_at?: string;
          duration_seconds?: number | null;
          id?: never;
          is_reference?: boolean;
          label?: string | null;
          movement_timestamps?: Json | null;
          notes?: string | null;
          orchestra_or_ensemble?: string | null;
          performers_text?: string;
          recording_year?: number | null;
          spotify_url?: string | null;
          work_id?: number;
          youtube_url?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "work_recordings_work_id_fkey";
            columns: ["work_id"];
            isOneToOne: false;
            referencedRelation: "works";
            referencedColumns: ["id"];
          },
        ];
      };
      music_terms: {
        Row: {
          category: string;
          created_at: string;
          full_description: string;
          id: number;
          language: string;
          pronunciation: string | null;
          related_slugs: string[];
          short_definition: string;
          slug: string;
          synonyms: string[];
          technique_tip: string | null;
          term: string;
          updated_at: string;
        };
        Insert: {
          category: string;
          created_at?: string;
          full_description: string;
          id?: never;
          language?: string;
          pronunciation?: string | null;
          related_slugs?: string[];
          short_definition: string;
          slug: string;
          synonyms?: string[];
          technique_tip?: string | null;
          term: string;
          updated_at?: string;
        };
        Update: {
          category?: string;
          created_at?: string;
          full_description?: string;
          id?: never;
          language?: string;
          pronunciation?: string | null;
          related_slugs?: string[];
          short_definition?: string;
          slug?: string;
          synonyms?: string[];
          technique_tip?: string | null;
          term?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      orchestral_excerpts: {
        Row: {
          audition_frequency: string | null;
          audition_tips: string | null;
          created_at: string;
          difficulty_level: string | null;
          form_analysis: string | null;
          id: number;
          instrument_id: number | null;
          is_featured: boolean;
          measure_range: string | null;
          movement_id: number | null;
          movement_label: string | null;
          musical_context: string | null;
          musicxml_content: string | null;
          score_image_url: string | null;
          slug: string;
          title: string;
          updated_at: string;
          work_id: number;
          youtube_clips: Json;
        };
        Insert: {
          audition_frequency?: string | null;
          audition_tips?: string | null;
          created_at?: string;
          difficulty_level?: string | null;
          form_analysis?: string | null;
          id?: never;
          instrument_id?: number | null;
          is_featured?: boolean;
          measure_range?: string | null;
          movement_id?: number | null;
          movement_label?: string | null;
          musical_context?: string | null;
          musicxml_content?: string | null;
          score_image_url?: string | null;
          slug: string;
          title: string;
          updated_at?: string;
          work_id: number;
          youtube_clips?: Json;
        };
        Update: {
          audition_frequency?: string | null;
          audition_tips?: string | null;
          created_at?: string;
          difficulty_level?: string | null;
          form_analysis?: string | null;
          id?: never;
          instrument_id?: number | null;
          is_featured?: boolean;
          measure_range?: string | null;
          movement_id?: number | null;
          movement_label?: string | null;
          musical_context?: string | null;
          musicxml_content?: string | null;
          score_image_url?: string | null;
          slug?: string;
          title?: string;
          updated_at?: string;
          work_id?: number;
          youtube_clips?: Json;
        };
        Relationships: [
          {
            foreignKeyName: "orchestral_excerpts_work_id_fkey";
            columns: ["work_id"];
            isOneToOne: false;
            referencedRelation: "works";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "orchestral_excerpts_instrument_id_fkey";
            columns: ["instrument_id"];
            isOneToOne: false;
            referencedRelation: "instruments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "orchestral_excerpts_movement_id_fkey";
            columns: ["movement_id"];
            isOneToOne: false;
            referencedRelation: "work_movements";
            referencedColumns: ["id"];
          },
        ];
      };
      excerpt_editions: {
        Row: {
          annotations: Json;
          created_at: string;
          custom_musicxml: string | null;
          custom_score_image_url: string | null;
          edition_type: string;
          editor_name: string;
          excerpt_id: number;
          id: number;
          notes: string | null;
          title: string;
          updated_at: string;
          user_id: string | null;
          visibility: string;
        };
        Insert: {
          annotations?: Json;
          created_at?: string;
          custom_musicxml?: string | null;
          custom_score_image_url?: string | null;
          edition_type?: string;
          editor_name?: string;
          excerpt_id: number;
          id?: never;
          notes?: string | null;
          title: string;
          updated_at?: string;
          user_id?: string | null;
          visibility?: string;
        };
        Update: {
          annotations?: Json;
          created_at?: string;
          custom_musicxml?: string | null;
          custom_score_image_url?: string | null;
          edition_type?: string;
          editor_name?: string;
          excerpt_id?: number;
          id?: never;
          notes?: string | null;
          title?: string;
          updated_at?: string;
          user_id?: string | null;
          visibility?: string;
        };
        Relationships: [
          {
            foreignKeyName: "excerpt_editions_excerpt_id_fkey";
            columns: ["excerpt_id"];
            isOneToOne: false;
            referencedRelation: "orchestral_excerpts";
            referencedColumns: ["id"];
          },
        ];
      };
      work_term_occurrences: {
        Row: {
          context_note: string | null;
          created_at: string;
          excerpt_id: number | null;
          id: number;
          measure_ref: string | null;
          movement_id: number | null;
          term_id: number;
          work_id: number;
        };
        Insert: {
          context_note?: string | null;
          created_at?: string;
          excerpt_id?: number | null;
          id?: never;
          measure_ref?: string | null;
          movement_id?: number | null;
          term_id: number;
          work_id: number;
        };
        Update: {
          context_note?: string | null;
          created_at?: string;
          excerpt_id?: number | null;
          id?: never;
          measure_ref?: string | null;
          movement_id?: number | null;
          term_id?: number;
          work_id?: number;
        };
        Relationships: [
          {
            foreignKeyName: "work_term_occurrences_term_id_fkey";
            columns: ["term_id"];
            isOneToOne: false;
            referencedRelation: "music_terms";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_term_occurrences_work_id_fkey";
            columns: ["work_id"];
            isOneToOne: false;
            referencedRelation: "works";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "work_term_occurrences_excerpt_id_fkey";
            columns: ["excerpt_id"];
            isOneToOne: false;
            referencedRelation: "orchestral_excerpts";
            referencedColumns: ["id"];
          },
        ];
      };
      user_fingering_profiles: {
        Row: {
          id: number;
          instrument_slug: string;
          samples_count: number;
          updated_at: string;
          user_id: string;
          weights: Json;
        };
        Insert: {
          id?: never;
          instrument_slug?: string;
          samples_count?: number;
          updated_at?: string;
          user_id: string;
          weights?: Json;
        };
        Update: {
          id?: never;
          instrument_slug?: string;
          samples_count?: number;
          updated_at?: string;
          user_id?: string;
          weights?: Json;
        };
        Relationships: [];
      };
      score_files: {
        Row: {
          id: number;
          work_id: number;
          source: string;
          imslp_file_id: string | null;
          imslp_filename: string | null;
          imslp_page_url: string | null;
          score_kind: string;
          part_name: string | null;
          instrument_group: string | null;
          publisher: string | null;
          editor: string | null;
          plate_number: string | null;
          edition_year: number | null;
          copyright_status: string | null;
          page_count: number | null;
          file_sha256: string | null;
          page_fingerprints: Json;
          is_verified: boolean;
          created_by_user_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: never;
          work_id: number;
          source?: string;
          imslp_file_id?: string | null;
          imslp_filename?: string | null;
          imslp_page_url?: string | null;
          score_kind?: string;
          part_name?: string | null;
          instrument_group?: string | null;
          publisher?: string | null;
          editor?: string | null;
          plate_number?: string | null;
          edition_year?: number | null;
          copyright_status?: string | null;
          page_count?: number | null;
          file_sha256?: string | null;
          page_fingerprints?: Json;
          is_verified?: boolean;
          created_by_user_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: never;
          work_id?: number;
          source?: string;
          imslp_file_id?: string | null;
          imslp_filename?: string | null;
          imslp_page_url?: string | null;
          score_kind?: string;
          part_name?: string | null;
          instrument_group?: string | null;
          publisher?: string | null;
          editor?: string | null;
          plate_number?: string | null;
          edition_year?: number | null;
          copyright_status?: string | null;
          page_count?: number | null;
          file_sha256?: string | null;
          page_fingerprints?: Json;
          is_verified?: boolean;
          created_by_user_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "score_files_work_id_fkey";
            columns: ["work_id"];
            isOneToOne: false;
            referencedRelation: "works";
            referencedColumns: ["id"];
          },
        ];
      };
      score_ensembles: {
        Row: {
          id: number;
          name: string;
          ensemble_type: string;
          invite_code: string;
          created_by_user_id: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: never;
          name: string;
          ensemble_type?: string;
          invite_code?: string;
          created_by_user_id: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: never;
          name?: string;
          ensemble_type?: string;
          invite_code?: string;
          created_by_user_id?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      score_ensemble_members: {
        Row: {
          id: number;
          ensemble_id: number;
          user_id: string;
          role: string;
          instrument_label: string | null;
          joined_at: string;
        };
        Insert: {
          id?: never;
          ensemble_id: number;
          user_id: string;
          role?: string;
          instrument_label?: string | null;
          joined_at?: string;
        };
        Update: {
          id?: never;
          ensemble_id?: number;
          user_id?: string;
          role?: string;
          instrument_label?: string | null;
          joined_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "score_ensemble_members_ensemble_id_fkey";
            columns: ["ensemble_id"];
            isOneToOne: false;
            referencedRelation: "score_ensembles";
            referencedColumns: ["id"];
          },
        ];
      };
      score_layers: {
        Row: {
          id: number;
          score_file_id: number;
          work_id: number;
          owner_user_id: string | null;
          author_name: string;
          author_role: string | null;
          title: string;
          description: string | null;
          layer_type: string;
          instrument: string | null;
          tradition_tag: string | null;
          visibility: string;
          ensemble_id: number | null;
          share_code: string | null;
          parent_layer_id: number | null;
          version: number;
          page_count_annotated: number;
          mark_count: number;
          upvotes: number;
          fork_count: number;
          is_locked: boolean;
          coordinate_space: string;
          /** One colour for the whole layer (#rrggbb); null = as drawn */
          color: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: never;
          score_file_id: number;
          work_id: number;
          owner_user_id?: string | null;
          author_name: string;
          author_role?: string | null;
          title: string;
          description?: string | null;
          layer_type?: string;
          instrument?: string | null;
          tradition_tag?: string | null;
          visibility?: string;
          ensemble_id?: number | null;
          share_code?: string | null;
          parent_layer_id?: number | null;
          version?: number;
          page_count_annotated?: number;
          mark_count?: number;
          upvotes?: number;
          fork_count?: number;
          is_locked?: boolean;
          coordinate_space?: string;
          color?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: never;
          score_file_id?: number;
          work_id?: number;
          owner_user_id?: string | null;
          author_name?: string;
          author_role?: string | null;
          title?: string;
          description?: string | null;
          layer_type?: string;
          instrument?: string | null;
          tradition_tag?: string | null;
          visibility?: string;
          ensemble_id?: number | null;
          share_code?: string | null;
          parent_layer_id?: number | null;
          version?: number;
          page_count_annotated?: number;
          mark_count?: number;
          upvotes?: number;
          fork_count?: number;
          is_locked?: boolean;
          coordinate_space?: string;
          color?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "score_layers_score_file_id_fkey";
            columns: ["score_file_id"];
            isOneToOne: false;
            referencedRelation: "score_files";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "score_layers_work_id_fkey";
            columns: ["work_id"];
            isOneToOne: false;
            referencedRelation: "works";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "score_layers_ensemble_id_fkey";
            columns: ["ensemble_id"];
            isOneToOne: false;
            referencedRelation: "score_ensembles";
            referencedColumns: ["id"];
          },
        ];
      };
      score_layer_pages: {
        Row: {
          id: number;
          layer_id: number;
          page_number: number;
          page_revision: number;
          marks: Json;
          strokes: Json;
          mark_count: number;
          updated_at: string;
        };
        Insert: {
          id?: never;
          layer_id: number;
          page_number: number;
          page_revision?: number;
          marks?: Json;
          strokes?: Json;
          mark_count?: number;
          updated_at?: string;
        };
        Update: {
          id?: never;
          layer_id?: number;
          page_number?: number;
          page_revision?: number;
          marks?: Json;
          strokes?: Json;
          mark_count?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "score_layer_pages_layer_id_fkey";
            columns: ["layer_id"];
            isOneToOne: false;
            referencedRelation: "score_layers";
            referencedColumns: ["id"];
          },
        ];
      };
      score_editions: {
        Row: {
          id: number;
          score_file_id: number;
          work_id: number;
          owner_user_id: string | null;
          author_name: string;
          title: string;
          description: string | null;
          instrument: string | null;
          visibility: string;
          ensemble_id: number | null;
          share_code: string | null;
          upvotes: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: never;
          score_file_id: number;
          work_id: number;
          owner_user_id?: string | null;
          author_name: string;
          title: string;
          description?: string | null;
          instrument?: string | null;
          visibility?: string;
          ensemble_id?: number | null;
          share_code?: string | null;
          upvotes?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: never;
          score_file_id?: number;
          work_id?: number;
          owner_user_id?: string | null;
          author_name?: string;
          title?: string;
          description?: string | null;
          instrument?: string | null;
          visibility?: string;
          ensemble_id?: number | null;
          share_code?: string | null;
          upvotes?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "score_editions_score_file_id_fkey";
            columns: ["score_file_id"];
            isOneToOne: false;
            referencedRelation: "score_files";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "score_editions_work_id_fkey";
            columns: ["work_id"];
            isOneToOne: false;
            referencedRelation: "works";
            referencedColumns: ["id"];
          },
        ];
      };
      score_edition_layers: {
        Row: {
          edition_id: number;
          layer_id: number;
          display_order: number;
          default_visible: boolean;
          color_override: string | null;
        };
        Insert: {
          edition_id: number;
          layer_id: number;
          display_order?: number;
          default_visible?: boolean;
          color_override?: string | null;
        };
        Update: {
          edition_id: number;
          layer_id: number;
          display_order?: number;
          default_visible?: boolean;
          color_override?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "score_edition_layers_edition_id_fkey";
            columns: ["edition_id"];
            isOneToOne: false;
            referencedRelation: "score_editions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "score_edition_layers_layer_id_fkey";
            columns: ["layer_id"];
            isOneToOne: false;
            referencedRelation: "score_layers";
            referencedColumns: ["id"];
          },
        ];
      };
      score_layer_votes: {
        Row: {
          layer_id: number;
          user_id: string;
          created_at: string;
        };
        Insert: {
          layer_id: number;
          user_id: string;
          created_at?: string;
        };
        Update: {
          layer_id: number;
          user_id: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "score_layer_votes_layer_id_fkey";
            columns: ["layer_id"];
            isOneToOne: false;
            referencedRelation: "score_layers";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      get_explore_aggregates: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      submit_catalog_suggestion: {
        Args: { payload: Json };
        Returns: Json;
      };
      merge_works: {
        Args: {
          p_winner_id: number;
          p_loser_id: number;
          p_preferred_title?: string;
        };
        Returns: Json;
      };
      get_shared_score_layer: {
        Args: { p_share_code: string };
        Returns: Json;
      };
      fork_score_layer: {
        Args: {
          p_source_layer_id: number;
          p_title?: string;
          p_author_name?: string;
          p_visibility?: string;
        };
        Returns: number;
      };
      toggle_score_layer_vote: {
        Args: { p_layer_id: number };
        Returns: Json;
      };
      join_score_ensemble: {
        Args: {
          p_invite_code: string;
          p_instrument_label?: string;
        };
        Returns: Json;
      };
      search_catalog: {
        Args: {
          era_filter?: string;
          genre_filter?: string;
          max_results?: number;
          query_text: string;
        };
        Returns: {
          avatar_url: string | null;
          catalog_display: string | null;
          composer_id: number;
          composer_name: string;
          composer_slug: string;
          era: string;
          genre: string | null;
          id: number;
          result_type: string;
          score: number;
          slug: string;
          subtitle: string | null;
          title: string;
          year_value: number | null;
        }[];
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

export type Composer = Database["public"]["Tables"]["composers"]["Row"];
export type Work = Database["public"]["Tables"]["works"]["Row"];
export type WorkMovement =
  Database["public"]["Tables"]["work_movements"]["Row"];
export type Instrument = Database["public"]["Tables"]["instruments"]["Row"];
export type WorkInstrumentation =
  Database["public"]["Tables"]["work_instrumentation"]["Row"];
export type WorkInstrumentationWithInstrument = WorkInstrumentation & {
  instruments: Instrument | null;
};
export type WorkLandmark =
  Database["public"]["Tables"]["work_landmarks"]["Row"];
export type RecordingLandmarkTime =
  Database["public"]["Tables"]["recording_landmark_times"]["Row"];
export type ScoreFileLandmark =
  Database["public"]["Tables"]["score_file_landmarks"]["Row"];
export type WorkRecordingPerformer =
  Database["public"]["Tables"]["work_recording_performers"]["Row"];
export type WorkRecording =
  Database["public"]["Tables"]["work_recordings"]["Row"];
export type MusicTerm = Database["public"]["Tables"]["music_terms"]["Row"];
export type OrchestralExcerpt =
  Database["public"]["Tables"]["orchestral_excerpts"]["Row"];
export type ExcerptEdition =
  Database["public"]["Tables"]["excerpt_editions"]["Row"];
export type WorkTermOccurrence =
  Database["public"]["Tables"]["work_term_occurrences"]["Row"];
export type UserFingeringProfile =
  Database["public"]["Tables"]["user_fingering_profiles"]["Row"];
export type ComposerRelation =
  Database["public"]["Tables"]["composer_relations"]["Row"];
export type SiteSettings =
  Database["public"]["Tables"]["site_settings"]["Row"];
export type UserProfile =
  Database["public"]["Tables"]["user_profiles"]["Row"];
export type UserRepertoire =
  Database["public"]["Tables"]["user_repertoire"]["Row"];
export type PracticeSession =
  Database["public"]["Tables"]["practice_sessions"]["Row"];
export type RecitalProgram =
  Database["public"]["Tables"]["recital_programs"]["Row"];
export type RecitalProgramItem =
  Database["public"]["Tables"]["recital_program_items"]["Row"];
export type SearchCatalogResult =
  Database["public"]["Functions"]["search_catalog"]["Returns"][number];

export type ComposerWithWorkCount = Composer & {
  works: { count: number }[];
};

export type WorkWithComposer = Work & {
  composers: Pick<
    Composer,
    "id" | "name" | "slug" | "era" | "nationality" | "avatar_url"
  > &
    Partial<Pick<Composer, "gender" | "is_underrepresented" | "birth_year" | "death_year">> | null;
};

export type Venue = Database["public"]["Tables"]["venues"]["Row"];
export type Performer = Database["public"]["Tables"]["performers"]["Row"];
export type ConcertEvent = Database["public"]["Tables"]["concert_events"]["Row"];
export type ConcertEventPerformer =
  Database["public"]["Tables"]["concert_event_performers"]["Row"];
export type ConcertEventWork =
  Database["public"]["Tables"]["concert_event_works"]["Row"];
export type CatalogSuggestion =
  Database["public"]["Tables"]["catalog_suggestions"]["Row"];
export type StageEntityProposal =
  Database["public"]["Tables"]["stage_entity_proposals"]["Row"];
export type ConcertEventProposal =
  Database["public"]["Tables"]["concert_event_proposals"]["Row"];
export type OperaDetails = Database["public"]["Tables"]["opera_details"]["Row"];
export type OperaRole = Database["public"]["Tables"]["opera_roles"]["Row"];
export type OperaNumber = Database["public"]["Tables"]["opera_numbers"]["Row"];
export type ScoreFile = Database["public"]["Tables"]["score_files"]["Row"];
export type ScoreEnsemble = Database["public"]["Tables"]["score_ensembles"]["Row"];
export type ScoreEnsembleMember =
  Database["public"]["Tables"]["score_ensemble_members"]["Row"];
export type ScoreLayer = Database["public"]["Tables"]["score_layers"]["Row"];
export type ScoreLayerPage =
  Database["public"]["Tables"]["score_layer_pages"]["Row"];
export type ScoreEdition = Database["public"]["Tables"]["score_editions"]["Row"];
export type ScoreEditionLayer =
  Database["public"]["Tables"]["score_edition_layers"]["Row"];
export interface MovementFormSection {
  label: string;
  measures?: string | null;
  key?: string | null;
  rehearsal_mark?: string | null;
  summary: string;
}

export interface MovementAnalysisSource {
  title: string;
  url?: string | null;
}

export type MovementEditSuggestion =
  Database["public"]["Tables"]["movement_edit_suggestions"]["Row"];
export type RecordingReflection =
  Database["public"]["Tables"]["recording_reflections"]["Row"];
export type ReflectionLike =
  Database["public"]["Tables"]["reflection_likes"]["Row"];

export type ReflectionCategory =
  | "listening"
  | "musicology"
  | "performance"
  | "question";

export interface EnrichedReflection extends RecordingReflection {
  author: {
    user_id: string;
    display_name: string;
    handle: string | null;
    role: string | null;
    primary_instruments: string[];
    avatar_url?: string | null;
  };
  recording_summary: {
    id: number;
    performers_text: string;
    conductor: string | null;
    orchestra_or_ensemble: string | null;
    recording_year: number | null;
    youtube_url: string | null;
  } | null;
  movement_summary: {
    id: number;
    movement_number: number;
    label: string | null;
    title: string;
  } | null;
  work_summary: {
    id: number;
    slug: string | null;
    title: string;
    composer_name: string | null;
  } | null;
  like_count: number;
  liked_by_me: boolean;
  replies?: EnrichedReflection[];
}

export interface ActSynopsisItem {
  act_label: string;
  title?: string;
  setting?: string;
  summary: string;
}
