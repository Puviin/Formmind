import { NextRequest, NextResponse } from 'next/server';
import { uploadFileToStorage } from '@/lib/supabase';
import { analyzeBlankForm } from '@/lib/document-analyzer';
import { generateEmbeddings, findBestMatch, findBestMatchWithFuzzy } from '@/lib/embeddings';
import { fillDocument, getContentType } from '@/lib/document-filler';
import { validateAutoFillResult, generateQualityReport } from '@/lib/document-validator';
import { mapAnswersToDocumentFields } from '@/lib/document-field-mapper';
import { detectFillableFieldsWithAI } from '@/lib/document-field-detector';
import { parseDocument } from '@/lib/parsers';
import type { AutoFillResponse, ApiResponse, QuestionMatch, AutoFillResult } from '@/lib/types';

export async function POST(request: NextRequest): Promise<NextResponse<ApiResponse<AutoFillResponse>>> {
  try {
    const formData = await request.formData();
    const file = formData.get('file') as File;
    const outputFormat = formData.get('outputFormat') as string;

    if (!file) {
      return NextResponse.json(
        { error: 'No file provided' },
        { status: 400 }
      );
    }

    // Auto-detect file type from extension (no longer need output format)
    const fileExtension = file.name.split('.').pop()?.toLowerCase();
    const fileType = fileExtension === 'docx' ? 'docx' : fileExtension === 'xlsx' ? 'xlsx' : fileExtension === 'csv' ? 'csv' : '';
    
    if (!fileType) {
      return NextResponse.json(
        { error: 'Unsupported file type. Must be .docx, .xlsx, or .csv' },
        { status: 400 }
      );
    }

    console.log('Auto-fill request:', { fileName: file.name, fileType });
    console.log('File extension detected:', fileExtension);
    console.log('File type determined:', fileType);

    const startTime = Date.now();

    // Analyze blank form to extract questions
    const buffer = await file.arrayBuffer();
    const { questions, structure } = await analyzeBlankForm(
      buffer,
      file.name.split('.').pop() as 'docx' | 'xlsx' | 'csv',
      file.name
    );

    if (questions.length === 0) {
      return NextResponse.json(
        { 
          error: 'No questions found in the blank form. Please verify the document contains clear questions.' 
        },
        { status: 400 }
      );
    }

    console.log('Found questions:', questions);
    console.log('Number of questions found:', questions.length);
    console.log('Sample questions:', questions.slice(0, 10));
    console.log('All extracted questions:');
    questions.forEach((q, i) => console.log(`${i + 1}. "${q}"`));

    // Check if we have any questions in the knowledge base
    const { supabase } = await import('@/lib/supabase');
    const { data: dbQuestions, error: dbError } = await supabase
      .from('questions')
      .select('id, canonical_text, answers(id, answer_text, status)')
      .limit(5);
    
    console.log('Database check:', {
      questionsInDB: dbQuestions?.length || 0,
      error: dbError?.message,
      sampleQuestions: dbQuestions?.map(q => ({
        text: q.canonical_text,
        answersCount: q.answers?.length || 0
      }))
    });
    
    console.log('All questions in database:');
    dbQuestions?.forEach((q, i) => console.log(`${i + 1}. "${q.canonical_text}" (${q.answers?.length || 0} answers)`));

    // Generate embeddings for questions
    const questionEmbeddings = await generateEmbeddings(questions);
    console.log('Generated embeddings for', questionEmbeddings.length, 'questions');

    // Find best matches for each question
    const matches: QuestionMatch[] = [];
    const unmatchedQuestions: string[] = [];

    for (let i = 0; i < questions.length; i++) {
      const question = questions[i];
      const embedding = questionEmbeddings[i];

      console.log(`DEBUG: Looking for match for question ${i + 1}/${questions.length}: "${question}"`);
      
      // Try a focused set of key variations (reduced from 30+ to 5)
      const questionVariations = [
        question,
        question.toLowerCase(),
        question.replace(/\?$/, ''),
        question.replace(/^what is your /, 'what is the '),
        question.replace(/^what is the /, 'what is your '),
      ];
      
      let bestMatch = null;
      let bestVariation = question;
      
      for (const variation of questionVariations) {
        // Only log if it's a different variation
        if (variation !== question) {
          console.log(`DEBUG: Trying variation: "${variation}"`);
        }
        
        const match = await findBestMatchWithFuzzy(embedding, variation, 0.20, 20);
        if (match && (!bestMatch || match.similarity > bestMatch.similarity)) {
          bestMatch = match;
          bestVariation = variation;
          // Stop trying variations once we find a good match
          if (match.similarity > 0.7) {
            console.log(`DEBUG: Found high-confidence match (${match.similarity}), stopping variations`);
            break;
          }
        }
      }
      
      console.log(`DEBUG: Best match found:`, bestMatch ? `YES (confidence: ${bestMatch.similarity}) using variation: "${bestVariation}"` : 'NO');
      if (bestMatch) {
        console.log(`DEBUG: Match details:`, {
          question: bestMatch.question.canonical_text,
          similarity: bestMatch.similarity,
          answersCount: bestMatch.question.answers?.length || 0
        });
      }
      
      if (bestMatch) {
        // Get the best answer (prioritize approved, then highest confidence)
        const approvedAnswers = bestMatch.question.answers?.filter(a => a.status === 'approved') || [];
        const bestAnswer = approvedAnswers.length > 0 
          ? approvedAnswers.reduce((best, current) => 
              (current.confidence || 0) > (best.confidence || 0) ? current : best
            )
          : bestMatch.question.answers?.reduce((best, current) => 
              (current.confidence || 0) > (best.confidence || 0) ? current : best
            );

        if (bestAnswer) {
          matches.push({
            question,
            answer: bestAnswer.answer_text,
            confidence: bestMatch.similarity,
            source_document: bestAnswer.source_document?.filename,
            is_low_confidence: bestMatch.similarity < 0.75,
          });
        } else {
          unmatchedQuestions.push(question);
        }
      } else {
        unmatchedQuestions.push(question);
      }
    }

    console.log('Matching results:', {
      totalQuestions: questions.length,
      matchesFound: matches.length,
      unmatchedQuestions: unmatchedQuestions.length,
      matchDetails: matches.map(m => ({
        question: m.question,
        answer: m.answer,
        confidence: m.confidence
      }))
    });

    // Create auto-fill result
    const result: AutoFillResult = {
      matches,
      unmatched_questions: unmatchedQuestions,
      summary: {
        total_questions: questions.length,
        matched_count: matches.length,
        unmatched_count: unmatchedQuestions.length,
        low_confidence_count: matches.filter(m => m.is_low_confidence).length,
        overall_confidence: matches.length > 0 
          ? matches.reduce((sum, m) => sum + m.confidence, 0) / matches.length 
          : 0,
      },
    };

    // Check if we have any matches to work with
    if (matches.length === 0) {
      return NextResponse.json(
        { 
          error: `No matching answers found in knowledge base. Please ensure you have uploaded and approved some documents with Q&A pairs first. Found ${questions.length} questions but no matching answers.` 
        },
        { status: 400 }
      );
    }

    // Validate result
    const validation = validateAutoFillResult(result);
    if (!validation.valid) {
      return NextResponse.json(
        { 
          error: `Auto-fill validation failed: ${validation.issues.join(', ')}` 
        },
        { status: 400 }
      );
    }

    // Parse document to get full text and XML for AI mapping
    const { text: documentText } = await parseDocument(buffer, fileType as 'docx' | 'xlsx' | 'csv', file.name);
    
    // Get document XML for enhanced AI field detection (for DOCX files)
    let documentXml = '';
    if (fileType === 'docx') {
      try {
        const JSZip = (await import('jszip')).default;
        const zip = await JSZip.loadAsync(buffer);
        documentXml = await zip.file('word/document.xml')?.async('string') || '';
        console.log('Document XML loaded, length:', documentXml.length);
      } catch (error) {
        console.warn('Could not load document XML:', error);
      }
    }

    // Use enhanced AI to map answers to exact document field locations
    console.log('Mapping answers to document fields with AI...');
    let fieldMap;
    
    if (fileType === 'docx' && documentXml) {
      // Use new AI-powered field detector for DOCX files
      fieldMap = await detectFillableFieldsWithAI(
        documentXml,
        documentText,
        questions,
        matches
      );
    } else {
      // Fall back to original field mapper for other file types
      fieldMap = await mapAnswersToDocumentFields(
        documentText,
        file.name,
        fileType,
        structure,
        questions,
        matches
      );
    }

    console.log('Field mapping complete:', {
      placements: fieldMap.placements.length,
      unplaceable: fieldMap.unplaceable.length
    });

    // Log field mapping details
    if (fieldMap.placements.length > 0) {
      console.log('Field placements:', fieldMap.placements.map(p => ({
        question: p.question,
        answer: p.answer,
        location: p.location,
        pattern: p.pattern?.substring(0, 50) + '...',
        confidence: p.confidence
      })));
    } else {
      console.log('WARNING: No field placements found!');
    }

    // Generate filled document with format preservation
    console.log('Filling document while preserving format...');
    const filledDocument = await fillDocument(buffer, fieldMap, structure, fileType);
    console.log('Document filling complete, size:', filledDocument.length);
    
    // AI-powered verification
    console.log('Running AI quality verification...');
    const { text: filledText } = await parseDocument(
      filledDocument,
      fileType as 'docx' | 'xlsx' | 'csv',
      file.name
    );

    const { validateFilledDocument } = await import('@/lib/openai');
    const verification = await validateFilledDocument(documentText, filledText);

    console.log('Verification:', {
      confidence: verification.confidence,
      issues: verification.issues
    });
    
    // Upload filled document to storage
    const filledFileName = `filled-${Date.now()}-${file.name}`;
    const filledFile = new File([filledDocument], filledFileName, {
      type: getContentType(fileType),
    });
    
    const { url } = await uploadFileToStorage(filledFile, 'form-documents');
    const downloadUrl = url;

    const processingTime = Date.now() - startTime;

    // Generate quality report
    const qualityReport = generateQualityReport(matches, unmatchedQuestions, processingTime);

    const response: AutoFillResponse = {
      result,
      download_url: downloadUrl,
      quality_report: {
        ...qualityReport,
        verification: {
          confidence: verification.confidence,
          issues: verification.issues,
          verified: verification.confidence > 0.8
        }
      },
    };

    return NextResponse.json(response);

  } catch (error) {
    console.error('Auto-fill error:', error);
    return NextResponse.json(
      { 
        error: error instanceof Error ? error.message : 'Auto-fill failed' 
      },
      { status: 500 }
    );
  }
}
