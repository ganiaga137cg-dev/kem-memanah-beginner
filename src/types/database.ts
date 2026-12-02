export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      audit_logs: {
        Row: {
          id: number
          table_name: string
          record_id: string
          camp_id: string | null
          action: string
          actor_id: string | null
          changed_fields: string[]
          occurred_at: string
        }
        Insert: {
          id?: number
          table_name: string
          record_id: string
          camp_id?: string | null
          action: string
          actor_id?: string | null
          changed_fields?: string[]
          occurred_at?: string
        }
        Update: {
          id?: number
          table_name?: string
          record_id?: string
          camp_id?: string | null
          action?: string
          actor_id?: string | null
          changed_fields?: string[]
          occurred_at?: string
        }
        Relationships: []
      }
      attendance: {
        Row: {
          attendance_status: string
          camp_id: string
          created_at: string
          id: string
          marked_at: string
          marked_by: string | null
          participant_id: string
          remarks: string | null
          session_id: string
        }
        ComputedFields: never
        Insert: {
          attendance_status: string
          camp_id: string
          created_at?: string
          id?: string
          marked_at?: string
          marked_by?: string | null
          participant_id: string
          remarks?: string | null
          session_id: string
        }
        Update: {
          attendance_status?: string
          camp_id?: string
          created_at?: string
          id?: string
          marked_at?: string
          marked_by?: string | null
          participant_id?: string
          remarks?: string | null
          session_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "attendance_camp_participant_fk"
            columns: ["camp_id", "participant_id"]
            isOneToOne: false
            referencedRelation: "camp_participants"
            referencedColumns: ["camp_id", "participant_id"]
          },
          {
            foreignKeyName: "attendance_marked_by_fkey"
            columns: ["marked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "attendance_session_camp_fk"
            columns: ["session_id", "camp_id"]
            isOneToOne: false
            referencedRelation: "training_sessions"
            referencedColumns: ["id", "camp_id"]
          },
        ]
      }
      camp_announcements: {
        Row: {
          id: string
          camp_id: string
          title: string
          message: string
          category: string
          publish_at: string
          expires_at: string | null
          is_published: boolean
          created_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          camp_id: string
          title: string
          message: string
          category?: string
          publish_at?: string
          expires_at?: string | null
          is_published?: boolean
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          camp_id?: string
          title?: string
          message?: string
          category?: string
          publish_at?: string
          expires_at?: string | null
          is_published?: boolean
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "camp_announcements_camp_id_fkey"
            columns: ["camp_id"]
            isOneToOne: false
            referencedRelation: "camps"
            referencedColumns: ["id"]
          },
        ]
      }
      camp_checkin_config: {
        Row: {
          camp_id: string
          center_lat: number
          center_lng: number
          coordinate_note: string | null
          max_accuracy_m: number
          radius_m: number
          timezone: string
          updated_at: string
          window_after_minutes: number
          window_before_minutes: number
        }
        ComputedFields: never
        Insert: {
          camp_id: string
          center_lat: number
          center_lng: number
          coordinate_note?: string | null
          max_accuracy_m?: number
          radius_m?: number
          timezone?: string
          updated_at?: string
          window_after_minutes?: number
          window_before_minutes?: number
        }
        Update: {
          camp_id?: string
          center_lat?: number
          center_lng?: number
          coordinate_note?: string | null
          max_accuracy_m?: number
          radius_m?: number
          timezone?: string
          updated_at?: string
          window_after_minutes?: number
          window_before_minutes?: number
        }
        Relationships: [
          {
            foreignKeyName: "camp_checkin_config_camp_id_fkey"
            columns: ["camp_id"]
            isOneToOne: true
            referencedRelation: "camps"
            referencedColumns: ["id"]
          },
        ]
      }
      camp_merit_rules: {
        Row: {
          arrows_below_points: number
          arrows_target_points: number
          camp_id: string
          daily_arrow_target: number
          late_penalty: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          arrows_below_points?: number
          arrows_target_points?: number
          camp_id: string
          daily_arrow_target?: number
          late_penalty?: number
          updated_at?: string
        }
        Update: {
          arrows_below_points?: number
          arrows_target_points?: number
          camp_id?: string
          daily_arrow_target?: number
          late_penalty?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "camp_merit_rules_camp_id_fkey"
            columns: ["camp_id"]
            isOneToOne: true
            referencedRelation: "camps"
            referencedColumns: ["id"]
          },
        ]
      }
      camp_participants: {
        Row: {
          camp_id: string
          created_at: string
          created_by: string | null
          id: string
          notes: string | null
          participant_id: string
          registered_at: string
          registration_status: string
        }
        ComputedFields: never
        Insert: {
          camp_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          participant_id: string
          registered_at?: string
          registration_status?: string
        }
        Update: {
          camp_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          notes?: string | null
          participant_id?: string
          registered_at?: string
          registration_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "camp_participants_camp_id_fkey"
            columns: ["camp_id"]
            isOneToOne: false
            referencedRelation: "camps"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "camp_participants_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "camp_participants_participant_id_fkey"
            columns: ["participant_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["id"]
          },
        ]
      }
      camp_program_items: {
        Row: {
          activity_category: string
          activity_details: string | null
          activity_title: string
          camp_id: string
          created_at: string
          display_order: number
          end_time: string | null
          id: string
          is_parallel: boolean
          program_date: string
          start_time: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          activity_category?: string
          activity_details?: string | null
          activity_title: string
          camp_id: string
          created_at?: string
          display_order: number
          end_time?: string | null
          id?: string
          is_parallel?: boolean
          program_date: string
          start_time?: string | null
          updated_at?: string
        }
        Update: {
          activity_category?: string
          activity_details?: string | null
          activity_title?: string
          camp_id?: string
          created_at?: string
          display_order?: number
          end_time?: string | null
          id?: string
          is_parallel?: boolean
          program_date?: string
          start_time?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "camp_program_items_camp_id_fkey"
            columns: ["camp_id"]
            isOneToOne: false
            referencedRelation: "camps"
            referencedColumns: ["id"]
          },
        ]
      }
      camps: {
        Row: {
          camp_code: string | null
          camp_name: string
          created_at: string
          created_by: string | null
          end_date: string | null
          id: string
          location: string | null
          notes: string | null
          start_date: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          camp_code?: string | null
          camp_name: string
          created_at?: string
          created_by?: string | null
          end_date?: string | null
          id?: string
          location?: string | null
          notes?: string | null
          start_date: string
          status?: string
          updated_at?: string
        }
        Update: {
          camp_code?: string | null
          camp_name?: string
          created_at?: string
          created_by?: string | null
          end_date?: string | null
          id?: string
          location?: string | null
          notes?: string | null
          start_date?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "camps_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      er_matches: {
        Row: {
          camp_id: string
          created_at: string
          created_by: string | null
          id: string
          match_number: number
          notes: string | null
          participant_a_id: string
          participant_b_id: string | null
          scheduled_at: string | null
          score_a: number | null
          score_b: number | null
          stage_name: string
          status: string
          updated_at: string
          venue: string | null
          winner_participant_id: string | null
        }
        ComputedFields: never
        Insert: {
          camp_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          match_number: number
          notes?: string | null
          participant_a_id: string
          participant_b_id?: string | null
          scheduled_at?: string | null
          score_a?: number | null
          score_b?: number | null
          stage_name: string
          status?: string
          updated_at?: string
          venue?: string | null
          winner_participant_id?: string | null
        }
        Update: {
          camp_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          match_number?: number
          notes?: string | null
          participant_a_id?: string
          participant_b_id?: string | null
          scheduled_at?: string | null
          score_a?: number | null
          score_b?: number | null
          stage_name?: string
          status?: string
          updated_at?: string
          venue?: string | null
          winner_participant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "er_match_participant_a_fk"
            columns: ["camp_id", "participant_a_id"]
            isOneToOne: false
            referencedRelation: "camp_participants"
            referencedColumns: ["camp_id", "participant_id"]
          },
          {
            foreignKeyName: "er_match_participant_b_fk"
            columns: ["camp_id", "participant_b_id"]
            isOneToOne: false
            referencedRelation: "camp_participants"
            referencedColumns: ["camp_id", "participant_id"]
          },
          {
            foreignKeyName: "er_match_winner_fk"
            columns: ["camp_id", "winner_participant_id"]
            isOneToOne: false
            referencedRelation: "camp_participants"
            referencedColumns: ["camp_id", "participant_id"]
          },
          {
            foreignKeyName: "er_matches_camp_id_fkey"
            columns: ["camp_id"]
            isOneToOne: false
            referencedRelation: "camps"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "er_matches_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      er_match_ends: {
        Row: {
          arrow_scores_a: Json
          arrow_scores_b: Json
          created_at: string
          created_by: string | null
          end_number: number
          id: string
          is_shoot_off: boolean
          match_id: string
          set_points_a: number
          set_points_b: number
          shoot_off_distance_a_mm: number | null
          shoot_off_distance_b_mm: number | null
          total_score_a: number
          total_score_b: number
          updated_at: string
          winner_side: string
        }
        Insert: {
          arrow_scores_a: Json
          arrow_scores_b: Json
          created_at?: string
          created_by?: string | null
          end_number: number
          id?: string
          is_shoot_off?: boolean
          match_id: string
          set_points_a?: number
          set_points_b?: number
          shoot_off_distance_a_mm?: number | null
          shoot_off_distance_b_mm?: number | null
          total_score_a?: number
          total_score_b?: number
          updated_at?: string
          winner_side?: string
        }
        Update: {
          arrow_scores_a?: Json
          arrow_scores_b?: Json
          created_at?: string
          created_by?: string | null
          end_number?: number
          id?: string
          is_shoot_off?: boolean
          match_id?: string
          set_points_a?: number
          set_points_b?: number
          shoot_off_distance_a_mm?: number | null
          shoot_off_distance_b_mm?: number | null
          total_score_a?: number
          total_score_b?: number
          updated_at?: string
          winner_side?: string
        }
        Relationships: [
          {
            foreignKeyName: "er_match_ends_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "er_match_ends_match_id_fkey"
            columns: ["match_id"]
            isOneToOne: false
            referencedRelation: "er_matches"
            referencedColumns: ["id"]
          },
        ]
      }
      participant_daily_arrow_counts: {
        Row: {
          camp_id: string
          coach_note: string | null
          created_at: string
          id: string
          participant_id: string
          participant_note: string | null
          record_date: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          submitted_at: string
          total_arrows: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          camp_id: string
          coach_note?: string | null
          created_at?: string
          id?: string
          participant_id: string
          participant_note?: string | null
          record_date: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          submitted_at?: string
          total_arrows: number
          updated_at?: string
        }
        Update: {
          camp_id?: string
          coach_note?: string | null
          created_at?: string
          id?: string
          participant_id?: string
          participant_note?: string | null
          record_date?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          submitted_at?: string
          total_arrows?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_arrows_camp_participant_fk"
            columns: ["camp_id", "participant_id"]
            isOneToOne: false
            referencedRelation: "camp_participants"
            referencedColumns: ["camp_id", "participant_id"]
          },
          {
            foreignKeyName: "participant_daily_arrow_counts_camp_id_fkey"
            columns: ["camp_id"]
            isOneToOne: false
            referencedRelation: "camps"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "participant_daily_arrow_counts_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      participant_merit_ledger: {
        Row: {
          camp_id: string
          created_at: string
          created_by: string | null
          event_type: string
          id: string
          note: string | null
          participant_id: string
          points: number
          source_key: string
        }
        ComputedFields: never
        Insert: {
          camp_id: string
          created_at?: string
          created_by?: string | null
          event_type: string
          id?: string
          note?: string | null
          participant_id: string
          points: number
          source_key: string
        }
        Update: {
          camp_id?: string
          created_at?: string
          created_by?: string | null
          event_type?: string
          id?: string
          note?: string | null
          participant_id?: string
          points?: number
          source_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "merit_camp_participant_fk"
            columns: ["camp_id", "participant_id"]
            isOneToOne: false
            referencedRelation: "camp_participants"
            referencedColumns: ["camp_id", "participant_id"]
          },
          {
            foreignKeyName: "participant_merit_ledger_camp_id_fkey"
            columns: ["camp_id"]
            isOneToOne: false
            referencedRelation: "camps"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "participant_merit_ledger_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      participant_coach_assessments: {
        Row: {
          id: string; camp_id: string; participant_id: string; assessment_date: string;
          stance_score: number; posture_score: number; anchor_score: number; release_score: number;
          grouping_score: number; consistency_score: number; discipline_score: number;
          commitment_score: number; development_score: number; overall_score: number;
          coach_comment: string | null; merit_points: number; status: string;
          coach_id: string | null; created_at: string;
        }
        Insert: {
          id?: string; camp_id: string; participant_id: string; assessment_date?: string;
          stance_score: number; posture_score: number; anchor_score: number; release_score: number;
          grouping_score: number; consistency_score: number; discipline_score: number;
          commitment_score: number; development_score: number; coach_comment?: string | null;
          merit_points?: number; status?: string; coach_id?: string | null; created_at?: string;
        }
        Update: {
          assessment_date?: string; stance_score?: number; posture_score?: number; anchor_score?: number;
          release_score?: number; grouping_score?: number; consistency_score?: number;
          discipline_score?: number; commitment_score?: number; development_score?: number;
          coach_comment?: string | null; merit_points?: number; status?: string; coach_id?: string | null;
        }
        Relationships: [
          { foreignKeyName: "coach_assessment_camp_participant_fk"; columns: ["camp_id","participant_id"]; isOneToOne: false; referencedRelation: "camp_participants"; referencedColumns: ["camp_id","participant_id"] },
          { foreignKeyName: "participant_coach_assessments_camp_id_fkey"; columns: ["camp_id"]; isOneToOne: false; referencedRelation: "camps"; referencedColumns: ["id"] },
          { foreignKeyName: "participant_coach_assessments_coach_id_fkey"; columns: ["coach_id"]; isOneToOne: false; referencedRelation: "profiles"; referencedColumns: ["id"] }
        ]
      }
      participant_jogging_records: {
        Row: {
          id: string
          camp_id: string
          participant_id: string
          record_date: string
          distance_km: number
          duration_seconds: number
          pace_seconds_per_km: number
          participant_note: string | null
          coach_note: string | null
          status: string
          reviewed_by: string | null
          reviewed_at: string | null
          merit_points: number
          personal_best: boolean
          created_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          camp_id: string
          participant_id: string
          record_date: string
          distance_km: number
          duration_seconds: number
          participant_note?: string | null
          coach_note?: string | null
          status?: string
          reviewed_by?: string | null
          reviewed_at?: string | null
          merit_points?: number
          personal_best?: boolean
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          camp_id?: string
          participant_id?: string
          record_date?: string
          distance_km?: number
          duration_seconds?: number
          participant_note?: string | null
          coach_note?: string | null
          status?: string
          reviewed_by?: string | null
          reviewed_at?: string | null
          merit_points?: number
          personal_best?: boolean
          created_by?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "jogging_camp_participant_fk"
            columns: ["camp_id", "participant_id"]
            isOneToOne: false
            referencedRelation: "camp_participants"
            referencedColumns: ["camp_id", "participant_id"]
          },
          {
            foreignKeyName: "participant_jogging_records_camp_id_fkey"
            columns: ["camp_id"]
            isOneToOne: false
            referencedRelation: "camps"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "participant_jogging_records_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          }
        ]
      }
      participant_qr_tokens: {
        Row: {
          camp_id: string
          id: string
          issued_at: string
          issued_by: string | null
          participant_id: string
          revoked_at: string | null
          token_hash: string
        }
        ComputedFields: never
        Insert: {
          camp_id: string
          id?: string
          issued_at?: string
          issued_by?: string | null
          participant_id: string
          revoked_at?: string | null
          token_hash: string
        }
        Update: {
          camp_id?: string
          id?: string
          issued_at?: string
          issued_by?: string | null
          participant_id?: string
          revoked_at?: string | null
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "participant_qr_tokens_camp_id_fkey"
            columns: ["camp_id"]
            isOneToOne: false
            referencedRelation: "camps"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "participant_qr_tokens_issued_by_fkey"
            columns: ["issued_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "participant_qr_tokens_participant_id_fkey"
            columns: ["participant_id"]
            isOneToOne: false
            referencedRelation: "participants"
            referencedColumns: ["id"]
          },
        ]
      }
      participants: {
        Row: {
          age_years: number | null
          birth_date: string | null
          contact_phone: string | null
          created_at: string
          created_by: string | null
          experience_level: string | null
          full_name: string
          gender: string | null
          guardian_name: string | null
          guardian_phone: string | null
          health_notes: string | null
          id: string
          meal_fee_per_day: number
          meal_required: boolean
          notes: string | null
          nickname: string | null
          participant_code: string
          photo_path: string | null
          previous_coach: string | null
          school_level: string | null
          school_name: string | null
          shirt_size: string | null
          shooting_distance_note: string | null
          shooting_distances: string[]
          special_case: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          age_years?: number | null
          birth_date?: string | null
          contact_phone?: string | null
          created_at?: string
          created_by?: string | null
          experience_level?: string | null
          full_name: string
          gender?: string | null
          guardian_name?: string | null
          guardian_phone?: string | null
          health_notes?: string | null
          id?: string
          meal_fee_per_day?: number
          meal_required?: boolean
          notes?: string | null
          nickname?: string | null
          participant_code?: string
          photo_path?: string | null
          previous_coach?: string | null
          school_level?: string | null
          school_name?: string | null
          shirt_size?: string | null
          shooting_distance_note?: string | null
          shooting_distances?: string[]
          special_case?: boolean
          updated_at?: string
        }
        Update: {
          age_years?: number | null
          birth_date?: string | null
          contact_phone?: string | null
          created_at?: string
          created_by?: string | null
          experience_level?: string | null
          full_name?: string
          gender?: string | null
          guardian_name?: string | null
          guardian_phone?: string | null
          health_notes?: string | null
          id?: string
          meal_fee_per_day?: number
          meal_required?: boolean
          notes?: string | null
          nickname?: string | null
          participant_code?: string
          photo_path?: string | null
          previous_coach?: string | null
          school_level?: string | null
          school_name?: string | null
          shirt_size?: string | null
          shooting_distance_note?: string | null
          shooting_distances?: string[]
          special_case?: boolean
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "participants_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          access_enabled: boolean
          created_at: string
          display_name: string
          id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          access_enabled?: boolean
          created_at?: string
          display_name?: string
          id: string
          updated_at?: string
        }
        Update: {
          access_enabled?: boolean
          created_at?: string
          display_name?: string
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      scoring_ends: {
        Row: {
          arrow_scores: NonNullable<Json>
          camp_id: string
          created_at: string
          created_by: string | null
          distance_m: number
          end_number: number
          id: string
          participant_id: string
          remarks: string | null
          session_id: string
          set_number: number
          total_score: number
          updated_at: string
          verified_at: string | null
          verified_by: string | null
        }
        ComputedFields: never
        Insert: {
          arrow_scores: NonNullable<Json>
          camp_id: string
          created_at?: string
          created_by?: string | null
          distance_m: number
          end_number?: number
          id?: string
          participant_id: string
          remarks?: string | null
          session_id: string
          set_number?: number
          total_score?: number
          updated_at?: string
          verified_at?: string | null
          verified_by?: string | null
        }
        Update: {
          arrow_scores?: NonNullable<Json>
          camp_id?: string
          created_at?: string
          created_by?: string | null
          distance_m?: number
          end_number?: number
          id?: string
          participant_id?: string
          remarks?: string | null
          session_id?: string
          set_number?: number
          total_score?: number
          updated_at?: string
          verified_at?: string | null
          verified_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "scoring_end_camp_participant_fk"
            columns: ["camp_id", "participant_id"]
            isOneToOne: false
            referencedRelation: "camp_participants"
            referencedColumns: ["camp_id", "participant_id"]
          },
          {
            foreignKeyName: "scoring_end_session_camp_fk"
            columns: ["session_id", "camp_id"]
            isOneToOne: false
            referencedRelation: "training_sessions"
            referencedColumns: ["id", "camp_id"]
          },
          {
            foreignKeyName: "scoring_ends_camp_id_fkey"
            columns: ["camp_id"]
            isOneToOne: false
            referencedRelation: "camps"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scoring_ends_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "scoring_ends_verified_by_fkey"
            columns: ["verified_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      training_sessions: {
        Row: {
          camp_id: string
          created_at: string
          created_by: string | null
          end_time: string | null
          id: string
          notes: string | null
          session_date: string
          session_title: string
          session_type: string
          start_time: string | null
          status: string
          venue: string | null
        }
        ComputedFields: never
        Insert: {
          camp_id: string
          created_at?: string
          created_by?: string | null
          end_time?: string | null
          id?: string
          notes?: string | null
          session_date: string
          session_title: string
          session_type?: string
          start_time?: string | null
          status?: string
          venue?: string | null
        }
        Update: {
          camp_id?: string
          created_at?: string
          created_by?: string | null
          end_time?: string | null
          id?: string
          notes?: string | null
          session_date?: string
          session_title?: string
          session_type?: string
          start_time?: string | null
          status?: string
          venue?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "training_sessions_camp_id_fkey"
            columns: ["camp_id"]
            isOneToOne: false
            referencedRelation: "camps"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "training_sessions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      camp_participant_rankings: {
        Row: {
          camp_id: string
          participant_id: string
          participant_code: string
          full_name: string
          gender: string | null
          merit_points: number
          verified_end_count: number
          verified_arrow_count: number
          verified_score_total: number
          average_arrow_score: number | null
          er_matches_played: number
          er_wins: number
          er_win_rate: number | null
          er_set_points: number
          rank_position: number | null
        }
        Relationships: []
      }
    }
    Functions: {
      [_ in never]: never
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
