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

// Find the best matching question with AI semantic matching
export async function findBestMatchWithFuzzy(
  queryEmbedding: number[],
  queryText: string,
  semanticThreshold: number = 0.65, // Increased from 0.50
  fuzzyThreshold: number = 65 // Increased from 50
): Promise<{ question: Question; similarity: number } | null> {
  try {
    // Try semantic search first (fast, no API cost)
    const semanticMatch = await findBestMatch(queryEmbedding, semanticThreshold);
    if (semanticMatch) {
      console.log(`DEBUG: Semantic match found with confidence: ${semanticMatch.similarity}`);
      return semanticMatch;
    }

    console.log(`DEBUG: No semantic match, trying AI semantic matching for: "${queryText}"`);

    // Fallback to AI semantic matching (much more accurate than fuzzy)
    const aiMatch = await findBestSemanticMatchWithAI(queryText, semanticThreshold);
    if (aiMatch) {
      console.log(`DEBUG: AI semantic match found with confidence: ${aiMatch.similarity}`);
      return aiMatch;
    }

    console.log(`DEBUG: No match found with any method for: "${queryText}"`);
    return null;
  } catch (error) {
    console.error('Error in semantic matching:', error);
    return null;
  }
}

// AI-powered semantic matching for question similarity
async function findBestSemanticMatchWithAI(
  queryText: string,
  threshold: number = 0.65
): Promise<{ question: Question; similarity: number } | null> {
  try {
    // Get all questions from database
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
      console.log(`DEBUG: No questions found in database for AI semantic matching`);
      return null;
    }

    console.log(`DEBUG: Found ${allQuestions.length} questions in database for AI semantic matching`);

    // Build AI prompt for semantic matching
    const candidates = allQuestions
      .filter(q => q.canonical_text) // Filter out questions with undefined text
      .map((q, i) => `${i + 1}. ${q.canonical_text}`)
      .join('\n');

    const prompt = `Given this question: "${queryText}"

Find the most semantically similar question from this list:
${candidates}

Task: Find the most semantically similar question.
Consider: synonyms, context, rephrasing, abbreviations, table headers vs form fields
Only match if confidence >= ${threshold}

Return JSON:
{
  "match_index": number or null,
  "confidence": number,
  "reasoning": "why this is the best match"
}

Examples of good matches:
- "What is your email?" matches "Email" (table header)
- "What is the control method?" matches "Control Method" (table header)  
- "What is your company name?" matches "Company Name" (form field)
- "What is the certificate number?" matches "Certificate Number" (form field)`;

    // Call OpenAI for semantic matching
    const { getOpenAI } = await import('./openai');
    const openai = getOpenAI();
    
    const response = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        {
          role: 'system',
          content: 'You are an expert at finding semantically similar questions. Return valid JSON only.'
        },
        {
          role: 'user',
          content: prompt
        }
      ],
      response_format: { type: 'json_object' },
      temperature: 0.1,
    });

    const content = response.choices[0]?.message?.content;
    if (!content) {
      console.log(`DEBUG: No response from AI for semantic matching`);
      return null;
    }

    const parsed = JSON.parse(content);
    console.log(`DEBUG: AI semantic matching response:`, parsed);

    if (parsed.match_index && parsed.confidence >= threshold) {
      const matchIndex = parsed.match_index - 1; // Convert to 0-based index
      const matchedQuestion = allQuestions.filter(q => q.canonical_text)[matchIndex];
      
      if (matchedQuestion) {
        console.log(`DEBUG: AI semantic match found: "${matchedQuestion.canonical_text}" (confidence: ${parsed.confidence})`);
        console.log(`DEBUG: AI reasoning: ${parsed.reasoning}`);
        
        return {
          question: matchedQuestion,
          similarity: parsed.confidence
        };
      }
    }

    console.log(`DEBUG: No AI semantic match found above threshold ${threshold}`);
    return null;

  } catch (error) {
    console.error('Error in AI semantic matching:', error);
    return null;
  }
}

// Note: Old fuzzy matching utility functions have been removed
// AI semantic matching provides much better accuracy than fuzzy string matching
