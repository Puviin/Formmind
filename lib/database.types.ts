// Database types for Supabase
export interface Database {
  public: {
    Tables: {
      documents: {
        Row: {
          id: string;
          filename: string;
          file_path: string;
          file_url: string;
          file_size: number;
          file_type: string;
          upload_date: string;
          metadata: Record<string, unknown>;
        };
        Insert: {
          id?: string;
          filename: string;
          file_path: string;
          file_url: string;
          file_size: number;
          file_type: string;
          upload_date?: string;
          metadata?: Record<string, unknown>;
        };
        Update: {
          id?: string;
          filename?: string;
          file_path?: string;
          file_url?: string;
          file_size?: number;
          file_type?: string;
          upload_date?: string;
          metadata?: Record<string, unknown>;
        };
      };
      questions: {
        Row: {
          id: string;
          canonical_text: string;
          embedding: number[] | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          canonical_text: string;
          embedding?: number[] | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          canonical_text?: string;
          embedding?: number[] | null;
          created_at?: string;
        };
      };
      answers: {
        Row: {
          id: string;
          question_id: string;
          answer_text: string;
          source_document_id: string | null;
          confidence: number;
          status: string;
          is_canonical: boolean;
          context: string | null;
          user_notes: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          question_id: string;
          answer_text: string;
          source_document_id?: string | null;
          confidence?: number;
          status?: string;
          is_canonical?: boolean;
          context?: string | null;
          user_notes?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          question_id?: string;
          answer_text?: string;
          source_document_id?: string | null;
          confidence?: number;
          status?: string;
          is_canonical?: boolean;
          context?: string | null;
          user_notes?: string | null;
          created_at?: string;
        };
      };
    };
    Functions: {
      match_questions: {
        Args: {
          query_embedding: number[];
          match_threshold?: number;
          match_count?: number;
        };
        Returns: {
          id: string;
          canonical_text: string;
          similarity: number;
        }[];
      };
      cosine_similarity: {
        Args: {
          a: number[];
          b: number[];
        };
        Returns: number;
      };
    };
  };
}
