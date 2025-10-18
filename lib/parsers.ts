import mammoth from 'mammoth';
import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import type { DocumentStructure, SheetInfo } from './types';

// Parse Word document to extract text and structure
export async function parseWordDocument(buffer: ArrayBuffer): Promise<{
  text: string;
  structure?: DocumentStructure;
}> {
  try {
    const result = await mammoth.extractRawText({ buffer: Buffer.from(buffer) });
    
    // Extract table structures from Word document
    const structure = await extractWordTableStructures(buffer);
    
    // Enhance text extraction to include table content
    let enhancedText = result.value;
    
    // Add table content to text if available
    if (structure.tables && structure.tables.length > 0) {
      enhancedText += '\n\nTABLE CONTENT:\n';
      structure.tables.forEach((table, index) => {
        enhancedText += `Table ${index + 1}:\n`;
        enhancedText += `Headers: ${table.headers.join(' | ')}\n`;
        if (table.data_preview && table.data_preview.length > 0) {
          table.data_preview.forEach((row, rowIndex) => {
            enhancedText += `Row ${rowIndex + 1}: ${row.join(' | ')}\n`;
          });
        }
        enhancedText += '\n';
      });
    }
    
    console.log('Enhanced Word document text length:', enhancedText.length);
    console.log('Enhanced text preview:', enhancedText.substring(0, 1500));
    
    return { 
      text: enhancedText,
      structure
    };
  } catch (error) {
    console.error('Error parsing Word document:', error);
    throw new Error('Failed to parse Word document');
  }
}

// Extract table structures from Word document
async function extractWordTableStructures(buffer: ArrayBuffer): Promise<DocumentStructure> {
  try {
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(buffer);
    
    // Get document.xml to parse table structures
    const documentXml = await zip.file('word/document.xml')?.async('string');
    if (!documentXml) {
      return { type: 'word', fields: [] };
    }
    
    // Parse tables from XML
    const tables = parseTablesFromWordXML(documentXml);
    
    const structure: DocumentStructure = {
      type: 'word',
      has_tables: tables.length > 0,
      tables: tables,
      fields: []
    };
    
    return structure;
  } catch (error) {
    console.error('Error extracting Word table structures:', error);
    return { type: 'word', fields: [] };
  }
}

// Parse tables from Word XML
function parseTablesFromWordXML(xml: string): TableStructure[] {
  const tables: TableStructure[] = [];
  
  console.log('🔍 Parsing Word XML for tables...');
  console.log('Document XML length:', xml.length);
  
  // Find all table elements
  const tableRegex = /<w:tbl[^>]*>(.*?)<\/w:tbl>/gs;
  let tableMatch;
  let tableIndex = 0;
  
  while ((tableMatch = tableRegex.exec(xml)) !== null) {
    const tableXml = tableMatch[1];
    
    console.log(`🔍 Parsing table ${tableIndex + 1}...`);
    console.log(`Table XML length: ${tableXml.length}`);
    
    // Extract headers (first row)
    const headerRowRegex = /<w:tr[^>]*>(.*?)<\/w:tr>/s;
    const headerMatch = headerRowRegex.exec(tableXml);
    
    if (headerMatch) {
      const headerRowXml = headerMatch[1];
      console.log(`Header row XML: ${headerRowXml.substring(0, 200)}...`);
      
      const headers = extractCellTexts(headerRowXml);
      console.log(`Found ${headers.length} header cells: [${headers.join(', ')}]`);
      
      // Validate headers are clean (no XML tags)
      const cleanHeaders = headers.map(header => {
        if (header.includes('<') || header.includes('>')) {
          console.warn(`⚠️ Header contains XML tags: "${header}"`);
          const cleaned = header.replace(/<[^>]*>/g, '').trim();
          console.log(`  Cleaned to: "${cleaned}"`);
          return cleaned;
        }
        return header;
      });
      
      // Count data rows (excluding header)
      const rowMatches = tableXml.match(/<w:tr[^>]*>/g) || [];
      const rowCount = Math.max(0, rowMatches.length - 1); // Subtract header row
      
      console.log(`Table ${tableIndex + 1}: ${rowCount + 1} total rows (${rowCount} data rows), ${cleanHeaders.length} columns`);
      console.log(`Clean headers: [${cleanHeaders.map(h => `"${h}"`).join(', ')}]`);
      
      // Extract sample data from first few rows
      const dataRows = extractDataRows(tableXml, 3); // Get first 3 data rows
      
      const tableStructure: TableStructure = {
        location: `Table ${tableIndex + 1}`,
        headers: cleanHeaders,
        row_count: rowCount,
        table_type: cleanHeaders.length === 2 ? 'simple_two_column' : 'multi_column_with_headers',
        data_preview: dataRows
      };
      
      console.log(`📋 Table ${tableIndex + 1} structure:`, {
        headers: cleanHeaders,
        rowCount: rowCount,
        dataRows: dataRows
      });
      
      tables.push(tableStructure);
      tableIndex++;
    }
  }
  
  return tables;
}

// Extract cell texts from table row XML
function extractCellTexts(rowXml: string): string[] {
  const cells: string[] = [];
  
  console.log(`🔍 Extracting cells from row XML (length: ${rowXml.length})`);
  
  // Find all cell elements
  const cellRegex = /<w:tc[^>]*>(.*?)<\/w:tc>/gs;
  let cellMatch;
  let cellIndex = 0;
  
  while ((cellMatch = cellRegex.exec(rowXml)) !== null) {
    const cellXml = cellMatch[1];
    
    // Extract text using a more robust approach
    const textParts: string[] = [];
    
    // Method 1: Extract all <w:t> elements and join their content
    const textRegex = /<w:t[^>]*>(.*?)<\/w:t>/g;
    let textMatch;
    
    // Reset regex lastIndex to ensure global matching works
    textRegex.lastIndex = 0;
    
    while ((textMatch = textRegex.exec(cellXml)) !== null) {
      if (textMatch[1]) {
        // Decode XML entities and clean the text
        const cleanText = textMatch[1]
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&apos;/g, "'")
          .trim();
        
        if (cleanText) {
          textParts.push(cleanText);
          console.log(`  Found text part: "${cleanText}"`);
        }
      }
    }
    
    // Method 2: If no text found with regex, try alternative parsing
    if (textParts.length === 0) {
      console.log(`  No text found with regex, trying alternative parsing...`);
      
      // Look for any text content between XML tags
      const allTextMatches = cellXml.match(/>([^<]+)</g);
      if (allTextMatches) {
        for (const match of allTextMatches) {
          const content = match.slice(1, -1).trim(); // Remove > and <
          if (content && content.length > 0) {
            textParts.push(content);
            console.log(`  Found text via alternative parsing: "${content}"`);
          }
        }
      }
    }
    
    // Method 3: Ultimate fallback - strip all XML tags and clean
    if (textParts.length === 0) {
      console.log(`  No text found with alternative parsing, trying ultimate fallback...`);
      const strippedText = cellXml
        .replace(/<[^>]*>/g, '') // Remove all XML tags
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .trim();
      
      if (strippedText) {
        textParts.push(strippedText);
        console.log(`  Found text via stripping: "${strippedText}"`);
      }
    }
    
    // Join all text parts and clean up
    const cellText = textParts.join('').trim();
    
    // Validate that we got clean text (no XML tags)
    if (cellText.includes('<') || cellText.includes('>')) {
      console.warn(`⚠️ Cell ${cellIndex} still contains XML tags: "${cellText}"`);
      // Try one more aggressive cleanup
      const finalClean = cellText.replace(/<[^>]*>/g, '').trim();
      if (finalClean && finalClean !== cellText) {
        console.log(`  Final cleanup result: "${finalClean}"`);
        cells.push(finalClean);
      } else {
        cells.push(cellText); // Use as-is if we can't clean it further
      }
    } else {
      cells.push(cellText);
    }
    
    console.log(`Cell ${cellIndex}: "${cellText}" (length: ${cellText.length})`);
    console.log(`Cell XML sample: ${cellXml.substring(0, 100)}...`);
    
    cellIndex++;
  }
  
  console.log(`Extracted ${cells.length} cells from row`);
  console.log(`Clean cell texts: [${cells.map(c => `"${c}"`).join(', ')}]`);
  return cells;
}

// Extract data rows from table XML
function extractDataRows(tableXml: string, maxRows: number): string[][] {
  const dataRows: string[][] = [];
  
  // Find all rows except the first one (header)
  const rowRegex = /<w:tr[^>]*>(.*?)<\/w:tr>/gs;
  let rowMatch;
  let rowIndex = 0;
  
  while ((rowMatch = rowRegex.exec(tableXml)) !== null && rowIndex < maxRows + 1) {
    if (rowIndex > 0) { // Skip header row
      const rowXml = rowMatch[1];
      const cells = extractCellTexts(rowXml);
      dataRows.push(cells);
    }
    rowIndex++;
  }
  
  return dataRows;
}

// Parse Excel document to extract text and structure
export async function parseExcelDocument(buffer: ArrayBuffer): Promise<{
  text: string;
  structure: DocumentStructure;
}> {
  try {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer);

    const sheets: SheetInfo[] = [];
    const allTables: TableStructure[] = [];
    let fullText = '';

    // Process each worksheet
    workbook.eachSheet((worksheet) => {
      const sheetInfo: SheetInfo = {
        name: worksheet.name,
        fillable_cells: [],
        row_count: worksheet.rowCount,
        tables: [],
        table_data: undefined,
      };

      const sheetText: string[] = [];
      const maxRows = Math.min(5000, worksheet.rowCount); // Limit to 5000 rows
      const tableData: { headers: string[]; rows: string[][] } = { headers: [], rows: [] };

      // Detect table headers (usually first row)
      const firstRow = worksheet.getRow(1);
      const headers: string[] = [];
      firstRow.eachCell((cell) => {
        const cellValue = getCellValue(cell);
        if (cellValue) {
          headers.push(cellValue);
        }
      });

      // If we have headers, treat this as a table
      if (headers.length > 0) {
        tableData.headers = headers;
        
        // Process data rows
        worksheet.eachRow((row, rowNumber) => {
          if (rowNumber > maxRows) return;

          const rowData: string[] = [];
          row.eachCell((cell, colNumber) => {
            const cellValue = getCellValue(cell);
            if (cellValue) {
              rowData.push(cellValue);
              
              // Check if this looks like a question/answer pair
              if (isQuestionCell(cellValue)) {
                sheetInfo.fillable_cells.push({
                  address: cell.address,
                  question: cellValue,
                  type: detectCellType(cell),
                  row: rowNumber,
                  column: colNumber,
                });
              }
            }
          });

          if (rowData.length > 0) {
            if (rowNumber === 1) {
              // Header row
              sheetText.push(`TABLE STRUCTURE:`);
              sheetText.push(`Headers: ${rowData.join(' | ')}`);
            } else {
              // Data row - show as Q&A pairs if possible
              const qaPairs = extractQAPairsFromRow(rowData, headers);
              if (qaPairs.length > 0) {
                sheetText.push(`Row ${rowNumber} Q&A: ${qaPairs.map(pair => `${pair.question}: ${pair.answer}`).join(' | ')}`);
              } else {
                sheetText.push(`Row ${rowNumber}: ${rowData.join(' | ')}`);
              }
            }
            
            // Store in table data
            if (rowNumber > 1) {
              tableData.rows.push(rowData);
            }
          }
        });

        // Create table structure
        const tableStructure: TableStructure = {
          location: worksheet.name,
          headers: headers,
          row_count: tableData.rows.length,
          table_type: headers.length === 2 ? 'simple_two_column' : 'multi_column_with_headers',
          data_preview: tableData.rows.slice(0, 3),
        };

        sheetInfo.tables = [tableStructure];
        sheetInfo.table_data = tableData;
        allTables.push(tableStructure);
      } else {
        // No clear table structure, process normally
        worksheet.eachRow((row, rowNumber) => {
          if (rowNumber > maxRows) return;

          const rowData: string[] = [];
          row.eachCell((cell, colNumber) => {
            const cellValue = getCellValue(cell);
            if (cellValue) {
              rowData.push(cellValue);
              
              // Check if this looks like a question/answer pair
              if (isQuestionCell(cellValue)) {
                sheetInfo.fillable_cells.push({
                  address: cell.address,
                  question: cellValue,
                  type: detectCellType(cell),
                  row: rowNumber,
                  column: colNumber,
                });
              }
            }
          });

          if (rowData.length > 0) {
            sheetText.push(`Row ${rowNumber}: ${rowData.join(' | ')}`);
          }
        });
      }

      sheets.push(sheetInfo);
      fullText += `\n=== Sheet: ${worksheet.name} ===\n${sheetText.join('\n')}\n`;
    });

    const structure: DocumentStructure = {
      type: 'excel',
      has_tables: allTables.length > 0,
      tables: allTables,
      fields: [],
      sheets,
    };

    return { text: fullText, structure };
  } catch (error) {
    console.error('Error parsing Excel document:', error);
    throw new Error('Failed to parse Excel document');
  }
}

// Parse CSV document to extract text and structure
export async function parseCsvDocument(buffer: ArrayBuffer): Promise<{
  text: string;
  structure: DocumentStructure;
}> {
  try {
    const text = new TextDecoder().decode(buffer);
    
    return new Promise((resolve, reject) => {
      Papa.parse(text, {
        header: true,
        skipEmptyLines: true,
        complete: (results) => {
          try {
            const data = results.data as Record<string, string>[];
            const headers = results.meta.fields || [];
            
            // Limit to 5000 rows
            const limitedData = data.slice(0, 5000);
            
            // Build text representation
            const textLines: string[] = [];
            textLines.push(`Headers: ${headers.join(' | ')}`);
            
            limitedData.forEach((row, index) => {
              const rowData = headers.map(header => row[header] || '').join(' | ');
              textLines.push(`Row ${index + 1}: ${rowData}`);
            });

            // Identify question/answer columns
            const fields = headers.map((header, index) => ({
              id: `col_${index}`,
              type: detectColumnType(header, limitedData),
              location: { row_index: 0, column_index: index },
              question: header,
            }));

            // Add table structure detection
            const tableStructure: TableStructure = {
              location: 'CSV Document',
              headers: headers,
              row_count: limitedData.length,
              table_type: 'multi_column_with_headers',
              data_preview: limitedData.slice(0, 3).map(row => 
                headers.map(h => row[h])
              )
            };

            const structure: DocumentStructure = {
              type: 'csv',
              has_tables: true,
              tables: [tableStructure],
              fields,
              sheets: [{
                name: 'Sheet1',
                fillable_cells: headers.map((header, index) => ({
                  address: `A${index + 1}`,
                  question: header,
                  type: detectColumnType(header, limitedData),
                  row: 1,
                  column: index + 1,
                })),
                row_count: limitedData.length,
                tables: [tableStructure],
                table_data: { headers, rows: limitedData.map(row => headers.map(h => row[h])) },
              }],
            };

            // Format text to emphasize table structure
            const formattedText = `
TABLE STRUCTURE:
Headers: ${headers.join(' | ')}
${limitedData.slice(0, 10).map((row, i) => 
  `Row ${i + 1}: ${headers.map(h => row[h]).join(' | ')}`
).join('\n')}
`;

            resolve({
              text: formattedText,
              structure,
            });
          } catch (error) {
            reject(error);
          }
        },
        error: (error) => {
          reject(new Error(`CSV parsing error: ${error.message}`));
        },
      });
    });
  } catch (error) {
    console.error('Error parsing CSV document:', error);
    throw new Error('Failed to parse CSV document');
  }
}

// Get cell value from Excel cell
function getCellValue(cell: ExcelJS.Cell): string {
  if (cell.value === null || cell.value === undefined) {
    return '';
  }

  if (typeof cell.value === 'string' || typeof cell.value === 'number') {
    return String(cell.value);
  }

  if (cell.value instanceof Date) {
    return cell.value.toISOString();
  }

  if (typeof cell.value === 'object' && 'text' in cell.value) {
    return (cell.value as { text: string }).text;
  }

  return String(cell.value);
}

// Check if cell value looks like a question
function isQuestionCell(value: string): boolean {
  if (!value || typeof value !== 'string') return false;
  
  const trimmed = value.trim();
  
  // Questions typically end with '?' or are followed by colons
  return (
    trimmed.endsWith('?') ||
    trimmed.includes(':') ||
    trimmed.toLowerCase().includes('what') ||
    trimmed.toLowerCase().includes('how') ||
    trimmed.toLowerCase().includes('when') ||
    trimmed.toLowerCase().includes('where') ||
    trimmed.toLowerCase().includes('why') ||
    trimmed.toLowerCase().includes('who')
  );
}

// Detect cell type based on content
function detectCellType(cell: ExcelJS.Cell): 'text' | 'number' | 'date' {
  if (cell.value instanceof Date) {
    return 'date';
  }
  
  if (typeof cell.value === 'number') {
    return 'number';
  }
  
  return 'text';
}

// Detect column type based on header and sample data
function detectColumnType(header: string, data: Record<string, string>[]): 'text' | 'number' | 'date' | 'email' | 'phone' {
  const headerLower = header.toLowerCase();
  
  if (headerLower.includes('email')) {
    return 'email';
  }
  
  if (headerLower.includes('phone') || headerLower.includes('mobile')) {
    return 'phone';
  }
  
  if (headerLower.includes('date') || headerLower.includes('time')) {
    return 'date';
  }
  
  // Check sample data
  const sampleValues = data.slice(0, 5).map(row => row[header]).filter(Boolean);
  
  if (sampleValues.length > 0) {
    const firstValue = sampleValues[0];
    
    if (typeof firstValue === 'number') {
      return 'number';
    }
    
    if (firstValue instanceof Date) {
      return 'date';
    }
    
    if (typeof firstValue === 'string') {
      // Check if it looks like an email
      if (firstValue.includes('@') && firstValue.includes('.')) {
        return 'email';
      }
      
      // Check if it looks like a phone number
      if (/^[\+]?[\d\s\-\(\)]+$/.test(firstValue)) {
        return 'phone';
      }
      
      // Check if it looks like a date
      if (!isNaN(Date.parse(firstValue))) {
        return 'date';
      }
    }
  }
  
  return 'text';
}

// Parse document based on file type
export async function parseDocument(
  buffer: ArrayBuffer,
  fileType: 'docx' | 'xlsx' | 'csv'
): Promise<{ text: string; structure?: DocumentStructure }> {
  switch (fileType) {
    case 'docx':
      return await parseWordDocument(buffer);
      
    case 'xlsx':
      return await parseExcelDocument(buffer);
      
    case 'csv':
      return await parseCsvDocument(buffer);
      
    default:
      throw new Error(`Unsupported file type: ${fileType}`);
  }
}

// Extract text preview for display
export function extractTextPreview(text: string, maxLength: number = 200): string {
  if (text.length <= maxLength) {
    return text;
  }
  
  return text.substring(0, maxLength) + '...';
}

// Validate file type
export function validateFileType(fileName: string): 'docx' | 'xlsx' | 'csv' | null {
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

// Validate file size
export function validateFileSize(fileSize: number, maxSizeMB: number = 10): boolean {
  const maxSizeBytes = maxSizeMB * 1024 * 1024;
  return fileSize <= maxSizeBytes;
}

// Format file size for display
export function formatFileSize(bytes: number): string {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

// Helper function to extract Q&A pairs from table row data
function extractQAPairsFromRow(rowData: string[], headers: string[]): Array<{question: string, answer: string}> {
  const pairs: Array<{question: string, answer: string}> = [];
  
  // Try to match row data with headers to create Q&A pairs
  headers.forEach((header, index) => {
    if (index < rowData.length && rowData[index]) {
      // Convert header to question format
      const question = convertHeaderToQuestion(header);
      const answer = rowData[index];
      
      if (question && answer && answer.trim() !== '') {
        pairs.push({ question, answer });
      }
    }
  });
  
  return pairs;
}

// Helper function to convert table headers to questions
function convertHeaderToQuestion(header: string): string {
  // Convert table headers to question format
  const cleanHeader = header.trim();
  
  // If already a question, return as is
  if (cleanHeader.endsWith('?')) return cleanHeader;
  
  // If ends with colon, remove it and add question mark
  if (cleanHeader.endsWith(':')) {
    return cleanHeader.slice(0, -1) + '?';
  }
  
  // Convert to question format
  return `What is the ${cleanHeader.toLowerCase()}?`;
}
