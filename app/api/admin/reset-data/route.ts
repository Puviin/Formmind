import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import type { ApiResponse } from '@/lib/types';

export async function POST(request: NextRequest): Promise<NextResponse<ApiResponse<{ deleted_counts: { answers: number; questions: number; documents: number } }>>> {
  try {
    console.log('Starting database reset - deleting all Q&A data...');

    // Delete all answers first (due to foreign key constraints)
    const { data: answersData, error: answersError } = await supabase
      .from('answers')
      .delete()
      .neq('id', '00000000-0000-0000-0000-000000000000'); // Delete all (using a condition that's always true)

    if (answersError) {
      console.error('Error deleting answers:', answersError);
      throw answersError;
    }

    // Delete all questions
    const { data: questionsData, error: questionsError } = await supabase
      .from('questions')
      .delete()
      .neq('id', '00000000-0000-0000-0000-000000000000'); // Delete all

    if (questionsError) {
      console.error('Error deleting questions:', questionsError);
      throw questionsError;
    }

    // Delete all documents
    const { data: documentsData, error: documentsError } = await supabase
      .from('documents')
      .delete()
      .neq('id', '00000000-0000-0000-0000-000000000000'); // Delete all

    if (documentsError) {
      console.error('Error deleting documents:', documentsError);
      throw documentsError;
    }

    // Get counts of what was deleted (approximate)
    const deletedCounts = {
      answers: answersData?.length || 0,
      questions: questionsData?.length || 0,
      documents: documentsData?.length || 0,
    };

    console.log('Database reset complete:', deletedCounts);

    return NextResponse.json({
      success: true,
      data: { deleted_counts: deletedCounts },
      message: `Successfully reset database. Deleted ${deletedCounts.answers} answers, ${deletedCounts.questions} questions, and ${deletedCounts.documents} documents.`
    });

  } catch (error) {
    console.error('Database reset error:', error);
    return NextResponse.json(
      { 
        success: false, 
        error: error instanceof Error ? error.message : 'Database reset failed' 
      },
      { status: 500 }
    );
  }
}
