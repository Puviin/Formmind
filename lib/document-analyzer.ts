import { extractQAPairs, extractQuestionsFromBlankForm } from './openai';
import { parseDocument } from './parsers';
import type { DocumentStructure, ExtractedPair } from './types';

// Analyze document structure for Q&A extraction
export async function analyzeDocumentForQA(
  buffer: ArrayBuffer,
  fileType: 'docx' | 'xlsx' | 'csv',
  fileName: string
): Promise<{
  pairs: ExtractedPair[];
  structure: DocumentStructure;
  metadata: {
    processing_time: number;
    file_size: number;
    sheet_names?: string[];
    row_counts?: { [sheetName: string]: number };
  };
}> {
  const startTime = Date.now();
  
  try {
    // Parse document to get text and structure
    const { text, structure } = await parseDocument(buffer, fileType);
    
    console.log('DEBUG: Document text length:', text.length);
    console.log('DEBUG: Document text preview (first 1000 chars):', text.substring(0, 1000));
    console.log('DEBUG: Document structure:', structure);
    
    // Log table information if available
    if (structure?.tables && structure.tables.length > 0) {
      console.log('DEBUG: Found tables:', structure.tables.map(t => ({
        location: t.location,
        headers: t.headers,
        rowCount: t.row_count
      })));
    }
    
    // Extract Q&A pairs using AI
    const pairs = await extractQAPairs(text, fileType, fileName);
    
    const processingTime = Date.now() - startTime;
    
    // Extract metadata
    const metadata = {
      processing_time: processingTime,
      file_size: buffer.byteLength,
      sheet_names: structure?.sheets?.map(s => s.name),
      row_counts: structure?.sheets?.reduce((acc, sheet) => {
        acc[sheet.name] = sheet.row_count;
        return acc;
      }, {} as { [sheetName: string]: number }),
    };
    
    return {
      pairs,
      structure: structure || { type: fileType, fields: [] },
      metadata,
    };
  } catch (error) {
    console.error('Error analyzing document for QA:', error);
    throw new Error(`Failed to analyze document: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

// Analyze blank form to extract questions
export async function analyzeBlankForm(
  buffer: ArrayBuffer,
  fileType: 'docx' | 'xlsx' | 'csv',
  fileName: string
): Promise<{
  questions: string[];
  structure: DocumentStructure;
  metadata: {
    processing_time: number;
    file_size: number;
    question_count: number;
  };
}> {
  const startTime = Date.now();
  
  try {
    // Parse document to get text and structure
    const { text, structure } = await parseDocument(buffer, fileType);
    
    console.log('Document text preview (first 1000 chars):', text.substring(0, 1000));
    console.log('Document structure:', structure);
    
    // Enhanced debugging for question extraction
    console.log('=== QUESTION EXTRACTION DEBUG ===');
    console.log('Full document text length:', text.length);
    console.log('Document text (first 2000 chars):', text.substring(0, 2000));
    console.log('Document structure info:', JSON.stringify(structure, null, 2));
    
    // Check for table content in text
    if (text.includes('Process') || text.includes('Control Method')) {
      console.log('✅ Table content detected in text');
    } else {
      console.log('❌ No table content detected in text');
    }
    
    // Check for specific patterns
    const patterns = [
      'Company Name:', 'Address:', 'Phone:', 'Email:',
      'Process', 'Control Method', 'Frequency', 'Responsible Person',
      'Signature:', 'Date:', 'Declaration:'
    ];
    
    patterns.forEach(pattern => {
      if (text.includes(pattern)) {
        console.log(`✅ Found pattern: "${pattern}"`);
      } else {
        console.log(`❌ Missing pattern: "${pattern}"`);
      }
    });
    
    // Extract questions using AI
    const questions = await extractQuestionsFromBlankForm(text, fileType, fileName);
    
    const processingTime = Date.now() - startTime;
    
    const metadata = {
      processing_time: processingTime,
      file_size: buffer.byteLength,
      question_count: questions.length,
    };
    
    // Map file types to document structure types
    const structureType = fileType === 'docx' ? 'word' : fileType === 'xlsx' ? 'excel' : fileType;
    
    return {
      questions,
      structure: structure || { type: structureType, fields: [] },
      metadata,
    };
  } catch (error) {
    console.error('Error analyzing blank form:', error);
    throw new Error(`Failed to analyze blank form: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

// Detect document type and validate
export function detectDocumentType(fileName: string): 'docx' | 'xlsx' | 'csv' | null {
  const extension = fileName.split('.').pop()?.toLowerCase();
  
  switch (extension) {
    case 'docx':
      return 'docx';
    case 'xlsx':
      return 'xlsx';
    case 'csv':
      return 'csv';
    default:
      return null;
  }
}

// Validate document for processing
export function validateDocument(
  fileName: string,
  fileSize: number,
  maxSizeMB: number = 10
): { valid: boolean; error?: string } {
  // Check file type
  const fileType = detectDocumentType(fileName);
  if (!fileType) {
    return {
      valid: false,
      error: 'Unsupported file type. Please upload a .docx, .xlsx, or .csv file.',
    };
  }
  
  // Check file size
  const maxSizeBytes = maxSizeMB * 1024 * 1024;
  if (fileSize > maxSizeBytes) {
    return {
      valid: false,
      error: `File size exceeds ${maxSizeMB}MB limit. Please upload a smaller file.`,
    };
  }
  
  return { valid: true };
}

// Extract document metadata
export function extractDocumentMetadata(
  fileName: string,
  fileSize: number,
  fileType: 'docx' | 'xlsx' | 'csv'
): {
  filename: string;
  file_type: string;
  file_size: number;
  upload_date: string;
} {
  return {
    filename: fileName,
    file_type: fileType,
    file_size: fileSize,
    upload_date: new Date().toISOString(),
  };
}

// Analyze extraction results for quality
export function analyzeExtractionQuality(pairs: ExtractedPair[]): {
  quality_score: number;
  issues: string[];
  recommendations: string[];
} {
  const issues: string[] = [];
  const recommendations: string[] = [];
  
  // Check for empty results
  if (pairs.length === 0) {
    issues.push('No Q&A pairs found in document');
    recommendations.push('Verify document contains clear question-answer pairs');
    return { quality_score: 0, issues, recommendations };
  }
  
  // Check confidence scores
  const lowConfidencePairs = pairs.filter(p => p.confidence < 0.7);
  if (lowConfidencePairs.length > 0) {
    issues.push(`${lowConfidencePairs.length} pairs have low confidence scores`);
    recommendations.push('Review low-confidence pairs in the Answer Library');
  }
  
  // Check for duplicate questions
  const questions = pairs.map(p => p.question_text.toLowerCase());
  const uniqueQuestions = new Set(questions);
  if (questions.length !== uniqueQuestions.size) {
    issues.push('Duplicate questions detected');
    recommendations.push('Consider merging similar questions');
  }
  
  // Check for very short answers
  const shortAnswers = pairs.filter(p => p.answer_text.length < 3);
  if (shortAnswers.length > 0) {
    issues.push(`${shortAnswers.length} answers are very short`);
    recommendations.push('Review short answers for completeness');
  }
  
  // Calculate quality score
  let qualityScore = 1.0;
  qualityScore -= issues.length * 0.2;
  qualityScore -= lowConfidencePairs.length / pairs.length * 0.3;
  qualityScore = Math.max(0, qualityScore);
  
  return {
    quality_score: qualityScore,
    issues,
    recommendations,
  };
}

// Generate extraction summary
export function generateExtractionSummary(
  pairs: ExtractedPair[],
  processingTime: number,
  fileSize: number
): {
  total_pairs: number;
  processing_time: number;
  file_size: number;
  average_confidence: number;
  quality_analysis: ReturnType<typeof analyzeExtractionQuality>;
} {
  const averageConfidence = pairs.length > 0 
    ? pairs.reduce((sum, p) => sum + p.confidence, 0) / pairs.length 
    : 0;
  
  const qualityAnalysis = analyzeExtractionQuality(pairs);
  
  return {
    total_pairs: pairs.length,
    processing_time: processingTime,
    file_size: fileSize,
    average_confidence: averageConfidence,
    quality_analysis: qualityAnalysis,
  };
}
