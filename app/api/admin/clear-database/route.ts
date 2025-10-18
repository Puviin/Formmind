import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';

export async function POST(request: NextRequest) {
  try {
    console.log('🗑️ Starting database clear...');
    
    // Delete all answers first (due to foreign key constraints)
    console.log('Deleting answers...');
    const { error: answersError } = await supabase
      .from('answers')
      .delete()
      .neq('id', '00000000-0000-0000-0000-000000000000'); // Delete all rows
    
    if (answersError) {
      console.error('Error deleting answers:', answersError);
      return NextResponse.json({ error: 'Failed to delete answers' }, { status: 500 });
    }
    
    // Delete all questions
    console.log('Deleting questions...');
    const { error: questionsError } = await supabase
      .from('questions')
      .delete()
      .neq('id', '00000000-0000-0000-0000-000000000000'); // Delete all rows
    
    if (questionsError) {
      console.error('Error deleting questions:', questionsError);
      return NextResponse.json({ error: 'Failed to delete questions' }, { status: 500 });
    }
    
    // Delete all documents
    console.log('Deleting documents...');
    const { error: documentsError } = await supabase
      .from('documents')
      .delete()
      .neq('id', '00000000-0000-0000-0000-000000000000'); // Delete all rows
    
    if (documentsError) {
      console.error('Error deleting documents:', documentsError);
      return NextResponse.json({ error: 'Failed to delete documents' }, { status: 500 });
    }
    
    console.log('✅ Database cleared successfully!');
    
    return NextResponse.json({ 
      success: true, 
      message: 'Database cleared successfully! All documents, questions, and answers have been removed.' 
    });
    
  } catch (error) {
    console.error('Error clearing database:', error);
    return NextResponse.json({ error: 'Failed to clear database' }, { status: 500 });
  }
}
