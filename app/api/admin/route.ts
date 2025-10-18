import { NextRequest, NextResponse } from 'next/server';
import { supabase, deleteFileFromStorage } from '@/lib/supabase';
import type { ApiResponse } from '@/lib/types';

export async function DELETE(request: NextRequest): Promise<NextResponse<ApiResponse<{ deleted_counts: Record<string, number> }>>> {
  try {
    const { searchParams } = new URL(request.url);
    const action = searchParams.get('action');

    if (!action) {
      return NextResponse.json(
        { success: false, error: 'Action parameter is required' },
        { status: 400 }
      );
    }

    const deletedCounts: Record<string, number> = {};

    switch (action) {
      case 'all':
        // Delete all data (nuclear option)
        const [
          { count: deletedAnswers },
          { count: deletedQuestions },
          { data: documents }
        ] = await Promise.all([
          supabase.from('answers').delete().select('*', { count: 'exact' }),
          supabase.from('questions').delete().select('*', { count: 'exact' }),
          supabase.from('documents').select('file_path')
        ]);

        // Delete files from storage
        if (documents && documents.length > 0) {
          const filePaths = documents.map(doc => doc.file_path);
          for (const filePath of filePaths) {
            try {
              await deleteFileFromStorage(filePath);
            } catch (error) {
              console.error(`Failed to delete file ${filePath}:`, error);
            }
          }
        }

        const { count: deletedDocuments } = await supabase
          .from('documents')
          .delete()
          .select('*', { count: 'exact' });

        deletedCounts.answers = deletedAnswers || 0;
        deletedCounts.questions = deletedQuestions || 0;
        deletedCounts.documents = deletedDocuments || 0;
        break;

      case 'answers':
        // Delete all answers, keep questions
        const { count: deletedAnswersOnly } = await supabase
          .from('answers')
          .delete()
          .select('*', { count: 'exact' });
        
        deletedCounts.answers = deletedAnswersOnly || 0;
        break;

      case 'pending':
        // Delete only pending answers
        const { count: deletedPending } = await supabase
          .from('answers')
          .delete()
          .eq('status', 'pending')
          .select('*', { count: 'exact' });
        
        deletedCounts.answers = deletedPending || 0;
        break;

      case 'documents':
        // Delete all documents from storage and database
        const { data: allDocuments } = await supabase
          .from('documents')
          .select('file_path');

        // Delete files from storage
        if (allDocuments && allDocuments.length > 0) {
          const filePaths = allDocuments.map(doc => doc.file_path);
          for (const filePath of filePaths) {
            try {
              await deleteFileFromStorage(filePath);
            } catch (error) {
              console.error(`Failed to delete file ${filePath}:`, error);
            }
          }
        }

        const { count: deletedDocumentsOnly } = await supabase
          .from('documents')
          .delete()
          .select('*', { count: 'exact' });
        
        deletedCounts.documents = deletedDocumentsOnly || 0;
        break;

      default:
        return NextResponse.json(
          { success: false, error: 'Invalid action. Must be all, answers, pending, or documents.' },
          { status: 400 }
        );
    }

    const totalDeleted = Object.values(deletedCounts).reduce((sum, count) => sum + count, 0);

    return NextResponse.json({
      success: true,
      data: { deleted_counts: deletedCounts },
      message: `Successfully deleted ${totalDeleted} items`,
    });

  } catch (error) {
    console.error('Admin DELETE error:', error);
    return NextResponse.json(
      { 
        success: false, 
        error: error instanceof Error ? error.message : 'Admin operation failed' 
      },
      { status: 500 }
    );
  }
}
