import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { updateQuestionEmbedding } from '@/lib/embeddings';
import type { ApiResponse, Question } from '@/lib/types';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse<ApiResponse<Question>>> {
  try {
    const { id } = await params;
    const { canonical_text } = await request.json();

    if (!id) {
      return NextResponse.json(
        { success: false, error: 'Question ID is required' },
        { status: 400 }
      );
    }

    if (!canonical_text || canonical_text.trim() === '') {
      return NextResponse.json(
        { success: false, error: 'Canonical text is required' },
        { status: 400 }
      );
    }

    // Update question text and regenerate embedding
    await updateQuestionEmbedding(id, canonical_text.trim());

    // Get updated question
    const { data: question, error } = await supabase
      .from('questions')
      .select('*')
      .eq('id', id)
      .single();

    if (error) {
      console.error('Database error:', error);
      return NextResponse.json(
        { success: false, error: 'Failed to update question' },
        { status: 500 }
      );
    }

    if (!question) {
      return NextResponse.json(
        { success: false, error: 'Question not found' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      data: question as Question,
      message: 'Question updated successfully',
    });

  } catch (error) {
    console.error('Question PATCH error:', error);
    return NextResponse.json(
      { 
        success: false, 
        error: error instanceof Error ? error.message : 'Failed to update question' 
      },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse<ApiResponse<null>>> {
  try {
    const { id } = await params;

    if (!id) {
      return NextResponse.json(
        { success: false, error: 'Question ID is required' },
        { status: 400 }
      );
    }

    // Get answer count before deletion
    const { count: answerCount } = await supabase
      .from('answers')
      .select('*', { count: 'exact', head: true })
      .eq('question_id', id);

    // Delete question (answers will be cascade deleted)
    const { error } = await supabase
      .from('questions')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('Database error:', error);
      return NextResponse.json(
        { success: false, error: 'Failed to delete question' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      data: null,
      message: `Question and ${answerCount || 0} associated answers deleted successfully`,
    });

  } catch (error) {
    console.error('Question DELETE error:', error);
    return NextResponse.json(
      { 
        success: false, 
        error: error instanceof Error ? error.message : 'Failed to delete question' 
      },
      { status: 500 }
    );
  }
}
