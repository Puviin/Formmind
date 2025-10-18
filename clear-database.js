const { createClient } = require('@supabase/supabase-js');

// You'll need to set these environment variables or replace with your actual values
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'YOUR_SUPABASE_URL';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'YOUR_SUPABASE_KEY';

// Initialize Supabase client
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

async function clearDatabase() {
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
      return;
    }
    
    // Delete all questions
    console.log('Deleting questions...');
    const { error: questionsError } = await supabase
      .from('questions')
      .delete()
      .neq('id', '00000000-0000-0000-0000-000000000000'); // Delete all rows
    
    if (questionsError) {
      console.error('Error deleting questions:', questionsError);
      return;
    }
    
    // Delete all documents
    console.log('Deleting documents...');
    const { error: documentsError } = await supabase
      .from('documents')
      .delete()
      .neq('id', '00000000-0000-0000-0000-000000000000'); // Delete all rows
    
    if (documentsError) {
      console.error('Error deleting documents:', documentsError);
      return;
    }
    
    console.log('✅ Database cleared successfully!');
    console.log('All documents, questions, and answers have been removed.');
    
  } catch (error) {
    console.error('Error clearing database:', error);
  }
}

clearDatabase();
