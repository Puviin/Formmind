import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import type { LibraryResponse, ApiResponse } from '@/lib/types';

export async function GET(request: NextRequest): Promise<NextResponse<ApiResponse<LibraryResponse>>> {
  try {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status') || 'all';
    const search = searchParams.get('search') || '';
    const page = parseInt(searchParams.get('page') || '1');
    const limit = parseInt(searchParams.get('limit') || '50');
    const offset = (page - 1) * limit;

    // Build base query to get all questions with their answers
    let query = supabase
      .from('questions')
      .select(`
        *,
        answers (
          *,
          source_document:documents (
            id,
            filename,
            file_type,
            upload_date
          )
        )
      `)
      .order('created_at', { ascending: false });

    // Apply search filter
    if (search) {
      query = query.ilike('canonical_text', `%${search}%`);
    }

    // Get all questions first
    const { data: allQuestions, error } = await query;

    console.log('DEBUG: Library query status filter:', status);
    console.log('DEBUG: All questions fetched:', allQuestions?.length || 0);
    console.log('DEBUG: Sample question:', allQuestions?.[0]);

    if (error) {
      console.error('Database error:', error);
      return NextResponse.json(
        { success: false, error: 'Failed to fetch questions' },
        { status: 500 }
      );
    }

    // Filter questions based on status
    let filteredQuestions = allQuestions || [];
    
    if (status !== 'all') {
      filteredQuestions = allQuestions?.filter(question => 
        question.answers?.some(answer => answer.status === status)
      ) || [];
    }

    // Apply pagination
    const paginatedQuestions = filteredQuestions.slice(offset, offset + limit);

    // Deduplicate answers for each question
    const deduplicatedQuestions = paginatedQuestions.map(question => {
      if (!question.answers || question.answers.length === 0) {
        return {
          ...question,
          answer_count: 0,
        };
      }

      // Group answers by text to identify duplicates
      const answerGroups = new Map<string, any[]>();
      
      question.answers.forEach(answer => {
        const key = answer.answer_text.toLowerCase().trim();
        if (!answerGroups.has(key)) {
          answerGroups.set(key, []);
        }
        answerGroups.get(key)!.push(answer);
      });

      // For each group, keep the best answer
      const deduplicatedAnswers = Array.from(answerGroups.values()).map(group => {
        if (group.length === 1) {
          return group[0];
        }

        // Sort by priority: approved > pending > rejected, then by confidence
        const sortedGroup = group.sort((a, b) => {
          const statusPriority = { approved: 3, pending: 2, rejected: 1 };
          const aStatus = statusPriority[a.status as keyof typeof statusPriority] || 0;
          const bStatus = statusPriority[b.status as keyof typeof statusPriority] || 0;
          
          if (aStatus !== bStatus) {
            return bStatus - aStatus;
          }
          
          return (b.confidence || 0) - (a.confidence || 0);
        });

        return sortedGroup[0];
      });

      return {
        ...question,
        answers: deduplicatedAnswers,
        answer_count: deduplicatedAnswers.length,
      };
    });

    console.log('DEBUG: Deduplication complete. Questions with duplicates removed:', 
      paginatedQuestions.length - deduplicatedQuestions.length);

    return NextResponse.json(deduplicatedQuestions);

  } catch (error) {
    console.error('Library GET error:', error);
    return NextResponse.json(
      { 
        success: false, 
        error: error instanceof Error ? error.message : 'Failed to fetch library data' 
      },
      { status: 500 }
    );
  }
}
