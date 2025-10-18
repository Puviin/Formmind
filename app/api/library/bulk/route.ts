import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import type { ApiResponse, BulkOperation } from '@/lib/types';

export async function POST(request: NextRequest): Promise<NextResponse<ApiResponse<{ updated_count: number }>>> {
  try {
    const { action, answer_ids } = await request.json() as BulkOperation;

    if (!action || !answer_ids || !Array.isArray(answer_ids) || answer_ids.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Action and answer_ids array are required' },
        { status: 400 }
      );
    }

    if (!['approve', 'reject', 'delete'].includes(action)) {
      return NextResponse.json(
        { success: false, error: 'Invalid action. Must be approve, reject, or delete.' },
        { status: 400 }
      );
    }

    let result;
    let updatedCount = 0;

    if (action === 'delete') {
      // Delete answers
      const { error, count } = await supabase
        .from('answers')
        .delete()
        .in('id', answer_ids)
        .select('*', { count: 'exact' });

      if (error) {
        console.error('Database error:', error);
        return NextResponse.json(
          { success: false, error: 'Failed to delete answers' },
          { status: 500 }
        );
      }

      updatedCount = count || 0;
    } else {
      // Update status
      const status = action === 'approve' ? 'approved' : 'rejected';
      
      const { error, count } = await supabase
        .from('answers')
        .update({ status })
        .in('id', answer_ids)
        .select('*', { count: 'exact' });

      if (error) {
        console.error('Database error:', error);
        return NextResponse.json(
          { success: false, error: `Failed to ${action} answers` },
          { status: 500 }
        );
      }

      updatedCount = count || 0;
    }

    return NextResponse.json({
      success: true,
      data: { updated_count: updatedCount },
      message: `Successfully ${action}d ${updatedCount} answer${updatedCount !== 1 ? 's' : ''}`,
    });

  } catch (error) {
    console.error('Bulk operation error:', error);
    return NextResponse.json(
      { 
        success: false, 
        error: error instanceof Error ? error.message : 'Bulk operation failed' 
      },
      { status: 500 }
    );
  }
}
