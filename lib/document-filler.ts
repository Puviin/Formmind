import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import type { DocumentStructure, FieldPlacementMap } from './types';

/**
 * Fill Word document with answers while preserving formatting
 */
export async function fillWordDocument(
  originalBuffer: ArrayBuffer,
  fieldMap: FieldPlacementMap
): Promise<Buffer> {
  try {
    console.log('Filling Word document with', fieldMap.placements.length, 'placements');

    // Load the original document
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(originalBuffer);
    
    // Read the document.xml which contains the main content
    const documentXml = await zip.file('word/document.xml')?.async('string');
    if (!documentXml) {
      throw new Error('Could not read document.xml from Word file');
    }

    console.log('Original document loaded, processing replacements...');
    
    // Debug: Log a sample of the document XML to understand the structure
    console.log('Document XML sample (first 2000 chars):', documentXml.substring(0, 2000));
    
    // Debug: Look for specific patterns that might be in the document
    const underscorePatterns = documentXml.match(/_+/g)?.slice(0, 10) || [];
    console.log('🔍 DEBUG: Available underscore patterns in document:', underscorePatterns);
    
    const labelPatterns = documentXml.match(/[A-Za-z\s]+:\s*_+/g)?.slice(0, 10) || [];
    console.log('🔍 DEBUG: Available label patterns in document:', labelPatterns);
    
    // Perform replacements
    let modifiedXml = documentXml;
    let replacementCount = 0;

    // Group placements by location to handle duplicates
    const locationGroups = new Map<string, typeof fieldMap.placements>();
    for (const placement of fieldMap.placements) {
      const locationKey = `${placement.location.type}-${placement.location.index}`;
      if (!locationGroups.has(locationKey)) {
        locationGroups.set(locationKey, []);
      }
      locationGroups.get(locationKey)!.push(placement);
    }
    
    console.log(`Found ${locationGroups.size} unique locations, ${fieldMap.placements.length} total placements`);
    
    // Process each location group
    for (const [locationKey, placements] of locationGroups) {
      console.log(`Processing location ${locationKey} with ${placements.length} placements`);
      
      // Sort by confidence for this location
      const sortedPlacements = placements.sort((a, b) => b.confidence - a.confidence);
      
      for (const placement of sortedPlacements) {
        if (!placement.pattern || !placement.answer) continue;
        
        console.log(`Processing placement: "${placement.question}" -> "${placement.answer}"`);
        console.log(`Looking for pattern: "${placement.pattern}"`);
        
        let matched = false;
        
        // STRATEGY 1: Label + underscore (most accurate for standalone fields)
        const labelMatch = placement.pattern.match(/^(.+?):\s*(_+)$/);
        if (labelMatch) {
          const label = labelMatch[1] + ':';
          const fullPattern = escapeXml(placement.pattern);
          if (modifiedXml.includes(fullPattern)) {
            const replacement = escapeXml(`${label} ${placement.answer}`);
            modifiedXml = modifiedXml.replace(fullPattern, replacement);
            matched = true;
            replacementCount++;
            console.log(`✅ Strategy 1: Label match - "${label}"`);
          } else {
            // Debug: Check if the pattern exists in a different form
            console.log(`🔍 DEBUG: Pattern not found: "${placement.pattern}"`);
            console.log(`🔍 DEBUG: Looking for: "${fullPattern}"`);
            
            // Check if the label exists without underscores
            const labelOnly = escapeXml(label);
            if (modifiedXml.includes(labelOnly)) {
              console.log(`🔍 DEBUG: Found label "${label}" but not with underscores`);
              // Try to find the label followed by any underscores
              const labelWithAnyUnderscores = labelOnly + '\\s*_+';
              const regex = new RegExp(labelWithAnyUnderscores, 'g');
              const matches = modifiedXml.match(regex);
              if (matches && matches.length > 0) {
                console.log(`🔍 DEBUG: Found label with underscores: "${matches[0]}"`);
                // Replace the first match
                const replacement = escapeXml(`${label} ${placement.answer}`);
                modifiedXml = modifiedXml.replace(matches[0], replacement);
                matched = true;
                replacementCount++;
                console.log(`✅ Strategy 1: Label match (debug) - "${label}"`);
              }
            }
          }
        }
        
        // STRATEGY 1.5: Table cell filling (proper structure-aware)
        if (!matched && placement.location?.type === 'table') {
          console.log(`📋 Table cell placement: table ${placement.location.tableIndex}, row ${placement.location.rowIndex}, cell ${placement.location.cellIndex}`);
          
          try {
            // Find the specific table and cell using coordinates
            const tableRegex = new RegExp(`<w:tbl[^>]*>(.*?)<\/w:tbl>`, 'gs');
            const tableMatches = modifiedXml.match(tableRegex);
            
            console.log(`🔍 Found ${tableMatches?.length || 0} tables in document`);
            
            if (tableMatches && tableMatches[placement.location.tableIndex]) {
              const targetTableXml = tableMatches[placement.location.tableIndex];
              console.log(`🔍 Target table XML length: ${targetTableXml.length}`);
              
              // Find the specific row within the table
              const rowRegex = /<w:tr[^>]*>(.*?)<\/w:tr>/gs;
              const rowMatches = targetTableXml.match(rowRegex);
              
              console.log(`🔍 Found ${rowMatches?.length || 0} rows in table`);
              
              if (rowMatches && rowMatches[placement.location.rowIndex]) {
                const targetRowXml = rowMatches[placement.location.rowIndex];
                console.log(`🔍 Target row XML: ${targetRowXml.substring(0, 200)}...`);
                
                // Find the specific cell within the row
                const cellRegex = /<w:tc[^>]*>(.*?)<\/w:tc>/gs;
                const cellMatches = targetRowXml.match(cellRegex);
                
                console.log(`🔍 Found ${cellMatches?.length || 0} cells in row`);
                
                if (cellMatches && cellMatches[placement.location.cellIndex]) {
                  const targetCellXml = cellMatches[placement.location.cellIndex];
                  
                  // Check if cell is empty or contains only whitespace/formatting
                  const cellTextMatch = targetCellXml.match(/<w:t[^>]*>(.*?)<\/w:t>/);
                  const cellText = cellTextMatch ? cellTextMatch[1] : '';
                  const isEmpty = !cellText || cellText.trim() === '' || cellText.trim() === '&nbsp;';
                  
                  console.log(`🔍 Cell content: "${cellText}" (isEmpty: ${isEmpty})`);
                  console.log(`🔍 Full cell XML: ${targetCellXml.substring(0, 300)}...`);
                  
                  // ALWAYS replace cell content for table cells (don't check if empty)
                  const escapedAnswer = escapeXml(placement.answer);
                  
                  // Method 1: Replace existing text content
                  let filledCellXml = targetCellXml.replace(
                    /<w:t[^>]*>.*?<\/w:t>/g, 
                    `<w:t>${escapedAnswer}</w:t>`
                  );
                  
                  // Method 2: If no text element exists, add one
                  if (!filledCellXml.includes('<w:t>')) {
                    // Find the paragraph element and add text
                    filledCellXml = filledCellXml.replace(
                      /(<w:p[^>]*>)(.*?)(<\/w:p>)/s,
                      `$1$2<w:r><w:t>${escapedAnswer}</w:t></w:r>$3`
                    );
                  }
                  
                  // Replace the cell in the row
                  const filledRowXml = targetRowXml.replace(targetCellXml, filledCellXml);
                  
                  // Replace the row in the table
                  const filledTableXml = targetTableXml.replace(targetRowXml, filledRowXml);
                  
                  // Replace the table in the document
                  modifiedXml = modifiedXml.replace(targetTableXml, filledTableXml);
                  
                  matched = true;
                  replacementCount++;
                  console.log(`✅ Strategy 1.5: Table cell filled - [${placement.location.tableIndex}][${placement.location.rowIndex}][${placement.location.cellIndex}] with "${placement.answer}"`);
                } else {
                  console.log(`⚠️ Cell not found: [${placement.location.tableIndex}][${placement.location.rowIndex}][${placement.location.cellIndex}]`);
                  console.log(`🔍 Available cell indices: 0-${(cellMatches?.length || 1) - 1}`);
                }
              } else {
                console.log(`⚠️ Row not found: [${placement.location.tableIndex}][${placement.location.rowIndex}]`);
                console.log(`🔍 Available row indices: 0-${(rowMatches?.length || 1) - 1}`);
              }
            } else {
              console.log(`⚠️ Table not found: [${placement.location.tableIndex}]`);
              console.log(`🔍 Available table indices: 0-${(tableMatches?.length || 1) - 1}`);
            }
          } catch (error) {
            console.error(`❌ Table cell filling error:`, error);
          }
        }
        
        // STRATEGY 1.6: Smart table field filling (for patterns like "Control Method" without coordinates)
        if (!matched && !placement.pattern.includes('_') && !placement.pattern.includes('☐') && !placement.pattern.includes(':')) {
          const escapedAnswer = escapeXml(placement.answer);
          const pattern = escapeXml(placement.pattern);
          
          console.log(`🔍 Attempting smart table filling for pattern: "${pattern}"`);
          
          // Check if pattern appears in a table context
          const tableRegex = new RegExp(
            `<w:tbl[^>]*>.*?${pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}.*?</w:tbl>`,
            'gs'
          );
          
          if (tableRegex.test(modifiedXml)) {
            console.log(`📋 Detected table context for "${placement.pattern}"`);
            
            // Find the table and get its structure
            const tableMatches = modifiedXml.match(/<w:tbl[^>]*>(.*?)<\/w:tbl>/gs);
            
            if (tableMatches && tableMatches.length > 0) {
              const tableXml = tableMatches[0]; // Use first table
              console.log(`🔍 Processing table with ${tableXml.length} characters`);
              
              // Find all rows in the table
              const rowRegex = /<w:tr[^>]*>(.*?)<\/w:tr>/gs;
              const rowMatches = tableXml.match(rowRegex);
              
              if (rowMatches && rowMatches.length > 1) { // At least header + 1 data row
                console.log(`🔍 Found ${rowMatches.length} rows in table`);
                
                // Find the header row to identify column positions
                const headerRow = rowMatches[0];
                const headerCells = headerRow.match(/<w:tc[^>]*>(.*?)<\/w:tc>/gs) || [];
                
                console.log(`🔍 Found ${headerCells.length} header cells`);
                
                // Find which column contains our pattern
                let targetColumnIndex = -1;
                for (let i = 0; i < headerCells.length; i++) {
                  const cellText = headerCells[i].match(/<w:t[^>]*>(.*?)<\/w:t>/);
                  const cellContent = cellText ? cellText[1].trim() : '';
                  
                  if (cellContent.includes(pattern)) {
                    targetColumnIndex = i;
                    console.log(`🎯 Found pattern "${pattern}" in column ${i}`);
                    break;
                  }
                }
                
                if (targetColumnIndex >= 0) {
                  // Find the first data row (skip header row 0)
                  for (let rowIndex = 1; rowIndex < rowMatches.length; rowIndex++) {
                    const dataRow = rowMatches[rowIndex];
                    const dataCells = dataRow.match(/<w:tc[^>]*>(.*?)<\/w:tc>/gs) || [];
                    
                    if (dataCells[targetColumnIndex]) {
                      const targetCell = dataCells[targetColumnIndex];
                      const cellTextMatch = targetCell.match(/<w:t[^>]*>(.*?)<\/w:t>/);
                      const cellText = cellTextMatch ? cellTextMatch[1] : '';
                      
                      console.log(`🔍 Cell at row ${rowIndex}, col ${targetColumnIndex}: "${cellText}"`);
                      
                      // Fill the cell regardless of current content
                      const filledCellXml = targetCell.replace(
                        /<w:t[^>]*>.*?<\/w:t>/g, 
                        `<w:t>${escapedAnswer}</w:t>`
                      );
                      
                      // Replace in the document
                      modifiedXml = modifiedXml.replace(targetCell, filledCellXml);
                      
                      matched = true;
                      replacementCount++;
                      console.log(`✅ Strategy 1.6: Table cell filled at row ${rowIndex}, col ${targetColumnIndex} with "${placement.answer}"`);
                      break;
                    }
                  }
                } else {
                  console.log(`⚠️ Pattern "${pattern}" not found in table headers`);
                }
              } else {
                console.log(`⚠️ Table has insufficient rows (${rowMatches?.length || 0})`);
              }
            } else {
              console.log(`⚠️ No tables found in document`);
            }
          } else {
            console.log(`⚠️ Pattern "${pattern}" not found in table context`);
          }
        }
        
        // STRATEGY 2: Checkbox
        if (!matched && placement.pattern.includes('☐')) {
          const checkboxAnswer = placement.answer.toLowerCase();
          const isChecked = ['yes', 'true', 'checked'].includes(checkboxAnswer);
          const checkbox = isChecked ? '☑' : '☒';
          const textAfterCheckbox = placement.pattern.replace('☐', '').trim();
          const replacementText = `${checkbox} ${textAfterCheckbox}`;
          
          if (modifiedXml.includes(escapeXml(placement.pattern))) {
            modifiedXml = modifiedXml.replace(escapeXml(placement.pattern), escapeXml(replacementText));
            matched = true;
            replacementCount++;
            console.log(`✅ Strategy 2: Checkbox match`);
          }
        }
        
        
        // STRATEGY 3: Underscore fallback
        if (!matched && placement.pattern.includes('_')) {
          const escapedAnswer = escapeXml(placement.answer);
          const underscoreCount = (placement.pattern.match(/_/g) || []).length;
          
          // Try different lengths of underscore patterns, starting with exact length
          const lengthsToTry = [
            underscoreCount, // Exact length first
            Math.min(underscoreCount + 5, 50), // Slightly longer
            Math.min(underscoreCount - 5, underscoreCount), // Slightly shorter
            Math.min(underscoreCount, 30), // Cap at 30
            Math.min(underscoreCount, 20), // Cap at 20
            Math.min(underscoreCount, 15), // Cap at 15
            Math.min(underscoreCount, 10)  // Cap at 10
          ].filter((len, index, arr) => len > 0 && arr.indexOf(len) === index); // Remove duplicates and zeros
          
          for (const length of lengthsToTry) {
            const underscorePattern = '_'.repeat(length);
            if (modifiedXml.includes(underscorePattern)) {
              modifiedXml = modifiedXml.replace(underscorePattern, escapedAnswer);
              matched = true;
              replacementCount++;
              console.log(`⚠️ Strategy 3: Fallback underscore match (less accurate)`);
              break;
            }
          }
        }
        
        if (!matched) {
          console.error(`❌ FAILED to match: "${placement.question}"`);
        }
      }
    }

    console.log(`Completed ${replacementCount} replacements in Word document`);

    // Update the document.xml in the zip
    zip.file('word/document.xml', modifiedXml);

    // Generate the modified .docx file
    const modifiedBuffer = await zip.generateAsync({
      type: 'arraybuffer',
      compression: 'DEFLATE',
      compressionOptions: { level: 9 }
    });

    return Buffer.from(modifiedBuffer);

  } catch (error) {
    console.error('Error filling Word document:', error);
    throw new Error(`Failed to fill Word document: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Fill Excel document with answers while preserving formatting
 */
export async function fillExcelDocument(
  originalBuffer: ArrayBuffer,
  fieldMap: FieldPlacementMap
): Promise<Buffer> {
  try {
    console.log('Filling Excel document with', fieldMap.placements.length, 'placements');

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(originalBuffer);

    let replacementCount = 0;

    for (const placement of fieldMap.placements) {
      if (placement.location.type === 'cell' && placement.location.column && placement.location.row) {
        const sheetName = placement.location.sheet || workbook.worksheets[0]?.name;
        const worksheet = sheetName 
          ? workbook.getWorksheet(sheetName)
          : workbook.worksheets[0];

        if (!worksheet) {
          console.warn(`Worksheet "${sheetName}" not found`);
          continue;
        }

        const cellAddress = `${placement.location.column}${placement.location.row}`;
        const cell = worksheet.getCell(cellAddress);

        // Store original formatting
        const originalStyle = {
          font: cell.font ? { ...cell.font } : undefined,
          fill: cell.fill ? { ...cell.fill } : undefined,
          border: cell.border ? { ...cell.border } : undefined,
          alignment: cell.alignment ? { ...cell.alignment } : undefined,
          numFmt: cell.numFmt
        };

        // Set the value
        cell.value = placement.answer;

        // Restore formatting
        if (originalStyle.font) cell.font = originalStyle.font;
        if (originalStyle.fill) cell.fill = originalStyle.fill;
        if (originalStyle.border) cell.border = originalStyle.border;
        if (originalStyle.alignment) cell.alignment = originalStyle.alignment;
        if (originalStyle.numFmt) cell.numFmt = originalStyle.numFmt;

        // Add a note for low confidence matches
        if (placement.confidence < 0.6) {
          cell.note = `Auto-filled with ${Math.round(placement.confidence * 100)}% confidence. Please verify.`;
        }

        replacementCount++;
        console.log(`Filled cell ${cellAddress} in sheet "${worksheet.name}" with "${placement.answer}"`);
      }
    }

    console.log(`Completed ${replacementCount} replacements in Excel document`);

    // Generate the modified Excel file
    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer);

  } catch (error) {
    console.error('Error filling Excel document:', error);
    throw new Error(`Failed to fill Excel document: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Fill CSV document with answers
 */
export async function fillCsvDocument(
  originalBuffer: ArrayBuffer,
  fieldMap: FieldPlacementMap
): Promise<Buffer> {
  try {
    console.log('Filling CSV document with', fieldMap.placements.length, 'placements');

    const text = new TextDecoder().decode(originalBuffer);
    
    return new Promise((resolve, reject) => {
      Papa.parse(text, {
        header: true,
        skipEmptyLines: true,
        complete: (results) => {
          try {
            const data = results.data as Record<string, unknown>[];
            const headers = results.meta.fields || [];
            
            // Create a map from field placements
            const cellMap = new Map<string, string>();
            for (const placement of fieldMap.placements) {
              if (placement.location.type === 'cell' && placement.location.row) {
                const key = `${placement.location.row}-${placement.location.column}`;
                cellMap.set(key, placement.answer);
              }
            }
            
            // Fill the data
            const filledData = data.map((row, rowIndex) => {
              const filledRow = { ...row };
              
              headers.forEach((header, colIndex) => {
                const key = `${rowIndex + 1}-${String.fromCharCode(65 + colIndex)}`;
                if (cellMap.has(key)) {
                  filledRow[header] = cellMap.get(key);
                }
              });
              
              return filledRow;
            });
            
            console.log(`Filled CSV with ${cellMap.size} values`);
            
            // Convert back to CSV
            const csv = Papa.unparse(filledData);
            const buffer = new TextEncoder().encode(csv);
            resolve(Buffer.from(buffer));
          } catch (error) {
            reject(error);
          }
        },
        error: (error) => {
          reject(new Error(`CSV processing error: ${error.message}`));
        },
      });
    });
  } catch (error) {
    console.error('Error filling CSV document:', error);
    throw new Error('Failed to fill CSV document');
  }
}

/**
 * Main function to fill document based on type
 */
export async function fillDocument(
  originalBuffer: ArrayBuffer,
  fieldMap: FieldPlacementMap,
  structure: DocumentStructure,
  fileType: string
): Promise<Buffer> {
  try {
    console.log(`Filling document of type: ${fileType}`);
    
    // Determine document type from structure or fileType
    const docType = structure.type || fileType;
    
    switch (docType) {
      case 'word':
      case 'docx':
        return await fillWordDocument(originalBuffer, fieldMap);
      case 'excel':
      case 'xlsx':
        return await fillExcelDocument(originalBuffer, fieldMap);
      case 'csv':
        return await fillCsvDocument(originalBuffer, fieldMap);
      default:
        throw new Error(`Unsupported document type: ${docType}`);
    }
  } catch (error) {
    console.error('Error filling document:', error);
    throw new Error(`Failed to fill document: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Get content type for download
 */
export function getContentType(fileType: string): string {
  switch (fileType.toLowerCase()) {
    case 'word':
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'excel':
    case 'xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case 'csv':
      return 'text/csv';
    case 'json':
      return 'application/json';
    default:
      return 'application/octet-stream';
  }
}

/**
 * Get file extension for download
 */
export function getFileExtension(fileType: string): string {
  switch (fileType.toLowerCase()) {
    case 'word':
    case 'docx':
      return 'docx';
    case 'excel':
    case 'xlsx':
      return 'xlsx';
    case 'csv':
      return 'csv';
    case 'json':
      return 'json';
    default:
      return 'txt';
  }
}

/**
 * Escape XML special characters
 */
function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
