import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import type { ApiResponse, Stats } from '@/lib/types';

export async function GET(request: NextRequest): Promise<NextResponse<ApiResponse<Stats>>> {
  try {
    // Get total counts
    const [
      { count: totalDocuments },
      { count: totalQuestions },
      { data: answersData },
      { data: recentDocuments },
      { data: recentAnswers }
    ] = await Promise.all([
      // Total documents
      supabase
        .from('documents')
        .select('*', { count: 'exact', head: true }),
      
      // Total questions
      supabase
        .from('questions')
        .select('*', { count: 'exact', head: true }),
      
      // Answers grouped by status
      supabase
        .from('answers')
        .select('status'),
      
      // Recent documents (last 5)
      supabase
        .from('documents')
        .select('*')
        .order('upload_date', { ascending: false })
        .limit(5),
      
      // Recent answers (last 5)
      supabase
        .from('answers')
        .select(`
          *,
          questions (
            canonical_text
          ),
          source_document:documents (
            filename
          )
        `)
        .order('created_at', { ascending: false })
        .limit(5)
    ]);

    // Count answers by status
    const answerCounts = answersData?.reduce((acc, answer) => {
      acc[answer.status] = (acc[answer.status] || 0) + 1;
      return acc;
    }, {} as Record<string, number>) || {};

    const stats: Stats = {
      documents: {
        total: totalDocuments || 0,
        recent: recentDocuments || [],
      },
      questions: {
        total: totalQuestions || 0,
      },
      answers: {
        total: answersData?.length || 0,
        approved: answerCounts.approved || 0,
        pending: answerCounts.pending || 0,
        rejected: answerCounts.rejected || 0,
      },
      recent_activity: {
        documents: recentDocuments || [],
        answers: recentAnswers || [],
      },
    };

    return NextResponse.json(stats);

  } catch (error) {
    console.error('Stats error:', error);
    return NextResponse.json(
      { 
        success: false, 
        error: error instanceof Error ? error.message : 'Failed to fetch statistics' 
      },
      { status: 500 }
    );
  }
}
