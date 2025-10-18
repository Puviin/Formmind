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
 * AI-powered field mapper that intelligently maps answers to specific document locations
 */
export async function mapAnswersToDocumentFields(
  documentText: string,
  fileName: string,
  fileType: string,
  structure: DocumentStructure,
  extractedQuestions: string[],
  matches: QuestionMatch[]
): Promise<FieldPlacementMap> {
  try {
    console.log('Mapping answers to document fields using AI...');
    console.log('Questions to map:', extractedQuestions.length);
    console.log('Matches available:', matches.length);

    // Create a map of questions to answers for quick lookup
    const questionAnswerMap = new Map(
      matches.map(m => [m.question.toLowerCase().trim(), m])
    );

    // Prepare document structure info for AI
    const structureInfo = prepareStructureInfo(documentText, fileType, structure);

    // Build AI prompt
    const prompt = buildFieldMappingPrompt(
      fileName,
      fileType,
      structureInfo,
      extractedQuestions,
      matches
    );

    console.log('Calling AI for field mapping...');
    const response = await withRetry(async () => {
      return await getOpenAI().chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content: `You are an expert at analyzing document structures and mapping questions to their EXACT locations where answers should be filled.

CRITICAL: Your job is to ensure each question maps to a UNIQUE, SPECIFIC location in the document. No two questions should map to the same field.

DOCUMENT STRUCTURE ANALYSIS:
- Identify if fields are in standalone text areas or within tables
- For standalone fields: use label + underscore patterns
- For table fields: use just the column header text
- For checkboxes: use the full checkbox text

For Word documents:
- Identify paragraph indices (0-based) where blank fields are located
- Identify table locations (tableIndex, rowIndex, cellIndex) for table-based fields
- Look for blank patterns like "___________", ": _________", empty spaces after colons
- Each question must map to a DIFFERENT paragraph index or table cell
- Be precise about which specific blank line corresponds to each question

For Excel documents:
- Identify exact cell coordinates (column letter + row number, e.g., "B5")
- Identify sheet names if multiple sheets exist
- Look for empty cells, cells with "___", or placeholder text
- Each question must map to a DIFFERENT cell

PATTERN TYPE IDENTIFICATION (CRITICAL):
- Standalone text fields: "Company Name: ___" → pattern "Company Name: ___________________________________________" (include underscores)
- Table column headers: "Control Method" → pattern "Control Method" (NO underscores, just the header text)
- Checkboxes: "☐ Documented Quality Policy" → pattern "☐ Documented Quality Policy" (exact checkbox text)

PATTERN VALIDATION RULES:
- For table fields: pattern must be EXACTLY the column header text (e.g., "Control Method", "Frequency")
- For standalone fields: pattern must include the label AND underscores (e.g., "Company Name: ___________________________________________")
- For checkboxes: pattern must be the complete checkbox text (e.g., "☐ Documented Quality Policy")
- NEVER mix patterns: table headers should NOT have underscores, standalone fields should NOT be just header text

VALIDATION RULES:
- Each question must have a unique location
- If multiple questions could map to the same location, choose the most specific match
- Use high confidence only when the mapping is obvious and unique
- If uncertain about a mapping, use lower confidence or omit it
- Validate that pattern format matches the field type (table vs standalone vs checkbox)

Return a JSON object with a "placements" array containing field placement objects.`
          },
          {
            role: 'user',
            content: prompt
          }
        ],
        temperature: 0.3,
        response_format: { type: 'json_object' }
      });
    }, 'Field mapping AI call');

    const content = response.choices[0]?.message?.content;
    if (!content) {
      throw new Error('No response from AI for field mapping');
    }

    console.log('AI field mapping response received');
    const parsed = JSON.parse(content);
    console.log('Parsed field mapping:', JSON.stringify(parsed, null, 2));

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
          const originalQuestion = extractedQuestions.find(q => 
            q.toLowerCase().trim() === question
          );
          if (originalQuestion) {
            unplaceable.push(originalQuestion);
          }
        }
      }
    }

    // Add any unmatched questions
    for (const question of extractedQuestions) {
      const questionLower = question.toLowerCase().trim();
      if (!questionAnswerMap.has(questionLower) && !unplaceable.includes(question)) {
        unplaceable.push(question);
      }
    }

    console.log(`Mapped ${placements.length} fields, ${unplaceable.length} unplaceable`);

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
    console.error('Error mapping fields:', error);
    // Return empty mapping on error
    return {
      placements: [],
      unplaceable: extractedQuestions
    };
  }
}

/**
 * Prepare document structure information for AI analysis
 */
function prepareStructureInfo(
  documentText: string,
  fileType: string,
  structure: DocumentStructure
): string {
  let info = '';

  if (fileType === 'docx' || structure.type === 'word') {
    // Add line numbers to document text for Word documents
    const lines = documentText.split('\n');
    info = lines.map((line, index) => `${index}: ${line}`).join('\n');
    
    // Add table structure information if available
    if (structure.tables && structure.tables.length > 0) {
      info += '\n\nTABLE STRUCTURES:\n';
      structure.tables.forEach((table, index) => {
        info += `Table ${index}: Headers: [${table.headers.join(', ')}], Rows: ${table.row_count}\n`;
        if (table.data_preview && table.data_preview.length > 0) {
          info += `Sample data: ${table.data_preview.map(row => `[${row.join(', ')}]`).join(' | ')}\n`;
        }
      });
    }
    
    // Limit to first 3000 characters to avoid token limits
    if (info.length > 3000) {
      info = info.substring(0, 3000) + '\n... (truncated)';
    }
  } else if (fileType === 'xlsx' || structure.type === 'excel') {
    // For Excel, provide structured information
    info = documentText;
    
    // Limit to first 3000 characters
    if (info.length > 3000) {
      info = info.substring(0, 3000) + '\n... (truncated)';
    }
  } else {
    info = documentText.substring(0, 3000);
  }

  return info;
}

/**
 * Build the AI prompt for field mapping
 */
function buildFieldMappingPrompt(
  fileName: string,
  fileType: string,
  structureInfo: string,
  extractedQuestions: string[],
  matches: QuestionMatch[]
): string {
  const isWord = fileType === 'docx' || fileType === 'word';
  const isExcel = fileType === 'xlsx' || fileType === 'excel';

  let prompt = `You are an expert at analyzing document structures and mapping questions to their EXACT locations where answers should be filled.

Document: ${fileName}

Document Structure (with line numbers):
${structureInfo}

Questions to map (with answers):
${matches.map((m, i) => `${i + 1}. "${m.question}" → Answer: "${m.answer}"`).join('\n')}

ENHANCED AI ANALYSIS:
- Analyze both the document structure AND the semantic meaning of questions
- Use semantic understanding to match questions to appropriate fields
- Consider context clues (e.g., "company name" matches "Company Name:" field)
- For tables, match column headers to question meaning, not just text similarity
- For standalone fields, identify exact patterns including underscores and formatting
- For checkboxes, match the full checkbox text to the question intent

`;

  if (isWord) {
    prompt += `
CRITICAL INSTRUCTIONS FOR WORD DOCUMENTS:

1. ANALYZE EACH QUESTION INDIVIDUALLY:
   - Look at the question text carefully
   - Find the EXACT field in the document that corresponds to this specific question
   - Each question must map to a DIFFERENT, UNIQUE location

2. FIELD IDENTIFICATION RULES:
   - For "Company Name" → find the blank line after "Company Name:"
   - For "Address" → find the blank line after "Address:"  
   - For "Contact Person" → find the blank line after "Contact Person:"
   - For "Phone" → find the blank line after "Phone:"
   - For "Email" → find the blank line after "Email:"
   - For checkboxes → find the exact checkbox text (e.g., "☐ Documented Quality Policy")
   - For table fields → identify table index, column header, and target empty cell in first data row

3. LOCATION SPECIFICATION:
   - For standalone fields: Use paragraph index from document structure
   - For table fields: Use table coordinates (tableIndex, rowIndex, cellIndex)
   - Each field should have a different location
   - Be precise about which line/cell contains the blank field

4. PATTERN MATCHING:
   - CRITICAL: Identify the field type and use appropriate pattern
   - For standalone text fields: "Company Name: ___" → pattern is "Company Name: ___________________________________________"
   - For table cells: "Control Method" → pattern is just "Control Method" (no underscores needed)
   - For checkboxes: "☐ [exact checkbox text]" (already unique)
   - For table-based fields, the pattern is just the column header text
   - NOT "Control Method: ___________________________________________" for table cells
   - YES "Control Method" for table column headers
   - Copy the EXACT text pattern from the document

5. CHECKBOX HANDLING:
   - If answer is "Yes", "True", or "Checked" → replace with "☑ [text]"
   - If answer is "No", "False", or "Unchecked" → replace with "☒ [text]"

EXAMPLE ANALYSIS:
If you see:
Line 5: "Company Name: ___________________________________________"
Line 8: "Address: ___________________________________________"
Line 11: "Contact Person: ___________________________________________"
Line 15: Table with headers ["Process", "Control Method", "Frequency", "Responsible Person"]

Then map:
- "Company Name" question → line 5, pattern "Company Name: ___________________________________________"
- "Address" question → line 8, pattern "Address: ___________________________________________"  
- "Contact Person" question → line 11, pattern "Contact Person: ___________________________________________"
- "Control Method" question → table 0, row 1, cell 1, pattern "Control Method" (table column header)

TABLE FIELD EXAMPLES:
{
  "question": "What is the control method?",
  "location": {
    "type": "table",
    "tableIndex": 0,
    "rowIndex": 1,
    "cellIndex": 1
  },
  "pattern": "Control Method",
  "confidence": 0.95
},
{
  "question": "What is the process?",
  "location": {
    "type": "table",
    "tableIndex": 0,
    "rowIndex": 1,
    "cellIndex": 0
  },
  "pattern": "Process",
  "confidence": 0.95
},
{
  "question": "What is the frequency?",
  "location": {
    "type": "table",
    "tableIndex": 0,
    "rowIndex": 1,
    "cellIndex": 2
  },
  "pattern": "Frequency",
  "confidence": 0.95
},
{
  "question": "Who is the responsible person?",
  "location": {
    "type": "table",
    "tableIndex": 0,
    "rowIndex": 1,
    "cellIndex": 3
  },
  "pattern": "Responsible Person",
  "confidence": 0.95
}

CRITICAL: For table fields, ALWAYS use:
- tableIndex: 0 (first table)
- rowIndex: 1 (first data row, row 0 is headers)
- cellIndex: [column index where the header appears]
- pattern: [exact column header text]

Return JSON format:
{
  "placements": [
    {
      "question": "what is your company name?",
      "location": {"type": "paragraph", "index": 5},
      "pattern": "Company Name: ___________________________________________",
      "confidence": 0.95
    }
  ]
}`;
  } else if (isExcel) {
    prompt += `
CRITICAL INSTRUCTIONS FOR EXCEL DOCUMENTS:

1. ANALYZE EACH QUESTION INDIVIDUALLY:
   - Look at the question text carefully
   - Find the EXACT cell that corresponds to this specific question
   - Each question must map to a DIFFERENT, UNIQUE cell

2. CELL IDENTIFICATION RULES:
   - Look for question labels in cells (e.g., "Company Name" in A3)
   - Find the corresponding blank cell (usually to the right, e.g., B3)
   - For checkboxes, find the cell containing the checkbox text

3. LOCATION SPECIFICATION:
   - Use exact cell coordinates (column letter + row number)
   - Specify sheet name if multiple sheets exist
   - Be precise about which cell contains the field to fill

4. PATTERN MATCHING:
   - For empty cells: use empty string ""
   - For cells with placeholders: copy the exact placeholder text
   - For checkboxes: copy the exact checkbox text

Return JSON format:
{
  "placements": [
    {
      "question": "what is your company name?",
      "location": {"type": "cell", "column": "B", "row": 3, "sheet": "Sheet1"},
      "pattern": "",
      "confidence": 0.95
    }
  ]
}`;
  }

  prompt += `

FINAL VALIDATION RULES:
- Each question must map to a UNIQUE location (no duplicates)
- Use high confidence (>0.85) when the location is obvious and unique
- Use medium confidence (0.6-0.85) when location is probable but not certain
- Use low confidence (<0.6) when location is uncertain
- If you cannot find a unique location for a question, omit it from placements
- Double-check that each pattern is unique and specific to its question`;

  return prompt;
}

