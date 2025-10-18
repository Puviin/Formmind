import OpenAI from 'openai';
import type { DocumentStructure, QuestionMatch, FieldPlacementMap, FieldPlacement } from './types';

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

// Exponential backoff retry function
async function withRetry<T>(
  operation: () => Promise<T>,
  context: string,
  retries: number = 3
): Promise<T> {
  try {
    return await operation();
  } catch (error: unknown) {
    const err = error as { status?: number };
    if (retries > 0 && (err.status === 429 || (err.status && err.status >= 500))) {
      const delay = Math.min(1000 * Math.pow(2, 3 - retries), 10000);
      
      console.warn(`${context} failed, retrying in ${delay}ms... (${retries} retries left)`);
      await new Promise(resolve => setTimeout(resolve, delay));
      return withRetry(operation, context, retries - 1);
    }
    
    console.error(`${context} failed:`, error);
    throw error;
  }
}

/**
 * AI-powered field detection that analyzes document structure and identifies exact field locations
 */
export async function detectFillableFieldsWithAI(
  documentXml: string,
  documentText: string,
  questions: string[],
  matches: QuestionMatch[]
): Promise<FieldPlacementMap> {
  try {
    console.log('🔍 AI-powered field detection starting...');
    console.log('Questions to map:', questions.length);
    console.log('Matches available:', matches.length);

    // Create a map of questions to answers for quick lookup with multiple variations
    const questionAnswerMap = new Map<string, QuestionMatch>();
    
    for (const match of matches) {
      const question = match.question.toLowerCase().trim();
      questionAnswerMap.set(question, match);
      
      // Also add variations for better matching
      const variations = [
        question.replace(/^what is your /, 'what is the '),
        question.replace(/^what is the /, 'what is your '),
        question.replace(/^what is /, 'what '),
        question.replace(/^what /, 'what is '),
        question.replace(/\?$/, ''),
        question + '?',
        question.replace(/company name/, 'company'),
        question.replace(/contact person/, 'contact'),
        question.replace(/phone number/, 'phone'),
        question.replace(/email address/, 'email'),
        question.replace(/control method/, 'method'),
        question.replace(/responsible person/, 'responsible'),
        question.replace(/certification body/, 'certification'),
        question.replace(/certificate number/, 'certificate'),
        question.replace(/expiry date/, 'expiry'),
        question.replace(/quality policy/, 'policy'),
        question.replace(/internal audits/, 'audits'),
        question.replace(/management reviews/, 'reviews'),
      ];
      
      for (const variation of variations) {
        if (variation !== question && !questionAnswerMap.has(variation)) {
          questionAnswerMap.set(variation, match);
        }
      }
    }

    // Build comprehensive AI prompt with both XML structure and parsed text
    const prompt = buildFieldDetectionPrompt(
      documentXml,
      documentText,
      questions,
      matches
    );
    
    console.log('🔍 AI prompt length:', prompt.length);
    console.log('🔍 Document text preview:', documentText.substring(0, 500));
    console.log('🔍 Questions to map:', questions.length);
    console.log('🔍 Matches available:', matches.length);
    
    // Add aggressive debugging to see what we're working with
    console.log('🔍 Sample questions:', questions.slice(0, 5));
    console.log('🔍 Sample matches:', matches.slice(0, 3).map(m => ({ question: m.question, answer: m.answer })));

    console.log('Calling AI for field detection...');
    const response = await withRetry(async () => {
      return await getOpenAI().chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content: `You are an expert at analyzing Word document XML structure and identifying exact field locations for form filling.

CRITICAL TASK: For each question, identify the EXACT location where the answer should be placed in the Word document.

ANALYSIS REQUIREMENTS:
1. Examine the XML structure to understand document layout
2. Identify table structures with precise coordinates (tableIndex, rowIndex, cellIndex)
3. Identify standalone form fields with exact patterns
4. Identify checkbox locations with full text
5. Match questions to locations using semantic understanding

LOCATION TYPES:
- Table fields: Use tableIndex (0-based), rowIndex (1 for first data row), cellIndex (column number)
- Standalone fields: Use paragraph index and exact text pattern
- Checkboxes: Use paragraph index and full checkbox text

SPECIFIC FIELD MAPPINGS:
- "What is your company name?" → Find "Company Name:" field
- "What is your address?" → Find "Address:" field  
- "What is your phone number?" → Find "Phone:" field
- "What is your email address?" → Find "Email:" field
- "Who is your contact person?" → Find "Contact Person:" field
- "What is the position?" → Find "Position:" field
- "What is the certification body?" → Find "Certification Body:" field
- "What is the certificate number?" → Find "Certificate Number:" field
- "What is the expiry date?" → Find "Expiry Date:" field
- "What is the process?" → Find "Process" table column
- "What is the control method?" → Find "Control Method" table column
- "What is the frequency?" → Find "Frequency" table column
- "Who is the responsible person?" → Find "Responsible Person" table column
- "Is there a documented quality policy?" → Find "☐ Documented Quality Policy" checkbox
- "Are internal audits conducted?" → Find "☐ Internal Audits Conducted" checkbox
- "Are management reviews performed?" → Find "☐ Management Reviews Performed" checkbox

VALIDATION RULES:
- Each question must map to a UNIQUE location
- Use high confidence (>0.85) when location is obvious and unique
- Use medium confidence (0.6-0.85) when location is probable but not certain
- Use low confidence (<0.6) when location is uncertain
- If you cannot find a unique location for a question, omit it from placements

Return JSON with placements array containing field placement objects.`
          },
          {
            role: 'user',
            content: prompt
          }
        ],
        temperature: 0.2,
        response_format: { type: 'json_object' }
      });
    }, 'Field detection AI call');

    const content = response.choices[0]?.message?.content;
    if (!content) {
      throw new Error('No response from AI for field detection');
    }

    console.log('AI field detection response received');
    const parsed = JSON.parse(content);
    console.log('Parsed field detection:', JSON.stringify(parsed, null, 2));

    // Validate and transform the response
    const placements: FieldPlacement[] = [];
    const unplaceable: string[] = [];
    const usedLocations = new Set<string>();

    if (parsed.placements && Array.isArray(parsed.placements)) {
      for (const placement of parsed.placements) {
        const question = placement.question?.toLowerCase().trim();
        const match = questionAnswerMap.get(question);

        // Validate pattern format before processing
        if (placement.pattern && placement.location) {
          const isValidPattern = validatePatternFormat(placement.pattern, placement.location.type);
          if (!isValidPattern) {
            console.warn(`⚠️ Invalid pattern format for question: "${question}"`);
            console.warn(`  Pattern: "${placement.pattern}"`);
            console.warn(`  Location type: ${placement.location.type}`);
            console.warn(`  Skipping this placement`);
            continue;
          }
        }

        if (match && placement.location) {
          // Create a unique location key to prevent duplicates
          let locationKey: string;
          
          if (placement.location.type === 'table') {
            // For tables, use precise coordinates only (no pattern needed)
            locationKey = `table-${placement.location.tableIndex}-${placement.location.rowIndex}-${placement.location.cellIndex}`;
          } else if (placement.location.type === 'cell') {
            // For Excel cells, use sheet and coordinates
            locationKey = `cell-${placement.location.sheet || 'default'}-${placement.location.column}${placement.location.row}`;
          } else if (placement.location.type === 'paragraph') {
            // For paragraphs, include pattern hash to distinguish different fields in same paragraph
            const patternHash = placement.pattern ? 
              placement.pattern.replace(/[^a-zA-Z0-9]/g, '').substring(0, 20) : 
              'no-pattern';
            locationKey = `para-${placement.location.index}-${patternHash}`;
          } else {
            // Fallback for unknown types
            locationKey = `unknown-${placement.location.type}-${JSON.stringify(placement.location).replace(/[^a-zA-Z0-9]/g, '').substring(0, 20)}`;
          }

          // Check if this location is already used
          if (usedLocations.has(locationKey)) {
            console.warn(`⚠️ Location ${locationKey} already used, skipping duplicate for question: "${question}"`);
            console.warn(`  Pattern: "${placement.pattern}"`);
            console.warn(`  Location: ${JSON.stringify(placement.location)}`);
            unplaceable.push(match.question);
            continue;
          }

          // Add to used locations
          usedLocations.add(locationKey);
          console.log(`✅ Location ${locationKey} assigned to question: "${question}"`);

          placements.push({
            question: match.question,
            answer: match.answer,
            location: placement.location,
            pattern: placement.pattern || '',
            confidence: typeof placement.confidence === 'number' ? placement.confidence : 0.8
          });
        } else if (question) {
          // Question found but no match in our answers
          const originalQuestion = questions.find(q => 
            q.toLowerCase().trim() === question
          );
          if (originalQuestion) {
            unplaceable.push(originalQuestion);
          }
        }
      }
    }

    // Add any unmatched questions
    for (const question of questions) {
      const questionLower = question.toLowerCase().trim();
      if (!questionAnswerMap.has(questionLower) && !unplaceable.includes(question)) {
        unplaceable.push(question);
      }
    }

    console.log(`AI detected ${placements.length} fields, ${unplaceable.length} unplaceable`);

    // Final validation: ensure no duplicate locations
    const finalLocationCheck = new Set<string>();
    const validatedPlacements: FieldPlacement[] = [];
    const duplicateQuestions: string[] = [];

    for (const placement of placements) {
      const locationKey = placement.location.type === 'table' 
        ? `table-${placement.location.tableIndex}-${placement.location.rowIndex}-${placement.location.cellIndex}`
        : placement.location.type === 'cell'
        ? `cell-${placement.location.sheet || 'default'}-${placement.location.column}${placement.location.row}`
        : placement.location.type === 'paragraph'
        ? `para-${placement.location.index}-${placement.pattern?.replace(/[^a-zA-Z0-9]/g, '').substring(0, 20) || 'no-pattern'}`
        : `unknown-${placement.location.type}-${JSON.stringify(placement.location).replace(/[^a-zA-Z0-9]/g, '').substring(0, 20)}`;

      if (finalLocationCheck.has(locationKey)) {
        console.warn(`⚠️ Final validation: Duplicate location ${locationKey} for question: "${placement.question}"`);
        duplicateQuestions.push(placement.question);
      } else {
        finalLocationCheck.add(locationKey);
        validatedPlacements.push(placement);
      }
    }

    console.log(`Final validation: ${validatedPlacements.length} valid placements, ${duplicateQuestions.length} duplicates removed`);

    return {
      placements: validatedPlacements,
      unplaceable: [...unplaceable, ...duplicateQuestions]
    };

  } catch (error) {
    console.error('Error in AI field detection:', error);
    // Return empty mapping on error
    return {
      placements: [],
      unplaceable: questions
    };
  }
}

/**
 * Build comprehensive AI prompt for field detection
 */
function buildFieldDetectionPrompt(
  documentXml: string,
  documentText: string,
  questions: string[],
  matches: QuestionMatch[]
): string {
  // Limit XML to first 4000 characters to avoid token limits
  const limitedXml = documentXml.length > 4000 ? documentXml.substring(0, 4000) + '\n... (truncated)' : documentXml;
  
  // Limit text to first 2000 characters
  const limitedText = documentText.length > 2000 ? documentText.substring(0, 2000) + '\n... (truncated)' : documentText;

  return `Analyze this Word document and identify EXACT locations where answers should be placed.

DOCUMENT XML STRUCTURE (first 4000 chars):
${limitedXml}

DOCUMENT PARSED TEXT:
${limitedText}

QUESTIONS WITH ANSWERS TO PLACE:
${matches.map((m, i) => `${i + 1}. "${m.question}" → Answer: "${m.answer}"`).join('\n')}

TASK: For EACH question above, identify the EXACT location where the answer should go.

LOCATION IDENTIFICATION RULES:

1. TABLE FIELDS:
   - Find table structures in the XML
   - Identify column headers (like "Process", "Control Method", "Frequency", "Responsible Person")
   - For each question, determine which column it belongs to
   - Provide coordinates: tableIndex (0-based), rowIndex (1 for first data row), cellIndex (column number)
   - Pattern should be just the column header text (e.g., "Control Method")

2. STANDALONE FORM FIELDS:
   - Find labels followed by blanks (like "Company Name: ___", "Address: ___")
   - Identify exact text patterns in the document
   - Provide paragraph index and exact pattern
   - Pattern should include the label and underscores (e.g., "Company Name: ___________________________________________")

3. CHECKBOXES:
   - Find checkbox symbols (☐) with text
   - Identify full checkbox text
   - Determine if answer means checked (☑) or unchecked (☒)
   - Pattern should be the full checkbox text (e.g., "☐ Documented Quality Policy")

4. SEMANTIC MATCHING:
   - "What is your company name?" → Find "Company Name:" field
   - "What is the control method?" → Find "Control Method" table column
   - "Is there a documented quality policy?" → Find "☐ Documented Quality Policy" checkbox
   - "What is your address?" → Find "Address:" field
   - "What is your phone number?" → Find "Phone:" field
   - "What is your email address?" → Find "Email:" field
   - "Who is your contact person?" → Find "Contact Person:" field
   - "What is the position?" → Find "Position:" field
   - "What is the certification body?" → Find "Certification Body:" field
   - "What is the certificate number?" → Find "Certificate Number:" field
   - "What is the expiry date?" → Find "Expiry Date:" field
   - "What is the process?" → Find "Process" table column
   - "What is the frequency?" → Find "Frequency" table column
   - "Who is the responsible person?" → Find "Responsible Person" table column

RETURN JSON FORMAT:
{
  "placements": [
    {
      "question": "what is your company name?",
      "location": {
        "type": "paragraph",
        "index": 5
      },
      "pattern": "Company Name: ___________________________________________",
      "confidence": 0.95
    },
    {
      "question": "what is the control method?",
      "location": {
        "type": "table",
        "tableIndex": 0,
        "rowIndex": 1,
        "cellIndex": 1
      },
      "pattern": "Control Method",
      "confidence": 0.95
    }
  ]
}

CRITICAL: Each question must map to a UNIQUE location. Use high confidence only when the mapping is obvious and unique.`;
}

/**
 * Sanitize pattern for use in location keys
 */
function sanitizePattern(pattern: string): string {
  return pattern
    .replace(/_+/g, '')
    .replace(/[^a-zA-Z0-9\s:]/g, '')
    .trim()
    .substring(0, 50)
    .replace(/\s+/g, '-');
}

/**
 * Validate pattern format based on location type
 */
function validatePatternFormat(pattern: string, locationType: string): boolean {
  if (!pattern || !locationType) return false;
  
  if (locationType === 'table') {
    // Table patterns should be just the header text, no underscores
    return !pattern.includes('_') && !pattern.includes('☐') && pattern.length > 0;
  } else if (locationType === 'paragraph') {
    // Standalone field patterns should include underscores or be checkbox text
    return pattern.includes('_') || pattern.includes('☐') || pattern.includes(':');
  } else if (locationType === 'cell') {
    // Excel cell patterns can be empty or contain placeholder text
    return true; // More lenient for Excel cells
  }
  
  return true; // Default to valid for unknown types
}

/**
 * AI-assisted pattern matching for standalone fields
 */
export async function fillStandaloneFieldWithAI(
  documentXml: string,
  question: string,
  answer: string,
  suggestedPattern: string
): Promise<{ success: boolean; modifiedXml: string }> {
  try {
    // First, try exact pattern match
    if (documentXml.includes(suggestedPattern)) {
      const replacement = suggestedPattern.replace(/_{2,}/g, answer);
      return {
        success: true,
        modifiedXml: documentXml.replace(suggestedPattern, replacement)
      };
    }
    
    // If exact match fails, ask AI to find the right location
    const aiSuggestion = await findFieldLocationWithAI(
      documentXml,
      question,
      answer,
      suggestedPattern
    );
    
    // Apply AI-suggested replacement
    return applyAISuggestedReplacement(documentXml, aiSuggestion);
  } catch (error) {
    console.error('Error in AI-assisted field filling:', error);
    return { success: false, modifiedXml: documentXml };
  }
}

/**
 * Use AI to find field location when exact pattern matching fails
 */
async function findFieldLocationWithAI(
  documentXml: string,
  question: string,
  answer: string,
  suggestedPattern: string
): Promise<{ pattern: string; location: string; confidence: number }> {
  const prompt = `Find the exact location in this Word document XML where the answer should be placed.

Question: "${question}"
Answer: "${answer}"
Suggested Pattern: "${suggestedPattern}"

Document XML (first 2000 chars):
${documentXml.substring(0, 2000)}...

TASK: Identify the exact text pattern in the document where this answer should go.

Look for:
1. Labels followed by blanks (like "Company Name: ___")
2. Table cells that need filling
3. Checkboxes that need to be checked/unchecked

Return JSON:
{
  "pattern": "exact text pattern found in document",
  "location": "description of where it was found",
  "confidence": 0.85
}`;

  const response = await getOpenAI().chat.completions.create({
    model: 'gpt-4o-mini',
    messages: [
      {
        role: 'system',
        content: 'You are an expert at finding exact text patterns in Word document XML. Return valid JSON only.'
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
    throw new Error('No response from AI for field location');
  }

  return JSON.parse(content);
}

/**
 * Apply AI-suggested replacement to document XML
 */
function applyAISuggestedReplacement(
  documentXml: string,
  suggestion: { pattern: string; location: string; confidence: number }
): { success: boolean; modifiedXml: string } {
  try {
    if (suggestion.confidence < 0.6) {
      console.warn(`Low confidence suggestion (${suggestion.confidence}), skipping replacement`);
      return { success: false, modifiedXml: documentXml };
    }

    // Try to apply the suggested pattern replacement
    if (documentXml.includes(suggestion.pattern)) {
      // For different field types, apply appropriate replacement
      let replacement: string;
      
      if (suggestion.pattern.includes('☐')) {
        // Checkbox replacement
        const isChecked = ['yes', 'true', 'checked'].includes(answer.toLowerCase());
        replacement = suggestion.pattern.replace('☐', isChecked ? '☑' : '☒');
      } else if (suggestion.pattern.includes('_')) {
        // Text field with underscores
        replacement = suggestion.pattern.replace(/_{2,}/g, answer);
      } else {
        // Direct text replacement
        replacement = answer;
      }
      
      return {
        success: true,
        modifiedXml: documentXml.replace(suggestion.pattern, replacement)
      };
    }
    
    return { success: false, modifiedXml: documentXml };
  } catch (error) {
    console.error('Error applying AI suggestion:', error);
    return { success: false, modifiedXml: documentXml };
  }
}
