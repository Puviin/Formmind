import OpenAI from 'openai';
import type { ExtractedPair, DocumentStructure } from './types';

// Lazy initialization - create OpenAI instance only when needed
let openai: OpenAI | null = null;

function getOpenAI(): OpenAI {
  if (!openai) {
    if (!process.env.OPENAI_API_KEY) {
      throw new Error('Missing OPENAI_API_KEY environment variable');
    }
    openai = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY,
    });
  }
  return openai;
}

// Retry configuration
const RETRY_CONFIG = {
  maxRetries: 3,
  baseDelay: 1000, // 1 second
  maxDelay: 10000, // 10 seconds
};

// Exponential backoff retry function
async function withRetry<T>(
  operation: () => Promise<T>,
  context: string,
  retries: number = RETRY_CONFIG.maxRetries
): Promise<T> {
  try {
    return await operation();
  } catch (error: unknown) {
    const err = error as { status?: number; message?: string };
    if (retries > 0 && (err.status === 429 || (err.status && err.status >= 500))) {
      const delay = Math.min(
        RETRY_CONFIG.baseDelay * Math.pow(2, RETRY_CONFIG.maxRetries - retries),
        RETRY_CONFIG.maxDelay
      );
      
      console.warn(`${context} failed, retrying in ${delay}ms... (${retries} retries left)`);
      await new Promise(resolve => setTimeout(resolve, delay));
      return withRetry(operation, context, retries - 1);
    }
    
    console.error(`${context} failed:`, error);
    throw error;
  }
}

// Extract Q&A pairs from document text using two-step AI process
export async function extractQAPairs(
  text: string,
  fileType: 'word' | 'excel' | 'csv',
  fileName: string
): Promise<ExtractedPair[]> {
  return withRetry(async () => {
    // Step 1: Analyze document structure
    const structureAnalysis = await analyzeDocumentStructure(text, fileType, fileName);
    
    // Step 2: Extract Q&A pairs based on structure
    const extractionPrompt = buildExtractionPrompt(text, structureAnalysis, fileType);
    
    const response = await getOpenAI().chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        {
          role: 'system',
          content: `You are an expert at extracting question-answer pairs from documents. You must extract BOTH table-based AND non-table form field Q&A pairs.

Return a JSON object with a "pairs" property containing an array of Q&A pairs.

Expected format:
{
  "pairs": [
    {
      "question_text": "The question text",
      "answer_text": "The corresponding answer",
      "confidence": 0.85,
      "context": "Found in Supplier Information section at the top of the form, labeled 'Company Name:' with filled value following the label."
    }
  ]
}

EXTRACT TWO TYPES OF Q&A PAIRS:

1. TABLE-BASED Q&A (Excel/CSV/Word tables):
   - Column headers become questions
   - Row data becomes answers
   - Example: Header "Phone", Row "Sarah Chen" → "What is Sarah Chen's phone number?"
   - For multi-column tables, create Q&A pairs for EVERY cell

2. FORM FIELD Q&A (Non-table form elements):
   - Labels followed by blanks (___) → "What is the [label]?" + answer if present
   - "Company Name: ___" → "What is the company name?" + answer
   - "Address: ___" → "What is the address?" + answer
   - Checkboxes "☐ Statement" → "Is [statement]?" + Yes/No
   - "☐ Documented Quality Policy" → "Is there a documented quality policy?" + Yes/No
   - Any label-value pairs throughout the document

CRITICAL: Extract BOTH types! Don't focus only on tables.

CONTEXT GENERATION:
For each Q&A pair, provide a "context" field explaining:
- Where in the document the answer was found (section, table, paragraph)
- What type of field it was (label+blank, checkbox, table cell)
- Any relevant surrounding information
- Why this is the appropriate answer for this question

Guidelines:
- Convert labels to questions (e.g., "Company Name" → "What is the company name?")
- For checkboxes, convert to Yes/No questions
- High confidence (0.9-1.0) for clear Q&A patterns
- Medium confidence (0.7-0.8) for some ambiguity
- Low confidence (0.5-0.6) for unclear patterns
- Extract ALL form fields, not just table entries
- Always include context explaining where/why the answer was found`
        },
        {
          role: 'user',
          content: extractionPrompt
        }
      ],
      response_format: { type: 'json_object' },
      temperature: 0.2,
    });

    const content = response.choices[0]?.message?.content;
    if (!content) {
      throw new Error('No response from OpenAI');
    }

    console.log('OpenAI response content:', content);

    const parsed = JSON.parse(content);
    console.log('Parsed response:', parsed);
    
    // Debug document structure
    console.log('Document has tables:', structureAnalysis.has_tables);
    console.log('Table count:', structureAnalysis.tables?.length || 0);
    console.log('Fillable areas count:', structureAnalysis.fillable_areas?.length || 0);
    
    if (structureAnalysis.tables) {
      structureAnalysis.tables.forEach((table, i) => {
        console.log(`Table ${i + 1}:`, {
          location: table.location,
          headers: table.headers,
          rows: table.row_count,
          type: table.table_type
        });
      });
    }
    
    if (structureAnalysis.fillable_areas) {
      console.log('Non-table form fields found:');
      structureAnalysis.fillable_areas.forEach((area, i) => {
        console.log(`  Field ${i + 1}: "${area.text}" (${area.type})`);
      });
    }
    
    if (!parsed.pairs || !Array.isArray(parsed.pairs)) {
      console.error('Invalid response structure. Expected {pairs: [...]}, got:', parsed);
      throw new Error('Invalid response format from OpenAI');
    }

    console.log(`Extracted ${parsed.pairs.length} Q&A pairs from document`);
    
    // Debug extracted pairs by type
    const tablePairs = parsed.pairs.filter((pair: any) => 
      pair.question_text?.toLowerCase().includes('control method') ||
      pair.question_text?.toLowerCase().includes('frequency') ||
      pair.question_text?.toLowerCase().includes('responsible person')
    );
    const formPairs = parsed.pairs.filter((pair: any) => 
      pair.question_text?.toLowerCase().includes('company name') ||
      pair.question_text?.toLowerCase().includes('address') ||
      pair.question_text?.toLowerCase().includes('contact person') ||
      pair.question_text?.toLowerCase().includes('certification') ||
      pair.question_text?.toLowerCase().includes('quality policy') ||
      pair.question_text?.toLowerCase().includes('audits') ||
      pair.question_text?.toLowerCase().includes('management reviews')
    );
    
    console.log(`Table-based pairs: ${tablePairs.length}`);
    console.log(`Form field pairs: ${formPairs.length}`);
    console.log('Sample form field pairs:', formPairs.slice(0, 3));
    
    return parsed.pairs as ExtractedPair[];
  }, 'extractQAPairs');
}

// Analyze document structure to identify Q&A patterns
async function analyzeDocumentStructure(
  text: string,
  fileType: 'word' | 'excel' | 'csv',
  fileName: string
): Promise<DocumentStructure> {
  const analysisPrompt = `Analyze this ${fileType} document and identify BOTH TABLE STRUCTURES AND NON-TABLE FORM FIELDS.

Document: ${fileName}
Content: ${text.substring(0, 3000)}

ANALYZE TWO AREAS:

1. TABLE STRUCTURES:
   - Identify table headers (usually in first row or bold text)
   - Count table columns and rows
   - Detect table type: Simple 2-column, Multi-column with headers, Nested/complex

2. NON-TABLE FORM FIELDS:
   - Labels followed by blanks (___)
   - Checkbox patterns (☐ Statement)
   - Field patterns like "Name: ___"
   - Any label-value pairs

Return JSON:
{
  "type": "${fileType}",
  "has_tables": true/false,
  "tables": [
    {
      "location": "Sheet1" or "paragraph 5-10",
      "headers": ["Column1", "Column2", "Column3"],
      "row_count": 5,
      "table_type": "multi_column_with_headers"
    }
  ],
  "fields": [
    {
      "id": "field1",
      "type": "text",
      "location": {"row": 1, "column": 1},
      "question": "What is your name?",
      "formatting": {"bold": true}
    }
  ],
  "fillable_areas": [
    {
      "text": "Name: _____",
      "position": {"paragraph_index": 1},
      "type": "text"
    },
    {
      "text": "☐ Documented Quality Policy",
      "position": {"paragraph_index": 3},
      "type": "checkbox"
    }
  ]
}`;

  const response = await getOpenAI().chat.completions.create({
    model: 'gpt-4o-mini',
    messages: [
      {
        role: 'system',
        content: 'You are an expert at analyzing document structure. Return valid JSON only.'
      },
      {
        role: 'user',
        content: analysisPrompt
      }
    ],
    response_format: { type: 'json_object' },
    temperature: 0.1,
  });

  const content = response.choices[0]?.message?.content;
  if (!content) {
    throw new Error('No structure analysis response');
  }

  return JSON.parse(content) as DocumentStructure;
}

// Build extraction prompt based on structure analysis
function buildExtractionPrompt(
  text: string,
  structure: DocumentStructure,
  fileType: string
): string {
  const tableInstructions = `
CRITICAL: This document contains TABLES. Extract Q&A pairs from tables as follows:

For tables with format:
Headers: Company Name | Address | Phone | Email
Data:    TechBridge   | 123 Main | 555-1234 | info@tech.com

Extract as:
- "What is the company name?" → "TechBridge"
- "What is the address?" → "123 Main"
- "What is the phone number?" → "555-1234"
- "What is the email?" → "info@tech.com"

For multi-row tables:
Headers: Process | Control Method | Frequency
Row 2:   Engineering Design | Peer review | Daily
Row 3:   Procurement | Supplier evaluation | Monthly

Extract each row as a set:
- "What is the control method for Engineering Design?" → "Peer review"
- "What is the frequency for Engineering Design?" → "Daily"
- "What is the control method for Procurement?" → "Supplier evaluation"
- "What is the frequency for Procurement?" → "Monthly"

TABLE PARSING RULES:
1. Convert headers to questions by adding context from the row
2. Each cell intersection (header × row) becomes a Q&A pair
3. Use high confidence (0.85-0.95) for clear table structures
4. Include the row context in the question for multi-row tables
`;

  return `Extract question-answer pairs from this ${fileType} document.

${tableInstructions}

Document structure analysis:
${JSON.stringify(structure, null, 2)}

Full document text:
${text}

Extract all clear question-answer pairs. Return JSON array with:
- question_text: The question
- answer_text: The answer
- confidence: 0.0-1.0 based on clarity

Focus heavily on the table structures identified in the document analysis.`;
}

// Generate embeddings for text
export async function generateEmbedding(text: string): Promise<number[]> {
  return withRetry(async () => {
    const response = await getOpenAI().embeddings.create({
      model: 'text-embedding-3-small',
      input: text,
    });

    return response.data[0].embedding;
  }, 'generateEmbedding');
}

// Generate embeddings for multiple texts
export async function generateEmbeddings(texts: string[]): Promise<number[][]> {
  return withRetry(async () => {
    const response = await getOpenAI().embeddings.create({
      model: 'text-embedding-3-small',
      input: texts,
    });

    return response.data.map(item => item.embedding);
  }, 'generateEmbeddings');
}

// Extract questions from blank form
export async function extractQuestionsFromBlankForm(
  text: string,
  fileType: 'word' | 'excel' | 'csv',
  fileName: string
): Promise<string[]> {
  return withRetry(async () => {
    const prompt = `Extract ALL questions from this blank ${fileType} form. Look carefully for any text that asks for information.

Document: ${fileName}
Content: ${text}

Return a JSON object with a "questions" property containing an array of question strings.

Expected format:
{
  "questions": ["What is your name?", "What is your email?", ...]
}

CRITICAL: Be extremely thorough and extract EVERY possible question. Look for:

1. STANDARD FORM FIELDS:
   - "Company Name:" → "What is your company name?"
   - "Address:" → "What is your address?"
   - "Phone:" → "What is your phone number?"
   - "Email:" → "What is your email address?"
   - "Contact Person:" → "Who is your contact person?"
   - "Position:" → "What is the position of the contact person?"

2. CERTIFICATION FIELDS:
   - "Certification Body:" → "What is the name of the certification body?"
   - "Certificate Number:" → "What is your certificate number?"
   - "Expiry Date:" → "What is the expiry date of your certification?"

3. QUALITY MANAGEMENT FIELDS:
   - "☐ Documented Quality Policy" → "Is there a documented quality policy?"
   - "☐ Internal Audits Conducted" → "Are internal audits conducted?"
   - "☐ Management Reviews Performed" → "Are management reviews performed?"

4. TABLE-BASED FIELDS (Process Controls):
   - "Process" column → "What is the process?"
   - "Control Method" column → "What is the control method?"
   - "Frequency" column → "What is the frequency?"
   - "Responsible Person" column → "Who is the responsible person?"

5. DECLARATION FIELDS:
   - "☐ I confirm that..." → "Do you confirm that the information provided is accurate and up-to-date?"

6. SIGNATURE FIELDS:
   - "Signature:" → "What is your signature?"
   - "Date:" → "What is the date?"

Guidelines:
- Extract questions ending with '?' or followed by colons
- Look for form fields, labels, and prompts that ask for information
- Include questions even if they don't end with '?'
- Convert ALL labels to questions (e.g., "Company Name:" → "What is your company name?")
- Look for checkboxes, radio buttons, and text fields that need answers
- Include yes/no questions and multiple choice questions
- For tables, create questions for EACH column header
- For multi-row tables, create questions for each row's fields
- Ignore blank lines, underscores, and answer fields
- Focus on actual questions, not instructions
- Be extremely thorough - extract ALL questions you can find
- If you see form fields without clear questions, create questions for them
- Count should be around 20-30 questions for a comprehensive form
- Return {"questions": []} only if absolutely no questions found`;

    const response = await getOpenAI().chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        {
          role: 'system',
          content: `You are an expert at extracting questions from blank forms. You must be extremely thorough and extract EVERY possible question.

CRITICAL REQUIREMENTS:
- Extract ALL form fields, labels, and prompts that ask for information
- Convert labels to questions (e.g., "Company Name:" → "What is your company name?")
- Include table column headers as questions
- Include checkbox statements as yes/no questions
- Include signature and date fields
- Be comprehensive - aim for 20-30 questions for a detailed form
- Return valid JSON object with questions array`
        },
        {
          role: 'user',
          content: prompt
        }
      ],
      response_format: { type: 'json_object' },
      temperature: 0.1,
    });

    const content = response.choices[0]?.message?.content;
    if (!content) {
      throw new Error('No response from OpenAI');
    }

    console.log('Questions extraction response:', content);

    const parsed = JSON.parse(content);
    console.log('Parsed questions:', parsed);
    console.log('Total questions extracted:', parsed.questions?.length || 0);
    
    if (parsed.questions && parsed.questions.length > 0) {
      console.log('Sample questions:', parsed.questions.slice(0, 5));
      console.log('All questions extracted:');
      parsed.questions.forEach((q, i) => console.log(`${i + 1}. ${q}`));
    } else {
      console.log('❌ NO QUESTIONS EXTRACTED!');
    }
    
    return parsed.questions || [];
  }, 'extractQuestionsFromBlankForm');
}

// Validate filled document quality
export async function validateFilledDocument(
  originalText: string,
  filledText: string
): Promise<{ confidence: number; issues: string[] }> {
  return withRetry(async () => {
    const prompt = `Compare these two documents and assess the quality of the filled version.

Original (blank form):
${originalText.substring(0, 1000)}...

Filled version:
${filledText.substring(0, 1000)}...

Return JSON:
{
  "confidence": 0.85,
  "issues": ["Issue 1", "Issue 2"]
}

Assess:
- Are all questions answered appropriately?
- Is the formatting preserved?
- Are the answers relevant and complete?
- Any obvious errors or missing information?`;

    const response = await getOpenAI().chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        {
          role: 'system',
          content: 'You are an expert at document quality assessment. Return valid JSON only.'
        },
        {
          role: 'user',
          content: prompt
        }
      ],
      response_format: { type: 'json_object' },
      temperature: 0.1,
    });

    const content = response.choices[0]?.message?.content;
    if (!content) {
      throw new Error('No validation response');
    }

    return JSON.parse(content);
  }, 'validateFilledDocument');
}
