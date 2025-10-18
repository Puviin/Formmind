-- FormMind Database Schema
-- Run this in your Supabase SQL Editor

-- Enable vector extension for embeddings
CREATE EXTENSION IF NOT EXISTS vector;

-- Create documents table
CREATE TABLE documents (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    filename TEXT NOT NULL,
    file_path TEXT NOT NULL,
    file_url TEXT NOT NULL,
    file_size BIGINT NOT NULL,
    file_type TEXT NOT NULL,
    upload_date TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    metadata JSONB DEFAULT '{}'::jsonb
);

-- Create questions table with vector embeddings
CREATE TABLE questions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    canonical_text TEXT NOT NULL UNIQUE,
    embedding VECTOR(1536), -- OpenAI text-embedding-3-small dimensions
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create answers table
CREATE TABLE answers (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    question_id UUID REFERENCES questions(id) ON DELETE CASCADE,
    answer_text TEXT NOT NULL,
    source_document_id UUID REFERENCES documents(id) ON DELETE SET NULL,
    confidence REAL NOT NULL DEFAULT 0.85,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    is_canonical BOOLEAN DEFAULT FALSE,
    context TEXT, -- Auto-generated LLM context about why this answer was given
    user_notes TEXT, -- Manual notes added by users
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Create indexes for performance
CREATE INDEX idx_documents_upload_date ON documents (upload_date DESC);
CREATE INDEX idx_questions_created_at ON questions (created_at DESC);
CREATE INDEX idx_answers_question_id ON answers (question_id);
CREATE INDEX idx_answers_status ON answers (status);
CREATE INDEX idx_answers_source_document ON answers (source_document_id);

-- CRITICAL: Vector index for similarity search performance
CREATE INDEX idx_questions_embedding ON questions 
USING ivfflat (embedding vector_cosine_ops) 
WITH (lists = 100);

-- Enable Row Level Security (RLS)
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE answers ENABLE ROW LEVEL SECURITY;

-- RLS Policies (allow all for MVP - no authentication)
CREATE POLICY "Allow all for documents" ON documents FOR ALL USING (true);
CREATE POLICY "Allow all for questions" ON questions FOR ALL USING (true);
CREATE POLICY "Allow all for answers" ON answers FOR ALL USING (true);

-- Create storage bucket for form documents
INSERT INTO storage.buckets (id, name, public) 
VALUES ('form-documents', 'form-documents', true)
ON CONFLICT (id) DO NOTHING;

-- Storage policies (allow all for MVP)
CREATE POLICY "Allow all for form-documents" ON storage.objects 
FOR ALL USING (bucket_id = 'form-documents');

-- Function to calculate cosine similarity (helper for vector operations)
CREATE OR REPLACE FUNCTION cosine_similarity(a vector, b vector)
RETURNS float AS $$
BEGIN
    RETURN 1 - (a <=> b);
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- Function to find similar questions
CREATE OR REPLACE FUNCTION match_questions(
    query_embedding vector(1536),
    match_threshold float DEFAULT 0.85,
    match_count int DEFAULT 10
)
RETURNS TABLE (
    id uuid,
    canonical_text text,
    similarity float
) AS $$
BEGIN
    RETURN QUERY
    SELECT 
        questions.id,
        questions.canonical_text,
        cosine_similarity(query_embedding, questions.embedding) as similarity
    FROM questions
    WHERE questions.embedding IS NOT NULL
    AND cosine_similarity(query_embedding, questions.embedding) > match_threshold
    ORDER BY questions.embedding <=> query_embedding
    LIMIT match_count;
END;
$$ LANGUAGE plpgsql;
