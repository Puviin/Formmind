import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import type { ApiResponse } from '@/lib/types';

export async function POST(request: NextRequest): Promise<NextResponse<ApiResponse<{ removed_count: number }>>> {
  try {
    console.log('Starting deduplication process...');

    // Get all questions with their answers
    const { data: questions, error: questionsError } = await supabase
      .from('questions')
      .select(`
        *,
        answers (
          *,
          source_document:documents (*)
        )
      `);

    if (questionsError) {
      throw questionsError;
    }

    if (!questions || questions.length === 0) {
      return NextResponse.json({
        success: true,
        data: { removed_count: 0 },
        message: 'No questions found to deduplicate'
      });
    }

    let totalRemoved = 0;

    // Process each question
    for (const question of questions) {
      if (!question.answers || question.answers.length <= 1) {
        continue; // No duplicates possible
      }

      // Group answers by text (case-insensitive)
      const answerGroups = new Map<string, any[]>();
      
      question.answers.forEach(answer => {
        const key = answer.answer_text.toLowerCase().trim();
        if (!answerGroups.has(key)) {
          answerGroups.set(key, []);
        }
        answerGroups.get(key)!.push(answer);
      });

      // For each group with duplicates, keep the best one and remove others
      for (const [text, group] of answerGroups) {
        if (group.length <= 1) {
          continue; // No duplicates
        }

        // Sort by priority: approved > pending > rejected, then by confidence, then by creation date
        const sortedGroup = group.sort((a, b) => {
          const statusPriority = { approved: 3, pending: 2, rejected: 1 };
          const aStatus = statusPriority[a.status as keyof typeof statusPriority] || 0;
          const bStatus = statusPriority[b.status as keyof typeof statusPriority] || 0;
          
          if (aStatus !== bStatus) {
            return bStatus - aStatus;
          }
          
          const confidenceDiff = (b.confidence || 0) - (a.confidence || 0);
          if (Math.abs(confidenceDiff) > 0.01) {
            return confidenceDiff;
          }
          
          // If still tied, keep the oldest (first created)
          return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
        });

        const keepAnswer = sortedGroup[0];
        const removeAnswers = sortedGroup.slice(1);

        // Delete duplicate answers
        if (removeAnswers.length > 0) {
          const idsToRemove = removeAnswers.map(a => a.id);
          
          const { error: deleteError } = await supabase
            .from('answers')
            .delete()
            .in('id', idsToRemove);

          if (deleteError) {
            console.error(`Error deleting duplicate answers for question ${question.id}:`, deleteError);
          } else {
            totalRemoved += removeAnswers.length;
            console.log(`Removed ${removeAnswers.length} duplicate answers for question: "${question.canonical_text}"`);
          }
        }
      }
    }

    console.log(`Deduplication complete. Removed ${totalRemoved} duplicate answers.`);

    return NextResponse.json({
      success: true,
      data: { removed_count: totalRemoved },
      message: `Successfully removed ${totalRemoved} duplicate answers`
    });

  } catch (error) {
    console.error('Deduplication error:', error);
    return NextResponse.json(
      { 
        success: false, 
        error: error instanceof Error ? error.message : 'Deduplication failed' 
      },
      { status: 500 }
    );
  }
}
