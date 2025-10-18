import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import Papa from 'papaparse';
import type { ApiResponse } from '@/lib/types';

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const { searchParams } = new URL(request.url);
    const format = searchParams.get('format') || 'json';

    if (!['json', 'csv'].includes(format)) {
      return NextResponse.json(
        { success: false, error: 'Invalid format. Must be json or csv.' },
        { status: 400 }
      );
    }

    // Get all approved questions with their canonical answers
    const { data: questions, error } = await supabase
      .from('questions')
      .select(`
        canonical_text,
        answers!inner (
          answer_text,
          confidence,
          source_document:documents (
            filename
          )
        )
      `)
      .eq('answers.status', 'approved')
      .eq('answers.is_canonical', true);

    if (error) {
      console.error('Database error:', error);
      return NextResponse.json(
        { success: false, error: 'Failed to fetch approved Q&A pairs' },
        { status: 500 }
      );
    }

    if (!questions || questions.length === 0) {
      return NextResponse.json(
        { success: false, error: 'No approved Q&A pairs found' },
        { status: 404 }
      );
    }

    // Transform data
    const exportData = questions.map(q => ({
      question: q.canonical_text,
      answer: q.answers[0]?.answer_text || '',
      confidence: q.answers[0]?.confidence || 0,
      source_document: q.answers[0]?.source_document?.filename || '',
    }));

    if (format === 'json') {
      const jsonData = {
        export_date: new Date().toISOString(),
        total_pairs: exportData.length,
        data: exportData,
      };

      return new NextResponse(JSON.stringify(jsonData, null, 2), {
        headers: {
          'Content-Type': 'application/json',
          'Content-Disposition': 'attachment; filename="formmind-library.json"',
        },
      });
    } else {
      // CSV format
      const csv = Papa.unparse(exportData, {
        header: true,
        columns: ['question', 'answer', 'confidence', 'source_document'],
      });

      return new NextResponse(csv, {
        headers: {
          'Content-Type': 'text/csv',
          'Content-Disposition': 'attachment; filename="formmind-library.csv"',
        },
      });
    }

  } catch (error) {
    console.error('Export error:', error);
    return NextResponse.json(
      { 
        success: false, 
        error: error instanceof Error ? error.message : 'Export failed' 
      },
      { status: 500 }
    );
  }
}
