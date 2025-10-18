import { createClient } from '@supabase/supabase-js';
import type { Database } from './database.types';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error('Missing Supabase environment variables');
}

export const supabase = createClient<Database>(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: false, // We don't need auth for MVP
  },
});

// Helper function to handle Supabase errors
export function handleSupabaseError(error: any, context: string): never {
  console.error(`Supabase error in ${context}:`, error);
  
  if (error.code === 'PGRST116') {
    throw new Error('No data found');
  }
  
  if (error.code === '23505') {
    throw new Error('Duplicate entry found');
  }
  
  if (error.code === '23503') {
    throw new Error('Referenced record not found');
  }
  
  throw new Error(error.message || 'Database operation failed');
}

// Helper function to ensure bucket exists
async function ensureBucketExists(bucketName: string): Promise<void> {
  try {
    console.log(`Checking if bucket '${bucketName}' exists...`);
    
    // Try to list files in the bucket to check if it exists
    const { data, error } = await supabase.storage.from(bucketName).list('', { limit: 1 });
    
    if (error && error.message.includes('not found')) {
      console.log(`Bucket '${bucketName}' not found, attempting to create...`);
      
      // Bucket doesn't exist, create it
      const { error: createError } = await supabase.storage.createBucket(bucketName, {
        public: true,
        fileSizeLimit: 10485760, // 10MB
        allowedMimeTypes: [
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'text/csv'
        ]
      });
      
      if (createError) {
        console.error(`Failed to create bucket '${bucketName}':`, createError);
        throw new Error(`Failed to create bucket: ${createError.message}`);
      }
      
      console.log(`Bucket '${bucketName}' created successfully`);
    } else if (error) {
      console.error(`Error checking bucket '${bucketName}':`, error);
      throw error;
    } else {
      console.log(`Bucket '${bucketName}' exists and is accessible`);
    }
  } catch (error) {
    console.error('Error ensuring bucket exists:', error);
    throw error;
  }
}

// Helper function to upload file to Supabase Storage
export async function uploadFileToStorage(
  file: File,
  bucket: string = 'form-documents'
): Promise<{ path: string; url: string }> {
  try {
    // Ensure bucket exists before uploading
    await ensureBucketExists(bucket);
    
    const fileExt = file.name.split('.').pop();
    const fileName = `${Date.now()}-${Math.random().toString(36).substring(2)}.${fileExt}`;
    const filePath = `uploads/${fileName}`;

    const { data, error } = await supabase.storage
      .from(bucket)
      .upload(filePath, file, {
        cacheControl: '3600',
        upsert: false,
      });

    if (error) {
      throw error;
    }

    const { data: urlData } = supabase.storage
      .from(bucket)
      .getPublicUrl(data.path);

    return {
      path: data.path,
      url: urlData.publicUrl,
    };
  } catch (error) {
    handleSupabaseError(error, 'uploadFileToStorage');
  }
}

// Helper function to download file from Supabase Storage
export async function downloadFileFromStorage(
  filePath: string,
  bucket: string = 'form-documents'
): Promise<ArrayBuffer> {
  try {
    const { data, error } = await supabase.storage
      .from(bucket)
      .download(filePath);

    if (error) {
      throw error;
    }

    return await data.arrayBuffer();
  } catch (error) {
    handleSupabaseError(error, 'downloadFileFromStorage');
  }
}

// Helper function to delete file from Supabase Storage
export async function deleteFileFromStorage(
  filePath: string,
  bucket: string = 'form-documents'
): Promise<void> {
  try {
    const { error } = await supabase.storage
      .from(bucket)
      .remove([filePath]);

    if (error) {
      throw error;
    }
  } catch (error) {
    handleSupabaseError(error, 'deleteFileFromStorage');
  }
}

// Helper function to get file URL from Supabase Storage
export function getFileUrl(filePath: string, bucket: string = 'form-documents'): string {
  const { data } = supabase.storage
    .from(bucket)
    .getPublicUrl(filePath);
  
  return data.publicUrl;
}
