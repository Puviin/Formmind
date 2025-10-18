import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import type { ApiResponse, Answer } from '@/lib/types';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse<ApiResponse<Answer>>> {
  try {
    const { id } = await params;
    const body = await request.json();
    const { status, isCanonical, answer_text, confidence, context, user_notes } = body;

    if (!id) {
      return NextResponse.json(
        { success: false, error: 'Answer ID is required' },
        { status: 400 }
      );
    }

    // Validate status
    if (status && !['pending', 'approved', 'rejected'].includes(status)) {
      return NextResponse.json(
        { success: false, error: 'Invalid status. Must be pending, approved, or rejected.' },
        { status: 400 }
      );
    }

    // Build update object
    const updateData: any = {};
    if (status !== undefined) updateData.status = status;
    if (isCanonical !== undefined) updateData.is_canonical = isCanonical;
    if (answer_text !== undefined) updateData.answer_text = answer_text;
    if (confidence !== undefined) updateData.confidence = confidence;
    if (context !== undefined) updateData.context = context;
    if (user_notes !== undefined) updateData.user_notes = user_notes;

    // Update answer
    const { data: answer, error } = await supabase
      .from('answers')
      .update(updateData)
      .eq('id', id)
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
        { success: false, error: 'Failed to update answer' },
        { status: 500 }
      );
    }

    if (!answer) {
      return NextResponse.json(
        { success: false, error: 'Answer not found' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      data: answer as Answer,
      message: 'Answer updated successfully',
    });

  } catch (error) {
    console.error('Answer PATCH error:', error);
    return NextResponse.json(
      { 
        success: false, 
        error: error instanceof Error ? error.message : 'Failed to update answer' 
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
        { success: false, error: 'Answer ID is required' },
        { status: 400 }
      );
    }

    // Delete answer
    const { error } = await supabase
      .from('answers')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('Database error:', error);
      return NextResponse.json(
        { success: false, error: 'Failed to delete answer' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      data: null,
      message: 'Answer deleted successfully',
    });

  } catch (error) {
    console.error('Answer DELETE error:', error);
    return NextResponse.json(
      { 
        success: false, 
        error: error instanceof Error ? error.message : 'Failed to delete answer' 
      },
      { status: 500 }
    );
  }
}
