import { NextRequest, NextResponse } from 'next/server';
import { supabase, uploadFileToStorage } from '@/lib/supabase';
import { parseDocument, validateFileType, validateFileSize } from '@/lib/parsers';
import { extractDocumentMetadata } from '@/lib/document-analyzer';
import type { UploadResponse, ApiResponse } from '@/lib/types';

export async function POST(request: NextRequest): Promise<NextResponse<ApiResponse<UploadResponse>>> {
  try {
    const formData = await request.formData();
    const file = formData.get('file') as File;
    const department = formData.get('department') as string;
    const notes = formData.get('notes') as string;

    if (!file) {
      return NextResponse.json(
        { success: false, error: 'No file provided' },
        { status: 400 }
      );
    }

    // Validate file
    const fileType = validateFileType(file.name);
    if (!fileType) {
      return NextResponse.json(
        { success: false, error: 'Unsupported file type. Please upload a .docx, .xlsx, or .csv file.' },
        { status: 400 }
      );
    }

    if (!validateFileSize(file.size, 10)) {
      return NextResponse.json(
        { success: false, error: 'File size exceeds 10MB limit. Please upload a smaller file.' },
        { status: 400 }
      );
    }

    // Upload file to Supabase Storage
    const { path, url } = await uploadFileToStorage(file);

    // Parse document to extract text preview
    const buffer = await file.arrayBuffer();
    const { text } = await parseDocument(buffer, fileType);
    
    // Extract metadata
    const metadata = extractDocumentMetadata(file.name, file.size, fileType);
    
    // Add custom metadata
    const documentMetadata = {
      ...metadata,
      department: department || null,
      notes: notes || null,
      text_preview: text.substring(0, 500), // First 500 characters
      detected_pairs: 0, // Will be updated after extraction
      processing_time: 0, // Will be updated after extraction
    };

    // Save document to database
    console.log('Saving document to database:', {
      filename: file.name,
      file_path: path,
      file_url: url,
      file_size: file.size,
      file_type: fileType,
      metadata: documentMetadata,
    });

    const { data: document, error: dbError } = await supabase
      .from('documents')
      .insert({
        filename: file.name,
        file_path: path,
        file_url: url,
        file_size: file.size,
        file_type: fileType,
        metadata: documentMetadata,
      })
      .select()
      .single();

    if (dbError) {
      console.error('Database error:', dbError);
      return NextResponse.json(
        { success: false, error: 'Failed to save document metadata' },
        { status: 500 }
      );
    }

    console.log('Document saved successfully:', document);

    // Return response
    const response: UploadResponse = {
      document: {
        id: document.id,
        filename: document.filename,
        file_path: document.file_path,
        file_url: document.file_url,
        file_size: document.file_size,
        file_type: document.file_type as 'docx' | 'xlsx' | 'csv',
        upload_date: document.upload_date,
        metadata: document.metadata,
      },
      parsed: {
        detected_pairs: 0, // Will be updated after extraction
        processing_time: 0, // Will be updated after extraction
        file_size: file.size,
      },
    };

    console.log('Returning response:', response);
    return NextResponse.json(response);

  } catch (error) {
    console.error('Upload error:', error);
    return NextResponse.json(
      { 
        success: false, 
        error: error instanceof Error ? error.message : 'Upload failed' 
      },
      { status: 500 }
    );
  }
}
