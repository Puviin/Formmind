import { supabase } from './supabase';
import { generateEmbedding, generateEmbeddings } from './openai';
import type { Question } from './types';
import * as fuzz from 'fuzzball';

// Re-export OpenAI functions
export { generateEmbedding, generateEmbeddings } from './openai';

// Cosine similarity calculation
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) {
    throw new Error('Vectors must have the same length');
  }

  let dotProduct = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }

  normA = Math.sqrt(normA);
  normB = Math.sqrt(normB);

  if (normA === 0 || normB === 0) {
    return 0;
  }

  return dotProduct / (normA * normB);
}

// Find similar questions using Supabase vector search
export async function findSimilarQuestions(
  queryEmbedding: number[],
  threshold: number = 0.85,
  limit: number = 10
): Promise<Array<{ id: string; canonical_text: string; similarity: number }>> {
  try {
    const { data, error } = await supabase.rpc('match_questions', {
      query_embedding: queryEmbedding,
      match_threshold: threshold,
      match_count: limit,
    });

    if (error) {
      throw error;
    }

    return data || [];
  } catch (error) {
    console.error('Error finding similar questions:', error);
    throw new Error('Failed to find similar questions');
  }
}

// Find the best matching question for auto-fill
export async function findBestMatch(
  queryEmbedding: number[],
  threshold: number = 0.70
): Promise<{ question: Question; similarity: number } | null> {
  try {
    console.log(`DEBUG: Finding matches with threshold: ${threshold}`);
    const matches = await findSimilarQuestions(queryEmbedding, threshold, 1);
    console.log(`DEBUG: Found ${matches.length} similar questions`);
    
    if (matches.length === 0) {
      console.log('DEBUG: No matches found above threshold');
      return null;
    }

    const match = matches[0];
    
    // Get the full question with answers (include pending and approved)
    const { data: question, error } = await supabase
      .from('questions')
      .select(`
        *,
        answers (
          *,
          source_document:documents (*)
        )
      `)
      .eq('id', match.id)
      .single();

    if (error || !question) {
      console.log('DEBUG: Error fetching question or no question found:', error);
      return null;
    }

    console.log(`DEBUG: Found question with ${question.answers?.length || 0} answers`);
    return {
      question: question as Question,
      similarity: match.similarity,
    };
  } catch (error) {
    console.error('Error finding best match:', error);
    return null;
  }
}

// Process question embeddings for extraction
export async function processQuestionEmbeddings(
  questions: string[],
  existingQuestionIds: string[] = []
): Promise<{
  newQuestions: Array<{ text: string; embedding: number[] }>;
  existingQuestions: Array<{ id: string; text: string; embedding: number[] }>;
}> {
  try {
    // Generate embeddings for all questions
    const embeddings = await generateEmbeddings(questions);
    
    const newQuestions: Array<{ text: string; embedding: number[] }> = [];
    const existingQuestions: Array<{ id: string; text: string; embedding: number[] }> = [];

    // Check each question against existing ones
    for (let i = 0; i < questions.length; i++) {
      const questionText = questions[i];
      const embedding = embeddings[i];

      // Find similar existing questions
      const similarQuestions = await findSimilarQuestions(embedding, 0.85, 5);
      
      if (similarQuestions.length > 0) {
        // Question already exists, add to existing
        const existingQuestion = similarQuestions[0];
        existingQuestions.push({
          id: existingQuestion.id,
          text: questionText,
          embedding,
        });
      } else {
        // New question
        newQuestions.push({
          text: questionText,
          embedding,
        });
      }
    }

    return { newQuestions, existingQuestions };
  } catch (error) {
    console.error('Error processing question embeddings:', error);
    throw new Error('Failed to process question embeddings');
  }
}

// Batch insert questions with embeddings
export async function insertQuestionsWithEmbeddings(
  questions: Array<{ text: string; embedding: number[] }>
): Promise<string[]> {
  try {
    if (questions.length === 0) {
      return [];
    }

    const questionData = questions.map(q => ({
      canonical_text: q.text,
      embedding: q.embedding,
    }));

    // Use upsert to handle duplicates gracefully
    const { data, error } = await supabase
      .from('questions')
      .upsert(questionData, { 
        onConflict: 'canonical_text',
        ignoreDuplicates: false 
      })
      .select('id');

    if (error) {
      throw error;
    }

    return data.map(q => q.id);
  } catch (error) {
    console.error('Error inserting questions:', error);
    throw new Error('Failed to insert questions');
  }
}

// Update question embedding (when canonical text changes)
export async function updateQuestionEmbedding(
  questionId: string,
  newText: string
): Promise<void> {
  try {
    const embedding = await generateEmbedding(newText);

    const { error } = await supabase
      .from('questions')
      .update({
        canonical_text: newText,
        embedding,
      })
      .eq('id', questionId);

    if (error) {
      throw error;
    }
  } catch (error) {
    console.error('Error updating question embedding:', error);
    throw new Error('Failed to update question embedding');
  }
}

// Find the best matching question with fuzzy fallback
export async function findBestMatchWithFuzzy(
  queryEmbedding: number[],
  queryText: string,
  semanticThreshold: number = 0.70,
  fuzzyThreshold: number = 70
): Promise<{ question: Question; similarity: number } | null> {
  try {
    // Try semantic search first
    const semanticMatch = await findBestMatch(queryEmbedding, semanticThreshold);
    if (semanticMatch) {
      console.log(`DEBUG: Semantic match found with confidence: ${semanticMatch.similarity}`);
      return semanticMatch;
    }

    console.log(`DEBUG: No semantic match, trying fuzzy matching for: "${queryText}"`);

    // Fallback to fuzzy string matching
    const { data: allQuestions } = await supabase
      .from('questions')
      .select(`
        *,
        answers (
          *,
          source_document:documents (*)
        )
      `);

    if (!allQuestions || allQuestions.length === 0) {
      console.log(`DEBUG: No questions found in database for fuzzy matching`);
      return null;
    }

    console.log(`DEBUG: Found ${allQuestions.length} questions in database for fuzzy matching`);

    // Find best fuzzy match
    let bestMatch: { question: Question; score: number } | null = null;

    for (const q of allQuestions) {
      const score = fuzz.ratio(queryText.toLowerCase(), q.question_text.toLowerCase());
      
      if (score >= fuzzyThreshold && (!bestMatch || score > bestMatch.score)) {
        bestMatch = { question: q, score };
      }
    }

    if (bestMatch) {
      console.log(`DEBUG: Fuzzy match found with score ${bestMatch.score}: "${bestMatch.question.question_text}"`);
      return {
        question: bestMatch.question,
        similarity: bestMatch.score / 100 // Convert to 0-1 scale
      };
    }

    console.log(`DEBUG: No fuzzy match found above threshold ${fuzzyThreshold}`);
    return null;
  } catch (error) {
    console.error('Error in fuzzy matching:', error);
    return null;
  }
}

// Note: Utility functions have been moved to @/lib/utils.ts
// Import them from there: getConfidenceColorClass, getConfidenceBadgeVariant, 
// formatConfidence, calculateOverallConfidence, validateEmbedding, 
// embeddingToString, stringToEmbedding
