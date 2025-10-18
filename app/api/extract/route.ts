import { NextRequest, NextResponse } from 'next/server';
import { supabase, downloadFileFromStorage } from '@/lib/supabase';
import { analyzeDocumentForQA } from '@/lib/document-analyzer';
import { processQuestionEmbeddings, insertQuestionsWithEmbeddings } from '@/lib/embeddings';
import type { ExtractResponse, ApiResponse } from '@/lib/types';

export async function POST(request: NextRequest): Promise<NextResponse<ApiResponse<ExtractResponse>>> {
  try {
    const { documentId } = await request.json();

    if (!documentId) {
      return NextResponse.json(
        { success: false, error: 'Document ID is required' },
        { status: 400 }
      );
    }

    // Get document from database
    const { data: document, error: docError } = await supabase
      .from('documents')
      .select('*')
      .eq('id', documentId)
      .single();

    if (docError || !document) {
      return NextResponse.json(
        { success: false, error: 'Document not found' },
        { status: 404 }
      );
    }

    // Download file from storage
    const fileBuffer = await downloadFileFromStorage(document.file_path);

    // Analyze document for Q&A pairs
    const { pairs, structure, metadata } = await analyzeDocumentForQA(
      fileBuffer,
      document.file_type as 'docx' | 'xlsx' | 'csv',
      document.filename
    );

    if (pairs.length === 0) {
      return NextResponse.json(
        { 
          success: false, 
          error: 'No Q&A pairs found in document. Please verify the document contains clear question-answer pairs.' 
        },
        { status: 400 }
      );
    }

    // Process question embeddings
    const questions = pairs.map(pair => pair.question_text);
    const { newQuestions, existingQuestions } = await processQuestionEmbeddings(questions);

    // Insert new questions
    const newQuestionIds = await insertQuestionsWithEmbeddings(newQuestions);

    // Insert answers for new questions
    const newAnswers = [];
    for (let i = 0; i < newQuestions.length; i++) {
      const pair = pairs.find(p => p.question_text === newQuestions[i].text);
      if (pair) {
        newAnswers.push({
          question_id: newQuestionIds[i],
          answer_text: pair.answer_text,
          source_document_id: documentId,
          confidence: pair.confidence,
          context: pair.context,
          status: 'pending',
          is_canonical: false,
        });
      }
    }

    // Insert answers for existing questions
    const existingAnswers = [];
    for (const existing of existingQuestions) {
      const pair = pairs.find(p => p.question_text === existing.text);
      if (pair) {
        existingAnswers.push({
          question_id: existing.id,
          answer_text: pair.answer_text,
          source_document_id: documentId,
          confidence: pair.confidence,
          context: pair.context,
          status: 'pending',
          is_canonical: false,
        });
      }
    }

    // Insert all answers
    const allAnswers = [...newAnswers, ...existingAnswers];
    console.log('DEBUG: Inserting questions:', newQuestions.length);
    console.log('DEBUG: Inserting answers:', allAnswers.length);
    console.log('DEBUG: Sample answer:', allAnswers[0]);
    
    if (allAnswers.length > 0) {
      const { error: answerError } = await supabase
        .from('answers')
        .insert(allAnswers);

      if (answerError) {
        console.error('Error inserting answers:', answerError);
        return NextResponse.json(
          { success: false, error: 'Failed to save extracted answers' },
          { status: 500 }
        );
      }
      
      console.log('DEBUG: Successfully inserted', allAnswers.length, 'answers');
    }

    // Update document metadata
    const updatedMetadata = {
      ...document.metadata,
      detected_pairs: pairs.length,
      processing_time: metadata.processing_time,
      sheet_names: metadata.sheet_names,
      row_counts: metadata.row_counts,
      extraction_logs: [
        ...(document.metadata.extraction_logs || []),
        {
          timestamp: new Date().toISOString(),
          status: 'success',
          message: `Extracted ${pairs.length} Q&A pairs`,
          details: {
            new_questions: newQuestions.length,
            existing_questions: existingQuestions.length,
            new_answers: newAnswers.length,
            existing_answers: existingAnswers.length,
          },
        },
      ],
    };

    const { error: updateError } = await supabase
      .from('documents')
      .update({ metadata: updatedMetadata })
      .eq('id', documentId);

    if (updateError) {
      console.error('Error updating document metadata:', updateError);
    }

    // Prepare response
    const response: ExtractResponse = {
      total_pairs: pairs.length,
      new_questions: newQuestions.length,
      existing_questions: existingQuestions.length,
      processing_time: metadata.processing_time,
      sheet_breakdown: metadata.row_counts || {},
    };

    return NextResponse.json({
      success: true,
      data: response,
      message: `Successfully extracted ${pairs.length} Q&A pairs`,
    });

  } catch (error) {
    console.error('Extraction error:', error);
    return NextResponse.json(
      { 
        success: false, 
        error: error instanceof Error ? error.message : 'Extraction failed' 
      },
      { status: 500 }
    );
  }
}
