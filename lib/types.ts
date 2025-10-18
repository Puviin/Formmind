// FormMind TypeScript Type Definitions

export interface Document {
  id: string;
  filename: string;
  file_path: string;
  file_url: string;
  file_size: number;
  file_type: 'docx' | 'xlsx' | 'csv';
  upload_date: string;
  metadata: DocumentMetadata;
}

export interface DocumentMetadata {
  department?: string;
  notes?: string;
  detected_pairs?: number;
  processing_time?: number;
  sheet_names?: string[];
  row_counts?: { [sheetName: string]: number };
  extraction_logs?: ExtractionLog[];
}

export interface ExtractionLog {
  timestamp: string;
  status: 'success' | 'error' | 'warning';
  message: string;
  details?: any;
}

export interface Question {
  id: string;
  canonical_text: string;
  embedding?: number[];
  created_at: string;
  answers?: Answer[];
  answer_count?: number;
}

export interface Answer {
  id: string;
  question_id: string;
  answer_text: string;
  source_document_id?: string;
  source_document?: Document;
  confidence: number;
  status: 'pending' | 'approved' | 'rejected';
  is_canonical: boolean;
  context?: string; // Auto-generated context
  user_notes?: string; // User-added notes
  created_at: string;
}

export interface QAPair {
  question_text: string;
  answer_text: string;
  confidence: number;
}

export interface ExtractedPair {
  question_text: string;
  answer_text: string;
  confidence: number;
  context?: string; // NEW
  source_sheet?: string;
  source_row?: number;
}

export interface DocumentStructure {
  type: 'word' | 'excel' | 'csv';
  has_tables?: boolean;
  tables?: TableStructure[];
  fields: DocumentField[];
  fillable_areas?: FillableArea[];
  sheets?: SheetInfo[];
}

export interface DocumentField {
  id: string;
  type: 'text' | 'number' | 'date' | 'email' | 'phone';
  location: FieldLocation;
  question: string;
  formatting?: FieldFormatting;
}

export interface FieldLocation {
  // For Word documents
  paragraph_index?: number;
  text_position?: number;
  
  // For Excel documents
  sheet_name?: string;
  cell_address?: string;
  row?: number;
  column?: number;
  
  // For CSV documents
  row_index?: number;
  column_index?: number;
}

export interface FieldFormatting {
  bold?: boolean;
  italic?: boolean;
  color?: string;
  font_size?: number;
  alignment?: 'left' | 'center' | 'right';
}

export interface FillableArea {
  text: string;
  position: FieldLocation;
  type: 'text' | 'checkbox' | 'dropdown';
  placeholder?: string;
}

export interface TableStructure {
  location: string; // "Sheet1" or "paragraph 5-10"
  headers: string[];
  row_count: number;
  table_type: 'simple_two_column' | 'multi_column_with_headers' | 'complex';
  data_preview?: string[][]; // First few rows for AI context
}

export interface SheetInfo {
  name: string;
  fillable_cells: CellInfo[];
  row_count: number;
  tables?: TableStructure[]; // NEW: table structures in this sheet
  table_data?: { headers: string[]; rows: string[][] }; // NEW: parsed table data
}

export interface CellInfo {
  address: string;
  question: string;
  type: 'text' | 'number' | 'date';
  row: number;
  column: number;
}

export interface AutoFillResult {
  matches: QuestionMatch[];
  unmatched_questions: string[];
  summary: AutoFillSummary;
  filled_document_url?: string;
}

export interface QuestionMatch {
  question: string;
  answer: string;
  confidence: number;
  source_document?: string;
  is_low_confidence: boolean;
}

export interface AutoFillSummary {
  total_questions: number;
  matched_count: number;
  unmatched_count: number;
  low_confidence_count: number;
  overall_confidence: number;
}

export interface FieldPlacement {
  question: string;
  answer: string;
  location: {
    type: 'paragraph' | 'table' | 'cell';
    index?: number; // paragraph index or row index
    column?: string; // for Excel
    row?: number; // for Excel
    sheet?: string; // for Excel
    cellId?: string; // for table cells in Word
    tableIndex?: number; // for Word tables
    rowIndex?: number; // for Word table rows
    cellIndex?: number; // for Word table cells
  };
  pattern: string; // the blank pattern to replace (e.g., "___________")
  confidence: number;
}

export interface FieldPlacementMap {
  placements: FieldPlacement[];
  unplaceable: string[]; // questions that couldn't be mapped
}

export interface Stats {
  documents: {
    total: number;
    recent: Document[];
  };
  questions: {
    total: number;
  };
  answers: {
    total: number;
    approved: number;
    pending: number;
    rejected: number;
  };
  recent_activity: {
    documents: Document[];
    answers: Answer[];
  };
}

export interface ExtractionStats {
  total_pairs: number;
  new_questions: number;
  existing_questions: number;
  processing_time: number;
  sheet_breakdown: { [sheetName: string]: number };
}

export interface BulkOperation {
  action: 'approve' | 'reject' | 'delete';
  answer_ids: string[];
}

export interface ExportFormat {
  format: 'json' | 'csv';
  include_metadata?: boolean;
}

export interface ImportData {
  questions: Array<{
    question_text: string;
    answer_text: string;
    confidence?: number;
  }>;
}

// API Response Types
export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
}

export interface UploadResponse {
  document: Document;
  parsed: {
    detected_pairs: number;
    processing_time: number;
    file_size: number;
  };
}

export interface ExtractResponse {
  total_pairs: number;
  new_questions: number;
  existing_questions: number;
  processing_time: number;
  sheet_breakdown: { [sheetName: string]: number };
}

export interface LibraryResponse {
  questions: Question[];
  total_count: number;
}

export interface AutoFillResponse {
  result: AutoFillResult;
  download_url?: string;
}

// UI State Types
export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  description?: string;
  duration?: number;
}

export interface FileUploadState {
  isUploading: boolean;
  progress: number;
  error?: string;
  file?: File;
}

export interface LibraryFilters {
  status: 'all' | 'approved' | 'pending' | 'rejected';
  search: string;
  confidence_min?: number;
  confidence_max?: number;
}

// Error Types
export interface FormMindError {
  code: string;
  message: string;
  details?: any;
  timestamp: string;
}

// Configuration Types
export interface AppConfig {
  max_file_size: number; // in bytes
  supported_file_types: string[];
  confidence_thresholds: {
    duplicate_question: number;
    auto_fill: number;
    high_confidence: number;
    medium_confidence: number;
  };
  ai_models: {
    extraction: string;
    embedding: string;
  };
}
