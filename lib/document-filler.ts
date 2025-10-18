import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import { fillStandaloneFieldWithAI } from './document-field-detector';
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
        
        // STRATEGY 1: Enhanced Label + underscore with multiple approaches
        const labelMatch = placement.pattern.match(/^(.+?):\s*(_+)$/);
        if (labelMatch) {
          const label = labelMatch[1] + ':';
          const fullPattern = escapeXml(placement.pattern);
          
          console.log(`🔍 Trying to match pattern: "${placement.pattern}"`);
          console.log(`🔍 Escaped pattern: "${fullPattern}"`);
          
          if (modifiedXml.includes(fullPattern)) {
            const replacement = escapeXml(`${label} ${placement.answer}`);
            modifiedXml = modifiedXml.replace(fullPattern, replacement);
            matched = true;
            replacementCount++;
            console.log(`✅ Strategy 1a: Direct pattern match - "${label}"`);
          } else {
            // Strategy 1b: Try flexible underscore matching
            const flexiblePattern = placement.pattern.replace(/_{10,}/, '_{5,}');
            const escapedFlexible = escapeXml(flexiblePattern);
            
            if (modifiedXml.includes(escapedFlexible)) {
              const replacement = escapeXml(`${label} ${placement.answer}`);
              modifiedXml = modifiedXml.replace(escapedFlexible, replacement);
              matched = true;
              replacementCount++;
              console.log(`✅ Strategy 1b: Flexible pattern match - "${label}"`);
            } else {
              // Strategy 1c: Try just the label without underscores
              const labelOnly = escapeXml(label);
              if (modifiedXml.includes(labelOnly)) {
                // Find the line with the label and replace the underscores
                const lines = modifiedXml.split('\n');
                for (let i = 0; i < lines.length; i++) {
                  if (lines[i].includes(labelOnly)) {
                    const lineWithAnswer = lines[i].replace(/_{5,}/, placement.answer);
                    lines[i] = lineWithAnswer;
                    modifiedXml = lines.join('\n');
                    matched = true;
                    replacementCount++;
                    console.log(`✅ Strategy 1c: Label-only match - "${label}"`);
                    break;
                  }
                }
              } else {
                // Strategy 1d: Try AI-assisted field filling
                console.log(`🔍 DEBUG: All pattern matching failed, trying AI assistance for: "${placement.pattern}"`);
                
                try {
                  const aiResult = await fillStandaloneFieldWithAI(
                    modifiedXml,
                    placement.question,
                    placement.answer,
                    placement.pattern
                  );
                  
                  if (aiResult.success) {
                    modifiedXml = aiResult.modifiedXml;
                    matched = true;
                    replacementCount++;
                    console.log(`✅ Strategy 1d: AI-assisted match - "${placement.question}"`);
                  } else {
                    console.log(`❌ AI assistance failed for: "${placement.question}"`);
                  }
                } catch (error) {
                  console.error(`❌ AI assistance error for: "${placement.question}":`, error);
                }
              }
            }
          }
        }
        
        // STRATEGY 1.5: Simplified table cell filling using precise coordinates
        if (!matched && placement.location?.type === 'table') {
          console.log(`📋 Table cell placement: table ${placement.location.tableIndex}, row ${placement.location.rowIndex}, cell ${placement.location.cellIndex}`);
          
          try {
            // Parse table structure once and cache it
            const tableRegex = /<w:tbl[^>]*>(.*?)<\/w:tbl>/g;
            const tableMatches = modifiedXml.match(tableRegex);
            
            const tableIndex = placement.location.tableIndex ?? -1;
            const rowIndex = placement.location.rowIndex ?? -1;
            const cellIndex = placement.location.cellIndex ?? -1;
            
            if (!tableMatches || tableIndex < 0 || tableIndex >= tableMatches.length) {
              console.log(`⚠️ Table not found: [${tableIndex}]`);
              console.log(`🔍 Available table indices: 0-${(tableMatches?.length || 1) - 1}`);
              continue;
            }
            
            const targetTableXml = tableMatches[tableIndex];
            console.log(`🔍 Target table XML length: ${targetTableXml.length}`);
            
            // Parse rows in the table
            const rowRegex = /<w:tr[^>]*>(.*?)<\/w:tr>/g;
            const rowMatches = targetTableXml.match(rowRegex);
            
            if (!rowMatches || rowIndex < 0 || rowIndex >= rowMatches.length) {
              console.log(`⚠️ Row not found: [${tableIndex}][${rowIndex}]`);
              console.log(`🔍 Available row indices: 0-${(rowMatches?.length || 1) - 1}`);
              continue;
            }
            
            const targetRowXml = rowMatches[rowIndex];
            console.log(`🔍 Target row XML: ${targetRowXml.substring(0, 200)}...`);
            
            // Parse cells in the row
            const cellRegex = /<w:tc[^>]*>(.*?)<\/w:tc>/g;
            const cellMatches = targetRowXml.match(cellRegex);
            
            if (!cellMatches || cellIndex < 0 || cellIndex >= cellMatches.length) {
              console.log(`⚠️ Cell not found: [${tableIndex}][${rowIndex}][${cellIndex}]`);
              console.log(`🔍 Available cell indices: 0-${(cellMatches?.length || 1) - 1}`);
              continue;
            }
            
            const targetCellXml = cellMatches[cellIndex];
            const escapedAnswer = escapeXml(placement.answer);
            
            console.log(`🔍 Filling cell with answer: "${placement.answer}"`);
            console.log(`🔍 Escaped answer: "${escapedAnswer}"`);
            
            // Single, robust approach: Replace all text content in the cell
            const filledCellXml = targetCellXml.replace(
              /<w:t[^>]*>.*?<\/w:t>/g, 
              `<w:t>${escapedAnswer}</w:t>`
            );
            
            // Verify the replacement worked
            if (filledCellXml.includes(`<w:t>${escapedAnswer}</w:t>`)) {
              // Replace the cell in the row
              const filledRowXml = targetRowXml.replace(targetCellXml, filledCellXml);
              
              // Replace the row in the table
              const filledTableXml = targetTableXml.replace(targetRowXml, filledRowXml);
              
              // Replace the table in the document
              modifiedXml = modifiedXml.replace(targetTableXml, filledTableXml);
              
              // Final validation: verify the answer is actually in the document
              const finalCheck = modifiedXml.includes(`<w:t>${escapedAnswer}</w:t>`);
              if (finalCheck) {
                matched = true;
                replacementCount++;
                console.log(`✅ Strategy 1.5: Table cell filled - [${tableIndex}][${rowIndex}][${cellIndex}] with "${placement.answer}"`);
              } else {
                console.log(`❌ Final validation failed: Answer not found in document after replacement`);
              }
            } else {
              console.log(`❌ Failed to replace text in cell`);
            }
            
          } catch (error) {
            console.error(`❌ Table cell filling error:`, error);
          }
        }
        
        // STRATEGY 1.6: Removed - was causing issues with incorrect field mapping
        // The AI field detection should now provide precise coordinates for all table fields
        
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

    console.log(`✅ Completed ${replacementCount} replacements in Word document`);
    console.log(`📊 Replacement summary:`);
    console.log(`   - Total placements processed: ${fieldMap.placements.length}`);
    console.log(`   - Successful replacements: ${replacementCount}`);
    console.log(`   - Failed placements: ${fieldMap.placements.length - replacementCount}`);
    console.log(`   - Unplaceable questions: ${fieldMap.unplaceable.length}`);

    // Update the document.xml in the zip
    zip.file('word/document.xml', modifiedXml);

    // Generate the modified .docx file
    const modifiedBuffer = await zip.generateAsync({
      type: 'arraybuffer',
      compression: 'DEFLATE',
      compressionOptions: { level: 9 }
    });

    return Buffer.from(modifiedBuffer);

  } catch (error: unknown) {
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
        error: (error: unknown) => {
          reject(new Error(`CSV processing error: ${error instanceof Error ? error.message : 'Unknown error'}`));
        },
      });
    });
  } catch (error: unknown) {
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
        return await fillWordDocument(originalBuffer, fieldMap);
      case 'excel':
        return await fillExcelDocument(originalBuffer, fieldMap);
      case 'csv':
        return await fillCsvDocument(originalBuffer, fieldMap);
      default:
        throw new Error(`Unsupported document type: ${docType}`);
    }
  } catch (error: unknown) {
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
