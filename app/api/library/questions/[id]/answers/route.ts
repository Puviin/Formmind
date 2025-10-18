import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import type { ApiResponse, Answer } from '@/lib/types';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse<ApiResponse<Answer>>> {
  try {
    const { id: questionId } = await params;
    const { answer_text } = await request.json();

    if (!questionId) {
      return NextResponse.json(
        { success: false, error: 'Question ID is required' },
        { status: 400 }
      );
    }

    if (!answer_text || answer_text.trim() === '') {
      return NextResponse.json(
        { success: false, error: 'Answer text is required' },
        { status: 400 }
      );
    }

    // Verify question exists
    const { data: question, error: questionError } = await supabase
      .from('questions')
      .select('id')
      .eq('id', questionId)
      .single();

    if (questionError || !question) {
      return NextResponse.json(
        { success: false, error: 'Question not found' },
        { status: 404 }
      );
    }

    // Create new answer
    const { data: answer, error } = await supabase
      .from('answers')
      .insert({
        question_id: questionId,
        answer_text: answer_text.trim(),
        confidence: 1.0, // Manual answers have 100% confidence
        status: 'approved', // Manual answers are auto-approved
        is_canonical: true, // Manual answers are canonical
      })
      .select(`
        *,
        source_document:documents (
          id,
          filename,
          file_type,
          upload_date
        )
      `)
      .single();

    if (error) {
      console.error('Database error:', error);
      return NextResponse.json(
        { success: false, error: 'Failed to create answer' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      data: answer as Answer,
      message: 'Answer created successfully',
    });

  } catch (error) {
    console.error('Answer POST error:', error);
    return NextResponse.json(
      { 
        success: false, 
        error: error instanceof Error ? error.message : 'Failed to create answer' 
      },
      { status: 500 }
    );
  }
}
