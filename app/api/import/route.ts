import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { generateEmbeddings, insertQuestionsWithEmbeddings } from '@/lib/embeddings';
import Papa from 'papaparse';
import type { ApiResponse, ImportData } from '@/lib/types';

export async function POST(request: NextRequest): Promise<NextResponse<ApiResponse<{ imported_count: number }>>> {
  try {
    const formData = await request.formData();
    const file = formData.get('file') as File;

    if (!file) {
      return NextResponse.json(
        { success: false, error: 'No file provided' },
        { status: 400 }
      );
    }

    // Parse file based on type
    const fileExtension = file.name.split('.').pop()?.toLowerCase();
    let importData: ImportData;

    if (fileExtension === 'csv') {
      // Parse CSV
      const text = await file.text();
      const result = Papa.parse(text, {
        header: true,
        skipEmptyLines: true,
      });

      if (result.errors.length > 0) {
        return NextResponse.json(
          { success: false, error: `CSV parsing error: ${result.errors[0].message}` },
          { status: 400 }
        );
      }

      importData = {
        questions: result.data.map((row: any) => ({
          question_text: row.question || row.Question || '',
          answer_text: row.answer || row.Answer || '',
          confidence: parseFloat(row.confidence || row.Confidence || '1.0'),
        })).filter(q => q.question_text && q.answer_text),
      };
    } else if (fileExtension === 'json') {
      // Parse JSON
      const text = await file.text();
      const jsonData = JSON.parse(text);

      if (jsonData.data && Array.isArray(jsonData.data)) {
        importData = {
          questions: jsonData.data.map((item: any) => ({
            question_text: item.question || '',
            answer_text: item.answer || '',
            confidence: parseFloat(item.confidence || '1.0'),
          })).filter((q: any) => q.question_text && q.answer_text),
        };
      } else if (Array.isArray(jsonData)) {
        importData = {
          questions: jsonData.map((item: any) => ({
            question_text: item.question || '',
            answer_text: item.answer || '',
            confidence: parseFloat(item.confidence || '1.0'),
          })).filter((q: any) => q.question_text && q.answer_text),
        };
      } else {
        return NextResponse.json(
          { success: false, error: 'Invalid JSON format' },
          { status: 400 }
        );
      }
    } else {
      return NextResponse.json(
        { success: false, error: 'Unsupported file type. Please upload a CSV or JSON file.' },
        { status: 400 }
      );
    }

    if (importData.questions.length === 0) {
      return NextResponse.json(
        { success: false, error: 'No valid Q&A pairs found in the file' },
        { status: 400 }
      );
    }

    // Generate embeddings for questions
    const questions = importData.questions.map(q => q.question_text);
    const embeddings = await generateEmbeddings(questions);

    // Prepare questions for insertion
    const questionsToInsert = importData.questions.map((q, index) => ({
      text: q.question_text,
      embedding: embeddings[index],
    }));

    // Insert questions
    const questionIds = await insertQuestionsWithEmbeddings(questionsToInsert);

    // Insert answers
    const answersToInsert = importData.questions.map((q, index) => ({
      question_id: questionIds[index],
      answer_text: q.answer_text,
      confidence: q.confidence,
      status: 'approved', // Auto-approve imported answers
      is_canonical: true, // Imported answers are canonical
    }));

    const { error: answerError } = await supabase
      .from('answers')
      .insert(answersToInsert);

    if (answerError) {
      console.error('Error inserting answers:', answerError);
      return NextResponse.json(
        { success: false, error: 'Failed to import answers' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      data: { imported_count: importData.questions.length },
      message: `Successfully imported ${importData.questions.length} Q&A pairs`,
    });

  } catch (error) {
    console.error('Import error:', error);
    return NextResponse.json(
      { 
        success: false, 
        error: error instanceof Error ? error.message : 'Import failed' 
      },
      { status: 500 }
    );
  }
}
